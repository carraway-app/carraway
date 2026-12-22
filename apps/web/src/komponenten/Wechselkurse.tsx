import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Feld, Hinweis, Kontrollfeld, Seitenpanel, Status, Tabelle, Textbereich, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { kursAbrufZustand, kursListe, useKursAbrufSetzen, useKursAnlegen, useKursImport, useKursImportEzb, type Kurs, type KursImportErgebnis } from "../api/waehrung";
import { heuteIso } from "../api/datum";
import { useSprache, useT } from "../i18n";
import { formatZeitpunkt } from "../lib/zeit";
import { DateiDropzone } from "./DateiDropzone";
import { BetragFeld } from "./BetragFeld";
import { WaehrungAuswahl } from "./WaehrungAuswahl";
import { betragOderNichts, useFormular } from "./formular";
import { feldText } from "../i18n/fehler";
import { betragRegel, datumRegel, waehrungRegel } from "../lib/feldpruefung";
import { FehlerHinweis } from "./FehlerHinweis";
import { formatKurs } from "./Waehrungsleiste";

/**
 * Kurstabelle für globale Verwalter (Etappe 21): Kurse ansehen, von Hand erfassen, korrigieren (neuer Eintrag mit Grund, der alte bleibt) und aus einer Datei
 * importieren (erst prüfen, dann übernehmen). Dazu der optionale Abruf der EZB-Referenzkurse: Haken für den täglichen Lauf des Servers und ein Knopf für die Historie.
 */
export function Wechselkurse() {
  const t = useT();
  const k = t.waehrung.kurse;
  const sprache = useSprache();
  const [alle, setAlle] = useState(false);
  const [dialog, setDialog] = useState<null | { korrektur?: Kurs } | "import" | "ecb">(null);
  const { data, error, isPending } = useQuery(kursListe({ alle }));
  const spalten: TabelleSpalte<Kurs>[] = [
    { schluessel: "datum", kopf: k.spalten.datum, zelle: (z) => <span className="app-zahl">{formatDatum(z.datum, sprache)}</span> },
    { schluessel: "paar", kopf: k.spalten.paar, zelle: (z) => `${z.basis}/${z.quote}` },
    { schluessel: "kurs", kopf: k.spalten.kurs, zahl: true, zelle: (z) => formatKurs(z.kurs, sprache) },
    { schluessel: "quelle", kopf: k.spalten.quelle, zelle: (z) => (z.quelleDatei ? `${k.quelle[z.quelle] ?? z.quelle}: ${z.quelleDatei}` : (k.quelle[z.quelle] ?? z.quelle)) },
    { schluessel: "erfasst", kopf: k.spalten.erfasst, zelle: (z) => formatZeitpunkt(z.erfasstAm, sprache) },
    { schluessel: "status", kopf: t.waehrung.kurse.gilt, zelle: (z) => <Status variante={z.gilt ? "freigegeben" : "pruefung"}>{z.gilt ? k.gilt : k.ersetzt}</Status> },
    {
      schluessel: "aktion",
      kopf: <span className="cw-nur-lesen">{k.spalten.aktion}</span>,
      zelle: (z) =>
        z.gilt ? (
          <Button variante="ruhig" aria-label={k.korrigierenFuer(`${z.basis}/${z.quote}`, formatDatum(z.datum, sprache))} onClick={() => setDialog({ korrektur: z })}>
            {k.korrigieren}
          </Button>
        ) : (
          t.gemeinsam.keinWert
        ),
    },
  ];
  return (
    <section className="app-gruppe" aria-label={k.titel}>
      <h2 className="cw-t-untertitel">{k.titel}</h2>
      <p className="app-leer-text">{k.beschreibung}</p>
      <p className="app-leer-text">{k.regel}</p>
      <div className="app-aktionen__knoepfe">
        <Button onClick={() => setDialog({})}>{k.erfassen}</Button>
        <Button variante="sekundaer" onClick={() => setDialog("import")}>
          {k.importieren}
        </Button>
        <Button variante="sekundaer" onClick={() => setDialog("ecb")}>
          {k.historieAbrufen}
        </Button>
        <Button variante="ruhig" aria-pressed={alle} onClick={() => setAlle(!alle)}>
          {alle ? k.nurGueltige : k.mitErsetzten}
        </Button>
      </div>
      <AutomatischerImport />
      {error ? <FehlerHinweis fehler={error} /> : null}
      {isPending ? <p aria-busy="true">{t.gemeinsam.laedt}</p> : null}
      {data && data.length === 0 ? <p className="app-leer-text">{k.keine}</p> : null}
      {data && data.length > 0 ? <Tabelle dicht beschriftung={k.tabellenBeschriftung} spalten={spalten} zeilen={data} zeilenSchluessel={(z) => z.id} /> : null}
      {dialog === "import" || dialog === "ecb" ? <ImportDialog ezb={dialog === "ecb"} onSchliessen={() => setDialog(null)} /> : dialog ? <KursDialog {...(dialog.korrektur ? { korrektur: dialog.korrektur } : {})} onSchliessen={() => setDialog(null)} /> : null}
    </section>
  );
}

/** Haken für den täglichen Lauf des Servers mit dem Ergebnis des letzten Laufs. */
function AutomatischerImport() {
  const t = useT();
  const sprache = useSprache();
  const a = t.waehrung.kurse.auto;
  const { data, error } = useQuery(kursAbrufZustand());
  const setzen = useKursAbrufSetzen();
  const meldung = (code: string | null) => (code ? ((t.fehler as Record<string, string | undefined>)[code] ?? a.fehlerUnbekannt) : a.fehlerUnbekannt);
  return (
    <div className="app-gruppe">
      <h3 className="cw-t-untertitel">{a.titel}</h3>
      <p className="app-leer-text">{a.beschreibung}</p>
      <FehlerHinweis fehler={error ?? setzen.error} />
      {data ? (
        <>
          <Kontrollfeld label={a.haken} checked={data.aktiv} disabled={setzen.isPending} onChange={(ev) => setzen.mutate(ev.target.checked)} />
          <p className="app-leer-text" role="status">
            {!data.letzterLaufAm
              ? a.nochKeinLauf
              : data.letztesErgebnis === "error"
                ? a.letzterLaufFehler(formatZeitpunkt(data.letzterLaufAm, sprache), meldung(data.letzterFehler))
                : a.letzterLaufOk(formatZeitpunkt(data.letzterLaufAm, sprache), data.letzteNeue ?? 0, data.letzteAbweichende ?? 0)}
          </p>
        </>
      ) : null}
    </div>
  );
}

function KursDialog({ korrektur, onSchliessen }: { korrektur?: Kurs; onSchliessen: () => void }) {
  const t = useT();
  const f = t.waehrung.kurse.form;
  const anlegen = useKursAnlegen();
  const sprache = useSprache();
  const { werte, feld, pruefeAlle } = useFormular(
    { datum: korrektur?.datum ?? heuteIso(), basis: korrektur?.basis ?? "EUR", quote: korrektur?.quote ?? "USD", kurs: korrektur?.kurs ?? "", grund: "" },
    {
      datum: datumRegel({ pflicht: true }),
      basis: waehrungRegel({ pflicht: true }),
      quote: (w, ws, k) => waehrungRegel<typeof ws>({ pflicht: true })(w, ws, k) ?? (w === ws.basis ? { code: "waehrungGleich" } : undefined),
      // Wie die API: höchstens zehn Stellen vor und acht nach dem Komma, größer als null.
      kurs: betragRegel({ vorzeichen: "positiv", pflicht: true, nachkomma: 8, ganzstellen: 10 }),
      grund: (w) => (korrektur && w.trim() === "" ? { code: "pflicht" } : undefined),
    },
  );
  const fehler = (name: string) => feldText(t, anlegen.error, name);
  const titel = korrektur ? f.titelKorrektur : f.titelNeu;
  const vorhanden = anlegen.error && "code" in anlegen.error && (anlegen.error as { code: string }).code === "rate_exists" ? String((anlegen.error as { zusatz?: { kurs?: string } }).zusatz?.kurs ?? "") : null;
  return (
    <Seitenpanel titel={titel} onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.abbrechen}</Button>
      <Button type="submit" form="panel-komponenten-wechselkurse-1" beschaeftigt={anlegen.isPending}>
            {korrektur ? f.korrekturSpeichern : f.speichern}
          </Button>
    </>}>
      <h2 className="cw-t-untertitel">{titel}</h2>
      <form id="panel-komponenten-wechselkurse-1"
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!pruefeAlle()) return;
          anlegen.mutate(
            {
              datum: werte.datum,
              basis: werte.basis.trim().toUpperCase(),
              quote: werte.quote.trim().toUpperCase(),
              kurs: betragOderNichts(werte.kurs, sprache) ?? "",
              ...(korrektur ? { korrigiertKursId: korrektur.id, grund: werte.grund.trim() } : {}),
            },
            { onSuccess: onSchliessen },
          );
        }}
      >
        <FehlerHinweis fehler={anlegen.error} bekannt={["datum", "basis", "quote", "kurs", "grund"]} />
        {vorhanden ? <Hinweis>{f.vorhanden(vorhanden)}</Hinweis> : null}
        <Feld label={f.datum} type="date" required {...feld("datum", fehler("datum"))} readOnly={Boolean(korrektur)} />
        <WaehrungAuswahl label={f.basis} required {...feld("basis", fehler("basis"))} disabled={Boolean(korrektur)} />
        <WaehrungAuswahl label={f.quote} required {...feld("quote", fehler("quote"))} disabled={Boolean(korrektur)} />
        <BetragFeld label={f.kurs} hilfe={f.kursHilfe} required {...feld("kurs", fehler("kurs"))} />
        {korrektur ? <Textbereich label={f.grund} rows={2} required {...feld("grund", fehler("grund"))} /> : null}
      </form>
    </Seitenpanel>
  );
}

function ImportDialog({ ezb, onSchliessen }: { ezb: boolean; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const i = t.waehrung.kurse.import;
  const dateiImport = useKursImport();
  const ezbImport = useKursImportEzb();
  const importieren = ezb ? ezbImport : dateiImport;
  const [inhalt, setInhalt] = useState<{ name: string; text: string } | null>(null);
  const [waehrungen, setWaehrungen] = useState("");
  const [ab, setAb] = useState("");
  const [ergebnis, setErgebnis] = useState<KursImportErgebnis | null>(null);
  const [leer, setLeer] = useState(false);
  const [importe, setImporte] = useState(0);
  const fertig = (r: KursImportErgebnis, vorschau: boolean) => {
    setErgebnis(r);
    if (!vorschau) setImporte((n) => n + 1);
  };

  const optionen = () => ({
    waehrungen: waehrungen
      .split(/[\s,;]+/)
      .map((x) => x.trim().toUpperCase())
      .filter((x) => x !== ""),
    ...(ab ? { ab } : {}),
  });
  const los = (vorschau: boolean) => {
    const o = optionen();
    if (ezb) {
      ezbImport.mutate({ vorschau, ...(o.waehrungen.length ? { waehrungen: o.waehrungen } : {}), ...(o.ab ? { ab: o.ab } : {}) }, { onSuccess: (r) => fertig(r, vorschau) });
      return;
    }
    if (!inhalt) {
      setLeer(true);
      return;
    }
    setLeer(false);
    dateiImport.mutate({ inhalt: inhalt.text, dateiname: inhalt.name, vorschau, ...(o.waehrungen.length ? { waehrungen: o.waehrungen } : {}), ...(o.ab ? { ab: o.ab } : {}) }, { onSuccess: (r) => fertig(r, vorschau) });
  };
  return (
    <Seitenpanel titel={ezb ? i.ezbTitel : i.titel} onSchliessen={onSchliessen} breit verwerfschutz="alle" gespeichert={importe}>
      <h2 className="cw-t-untertitel">{ezb ? i.ezbTitel : i.titel}</h2>
      <p className="app-leer-text">{ezb ? i.ezbBeschreibung : i.beschreibung}</p>
      <div className="cw-formularstapel">
        <FehlerHinweis fehler={importieren.error} />
        {ezb ? null : <DateiDropzone
          label={i.datei}
          accept=".csv,.txt,text/csv,text/plain"
          dateiname={inhalt?.name}
          deaktiviert={importieren.isPending}
          onDateien={async ([datei]) => {
            setErgebnis(null);
            if (datei) setInhalt({ name: datei.name, text: await datei.text() });
          }}
        />}
        {leer ? <Hinweis>{i.dateiLeer}</Hinweis> : null}
        <Feld label={i.waehrungen} hilfe={i.waehrungenHilfe} value={waehrungen} onChange={(e) => setWaehrungen(e.target.value)} />
        <Feld label={i.ab} type="date" value={ab} onChange={(e) => setAb(e.target.value)} />
        <div className="cw-formularaktionen">
          <Button variante="sekundaer" beschaeftigt={importieren.isPending} onClick={() => los(true)}>
            {ezb ? i.ezbPruefen : i.pruefen}
          </Button>
          <Button beschaeftigt={importieren.isPending} disabled={!ergebnis || ergebnis.uebernommen || ergebnis.neu === 0} onClick={() => los(false)}>
            {i.uebernehmen}
          </Button>
        </div>
        {ergebnis ? (
          <div className="app-gruppe" role="status">
            <p>
              <strong>{i.format[ergebnis.format] ?? ergebnis.format}</strong>: {ergebnis.uebernommen ? i.uebernommen(ergebnis.neu) : i.ergebnis(ergebnis.neu, ergebnis.unveraendert, ergebnis.abweichendAnzahl)}
            </p>
            {ergebnis.abweichend.length > 0 ? (
              <Hinweis titel={i.abweichendTitel}>
                <ul className="app-waehrungsleiste__luecken">
                  {ergebnis.abweichend.slice(0, 8).map((a, n) => (
                    <li key={n}>{i.abweichendZeile(`${a.basis}/${a.quote}`, formatDatum(a.datum, sprache), formatKurs(a.kurs, sprache), formatKurs(a.vorhanden, sprache))}</li>
                  ))}
                </ul>
              </Hinweis>
            ) : null}
            {ergebnis.dateifehler.length > 0 ? (
              <Hinweis titel={i.fehlerTitel}>
                <ul className="app-waehrungsleiste__luecken">
                  {ergebnis.dateifehler.slice(0, 8).map((f, n) => (
                    <li key={n}>{i.fehlerZeile(f.zeile, i.dateifehler[f.code]?.(f.wert) ?? f.meldung)}</li>
                  ))}
                </ul>
              </Hinweis>
            ) : null}
          </div>
        ) : null}
      </div>
    </Seitenpanel>
  );
}
