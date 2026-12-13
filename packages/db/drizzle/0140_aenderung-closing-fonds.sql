-- Änderungsprotokoll (Issue #653): Closings und ihre Stornos dem Fonds zuordnen. Der Storno eines Closings wird unter der ID des Closings
-- protokolliert (`fonds_closing_storno` hat die Closing-ID als Schlüssel) und trägt keine Fonds-ID im Stand; ohne Zweig blieb `fonds_id` leer.
CREATE OR REPLACE FUNCTION aenderung_fonds_von(tabelle text, datensatz uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT CASE tabelle
    WHEN 'fonds' THEN datensatz
    WHEN 'periodensperre' THEN datensatz
    WHEN 'fonds_bewegung' THEN (SELECT x.fonds_id FROM fonds_bewegung x WHERE x.id = datensatz)
    WHEN 'fonds_zeichnung' THEN (SELECT x.fonds_id FROM fonds_zeichnung x WHERE x.id = datensatz)
    WHEN 'beteiligung' THEN (SELECT x.fonds_id FROM beteiligung x WHERE x.id = datensatz)
    WHEN 'vorgang' THEN (SELECT b.fonds_id FROM vorgang x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'meilenstein' THEN (SELECT b.fonds_id FROM tranche x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'tranche' THEN (SELECT b.fonds_id FROM tranche x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'instrument' THEN (SELECT b.fonds_id FROM instrument x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'darlehen_verzicht' THEN (SELECT b.fonds_id FROM darlehen_verzicht w JOIN instrument i ON i.id = w.instrument_id JOIN beteiligung b ON b.id = i.beteiligung_id WHERE w.id = datensatz)
    WHEN 'forderung' THEN (SELECT b.fonds_id FROM forderung x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'darlehen_kondition' THEN (SELECT b.fonds_id FROM darlehen_kondition x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'jahresueberschuss' THEN (SELECT b.fonds_id FROM jahresueberschuss x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'bewertung' THEN (SELECT b.fonds_id FROM bewertung x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'verkauf' THEN (SELECT b.fonds_id FROM verkauf x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'kaufpreisanpassung' THEN (SELECT b.fonds_id FROM kaufpreisanpassung x JOIN verkauf v ON v.id = x.verkauf_id JOIN beteiligung b ON b.id = v.beteiligung_id WHERE x.id = datensatz)
    WHEN 'wandlung' THEN (SELECT b.fonds_id FROM wandlung x JOIN beteiligung b ON b.id = x.darlehen_beteiligung_id WHERE x.id = datensatz)
    WHEN 'zinslauf' THEN (SELECT x.fonds_id FROM zinslauf x WHERE x.id = datensatz)
    WHEN 'bewertungsrunde' THEN (SELECT x.fonds_id FROM bewertungsrunde x WHERE x.id = datensatz)
    WHEN 'bericht' THEN (SELECT coalesce(x.fonds_id, (SELECT b.fonds_id FROM beteiligung b WHERE b.id = x.beteiligung_id)) FROM bericht x WHERE x.id = datensatz)
    WHEN 'deal' THEN (SELECT x.fonds_id FROM deal x WHERE x.id = datensatz)
    WHEN 'deal_phasenwechsel' THEN (SELECT d.fonds_id FROM deal_phasenwechsel x JOIN deal d ON d.id = x.deal_id WHERE x.id = datensatz)
    WHEN 'beschluss' THEN (SELECT d.fonds_id FROM beschluss x JOIN deal d ON d.id = x.deal_id WHERE x.id = datensatz)
    WHEN 'aktivitaet' THEN (SELECT d.fonds_id FROM aktivitaet x JOIN deal d ON d.id = x.deal_id WHERE x.id = datensatz)
    WHEN 'rundenposition' THEN (SELECT x.fonds_id FROM rundenposition x WHERE x.id = datensatz)
    WHEN 'beschlussvorlage' THEN (SELECT x.fonds_id FROM beschlussvorlage x WHERE x.id = datensatz)
    WHEN 'organisationsbeziehung' THEN (SELECT x.fonds_id FROM organisationsbeziehung x WHERE x.id = datensatz)
    WHEN 'fonds_kosten' THEN (SELECT x.fonds_id FROM fonds_kosten x WHERE x.id = datensatz)
    WHEN 'gremienmandat' THEN (SELECT b.fonds_id FROM gremienmandat x JOIN beteiligung b ON b.id = x.beteiligung_id WHERE x.id = datensatz)
    WHEN 'kapitalbuchung_entwurf' THEN (SELECT x.fonds_id FROM kapitalbuchung_entwurf x WHERE x.id = datensatz)
    WHEN 'lp_zahlung' THEN (SELECT b.fonds_id FROM lp_zahlung z JOIN fonds_bewegung b ON b.id = z.bewegung_id WHERE z.id = datensatz)
    WHEN 'fonds_mitteilung' THEN (SELECT x.fonds_id FROM fonds_mitteilung x WHERE x.id = datensatz)
    WHEN 'fonds_ausgleich' THEN (SELECT x.fonds_id FROM fonds_ausgleich x WHERE x.id = datensatz)
    WHEN 'fonds_ausgleich_mitteilung' THEN (SELECT x.fonds_id FROM fonds_ausgleich_mitteilung x WHERE x.id = datensatz)
    WHEN 'fonds_closing' THEN (SELECT x.fonds_id FROM fonds_closing x WHERE x.id = datensatz)
    WHEN 'fonds_closing_storno' THEN (SELECT x.fonds_id FROM fonds_closing x WHERE x.id = datensatz)
    ELSE NULL
  END
$$;--> statement-breakpoint
-- Bestehende Zeilen nachtragen. Das Protokoll ist sonst nur anhängend; die Migration ändert nur die Fondsspalte der Closing-Zeilen ohne Fonds.
ALTER TABLE "aenderung" DISABLE TRIGGER "aenderung_kein_update_delete";--> statement-breakpoint
UPDATE "aenderung" SET "fonds_id" = aenderung_fonds_von("tabelle", "datensatz_id") WHERE "tabelle" IN ('fonds_closing', 'fonds_closing_storno') AND "fonds_id" IS NULL;--> statement-breakpoint
ALTER TABLE "aenderung" ENABLE TRIGGER "aenderung_kein_update_delete";
