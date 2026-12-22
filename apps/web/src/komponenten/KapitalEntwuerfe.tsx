import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Feld, Hinweis, Seitenpanel, Status, Tabelle, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { kapitalEntwuerfe, useKapitalEntwurfVerwerfen, type KapitalEntwurf } from "../api/kapitalbewegungen";
import { useSprache, useT } from "../i18n";
import { kapitalTexte } from "../i18n/kapitalbewegung";
import { DATENSPRACHE } from "../lib/datensprache";
import { useRechte } from "../lib/rechte";
import { formatBetragCent } from "../lib/zahl";
import { FehlerHinweis } from "./FehlerHinweis";

const KapitalFreigabeDialog = lazy(() => import("./KapitalFreigabe").then((m) => ({ default: m.KapitalFreigabeDialog })));

type Art = KapitalEntwurf["art"];

/** Kurzbezeichnung eines Entwurfs: bei Abruf und Ausschüttung die Bewegungsart aus der Eingabe, sonst die Art des Entwurfs. */
export function entwurfBezeichnung(e: Pick<KapitalEntwurf, "art" | "eingabe">, sprache: "de" | "en") {
  const t = kapitalTexte[sprache].entwuerfe;
  const bewegungsart = (e.eingabe as { art?: unknown }).art;
  if (e.art === "fondsbewegung" && (bewegungsart === "abruf" || bewegungsart === "ausschuettung")) return t.bewegungsart[bewegungsart];
  return t.art[e.art];
}

/**
 * Kapitalbuchungen, die auf Freigabe warten (Issue #611). Freigeben ab Rolle Freigeber, nicht für Urheber und nicht zweimal von derselben
 * Person; verwerfen ab Rolle Bearbeiter. Die API prüft beides, die Oberfläche blendet nur aus, was sicher abgelehnt würde.
 */
export function KapitalEntwuerfe({ fondsId, waehrung, arten, stand }: { fondsId: string; waehrung: string; arten?: Art[]; stand?: string }) {
  const sprache = useSprache();
  const t = kapitalTexte[sprache].entwuerfe;
  const { ich, darf } = useRechte();
  const { data, error } = useQuery(kapitalEntwuerfe(fondsId));
  const allgemein = useT();
  const [pruefen, setPruefen] = useState<string | null>(null);
  const [meldung, setMeldung] = useState("");
  const [verwerfen, setVerwerfen] = useState<KapitalEntwurf | null>(null);
  if (stand) return null;
  const liste = (data?.entwuerfe ?? []).filter((e) => !arten || arten.includes(e.art));
  if (!liste.length && !error && !meldung) return null;
  const istFreigeber = darf("freigeber", fondsId, "finanzen");
  const kannVerwerfen = darf("bearbeiter", fondsId, "finanzen");
  const eigener = (e: KapitalEntwurf) => Boolean(ich && (e.erstelltVon === ich.id || e.entwurfUrheber.includes(ich.id)));
  const schonFreigegeben = (e: KapitalEntwurf) => Boolean(ich && e.freigaben.some((f) => f.von === ich.id));

  const spalten: TabelleSpalte<KapitalEntwurf>[] = [
    { schluessel: "art", kopf: t.spalten.art, zelle: (e) => entwurfBezeichnung(e, sprache) },
    { schluessel: "valuta", kopf: t.spalten.valuta, zelle: (e) => <span className="app-zahl">{formatDatum(e.valuta, sprache)}</span> },
    { schluessel: "betrag", kopf: t.spalten.betrag, zahl: true, zelle: (e) => (e.betrag === null ? "" : formatBetragCent(e.betrag, sprache, waehrung)) },
    { schluessel: "details", kopf: t.spalten.details, zelle: (e) => <EntwurfDetails entwurf={e} waehrung={waehrung} /> },
    { schluessel: "erfasst", kopf: t.spalten.erfasst, zelle: (e) => <span lang={DATENSPRACHE}>{e.erstelltVonName ?? t.unbekannt}</span> },
    { schluessel: "freigaben", kopf: t.spalten.freigaben, zelle: (e) => <Status variante="pruefung">{t.freigabestand(e.freigaben.length, e.benoetigteFreigaben)}</Status> },
    {
      schluessel: "aktion",
      kopf: t.spalten.aktion,
      zelle: (e) => {
        const name = entwurfBezeichnung(e, sprache);
        const valuta = formatDatum(e.valuta, sprache);
        return (
          <div className="app-aktionen__knoepfe">
            {istFreigeber && eigener(e) ? <span className="app-leer-text">{t.eigener}</span> : null}
            {istFreigeber && !eigener(e) && schonFreigegeben(e) ? <span className="app-leer-text">{t.schonFreigegeben}</span> : null}
            {istFreigeber && !eigener(e) && !schonFreigegeben(e) ? (
              <Button variante="sekundaer" aria-label={t.pruefenFuer(name, valuta)} onClick={() => { setMeldung(""); setPruefen(e.id); }}>{allgemein.bewertungen.freigabe.pruefen}</Button>
            ) : null}
            {kannVerwerfen ? <Button variante="ruhig" aria-label={t.verwerfenFuer(name, valuta)} onClick={() => setVerwerfen(e)}>{t.verwerfen}</Button> : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="app-gruppe" aria-labelledby={`entwuerfe-${fondsId}`}>
      <h3 id={`entwuerfe-${fondsId}`} className="cw-t-label">{t.titel}</h3>
      <p className="app-leer-text">{t.hinweis}</p>
      <FehlerHinweis fehler={error} />
      {meldung ? <p role="status">{meldung}</p> : null}
      {pruefen ? <Suspense fallback={null}>
        <KapitalFreigabeDialog key={pruefen} fondsId={fondsId} entwurfId={pruefen} waehrung={waehrung} onSchliessen={() => setPruefen(null)}
          onFertig={(e) => { setMeldung(e.meldung); setPruefen(null); }} />
      </Suspense> : null}
      {liste.length ? <Tabelle dicht beschriftung={t.tabelle} spalten={spalten} zeilen={liste} zeilenSchluessel={(e) => e.id} /> : null}
      {verwerfen ? <VerwerfenDialog fondsId={fondsId} entwurf={verwerfen} onSchliessen={() => setVerwerfen(null)} /> : null}
    </div>
  );
}

/** Investor (bei einer Aufteilung auf eine Organisation), sonst Zahl der Investoren; dazu der Grund eines Stornos. */
function EntwurfDetails({ entwurf, waehrung }: { entwurf: KapitalEntwurf; waehrung: string }) {
  const sprache = useSprache();
  const t = kapitalTexte[sprache].entwuerfe;
  const aufteilung = entwurf.pruefwerte.aufteilung;
  const grund = (entwurf.eingabe as { grund?: unknown }).grund;
  // Der wieder abrufbare Teil erweitert den Abrufrahmen (Issue #614); wer freigibt, soll ihn sehen.
  const wieder = (entwurf.eingabe as { wiederabrufbar?: unknown }).wiederabrufbar;
  return (
    <span lang={DATENSPRACHE}>
      {aufteilung.length === 1 ? `${aufteilung[0]!.investor ?? t.unbekannt}: ${formatBetragCent(aufteilung[0]!.betrag, sprache, waehrung)}` : aufteilung.length > 1 ? t.investoren(aufteilung.length) : null}
      {typeof grund === "string" && grund ? <><br />{t.grundKurz}: {grund}</> : null}
      {typeof wieder === "string" && wieder ? <><br />{t.wiederabrufbar(formatBetragCent(wieder, sprache, waehrung))}</> : null}
    </span>
  );
}

export function VerwerfenDialog({ fondsId, entwurf, onSchliessen, onVerworfen }: { fondsId: string; entwurf: KapitalEntwurf; onSchliessen: () => void; onVerworfen?: () => void }) {
  const sprache = useSprache();
  const t = kapitalTexte[sprache].entwuerfe;
  const gemeinsam = useT().gemeinsam;
  const verwerfen = useKapitalEntwurfVerwerfen(fondsId);
  const [grund, setGrund] = useState("");
  return (
    <Seitenpanel titel={t.verwerfenTitel} onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{gemeinsam.abbrechen}</Button>
      <Button type="submit" form="panel-komponenten-kapitalentwuerfe-1" variante="gefahr" beschaeftigt={verwerfen.isPending}>{t.verwerfen}</Button>
    </>}>
      <h2 className="cw-t-untertitel">{t.verwerfenTitel}</h2>
      <p className="app-leer-text">{entwurfBezeichnung(entwurf, sprache)} · {formatDatum(entwurf.valuta, sprache)}</p>
      <Hinweis>{t.verwerfenText}</Hinweis>
      <form id="panel-komponenten-kapitalentwuerfe-1"
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void verwerfen.mutateAsync({ entwurfId: entwurf.id, ...(grund.trim() ? { grund: grund.trim() } : {}) }).then(onVerworfen ?? onSchliessen, () => undefined);
        }}
      >
        <FehlerHinweis fehler={verwerfen.error} />
        <Feld label={t.grund} maxLength={500} value={grund} onChange={(e) => setGrund(e.target.value)} />
      </form>
    </Seitenpanel>
  );
}

/** Hinweis am Kapitalstand (gilt auch für die Kapitalkonten derselben Seite): offene Entwürfe sind nicht enthalten. */
export function EntwuerfeNichtEnthalten({ fondsId, stand }: { fondsId: string; stand?: string }) {
  const sprache = useSprache();
  const { data } = useQuery(kapitalEntwuerfe(fondsId));
  const anzahl = data?.entwuerfe.length ?? 0;
  if (stand || anzahl === 0) return null;
  return <Hinweis>{kapitalTexte[sprache].entwuerfe.kapitalkonto(anzahl)}</Hinweis>;
}
