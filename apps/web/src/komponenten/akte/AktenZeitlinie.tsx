import { useMemo, useState } from "react";
import { formatBetrag, formatDatum } from "@carraway/ui";
import type { BeteiligungDetail } from "../../api/abfragen";
import { useSprache, useT } from "../../i18n";
import { FehlerHinweis } from "../FehlerHinweis";
import Zeitlinie, { type ZeitlinieEreignis } from "../zeitlinie/Zeitlinie";
import { wertPunkte } from "./wertpunkte";
import { useEreignisse, type ChronikProps, type Ereignis } from "./ereignisse";

/** Im Diagramm stehen standardmäßig nur diese Arten; die übrigen lassen sich zuschalten (und laden erst dann). */
export const BEDEUTSAME_ARTEN = ["zahlung", "bewertung", "runde"] as const;

const RUECKFLUSS_ARTEN = new Set(["rueckfluss", "dividende", "zinszahlung", "tilgung"]);

/**
 * Investierter Betrag als Treppe aus den Auszahlungen (Stornos heben sich auf). Ergibt die Reihe nicht den Betrag der Kennzahl, wird kein Verlauf
 * behauptet: Die Kennzahl steht dann nur zum Stichtag.
 */
export function investiertReihe(d: BeteiligungDetail): { datum: string; wert: number; betrag: string }[] {
  const auszahlungen = d.vorgaenge.filter((v) => v.art === "auszahlung" && !v.ohneGeldfluss && v.valuta <= d.stichtag).sort((a, b) => a.valuta.localeCompare(b.valuta));
  // In Cent gerechnet, damit sich keine Rundungsfehler aufsummieren.
  const cent = (betrag: string | number) => Math.round(Number(betrag) * 100);
  const jeTag = new Map<string, number>();
  let summe = 0;
  for (const v of auszahlungen) {
    summe += cent(v.betrag);
    jeTag.set(v.valuta, summe);
  }
  const reihe = [...jeTag].map(([datum, c]) => ({ datum, wert: c / 100, betrag: (c / 100).toFixed(2) }));
  const kennzahl = d.kennzahlen.investiert.wert;
  if (kennzahl === null || reihe.length === 0 || summe === cent(kennzahl)) return reihe;
  return [{ datum: d.stichtag, wert: Number(kennzahl), betrag: String(kennzahl) }];
}

/** Ereignisse der Chronik als Ereignisse der Zeitlinie mit Rang und Beschriftung der wichtigsten. */
export function zeitlinienEreignisse(ereignisse: readonly Ereignis[], d: BeteiligungDetail, t: ReturnType<typeof useT>, sprache: ReturnType<typeof useSprache>, artLabel: (art: string) => string): ZeitlinieEreignis[] {
  const z = t.zeitlinie;
  const betrag = (wert: string) => formatBetrag(wert, sprache, { waehrung: d.fonds.waehrung });
  const einstieg = [...ereignisse].filter((e) => e.vorgang?.art === "auszahlung").sort((a, b) => a.datum.localeCompare(b.datum))[0]?.schluessel;
  const bewertungen = ereignisse.filter((e) => e.wert !== undefined).sort((a, b) => a.datum.localeCompare(b.datum));
  const aenderung = new Map<string, "aufwertung" | "abwertung">();
  for (let i = 1; i < bewertungen.length; i++) {
    const vorher = Number(bewertungen[i - 1]!.wert);
    const neu = Number(bewertungen[i]!.wert);
    if (vorher !== 0 && Math.abs(neu - vorher) / Math.abs(vorher) >= 0.2) aenderung.set(bewertungen[i]!.schluessel, neu > vorher ? "aufwertung" : "abwertung");
  }
  return ereignisse.map((e) => {
    const rueckfluss = e.vorgang && RUECKFLUSS_ARTEN.has(e.vorgang.art);
    const wechsel = aenderung.get(e.schluessel);
    const marke =
      e.schluessel === einstieg ? { titel: z.marken.einstieg, zusatz: betrag(e.vorgang!.betrag) }
      : wechsel ? { titel: z.marken[wechsel], zusatz: betrag(e.wert!) }
      : rueckfluss ? { titel: z.marken.rueckfluss, zusatz: betrag(e.vorgang!.betrag) }
      : e.art === "runde" ? { titel: z.marken.runde, zusatz: e.titel.length > 24 ? formatDatum(e.datum, sprache) : e.titel }
      : undefined;
    return {
      id: e.schluessel,
      datum: e.datum,
      art: e.art,
      artText: artLabel(e.art),
      titel: e.titel,
      betrag: e.vorgang ? betrag(e.vorgang.betrag) : e.wert !== undefined ? betrag(e.wert) : undefined,
      zusatz: e.zusatz,
      link: e.link,
      rang: e.schluessel === einstieg ? 100 : wechsel ? 60 : rueckfluss ? 40 : e.art === "runde" ? 30 : e.art === "zahlung" ? 25 : e.art === "bewertung" ? 20 : 10,
      marke,
    };
  });
}

/** Zeitlinie der Position: Werte, investierter Betrag und die Ereignisse der Chronik (gleiche Rechte, Stichtag, Wissensstand und Erweiterungen). */
export function AktenZeitlinie({ d, quellen, ziel, zusatz, gewaehlt, onWahl, ohneStandHinweis }: ChronikProps & { gewaehlt?: string | null; onWahl?: (id: string) => void; ohneStandHinweis?: boolean }) {
  const t = useT();
  const sprache = useSprache();
  const [eigene, setEigene] = useState<ReadonlySet<string>>(() => new Set(BEDEUTSAME_ARTEN));
  const [eigeneWahl, setEigeneWahl] = useState<string | null>(null);
  const wahl = gewaehlt !== undefined ? gewaehlt : eigeneWahl;
  // Ein in der Liste gewählter Eintrag zeigt sich auch dann im Diagramm, wenn seine Art dort abgewählt ist (Kennungen beginnen mit der Art).
  const artDerWahl = wahl ? ART_DER_KENNUNG[wahl.split(":")[0]!] ?? (wahl.startsWith("z:") ? wahl.split(":")[1] : undefined) : undefined;
  const aktiv = useMemo(() => new Set([...eigene, ...(artDerWahl ? [artDerWahl] : [])]), [eigene, artDerWahl]);
  const { ereignisse, waehlbar, artLabel, fehler, mitStand } = useEreignisse({ d, quellen, ziel, zusatz, nur: aktiv });

  const punkte = wertPunkte(d, t, sprache);
  const erste = punkte[0];
  const letzte = punkte.at(-1);
  const investiert = investiertReihe(d);
  const gezeigt = zeitlinienEreignisse(ereignisse.filter((e) => aktiv.has(e.art)), d, t, sprache, artLabel);
  const alternative = erste && letzte
    ? t.beteiligung.verlauf.alternative(punkte.length, formatDatum(erste.datum, sprache), erste.text, formatDatum(letzte.datum, sprache), letzte.text)
    : t.zeitlinie.alternativeEreignisse(gezeigt.length);

  return (
    <Zeitlinie
      alternative={alternative}
      wertName={t.zeitlinie.wert}
      stichtag={d.stichtag}
      punkte={punkte}
      ereignisse={gezeigt}
      bezug={investiert.length ? { name: t.zeitlinie.investiert, punkte: investiert.map((p) => ({ datum: p.datum, wert: p.wert, text: formatBetrag(p.betrag, sprache, { waehrung: d.fonds.waehrung }) })) } : undefined}
      arten={waehlbar.map((id) => ({ id, label: artLabel(id), aktiv: aktiv.has(id) }))}
      onArt={(id) => setEigene((alt) => { const neu = new Set(alt); if (neu.has(id)) neu.delete(id); else neu.add(id); return neu; })}
      gewaehlt={wahl}
      onWahl={(id) => { setEigeneWahl(id); onWahl?.(id); }}
      hinweis={
        <>
          {mitStand && !ohneStandHinweis ? <p className="app-zeitlinie__notiz">{t.tabs.chronik.mitStand}</p> : null}
          <FehlerHinweis fehler={fehler} />
        </>
      }
    />
  );
}

/** Erster Teil der Kennung eines Ereignisses (`ereignisse.ts`) zur Art. */
const ART_DER_KENNUNG: Record<string, string> = { v: "zahlung", b: "bewertung", r: "runde", d: "dokument", k: "kennzahlen", q: "abfrage", p: "protokoll", a: "aktivitaet", t: "aufgabe" };
