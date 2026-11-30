import type { onboardingBereichDe } from "./bereich.onboarding";

/** Britisches Englisch, Bereich „onboarding“ (siehe `bereich.onboarding.ts`). */
export const onboardingBereichEn: typeof onboardingBereichDe = {
  onboarding: {
    titel: "Setup",
    ausloeser: (fertig, gesamt) => `Setup · ${fertig} of ${gesamt}`,
    ausloeserFertig: "Setup · complete",
    fortschritt: (fertig, gesamt) => `${fertig} of ${gesamt} steps done`,
    fertig: "Everything important is set up. The list detects on its own what is done.",
    optionalTitel: "Optional",
    spaeter: "Remind me later",
    schliessen: "Close",
    schliessenHilfe: "You can open the list again from the account menu.",
    laden: "Loading setup …",
    fehler: "The setup status could not be loaded.",
    willkommen: {
      titel: "Welcome to Carraway",
      text: "The setup list guides you through the essentials in a few steps. It detects on its own what is already done.",
      start: "Open the list",
      spaeter: "Later",
    },
    schritte: {
      mail: {
        titel: "Set up outgoing mail",
        text: "Without your own mail server, invitations and report requests cannot be sent by email. Set it up and send yourself a test mail.",
        aktion: "Set up mail",
        untested: "The server details are saved. Send yourself a test mail next.",
      },
      fund: { titel: "Create the first fund", text: "The fund is the frame for portfolio, capital and reports.", aktion: "Create a fund" },
      investment: { titel: "Add a company and an investment", text: "A first investment gives the portfolio and metrics something to show.", aktion: "Add an investment" },
      users: {
        titel: "Invite users",
        text: "Invite the people who should work with Carraway.",
        aktion: "Invite users",
        mailMissing: "Without a mail server, an invitation works only through a confidential link that you pass on yourself.",
        mailEinrichten: "Set up outgoing mail",
      },
      roles: { titel: "Review roles per fund", text: "Decide who may see and edit which fund.", aktion: "Review roles" },
      import: { titel: "Import data", text: "Bring in existing data from an Excel file.", aktion: "Open import" },
      report: { titel: "Create the first report", text: "Check that the report meets your expectations.", aktion: "Open reports" },
    },
    gruende: {
      needs_fund: "Create a fund first.",
      needs_users: "Invite users first.",
    },
    modulAktion: "Open",
  },
};
