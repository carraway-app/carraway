# Bewertungsablauf

Unter **Verwaltung → Kennzahlen → Bewertungsrichtlinie** legt ein globaler Verwalter eine Version an. Jede Version hat eigene Kriterien, Abschlagsstufen und Prüfpunkte für Finanzierungsrunden. Frühere Versionen bleiben als Grundlage früherer Bögen erhalten. Kennzahlschlüssel entsprechen den Schlüsseln der API.

Für ein reines Beobachtungskriterium bleibt das Feld **Abschlagsstufen** leer. Der Beobachtungsfall braucht weiterhin eine Bezeichnung. Beim Ausfüllen des Bogens stehen **Offen** und der Beobachtungsfall mit **0 %** zur Auswahl. Eine Antwort mit Beobachtungsfall und Antworttext gilt als vollständig und verändert den vorgeschlagenen Wert nicht.

Der **Ausgangswert** (technisch Referenzwert, Feld `referenzwert`) ist der Wert des ganzen Anteils des Fonds am Unternehmen zum Stichtag, bevor Abschläge greifen. Im Abschnitt **Wert** der Unternehmensakte wird er über **Ausgangswert festlegen** in Fondswährung mit Stichtag, Herkunft und Begründung erfasst. Gilt noch keiner, belegt der Dialog die jüngste abgeschlossene Eigenkapitalrunde bis zum Stichtag vor. Die Prüfpunkte der Richtlinie und die Begründung bestätigt die erfassende Person selbst. Bei einer abgeschlossenen Eigenkapitalrunde schlägt die Anwendung den Wert aus den laut Captable zum Stichtag gehaltenen Fondsanteilen und dem Preis je Anteil vor. Bei unterschiedlichen Währungen zeigt sie den Kurs zum Stichtag. Fehlende Eingaben bleiben sichtbar. Ein abweichender Wert braucht eine Begründung. Bei gemischten Positionen prüft die erfassende Person auch offene Wandeldarlehen und weitere Instrumente.

Die Rundenprüfung zeigt den Vergleich zur letzten abgeschlossenen Eigenkapitalrunde mit einem früheren Datum. Eine Richtlinienversion kann zusätzlich erlauben, dass eine nicht qualifizierte Runde mit niedrigerem Anteilspreis als die geltende Rundenreferenz diese ablöst. Dieser Vergleich setzt einen dokumentierten Anteilspreis der geltenden Referenz voraus. Prüfpunkte, Entscheidung und Begründung bleiben unter **Bisherige Ausgangswerte** erhalten.

In der Akte steht die Liste der Bewertungen mit **Bewertung erfassen** und **Wertberichtigung (bilanziell)** vor dem Bogen. Gibt es zur jüngsten abgeschlossenen Eigenkapitalrunde bis zum Stichtag weder Entwurf noch Freigabe, weist die Liste darauf hin. Wer im Portfolio bearbeiten darf, öffnet von dort den Bogen zum Datum der Runde; alle anderen sehen nur den Hinweis.

**Bewertungsbogen erfassen** zeigt auch ohne Richtlinie oder Ausgangswert die fehlenden Voraussetzungen und führt mit **Ausgangswert festlegen** direkt zum Dialog. Der Dialog **Bewertung erfassen** verweist auf den Bogen. Der Bewertungsbogen übernimmt den jüngsten Ausgangswert bis zum Stichtag. Er gliedert sich in Grundlagen, Kriterien und Ergebnis. Er speichert die verwendete Richtlinienversion, Antworten, Abschlagsstufen, Belege und bestätigte Ist-Kennzahlen, deren Periode am Stichtag endet. Fehlende Daten und offene Abschlagsstufen sind im gespeicherten Bogen sichtbar. Der Vorschlag ergibt sich aus dem Ausgangswert abzüglich des höchsten gewählten Abschlags. Ein abweichender Wert oder ein Vorschlag bei offenen Kriterien braucht eine Begründung.

In der Bewertungsliste öffnet der Knopf **Bewertungsbogen** neben der Methode den gespeicherten Bogen mit Begründung, fehlenden Angaben, Antworten, Belegen und Kennzahlen. Fragen und Abschlagsstufen stammen aus der Richtlinienversion des Bogens.

Bewertungen brauchen standardmäßig eine Freigabe. Ein Fondsverwalter kann in den Fondsstammdaten zwei Freigaben einstellen. Dann müssen zwei verschiedene Personen mit Freigeberrecht zustimmen, die den Entwurf weder angelegt noch geändert haben. Bis zur zweiten Freigabe bleibt er offen. Die Bewertungsliste und die Bewertungsrunde zeigen Person und Zeitpunkt. Änderungen am Entwurf setzen die Freigaben zurück. Verkäufe und Wandlungen führen ihre Ereigniswerte als eigene Entwürfe. Der nächste Buchungsschritt verwendet den jüngsten Ereigniswert, während für NAV und Berichte der freigegebene Wert gilt. Für eine Änderung am Bewertungsbogen wird der Entwurf verworfen und neu erfasst. Eine Korrektur nach Freigabe läuft über einen neuen Bogen zum selben Stichtag.

## Halbjahres- und Jahresendrunde

Zum 30. Juni und 31. Dezember zeigt die Bewertungsrunde für aktive Beteiligungen fehlende Kurz-Memos sowie Hinweise zur Zeit seit der letzten Finanzierungsrunde. Fehlt jede Runde, beginnt die Frist mit dem Erstinvestment. Aktiviert ein Fondsverwalter Pflichtangaben, verlangt die Freigabe in neu angelegten Runden ein Kurz-Memo und nach mehr als zwölf Monaten eine ausführliche Begründung. Ohne diese Einstellung dienen die Angaben der Prüfung. Bei mehr als 15 % Anteil am NAV und mehr als 24 Monaten ohne Runde erscheint der Hinweis auf eine große Position. Diese Schwellen sind in den Fondsstammdaten änderbar. Der Rückvergleich stellt Runden und Exits des Halbjahrs dem letzten zuvor freigegebenen Wert gegenüber. Bei Teilverkäufen der Beteiligung gilt der verkaufte Anteil des Vergleichswerts. Fehlende Vergleichswerte bleiben offen.

Zum Jahresende vergleicht der Werthaltigkeitstest Fair Value und Buchwert. Noch nicht erfasste Nebenkosten des verbleibenden Bestands können im Kurz-Memo ergänzt werden. Ein Abschlag im Bewertungsbogen oder eine Down-Round des Halbjahrs begründet bei niedrigerem Fair Value einen Abschreibungsvorschlag. Bei höherem Fair Value kann die Anwendung frühere Abschreibungen des verbleibenden Bestands bis zur Höhe seiner Anschaffungskosten zur Zuschreibung vorschlagen. **Wertberichtigung vorbereiten** öffnet den bestehenden Buchungsdialog. Der Vorschlag bleibt bis zur ausdrücklichen Buchung veränderbar. Bei mehreren Instrumenten legt die erfassende Person die Aufteilung fest.

## Erfundenes Beispiel

Der Demo-Seed legt die Richtlinie „Beispielbewertung“ an. Sie fragt nach Liquiditätsentwicklung und Umsatzentwicklung. Für unveränderte Lage gilt je Kriterium eine Beobachtung mit 0 %. Bei einem im Beispiel als wesentlich dokumentierten Rückgang gelten 25 % für Liquidität und 10 % für Umsatz. Bei einem Ausgangswert von 100.000 EUR und beiden Rückgängen ergibt sich ein Vorschlag von 75.000 EUR.

## Kennzahlen und Export

Der Kennzahlkatalog unterstützt Beträge, Zahlen und Freitext, jeweils mit eigener Periodizität. Der mitgelieferte Katalog enthält Liquidität, monatlichen Mittelabfluss, Umsatz und Beschäftigte in Vollzeitäquivalenten. Wiederkehrenden Monatsumsatz oder qualitative Antworten kann die Verwaltung als Monats- oder Quartalskennzahl ergänzen. Unter **Kennzahlen** an der Beteiligung lassen sich fehlende bestätigte Ist-Angaben aus der Fondsauswahl für Monat oder Quartal nachtragen.

Der Runway in Monaten teilt den letzten bestätigten Kontostand durch das arithmetische Mittel der drei Monatswerte für den Netto-Mittelabfluss bis zu diesem Stichtag. Die Beträge müssen dieselbe Einheit haben. Liegt eine Lücke, ein negativer Kontostand oder ein nicht positiver durchschnittlicher Netto-Mittelabfluss vor, bleibt der Runway offen. Ein positiver Mittelabfluss verkürzt den Runway.

Eine Meldedefinition mit einer Tabelle je Beteiligung kann den Wert über die Bestandsquelle `bewertung` ausgeben. Die Quelle `bewertungsdetail` bietet die Felder `bewertungsstichtag`, `bewertungsmethode`, `referenzwert`, `abschlag` und `bewertungsbegruendung`. Eine Kennzahlspalte mit Format `text` verwendet den letzten bestätigten Wert innerhalb der Periode oder, mit `zeitraum: letzter`, bis zum Periodenende.

## Abfragen und Dokumente

Im Fonds unter **Kennzahlen-Abfragen** richtet ein Fondsverwalter für eine Beteiligung einen monatlichen oder quartalsweisen Plan ein. Pro abgeschlossener Periode legt der Worker die Abfrage mit den passenden Kennzahlen der Fondsauswahl an und reiht die Mail an die hinterlegte Kontaktperson ein. Die Fälligkeit liegt 1 bis 28 Tage nach Periodenende und mindestens drei Tage nach Anlage. Der Plan kann pausiert werden. Der Mailversand der Instanz muss eingerichtet sein.

Für offene Abfragen, die per Mail versendet wurden, erzeugt der Worker innerhalb von 30 Tagen nach Fälligkeit einmalig eine Erinnerung. Die Erinnerung verweist bei einem gültigen Link auf die ursprüngliche E-Mail. Für einen abgelaufenen Link verschickt sie einen neuen. Eine manuelle Link-Erneuerung beendet den automatischen Erinnerungsversand für diese Abfrage. Mit `METRIC_REQUEST_REMINDERS=0` in Docker Compose lässt sie sich je Instanz abschalten. Der Worker liest dafür `KENNZAHL_ABFRAGE_ERINNERUNGEN=0`.

Über den Abfragelink sind bis zu fünf PDF- oder XLSX-Dateien mit jeweils höchstens 5 MB möglich. Die Dateitypprüfung verwendet den Inhalt. Ein PDF muss sich innerhalb der Verarbeitungsgrenze öffnen lassen. Die Dokumente liegen in der geschützten Dokumentablage der Beteiligung. Die öffentliche Seite bestätigt die Anzahl der Anhänge. Je Prozess laufen höchstens zwei öffentliche Uploads gleichzeitig. Für XLSX gelten zusätzlich höchstens 300 Archiveinträge und 20 MB entpackter Inhalt. Der Upload unterliegt denselben Begrenzungen je IP und Link wie das Formular.

## BWA und Summen- und Saldenliste

Im Reiter **Kennzahlen** öffnet **Kennzahlen aus Dokument** die Vorschau. Die Datei kann direkt dort hochgeladen oder aus der Dokumentablage der Beteiligung gewählt werden. Anhänge einer öffentlichen Abfrage sind an deren Berichtsperiode gebunden.

- Eine textbasierte BWA als PDF braucht eine eindeutige Überschrift, den expliziten Berichtszeitraum und einen EUR-Hinweis. Das unterstützte Layout hat je Zeile die Bezeichnung und genau einen Betrag für die Berichtsperiode. Die Vorschau sucht Umsatzerlöse, Betriebsergebnis und vorläufiges Ergebnis.
- Die Summen- und Saldenliste als XLSX braucht ein Blatt mit Stichtag, EUR-Hinweis und den Spalten `Konto` und `Saldo` (auch `Endsaldo` oder `Schlusssaldo`). Die erfassende Person gibt die geprüften Bankkontonummern an. Der Vorschlag summiert genau deren Endsalden. Die Vorschau zeigt die Quellenzeilen und ermittelt keinen Netto-Mittelabfluss aus dem Bankbestand.
- Mehrdeutige Zeilen, fehlende Konten, eine abweichende Periode sowie unklare Währung oder Einheit erfordern die manuelle Prüfung. Fehlende Werte bleiben offen. Scans und Layouts mit mehreren möglichen Betragsspalten werden manuell geprüft.
- Übernommene Vorschläge erscheinen mit Fundstelle als Kennzahlenentwürfe. Der Wert zählt nach Bestätigung im Reiter **Kennzahlen**. Einzelne fehlende Angaben können dort erfasst werden.

Für die lokale Abnahme stehen [drei erfundene Bewertungsfälle mit Testanleitung](bewertungstest.md) bereit.


### Bewertungen zum Stichtag

Öffnen Sie die Bewertungen zum Stichtag des Fonds (Eintrag „Bewertungen“) und wählen Sie den Stichtag. Pro Beteiligung sehen Sie den Stand der Abfrage und Bewertung sowie die verfügbaren nächsten Schritte. Bestätigen Sie eingereichte Kennzahlen direkt aus der Zeile. Wählen Sie **Bewerten** für den Richtlinienbogen oder markieren Sie Beteiligungen, deren letzten freigegebenen Wert Sie fortschreiben möchten. Der erste Entwurf legt die Runde an. Weitere Entwürfe zum selben Stichtag gehören zur offenen Runde.

Zum Halb- und Jahresende stehen Kurz-Memo und Prüfhinweise an der Beteiligung. Erfordert die Fondsregel ein Memo, ergänzt es die bearbeitende Person vor der Freigabe. Unter **Zur Freigabe bei mir** sehen Freigeber die Beteiligungen, bei denen sie den nächsten Schritt übernehmen können. Bei einer bereits freigegebenen Bewertung führt **Meldelauf öffnen** zum Lauf, der diesen Wert verwendet.


### Bewertungstabelle

Aktivieren Sie die mitgelieferte **Bewertungstabelle** einmal im Meldewesen des Fonds. Ein Lauf zum Stichtag enthält Bewertungswert, Methode, Referenz, Abschlag, Begründung und die letzten bestätigten Werte der im Fonds gewählten Kennzahlen bis zum Stichtag. Die interne Tabelle hat keine eigenen Freigabestufen. Offene Bewertungsentwürfe und fehlende Freigaben zum Periodenende erscheinen als Befunde. Solange ein solcher Befund vorliegt, ist die Datei als Entwurf gekennzeichnet. Nach der Freigabe lässt sich ein neuer Lauf erstellen.
