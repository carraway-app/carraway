import { eq } from "drizzle-orm";
import { benutzerEinstellung } from "@carraway/db";
import type { Protokollant } from "./schreiben";
import type { Sprache } from "./sprache";
import type { Tx } from "./zeitlimit";

/**
 * Bemerkungen, die die Anwendung beim Buchen selbst schreibt (Zusage einer Tranche, Storno, Verkauf, Wandlung, Zinslauf, Übergang ins Portfolio).
 * Sie stehen in der Sprache der Person, die bucht: ihre persönliche Einstellung „Sprache“ (`benutzer_einstellung.sprache`), ohne Einstellung Deutsch.
 * Ohne angemeldete Person (Worker, `system`) bleibt es Deutsch. Die deutschen Texte sind unverändert; niemand wertet die Texte aus.
 */
const DE = {
  trancheZusage: (name: string) => `Zusage für Tranche „${name}“`,
  storno: (grund: string) => `Storno: ${grund}`,
  verzicht: (grund: string) => `Verzicht: ${grund}`,
  verkauf: (datum: string, anteil: string) => `Verkauf zum ${datum} (Anteil ${anteil})`,
  verkaeuferdarlehen: (kennung: string) => `Verkäuferdarlehen aus ${kennung}`,
  barzufluss: (kennung: string) => `${kennung}: Barzufluss`,
  kapitalabgang: "Abgang des Darlehenskapitals an den Erwerber",
  berichtigungsabgang: "Abgang der Wertberichtigung beim Verkauf",
  schlusszinsen: "Offene Zinsen bis zum Verkaufstag",
  kaufpreisanpassung: (grund: string) => `Kaufpreisanpassung: ${grund}`,
  insolvenz: "Insolvenz: Wertberichtigung auf null",
  forderungErfuellt: (art: string) => `Forderung ${art} erfüllt`,
  zinslauf: (stichtag: string, von: string, bis: string, gestundetBis: string | null) => `Zinslauf zum ${stichtag}: Zinsen ${von} bis ${bis}${gestundetBis ? `, gestundet bis ${gestundetBis}` : ""}`,
  dealZusage: "Zusage aus dem Deal",
  darlehensvertragZusage: "Zusage aus Darlehensvertrag",
  dealUebergang: "Übergang ins Portfolio",
  wandlung: {
    zinsen: (art: "ausgezahlt" | "gewandelt" | "teilweise" | "zurueckgezahlt") =>
      `Wandlung: Zinsen bis zum Cut-off (${{ ausgezahlt: "werden ausgezahlt", gewandelt: "werden gewandelt", teilweise: "teilweise gewandelt", zurueckgezahlt: "nicht gewandelt, werden zurückgezahlt" }[art]})`,
    zinszahlung: "Wandlung: Zinsen zurückgezahlt",
    tilgung: "Wandlung: Tilgung durch Wandlung in Anteile",
    spitzenbetrag: "Wandlung: Spitzenbetrag ausgezahlt",
    restZurueckgezahlt: "Wandlung: nicht gewandeltes Darlehen zurückgezahlt",
    restErlassen: "Wandlung: nicht gewandeltes Darlehen erlassen (Verzicht, ohne Geldfluss)",
    einzelheiten: (anteile: string, nominal: string, agio: string) => `(${anteile} Anteile, Nominal ${nominal} €, Agio ${agio} €)`,
    zusage: (einzelheiten: string) => `Wandlung: Zusage aus Wandlung ${einzelheiten}`,
    einlage: (einzelheiten: string) => `Wandlung: Einlage aus Wandlung ${einzelheiten}`,
    zahlenformat: "de-DE",
  },
};

export type Bemerkungen = typeof DE;

const EN: Bemerkungen = {
  trancheZusage: (name) => `Commitment for tranche “${name}”`,
  storno: (grund) => `Reversal: ${grund}`,
  verzicht: (grund) => `Waiver: ${grund}`,
  verkauf: (datum, anteil) => `Sale on ${datum} (share ${anteil})`,
  verkaeuferdarlehen: (kennung) => `Vendor loan: ${kennung}`,
  barzufluss: (kennung) => `${kennung}: cash inflow`,
  kapitalabgang: "Disposal of the loan principal to the buyer",
  berichtigungsabgang: "Disposal of the impairment on sale",
  schlusszinsen: "Outstanding interest up to the sale date",
  kaufpreisanpassung: (grund) => `Purchase price adjustment: ${grund}`,
  insolvenz: "Insolvency: impairment to zero",
  forderungErfuellt: (art) => `Receivable ${art === "treuhand" ? "escrow" : art} settled`,
  zinslauf: (stichtag, von, bis, gestundetBis) => `Interest run as of ${stichtag}: interest ${von} to ${bis}${gestundetBis ? `, deferred until ${gestundetBis}` : ""}`,
  dealZusage: "Commitment from the deal",
  darlehensvertragZusage: "Commitment from loan agreement",
  dealUebergang: "Transfer to portfolio",
  wandlung: {
    zinsen: (art) =>
      `Conversion: interest up to the cut-off (${{ ausgezahlt: "paid out", gewandelt: "converted", teilweise: "partly converted", zurueckgezahlt: "not converted, repaid" }[art]})`,
    zinszahlung: "Conversion: interest repaid",
    tilgung: "Conversion: repayment by conversion into shares",
    spitzenbetrag: "Conversion: residual amount paid out",
    restZurueckgezahlt: "Conversion: unconverted loan repaid",
    restErlassen: "Conversion: unconverted loan waived (waiver, no cash flow)",
    einzelheiten: (anteile, nominal, agio) => `(${anteile} shares, nominal €${nominal}, premium €${agio})`,
    zusage: (einzelheiten) => `Conversion: commitment from conversion ${einzelheiten}`,
    einlage: (einzelheiten) => `Conversion: contribution from conversion ${einzelheiten}`,
    zahlenformat: "en-GB",
  },
};

export const BEMERKUNGEN: Record<Sprache, Bemerkungen> = { de: DE, en: EN };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sprache der Person mit dieser ID (Akteur der Anfrage); ohne Person oder Einstellung Deutsch. */
export async function spracheDesAkteurs(tx: Tx, akteur: string): Promise<Sprache> {
  if (!UUID.test(akteur)) return "de";
  const [zeile] = await tx.select({ sprache: benutzerEinstellung.sprache }).from(benutzerEinstellung).where(eq(benutzerEinstellung.benutzerId, akteur));
  return zeile?.sprache === "en" ? "en" : "de";
}

/** Bemerkungen in der Sprache des Akteurs einer Schreibanfrage. */
export async function bemerkungenFuer(tx: Tx, protokoll: Pick<Protokollant, "akteur">): Promise<Bemerkungen> {
  return BEMERKUNGEN[await spracheDesAkteurs(tx, protokoll.akteur)];
}
