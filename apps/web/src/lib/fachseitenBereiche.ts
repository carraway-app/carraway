/**
 * Bereich, den eine Fachseite des Fonds (`fondsseiten.ts`) zum Lesen braucht; leer: jede Person mit einer Rolle am Fonds. Schlüssel ist der Pfadteil
 * hinter dem Fonds. Der Rahmen nutzt das beim Wechsel des Fonds: dieselbe Seite im anderen Fonds, wenn die Person dort den Bereich hat.
 */
export const FACHSEITEN: Readonly<Record<string, string>> = {
  vouchers: "finanzen",
  "interest-runs": "finanzen",
  accounting: "finanzen",
  reports: "berichte",
  settings: "",
  capital: "finanzen",
  investors: "fondsverwaltung",
  documents: "dokumente",
  journal: "finanzen",
  filings: "meldewesen",
  "capital-source": "finanzen",
  // Erweiterung (Zuordnung von Bankumsätzen): braucht zusätzlich den Bereich Portfolio, das prüft die Seite selbst.
  "booking-matches": "finanzen",
};
