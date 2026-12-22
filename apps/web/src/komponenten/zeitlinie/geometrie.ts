/** Reine Rechnungen der Zeitlinie: Zeitraum, Skalen, Bündelung eng liegender Ereignisse und Platzierung der Beschriftungen ohne Überlappung. */

export type Zeitraum = "j1" | "j3" | "alle";

export const tagZahl = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

/** Beginn des sichtbaren Zeitraums: `j1`/`j3` vor dem Stichtag, `alle` beim frühesten Datum. */
export function zeitraumBeginn(zeitraum: Zeitraum, stichtag: string, daten: readonly string[]): string {
  if (zeitraum !== "alle") return `${Number(stichtag.slice(0, 4)) - (zeitraum === "j1" ? 1 : 3)}${stichtag.slice(4)}`.replace("-02-29", "-02-28");
  return daten.reduce((frueh, d) => (d < frueh ? d : frueh), stichtag);
}

/** Letzter Punkt bis zum Datum: Sein Wert gilt bis zum nächsten (Treppe), dazwischen wird nichts behauptet. */
export function punktBis<P extends { datum: string }>(punkte: readonly P[], datum: string): P | undefined {
  let treffer: P | undefined;
  for (const p of punkte) if (p.datum <= datum) treffer = p;
  return treffer;
}

export interface Rahmen {
  breite: number;
  hoehe: number;
  links: number;
  rechts: number;
  oben: number;
  unten: number;
}

export function skalen(rahmen: Rahmen, von: string, bis: string, hoechstwert: number) {
  const a = tagZahl(von);
  const spanne = Math.max(1, tagZahl(bis) - a);
  const nutzbar = rahmen.breite - rahmen.links - rahmen.rechts;
  const hoehe = rahmen.hoehe - rahmen.oben - rahmen.unten;
  const max = hoechstwert > 0 ? hoechstwert : 1;
  return {
    x: (datum: string) => rahmen.links + ((tagZahl(datum) - a) / spanne) * nutzbar,
    y: (wert: number) => rahmen.oben + hoehe - (wert / max) * hoehe,
    grund: rahmen.oben + hoehe,
  };
}

/** Treppenzug: jeder Wert gilt waagerecht bis zum nächsten Datum, der letzte bis `ende`. */
export function treppe(ecken: readonly { x: number; y: number }[], ende: number): { x: number; y: number }[] {
  const zug: { x: number; y: number }[] = [];
  ecken.forEach((e, i) => {
    if (i > 0) zug.push({ x: e.x, y: ecken[i - 1]!.y });
    zug.push(e);
  });
  const letzte = ecken.at(-1);
  if (letzte && ende > letzte.x) zug.push({ x: ende, y: letzte.y });
  return zug;
}

export const pfad = (zug: readonly { x: number; y: number }[]): string => zug.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");

export interface Buendel<E> {
  x: number;
  y: number;
  ereignisse: E[];
}

/** Fasst Ereignisse, die näher als `abstand` Pixel liegen, zu einem Punkt mit Anzahl zusammen; er sitzt beim wichtigsten. */
export function buendle<E extends { x: number; y: number; rang: number }>(ereignisse: readonly E[], abstand: number): Buendel<E>[] {
  const buendel: Buendel<E>[] = [];
  let beginn = -Infinity;
  for (const e of [...ereignisse].sort((a, b) => a.x - b.x)) {
    const letztes = buendel.at(-1);
    if (letztes && e.x - beginn < abstand) letztes.ereignisse.push(e);
    else {
      buendel.push({ x: e.x, y: e.y, ereignisse: [e] });
      beginn = e.x;
    }
  }
  const setze = (b: Buendel<E>) => {
    const wichtigstes = b.ereignisse.reduce((a, e) => (e.rang > a.rang ? e : a));
    b.x = wichtigstes.x;
    b.y = wichtigstes.y;
  };
  buendel.forEach(setze);
  // Durch das Setzen auf das wichtigste Ereignis können sich zwei Punkte berühren; diese werden auch zusammengefasst.
  for (let i = 1; i < buendel.length; ) {
    const a = buendel[i - 1]!;
    const b = buendel[i]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) < abstand - 4) {
      a.ereignisse.push(...b.ereignisse);
      setze(a);
      buendel.splice(i, 1);
      i = Math.max(1, i - 1);
    } else i++;
  }
  return buendel;
}

export interface Kasten {
  links: number;
  oben: number;
  breite: number;
  hoehe: number;
}

export interface MarkenWunsch {
  id: string;
  x: number;
  y: number;
  titel: string;
  zusatz: string;
  rang: number;
}

export interface Marke extends MarkenWunsch, Kasten {
  ueber: boolean;
}

/** Geschätzte Breite je Zeichen (großzügig, die Ziffern und fetten Buchstaben der Oberfläche passen darunter). */
export const ZEICHEN_BREITE = 7.6;
export const MARKEN_HOEHE = 36;
const ABSTAENDE = [14, 40, 68];
/** Halbe Größe des Markierungspunkts, den keine Beschriftung verdecken darf. */
const PUNKT = 11;

const schneidet = (a: Kasten, b: Kasten) => a.links < b.links + b.breite && b.links < a.links + a.breite && a.oben < b.oben + b.hoehe && b.oben < a.oben + a.hoehe;

/** Ob der Linienzug durch den Kasten läuft (in kleinen Schritten geprüft). */
function kreuzt(kasten: Kasten, zug: readonly { x: number; y: number }[]): boolean {
  for (let i = 1; i < zug.length; i++) {
    const a = zug[i - 1]!;
    const b = zug[i]!;
    const schritte = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / 4));
    for (let s = 0; s <= schritte; s++) {
      const x = a.x + ((b.x - a.x) * s) / schritte;
      const y = a.y + ((b.y - a.y) * s) / schritte;
      if (x >= kasten.links && x <= kasten.links + kasten.breite && y >= kasten.oben - 2 && y <= kasten.oben + kasten.hoehe + 2) return true;
    }
  }
  return false;
}

/** Fläche des Verbindungsstrichs zwischen Punkt und Beschriftung. */
const stielVon = (x: number, y: number, kasten: Kasten, ueber: boolean): Kasten => {
  const ende = ueber ? kasten.oben + kasten.hoehe : kasten.oben;
  return { links: x - 1, oben: Math.min(y, ende), breite: 2, hoehe: Math.abs(ende - y) };
};

/**
 * Platziert die wichtigsten Beschriftungen zuerst, über oder unter ihrem Punkt, innerhalb der Fläche. Was nirgends frei steht, ohne eine andere
 * Beschriftung, einen Punkt oder die Linie zu verdecken, bleibt ohne Beschriftung (das Ereignis steht in Karte und Tabelle).
 */
export function platziere(wuensche: readonly MarkenWunsch[], breite: number, hoehe: number, punkte: readonly { x: number; y: number }[], zug: readonly { x: number; y: number }[]): Marke[] {
  const marken: Marke[] = [];
  for (const w of [...wuensche].sort((a, b) => b.rang - a.rang)) {
    const b = Math.ceil(Math.max(w.titel.length, w.zusatz.length) * ZEICHEN_BREITE) + 4;
    if (b > breite) continue;
    const links = Math.min(Math.max(0, w.x - b / 2), breite - b);
    suche: for (const abstand of ABSTAENDE) {
      for (const ueber of [true, false]) {
        const oben = ueber ? w.y - abstand - MARKEN_HOEHE : w.y + abstand;
        const kasten = { links, oben, breite: b, hoehe: MARKEN_HOEHE };
        if (oben < 0 || oben + MARKEN_HOEHE > hoehe) continue;
        if (marken.some((m) => schneidet(kasten, m))) continue;
        if (punkte.some((p) => schneidet(kasten, { links: p.x - PUNKT, oben: p.y - PUNKT, breite: 2 * PUNKT, hoehe: 2 * PUNKT }))) continue;
        if (kreuzt(kasten, zug)) continue;
        // Kein Stiel läuft durch eine Beschriftung, weder der neue noch ein schon gesetzter.
        const stiel = stielVon(w.x, w.y, kasten, ueber);
        if (marken.some((m) => schneidet(stiel, m) || schneidet(kasten, stielVon(m.x, m.y, m, m.ueber)))) continue;
        marken.push({ ...w, ...kasten, ueber });
        break suche;
      }
    }
  }
  return marken;
}

/** Jahres- oder Quartalsmarken der Zeitachse, so weit auseinander, dass ihre Beschriftungen sich nicht berühren. */
export function achsenMarken(von: string, bis: string, x: (datum: string) => number, mindestAbstand = 56): { datum: string; text: string }[] {
  const jahre = Number(bis.slice(0, 4)) - Number(von.slice(0, 4));
  const marken: { datum: string; text: string }[] = [];
  const kandidaten: { datum: string; text: string }[] = [];
  for (let j = Number(von.slice(0, 4)); j <= Number(bis.slice(0, 4)); j++) {
    if (jahre <= 1) for (let q = 1; q <= 4; q++) kandidaten.push({ datum: `${j}-${String(q * 3 - 2).padStart(2, "0")}-01`, text: `Q${q} ${j}` });
    else kandidaten.push({ datum: `${j}-01-01`, text: String(j) });
  }
  let letzte = -Infinity;
  for (const k of kandidaten) {
    if (k.datum < von || k.datum > bis || x(k.datum) - letzte < mindestAbstand) continue;
    letzte = x(k.datum);
    marken.push(k);
  }
  return marken;
}
