import { portfolioMetrikVonApi } from "@carraway/api/portfolio-vertrag";
import { lazy, Suspense, useEffect, useId, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Auswahl, Button, ChartLineIcon, Abschnitt, Dialog, Fakten, Feld, Formulargruppe, Hinweis, Randnotiz, Seitenraster, Kontrollfeld, Schalter, Seitenpanel, Textbereich, formatBetrag, formatDatum } from "@carraway/ui";
import { api, auspacken } from "../api/client";
import { beteiligungBewertungen, finanzierungsrunden, fondsListe, schluessel, type BewertungZeile } from "../api/abfragen";
import { kennzahlReihe, type Reihe } from "../api/kennzahlen";
import { formatAbweichung, formatKennzahlWert, kennzahlName, letztesQuartal, zeitraum } from "../lib/kennzahlen";
import { useSprache, useT } from "../i18n";
import { begruendungAnzeigen, standardbegruendungVersion } from "../lib/bewertungstexte";
import { useRechte } from "../lib/rechte";
import { useVorliebe } from "../lib/vorliebe";
import { formatBetragCent } from "../lib/zahl";
import type { FehlendeAngabe } from "./KennzahlenTab";
import { FehlerHinweis } from "./FehlerHinweis";

const WertDialog = lazy(() => import("./KennzahlenTab").then((m) => ({ default: m.WertDialog })));

export const richtlinien = {
  queryKey: ["valuation-policies"],
  queryFn: () => auspacken(api.api.v1["valuation-policies"].$get()),
};
type Richtlinie = Awaited<ReturnType<typeof richtlinien.queryFn>>[number];

const referenzEndpunkt = api.api.v1.investments[":id"]["valuation-references"];
const referenzen = (id: string) => ({
  queryKey: ["valuation-references", id],
  queryFn: () => auspacken(referenzEndpunkt.$get({ param: { id } })),
});

export function RichtlinienVerwaltung() {
  const w = useT().bewertungen.richtlinie;
  const client = useQueryClient();
  const liste = useQuery(richtlinien);
  const [dialog, setDialog] = useState(false);
  return (
    <section className="app-karte">
      <div className="app-karte__kopf">
        <h2 className="cw-t-untertitel">{w.titel}</h2>
        <Button onClick={() => setDialog(true)}>{w.versionAnlegen}</Button>
      </div>
      <FehlerHinweis fehler={liste.error} />
      {liste.data?.length ? <ul>{liste.data.map((p) => <li key={p.version}>v{p.version} · {p.name}</li>)}</ul> : null}
      {dialog ? <RichtlinienDialog
        vorlage={liste.data?.[0]}
        schliessen={() => setDialog(false)}
        gespeichert={() => {
          void client.invalidateQueries(richtlinien);
          setDialog(false);
        }}
      /> : null}
    </section>
  );
}

function RichtlinienDialog({ vorlage, schliessen, gespeichert }: { vorlage: Richtlinie | undefined; schliessen: () => void; gespeichert: () => void }) {
  const t = useT();
  const w = t.bewertungen.richtlinie;
  const formularId = useId();
  const [name, setName] = useState(vorlage?.name ?? "");
  const [niedrigereReferenz, setNiedrigereReferenz] = useState(vorlage?.allowLowerPriceReference ?? false);
  const [checks, setChecks] = useState(vorlage?.roundChecks.join("\n") ?? "");
  const [kriterien, setKriterien] = useState((vorlage?.criteria ?? []).map((k) => ({
    ...k, metricsText: k.metrics.join(", "), levelsText: k.levels.map((s) => `${s.discountPercent} ${s.label}`).join("\n"),
  })));
  const anlegen = useMutation({
    mutationFn: () => auspacken(api.api.v1["valuation-policies"].$post({ json: {
      name,
      roundChecks: zeilen(checks),
      allowLowerPriceReference: niedrigereReferenz,
      criteria: kriterien.map(({ metricsText, levelsText, ...k }) => ({
        ...k,
        metrics: metricsText.split(",").map((m) => m.trim()).filter(Boolean),
        levels: zeilen(levelsText).map((s) => {
          const teile = /^(\d+)\s+(.+)$/.exec(s);
          return { discountPercent: Number(teile?.[1]), label: teile?.[2] ?? "" };
        }),
      })),
    } })),
    onSuccess: gespeichert,
  });
  const aendere = (i: number, patch: Partial<(typeof kriterien)[number]>) =>
    setKriterien((vorher) => vorher.map((k, j) => i === j ? { ...k, ...patch } : k));
  const titel = w.anlegen;
  return (
    <Seitenpanel titel={titel} onSchliessen={schliessen} aktionen={<>
      <Button variante="sekundaer" onClick={schliessen}>{t.gemeinsam.schliessen}</Button>
      <Button type="submit" form={formularId} disabled={anlegen.isPending || !kriterien.length}>{w.versionSpeichern}</Button>
    </>}>
      <form id={formularId} className="app-formular" onSubmit={(e) => { e.preventDefault(); anlegen.mutate(); }}>
        <FehlerHinweis fehler={anlegen.error} />
        <Feld label={w.name} value={name} onChange={(e) => setName(e.target.value)} required />
        <Textbereich label={w.pruefpunkte} value={checks} onChange={(e) => setChecks(e.target.value)} />
        <Kontrollfeld label={w.niedrigereReferenz}
          checked={niedrigereReferenz} onChange={(e) => setNiedrigereReferenz(e.target.checked)} />
        {kriterien.map((k, i) => <Formulargruppe key={i} rahmen className="app-formular">
          <legend>{w.kriterium} {i + 1}</legend>
          <Feld label={w.schluessel} value={k.key} onChange={(e) => aendere(i, { key: e.target.value })} pattern="[a-z][a-z0-9_]{1,59}" required />
          <Feld label={w.frage} value={k.question} onChange={(e) => aendere(i, { question: e.target.value })} required />
          <Textbereich label={w.hilfe} value={k.help} onChange={(e) => aendere(i, { help: e.target.value })} />
          <Textbereich
            label={w.abschlagsstufen}
            hilfe={w.nurBeobachtung}
            value={k.levelsText}
            onChange={(e) => aendere(i, { levelsText: e.target.value })}
          />
          <Feld label={w.beobachtungsfall} value={k.observation} onChange={(e) => aendere(i, { observation: e.target.value })} required />
          <Feld label={w.kennzahlschluessel} value={k.metricsText} onChange={(e) => aendere(i, { metricsText: e.target.value })} />
          <Button type="button" variante="ruhig" onClick={() => setKriterien((vorher) => vorher.filter((_, j) => j !== i))}>{w.kriteriumEntfernen}</Button>
        </Formulargruppe>)}
        <Button type="button" variante="sekundaer" onClick={() => setKriterien((vorher) => [
          ...vorher, { key: "", question: "", help: "", observation: "", metrics: [], levels: [], metricsText: "", levelsText: "" },
        ])}>{w.kriteriumHinzufuegen}</Button>
      </form>
    </Seitenpanel>
  );
}

/** Jüngste abgeschlossene Eigenkapitalrunde bis zu einem Tag; belegt den Ausgangswert vor, wenn noch keiner gilt. */
export function letzteEigenkapitalrunde<R extends { status: string; art: string; datum: string }>(runden: readonly R[] | undefined, bis: string): R | undefined {
  return runden?.filter((r) => r.status === "abgeschlossen" && r.art === "eigenkapital" && r.datum <= bis).sort((a, b) => b.datum.localeCompare(a.datum))[0];
}

const zeilen = (text: string) => text.split("\n").map((z) => z.trim()).filter(Boolean);

export function RichtlinienBewertung({ id, organisationId, organisation, fondsId, stichtag, waehrung, bogenStichtag, onBogenSchliessen }: { id: string; organisationId: string; organisation: string; fondsId: string; stichtag: string; waehrung: string; bogenStichtag: string | null; onBogenSchliessen: () => void }) {
  const t = useT();
  const w = t.bewertungen.richtlinie;
  const sprache = useSprache();
  const policies = useQuery(richtlinien);
  const refs = useQuery(referenzen(id));
  const runden = useQuery(finanzierungsrunden(organisationId));
  const [referenzdialog, setReferenzdialog] = useState(false);
  const regel = policies.data?.[0];
  // Ohne geltenden Ausgangswert schlägt der Dialog die letzte Eigenkapitalrunde vor.
  const ohneReferenz = refs.data !== undefined && !refs.data.some((r) => r.value !== null && r.asOfDate <= stichtag);
  const vorschlagRunde = ohneReferenz && regel ? letzteEigenkapitalrunde(runden.data, stichtag) : undefined;
  const schliessen = () => { setReferenzdialog(false); onBogenSchliessen(); };
  return (
    <div className="app-ausgangswert">
      <FehlerHinweis fehler={policies.error ?? refs.error} />
      <div className="app-knoepfe">
        <Button variante="ruhig" onClick={() => setReferenzdialog(true)}>{w.referenzKurz}</Button>
      </div>
      {refs.data?.length ? <details>
        <summary>{w.referenzhistorie}</summary>
        <ul>{refs.data.map((r) => <li key={r.id}>
          {formatDatum(r.asOfDate, sprache)} · {r.value ?? "—"} · {r.source === "entry" ? w.einstieg : r.source === "manual" ? w.manuell : w.runde} · {begruendungAnzeigen(r.justification, undefined, t, sprache)}
          {r.round ? <ul>
            <li>{r.round.qualified ? w.qualifiziert : w.nichtQualifiziert}</li>
            <li>{w.niedrigererPreis} · {r.round.lowerPrice === null ? "—" : r.round.lowerPrice ? w.ja : w.nein}</li>
            {r.round.eligible && !r.round.qualified ? <li>{w.referenzDurchPreis}</li> : null}
            {r.round.calculation ? <li><Rundenrechnung rechnung={r.round.calculation} /></li> : null}
            {r.round.checks.map((c, i) => <li key={i}>{c.question} · {c.passed ? w.ja : w.nein}</li>)}
          </ul> : null}
        </li>)}</ul>
      </details> : null}
      {referenzdialog ? <ReferenzDialog id={id} organisationId={organisationId} stichtag={vorschlagRunde?.datum ?? stichtag} regel={regel}
        {...(vorschlagRunde ? { initialeRunde: vorschlagRunde.id } : {})} schliessen={schliessen} /> : null}
      {bogenStichtag !== null ? <RichtlinienBogen id={id} organisationId={organisationId} organisation={organisation} fondsId={fondsId}
        stichtag={bogenStichtag} {...(regel ? { regel } : {})} waehrung={waehrung} schliessen={schliessen} /> : null}
    </div>
  );
}

function ReferenzDialog({ id, organisationId, stichtag, regel, initialeRunde, schliessen }: { id: string; organisationId: string; stichtag: string; regel: Richtlinie | undefined; initialeRunde?: string; schliessen: () => void }) {
  const t = useT();
  const w = t.bewertungen.richtlinie;
  const formularId = useId();
  const sprache = useSprache();
  const client = useQueryClient();
  const [datum, setDatum] = useState(stichtag);
  const [quelle, setQuelle] = useState<"entry" | "manual" | "financingRound">(initialeRunde ? "financingRound" : "manual");
  const [wert, setWert] = useState("");
  const [grund, setGrund] = useState("");
  const [rundeId, setRundeId] = useState(initialeRunde ?? "");
  const [abweichung, setAbweichung] = useState(false);
  const [antworten, setAntworten] = useState<boolean[]>(regel?.roundChecks.map(() => false) ?? []);
  const mitRunde = quelle === "financingRound" && regel !== undefined;
  const runden = useQuery({ ...finanzierungsrunden(organisationId), enabled: mitRunde });
  const vorschau = useQuery({
    queryKey: ["valuation-reference-preview", id, datum, rundeId, regel?.version],
    enabled: mitRunde && rundeId !== "" && datum !== "",
    queryFn: () => auspacken(api.api.v1.investments[":id"]["valuation-reference-preview"].$get({
      param: { id }, query: { asOfDate: datum, roundId: rundeId, policyVersion: String(regel!.version) },
    })),
  });
  const pruefpunkteErfuellt = antworten.every(Boolean);
  const qualifiziert = pruefpunkteErfuellt && !abweichung;
  const brauchtWert = !mitRunde || qualifiziert || vorschau.data?.eligibleWithoutQualification === true;
  const vorschlag = mitRunde ? vorschau.data?.calculation.proposedValue : null;
  const speichern = useMutation({
    mutationFn: () => auspacken(referenzEndpunkt.$post({ param: { id }, json: {
      asOfDate: datum, source: quelle, justification: grund, ...(brauchtWert && wert ? { value: wert.replace(",", ".") } : {}),
      ...(mitRunde ? { round: { id: rundeId, policyVersion: regel.version, qualified: qualifiziert, checks: antworten } } : {}),
    } })),
    onSuccess: () => {
      void client.invalidateQueries(referenzen(id));
      schliessen();
    },
  });
  return (
    <Seitenpanel titel={w.referenzdialog} onSchliessen={schliessen} aktionen={<>
      <Button variante="sekundaer" onClick={schliessen}>{t.gemeinsam.schliessen}</Button>
      <Button type="submit" form={formularId} disabled={speichern.isPending || (mitRunde && !vorschau.data)}>{w.speichern}</Button>
    </>}>
      <form id={formularId} className="app-formular" onSubmit={(e) => { e.preventDefault(); speichern.mutate(); }}>
        <FehlerHinweis fehler={speichern.error ?? runden.error ?? vorschau.error} />
        <Feld label={w.stichtag} hilfe={w.ausgangswertHilfe.stichtag} type="date" value={datum} onChange={(e) => setDatum(e.target.value)} required />
        <Auswahl label={w.herkunft} hilfe={w.ausgangswertHilfe.herkunft} value={quelle} onChange={(e) => setQuelle(e.target.value as typeof quelle)}>
          <option value="manual">{w.manuell}</option>
          <option value="entry">{w.einstieg}</option>
          {regel ? <option value="financingRound">{w.runde}</option> : null}
        </Auswahl>
        {mitRunde ? <>
          <Auswahl label={w.runde} value={rundeId} onChange={(e) => { setRundeId(e.target.value); setAntworten(regel.roundChecks.map(() => false)); setAbweichung(false); }} required>
            <option value="">{w.rundeWaehlen}</option>
            {runden.data?.filter((r) => r.status === "abgeschlossen" && r.art === "eigenkapital" && r.datum <= datum)
              .map((r) => <option key={r.id} value={r.id}>{formatDatum(r.datum, sprache)} · {r.bezeichnung}{r.preisJeAnteil === null ? "" : ` · ${new Intl.NumberFormat(sprache === "de" ? "de-DE" : "en-GB", { maximumFractionDigits: 4 }).format(Number(r.preisJeAnteil))}`}</option>)}
          </Auswahl>
          {vorschau.data ? <>
            <Fakten eintraege={[
              { id: "aktuell", label: w.rundenpreis, wert: formatAnteilspreis(vorschau.data.calculation.sharePrice, vorschau.data.calculation.localCurrency, sprache) },
              { id: "vorher", label: w.preisVorrunde, wert: formatAnteilspreis(vorschau.data.previousSharePrice, vorschau.data.calculation.localCurrency, sprache) },
              { id: "referenzpreis", label: w.referenzpreis, wert: formatAnteilspreis(vorschau.data.referenceSharePrice, vorschau.data.calculation.localCurrency, sprache) },
              { id: "referenz", label: w.referenzwert, wert: vorschau.data.referenceValue ? formatBetrag(vorschau.data.referenceValue, sprache, { waehrung: vorschau.data.calculation.currency }) : "—" },
            ]} />
            {vorschau.data.lowerPrice || vorschau.data.lowerThanReference ? <Hinweis>{w.niedrigererPreisHinweis}</Hinweis> : null}
            <p><Rundenrechnung rechnung={vorschau.data.calculation} /></p>
          </> : null}
          {vorschau.data?.eligibleWithoutQualification && !qualifiziert ? <p>{w.richtlinieErlaubtPreis}</p> : null}
          {regel.roundChecks.map((frage, i) => <Kontrollfeld key={i} label={frage} checked={antworten[i] ?? false}
            onChange={(e) => setAntworten((alt) => alt.map((a, j) => j === i ? e.target.checked : a))} />)}
          <Kontrollfeld label={w.rundeQualifiziert} checked={qualifiziert} disabled={!pruefpunkteErfuellt} onChange={(e) => setAbweichung(!e.target.checked)} />
        </> : null}
        {brauchtWert ? <Feld label={w.referenzInFondswahrung} hilfe={vorschlag ? w.ausgangswertHilfe.wertVorschlag : w.ausgangswertHilfe.wert} inputMode="decimal" placeholder={vorschlag ?? ""} value={wert} onChange={(e) => setWert(e.target.value)} required={!vorschlag} /> : null}
        <Textbereich label={w.begruendung} hilfe={mitRunde && pruefpunkteErfuellt && abweichung ? w.abweichungBegruenden : w.ausgangswertHilfe.begruendung} value={grund} onChange={(e) => setGrund(e.target.value)} required />
      </form>
    </Seitenpanel>
  );
}

function formatAnteilspreis(wert: string | null, waehrung: string, sprache: "de" | "en") {
  return wert === null ? "—" : new Intl.NumberFormat(sprache === "de" ? "de-DE" : "en-GB", {
    style: "currency", currency: waehrung, maximumFractionDigits: 8,
  }).format(Number(wert));
}

function Rundenrechnung({ rechnung }: { rechnung: { shares: string | null; sharePrice: string | null; proposedValue: string | null; currency: string; localCurrency: string; rate: string | null } }) {
  const w = useT().bewertungen.richtlinie;
  const sprache = useSprache();
  const x = rechnung;
  const fehlt = [x.shares === null && w.anteileFehlen,
    x.sharePrice === null && w.preisFehlt,
    x.rate === null && w.kursFehlt].filter(Boolean).join(" ");
  // Formatierte Beträge statt Rohzahlen: Anteile mit Tausenderpunkten, Preis je Anteil mit allen Nachkommastellen, Ergebnis als Betrag.
  const zahl = (wert: string, stellen: number) => new Intl.NumberFormat(sprache === "de" ? "de-DE" : "en-GB", { maximumFractionDigits: stellen }).format(Number(wert));
  const kurs = x.currency !== x.localCurrency && x.rate !== null ? ` × ${zahl(x.rate, 8)} ${x.currency}/${x.localCurrency}` : "";
  const anteile = x.shares === null ? "—" : zahl(x.shares, 4);
  const ergebnis = x.proposedValue === null ? "—" : formatBetragCent(x.proposedValue, sprache, x.currency);
  return <><span>{anteile} {w.anteile} × {formatAnteilspreis(x.sharePrice, x.localCurrency, sprache)}{kurs} = {ergebnis} {fehlt}</span><br />{w.anteilsumfang}</>;
}

type Referenz = Awaited<ReturnType<ReturnType<typeof referenzen>["queryFn"]>>[number];

type Antwort = NonNullable<BewertungZeile["bogen"]>["answers"][number];

/** Eingaben eines Bogens, die einen Wechsel des Abschnitts überdauern (Antworten, abweichender Wert, Begründung). */
export interface BogenEntwurf {
  aenderungen: Partial<Record<string, Antwort>>;
  wert: string;
  grund: string;
}

/** Ablage für Eingaben im Bogen der Akte; die Seite hält sie im Speicher, nicht im Browser. */
export interface BogenSpeicher {
  lesen: () => BogenEntwurf | undefined;
  schreiben: (entwurf: BogenEntwurf | undefined) => void;
}

/**
 * Bewertungsbogen nach Richtlinie. Im Arbeitsraum steht er im Dialog; in der Akte (`inline`) als Karte im Abschnitt Wert mit fester
 * Aktionszeile, die Eingaben liegen dann im `speicher` der Seite und bleiben beim Wechsel des Abschnitts erhalten.
 */
export function RichtlinienBogen({ id, organisationId, organisation, fondsId, stichtag, regel: vorgabe, waehrung, vorlageZeile, schliessen, inline, speicher }: {
  id: string; organisationId: string; organisation: string; fondsId: string; stichtag?: string; regel?: Richtlinie; waehrung: string; vorlageZeile?: BewertungZeile; schliessen: () => void;
  inline?: boolean; speicher?: BogenSpeicher;
}) {
  const w = useT().bewertungen.richtlinie;
  const titel = w.bogenFuer(organisation);
  const quartal = letztesQuartal();
  const [datum, setDatum] = useState(stichtag ?? zeitraum("quartal", quartal.jahr, quartal.nummer).ende);
  const policies = useQuery({ ...richtlinien, enabled: !vorgabe });
  const refs = useQuery(referenzen(id));
  const bewertungen = useQuery(beteiligungBewertungen(id));
  const regel = vorlageZeile?.bogen ? policies.data?.find((r) => r.version === vorlageZeile.bogen?.policyVersion) : vorgabe ?? policies.data?.[0];
  const referenz = refs.data?.find((r) => r.value !== null && r.asOfDate <= datum);
  const vorlage = bewertungen.data?.filter((b) => b.status === "freigegeben" && b.bogen && b.stichtag < datum)
    .sort((a, b) => b.stichtag.localeCompare(a.stichtag))[0]?.bogen;
  if (regel && refs.data && bewertungen.data) {
    return <BogenDialog id={id} organisationId={organisationId} organisation={organisation} stichtag={datum} setStichtag={setDatum} regel={regel} waehrung={waehrung} fondsId={fondsId}
      referenz={referenz} vorlage={vorlage} vorlageZeile={vorlageZeile} schliessen={schliessen} inline={inline ?? false} speicher={speicher} />;
  }
  const inhalt = <>
    <FehlerHinweis fehler={policies.error ?? refs.error ?? bewertungen.error} />
    {policies.isPending || refs.isPending || bewertungen.isPending ? <p role="status">{w.laden}</p> : <p>{w.regelFehlt}</p>}
  </>;
  return inline
    ? <BogenKarte titel={titel}>{inhalt}</BogenKarte>
    : <Seitenpanel titel={titel} onSchliessen={schliessen}><h2>{titel}</h2>{inhalt}</Seitenpanel>;
}

/** Rahmen des Bogens in der Akte: Seitenraster mit Abschnitten und fester Aktionszeile unten. */
function BogenKarte({ titel, aktionen, children }: { titel: string; aktionen?: ReactNode; children: ReactNode }) {
  return (
    <section className="app-bogen-inline" id="bogen" aria-label={titel}>
      <Seitenraster>{children}</Seitenraster>
      {aktionen ? <div className="app-bogen-inline__aktionen">{aktionen}</div> : null}
    </section>
  );
}

function BogenDialog({ id, organisationId, organisation, fondsId, stichtag, setStichtag, regel, referenz, vorlage, vorlageZeile, waehrung, schliessen, inline, speicher }: {
  id: string; organisationId: string; organisation: string; fondsId: string; stichtag: string; setStichtag: (datum: string) => void; regel: Richtlinie;
  referenz: Referenz | undefined; vorlage: BewertungZeile["bogen"] | undefined; vorlageZeile: BewertungZeile | undefined; waehrung: string; schliessen: () => void;
  inline: boolean; speicher: BogenSpeicher | undefined;
}) {
  const t = useT();
  const w = t.bewertungen.richtlinie;
  const formularId = useId();
  const sperrgrundId = useId();
  const { data: fonds } = useQuery(fondsListe());
  const fondsName = fonds?.find((f) => f.id === fondsId)?.name;
  const sprache = useSprache();
  const client = useQueryClient();
  const { darf } = useRechte();
  const darfKennzahlen = darf("bearbeiter", fondsId, "kennzahlen");
  const [nachtragen, setNachtragen] = useState<FehlendeAngabe | null>(null);
  const [referenzBearbeiten, setReferenzBearbeiten] = useState(false);
  // Verlauf je Kriterium: Standard an, die Wahl merkt sich die Anwendung je Person.
  const [sparklines, setSparklines] = useVorliebe<"an" | "aus">("bogen.sparklines", ["an", "aus"], "an");
  const gespeichert = speicher?.lesen();
  const [aenderungen, setAenderungen] = useState<Partial<Record<string, Antwort>>>(() => gespeichert?.aenderungen ?? Object.fromEntries((vorlageZeile?.bogen?.answers ?? []).map((a) => [a.key, a])));
  const runden = useQuery(finanzierungsrunden(organisationId));
  const reihe = useQuery({ ...kennzahlReihe(id, { bis: stichtag }), enabled: Boolean(stichtag) && darf("betrachter", fondsId, "kennzahlen") && regel.criteria.some((k) => k.metrics.length > 0) });
  const neueRunde = referenz && runden.data?.filter((r) => r.status === "abgeschlossen" && r.art === "eigenkapital" && r.datum > referenz.asOfDate && r.datum <= stichtag)
    .sort((a, b) => b.datum.localeCompare(a.datum))[0];
  // Ohne Ausgangswert belegt die letzte Eigenkapitalrunde bis zum Stichtag den Dialog vor (Vorschlag aus Anteilen × Preis je Anteil).
  const vorschlagRunde = neueRunde ?? (!referenz ? letzteEigenkapitalrunde(runden.data, stichtag) : undefined);
  const vorschlaege = regel.criteria.map((k) => {
    const vorher = vorlage?.answers.find((a) => a.key === k.key
      && (a.level === 0 || k.levels.some((s) => s.discountPercent === a.level)));
    return vorher ? { ...vorher, evidence: "" } : undefined;
  });
  const antworten = regel.criteria.map(({ key }, i) =>
    aenderungen[key] ?? vorschlaege[i] ?? { key, level: null, answer: "", evidence: "", notes: "" });
  const nochPruefen = vorschlaege.some((v, i) => v && !aenderungen[regel.criteria[i]!.key]);
  const [wert, setWert] = useState(gespeichert?.wert ?? (vorlageZeile?.bogen && vorlageZeile.wert !== vorlageZeile.bogen.proposedValue ? vorlageZeile.wert : ""));
  const [grund, setGrund] = useState(() => {
    if (gespeichert) return gespeichert.grund;
    const text = vorlageZeile?.begruendung ?? "";
    return standardbegruendungVersion(text) !== null ? "" : text;
  });
  // Eingaben in der Akte in die Ablage der Seite schreiben, damit sie einen Wechsel des Abschnitts überdauern.
  useEffect(() => { speicher?.schreiben({ aenderungen, wert, grund }); }, [speicher, aenderungen, wert, grund]);
  const aendere = (i: number, patch: Partial<(typeof antworten)[number]>) =>
    setAenderungen((alt) => ({ ...alt, [antworten[i]!.key]: { ...antworten[i]!, ...patch } }));
  const speichern = useMutation({
    mutationFn: () => auspacken(api.api.v1.investments[":id"]["valuation-sheets"].$post({ param: { id }, json: {
      asOfDate: stichtag, policyVersion: regel.version, referenceId: referenz!.id, answers: antworten, justification: grund,
      ...(vorlageZeile?.status === "entwurf" ? { draftId: vorlageZeile.id } : {}),
      ...(wert ? { value: wert.replace(",", ".") } : {}),
    } })),
    onSuccess: () => {
      speicher?.schreiben(undefined);
      void client.invalidateQueries({ queryKey: schluessel.bewertungen });
      void client.invalidateQueries({ queryKey: schluessel.runden });
      void client.invalidateQueries({ queryKey: ["portfolio"] });
      schliessen();
    },
  });
  const unterdialog = nachtragen
    ? <Suspense fallback={null}><WertDialog beteiligungId={id} nachtragen={nachtragen} onSchliessen={() => setNachtragen(null)} /></Suspense>
    : referenzBearbeiten
      ? <ReferenzDialog id={id} organisationId={organisationId} stichtag={vorschlagRunde && !referenz ? vorschlagRunde.datum : stichtag} regel={regel}
          {...(vorschlagRunde ? { initialeRunde: vorschlagRunde.id } : {})} schliessen={() => setReferenzBearbeiten(false)} />
      : null;
  // Im Dialog ersetzt ein Unterdialog den Bogen; in der Akte bleibt die Karte stehen.
  if (unterdialog && !inline) return unterdialog;
  const sperrgrund = !referenz ? w.referenzFehlt : nochPruefen ? w.uebernahmeOffen : null;
  const aktionen = <>
    <Button variante="sekundaer" onClick={schliessen}>{t.gemeinsam.schliessen}</Button>
    <Button type="submit" form={formularId} disabled={speichern.isPending || sperrgrund !== null}
      aria-describedby={sperrgrund ? sperrgrundId : undefined}>{w.entwurfSpeichern}</Button>
  </>;
  const inhalt = (
    <>
      <Abschnitt
        titel={w.abschnitte.grundlagen}
        unterzeile={`${regel.name} v${regel.version}`}
        rand={!referenz || neueRunde ? (
          <Randnotiz id={!referenz ? sperrgrundId : undefined} ton={!referenz ? "fehler" : "hinweis"}
            aktion={<Button variante="ruhig" onClick={() => setReferenzBearbeiten(true)}>{w.referenzAktualisieren}</Button>}>
            {!referenz ? w.referenzFehlt : w.neueRunde}
          </Randnotiz>
        ) : undefined}
      >
        <Fakten eintraege={[
          ...(fondsName ? [{ id: "fonds", label: t.nav.fonds, wert: fondsName }] : []),
          { id: "richtlinie", label: t.bewertungen.bogen.richtlinie, wert: `${regel.name} v${regel.version}` },
          ...(referenz?.value ? [{ id: "referenz", label: w.referenzwert,
            wert: <>{formatBetrag(referenz.value, sprache, { waehrung })} · {formatDatum(referenz.asOfDate, sprache)}<br />{begruendungAnzeigen(referenz.justification, undefined, t, sprache)}<br /><span className="app-leer-text">{w.referenzwertHilfe}</span></> }] : []),
        ]} />
        {sperrgrund && referenz ? <p id={sperrgrundId} className="app-leer-text">{sperrgrund}</p> : null}
        <div className="app-bogen-kopfzeile">
          <Feld form={formularId} label={w.stichtag} type="date" value={stichtag} readOnly={Boolean(vorlageZeile)} onChange={(e) => { setStichtag(e.target.value); setAenderungen({}); }} required />
          {regel.criteria.some((k) => k.metrics.length > 0) && reihe.data ? (
            <Schalter className="app-bogen-schalter" label={<><ChartLineIcon /> {w.sparklines}</>} zustand={sparklines === "an" ? w.sparklinesAn : w.sparklinesAus} hilfe={w.sparklinesHilfe}
              checked={sparklines === "an"} onChange={(e) => setSparklines(e.target.checked ? "an" : "aus")} />
          ) : null}
        </div>
      </Abschnitt>
      <form id={formularId} className="app-formular app-bogen-formular" aria-label={w.abschnitte.kriterien} onSubmit={(e) => {
        e.preventDefault();
        if (stichtag && referenz && !nochPruefen) speichern.mutate();
      }}>
        {speichern.error ?? reihe.error ?? runden.error ? <Abschnitt aria-label={w.abschnitte.kriterien}><FehlerHinweis fehler={speichern.error ?? reihe.error ?? runden.error} /></Abschnitt> : null}
        {regel.criteria.map((k, i) => <Abschnitt key={k.key} marke={String.fromCharCode(65 + i)} unterzeile={antworten[i]?.level === null || antworten[i]?.level === undefined ? w.offen : undefined} aria-label={k.question}>
          <Formulargruppe className="app-formular app-bogen-formular__kriterium">
          <legend>{k.question}</legend>
          {k.help && <p className="app-leer-text">{k.help}</p>}
          {k.metrics.length ? <BogenKennzahlen stichtag={stichtag} schluessel={k.metrics} reihen={reihe.data?.kennzahlen} verlauf={sparklines === "an"} nachtragen={darfKennzahlen ? setNachtragen : undefined} /> : null}
          {reihe.data?.runway?.asOfDate === stichtag && k.metrics.some((key) => portfolioMetrikVonApi(key) === "liquiditaet") ? (
            <p>{w.runway(formatKennzahlWert("zahl", reihe.data.runway.monate, "", sprache, t))}</p>
          ) : null}
          {vorschlaege[i] && !aenderungen[k.key] ? <div className="app-knoepfe"><span>{w.uebernommen}</span><Button variante="ruhig" onClick={() => aendere(i, {})}>{w.uebernahmeBestaetigen}</Button></div> : null}
          <Textbereich label={w.antwort} value={antworten[i]?.answer ?? ""} onChange={(e) => aendere(i, { answer: e.target.value })} />
          <Auswahl label={k.levels.length ? w.abschlagsstufe : w.beobachtung} value={antworten[i]?.level ?? ""} onChange={(e) => aendere(i, { level: e.target.value === "" ? null : Number(e.target.value) })}>
            <option value="">{w.offen}</option>
            <option value="0">0 % · {k.observation}</option>
            {k.levels.map((stufe) => <option key={stufe.discountPercent} value={stufe.discountPercent}>{stufe.discountPercent} % · {stufe.label}</option>)}
          </Auswahl>
          <Feld label={w.beleg} value={antworten[i]?.evidence ?? ""} onChange={(e) => aendere(i, { evidence: e.target.value })} />
          <Textbereich label={w.notizen} value={antworten[i]?.notes ?? ""} onChange={(e) => aendere(i, { notes: e.target.value })} />
          </Formulargruppe>
        </Abschnitt>)}
        <Abschnitt titel={w.abschnitte.ergebnis}>
          <Feld label={w.abweichenderWert} inputMode="decimal" hilfe={w.betragHilfe} value={wert} onChange={(e) => setWert(e.target.value)} />
          <Textbereich label={w.begruendung} value={grund} onChange={(e) => setGrund(e.target.value)} required={wert !== "" || antworten.some((a) => !a.answer.trim() || a.level === null)} />
        </Abschnitt>
      </form>
    </>
  );
  if (inline) return <><BogenKarte titel={w.bogenFuer(organisation)} aktionen={aktionen}>{inhalt}</BogenKarte>{unterdialog}</>;
  return <Dialog titel={w.bogenFuer(organisation)} scrollbarerInhalt onSchliessen={schliessen} aktionen={aktionen}>{inhalt}</Dialog>;
}

function BogenKennzahlen({ stichtag, schluessel, reihen, verlauf, nachtragen }: { stichtag: string; schluessel: string[]; reihen: Reihe[] | undefined; verlauf: boolean; nachtragen: ((e: FehlendeAngabe) => void) | undefined }) {
  const t = useT();
  const w = t.bewertungen.richtlinie;
  const sprache = useSprache();
  if (!reihen) return null;
  const vorquartal = letztesQuartal(new Date(`${stichtag}T12:00:00`));
  const endeVorquartal = zeitraum("quartal", vorquartal.jahr, vorquartal.nummer).ende;
  return <div className="app-bogen-kennzahlen">
    <strong>{w.kennzahlenBis}</strong>
    <ul className="app-liste-klein">{schluessel.map((key) => {
      const intern = portfolioMetrikVonApi(key);
      const reihe = reihen.find((r) => r.schluessel === intern);
      const punktAm = (datum: string) => reihe?.punkte.filter((p) => p.periodeEnde === datum && p.ist)
        .sort((a, b) => (b.ist?.bestaetigtAm ?? "").localeCompare(a.ist?.bestaetigtAm ?? ""))[0];
      const aktuell = punktAm(stichtag);
      const vorher = punktAm(endeVorquartal);
      const name = reihe ? kennzahlName(reihe, sprache) : key;
      const jahr = Number(stichtag.slice(0, 4));
      const monat = Number(stichtag.slice(5, 7));
      const art = reihe?.periodizitaet ?? "quartal";
      const nummer = art === "monat" ? monat : Math.ceil(monat / 3);
      const format = (punkt: ReturnType<typeof punktAm>) => punkt?.ist && reihe
        ? `${formatKennzahlWert(reihe.typ, punkt.ist.wert, reihe.einheit, sprache, t)} · ${formatDatum(punkt.periodeEnde, sprache)}`
        : t.bewertungen.bogen.fehlt;
      const delta = aktuell?.ist && vorher?.ist && reihe && ["betrag", "zahl", "prozent"].includes(reihe.typ)
        ? formatAbweichung(reihe.typ, reihe.einheit, (Number(aktuell.ist.wert) - Number(vorher.ist.wert)).toFixed(8), null, sprache, t)
        : null;
      return <li key={key}>
        <span className="app-bogen-kennzahl__kopf">
          <strong>{name}</strong>
          {verlauf && reihe ? <Sparkline reihe={reihe} name={name} stichtag={stichtag} vorquartal={endeVorquartal} /> : null}
        </span>
        <div>{w.standAktuell}: {format(aktuell)}</div>
        <div>{w.vorquartal}: {format(vorher)}{delta ? ` · ${delta}` : ""}</div>
        {!aktuell?.ist && nachtragen ? <Button variante="ruhig" onClick={() => nachtragen({ schluessel: intern, art, jahr, nummer })}>{w.kennzahlenNachtragen}</Button> : null}
      </li>;
    })}</ul>
  </div>;
}

const SPARK_B = 96;
const SPARK_H = 24;

/**
 * Kleiner Verlauf der bestätigten Ist-Werte bis zum Stichtag (höchstens acht Zeiträume): Linie in der Akzentfarbe, der Stichtag als voller,
 * das Vorquartal als offener Punkt. Die Werte stehen daneben als Text; das Bild trägt eine kurze Textfassung.
 */
function Sparkline({ reihe, name, stichtag, vorquartal }: { reihe: Reihe; name: string; stichtag: string; vorquartal: string }) {
  const t = useT();
  const sprache = useSprache();
  if (!["betrag", "zahl", "prozent"].includes(reihe.typ)) return null;
  const jeEnde = new Map<string, { ende: string; wert: number }>();
  for (const p of reihe.punkte) if (p.ist && p.periodeEnde <= stichtag) jeEnde.set(p.periodeEnde, { ende: p.periodeEnde, wert: Number(p.ist.wert) });
  const punkte = [...jeEnde.values()].sort((a, b) => a.ende.localeCompare(b.ende)).slice(-8);
  if (punkte.length < 2) return null;
  const werte = punkte.map((p) => p.wert);
  const min = Math.min(...werte);
  const max = Math.max(...werte);
  const x = (i: number) => 3 + (i * (SPARK_B - 6)) / (punkte.length - 1);
  const y = (v: number) => (max === min ? SPARK_H / 2 : SPARK_H - 3 - ((v - min) / (max - min)) * (SPARK_H - 6));
  const vorIndex = punkte.findIndex((p) => p.ende === vorquartal);
  const letzter = punkte.length - 1;
  const wertText = (v: number) => formatKennzahlWert(reihe.typ, String(v), reihe.einheit, sprache, t);
  const text = t.bewertungen.richtlinie.sparkline(name, punkte.length, wertText(werte[0]!), wertText(werte[letzter]!), vorIndex >= 0 ? wertText(werte[vorIndex]!) : null);
  return (
    <svg className="app-bogen-spark" viewBox={`0 0 ${SPARK_B} ${SPARK_H}`} width={SPARK_B} height={SPARK_H} role="img" aria-label={text}>
      <polyline className="app-bogen-spark__linie" points={punkte.map((p, i) => `${x(i).toFixed(1)},${y(p.wert).toFixed(1)}`).join(" ")} />
      {vorIndex >= 0 && vorIndex !== letzter ? <circle className="app-bogen-spark__vorquartal" cx={x(vorIndex)} cy={y(werte[vorIndex]!)} r={2.5} /> : null}
      {punkte[letzter]!.ende === stichtag ? <circle className="app-bogen-spark__stichtag" cx={x(letzter)} cy={y(werte[letzter]!)} r={2.5} /> : null}
    </svg>
  );
}
