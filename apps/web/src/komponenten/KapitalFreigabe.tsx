import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, Fakten, Hinweis, Tabelle, formatDatum } from "@carraway/ui";
import { kapitalEntwuerfe, useKapitalEntwurfFreigeben, type KapitalEntwurf } from "../api/kapitalbewegungen";
import { useSprache, useT } from "../i18n";
import { kapitalTexte } from "../i18n/kapitalbewegung";
import { DATENSPRACHE } from "../lib/datensprache";
import { useFreigabeTasten } from "../lib/freigabetasten";
import { useRechte } from "../lib/rechte";
import { formatBetragCent } from "../lib/zahl";
import "./Freigabe.css";
import type { FreigabeErgebnis, Freigabehuelle } from "./Freigabeansicht";
import { FehlerHinweis } from "./FehlerHinweis";
import { entwurfBezeichnung, VerwerfenDialog } from "./KapitalEntwuerfe";
import { Skelettzeilen } from "./Skelett";

/** Freigabeansicht eines Entwurfs einer Kapitalbuchung: Art, Betrag, Valuta, Aufteilung je Investor und erfassende Person. */
export function KapitalFreigabe({ fondsId, entwurfId, waehrung, huelle, onFertig, onWeiter, nurWeiter = false, tasten = false, hinweis }: {
  fondsId: string;
  entwurfId: string;
  waehrung: string;
  huelle: Freigabehuelle;
  onFertig: (ergebnis: FreigabeErgebnis) => void;
  onWeiter?: ((ergebnis: FreigabeErgebnis) => void) | undefined;
  nurWeiter?: boolean;
  tasten?: boolean;
  hinweis?: string | undefined;
}) {
  const alle = useT();
  const w = alle.bewertungen.freigabe;
  const sprache = useSprache();
  const t = kapitalTexte[sprache].entwuerfe;
  const { ich, darf } = useRechte();
  const { data, error, isPending } = useQuery(kapitalEntwuerfe(fondsId));
  const freigeben = useKapitalEntwurfFreigeben(fondsId);
  const [verwerfen, setVerwerfen] = useState(false);
  const e = data?.entwuerfe.find((x) => x.id === entwurfId);

  const eigener = Boolean(e && ich && (e.erstelltVon === ich.id || e.entwurfUrheber.includes(ich.id)));
  const schon = Boolean(e && ich && e.freigaben.some((f) => f.von === ich.id));
  const sperrgrund = !e ? null
    : !darf("freigeber", fondsId, "finanzen") ? alle.rechte.braucht(alle.rolle.freigeber!)
    : eigener ? t.eigener : schon ? t.schonFreigegeben : null;
  const kannFreigeben = Boolean(e) && sperrgrund === null;
  const kannVerwerfen = Boolean(e) && darf("bearbeiter", fondsId, "finanzen");
  const titel = e ? w.titel(`${entwurfBezeichnung(e, sprache)} ${formatDatum(e.valuta, sprache)}`) : w.pruefen;

  function ausfuehren(weiter: boolean, x: KapitalEntwurf) {
    if (!kannFreigeben || freigeben.isPending) return;
    const name = entwurfBezeichnung(x, sprache);
    const ergebnis: FreigabeErgebnis = { art: "freigegeben", meldung: x.freigaben.length + 1 < x.benoetigteFreigaben ? w.erteiltWeitere(name) : w.erteilt(name) };
    // Über das Versprechen: Die Ansicht kann schon abgebaut sein, wenn der Eintrag aus der Liste verschwindet. Fehler zeigt `freigeben.error`.
    const danach = weiter && onWeiter ? onWeiter : onFertig;
    void freigeben.mutateAsync(x.id).then(() => danach(ergebnis), () => undefined);
  }
  useFreigabeTasten(tasten && !verwerfen, {
    f: e && kannFreigeben ? () => ausfuehren(Boolean(onWeiter), e) : undefined,
    z: kannVerwerfen ? () => setVerwerfen(true) : undefined,
  });

  const betrag = (wert: string) => formatBetragCent(wert, sprache, waehrung);
  const eingabe = (e?.eingabe ?? {}) as { grund?: unknown; wiederabrufbar?: unknown };
  const inhalt = <>
    {hinweis ? <p role="status" className="app-freigabe__meldung">{hinweis}</p> : null}
    <FehlerHinweis fehler={error ?? freigeben.error} />
    {isPending ? <Skelettzeilen anzahl={4} /> : null}
    {data && !e ? <Hinweis>{w.nichtOffen}</Hinweis> : null}
    {e ? <div className="app-freigabe">
      <dl className="app-freigabe__werte">
        <div><dt>{t.spalten.betrag}</dt><dd><strong className="app-zahl">{e.betrag === null ? alle.gemeinsam.keinWert : betrag(e.betrag)}</strong></dd></div>
        <div><dt>{t.spalten.valuta}</dt><dd><strong className="app-zahl">{formatDatum(e.valuta, sprache)}</strong></dd></div>
      </dl>
      <Fakten eintraege={[
        { id: "art", label: t.spalten.art, wert: entwurfBezeichnung(e, sprache) },
        ...(typeof eingabe.grund === "string" && eingabe.grund ? [{ id: "grund", label: t.grundKurz, wert: eingabe.grund }] : []),
        ...(typeof eingabe.wiederabrufbar === "string" && eingabe.wiederabrufbar ? [{ id: "wieder", label: t.spalten.details, wert: t.wiederabrufbar(betrag(eingabe.wiederabrufbar)) }] : []),
        { id: "erfasst", label: w.erfasstVon, wert: <span lang={DATENSPRACHE}>{e.erstelltVonName ?? t.unbekannt}</span> },
        { id: "freigaben", label: w.freigaben, wert: t.freigabestand(e.freigaben.length, e.benoetigteFreigaben) },
      ]} />
      {e.pruefwerte.aufteilung.length ? <Tabelle dicht beschriftung={t.aufteilungTitel} zeilen={e.pruefwerte.aufteilung.map((a, i) => ({ ...a, i }))} zeilenSchluessel={(a) => String(a.i)} spalten={[
        { schluessel: "investor", kopf: t.aufteilungTitel, zeilenkopf: true, zelle: (a) => <span lang={DATENSPRACHE}>{a.investor ?? t.unbekannt}</span> },
        { schluessel: "betrag", kopf: t.spalten.betrag, zahl: true, zelle: (a) => betrag(a.betrag) },
      ]} /> : null}
    </div> : null}
    {sperrgrund ? <Hinweis>{sperrgrund}</Hinweis> : null}
    {verwerfen && e ? <VerwerfenDialog fondsId={fondsId} entwurf={e} onSchliessen={() => setVerwerfen(false)}
      onVerworfen={() => { setVerwerfen(false); onFertig({ art: "verworfen", meldung: w.verworfen(entwurfBezeichnung(e, sprache)) }); }} /> : null}
  </>;

  const knopf = (text: string, taste: string | null) => <>{text}{tasten && taste ? <kbd className="app-taste" aria-hidden="true">{taste}</kbd> : null}</>;
  const aktionen = e ? <>
    {kannVerwerfen ? <Button variante="ruhig" onClick={() => setVerwerfen(true)} aria-keyshortcuts={tasten ? "z" : undefined}>{knopf(t.verwerfen, "Z")}</Button> : null}
    {nurWeiter && onWeiter ? null : <Button variante={onWeiter ? "sekundaer" : "primaer"} beschaeftigt={freigeben.isPending} disabled={!kannFreigeben}
      onClick={() => ausfuehren(false, e)}>{knopf(t.freigeben, onWeiter ? null : "F")}</Button>}
    {onWeiter ? <Button beschaeftigt={freigeben.isPending} disabled={!kannFreigeben} onClick={() => ausfuehren(true, e)} aria-keyshortcuts={tasten ? "f" : undefined}>{knopf(w.weiter, "F")}</Button> : null}
  </> : null;
  return <>{huelle({ titel, inhalt, aktionen })}</>;
}

export function KapitalFreigabeDialog({ onSchliessen, ...props }: Omit<Parameters<typeof KapitalFreigabe>[0], "huelle"> & { onSchliessen: () => void }) {
  const t = useT();
  return <KapitalFreigabe {...props} huelle={({ titel, inhalt, aktionen }) => (
    <Dialog titel={titel} breit scrollbarerInhalt onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.schliessen}</Button>
      {aktionen}
    </>}>{inhalt}</Dialog>
  )} />;
}
