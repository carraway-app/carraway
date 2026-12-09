import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Auswahl, Button, Feld, Formulargruppe, Kontrollfeld, Seitenpanel, Textbereich, formatDatum } from "@carraway/ui";
import { api, auspacken } from "../api/client";
import { finanzierungsrunden, schluessel } from "../api/abfragen";
import { useSprache, useT } from "../i18n";
import { FehlerHinweis } from "./FehlerHinweis";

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
  const w = useT().bewertungen.richtlinie;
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
    <Seitenpanel titel={titel} onSchliessen={schliessen}>
      <form className="app-formular" onSubmit={(e) => { e.preventDefault(); anlegen.mutate(); }}>
        <FehlerHinweis fehler={anlegen.error} />
        <Feld label={w.name} value={name} onChange={(e) => setName(e.target.value)} required />
        <Textbereich label={w.pruefpunkte} value={checks} onChange={(e) => setChecks(e.target.value)} />
        <Kontrollfeld label={w.niedrigereReferenz}
          checked={niedrigereReferenz} onChange={(e) => setNiedrigereReferenz(e.target.checked)} />
        {kriterien.map((k, i) => <Formulargruppe key={i} className="app-formular">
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
        <Button type="submit" disabled={anlegen.isPending || !kriterien.length}>{w.versionSpeichern}</Button>
      </form>
    </Seitenpanel>
  );
}

const zeilen = (text: string) => text.split("\n").map((z) => z.trim()).filter(Boolean);

export function RichtlinienBewertung({ id, organisationId, stichtag, bogenStichtag, onBogenSchliessen }: { id: string; organisationId: string; stichtag: string; bogenStichtag: string | null; onBogenSchliessen: () => void }) {
  const w = useT().bewertungen.richtlinie;
  const sprache = useSprache();
  const policies = useQuery(richtlinien);
  const refs = useQuery(referenzen(id));
  const [dialog, setDialog] = useState<"reference" | "sheet" | null>(null);
  const regel = policies.data?.[0];
  const datum = bogenStichtag ?? stichtag;
  const referenz = refs.data?.find((r) => r.value !== null && r.asOfDate <= datum);
  const fehlt = policies.isPending || refs.isPending ? w.laden :
    [!regel && w.regelFehlt,
      !referenz && w.referenzFehlt].filter(Boolean).join(" ");
  const schliessen = () => { setDialog(null); onBogenSchliessen(); };
  return (
    <div>
      <FehlerHinweis fehler={policies.error ?? refs.error} />
      <div className="app-knoepfe">
        <Button variante="sekundaer" onClick={() => setDialog("reference")}>{w.referenzdialog}</Button>
        <Button variante="sekundaer" onClick={() => setDialog("sheet")}>{w.bogenErfassen}</Button>
      </div>
      {fehlt ? <p className="app-leer-text">{fehlt}</p> : null}
      {refs.data?.length ? <details>
        <summary>{w.referenzhistorie}</summary>
        <ul>{refs.data.map((r) => <li key={r.id}>
          {formatDatum(r.asOfDate, sprache)} · {r.value ?? "—"} · {r.source === "entry" ? w.einstieg : r.source === "manual" ? w.manuell : w.runde} · {r.justification}
          {r.round ? <ul>
            <li>{r.round.qualified ? w.qualifiziert : w.nichtQualifiziert}</li>
            <li>{w.niedrigererPreis} · {r.round.lowerPrice === null ? "—" : r.round.lowerPrice ? w.ja : w.nein}</li>
            {r.round.eligible && !r.round.qualified ? <li>{w.referenzDurchPreis}</li> : null}
            {r.round.calculation ? <li><Rundenrechnung rechnung={r.round.calculation} /></li> : null}
            {r.round.checks.map((c, i) => <li key={i}>{c.question} · {c.passed ? w.ja : w.nein}</li>)}
          </ul> : null}
        </li>)}</ul>
      </details> : null}
      {dialog === "reference" ? <ReferenzDialog id={id} organisationId={organisationId} stichtag={stichtag} regel={regel} schliessen={schliessen} /> : null}
      {dialog === "sheet" || bogenStichtag !== null ? regel && referenz
        ? <BogenDialog id={id} stichtag={datum} regel={regel} referenz={referenz} schliessen={schliessen} />
        : <Seitenpanel titel={w.bogen} onSchliessen={schliessen}><p>{fehlt}</p></Seitenpanel> : null}
    </div>
  );
}

function ReferenzDialog({ id, organisationId, stichtag, regel, schliessen }: { id: string; organisationId: string; stichtag: string; regel: Richtlinie | undefined; schliessen: () => void }) {
  const w = useT().bewertungen.richtlinie;
  const client = useQueryClient();
  const [datum, setDatum] = useState(stichtag);
  const [quelle, setQuelle] = useState<"entry" | "manual" | "financingRound">("manual");
  const [wert, setWert] = useState("");
  const [grund, setGrund] = useState("");
  const [rundeId, setRundeId] = useState("");
  const [qualifiziert, setQualifiziert] = useState(false);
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
    <Seitenpanel titel={w.referenzdialog} onSchliessen={schliessen}>
      <form className="app-formular" onSubmit={(e) => { e.preventDefault(); speichern.mutate(); }}>
        <FehlerHinweis fehler={speichern.error ?? runden.error ?? vorschau.error} />
        <Feld label={w.stichtag} type="date" value={datum} onChange={(e) => setDatum(e.target.value)} required />
        <Auswahl label={w.herkunft} value={quelle} onChange={(e) => setQuelle(e.target.value as typeof quelle)}>
          <option value="manual">{w.manuell}</option>
          <option value="entry">{w.einstieg}</option>
          {regel ? <option value="financingRound">{w.runde}</option> : null}
        </Auswahl>
        {mitRunde ? <>
          <Auswahl label={w.runde} value={rundeId} onChange={(e) => setRundeId(e.target.value)} required>
            <option value="">{w.rundeWaehlen}</option>
            {runden.data?.filter((r) => r.status === "abgeschlossen" && r.art === "eigenkapital" && r.datum <= datum)
              .map((r) => <option key={r.id} value={r.id}>{r.datum} · {r.bezeichnung} · {r.preisJeAnteil}</option>)}
          </Auswahl>
          {vorschau.data ? <p><Rundenrechnung rechnung={vorschau.data.calculation} /></p> : null}
          {vorschau.data?.eligibleWithoutQualification && !qualifiziert ? <p>{w.richtlinieErlaubtPreis}</p> : null}
          {regel.roundChecks.map((frage, i) => <Kontrollfeld key={i} label={frage} checked={antworten[i] ?? false}
            onChange={(e) => setAntworten((alt) => alt.map((a, j) => j === i ? e.target.checked : a))} />)}
          <Kontrollfeld label={w.rundeQualifiziert} checked={qualifiziert} onChange={(e) => setQualifiziert(e.target.checked)} />
        </> : null}
        {brauchtWert ? <Feld label={w.referenzInFondswahrung} inputMode="decimal" placeholder={vorschlag ?? ""} value={wert} onChange={(e) => setWert(e.target.value)} required={!vorschlag} /> : null}
        <Textbereich label={w.begruendung} value={grund} onChange={(e) => setGrund(e.target.value)} required />
        <Button type="submit" disabled={speichern.isPending || (mitRunde && !vorschau.data)}>{w.speichern}</Button>
      </form>
    </Seitenpanel>
  );
}

function Rundenrechnung({ rechnung }: { rechnung: { shares: string | null; sharePrice: string | null; proposedValue: string | null; currency: string; localCurrency: string; rate: string | null } }) {
  const w = useT().bewertungen.richtlinie;
  const x = rechnung;
  const fehlt = [x.shares === null && w.anteileFehlen,
    x.sharePrice === null && w.preisFehlt,
    x.rate === null && w.kursFehlt].filter(Boolean).join(" ");
  const kurs = x.currency !== x.localCurrency && x.rate !== null ? ` × ${x.rate} ${x.currency}/${x.localCurrency}` : "";
  return <><span>{x.shares ?? "—"} {w.anteile} × {x.sharePrice ?? "—"} {x.localCurrency}{kurs} = {x.proposedValue ?? "—"} {x.currency} {fehlt}</span><br />{w.anteilsumfang}</>;
}

function BogenDialog({ id, stichtag, regel, referenz, schliessen }: { id: string; stichtag: string; regel: Richtlinie; referenz: { id: string; value: string | null }; schliessen: () => void }) {
  const w = useT().bewertungen.richtlinie;
  const client = useQueryClient();
  const [antworten, setAntworten] = useState(regel.criteria.map(({ key }) => ({ key, level: null as number | null, answer: "", evidence: "", notes: "" })));
  const [wert, setWert] = useState("");
  const [grund, setGrund] = useState("");
  const aendere = (i: number, patch: Partial<(typeof antworten)[number]>) =>
    setAntworten((alt) => alt.map((a, j) => i === j ? { ...a, ...patch } : a));
  const speichern = useMutation({
    mutationFn: () => auspacken(api.api.v1.investments[":id"]["valuation-sheets"].$post({ param: { id }, json: {
      asOfDate: stichtag, policyVersion: regel.version, referenceId: referenz.id, answers: antworten, justification: grund,
      ...(wert ? { value: wert.replace(",", ".") } : {}),
    } })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: schluessel.bewertungen });
      schliessen();
    },
  });
  return (
    <Seitenpanel titel={w.bogen} onSchliessen={schliessen}>
      <p>{stichtag} · {regel.name} v{regel.version} · {w.referenzwert} {referenz.value}</p>
      <form className="app-formular" onSubmit={(e) => { e.preventDefault(); speichern.mutate(); }}>
        <FehlerHinweis fehler={speichern.error} />
        {regel.criteria.map((k, i) => <Formulargruppe key={k.key} className="app-formular">
          <legend>{k.question}</legend>
          {k.help && <p>{k.help}</p>}
          <Textbereich label={w.antwort} value={antworten[i]?.answer ?? ""} onChange={(e) => aendere(i, { answer: e.target.value })} />
          <Auswahl label={k.levels.length ? w.abschlagsstufe : w.beobachtung} value={antworten[i]?.level ?? ""} onChange={(e) => aendere(i, { level: e.target.value === "" ? null : Number(e.target.value) })}>
            <option value="">{w.offen}</option>
            <option value="0">0 % · {k.observation}</option>
            {k.levels.map((stufe) => <option key={stufe.discountPercent} value={stufe.discountPercent}>{stufe.discountPercent} % · {stufe.label}</option>)}
          </Auswahl>
          <Feld label={w.beleg} value={antworten[i]?.evidence ?? ""} onChange={(e) => aendere(i, { evidence: e.target.value })} />
          <Textbereich label={w.notizen} value={antworten[i]?.notes ?? ""} onChange={(e) => aendere(i, { notes: e.target.value })} />
        </Formulargruppe>)}
        <Feld label={w.abweichenderWert} inputMode="decimal" value={wert} onChange={(e) => setWert(e.target.value)} />
        <Textbereich label={w.begruendung} value={grund} onChange={(e) => setGrund(e.target.value)} required={wert !== "" || antworten.some((a) => !a.answer.trim() || a.level === null)} />
        <Button type="submit" disabled={speichern.isPending}>{w.entwurfSpeichern}</Button>
      </form>
    </Seitenpanel>
  );
}
