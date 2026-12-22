import { begruendungAnzeigen } from "../lib/bewertungstexte";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Auswahl, Button, Markdown, Status, Tabelle, Textbereich, formatBetrag, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { rundeDetail, type RundeDetail, type RundeZeile } from "../api/abfragen";
import { useBewertungAendern, useRundeAktion } from "../api/mutationen";
import { Seitenpanel } from "@carraway/ui";
import { betragFuerFeld, betragOderNichts, textOderNull, useFormular } from "../komponenten/formular";
import { Bewertungspruefung } from "../komponenten/Bewertungspruefung";
import { formatDifferenz } from "../komponenten/Bewertungsrichtlinie";
import { BetragFeld } from "../komponenten/BetragFeld";
import { betragRegel, pflichtRegel } from "../lib/feldpruefung";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { Skelettzeilen } from "../komponenten/Skelett";
import { feldText } from "../i18n/fehler";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { useNamen, useSichtbarerName } from "../lib/namen";
import { useRechte } from "../lib/rechte";
import { formatZeitpunkt } from "../lib/zeit";
import { firmaZiel } from "../lib/firma";

type Entwurf = RundeDetail["bewertungen"][number];
const METHODEN = ["anschaffungskosten", "letzte_runde", "multiplikator", "dcf", "sonstige"] as const;

export function RundenpruefungHistorie({ runde, onSchliessen }: { runde: RundeZeile; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const { data, error, isPending } = useQuery(rundeDetail(runde.id));
  return <Seitenpanel titel={t.runde.offeneRunde(formatDatum(runde.stichtag, sprache))} onSchliessen={onSchliessen}>
    <FehlerHinweis fehler={error} />
    {isPending ? <Skelettzeilen anzahl={3} /> : null}
    {data?.pruefung ? <Bewertungspruefung pruefung={data.pruefung} rundeId={runde.id} stichtag={runde.stichtag} darfBearbeiten={false} /> : null}
  </Seitenpanel>;
}

export function OffeneRunde({ runde, fondsId, onSchliessen }: { runde: RundeZeile; fondsId: string; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const r = t.runde;
  const { ich, darf } = useRechte();
  const { data, error, isPending } = useQuery(rundeDetail(runde.id));
  const aktion = useRundeAktion();
  const person = useNamen([runde.erstelltVon, ...(data?.bewertungen ?? []).flatMap((x) => (x.freigaben ?? []).map((f) => f.von))]);
  const sichtbar = useSichtbarerName();
  const [aendern, setAendern] = useState<Entwurf | null>(null);
  const darfFreigeben = darf("freigeber", fondsId, "portfolio");
  const darfAendern = darf("bearbeiter", fondsId, "portfolio");
  const selbst = ich !== undefined && runde.erstelltVon === ich.id;
  const grund = !darfFreigeben ? t.rechte.braucht(aufzaehlung(t.rolle, "freigeber")) : selbst ? t.rechte.vierAugenRunde : null;
  const [meldung, setMeldung] = useState<string | null>(null);
  const [blockiert, setBlockiert] = useState<{ beteiligungId: string; organisation: string; code: string }[]>([]);
  const uebersprungen = data?.uebersprungen ?? [];

  const spalten: TabelleSpalte<Entwurf>[] = [
    {
      schluessel: "unternehmen",
      kopf: r.spalten.unternehmen,
      zelle: (x) => (
        <Link {...firmaZiel({ beteiligungId: x.beteiligungId, organisationId: x.organisationId, fondsId }, { stichtag: runde.stichtag })} aria-label={r.zurBeteiligung(x.organisation)}>
          {x.organisation}
        </Link>
      ),
    },
    { schluessel: "wert", kopf: r.spalten.wert, zahl: true, zelle: (x) => formatBetrag(x.wert, sprache) },
    { schluessel: "veraenderung", kopf: t.bewertungen.freigabe.veraenderung, zahl: true, zelle: (x) => x.vorwert ? formatDifferenz(Number(x.wert) - Number(x.vorwert.wert), sprache, data?.pruefung?.waehrung ?? "EUR") : t.gemeinsam.keinWert },
    { schluessel: "methode", kopf: r.spalten.methode, zelle: (x) => aufzaehlung(t.bewertungMethode, x.methode) },
    { schluessel: "begruendung", kopf: r.spalten.begruendung, umbruch: "vorschau", zelle: (x) => <Markdown text={begruendungAnzeigen(x.begruendung, x.bogen?.policyVersion, t, sprache)} /> },
    { schluessel: "status", kopf: t.bewertungen.spalten.status, zelle: (x) => <>
      <Status variante={x.status === "freigegeben" ? "freigegeben" : x.status === "verworfen" ? "fehlt" : "pruefung"}>{aufzaehlung(t.bewertungen.status, x.status)}</Status>
      {x.freigaben?.length || (x.status === "entwurf" && x.bewertungsfreigaben === 2) ? <div>
        <span>{t.bewertungen.freigabestand(x.freigaben?.length ?? 0, x.status === "entwurf" ? x.bewertungsfreigaben : x.freigaben.length)}</span>
        <ul className="app-liste-klein">{(x.freigaben ?? []).map((f) => <li key={f.von}>{sichtbar(person(f.von)) ? t.bewertungen.freigegebenVon(sichtbar(person(f.von))!, formatZeitpunkt(f.am, sprache)) : t.bewertungen.freigegebenAm(formatZeitpunkt(f.am, sprache))}</li>)}</ul>
      </div> : null}
    </> },
    ...(darfAendern
      ? [
          {
            schluessel: "aktion",
            kopf: r.spalten.aktion,
            zelle: (x: Entwurf) =>
              x.status === "entwurf" && !x.bogen ? (
                <Button variante="sekundaer" aria-label={r.aendernFuer(x.organisation)} onClick={() => setAendern(x)}>
                  {r.aendern}
                </Button>
              ) : (
                t.gemeinsam.keinWert
              ),
          },
        ]
      : []),
  ];

  function ausfuehren(a: "freigeben" | "verwerfen") {
    setMeldung(null);
    setBlockiert([]);
    aktion.mutate(
      { id: runde.id, aktion: a },
      {
        onSuccess: (antwort) => {
          if (a === "freigeben" && "freigegeben" in antwort) {
            setBlockiert(antwort.blockiert ?? []);
            setMeldung(antwort.runde.status === "freigegeben" ? r.freigegeben(antwort.freigegeben) : r.teilweiseFreigegeben(antwort.freigegeben, antwort.ausstehend));
          } else setMeldung(r.verworfenMeldung);
        },
      },
    );
  }

  return (
    <Seitenpanel titel={r.offeneRunde(formatDatum(runde.stichtag, sprache))} breit onSchliessen={onSchliessen} aktionen={
    <>
        <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.schliessen}</Button>
        <Button beschaeftigt={aktion.isPending} disabled={grund !== null || !data?.bewertungen.some((x) => x.status === "entwurf")} aria-describedby={grund ? `runde-grund-${runde.id}` : undefined} onClick={() => ausfuehren("freigeben")}>
          {r.freigeben}
        </Button>
        <Button variante="gefahr" beschaeftigt={aktion.isPending} disabled={!darfFreigeben || !data?.bewertungen.some((x) => x.status === "entwurf")} onClick={() => ausfuehren("verwerfen")}>
          {r.verwerfen}
        </Button>
    </>
    }>
    <section aria-labelledby={`runde-${runde.id}`}>
      <div className="app-karte__kopf">
        <h2 id={`runde-${runde.id}`} className="cw-t-untertitel app-karte__titel">
          {r.offeneRunde(formatDatum(runde.stichtag, sprache))}
        </h2>
        <Status variante="pruefung">{aufzaehlung(r.vorschlaege, runde.vorschlag)}</Status>
      </div>
      <p className="app-leer-text">{r.erstelltVon(sichtbar(person(runde.erstelltVon)), formatZeitpunkt(runde.erstelltAm, sprache))}</p>
      <h3 className="app-gruppen-titel">{r.entwuerfe}</h3>
      {isPending ? <Skelettzeilen anzahl={3} /> : null}
      {error ? <FehlerHinweis fehler={error} /> : null}
      {data && data.bewertungen.length === 0 ? <p className="app-leer-text">{r.keineEntwuerfe}</p> : null}
      {data && data.bewertungen.length > 0 ? <Tabelle beschriftung={r.entwuerfeTabelle} spalten={spalten} zeilen={data.bewertungen} zeilenSchluessel={(x) => x.id} /> : null}
      <p className="app-leer-text">{r.lesen}</p>

      {data && uebersprungen.length > 0 ? (
        <>
          <h3 className="app-gruppen-titel">{r.uebersprungen}</h3>
          <ul className="app-liste-klein" aria-label={r.uebersprungen}>
            {uebersprungen.map((u) => (
              <li key={u.beteiligungId}>
                <Link {...firmaZiel({ beteiligungId: u.beteiligungId, organisationId: u.organisationId, fondsId }, { stichtag: runde.stichtag })}>
                  {u.organisation}
                </Link>
                : {aufzaehlung(r.gruende, u.grund)}
              </li>
            ))}
          </ul>
        </>
      ) : data ? (
        <p className="app-leer-text">{r.keineUebersprungen}</p>
      ) : null}

      {data?.pruefung ? <Bewertungspruefung pruefung={data.pruefung} rundeId={runde.id} stichtag={runde.stichtag} darfBearbeiten={darfAendern} /> : null}
      <FehlerHinweis fehler={aktion.error} />
      {meldung ? <p role="status">{meldung}</p> : null}
      {blockiert.length ? <ul className="app-liste-klein">{blockiert.map((x) => (
        <li key={x.beteiligungId}>{x.organisation} · {aufzaehlung(t.fehler, x.code)}</li>
      ))}</ul> : null}
      {grund ? (
        <p id={`runde-grund-${runde.id}`} className="app-leer-text">
          {grund}
        </p>
      ) : null}
      {aendern ? <EntwurfAendernDialog entwurf={aendern} onSchliessen={() => setAendern(null)} /> : null}
    </section>
    </Seitenpanel>
  );
}

/** Wert, Methode und Begründung eines offenen Entwurfs ändern (PATCH); die Begründung bleibt außer bei Anschaffungskosten Pflicht. */
export function EntwurfAendernDialog({ entwurf, onSchliessen }: { entwurf: Omit<Entwurf, "vorwert">; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const f = t.bewertungen.form;
  const r = t.runde;
  const aendern = useBewertungAendern();
  const pflicht = entwurf.methode !== "anschaffungskosten";
  const { werte, feld, pruefeAlle } = useFormular(
    { wert: betragFuerFeld(entwurf.wert), methode: entwurf.methode as string, begruendung: entwurf.begruendung ?? "" },
    // Die Begründung ist außer bei Anschaffungskosten Pflicht; die Methode kann im Formular wechseln.
    { wert: betragRegel({ pflicht: true }), begruendung: (w, ws, k) => (ws.methode !== "anschaffungskosten" ? pflichtRegel<typeof ws>()(w, ws, k) : undefined) },
  );
  const fehler = (name: string) => feldText(t, aendern.error, name);
  return (
    <Seitenpanel titel={r.aendernForm.titel} onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.abbrechen}</Button>
      <Button type="submit" form="panel-seiten-bewertungsrunde-1" beschaeftigt={aendern.isPending}>
            {r.aendernForm.speichern}
          </Button>
    </>}>
      <h2 className="cw-t-untertitel">{r.aendernForm.titel}</h2>
      <p className="app-leer-text">{r.aendernForm.beschreibung(entwurf.organisation)}</p>
      <form id="panel-seiten-bewertungsrunde-1"
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!pruefeAlle()) return;
          aendern.mutate(
            { id: entwurf.id, wert: betragOderNichts(werte.wert, sprache) ?? "", methode: werte.methode as (typeof METHODEN)[number], begruendung: textOderNull(werte.begruendung) },
            { onSuccess: onSchliessen },
          );
        }}
      >
        <FehlerHinweis fehler={aendern.error} bekannt={["wert", "methode", "begruendung"]} />
        <BetragFeld label={f.wert} {...feld("wert", fehler("wert"))} />
        <Auswahl label={f.methode} {...feld("methode")} fehler={fehler("methode")}>
          {METHODEN.map((m) => (
            <option key={m} value={m}>
              {aufzaehlung(t.bewertungMethode, m)}
            </option>
          ))}
        </Auswahl>
        <Textbereich markdown label={f.begruendung} hilfe={pflicht ? f.begruendungHilfePflicht : f.begruendungHilfeFrei} {...feld("begruendung", fehler("begruendung"))} required={pflicht} />
      </form>
    </Seitenpanel>
  );
}
