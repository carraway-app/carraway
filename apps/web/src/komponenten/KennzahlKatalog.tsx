import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Abschnitt, Kontrollfeld, Auswahl, Button, Feld, Randnotiz, Tabelle, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { fondsListe } from "../api/abfragen";
import { heuteIso } from "../api/datum";
import { kennzahlKatalog, useAusserKraft, useDefinitionAnlegen, useVersionAnlegen, type KatalogEintrag } from "../api/kennzahlen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { kennzahlName } from "../lib/kennzahlen";
import { useRechte } from "../lib/rechte";
import { Seitenpanel } from "@carraway/ui";
import { FehlerHinweis } from "./FehlerHinweis";
import { lokaleSchwellen, normalisiereSchwellen, SchwellenFelder } from "./KennzahlSchwellen";
import { Link } from "@tanstack/react-router";

const TYPEN = ["betrag", "zahl", "prozent", "ja_nein", "text"] as const;
const KATEGORIEN = ["finanzen", "betrieb", "esg_umwelt", "esg_sozial", "esg_governance"] as const;
const PERIODIZITAETEN = ["monat", "quartal", "jahr"] as const;
const AGGREGATIONEN = ["summe", "stand", "durchschnitt"] as const;

/**
 * Verwaltung: Kennzahlenkatalog (nur globale Verwalter ändern ihn). Jede Änderung ist eine neue Version;
 * ältere Versionen bleiben sichtbar (`alle`), Werte behalten ihre Definition.
 */
export function KennzahlenBereich() {
  const t = useT();
  const sprache = useSprache();
  const c = t.kennzahlen.katalog;
  const { ich } = useRechte();
  const [alle, setAlle] = useState(false);
  const { data: katalog, error } = useQuery(kennzahlKatalog(alle));
  const { data: fondsliste } = useQuery(fondsListe());
  const [dialog, setDialog] = useState<{ version?: KatalogEintrag } | null>(null);
  const ausserKraft = useAusserKraft();
  const [fondsId, setFondsId] = useState("");
  const gewaehlterFonds = fondsId || fondsliste?.[0]?.id || "";
  const kannAendern = ich?.globalVerwalter === true;

  const spalten: TabelleSpalte<KatalogEintrag>[] = [
    { schluessel: "schluessel", kopf: c.spalten.schluessel, zelle: (d) => <code>{d.schluessel}</code> },
    { schluessel: "bezeichnung", kopf: c.spalten.bezeichnung, zelle: (d) => kennzahlName(d, sprache) },
    { schluessel: "kategorie", kopf: c.spalten.kategorie, zelle: (d) => aufzaehlung(t.kennzahlen.kategorie, d.kategorie) },
    { schluessel: "einheit", kopf: c.spalten.einheit, zelle: (d) => d.einheit || t.gemeinsam.keinWert },
    { schluessel: "typ", kopf: c.spalten.typ, zelle: (d) => aufzaehlung(t.kennzahlen.typ, d.typ) },
    { schluessel: "periodizitaet", kopf: c.spalten.periodizitaet, zelle: (d) => aufzaehlung(t.kennzahlen.periodizitaet, d.periodizitaet) },
    { schluessel: "aggregation", kopf: c.spalten.aggregation, zelle: (d) => aufzaehlung(t.kennzahlen.aggregation, d.aggregation) },
    { schluessel: "pflicht", kopf: c.spalten.pflicht, zelle: (d) => (d.pflicht ? c.ja : c.nein) },
    { schluessel: "version", kopf: c.spalten.version, zahl: true, zelle: (d) => d.katalogVersion },
    { schluessel: "gueltig", kopf: c.spalten.gueltig, zelle: (d) => c.gueltig(formatDatum(d.gueltigAb, sprache), d.gueltigBis ? formatDatum(d.gueltigBis, sprache) : null) },
    ...(kannAendern
      ? [
          {
            schluessel: "aktion",
            kopf: c.spalten.aktion,
            zelle: (d: KatalogEintrag) => {
              const neueste = !(katalog ?? []).some((x) => x.schluessel === d.schluessel && x.katalogVersion > d.katalogVersion);
              if (!neueste) return t.gemeinsam.keinWert;
              return (
                <span className="app-zusammenhang">
                  <Button variante="sekundaer" aria-label={c.neueVersionFuer(kennzahlName(d, sprache))} onClick={() => setDialog({ version: d })}>
                    {c.neueVersion}
                  </Button>
                  {d.gueltigBis === null ? (
                    <Button variante="ruhig" aria-label={c.ausserKraftFuer(kennzahlName(d, sprache))} beschaeftigt={ausserKraft.isPending} onClick={() => ausserKraft.mutate(d.schluessel)}>
                      {c.ausserKraft}
                    </Button>
                  ) : null}
                </span>
              );
            },
          } satisfies TabelleSpalte<KatalogEintrag>,
        ]
      : []),
  ];

  return (
    <>
      <Abschnitt
        titel={c.titel}
        rand={<Randnotiz>{c.einleitung}</Randnotiz>}
        aktionen={
          <>
            {kannAendern ? <Button onClick={() => setDialog({})}>{c.neu}</Button> : null}
            <label className="app-kz-schalter">
              <Kontrollfeld checked={alle} onChange={(e) => setAlle(e.target.checked)} /> {c.alleVersionen}
            </label>
          </>
        }
      >
      {error ? <FehlerHinweis fehler={error} /> : null}
      {ausserKraft.error ? <FehlerHinweis fehler={ausserKraft.error} /> : null}
      {katalog ? <Tabelle beschriftung={c.beschriftung} spalten={spalten} zeilen={katalog} zeilenSchluessel={(d) => d.id} /> : null}
      </Abschnitt>

      <Abschnitt titel={t.kennzahlen.auswahl.titel}>
        {fondsliste && fondsliste.length > 0 ? (
          <>
            <Auswahl label={c.auswahlFonds} value={gewaehlterFonds} onChange={(e) => setFondsId(e.target.value)}>
              {fondsliste.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </Auswahl>
            <Link to="/funds/$fundId/metrics" params={{ fundId: gewaehlterFonds }} search={{ tab: "auswahl" }}>{t.kennzahlen.auswahl.titel}</Link>
          </>
        ) : (
          <p className="app-leer-text">{c.keinFonds}</p>
        )}
      </Abschnitt>

      {dialog ? <DefinitionDialog {...(dialog.version ? { version: dialog.version } : {})} onSchliessen={() => setDialog(null)} /> : null}
    </>
  );
}

function DefinitionDialog({ version, onSchliessen }: { version?: KatalogEintrag; onSchliessen: () => void }) {
  const t = useT();
  const c = t.kennzahlen.katalog;
  const f = c.felder;
  const sprache = useSprache();
  const [regel, setRegel] = useState(() => lokaleSchwellen(version?.thresholds, sprache));
  const [schwellenFehler, setSchwellenFehler] = useState(false);
  const neu = useDefinitionAnlegen();
  const neueVersion = useVersionAnlegen();
  const [werte, setWerte] = useState({
    schluessel: version?.schluessel ?? "",
    bezeichnungDe: version?.bezeichnungDe ?? "",
    bezeichnungEn: version?.bezeichnungEn ?? "",
    einheit: version?.einheit ?? "",
    typ: version?.typ ?? "betrag",
    kategorie: version?.kategorie ?? "finanzen",
    periodizitaet: version?.periodizitaet ?? "quartal",
    aggregation: version?.aggregation ?? "stand",
    pflicht: version?.pflicht ?? false,
    gueltigAb: heuteIso(),
  });
  const setze = <K extends keyof typeof werte>(k: K, v: (typeof werte)[K]) => setWerte((alt) => ({ ...alt, [k]: v }));
  // Bedingte Pflicht (Issue #699): leer = keine, `runway` oder der Schlüssel einer Zahlenkennzahl mit Schwellen.
  const [bedingung, setBedingung] = useState(() => (version?.pflichtBedingung ? (version.pflichtBedingung.art === "runway" ? "runway" : version.pflichtBedingung.schluessel) : ""));
  const { data: katalog } = useQuery(kennzahlKatalog(false));
  const bezuege = (katalog ?? []).filter((k) => k.typ !== "text" && k.typ !== "ja_nein" && k.schluessel !== (version?.schluessel ?? werte.schluessel));
  const fehler = version ? neueVersion.error : neu.error;
  const titel = version ? c.dialogVersion(version.bezeichnungDe) : c.dialogNeu;

  const numerisch = werte.typ !== "ja_nein" && werte.typ !== "text";
  function senden() {
    const eingabe = normalisiereSchwellen(numerisch ? regel : null, sprache);
    if ("fehler" in eingabe) { setSchwellenFehler(true); return; }
    setSchwellenFehler(false);
    const pflichtBedingung = werte.pflicht || !bedingung ? null : bedingung === "runway" ? { art: "runway" as const } : { art: "metric" as const, schluessel: bedingung };
    if (version) {
      neueVersion.mutate(
        { schluessel: version.schluessel, json: { bezeichnungDe: werte.bezeichnungDe, bezeichnungEn: werte.bezeichnungEn, einheit: werte.einheit, periodizitaet: werte.periodizitaet, aggregation: werte.aggregation, pflicht: werte.pflicht, pflichtBedingung, gueltigAb: werte.gueltigAb, ...(eingabe.regel || version?.thresholds ? { thresholds: eingabe.regel } : {}) } },
        { onSuccess: onSchliessen },
      );
    } else {
      neu.mutate({ ...werte, gueltigAb: werte.gueltigAb, ...(pflichtBedingung ? { pflichtBedingung } : {}), ...(eingabe.regel ? { thresholds: eingabe.regel } : {}) }, { onSuccess: onSchliessen });
    }
  }

  return (
    <Seitenpanel titel={titel} onSchliessen={onSchliessen} hauptaktion={<Button type="submit" form="panel-kennzahlkatalog-1" beschaeftigt={neu.isPending || neueVersion.isPending}>{t.kennzahlen.speichern}</Button>}>
      <h2 className="cw-t-untertitel">{titel}</h2>
      {version ? <p className="app-leer-text">{c.versionHinweis}</p> : null}
      <form id="panel-kennzahlkatalog-1"
        className="app-formular"
        onSubmit={(e) => {
          e.preventDefault();
          senden();
        }}
      >
        {version ? null : <Feld label={f.schluessel} value={werte.schluessel} onChange={(e) => setze("schluessel", e.target.value)} hilfe={c.schluesselHilfe} required pattern="[a-z][a-z0-9_]{1,59}" />}
        <Feld label={f.bezeichnungDe} value={werte.bezeichnungDe} onChange={(e) => setze("bezeichnungDe", e.target.value)} required />
        <Feld label={f.bezeichnungEn} value={werte.bezeichnungEn} onChange={(e) => setze("bezeichnungEn", e.target.value)} required />
        <Feld label={f.einheit} value={werte.einheit} onChange={(e) => setze("einheit", e.target.value)} />
        {version ? null : (
          <>
            <Auswahl label={f.typ} value={werte.typ} onChange={(e) => setze("typ", e.target.value as (typeof TYPEN)[number])}>
              {TYPEN.map((x) => (
                <option key={x} value={x}>
                  {aufzaehlung(t.kennzahlen.typ, x)}
                </option>
              ))}
            </Auswahl>
            <Auswahl label={f.kategorie} value={werte.kategorie} onChange={(e) => setze("kategorie", e.target.value as (typeof KATEGORIEN)[number])}>
              {KATEGORIEN.map((x) => (
                <option key={x} value={x}>
                  {aufzaehlung(t.kennzahlen.kategorie, x)}
                </option>
              ))}
            </Auswahl>
          </>
        )}
        <Auswahl label={f.periodizitaet} value={werte.periodizitaet} onChange={(e) => setze("periodizitaet", e.target.value as (typeof PERIODIZITAETEN)[number])}>
          {PERIODIZITAETEN.map((x) => (
            <option key={x} value={x}>
              {aufzaehlung(t.kennzahlen.periodizitaet, x)}
            </option>
          ))}
        </Auswahl>
        <Auswahl label={f.aggregation} value={werte.aggregation} onChange={(e) => setze("aggregation", e.target.value as (typeof AGGREGATIONEN)[number])}>
          {AGGREGATIONEN.map((x) => (
            <option key={x} value={x}>
              {aufzaehlung(t.kennzahlen.aggregation, x)}
            </option>
          ))}
        </Auswahl>
        {numerisch ? <SchwellenFelder regel={regel} bezug={werte.periodizitaet} onChange={setRegel} /> : null}
        {schwellenFehler ? <p role="alert">{t.kennzahlen.schwellen.zahlErwartet}</p> : null}
        <label className="app-kz-schalter">
          <Kontrollfeld checked={werte.pflicht} onChange={(e) => setze("pflicht", e.target.checked)} /> {f.pflicht}
        </label>
        {werte.pflicht ? null : (
          <Auswahl label={f.pflichtBedingung} value={bedingung} onChange={(e) => setBedingung(e.target.value)} hilfe={c.pflichtBedingung.hilfe}>
            <option value="">{c.pflichtBedingung.keine}</option>
            <option value="runway">{c.pflichtBedingung.runway}</option>
            {bezuege.map((k) => <option key={k.schluessel} value={k.schluessel}>{c.pflichtBedingung.kennzahl(kennzahlName(k, sprache))}</option>)}
          </Auswahl>
        )}
        <Feld label={f.gueltigAb} type="date" value={werte.gueltigAb} onChange={(e) => setze("gueltigAb", e.target.value)} required />
        {fehler ? <FehlerHinweis fehler={fehler} /> : null}
        
      </form>
    </Seitenpanel>
  );
}
