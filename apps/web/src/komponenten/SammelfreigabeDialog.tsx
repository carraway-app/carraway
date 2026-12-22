import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, Fakten, Markdown, Status, Tabelle, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { portfolioEnumVonApi } from "@carraway/api/portfolio-vertrag";
import { wartendeBewertungen, type WartendeBewertung } from "../api/quartal";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { begruendungAnzeigen } from "../lib/bewertungstexte";
import { DATENSPRACHE } from "../lib/datensprache";
import { useFensterbreite } from "../lib/fensterbreite";
import { formatBetragCent } from "../lib/zahl";
import { formatDifferenz } from "./Bewertungsrichtlinie";
import { FehlerHinweis } from "./FehlerHinweis";
import { Skelettzeilen } from "./Skelett";
import "./Freigabe.css";

/** Sammelfreigabe über alle Fonds: erst die Liste mit altem und neuem Wert, dann genau diese freigeben. */
export default function SammelfreigabeDialog({ stichtag, laeuft, onFreigeben, onSchliessen }: {
  stichtag: string;
  laeuft: boolean;
  onFreigeben: (valuations: { id: string; revision: string }[]) => void;
  onSchliessen: () => void;
}) {
  const alle = useT();
  const t = alle.arbeit.quartal;
  const l = t.liste;
  const sprache = useSprache();
  const { data, error, isPending } = useQuery(wartendeBewertungen(stichtag));
  const zeilen = data?.valuations ?? [];
  // Unter 900 px passen sechs Spalten nicht: dann je Bewertung ein Block.
  const schmal = useFensterbreite("(max-width: 899px)");
  const freizugeben = zeilen.filter((z) => !z.ownDraft);
  const betrag = (wert: string, z: WartendeBewertung) => formatBetragCent(wert, sprache, z.currency);
  const spalten: TabelleSpalte<WartendeBewertung>[] = [
    { schluessel: "unternehmen", kopf: l.unternehmen, zeilenkopf: true, umbruch: "voll", zelle: (z) => <>
      <span lang={DATENSPRACHE}>{z.organization}</span><span className="app-zelle-zusatz">{z.fundName}</span>
      {z.ownDraft ? <span className="app-zelle-zusatz"><Status variante="fehlt">{l.eigener}</Status></span> : null}
    </> },
    { schluessel: "bisher", kopf: l.bisher, zahl: true, zelle: (z) => z.previousValue === null ? alle.gemeinsam.keinWert
      : <>{betrag(z.previousValue, z)}<span className="app-zelle-zusatz">{formatDatum(z.previousAsOf!, sprache)}</span></> },
    { schluessel: "neu", kopf: l.neu, zahl: true, zelle: (z) => betrag(z.value, z) },
    { schluessel: "veraenderung", kopf: l.veraenderung, zahl: true, zelle: (z) => z.previousValue === null ? alle.gemeinsam.keinWert
      : formatDifferenz(Number(z.value) - Number(z.previousValue), sprache, z.currency) },
    { schluessel: "methode", kopf: l.methode, umbruch: "voll", zelle: (z) => aufzaehlung(alle.bewertungMethode, portfolioEnumVonApi(z.method)) },
    { schluessel: "begruendung", kopf: l.begruendung, umbruch: "voll", zelle: (z) => z.justification?.trim()
      ? <Markdown text={begruendungAnzeigen(z.justification, z.policyVersion ?? undefined, alle, sprache)} /> : alle.bewertungen.freigabe.begruendungFehlt },
  ];
  return (
    <Dialog titel={t.sammelfreigabe} breit scrollbarerInhalt onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{alle.gemeinsam.abbrechen}</Button>
      <Button beschaeftigt={laeuft} disabled={!freizugeben.length} onClick={() => onFreigeben(freizugeben.map(({ id, revision }) => ({ id, revision })))}>
        {l.freigeben(freizugeben.length)}
      </Button>
    </>}>
      <div className="app-sammelfreigabe">
        <FehlerHinweis fehler={error} />
        {isPending ? <Skelettzeilen anzahl={4} /> : null}
        {data && !zeilen.length ? <p>{l.leer}</p> : null}
        {zeilen.length ? <>
          <p className="app-leer-text">{l.hinweis}</p>
          {schmal ? (
            <ul className="app-sammelfreigabe__liste" aria-label={t.sammelfreigabe}>
              {zeilen.map((z) => (
                <li key={z.id}>
                  <h3><span lang={DATENSPRACHE}>{z.organization}</span></h3>
                  <span className="app-leer-text">{z.fundName}</span>
                  <Fakten eintraege={spalten.slice(1).map((s) => ({ id: s.schluessel, label: s.kopf, wert: s.zelle(z) }))} />
                  {z.ownDraft ? <Status variante="fehlt">{l.eigener}</Status> : null}
                </li>
              ))}
            </ul>
          ) : <Tabelle dicht beschriftung={t.sammelfreigabe} spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} />}
        </> : null}
      </div>
    </Dialog>
  );
}
