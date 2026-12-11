# Link-Rundgang im Browser

Der Rundgang öffnet die Anwendung als jede der Demo-Rollen, besucht alle Einträge der Seitenleiste und die Links der besuchten Seiten und vergleicht die Adressen mit der Sitemap (`apps/web/src/sitemap.ts`). Er ersetzt keinen Test: Er läuft von Hand gegen eine lokale Demo-Instanz mit erfundenen Daten und gehört nicht zur CI eines Pull Requests.

## Was er prüft

- Jede besuchte Adresse gehört zu einer Seite der Sitemap. Eine Adresse ohne Eintrag, die Ansicht „Diese Seite gibt es nicht“ und die allgemeine Fehleransicht sind Fehler.
- Die Browser-Konsole bleibt frei von Fehlern, und keine Anfrage schlägt auf Netzwerkebene fehl. Antworten mit Fehlerstatus werden als Hinweis aufgeführt (Rollen ohne Recht bekommen sie erwartungsgemäß).
- Hinweise ohne Fehlerwirkung: Seiten ohne jeden weiterführenden Link im Inhalt, im Pfad, zurück oder über den Fonds-Umschalter oben in der Seitenleiste (Sackgassen) sowie Seiten der Sitemap, die keine Rolle erreicht hat (verwaist).
- Der Investor-Zugang erreicht nie die interne Anwendung; jede interne Adresse (auch `/today`, `/quarter` und `/documents`) führt auf den Hinweis zum Portal.
- Kontrolle ohne Anmeldung: Eine erfundene Adresse muss als „nicht gefunden“ erkannt werden. Schlägt das nicht an, meldet der Lauf einen Fehler, damit ein grünes Ergebnis etwas bedeutet.

Es gibt keine Ausnahmeliste. Jeder Befund steht im Bericht, bis die Ursache behoben ist.

## Rollen

| Zugang | Rolle |
|---|---|
| `vera` | Verwalter (global) |
| `berta` | Bearbeiter |
| `bernd` | Nur Lesen am ersten Fonds |
| `carl` | Finanzen und Berichte am ersten Fonds, Nur Lesen am zweiten |
| `rita` | Nur Kontakte |
| `ilse` | Investor-Benutzer |
| `anonym` | ohne Anmeldung |

Die Zugänge stammen aus den Demo-Daten (`packages/db/demo-accounts.md`). Rollen der Rechte-Matrix ohne Demo-Zugang deckt der Rundgang nicht ab (siehe [Rechtemodell](permissions-model.md)).

## Ablauf

Der Rundgang folgt nur Links (`<a href>`) auf derselben Adresse, klickt keine Schaltflächen und ruft keine Adressen unter `/api/` auf. Er startet bei der Startseite (führt auf Heute), Heute, Quartal, den Dokumenten über alle Fonds, der Fondsliste und dem Portfolio, besucht die Einträge der Seitenleiste und des Kontomenüs vollständig und folgt weiteren Links bis Tiefe 2, je Seitenart mit wenigen Beispielen.

1. Eigene, neu angelegte Datenbank mit Demo-Daten (nie eine bestehende Entwicklungs-Datenbank):

   ```bash
   export DATABASE_URL=postgres://carraway:carraway@localhost:5432/carraway_links_demo
   export DATABASE_URL_TEST=postgres://carraway:carraway@localhost:5432/carraway_links_demo_test
   pnpm db:setup
   CARRAWAY_UMGEBUNG=demo pnpm db:seed
   ```

2. API und Weboberfläche bauen:

   ```bash
   pnpm --filter @carraway/api build
   pnpm --filter @carraway/web build
   ```

3. Rundgang starten (startet die Instanz selbst auf einem freien Port und beendet sie danach):

   ```bash
   pnpm links:rundgang --ausgabe ./links-ausgabe
   ```

   Weitere Angaben: `--rollen vera,berta` begrenzt die Rollen, `--basis http://127.0.0.1:8787` prüft eine bereits laufende Instanz, `--streng` zählt auch Hinweise als Fehler.

4. Danach die Datenbanken wieder löschen (`DROP DATABASE`).

Voraussetzung ist ein Chromium für `playwright-core` (`npx playwright-core install chromium`).

## Ergebnis

Der Lauf schreibt `link-rundgang.json` in das Ausgabeverzeichnis (je Rolle: besuchte Seiten, Fehler, Hinweise) und eine Zusammenfassung auf die Konsole. Der Exitcode ist ungleich 0, sobald es Fehler gibt.
