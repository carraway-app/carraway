/**
 * Die Person zur früheren Freitext-Angabe „Betreuung“ eines Deals: nur, wenn genau ein Name der Auswahl passt
 * (ohne Unterschied in Schreibweise und Leerzeichen). Bei keinem oder mehreren Treffern entscheidet die Auswahl von Hand.
 */
export function passendePerson<P extends { name: string }>(betreuung: string | null | undefined, personen: readonly P[], sprache: string): P | undefined {
  if (!betreuung) return undefined;
  const vergleichsname = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase(sprache);
  const treffer = personen.filter((p) => vergleichsname(p.name) === vergleichsname(betreuung));
  return treffer.length === 1 ? treffer[0] : undefined;
}
