/** Texte des Bereichs „onboarding“ (Abschnitt: onboarding): Einrichtungsliste für Verwalter; kommt erst mit der Liste (`bereiche.ts`). Deutsch ist die Quelle. */

export const onboardingBereichDe = {
  onboarding: {
    titel: "Einrichtung",
    ausloeser: (fertig: number, gesamt: number) => `Einrichtung · ${fertig} von ${gesamt}`,
    ausloeserFertig: "Einrichtung · abgeschlossen",
    fortschritt: (fertig: number, gesamt: number) => `${fertig} von ${gesamt} Schritten erledigt`,
    fertig: "Alles Wichtige ist eingerichtet. Die Liste erkennt selbst, was erledigt ist.",
    optionalTitel: "Optional",
    spaeter: "Später erinnern",
    schliessen: "Schließen",
    schliessenHilfe: "Die Liste bleibt über das Kontomenü wieder zu öffnen.",
    hilfeLink: "Hilfe zur Einrichtungsliste",
    hilfe: {
      titel: "Einrichtungsliste wieder öffnen",
      einleitung: "Die Einrichtungsliste erscheint unten links in der Seitenleiste und führt durch die wichtigsten ersten Schritte. Sie ist nur für globale Verwalter sichtbar und erkennt selbst, was schon erledigt ist.",
      schritteTitel: "So öffnen Sie die Liste wieder",
      schritte: [
        "Öffnen Sie unten links in der Seitenleiste das Kontomenü (Ihr Name oder Avatar).",
        "Wählen Sie „Einrichtungsliste anzeigen“.",
        "Die Liste erscheint wieder in der Seitenleiste. Der Fortschritt bleibt erhalten, denn er wird aus Ihren Daten abgeleitet.",
      ],
      hinweisTitel: "Gut zu wissen",
      hinweise: [
        "„Später erinnern“ blendet die Liste vorübergehend aus, „Schließen“ dauerhaft. Beides gilt nur für Ihr Konto.",
        "Ist alles erledigt, steht in der Seitenleiste „Einrichtung · abgeschlossen“. Fehlt der Eintrag im Kontomenü, ist die Liste bereits sichtbar oder Ihr Konto ist kein globaler Verwalter.",
      ],
    },
    laden: "Einrichtung wird geladen …",
    fehler: "Der Stand der Einrichtung konnte nicht geladen werden.",
    willkommen: {
      titel: "Willkommen bei Carraway",
      text: "Die Einrichtungsliste führt Sie in wenigen Schritten durch das Wichtigste. Sie erkennt selbst, was schon erledigt ist.",
      start: "Liste öffnen",
      spaeter: "Später",
    },
    schritte: {
      mail: {
        titel: "Mailversand einrichten",
        text: "Ohne eigenen Mailserver gehen keine Einladungen und Berichtsanforderungen per Mail. Richten Sie ihn ein und senden Sie sich eine Testmail.",
        aktion: "Mail einrichten",
        untested: "Der Zugang ist gespeichert. Senden Sie sich noch eine Testmail.",
      },
      fund: { titel: "Ersten Fonds anlegen", text: "Der Fonds ist der Rahmen für Portfolio, Kapital und Berichte.", aktion: "Fonds anlegen" },
      investment: { titel: "Unternehmen und Beteiligung erfassen", text: "Mit einer ersten Beteiligung bekommen Portfolio und Kennzahlen Daten.", aktion: "Beteiligung erfassen" },
      users: {
        titel: "Benutzer einladen",
        text: "Laden Sie die Personen ein, die mitarbeiten sollen.",
        aktion: "Benutzer einladen",
        mailMissing: "Ohne Mailserver geht die Einladung nur über einen vertraulichen Link, den Sie selbst weitergeben.",
        mailEinrichten: "Mailversand einrichten",
      },
      roles: { titel: "Rollen je Fonds prüfen", text: "Legen Sie fest, wer welchen Fonds sehen und bearbeiten darf.", aktion: "Rollen prüfen" },
      import: { titel: "Daten importieren", text: "Übernehmen Sie vorhandene Daten aus einer Excel-Datei.", aktion: "Import öffnen" },
      report: { titel: "Ersten Bericht erzeugen", text: "Prüfen Sie, ob der Bericht Ihren Erwartungen entspricht.", aktion: "Berichte öffnen" },
    } as Record<string, { titel: string; text: string; aktion: string; untested?: string; mailMissing?: string; mailEinrichten?: string }>,
    gruende: {
      needs_fund: "Legen Sie zuerst einen Fonds an.",
      needs_users: "Laden Sie zuerst Benutzer ein.",
    } as Record<string, string>,
    modulAktion: "Öffnen",
  },
};
