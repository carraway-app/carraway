import { FormularDialog } from "./FormularDialog";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Auswahl, Button, Kontrollfeld, Feld, Textbereich, Formulargruppe } from "@carraway/ui";
import { DATENSPRACHE } from "../lib/datensprache";
import { fondsStammdaten, useFondsAendern, useFondsAnlegen, type FondsDaten } from "../api/fonds-stammdaten";
import { useSprache, useT } from "../i18n";
import { feldText } from "../i18n/fehler";
import { useRechte } from "../lib/rechte";
import { formatBetragCent } from "../lib/zahl";
import { FehlerHinweis } from "./FehlerHinweis";
import { betragFuerFeld, betragOderNichts, useFormular } from "./formular";
import { BetragFeld } from "./BetragFeld";
import { WaehrungAuswahl } from "./WaehrungAuswahl";
import { betragRegel, ganzzahlRegel, pflichtRegel, waehrungRegel } from "../lib/feldpruefung";

interface FondsStammdatenProps {
  fondsId?: string;
  onFondsWahl: (id: string) => void;
}

export default function FondsStammdaten({ fondsId, onFondsWahl }: FondsStammdatenProps) {
  return fondsId ? <FondsDetails key={fondsId} fondsId={fondsId} /> : <FondsAnlage onFondsWahl={onFondsWahl} />;
}

function FondsAnlage({ onFondsWahl }: Pick<FondsStammdatenProps, "onFondsWahl">) {
  const { ich } = useRechte();
  const t = useT();
  const [offen, setOffen] = useState(false);
  if (!ich?.globalVerwalter) return null;
  return (
    <>
      <Button variante="primaer" onClick={() => setOffen(true)}>{t.fondsStamm.anlegen}</Button>
      {offen && (
        <FondsFormular
          onSchliessen={() => setOffen(false)}
          onGespeichert={(id) => {
            setOffen(false);
            onFondsWahl(id);
          }}
        />
      )}
    </>
  );
}

function FondsDetails({ fondsId }: { fondsId: string }) {
  const { darf } = useRechte();
  const t = useT();
  const f = t.fondsStamm;
  const sprache = useSprache();
  const { data, error, isPending, refetch } = useQuery(fondsStammdaten(fondsId));
  const [offen, setOffen] = useState(false);
  const kannBearbeiten = darf("verwalter", fondsId, "fondsverwaltung");

  return (
    <section className="app-karte" aria-labelledby="fonds-stammdaten-titel">
      <div className="app-karte__kopf">
        <h2 id="fonds-stammdaten-titel" className="cw-t-untertitel app-karte__titel">{f.titel}</h2>
        {data && kannBearbeiten ? <Button variante="sekundaer" onClick={() => setOffen(true)}>{f.bearbeiten}</Button> : null}
      </div>
      {isPending && <p role="status">{t.gemeinsam.laedt}</p>}
      {error && (
        <>
          <FehlerHinweis fehler={error} />
          <Button variante="sekundaer" onClick={() => void refetch()}>{t.gemeinsam.erneutVersuchen}</Button>
        </>
      )}
      {data && (
        <dl className="app-fakten">
          <div><dt>{f.name}</dt><dd>{data.name}</dd></div>
          <div><dt>{f.kurzname}</dt><dd>{data.kurzname}</dd></div>
          <div><dt>{f.vintage}</dt><dd>{data.vintage}</dd></div>
          <div><dt>{f.zeichnungskapital}</dt><dd className="app-zahl">{formatBetragCent(data.zeichnungskapital, sprache, data.waehrung)}</dd></div>
          <div><dt>{f.waehrung}</dt><dd>{data.waehrung}</dd></div>
          <div><dt>{f.bewertungsfreigaben}</dt><dd>{data.bewertungsfreigaben ?? 1}</dd></div>
          <div><dt>{f.kapitalfreigaben}</dt><dd>{data.kapitalfreigaben ?? 2}</dd></div>
          <div><dt>{f.wiederabruf}</dt><dd>{data.wiederabrufErlaubt ? f.wiederabrufJa : f.wiederabrufNein}</dd></div>
          <div><dt>{f.runway}</dt><dd>{f.runwayWert(data.runwayWarnungMonate ?? 12, data.runwayKritischMonate ?? 6)}</dd></div>
          <div><dt>{f.fristen}</dt><dd>{fristenText(data.quartalsfristen, f)}</dd></div>
          {/* Inhaber, Bank, IBAN und BIC je auf einer Zeile; die IBAN bricht nicht um. */}
          <div className="app-fakt--breit"><dt>{f.bankverbindung}</dt><dd lang={DATENSPRACHE}>{data.bankIban
            ? [data.bankKontoinhaber, data.bankName, data.bankIban.replace(/(.{4})(?=.)/g, "$1\u00a0"), data.bankBic].filter(Boolean).map((teil, i) => <span key={i} className="app-fakt__zeile">{teil}</span>)
            : f.bankFehlt}</dd></div>
          {data.anschrift ? <div><dt>{f.anschrift}</dt><dd lang={DATENSPRACHE} style={{ whiteSpace: "pre-line" }}>{data.anschrift}</dd></div> : null}
        </dl>
      )}
      {data && offen && kannBearbeiten && (
        <FondsFormular fonds={data} onSchliessen={() => setOffen(false)} onGespeichert={() => setOffen(false)} />
      )}
    </section>
  );
}

const FELDER = ["name", "kurzname", "vintage", "zeichnungskapital", "waehrung", "runwayWarnungMonate", "runwayKritischMonate"];
const FRISTEN = ["datenTage", "bewertungTage", "freigabeTage", "meldungTage"] as const;
type Fristen = Partial<Record<(typeof FRISTEN)[number], number>>;

/** Fristen in Worten, zum Beispiel „Daten bis Tag 15 · Bewertung bis Tag 20“; ohne Fristen „Keine Fristen“. */
function fristenText(fristen: Fristen | null | undefined, f: { fristenKeine: string; frist: Record<(typeof FRISTEN)[number], string>; fristWert: (schritt: string, tage: number) => string }) {
  const teile = FRISTEN.flatMap((k) => (fristen?.[k] ? [f.fristWert(f.frist[k], fristen[k])] : []));
  return teile.length ? teile.join(" · ") : f.fristenKeine;
}

function FondsFormular({ fonds: aktuelleDaten, onSchliessen, onGespeichert }: {
  fonds?: FondsDaten;
  onSchliessen: () => void;
  onGespeichert: (id: string) => void;
}) {
  const t = useT();
  const sprache = useSprache();
  const f = t.fondsStamm;
  const anlegen = useFondsAnlegen();
  const aendern = useFondsAendern();
  // Änderungen werden gegen den Stand bei Öffnen ermittelt, auch wenn die Abfrage im Hintergrund neu lädt.
  const [fonds] = useState(aktuelleDaten);
  const mutation = fonds ? aendern : anlegen;
  const [freigaben, setFreigaben] = useState<1 | 2>(fonds?.bewertungsfreigaben ?? 1);
  const [kapitalfreigaben, setKapitalfreigaben] = useState<1 | 2>(fonds?.kapitalfreigaben ?? 2);
  const [wiederabrufErlaubt, setWiederabrufErlaubt] = useState(fonds?.wiederabrufErlaubt ?? false);
  const [pruefpflicht, setPruefpflicht] = useState(fonds?.bewertungspruefung?.aktiv ?? false);
  const schwellen = fonds?.bewertungspruefung ?? { begruendungMonate: 12, grossMonate: 24, grossProzent: 15 };
  const { werte, feld, pruefeAlle } = useFormular({
    name: fonds?.name ?? "",
    kurzname: fonds?.kurzname ?? "",
    vintage: fonds ? String(fonds.vintage) : "",
    zeichnungskapital: betragFuerFeld(fonds?.zeichnungskapital),
    waehrung: fonds?.waehrung ?? "EUR",
    begruendungMonate: String(schwellen.begruendungMonate),
    grossMonate: String(schwellen.grossMonate),
    grossProzent: String(schwellen.grossProzent),
    anschrift: fonds?.anschrift ?? "",
    bankKontoinhaber: fonds?.bankKontoinhaber ?? "",
    bankName: fonds?.bankName ?? "",
    bankIban: fonds?.bankIban ?? "",
    bankBic: fonds?.bankBic ?? "",
    runwayWarnungMonate: String(fonds?.runwayWarnungMonate ?? 12),
    runwayKritischMonate: String(fonds?.runwayKritischMonate ?? 6),
    ...Object.fromEntries(FRISTEN.map((k) => [k, fonds?.quartalsfristen?.[k] ? String(fonds.quartalsfristen[k]) : ""])) as Record<(typeof FRISTEN)[number], string>,
  },
  {
    name: pflichtRegel(),
    kurzname: pflichtRegel(),
    vintage: ganzzahlRegel({ min: 1, pflicht: true, stellen: 4 }),
    zeichnungskapital: betragRegel({ vorzeichen: "positiv", pflicht: true }),
    waehrung: waehrungRegel({ pflicht: true }),
    begruendungMonate: ganzzahlRegel({ min: 1, max: 120, pflicht: true }),
    grossMonate: ganzzahlRegel({ min: 1, max: 120, pflicht: true }),
    grossProzent: (wert) => wert.trim() && Number.isFinite(Number(wert)) && Number(wert) >= 0 && Number(wert) <= 100
      ? undefined : { code: "bereich", werte: [0, 100] },
    runwayWarnungMonate: ganzzahlRegel({ min: 2, max: 60, pflicht: true }),
    runwayKritischMonate: ganzzahlRegel({ min: 1, max: 59, pflicht: true }),
    datenTage: ganzzahlRegel({ min: 1, max: 28 }),
    bewertungTage: ganzzahlRegel({ min: 1, max: 120 }),
    freigabeTage: ganzzahlRegel({ min: 1, max: 120 }),
    meldungTage: ganzzahlRegel({ min: 1, max: 120 }),
  });
  const titel = fonds ? f.bearbeiten : f.anlegen;
  const feldfehler = (name: string) => feldText(t, mutation.error, name);

  function senden() {
    if (mutation.isPending || !pruefeAlle()) return;
    const name = werte.name.trim();
    const kurzname = werte.kurzname.trim();
    const vintage = Number(werte.vintage);
    const zeichnungskapital = betragOderNichts(werte.zeichnungskapital, sprache) ?? "";
    const onSuccess = (neu: { id: string }) => onGespeichert(neu.id);
    if (!fonds) {
      anlegen.mutate({ name, kurzname, vintage, zeichnungskapital, waehrung: werte.waehrung }, { onSuccess });
      return;
    }
    const bewertungspruefung = { aktiv: pruefpflicht, begruendungMonate: Number(werte.begruendungMonate), grossMonate: Number(werte.grossMonate), grossProzent: Number(werte.grossProzent) };
    const schwellenGeaendert = pruefpflicht !== (fonds.bewertungspruefung?.aktiv ?? false) || bewertungspruefung.begruendungMonate !== schwellen.begruendungMonate ||
      bewertungspruefung.grossMonate !== schwellen.grossMonate || bewertungspruefung.grossProzent !== schwellen.grossProzent;
    const runwayWarnungMonate = Number(werte.runwayWarnungMonate);
    const runwayKritischMonate = Number(werte.runwayKritischMonate);
    const fristen: Fristen = Object.fromEntries(FRISTEN.flatMap((k) => (werte[k].trim() ? [[k, Number(werte[k])]] : [])));
    const quartalsfristen = Object.keys(fristen).length ? fristen : null;
    const json = {
      ...(schwellenGeaendert ? { bewertungspruefung } : {}),
      ...(runwayWarnungMonate !== (fonds.runwayWarnungMonate ?? 12) ? { runwayWarnungMonate } : {}),
      ...(runwayKritischMonate !== (fonds.runwayKritischMonate ?? 6) ? { runwayKritischMonate } : {}),
      ...(JSON.stringify(quartalsfristen) !== JSON.stringify(fonds.quartalsfristen ?? null) ? { quartalsfristen } : {}),
      ...(freigaben !== (fonds.bewertungsfreigaben ?? 1) ? { bewertungsfreigaben: freigaben } : {}),
      ...(kapitalfreigaben !== (fonds.kapitalfreigaben ?? 2) ? { kapitalfreigaben } : {}),
      ...(wiederabrufErlaubt !== (fonds.wiederabrufErlaubt ?? false) ? { wiederabrufErlaubt } : {}),
      // Briefkopf und Bankverbindung (Issue #612): leere Felder löschen den Wert.
      ...Object.fromEntries((["anschrift", "bankKontoinhaber", "bankName", "bankIban", "bankBic"] as const)
        .filter((feldname) => werte[feldname].trim() !== (fonds[feldname] ?? ""))
        .map((feldname) => [feldname, werte[feldname].trim() || null])),
      ...(werte.name !== fonds.name ? { name } : {}),
      ...(werte.kurzname !== fonds.kurzname ? { kurzname } : {}),
      ...(vintage !== fonds.vintage ? { vintage } : {}),
      ...(zeichnungskapital !== betragFuerFeld(fonds.zeichnungskapital) ? { zeichnungskapital } : {}),
    };
    if (Object.keys(json).length === 0) onSchliessen();
    else aendern.mutate({ id: fonds.id, json }, { onSuccess });
  }

  return (
    <FormularDialog titel={titel} onSchliessen={onSchliessen} speichern={fonds ? f.speichern : f.anlegen} laeuft={mutation.isPending}
      onSubmit={(e) => { e.preventDefault(); senden(); }}
    >
      <FehlerHinweis fehler={mutation.error} bekannt={FELDER} />
      <Feld label={f.name} required maxLength={200} {...feld("name", feldfehler("name"))} />
      <Feld label={f.kurzname} required maxLength={80} {...feld("kurzname", feldfehler("kurzname"))} />
      <Feld label={f.vintage} type="number" min={1} max={9999} step={1} required {...feld("vintage", feldfehler("vintage"))} />
      <BetragFeld label={f.zeichnungskapital} required {...feld("zeichnungskapital", feldfehler("zeichnungskapital"))} />
      <WaehrungAuswahl label={f.waehrung} hilfe={fonds ? undefined : f.waehrungHinweis} required={!fonds} disabled={Boolean(fonds)} {...feld("waehrung", feldfehler("waehrung"))} />
      {fonds ? <Auswahl label={f.bewertungsfreigaben} value={freigaben} onChange={(e) => setFreigaben(e.target.value === "2" ? 2 : 1)}>
        <option value="1">1</option>
        <option value="2">2</option>
      </Auswahl> : null}
      {fonds ? <Auswahl label={f.kapitalfreigaben} hilfe={f.kapitalfreigabenHilfe} value={kapitalfreigaben} onChange={(e) => setKapitalfreigaben(e.target.value === "1" ? 1 : 2)}>
        <option value="1">1</option>
        <option value="2">2</option>
      </Auswahl> : null}
      {fonds ? <>
        <Kontrollfeld label={f.wiederabrufErlauben} checked={wiederabrufErlaubt} onChange={(e) => setWiederabrufErlaubt(e.target.checked)} />
        <p className="app-leer-text">{f.wiederabrufHilfe}</p>
        <Kontrollfeld label={f.bewertungspruefungPflicht} checked={pruefpflicht} onChange={(e) => setPruefpflicht(e.target.checked)} />
        <Feld label={f.begruendungMonate} type="number" min={1} max={120} required {...feld("begruendungMonate")} />
        <Feld label={f.grossProzent} type="number" min={0} max={100} step="any" required {...feld("grossProzent")} />
        <Feld label={f.grossMonate} type="number" min={1} max={120} required {...feld("grossMonate")} />
      </> : null}
      {fonds ? <Formulargruppe className="app-gruppe">
        <legend className="cw-feld__label">{f.runway}</legend>
        <p className="app-leer-text">{f.runwayHilfe}</p>
        <Feld label={f.runwayWarnung} type="number" min={2} max={60} required {...feld("runwayWarnungMonate", feldfehler("runwayWarnungMonate"))} />
        <Feld label={f.runwayKritisch} type="number" min={1} max={59} required {...feld("runwayKritischMonate", feldfehler("runwayKritischMonate"))} />
      </Formulargruppe> : null}
      {fonds ? <Formulargruppe className="app-gruppe">
        <legend className="cw-feld__label">{f.fristen}</legend>
        <p className="app-leer-text">{f.fristenHilfe}</p>
        {FRISTEN.map((k) => <Feld key={k} label={f.frist[k]} type="number" min={1} max={k === "datenTage" ? 28 : 120} {...feld(k)} />)}
      </Formulargruppe> : null}
      {fonds ? <Formulargruppe className="app-gruppe">
        <legend className="cw-feld__label">{f.mitteilungen}</legend>
        <p className="app-leer-text">{f.mitteilungenHilfe}</p>
        <Textbereich label={f.anschrift} rows={3} maxLength={500} {...feld("anschrift", feldfehler("anschrift"))} />
        <Feld label={f.bankKontoinhaber} maxLength={200} {...feld("bankKontoinhaber", feldfehler("bankKontoinhaber"))} />
        <Feld label={f.bankName} maxLength={200} {...feld("bankName", feldfehler("bankName"))} />
        <Feld label={f.bankIban} maxLength={50} autoComplete="off" {...feld("bankIban", feldfehler("bankIban"))} />
        <Feld label={f.bankBic} maxLength={20} autoComplete="off" {...feld("bankBic", feldfehler("bankBic"))} />
      </Formulargruppe> : null}
    </FormularDialog>
  );
}
