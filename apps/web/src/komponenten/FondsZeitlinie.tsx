import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatBetrag, formatDatum } from "@carraway/ui";
import { fondsZeitlinie, ladeZeitlinie } from "../api/abfragen";
import { useSprache, useT } from "../i18n";
import { firmaZiel } from "../lib/firma";
import { FehlerHinweis } from "./FehlerHinweis";
import Zeitlinie, { type ZeitlinieEreignis, type ZeitliniePunkt } from "./zeitlinie/Zeitlinie";

type Daten = NonNullable<ReturnType<typeof useQuery<Awaited<ReturnType<typeof ladeZeitlinie>>>>["data"]>;
type Ereignis = Daten["ereignisse"][number];

const GRUPPE = { entry: "einstieg", exit: "ausstieg", write_off: "ausstieg", round: "runde", value_change: "wertaenderung", capital_call: "kapital", distribution: "kapital" } as const;
type Gruppe = (typeof GRUPPE)[keyof typeof GRUPPE];
const GRUPPEN: readonly Gruppe[] = ["einstieg", "ausstieg", "runde", "wertaenderung", "kapital"];

/** Verlauf des Fonds: Portfoliowert je Quartalsende und die bedeutsamen Ereignisse. Rechte, Stichtag und Wissensstand entscheidet der Server. */
export default function FondsZeitlinie({ fondsId, stichtag, stand }: { fondsId: string; stichtag?: string | undefined; stand?: string | undefined }) {
  const t = useT();
  const z = t.zeitlinie;
  const sprache = useSprache();
  const abfrage = useQuery(fondsZeitlinie(fondsId, stichtag, stand));
  const [aus, setAus] = useState<ReadonlySet<string>>(() => new Set());
  const d = abfrage.data;
  if (!d) return abfrage.isError ? <FehlerHinweis fehler={abfrage.error} /> : <p className="app-leer-text" role="status">{z.laedt}</p>;

  const betrag = (wert: string) => formatBetrag(wert, sprache, { waehrung: d.waehrung });
  const zeit = { ...(stichtag ? { stichtag } : {}), ...(stand ? { stand } : {}) };
  const punkte: ZeitliniePunkt[] = d.punkte.map((p) => ({
    datum: p.stichtag,
    wert: Number(p.portfoliowert),
    text: betrag(p.portfoliowert),
    quelle: z.quelleFonds,
    ...(p.nav === null ? {} : { nav: betrag(p.nav) }),
  }));
  const ersterEinstieg = d.ereignisse.find((e) => e.kategorie === "entry")?.id;

  const zuEreignis = (e: Ereignis): ZeitlinieEreignis => {
    const gruppe = GRUPPE[e.kategorie as keyof typeof GRUPPE];
    const marke = {
      entry: z.marken.einstieg,
      exit: z.marken.exit,
      write_off: z.marken.abschreibung,
      round: z.marken.runde,
      value_change: Number(e.betrag) >= Number(e.vorherigerBetrag) ? z.marken.aufwertung : z.marken.abwertung,
      capital_call: z.marken.abruf,
      distribution: z.marken.ausschuettung,
    }[e.kategorie as keyof typeof GRUPPE];
    const rang = { entry: e.id === ersterEinstieg ? 100 : 30, exit: 80, write_off: 80, round: 25, value_change: 55, capital_call: 20, distribution: 45 }[e.kategorie as keyof typeof GRUPPE];
    const firma = e.organisationId || e.beteiligungId ? firmaZiel({ organisationId: e.organisationId, beteiligungId: e.beteiligungId, fondsId }, zeit) : null;
    return {
      id: e.id,
      datum: e.datum,
      art: gruppe,
      artText: marke,
      titel: e.name ? `${marke}: ${[e.name, e.rundenname].filter(Boolean).join(", ")}` : marke,
      betrag: e.betrag === null ? undefined : betrag(e.betrag),
      zusatz: e.kategorie === "value_change" && e.betrag !== null && e.vorherigerBetrag !== null ? z.wertaenderungText(betrag(e.vorherigerBetrag), betrag(e.betrag)) : undefined,
      link: firma ? { label: z.zumUnternehmen, ziel: firma } : { label: z.zuKapital, ziel: { to: "/funds/$fundId/capital", params: { fundId: fondsId }, search: zeit } },
      rang,
      marke: { titel: marke, zusatz: e.name && e.name.length <= 24 ? e.name : e.betrag === null ? formatDatum(e.datum, sprache) : betrag(e.betrag) },
    };
  };
  const ereignisse = d.ereignisse.map(zuEreignis);
  const erster = punkte[0];
  const letzter = punkte.at(-1);

  return (
    <Zeitlinie
      alternative={erster && letzter
        ? z.alternativeFonds(punkte.length, formatDatum(erster.datum, sprache), erster.text, formatDatum(letzter.datum, sprache), letzter.text)
        : z.alternativeEreignisse(ereignisse.length)}
      wertName={z.portfoliowert}
      stichtag={d.stichtag}
      punkte={punkte}
      ereignisse={ereignisse.filter((e) => !aus.has(e.art))}
      arten={GRUPPEN.filter((g) => ereignisse.some((e) => e.art === g)).map((g) => ({ id: g, label: z.fondsArten[g], aktiv: !aus.has(g) }))}
      onArt={(id) => setAus((alt) => { const neu = new Set(alt); if (neu.has(id)) neu.delete(id); else neu.add(id); return neu; })}
      hinweis={punkte.some((p) => p.nav) ? <p className="app-zeitlinie__notiz">{z.navNurGespeichert}</p> : null}
    />
  );
}
