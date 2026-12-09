# Lokaler Bewertungstest

Die [Beispieldaten](beispiele/bewertung-faelle.json) enthalten eine erfundene Richtlinie, eine Kennzahlauswahl und drei Fälle für den Stichtag 30.09.2026. Die [Meldedefinition](beispiele/bewertung-export.json) liefert eine Excel-Zeile je Portfoliounternehmen. Die Werte dienen dem technischen Test.

## Vorbereitung

Für eine später freigegebene Testinstanz ist `CARRAWAY_UMGEBUNG=test` mit eigener Datenbank und getrenntem Dateispeicher vorgesehen. In der Voll-Variante reicht `CARRAWAY_MODULES=none` für diesen Ablauf. Bewertungsbogen, Runway, Kennzahlen-Abfragen, Mailerinnerungen und die beschriebene BWA- und SuSa-Vorschau liegen im Kern. Die Optionen für ESG, Agents und Quellenimporte werden dafür nicht benötigt.

Mit einem globalen Verwalterkonto wird der Test vorbereitet. Zwei separate Testkonten richten ihre Anmeldung mit zweitem Faktor ein. Beide kommen in dieselbe, auf den Beispielfonds beschränkte Gruppe mit Freigeber-Stufe im Portfolio. Die Rolle gewährt **Portfolio, Kennzahlen, Dokumente, Meldewesen und Kontakte**. **Berichte** kann für die Stufenkonfiguration durch den Verwalter ergänzt werden. Alle weiteren Bereiche bleiben bei der Testgruppe deaktiviert. Die Testkonten brauchen keine globale Verwaltungsrolle.

1. Drei Beteiligungen nach den Beispieldaten anlegen. Beim ersten Fall zwei abgeschlossene Eigenkapitalrunden mit den angegebenen Preisen erfassen.
2. Unter **Verwaltung → Kennzahlen → Bewertungsrichtlinie** die Beispielrichtlinie anlegen. Für die Kennzahlen `mrr` (Betrag in EUR, monatlich, Stand) und `geschaeftsentwicklung` (Text, quartalsweise, Stand) eigene Definitionen ergänzen. Unter **Kennzahlen-Abfragen → Kennzahlauswahl** die sechs Kennzahlen für den Fonds auswählen.
3. Unter **Verwaltung → Meldewesen** eine quartalsweise Meldedefinition mit Format XLSX ab 01.01.2026 anlegen. Den JSON-Inhalt aus `bewertung-export.json` einfügen und die Definition am Beispielfonds aktivieren. Für den Test eine Freigabestufe festlegen, die eine andere Person erteilt.

## Ablauf über die Oberfläche

1. **Abfrage.** Mit dem erfassenden Konto für das erste Unternehmen im Fonds unter **Kennzahlen-Abfragen** eine Abfrage für Q3/2026 anlegen. Den erhaltenen Link in einem privaten Browserfenster öffnen, den Umsatz eintragen und einreichen. Mit dem zweiten Konto die Eingabe bestätigen. Ein optionaler Mailtest verwendet einen lokalen Mailfänger und eine erfundene Kontaktadresse.
2. **Kennzahlen.** Die übrigen Werte aus den Beispieldaten ergänzen und bestätigen. Kontostand und MRR gehören in den September, die drei Mittelabflüsse in Juli, August und September. Umsatz, Mitarbeitende und Geschäftsentwicklung gehören in Q3. Die ausgewählte Periode im Kennzahlenreiter zeigt fehlende bestätigte Angaben. Für A sollte der Runway 12 Monate betragen.
3. **Bewertung.** In A die neue Runde qualifizieren und den Referenzwert von 80.000 EUR mit Begründung erfassen. Der Preis ist gegenüber der Vorrunde gesunken. Bei B und C die Referenzen mit den angegebenen Herkünften erfassen. Die Bögen zum 30.09.2026 ausfüllen. Die Vorschläge betragen 60.000 EUR (A), 100.000 EUR (B) und 50.000 EUR (C). Bei C fehlen Kontostand und Entscheidung zur Liquidität.
4. **Freigabe.** Zuerst mit dem erfassenden Konto prüfen, ob die eigene Freigabe gesperrt ist. Danach die fachlich geprüften Bögen mit dem zweiten Konto freigeben. Die Datenlücke bei C bleibt im Bogen sichtbar. Ob sie eine reale Freigabe verhindern soll, ist fachlich zu klären.
5. **Export.** Mit dem erfassenden Konto die Meldung für Q3/2026 anlegen. Mit dem zweiten Konto freigeben und die XLSX-Datei unter **Meldewesen** herunterladen. Bewertungswert, Stichtag, Methode, Referenz, Abschlag und Begründung mit den Bögen abgleichen. Die Textwerte stehen in der Spalte Geschäftsentwicklung. Fehlende Angaben stehen ohne Zahlenwert in der Datei.

Der lokale Integrationstest verwendet dieselben Beispieldaten und prüft Link, Bestätigung, Vier-Augen-Freigabe und XLSX-Inhalt. Mit einer ausdrücklich für Tests vorgesehenen Datenbank ausführen. `setup:test` setzt die gewählte Testdatenbank zurück.

```sh
export DATABASE_URL_TEST=postgres://localhost:5432/carraway_bewertung_test
pnpm --filter @carraway/db setup:test
pnpm --filter @carraway/api test src/__tests__/bewertungsablauf.test.ts
```

## Offene Fachfragen

- Welche Bedingungen qualifizieren eine Finanzierungsrunde, und welche Vergleichsrunde zählt bei mehreren Abschlüssen am selben Tag?
- Sind drei Monate als Zeitraum für den Netto-Mittelabfluss und die Behandlung von Sondereffekten geeignet?
- Welche Kapitalklassen, Wandeldarlehen oder weiteren Instrumente fließen in den Referenzwert ein?
- Welche Angaben müssen vor einer Freigabe vollständig sein, und welche Belege sind ausreichend?
- Welche BWA- und SuSa-Layouts kommen vor, und welche Konten gehören zum Kontostand?
- Welcher Meldeumfang, welche Empfänger und welche Erinnerungsfristen sollen für eine konkrete Instanz gelten?
