INSERT INTO "kennzahl_definition"
  ("schluessel", "katalog_version", "bezeichnung_de", "bezeichnung_en", "einheit", "typ", "kategorie", "periodizitaet", "aggregation", "pflicht", "reihenfolge", "gueltig_ab")
VALUES
  ('betriebsergebnis', 1, 'Betriebsergebnis', 'Operating result', 'EUR', 'betrag', 'finanzen', 'monat', 'summe', false, 21, '2026-01-01'),
  ('vorlaeufiges_ergebnis', 1, 'Vorläufiges Ergebnis', 'Preliminary result', 'EUR', 'betrag', 'finanzen', 'monat', 'summe', false, 22, '2026-01-01')
ON CONFLICT ("schluessel", "katalog_version") DO NOTHING;
