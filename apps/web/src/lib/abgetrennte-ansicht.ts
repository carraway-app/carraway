type Abrufer = (eingabe: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type Umfang = "read" | "both";
let ansicht: { abruf: Abrufer; umfang: Umfang } | undefined;
const vorlieben = new Map<string, string>();

/** Eine Erweiterung kann für dieses Dokument einen eigenen Zugang und flüchtige Anzeigeeinstellungen vorgeben. */
export function setzeAbgetrennteAnsicht(neu: NonNullable<typeof ansicht>): void {
  ansicht = neu;
}

export const abgetrennteAnsicht = () => ansicht;

export function ansichtsSpeicher() {
  return ansicht ? {
    getItem: (schluessel: string) => vorlieben.get(schluessel) ?? null,
    setItem: (schluessel: string, wert: string) => void vorlieben.set(schluessel, wert),
    removeItem: (schluessel: string) => void vorlieben.delete(schluessel),
  } : localStorage;
}
