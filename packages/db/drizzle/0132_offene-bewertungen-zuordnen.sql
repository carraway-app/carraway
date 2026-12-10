-- Offene Altentwürfe bekommen einen Arbeitsraum. Historische Freigaben und bereits zugeordnete Entwürfe behalten ihre Zuordnung.
WITH fehlend AS (
  SELECT b.fonds_id, w.stichtag, min(w.erstellt_von) AS erstellt_von
  FROM bewertung w JOIN beteiligung b ON b.id = w.beteiligung_id
  WHERE w.status = 'entwurf' AND w.bewertungsrunde_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM bewertungsrunde r
      WHERE r.fonds_id = b.fonds_id AND r.stichtag = w.stichtag AND r.status = 'entwurf'
    )
  GROUP BY b.fonds_id, w.stichtag
)
INSERT INTO bewertungsrunde (fonds_id, stichtag, vorschlag, erstellt_von, pruefpflicht)
SELECT f.fonds_id, f.stichtag, 'fortschreiben', f.erstellt_von,
  COALESCE((fonds.bewertungspruefung->>'aktiv')::boolean, false)
FROM fehlend f JOIN fonds ON fonds.id = f.fonds_id;
--> statement-breakpoint
ALTER TABLE bewertung DISABLE TRIGGER bewertung_periodensperre;
--> statement-breakpoint
WITH offen AS (
  SELECT DISTINCT ON (fonds_id, stichtag) id, fonds_id, stichtag
  FROM bewertungsrunde
  WHERE status = 'entwurf'
  ORDER BY fonds_id, stichtag, erstellt_am DESC, id DESC
)
UPDATE bewertung w SET bewertungsrunde_id = r.id
FROM beteiligung b JOIN offen r ON b.fonds_id = r.fonds_id
WHERE w.beteiligung_id = b.id AND w.stichtag = r.stichtag AND w.status = 'entwurf' AND w.bewertungsrunde_id IS NULL;
--> statement-breakpoint
ALTER TABLE bewertung ENABLE TRIGGER bewertung_periodensperre;
