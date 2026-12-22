import { lazy, Suspense, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, Fakten, Hinweis, Markdown, formatDatum } from "@carraway/ui";
import { beteiligungBewertungen, bewertungsarbeitsraum, type BewertungZeile } from "../api/abfragen";
import { useBewertungAktion } from "../api/mutationen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { begruendungAnzeigen } from "../lib/bewertungstexte";
import { useNamen } from "../lib/namen";
import { useRechte } from "../lib/rechte";
import { useFreigabeTasten } from "../lib/freigabetasten";
import { formatBetragCent } from "../lib/zahl";
import { formatZeitpunkt } from "../lib/zeit";
import "./Freigabe.css";
import { BogenInhalt } from "./Bewertungsbogen";
import { formatDifferenz } from "./Bewertungsrichtlinie";
import { FehlerHinweis } from "./FehlerHinweis";
import { Skelettzeilen } from "./Skelett";

const EntwurfAendernDialog = lazy(() => import("../seiten/Bewertungsrunde").then((m) => ({ default: m.EntwurfAendernDialog })));
const RichtlinienBogen = lazy(() => import("./Bewertungsrichtlinie").then((m) => ({ default: m.RichtlinienBogen })));

/** Rahmen der Ansicht: Dialog über einer Liste oder Spalte neben ihr. Die Aktionen stehen außerhalb des rollenden Inhalts. */
export type Freigabehuelle = (teile: { titel: string; inhalt: ReactNode; aktionen: ReactNode }) => ReactNode;

export interface FreigabeErgebnis {
  art: "freigegeben" | "verworfen";
  /** Satz zur Bestätigung. */
  meldung: string;
}

/**
 * Freigabeansicht einer Bewertung: bisheriger und neuer Wert, Grundlage, Hinweise, erfassende Person und Stand der Freigaben. Freigeben gibt es nur
 * hier; wer darf, entscheidet weiter der Server.
 */
export function BewertungFreigabe({ fondsId, beteiligungId, bewertungId, stichtag, organisation, organisationId, huelle, onFertig, onWeiter, nurWeiter = false, tasten = false, hinweis }: {
  fondsId: string;
  beteiligungId: string;
  bewertungId: string;
  stichtag: string;
  organisation: string;
  organisationId: string;
  huelle: Freigabehuelle;
  /** Nach Freigeben oder Verwerfen. */
  onFertig: (ergebnis: FreigabeErgebnis) => void;
  /** „Freigeben und weiter“: der nächste Eintrag, der bei der angemeldeten Person liegt. Ohne Funktion gibt es keinen. */
  onWeiter?: ((ergebnis: FreigabeErgebnis) => void) | undefined;
  /** Nur „Freigeben und weiter“ anbieten (in Listen, die ohnehin nachrücken). */
  nurWeiter?: boolean;
  /** Tasten F (freigeben) und Z (verwerfen). */
  tasten?: boolean;
  /** Bestätigung des vorigen Schritts. */
  hinweis?: string | undefined;
}) {
  const t = useT();
  const sprache = useSprache();
  const b = t.bewertungen;
  const w = b.freigabe;
  const { ich, darf } = useRechte();
  const liste = useQuery(beteiligungBewertungen(beteiligungId));
  const raum = useQuery(bewertungsarbeitsraum(fondsId, stichtag));
  const aktion = useBewertungAktion();
  const [verwerfen, setVerwerfen] = useState(false);
  const [aendern, setAendern] = useState(false);
  const zeile = liste.data?.find((z) => z.id === bewertungId);
  const person = useNamen([zeile?.erstelltVon]);

  const offen = zeile?.status === "entwurf";
  const darfFreigeben = darf("freigeber", fondsId, "portfolio");
  const darfBearbeiten = darf("bearbeiter", fondsId, "portfolio");
  const eigenerBogen = Boolean(zeile?.bogen && ich?.id === zeile.erstelltVon && darfBearbeiten);
  // Wer den Ausgangswert als Ausnahme übernommen hat, gibt ebenfalls nicht frei.
  const selbst = ich !== undefined && zeile !== undefined && (zeile.erstelltVon === ich.id || zeile.entwurfUrheber?.includes(ich.id) || zeile.bogen?.referenceExceptionBy === ich.id);
  const abgeloest = zeile?.ereignisbewertung && liste.data?.find((e) => e.stichtag === zeile.stichtag && e.ereignisbewertung && (e.status === "entwurf" || e.status === "freigegeben"))?.id !== zeile.id;
  const erteilt = zeile?.freigaben?.length ?? 0;
  const noetig = zeile?.bewertungsfreigaben ?? 1;
  const sperrgrund = !zeile ? null
    : selbst ? t.rechte.vierAugenBewertung
    : !darfFreigeben ? t.rechte.braucht(aufzaehlung(t.rolle, "freigeber"))
    : abgeloest ? b.ereignisAbgeloest
    : noetig === 2 && zeile.freigaben?.some((x) => x.von === ich?.id) ? b.weiterePerson : null;
  const kannVerwerfen = offen && !zeile.ereignisbewertung && (darfFreigeben || eigenerBogen);
  const kannAendern = offen && !zeile.ereignisbewertung && (zeile.bogen ? eigenerBogen : darfBearbeiten);
  const kannFreigeben = offen && sperrgrund === null;

  function freigeben(weiter: boolean) {
    if (!kannFreigeben || aktion.isPending) return;
    const ergebnis: FreigabeErgebnis = { art: "freigegeben", meldung: erteilt + 1 < noetig ? w.erteiltWeitere(organisation) : w.erteilt(organisation) };
    // Über das Versprechen: Die Ansicht kann schon abgebaut sein, wenn der Eintrag aus der Liste verschwindet. Fehler zeigt `aktion.error`.
    const danach = weiter && onWeiter ? onWeiter : onFertig;
    void aktion.mutateAsync({ id: bewertungId, aktion: "freigeben" }).then(() => danach(ergebnis), () => undefined);
  }
  useFreigabeTasten(tasten && !verwerfen && !aendern, {
    f: kannFreigeben ? () => freigeben(Boolean(onWeiter)) : undefined,
    z: kannVerwerfen ? () => setVerwerfen(true) : undefined,
  });

  const waehrung = raum.data?.waehrung ?? "EUR";
  const betrag = (wert: string) => formatBetragCent(wert, sprache, waehrung);
  const titel = zeile?.bogen ? `${b.bogen.titel(zeile.bogen.policyVersion)} · ${organisation}` : w.titel(organisation);
  const inhalt = <>
    {hinweis ? <p role="status" className="app-freigabe__meldung">{hinweis}</p> : null}
    <FehlerHinweis fehler={liste.error ?? aktion.error} />
    {liste.isPending ? <Skelettzeilen anzahl={4} /> : null}
    {liste.data && !offen ? <Hinweis>{w.nichtOffen}</Hinweis> : null}
    {zeile ? angaben(zeile) : null}
    {zeile?.bogen ? <BogenInhalt zeile={zeile} bogen={zeile.bogen} waehrung={waehrung} fondsId={fondsId} /> : null}
    {offen && sperrgrund ? <Hinweis>{sperrgrund}</Hinweis> : null}
    {verwerfen ? <Dialog titel={w.verwerfenTitel} onSchliessen={() => setVerwerfen(false)} aktionen={<>
      <Button variante="sekundaer" onClick={() => setVerwerfen(false)}>{t.gemeinsam.abbrechen}</Button>
      <Button variante="gefahr" beschaeftigt={aktion.isPending} onClick={() => void aktion.mutateAsync({ id: bewertungId, aktion: "verwerfen" }).then(
        () => { setVerwerfen(false); onFertig({ art: "verworfen", meldung: w.verworfen(organisation) }); }, () => undefined)}>{b.verwerfen}</Button>
    </>}><p>{w.verwerfenText}</p><FehlerHinweis fehler={aktion.error} /></Dialog> : null}
    {aendern && zeile ? <Suspense fallback={null}>
      {zeile.bogen
        ? <RichtlinienBogen id={beteiligungId} organisationId={organisationId} organisation={organisation} fondsId={fondsId} stichtag={zeile.stichtag} vorlageZeile={zeile} waehrung={waehrung} schliessen={() => setAendern(false)} />
        : <EntwurfAendernDialog entwurf={{ ...zeile, organisation, organisationId }} onSchliessen={() => setAendern(false)} />}
    </Suspense> : null}
  </>;

  function angaben(zeile: BewertungZeile) {
    const vorher = zeile.vorwert;
    const differenz = vorher ? Number(zeile.wert) - Number(vorher.wert) : null;
    const prozent = vorher && Number(vorher.wert) !== 0 ? (differenz! / Number(vorher.wert)) * 100 : null;
    const position = raum.data?.pruefung?.positionen.find((p) => p.beteiligungId === beteiligungId);
    const reihe = raum.data?.zeilen.find((z) => z.beteiligungId === beteiligungId);
    const hinweise = [
      reihe?.ersteBewertung ? t.runde.arbeitsraum.ersteBewertung : null,
      reihe?.letzteRunde && reihe.referenzStichtag && reihe.letzteRunde > reihe.referenzStichtag ? b.richtlinie.neueRunde : null,
      reihe?.memoOffen ? (position?.memo?.notiz ? b.pruefung.begruendungFehlt : b.pruefung.memoFehlt) : null,
      position?.grossePosition ? b.pruefung.grossePosition : null,
      zeile.ereignisbewertung ? b.ereignisEntwurf : null,
    ].filter((x): x is string => Boolean(x));
    const methode = aufzaehlung(t.bewertungMethode, zeile.methode);
    return <div className="app-freigabe">
      <dl className="app-freigabe__werte">
        <div>
          <dt>{vorher ? `${w.geltend}, ${formatDatum(vorher.stichtag, sprache)}` : w.geltend}</dt>
          <dd><strong className="app-zahl">{vorher ? betrag(vorher.wert) : t.gemeinsam.keinWert}</strong>
            <span>{vorher ? aufzaehlung(t.bewertungMethode, vorher.methode) : w.keinBisher}</span></dd>
        </div>
        <div>
          <dt>{`${w.neu}, ${formatDatum(zeile.stichtag, sprache)}`}</dt>
          <dd><strong className="app-zahl app-freigabe__neu">{betrag(zeile.wert)}</strong><span>{methode}</span></dd>
        </div>
        <div>
          <dt>{w.veraenderung}</dt>
          <dd><strong className="app-zahl">{differenz === null ? t.gemeinsam.keinWert : formatDifferenz(differenz, sprache, waehrung)}</strong>
            {prozent === null ? null : <span className="app-zahl">{`${prozent > 0 ? "+" : ""}${prozent.toLocaleString(sprache === "en" ? "en-GB" : "de-DE", { maximumFractionDigits: 1 })} %`}</span>}</dd>
        </div>
      </dl>
      <Fakten eintraege={[{ id: "begruendung", label: b.spalten.begruendung, wert: zeile.begruendung?.trim() ? <Markdown text={begruendungAnzeigen(zeile.begruendung, zeile.bogen?.policyVersion, t, sprache)} /> : w.begruendungFehlt }]} />
      <Fakten eintraege={[
        { id: "beleg", label: w.beleg, wert: zeile.grundlage?.trim() || w.keinBeleg },
        ...(hinweise.length ? [{ id: "hinweise", label: w.hinweise, wert: <ul className="app-liste-klein">{hinweise.map((x) => <li key={x}>{x}</li>)}</ul> }] : []),
        { id: "erfasst", label: w.erfasstVon, wert: `${person(zeile.erstelltVon) ?? t.gemeinsam.keinWert}, ${formatZeitpunkt(zeile.erfasstAm, sprache)}` },
        ...(zeile.status === "entwurf" ? [{ id: "freigaben", label: w.freigaben, wert: erteilt + 1 < noetig ? w.standWeitere(erteilt, noetig) : w.standLetzte(erteilt, noetig) }] : []),
      ]} />
    </div>;
  }

  const knopf = (text: string, taste: string | null) => <>{text}{tasten && taste ? <kbd className="app-taste" aria-hidden="true">{taste}</kbd> : null}</>;
  const aktionen = offen ? <>
    {kannVerwerfen ? <Button variante="ruhig" onClick={() => setVerwerfen(true)} aria-keyshortcuts={tasten ? "z" : undefined}>{knopf(b.verwerfen, "Z")}</Button> : null}
    {kannAendern ? <Button variante="sekundaer" onClick={() => setAendern(true)}>{t.runde.aendern}</Button> : null}
    {nurWeiter && onWeiter ? null : <Button variante={onWeiter ? "sekundaer" : "primaer"} beschaeftigt={aktion.isPending} disabled={!kannFreigeben}
      onClick={() => freigeben(false)} aria-keyshortcuts={tasten && !onWeiter ? "f" : undefined}>{knopf(b.freigeben, onWeiter ? null : "F")}</Button>}
    {onWeiter ? <Button beschaeftigt={aktion.isPending} disabled={!kannFreigeben} onClick={() => freigeben(true)} aria-keyshortcuts={tasten ? "f" : undefined}>{knopf(w.weiter, "F")}</Button> : null}
  </> : null;
  return <>{huelle({ titel, inhalt, aktionen })}</>;
}

/** Die Freigabeansicht als Dialog über einer Liste. */
export function BewertungFreigabeDialog({ onSchliessen, ...props }: Omit<Parameters<typeof BewertungFreigabe>[0], "huelle"> & { onSchliessen: () => void }) {
  const t = useT();
  return <BewertungFreigabe {...props} huelle={({ titel, inhalt, aktionen }) => (
    <Dialog titel={titel} breit scrollbarerInhalt onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.schliessen}</Button>
      {aktionen}
    </>}>{inhalt}</Dialog>
  )} />;
}
