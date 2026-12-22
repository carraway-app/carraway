/** Name des Produkts am Ende jedes Titels im Browser-Tab. Die Marke eines Mandanten ändert Farben und Logo, nicht den Namen. */
export const PRODUKTNAME = "Carraway";

/** „Seite · Fonds oder Unternehmen · Carraway“: leere und doppelte Teile fallen weg. */
export function titelAus(teile: readonly (string | null | undefined)[]): string {
  const namen = [...teile, PRODUKTNAME].map((teil) => teil?.replace(/[\s\u00ad\u200b]+/g, " ").trim()).filter((teil): teil is string => Boolean(teil));
  return namen.filter((name, i) => namen.indexOf(name) === i).join(" · ");
}
