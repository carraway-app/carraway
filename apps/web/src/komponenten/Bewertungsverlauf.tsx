import { lazy, Suspense } from "react";
import { Markdown, Tabelle, formatBetrag, formatDatum, type TabelleSpalte } from "@carraway/ui";
import type { BeteiligungDetail } from "../api/abfragen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { begruendungAnzeigen } from "../lib/bewertungstexte";
import { wertPunkte } from "./akte/wertpunkte";

const Zeitlinie = lazy(() => import("./zeitlinie/Zeitlinie"));

type Bewertung = BeteiligungDetail["bewertungsverlauf"][number];

/**
 * Bewertungsverlauf: die Werte als Zeitlinie (Treppe, mit Textfassung und Tabellenansicht), darunter alle Bewertungen mit Methode und Begründung.
 */
export function Bewertungsverlauf({ d }: { d: BeteiligungDetail }) {
  const t = useT();
  const sprache = useSprache();
  const v = t.beteiligung.verlauf;
  const reihe = d.bewertungsverlauf.filter((w) => w.stichtag <= d.stichtag);
  const punkte = wertPunkte(d, t, sprache);
  const erste = punkte[0];
  const letzte = punkte.at(-1);
  const betrag = (wert: string) => formatBetrag(wert, sprache, { waehrung: d.fonds.waehrung });

  const spalten: TabelleSpalte<Bewertung>[] = [
    { schluessel: "stichtag", kopf: v.spalten.stichtag, zelle: (w) => formatDatum(w.stichtag, sprache) },
    { schluessel: "wert", kopf: v.spalten.wert, zahl: true, zelle: (w) => betrag(w.wert) },
    { schluessel: "methode", kopf: v.spalten.methode, zelle: (w) => aufzaehlung(t.bewertungMethode, w.methode) },
    { schluessel: "begruendung", kopf: v.spalten.begruendung, umbruch: "vorschau", zelle: (w) => (w.begruendung ? <Markdown text={begruendungAnzeigen(w.begruendung, undefined, t, sprache)} /> : t.gemeinsam.keinWert) },
  ];

  if (!erste || !letzte) {
    return (
      <section className="app-karte">
        <div className="app-karte__kopf"><h2 className="cw-t-untertitel app-karte__titel">{v.titel}</h2></div>
        <p className="app-leer-text">{v.keine}</p>
      </section>
    );
  }
  return (
    <>
      <Suspense fallback={<p className="app-leer-text" role="status">{t.zeitlinie.laedt}</p>}>
      <Zeitlinie
        titel={v.titel}
        alternative={v.alternative(punkte.length, formatDatum(erste.datum, sprache), erste.text, formatDatum(letzte.datum, sprache), letzte.text)}
        wertName={t.zeitlinie.wert}
        stichtag={d.stichtag}
        punkte={punkte}
        ereignisse={[]}
      />
      </Suspense>
      <section className="app-karte">
        <div className="app-karte__kopf"><h2 className="cw-t-untertitel app-karte__titel">{t.zeitlinie.alleBewertungen}</h2></div>
        <Tabelle beschriftung={v.titel} spalten={spalten} zeilen={reihe} zeilenSchluessel={(w) => w.stichtag} />
      </section>
    </>
  );
}
