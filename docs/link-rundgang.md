# Link-Rundgang im Browser

Der Rundgang öffnet die Anwendung als jede der Demo-Rollen, besucht alle Einträge der Seitenleiste und die Links der besuchten Seiten und vergleicht die Adressen mit der Sitemap (`apps/web/src/sitemap.ts`). Er ersetzt keinen Test: Er läuft von Hand gegen eine lokale Demo-Instanz mit erfundenen Daten und gehört nicht zur CI eines Pull Requests.

## Was er prüft

- Jede besuchte Adresse gehört zu einer Seite der Sitemap. Eine Adresse ohne Eintrag, die Ansicht „Diese Seite gibt es nicht“ und die allgemeine Fehleransicht sind Fehler. Ebenso die Ansicht „Kein Zugriff für Ihre Rolle“: Ein Link, den die Rolle angeboten bekommt, darf nicht dorthin führen (Ausnahme: die festen Startseiten, die der Rundgang für jede Rolle besucht, melden sie nur als Hinweis).
- Die Browser-Konsole bleibt frei von Fehlern, und keine Anfrage schlägt auf Netzwerkebene fehl. Antworten mit Fehlerstatus werden als Hinweis aufgeführt (Rollen ohne Recht bekommen sie erwartungsgemäß).
- Hinweise ohne Fehlerwirkung: Seiten ohne jeden weiterführenden Link im Inhalt, im Pfad, zurück oder über den Fonds-Umschalter oben in der Seitenleiste (Sackgassen) sowie Seiten der Sitemap, die keine Rolle erreicht hat (verwaist). Seiten, die nur über Reiter oder Menüeinträge mit Adresse erreichbar sind (zum Beispiel Dealflow-Auswertung, Beschlussvorlagen, Kontaktimport), findet der Rundgang über die Bedienelemente der Seite (siehe Ablauf). Was danach in der Liste „Von keiner Rolle erreicht“ steht, ist nicht per Link und nicht über einen Reiter erreichbar: Entweder erreicht es nur eine Schaltfläche ohne Adresse oder eine Bedingung der Daten (zum Beispiel Kontaktvorschläge erst bei vorhandenen Vorschlägen, siehe `--vorbereiten`), oder es ist eine frühere Adresse, die nur eine Weiterleitung bedient.
- Der Investor-Zugang erreicht nie die interne Anwendung; jede interne Adresse (auch `/today`, `/quarter` und `/documents`) führt auf den Hinweis zum Portal, in der Variante voll ins LP-Portal.
- Frühere Adressen (Weichen, die nur weiterleiten) stehen in einer eigenen Liste „Frühere Adressen“ und sind kein Hinweis. Die Ansicht „Kein Zugriff“ auf einer festen Startseite ist ein Hinweis; die Meldung `forbidden`, die der Router dabei in die Konsole schreibt, ebenfalls.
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

Der Rundgang folgt Links (`<a href>`) auf derselben Adresse und ruft keine Adressen unter `/api/` auf. Auf jeder Seite der Sitemap bedient er zusätzlich einmal je Rolle die Bedienelemente im Inhalt: die Reiter (`role=tab`, bis zu acht) werden nacheinander angeklickt, die Menüs der Seite (`aria-haspopup=menu`, ohne die Zeilenmenüs von Tabellen und Listen, bis zu drei) und die Rechenwege von Kennzahlen (lesende Dialoge der Herkunft, bis zu zwei) geöffnet. Führt ein Reiter auf eine andere Seite oder hat ein Menüeintrag eine Adresse, wird diese Seite ebenfalls besucht, auch auf der letzten Ebene. Schaltflächen, die einen Dialog öffnen oder eine Aktion auslösen, bleiben unberührt. Er startet bei der Startseite (führt auf Heute), Heute, Quartal, den Dokumenten über alle Fonds, der Fondsliste und dem Portfolio, besucht die Einträge der Seitenleiste und des Kontomenüs vollständig und folgt weiteren Links bis Tiefe 2, je Seitenart mit wenigen Beispielen. Einträge der Seitenleiste zählen dabei höchstens als Tiefe 1, weil sie von jeder Seite aus einen Klick entfernt sind.

Die Demo-Daten enthalten keine Dokumente, Übernahmeläufe, Berichte, Belege, Zinsläufe und Kontaktvorschläge. `--vorbereiten` legt diese Datensätze vor dem Lauf als Verwalter an (nur ohne `--basis`, gegen die eigene Demo-Datenbank): ein Dokument am ersten Fonds, einen Übernahmelauf aus der Importvorlage, einen Quartalsbericht, einen Zinslauf und einen Beleg dazu über die API. Kontaktvorschläge entstehen nur aus dem Abgleich eines Postfachs; die Vorbereitung schreibt deshalb einen erfundenen Vorschlag direkt in die Datenbank aus `DATABASE_URL`. Die Listen der angelegten Berichte, Zinsläufe und Belege besucht der Rundgang beim Verwalter zusätzlich als Startseiten, weil ihre Einzelseiten sonst außerhalb der Tiefe liegen. Je Rolle besucht der Rundgang höchstens 320 Seiten. Ohne `--vorbereiten` bleiben diese Seiten unerreicht. Die Zustimmung des MCP-OAuth (`/oauth/consent`) entsteht nur aus einem Anmeldeablauf und wird nicht erreicht.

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

   Weitere Angaben: `--rollen vera,berta` begrenzt die Rollen, `--basis http://127.0.0.1:8787` prüft eine bereits laufende Instanz, `--streng` zählt auch Hinweise als Fehler. Für eine Instanz der Variante voll nimmt `--voll` die Sitemap der Erweiterungen (`ee/web/src/sitemap.ts`) dazu; ohne sie meldet der Rundgang deren Seiten als unbekannt. Ohne `--basis` startet `--voll` die Instanz der Variante voll selbst (`ee/api/dist/server.js` und `ee/web/dist`, vorher mit `pnpm --filter ./ee/api build` und `pnpm --filter ./ee/web build` bauen und einmal `MIGRATIONEN_VERZEICHNIS=$PWD/packages/db/drizzle node ee/api/dist/migrate.js` ausführen).

4. Danach die Datenbanken wieder löschen (`DROP DATABASE`).

Voraussetzung ist ein Chromium für `playwright-core` (`npx playwright-core install chromium`).

## Ergebnis

Der Lauf schreibt `link-rundgang.json` in das Ausgabeverzeichnis (je Rolle: besuchte Seiten, Fehler, Hinweise) und eine Zusammenfassung auf die Konsole. Der Exitcode ist ungleich 0, sobald es Fehler gibt.
