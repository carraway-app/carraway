/**
 * Quartalsablauf einer Beteiligung zum Stichtag: welche Stufen erreicht sind und welche Schritte die angemeldete Person als Nächstes tun kann.
 * Eine Funktion für den Bewertungsarbeitsraum, die Spalte „Nächster Schritt“ im Portfolio und das Quartalsband der Beteiligung.
 */

/** Ausschnitt einer Zeile des Bewertungsarbeitsraums, den der Ablauf braucht. */
export interface QuartalsZeile {
  aktiv: boolean;
  memoOffen: boolean;
  meldelaufId?: string | null | undefined;
  abfrage?: { status: string } | null | undefined;
  entwurf?: {
    erstelltVon: string;
    entwurfUrheber?: readonly string[] | null | undefined;
    bewertungsfreigaben: number;
    freigaben: readonly { von: string }[];
    bogen?: unknown;
    ereignisbewertung?: boolean | null | undefined;
  } | null | undefined;
  freigegeben?: { bogen?: unknown } | null | undefined;
}

export interface QuartalsKontext {
  /** Kennung der angemeldeten Person. */
  ich: string | null;
  schreiben: boolean;
  kennzahlen: boolean;
  planen: boolean;
  freigeber: boolean;
  /** Die Prüfung der Runde führt die Beteiligung (Memo möglich, auch ohne offenes Memo). */
  pruefposition?: boolean;
}

export type QuartalsSchritt =
  | "abfragePruefen"
  | "bogenPruefen"
  | "freigeben"
  | "memo"
  | "bewerten"
  | "freierWert"
  | "bogenLesen"
  | "aendern"
  | "verwerfen"
  | "korrigierenBogen"
  | "korrigierenWert"
  | "planen";

/** Die angemeldete Person kann den Entwurf freigeben: nicht selbst erstellt, nicht am Bogen beteiligt, bei zwei Freigaben noch nicht freigegeben. */
export function freigabeBeiMir(z: QuartalsZeile, k: QuartalsKontext): boolean {
  const e = z.entwurf;
  return Boolean(!z.memoOffen && e && k.freigeber && k.ich && e.erstelltVon !== k.ich && !e.entwurfUrheber?.includes(k.ich)
    && (e.bewertungsfreigaben !== 2 || !e.freigaben.some((f) => f.von === k.ich)));
}

/** Alle Schritte in der Reihenfolge ihres Vorrangs; der erste ist der nächste Schritt. Ohne Rechte oder bei nicht aktiven Beteiligungen leer. */
export function quartalsSchritte(z: QuartalsZeile, k: QuartalsKontext): QuartalsSchritt[] {
  const s: QuartalsSchritt[] = [];
  const beiMir = freigabeBeiMir(z, k);
  if (z.abfrage?.status === "eingereicht" && k.kennzahlen) s.push("abfragePruefen");
  if (z.entwurf && beiMir) s.push(z.entwurf.bogen ? "bogenPruefen" : "freigeben");
  if (k.schreiben && z.entwurf && (z.memoOffen || k.pruefposition)) s.push("memo");
  if (!z.entwurf && !z.freigegeben && k.schreiben && z.aktiv) s.push("bewerten", "freierWert");
  if ((z.entwurf ?? z.freigegeben)?.bogen && !beiMir) s.push("bogenLesen");
  if (z.entwurf && !z.entwurf.bogen && !z.entwurf.ereignisbewertung) {
    if (k.schreiben) s.push("aendern");
    if (k.freigeber) s.push("verwerfen");
  }
  // Eine erledigte Bewertung hat keinen nächsten Schritt; korrigiert wird wahlweise mit Bogen oder freiem Wert (im Zeilenmenü).
  if (z.freigegeben && !z.entwurf && k.schreiben) s.push("korrigierenBogen", "korrigierenWert");
  if (!z.abfrage && k.planen && z.aktiv && !z.entwurf && !z.freigegeben) s.push("planen");
  return s;
}

/** Schritte, die den Ablauf voranbringen; Lesen, Ändern, Verwerfen und Korrigieren sind keine nächsten Schritte. */
const VORAN: ReadonlySet<QuartalsSchritt> = new Set(["abfragePruefen", "bogenPruefen", "freigeben", "memo", "bewerten", "planen"]);

/** Der nächste Schritt außerhalb des Arbeitsraums: der erste Schritt, der den Ablauf voranbringt, sonst keiner. */
export function naechsterSchritt(z: QuartalsZeile, k: QuartalsKontext): QuartalsSchritt | null {
  return quartalsSchritte(z, k).find((s) => VORAN.has(s)) ?? null;
}

export const QUARTALSSTUFEN = ["werteDa", "werteBestaetigt", "bewertet", "freigegeben", "imMeldelauf"] as const;
export type Quartalsstufe = (typeof QUARTALSSTUFEN)[number];

/**
 * Erreichte Stufen im Quartal: Werte vorhanden (Abfrage eingereicht), Werte bestätigt, Bewertet (Entwurf), Freigegeben, Im Meldelauf.
 * Eine spätere Stufe schließt die früheren ein; eine Bewertung ohne Abfrage zählt die Werte als vorhanden.
 * Gibt die Anzahl erreichter Stufen zurück (0 bis 5).
 */
export function erreichteStufen(z: QuartalsZeile): number {
  if (z.meldelaufId) return 5;
  if (z.freigegeben && !z.entwurf) return 4;
  if (z.entwurf) return 3;
  if (z.abfrage?.status === "bestaetigt") return 2;
  if (z.abfrage?.status === "eingereicht") return 1;
  return 0;
}
