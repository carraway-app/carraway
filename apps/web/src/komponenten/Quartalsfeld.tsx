import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Auswahl, Button, FilterChips, Leer, formatDatum } from "@carraway/ui";
import type { QuartalFonds } from "../api/quartal";
import { useSprache, useT } from "../i18n";
import { feldSummen, feldzeile, type Feldzeile, type Feldzelle } from "../lib/quartalsfeld";
import { QUARTALSSTUFEN, type Quartalsstufe } from "../lib/quartalsschritt";
import { firmaZiel } from "../lib/firma";
import { useFensterbreite } from "../lib/fensterbreite";
import { useRechte } from "../lib/rechte";
import { letzterFonds, merkeFonds } from "../zustand";
import { FehlerHinweis } from "./FehlerHinweis";
import { useQuartalsschritte, type ArbeitsraumZeile } from "./Quartalsschritte";
import { Skelettzeilen } from "./Skelett";

/**
 * Quartal eines Fonds je Unternehmen: eine Zeile je Beteiligung, eine Spalte je Stufe. Der eigene nächste Schritt ist ein Knopf im Feld und
 * öffnet dieselbe Aktion wie der Bewertungsarbeitsraum. Fonds und Filter stehen in der Adresse.
 */

const route = getRouteApi("/quarter");

/** Ganze Tage seit dem Zeitpunkt, nie negativ. */
const tageSeit = (zeitpunkt: string) => Math.max(0, Math.floor((Date.now() - Date.parse(zeitpunkt)) / 86_400_000));

export function Quartalsfeld({ fonds, stichtag }: { fonds: readonly QuartalFonds[]; stichtag: string }) {
  const t = useT().arbeit.quartal.feld;
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  // Nur Fonds, deren Bewertungen die Person sehen darf; ohne sie gibt es den Arbeitsraum nicht.
  const waehlbar = fonds.filter((f) => f.stages.valuations);
  // Ohne Wahl in der Adresse: der zuletzt gewählte Fonds, sonst der erste mit Unternehmen zum Stichtag.
  const zuletzt = letzterFonds();
  const gewaehlt = waehlbar.find((f) => f.fundId === suche.fonds) ?? waehlbar.find((f) => f.fundId === zuletzt)
    ?? waehlbar.find((f) => (f.companies ?? 0) > 0 || (f.stages.valuations?.draft ?? 0) > 0) ?? waehlbar[0];
  if (!gewaehlt) return null;
  return (
    <section className="app-karte app-quartalsfeld" aria-labelledby="quartalsfeld-titel">
      <div className="app-quartalsfeld__kopf">
        <h2 id="quartalsfeld-titel" className="cw-t-untertitel">{t.titel}</h2>
        <Auswahl label={t.fonds} kompakt value={gewaehlt.fundId}
          onChange={(e) => {
            merkeFonds(e.target.value);
            void navigate({ search: (alt) => ({ ...alt, fonds: e.target.value }), replace: true });
          }}>
          {waehlbar.map((f) => <option key={f.fundId} value={f.fundId}>{f.fundName}</option>)}
        </Auswahl>
      </div>
      <Feldinhalt key={`${gewaehlt.fundId}:${stichtag}`} fondsId={gewaehlt.fundId} stichtag={stichtag} />
    </section>
  );
}

function Feldinhalt({ fondsId, stichtag }: { fondsId: string; stichtag: string }) {
  const alle = useT();
  const t = alle.arbeit.quartal.feld;
  const band = alle.runde.arbeitsraum.band;
  const sprache = useSprache();
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  const { darf } = useRechte();
  const schmal = useFensterbreite("(max-width: 599px)");
  const ablauf = useQuartalsschritte(fondsId, stichtag);
  const qc = useQueryClient();
  // Schritte aus dem Feld ändern auch die Summen darunter; sie laden mit, sobald sich der Arbeitsraum geändert hat.
  const standVon = useRef(ablauf.dataUpdatedAt);
  useEffect(() => {
    if (standVon.current && ablauf.dataUpdatedAt > standVon.current) void qc.invalidateQueries({ queryKey: ["quartal"] });
    standVon.current = ablauf.dataUpdatedAt;
  }, [ablauf.dataUpdatedAt, qc]);

  const stufen: readonly Quartalsstufe[] = darf("betrachter", fondsId, "meldewesen") ? QUARTALSSTUFEN : QUARTALSSTUFEN.slice(0, -1);
  const zeilen = (ablauf.data?.zeilen ?? []).map((z) => feldzeile(z, ablauf.naechster(z)?.schritt ?? null, stufen));
  const summen = feldSummen(zeilen, stufen);
  const ansicht = suche.ansicht ?? "alle";
  const sichtbar = zeilen.filter((x) => (ansicht === "meine" ? x.beiMir : ansicht === "offen" ? x.offen : true));
  const erster = sichtbar.find((x) => x.beiMir) ?? zeilen.find((x) => x.beiMir);

  /** Öffnet den Dialog des nächsten Schritts; freigegeben wird darin erst nach dem Ansehen. */
  const oeffneNaechsten = () => {
    if (erster) (ablauf.naechster(erster.z)?.eintrag.onClick as (() => void) | undefined)?.();
  };

  const zelle = (x: Feldzeile<ArbeitsraumZeile>, c: Feldzelle) => {
    switch (c.art) {
      case "erledigt":
        return <span className="app-quartalsfeld__zelle app-quartalsfeld__zelle--erledigt"><span aria-hidden="true">✓</span><span className="cw-nur-lesen">{t.erledigt}</span></span>;
      case "schritt": {
        const n = ablauf.naechster(x.z);
        if (!n) return null;
        return (
          <Button variante="sekundaer" groesse="s" className="app-quartalsfeld__knopf" disabled={n.eintrag.deaktiviert ?? false}
            onClick={n.eintrag.onClick} aria-label={t.schrittFuer(n.eintrag.label, x.z.organisation)}>
            {n.eintrag.label}
          </Button>
        );
      }
      case "wartet":
        return <span className="app-quartalsfeld__zelle app-quartalsfeld__zelle--wartet">{c.seit ? t.wartetSeit(t.wartetAuf[c.auf]!, tageSeit(c.seit)) : t.wartetAuf[c.auf]}</span>;
      case "leer":
        return <span className="app-quartalsfeld__zelle app-quartalsfeld__zelle--leer"><span className="cw-nur-lesen">{t.leer}</span></span>;
    }
  };
  const name = (z: ArbeitsraumZeile) => (
    <>
      <Link title={z.organisation} {...firmaZiel({ beteiligungId: z.beteiligungId, organisationId: z.organisationId, fondsId }, { stichtag })}>{z.organisation}</Link>
      {z.aktiv ? null : <span className="app-quartalsfeld__zusatz">{alle.runde.arbeitsraum.nichtAktiv}</span>}
    </>
  );
  const beschriftung = t.tabelle(formatDatum(stichtag, sprache));

  return (
    <>
      <FehlerHinweis fehler={ablauf.error ?? ablauf.aktion.error} />
      {ablauf.isPending ? <Skelettzeilen anzahl={5} /> : null}
      {ablauf.data && zeilen.length === 0 ? <Leer kompakt titel={t.keineUnternehmen} /> : null}
      {zeilen.length > 0 ? (
        <>
          <div className="app-quartalsfeld__stand">
            <dl className="app-quartalsfeld__zahlen">
              <div><dt>{t.beiIhnen(summen.beiMir)}</dt><dd className="app-zahl app-quartalsfeld__eigene">{summen.beiMir}</dd></div>
              <div><dt>{t.wartenAufAndere(summen.wartet)}</dt><dd className="app-zahl">{summen.wartet}</dd></div>
              <div><dt>{t.erledigtKurz}</dt><dd className="app-zahl">{t.von(summen.erledigt, summen.gesamt)}</dd></div>
            </dl>
            {erster ? <Button groesse="s" onClick={oeffneNaechsten}>{t.naechstenOeffnen}</Button> : null}
          </div>
          <FilterChips aria-label={t.filter} wert={ansicht} chips={[{ id: "alle", label: t.alle }, { id: "meine", label: t.meine }, { id: "offen", label: t.offen }]}
            onWechsel={(id) => void navigate({ search: (alt) => ({ ...alt, ansicht: id === "meine" || id === "offen" ? id : undefined }), replace: true })} />
          {sichtbar.length === 0 ? <Leer kompakt titel={t.keineTreffer} /> : schmal ? (
            <ul className="app-quartalsfeld__karten" aria-label={beschriftung}>
              {sichtbar.map((x) => (
                <li key={x.z.beteiligungId}>
                  <h3 className="app-quartalsfeld__name">{name(x.z)}</h3>
                  <dl>
                    {stufen.map((s, i) => (
                      <div key={s}><dt>{band.stufen[s]}</dt><dd>{zelle(x, x.zellen[i]!)}</dd></div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          ) : (
            <div className="app-quartalsfeld__rahmen">
              <table className="app-quartalsfeld__tabelle">
                <caption className="cw-nur-lesen">{beschriftung}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t.unternehmen}</th>
                    {stufen.map((s, i) => (
                      <th key={s} scope="col">
                        <span>{band.stufen[s]}</span>
                        <span className="app-quartalsfeld__anzahl" aria-hidden="true">{summen.jeStufe[i]} / {summen.zeilen}</span>
                        <span className="cw-nur-lesen">, {t.erledigtVon(summen.jeStufe[i]!, summen.zeilen)}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sichtbar.map((x) => (
                    <tr key={x.z.beteiligungId}>
                      <th scope="row">{name(x.z)}</th>
                      {stufen.map((s, i) => <td key={s}>{zelle(x, x.zellen[i]!)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
      {ablauf.dialogElement}
    </>
  );
}
