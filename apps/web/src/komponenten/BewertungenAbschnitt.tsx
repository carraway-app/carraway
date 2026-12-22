import { begruendungAnzeigen } from "../lib/bewertungstexte";
import { lazy, Suspense, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Auswahl, Button, Feld, Hinweis, InfoKnopf, Markdown, Status, Tabelle, Textbereich, formatBetrag, formatDatum, type StatusVariante, type TabelleSpalte } from "@carraway/ui";
import { beteiligungBewertungen, finanzierungsrunden, rundenListe, type BewertungZeile } from "../api/abfragen";
import { heuteIso } from "../api/datum";
import { useBewertungAktion, useBewertungAnlegen, type BewertungAktion } from "../api/mutationen";
import { feldText } from "../i18n/fehler";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { faelligerBewertungsstichtag } from "../lib/bewertungsstichtag";
import { useNamen } from "../lib/namen";
import { useRechte } from "../lib/rechte";
import { formatBetragCent } from "../lib/zahl";
import { formatZeitpunkt } from "../lib/zeit";
import { Dialog, Seitenpanel } from "@carraway/ui";
import { FehlerHinweis } from "./FehlerHinweis";
import { betragFuerFeld, betragOderNichts, textOderNichts, useFormular } from "./formular";
import { BetragFeld } from "./BetragFeld";
import { betragRegel, datumRegel } from "../lib/feldpruefung";
import { RichtlinienBewertung, formatDifferenz, letzteEigenkapitalrunde } from "./Bewertungsrichtlinie";
import { Skelettzeilen } from "./Skelett";
import { beteiligungWaehrungssicht } from "../api/waehrung";

// Der gespeicherte Bewertungsbogen und der Dialog der Wertberichtigung laden erst beim Öffnen.
const BewertungsbogenPanel = lazy(() => import("./Bewertungsbogen").then((m) => ({ default: m.BewertungsbogenPanel })));
const BewertungFreigabeDialog = lazy(() => import("./Freigabeansicht").then((m) => ({ default: m.BewertungFreigabeDialog })));
const RichtlinienBogen = lazy(() => import("./Bewertungsrichtlinie").then((m) => ({ default: m.RichtlinienBogen })));
const WertberichtigungDialog = lazy(() => import("./WertberichtigungDialog").then((m) => ({ default: m.WertberichtigungDialog })));

const STATUS: Record<string, StatusVariante> = { entwurf: "entwurf", freigegeben: "freigegeben", ersetzt: "pruefung", verworfen: "fehlt" };
const METHODEN = ["anschaffungskosten", "letzte_runde", "multiplikator", "dcf", "sonstige"] as const;
const FELDER = ["stichtag", "wert", "wertLokal", "methode", "begruendung", "grundlage"];

/** Systembuchungen aus Ereignissen (Verkauf, Wandlung, Insolvenz) tragen diese Kennung statt einer Benutzer-ID. */
const EREIGNIS = "system:ereignis";

/**
 * Bewertungen einer Beteiligung mit Status, Verlauf der Ersetzungen und den Aktionen Erfassen, Korrigieren, Freigeben und Verwerfen.
 * Freigeben und Verwerfen bleiben sichtbar und erklären sich, wenn die Rolle oder das Vier-Augen-Prinzip sie sperrt (Entscheidung 95).
 */
export function BewertungenAbschnitt({ beteiligungId, organisationId, organisation, fondsId, stichtag, lesend, bewertungId, stand, waehrung = "EUR" }: { organisationId: string; organisation: string; waehrung?: string; bewertungId?: string; stand?: string; beteiligungId: string; fondsId: string; stichtag: string; lesend: boolean }) {
  const t = useT();
  const sprache = useSprache();
  const b = t.bewertungen;
  const { ich, darf } = useRechte();
  const { data, error, isPending } = useQuery(beteiligungBewertungen(beteiligungId, bewertungId ? { bewertungId, stichtag, stand } : undefined));
  const aktion = useBewertungAktion();
  const [bogenStichtag, setBogenStichtag] = useState<string | null>(null);
  const [auswahl, setAuswahl] = useState(false);
  const [dialog, setDialog] = useState<{ vorlage?: BewertungZeile } | null>(null);
  const [wertberichtigung, setWertberichtigung] = useState(false);
  const [bogenAendern, setBogenAendern] = useState<BewertungZeile | null>(null);
  const [bogenId, setBogenId] = useState<string | null>(null);
  const [pruefId, setPruefId] = useState<string | null>(null);
  const [meldung, setMeldung] = useState("");
  const zeilen = data ?? [];
  const mitBogen = zeilen.find((z) => z.id === bogenId);
  const person = useNamen(zeilen.flatMap((z) => [z.erstelltVon, z.freigegebenVon, ...(z.freigaben ?? []).map((f) => f.von)]));
  const wer = (id: string | null) => (id === EREIGNIS ? t.rechte.ereignis : (person(id) ?? ""));
  // Personen, deren Namen die anfragende Person nicht sehen darf, erscheinen ohne Namen statt als „Nicht sichtbar“.
  const sichtbar = (id: string | null) => { const name = wer(id); return name && name !== t.rechte.unbekanntePerson ? name : null; };
  const freigabe = (id: string | null, am: string) => { const name = sichtbar(id); return name ? b.freigegebenVon(name, am) : b.freigegebenAm(am); };
  const nachId = new Map(zeilen.map((z) => [z.id, z]));
  const offeneStichtage = new Set(zeilen.filter((z) => z.status === "entwurf" && !z.ereignisbewertung).map((z) => z.stichtag));
  const neueresEreignis = (z: BewertungZeile) => z.ereignisbewertung && zeilen.find((e) =>
    e.stichtag === z.stichtag && e.ereignisbewertung && (e.status === "entwurf" || e.status === "freigegeben"))?.id !== z.id;
  const darfErfassen = darf("bearbeiter", fondsId, "portfolio") && !lesend;
  const darfFreigeben = darf("freigeber", fondsId, "portfolio");
  const fondsBetrag = (wert: string) => formatBetrag(wert, sprache, { waehrung });
  // Runde ohne Bewertung: die letzte abgeschlossene Eigenkapitalrunde bis zum Stichtag, nach der es weder Entwurf noch Freigabe gibt.
  const runden = useQuery({ ...finanzierungsrunden(organisationId), enabled: !lesend && !bewertungId });
  const letzteRunde = data ? letzteEigenkapitalrunde(runden.data, stichtag) : undefined;
  const rundeOhneBewertung = letzteRunde && !zeilen.some((z) => (z.status === "entwurf" || z.status === "freigegeben") && z.stichtag >= letzteRunde.datum) ? letzteRunde : undefined;
  // Bewertungsrunden des Fonds: „Mit Richtlinie“ öffnet den Bogen zum Stichtag der laufenden Runde, sonst zum nächsten fälligen Quartalsende.
  const fondsRunden = useQuery({ ...rundenListe(fondsId), enabled: darfErfassen && !bewertungId, retry: false });

  const korrigierbar = (z: BewertungZeile) => !lesend && darfErfassen && z.status === "freigegeben" && !offeneStichtage.has(z.stichtag);
  const zeilenmenue = (z: BewertungZeile) => korrigierbar(z) ? [
    { id: "bogen", label: b.korrigierenBogen, onClick: () => setBogenAendern(z) },
    { id: "wert", label: b.korrigierenWert, onClick: () => setDialog({ vorlage: z }) },
  ] : [];

  function loese(z: BewertungZeile, a: BewertungAktion) {
    aktion.mutate({ id: z.id, aktion: a });
  }
  const zuPruefen = zeilen.find((z) => z.id === pruefId);
  // Ein Entwurf mit Bogen öffnet sich aus der Spalte Methode in derselben Ansicht.
  const bogenEntwurf = !lesend && mitBogen?.status === "entwurf" ? mitBogen : undefined;
  const ansicht = zuPruefen ?? bogenEntwurf;

  const spalten: TabelleSpalte<BewertungZeile>[] = [
    { schluessel: "stichtag", kopf: b.spalten.stichtag, zelle: (z) => <span className="app-zahl">{formatDatum(z.stichtag, sprache)}</span> },
    {
      schluessel: "wert", kopf: b.spalten.wert, zahl: true, zelle: (z) => {
        const betrag = bewertungId ? formatBetragCent(z.wert, sprache, waehrung) : fondsBetrag(z.wert);
        // Ein vom Vorschlag des Bogens abweichender Wert ist in der Liste gekennzeichnet, mit Differenz.
        const differenz = z.bogen ? Number(z.wert) - Number(z.bogen.proposedValue) : 0;
        // Ein Ausgangswert als Ausnahme (nicht qualifizierte Runde, Issue #686) ist in der Liste ebenfalls gekennzeichnet.
        const ausnahme = z.bogen?.referenceException ? <span className="app-zelle-zusatz"><Status variante="fehlt">{b.bogen.ausnahme}</Status></span> : null;
        return Math.abs(differenz) >= 0.005
          ? <>{betrag}<span className="app-zelle-zusatz">{b.bogen.weichtAb(formatDifferenz(differenz, sprache, waehrung))}</span>{ausnahme}</>
          : <>{betrag}{ausnahme}</>;
      },
    },
    {
      schluessel: "methode",
      kopf: b.spalten.methode,
      zelle: (z) => (
        <>
          {aufzaehlung(t.bewertungMethode, z.methode)}
          {z.bogen ? (
            <span className="app-zelle-zusatz">
              <Button variante="sekundaer" groesse="s" aria-haspopup="dialog" aria-label={b.aktionFuer(b.bogen.titel(z.bogen.policyVersion), formatDatum(z.stichtag, sprache))} onClick={() => setBogenId(z.id)}>
                {b.bogen.titel(z.bogen.policyVersion)}
              </Button>
            </span>
          ) : null}
        </>
      ),
    },
    { schluessel: "begruendung", kopf: b.spalten.begruendung, umbruch: "voll", zelle: (z) => <Markdown text={begruendungAnzeigen(z.begruendung, z.bogen?.policyVersion, t, sprache)} /> },
    {
      schluessel: "status",
      kopf: b.spalten.status,
      umbruch: "voll",
      zelle: (z) => {
        const vorgaenger = z.ersetztBewertungId ? nachId.get(z.ersetztBewertungId) : undefined;
        return (
          <div className="app-status-verlauf">
            <Status variante={STATUS[z.status] ?? "entwurf"}>{aufzaehlung(b.status, z.status)}</Status>
            <ul className="app-liste-klein app-verlauf-liste" aria-label={b.spalten.verlauf}>
              {sichtbar(z.erstelltVon) ? <li>{b.erfasstVon(sichtbar(z.erstelltVon)!)}</li> : null}
              {z.status === "entwurf" && z.ereignisbewertung ? <li>{neueresEreignis(z) ? b.ereignisAbgeloest : b.ereignisEntwurf}</li> : null}
              {z.freigaben?.length || (z.status === "entwurf" && z.bewertungsfreigaben === 2) ?
                <li>{b.freigabestand(z.freigaben?.length ?? 0, z.status === "entwurf" ? z.bewertungsfreigaben : z.freigaben.length)}</li> : null}
              {(z.freigaben ?? []).map((f) => <li key={f.von}>{freigabe(f.von, formatZeitpunkt(f.am, sprache))}</li>)}
              {!z.freigaben?.length && z.freigegebenVon && z.freigegebenAm ? <li>{freigabe(z.freigegebenVon, formatZeitpunkt(z.freigegebenAm, sprache))}</li> : null}
              {z.ersetztAm ? <li>{b.ersetztAm(formatZeitpunkt(z.ersetztAm, sprache))}</li> : null}
              {vorgaenger && z.status === "entwurf" ? <li>{b.ersetztBeiFreigabe(fondsBetrag(vorgaenger.wert))}</li> : null}
              {vorgaenger && z.status === "freigegeben" ? <li>{b.ersetztVorgaenger(fondsBetrag(vorgaenger.wert), vorgaenger.freigegebenAm ? formatZeitpunkt(vorgaenger.freigegebenAm, sprache) : null)}</li> : null}
            </ul>
          </div>
        );
      },
    },
    ...(lesend
      ? []
      : [
          {
            schluessel: "aktion",
            kopf: b.spalten.aktion,
            className: "app-bewertungen-tabelle__aktion",
            umbruch: "voll" as const,
            zelle: (z: BewertungZeile) => {
              const datum = formatDatum(z.stichtag, sprache);
              if (z.status === "entwurf") {
                const selbst = ich !== undefined && (z.erstelltVon === ich.id || z.entwurfUrheber?.includes(ich.id) || z.bogen?.referenceExceptionBy === ich.id);
                const schonFreigegeben = ich !== undefined && z.freigaben?.some((f) => f.von === ich.id);
                const grund = !darfFreigeben ? t.rechte.braucht(aufzaehlung(t.rolle, "freigeber")) : selbst ? t.rechte.vierAugenBewertung :
                  neueresEreignis(z) ? b.ereignisAbgeloest : schonFreigegeben && z.bewertungsfreigaben === 2 ? b.weiterePerson : null;
                const grundId = `bewertung-grund-${z.id}`;
                return (
                  <div className="app-aktion-spalte">
                    <div className="app-aktionen__knoepfe">
                      <Button variante="sekundaer" aria-describedby={grund ? grundId : undefined} aria-label={b.aktionFuer(b.freigabe.pruefen, datum)} onClick={() => { setMeldung(""); setPruefId(z.id); }}>
                        {b.freigabe.pruefen}
                      </Button>
                      {!z.ereignisbewertung ? <Button variante="ruhig" beschaeftigt={aktion.isPending} disabled={!darfFreigeben} aria-label={b.aktionFuer(b.verwerfen, datum)} onClick={() => loese(z, "verwerfen")}>
                        {b.verwerfen}
                      </Button> : null}
                    </div>
                    {grund ? (
                      <span id={grundId} className="app-leer-text">
                        {grund}
                      </span>
                    ) : null}
                  </div>
                );
              }
              if (z.status === "freigegeben" && darfErfassen) {
                // Korrigieren steht im Zeilenmenü; eine erledigte Bewertung hat keinen nächsten Schritt.
                return offeneStichtage.has(z.stichtag) ? <span className="app-leer-text">{b.entwurfOffen}</span> : t.gemeinsam.keinWert;
              }
              return t.gemeinsam.keinWert;
            },
          },
        ]),
  ];

  return (
    <section className="app-karte" aria-labelledby="bewertungen-titel">
      <div className="app-karte__kopf">
        <div className="app-bereichskopf__titel">
          <h2 id="bewertungen-titel" className="cw-t-untertitel app-karte__titel">
            {b.titel}
          </h2>
          <InfoKnopf>{b.beschreibung}</InfoKnopf>
        </div>
        {darfErfassen ? (
          <div className="app-knoepfe">
            <Button variante="sekundaer" onClick={() => setWertberichtigung(true)}>
              {b.wertberichtigung.knopf}
            </Button>
            <Button onClick={() => setAuswahl(true)}>{b.erfassen}</Button>
          </div>
        ) : null}
      </div>
      {lesend ? <Hinweis>{b.stand}</Hinweis> : null}
      {rundeOhneBewertung ? (
        <Hinweis>
          <p>{b.rundeOhneBewertung(rundeOhneBewertung.bezeichnung, formatDatum(rundeOhneBewertung.datum, sprache))} {darfErfassen ? b.rundeBewerten : b.rundeBewertenOhneRecht}</p>
          {darfErfassen ? (
            <div className="app-knoepfe">
              <Button variante="sekundaer" onClick={() => setBogenStichtag(rundeOhneBewertung.datum)}>{b.rundeBewertenKnopf(formatDatum(rundeOhneBewertung.datum, sprache))}</Button>
            </div>
          ) : null}
        </Hinweis>
      ) : null}
      {darfErfassen ? <RichtlinienBewertung id={beteiligungId} organisationId={organisationId} organisation={organisation} fondsId={fondsId} stichtag={stichtag} waehrung={waehrung} bogenStichtag={bogenStichtag} onBogenSchliessen={() => setBogenStichtag(null)} /> : null}
      <FehlerHinweis fehler={aktion.error} />
      {isPending ? <Skelettzeilen anzahl={3} /> : null}
      {error ? <FehlerHinweis fehler={error} /> : null}
      {data && zeilen.length === 0 ? <p className="app-leer-text">{b.keine}</p> : null}
      {zeilen.length > 0 ? <Tabelle beschriftung={b.tabelle} className="app-bewertungen-tabelle" dicht spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id}
        {...(zeilen.some(korrigierbar) ? { aktionen: zeilenmenue, aktionenName: (z: BewertungZeile) => b.zeilenmenue(formatDatum(z.stichtag, sprache)) } : {})} /> : null}
      {bogenAendern ? <Suspense fallback={null}>
        <RichtlinienBogen id={beteiligungId} organisationId={organisationId} organisation={organisation} fondsId={fondsId} stichtag={bogenAendern.stichtag}
          waehrung={waehrung} vorlageZeile={bogenAendern} schliessen={() => setBogenAendern(null)} />
      </Suspense> : null}
      {meldung ? <p role="status">{meldung}</p> : null}
      {ansicht ? <Suspense fallback={null}>
        <BewertungFreigabeDialog key={ansicht.id} fondsId={fondsId} beteiligungId={beteiligungId} bewertungId={ansicht.id} stichtag={ansicht.stichtag} organisation={organisation} organisationId={organisationId}
          onSchliessen={() => { setPruefId(null); setBogenId(null); }} onFertig={(e) => { setMeldung(e.meldung); setPruefId(null); setBogenId(null); }} />
      </Suspense> : null}
      {mitBogen?.bogen && !bogenEntwurf ? (
        <Suspense fallback={null}>
          <BewertungsbogenPanel organisation={organisation} zeile={mitBogen} bogen={mitBogen.bogen} waehrung={waehrung} {...(!lesend ? { fondsId } : {})} onSchliessen={() => setBogenId(null)} />
        </Suspense>
      ) : null}
      {wertberichtigung ? (
        <Suspense fallback={null}>
          <WertberichtigungDialog beteiligungId={beteiligungId} onSchliessen={() => setWertberichtigung(false)} />
        </Suspense>
      ) : null}
      {auswahl ? <Dialog titel={b.erfassen} onSchliessen={() => setAuswahl(false)}>
        <p className="app-dialog__einleitung">{b.richtlinie.normalfall}</p>
        <ul className="app-wahlliste">
          <li>
            <Button onClick={() => {
              setBogenStichtag(faelligerBewertungsstichtag(new Date(), fondsRunden.data?.daten, zeilen));
              setAuswahl(false);
            }}>{b.richtlinie.mitRichtlinie}</Button>
            <span className="app-wahlliste__text"><Status variante="freigegeben">{b.richtlinie.empfohlen}</Status> {b.richtlinie.mitRichtlinieHilfe}</span>
          </li>
          <li>
            <Button variante="sekundaer" onClick={() => { setAuswahl(false); setDialog({}); }}>{b.richtlinie.freierWert}</Button>
            <span className="app-wahlliste__text">{b.richtlinie.freierWertHilfe}</span>
          </li>
        </ul>
      </Dialog> : null}
      {dialog ? <BewertungDialog beteiligungId={beteiligungId} stichtag={stichtag} {...(dialog.vorlage ? { vorlage: dialog.vorlage } : {})} onSchliessen={() => setDialog(null)} /> : null}
    </section>
  );
}

/** Neuer Entwurf oder Korrektur (neuer Entwurf zum selben Stichtag, der die geltende Bewertung bei der Freigabe ersetzt). */
export function BewertungDialog({ beteiligungId, stichtag, vorlage, onSchliessen }: { beteiligungId: string; stichtag: string; vorlage?: BewertungZeile; onSchliessen: () => void }) {
  const t = useT();
  const f = t.bewertungen.form;
  const formularId = useId();
  const anlegen = useBewertungAnlegen(beteiligungId);
  // Bei abweichender lokaler Währung lässt sich der Wert auch lokal erfassen; der Kurs der Tabelle zum Stichtag rechnet ihn um (Etappe 21).
  const { data: ws } = useQuery(beteiligungWaehrungssicht(beteiligungId, {}));
  const fremd = ws && ws.waehrungen.lokal !== ws.waehrungen.fonds ? ws.waehrungen : null;
  const sprache = useSprache();
  const { werte, feld, pruefeAlle } = useFormular({
    stichtag: vorlage?.stichtag ?? stichtag ?? heuteIso(),
    wert: betragFuerFeld(vorlage?.wert),
    wertLokal: "",
    methode: vorlage?.methode ?? "letzte_runde",
    begruendung: vorlage?.begruendung ?? "",
    grundlage: vorlage?.grundlage ?? "",
  },
  {
    stichtag: datumRegel({ pflicht: true }),
    // Bei abweichender lokaler Währung genügt einer der beiden Werte.
    wert: (w, ws, k) => betragRegel<typeof ws>({ pflicht: !fremd || ws.wertLokal.trim() === "" })(w, ws, k),
    wertLokal: betragRegel(),
  });
  const pflicht = werte.methode !== "anschaffungskosten";
  const fehler = (name: string) => feldText(t, anlegen.error, name);
  const titel = vorlage ? f.titelKorrektur : f.titelNeu;
  return (
    <Seitenpanel titel={titel} onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.abbrechen}</Button>
      <Button type="submit" form={formularId} beschaeftigt={anlegen.isPending}>{f.speichern}</Button>
    </>}>
      <h2 className="cw-t-untertitel">{titel}</h2>
      <p className="app-leer-text">{vorlage ? f.beschreibungKorrektur : f.beschreibungNeu}</p>
      <form
        id={formularId}
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!pruefeAlle()) return;
          anlegen.mutate(
            {
              stichtag: werte.stichtag,
              ...(fremd && betragOderNichts(werte.wertLokal, sprache) ? { wertLokal: betragOderNichts(werte.wertLokal, sprache)!, ...(betragOderNichts(werte.wert, sprache) ? { wert: betragOderNichts(werte.wert, sprache)! } : {}) } : { wert: betragOderNichts(werte.wert, sprache) ?? "" }),
              methode: werte.methode as (typeof METHODEN)[number],
              ...(textOderNichts(werte.begruendung) ? { begruendung: textOderNichts(werte.begruendung) } : {}),
              ...(textOderNichts(werte.grundlage) ? { grundlage: textOderNichts(werte.grundlage) } : {}),
            },
            { onSuccess: onSchliessen },
          );
        }}
      >
        <FehlerHinweis fehler={anlegen.error} bekannt={FELDER} />
        <Feld label={f.stichtag} type="date" required {...feld("stichtag", fehler("stichtag"))} readOnly={vorlage !== undefined} />
        {fremd ? <BetragFeld label={t.waehrung.wertLokal(fremd.lokal)} hilfe={t.waehrung.wertLokalHilfe(fremd.fonds)} {...feld("wertLokal", fehler("wertLokal"))} /> : null}
        <BetragFeld label={fremd ? `${f.wert} (${fremd.fonds})` : f.wert} required={!fremd} {...feld("wert", fehler("wert"))} />
        <Auswahl label={f.methode} {...feld("methode")} fehler={fehler("methode")}>
          {METHODEN.map((m) => (
            <option key={m} value={m}>
              {aufzaehlung(t.bewertungMethode, m)}
            </option>
          ))}
        </Auswahl>
        <Textbereich label={f.begruendung} hilfe={pflicht ? f.begruendungHilfePflicht : f.begruendungHilfeFrei} {...feld("begruendung")} required={pflicht} fehler={fehler("begruendung")} />
        <Feld label={f.grundlage} {...feld("grundlage")} fehler={fehler("grundlage")} />
      </form>
    </Seitenpanel>
  );
}
