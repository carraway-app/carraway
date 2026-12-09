import { lazy, Suspense, useState, type CSSProperties } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Auswahl, Button, Feld, Hinweis, Kontrollfeld, Segment, Status, Tabelle, Textbereich, type TabelleSpalte } from "@carraway/ui";
import { parseWert, wertFuerFeld } from "../extern/abfrage";
import { kennzahlKatalog, kennzahlReihe, useWertAendern, useWertAnlegen, useWertBestaetigen, useWertVerwerfen, SZENARIEN, type OffenerWert, type Punkt, type Reihe, type Szenario } from "../api/kennzahlen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { ABWEICHUNG_SCHWELLE, aktuellesQuartal, PERIODENARTEN, formatAbweichung, formatAbweichungKurz, formatKennzahlWert, kennzahlName, periodeKurz, zeitraum, type Periodenart } from "../lib/kennzahlen";
import { useRechte } from "../lib/rechte";
import { Seitenpanel } from "@carraway/ui";
import { FehlerHinweis } from "./FehlerHinweis";
import { KennzahlUnternehmensAuswahl } from "./KennzahlUnternehmensAuswahl";
import { SchwellenDialog } from "./KennzahlSchwellen";
import { Skelettzeilen } from "./Skelett";

const KennzahlDokumentDialog = lazy(() => import("./KennzahlDokumente").then((m) => ({ default: m.KennzahlDokumentDialog })));

const KennzahlBudget = lazy(() => import("./KennzahlBudget").then((m) => ({ default: m.KennzahlBudget })));

type FehlendeAngabe = { schluessel: string; art: Periodenart; jahr: number; nummer: number };

type Ansicht = "tabelle" | "diagramme";
const ZAHLENTYPEN = new Set(["betrag", "zahl", "prozent"]);

/**
 * Reiter „Kennzahlen“ an der Beteiligung: Werte je Zeitraum und Szenario (Ist, Plan, Forecast) mit Abweichung gegen den Plan, kleine Diagramme mit
 * Tabelle als Alternative, Erfassen und Ändern sowie die Prüfung offener Werte (Bestätigen, Verwerfen).
 */
export function KennzahlenTab({ beteiligungId, fondsId, lesend }: { beteiligungId: string; fondsId: string; lesend: boolean }) {
  const t = useT();
  const sprache = useSprache();
  const k = t.kennzahlen;
  const { darf } = useRechte();
  const jahr = new Date().getFullYear();
  const [zeitraumArt, setZeitraumArt] = useState<Periodenart>("quartal");
  const [bereich, setBereich] = useState({ von: `${jahr - 2}-01-01`, bis: `${jahr}-12-31` });
  const [entwurf, setEntwurf] = useState(bereich);
  const [suche, setSuche] = useState("");
  const [kategorie, setKategorie] = useState("");
  const [auffaellig, setAuffaellig] = useState(false);
  const [schwellen, setSchwellen] = useState<Reihe | null>(null);
  const granularity = { monat: "month", quartal: "quarter", jahr: "year" }[zeitraumArt] as "month" | "quarter" | "year";
  const { data, error, isPending, isPlaceholderData } = useQuery({
    ...kennzahlReihe(beteiligungId, { ...bereich, granularity }), placeholderData: keepPreviousData,
  });
  const zt = k.zeitreihe;
  const [auswahlOffen, setAuswahlOffen] = useState(false);
  const [budgetOffen, setBudgetOffen] = useState(false);
  const [auslesen, setAuslesen] = useState(false);
  const [szenario, setSzenario] = useState<Szenario>("ist");
  const [ansicht, setAnsicht] = useState<Ansicht>("tabelle");
  const [dialog, setDialog] = useState<{ bearbeiten?: OffenerWert; nachtragen?: FehlendeAngabe } | null>(null);
  const bestaetigen = useWertBestaetigen();
  const verwerfen = useWertVerwerfen();
  const schreiben = darf("bearbeiter", fondsId, "kennzahlen") && !lesend;

  if (isPending) return <Skelettzeilen anzahl={4} />;
  if (error || !data) return <FehlerHinweis fehler={error} />;

  const reihen = data.kennzahlen;
  const sichtbar = reihen.filter((r) =>
    (!kategorie || r.kategorie === kategorie) &&
    kennzahlName(r, sprache).toLocaleLowerCase(sprache).includes(suche.trim().toLocaleLowerCase(sprache)) &&
    (!auffaellig || r.punkte.some((p) => p.thresholdStatus)));
  const zeitraeume = [...new Set(reihen.flatMap((r) => r.punkte.map((p) => `${p.periodeBeginn}|${p.periodeEnde}`)))].sort();
  const zeitraumIndex = new Map(zeitraeume.map((z, i) => [z, i]));
  const jeKennzahl = new Map(sichtbar.map((r) => [r.schluessel, new Map(r.punkte.map((p) => [`${p.periodeBeginn}|${p.periodeEnde}`, p]))]));
  const wertDe = (p: Punkt | undefined) => p?.[szenario] ?? null;

  const spalten: TabelleSpalte<Reihe>[] = [
    {
      schluessel: "kennzahl",
      umbruch: "voll",
      zeilenkopf: true,
      className: "app-kz-zeilenkopf",
      kopf: k.spalteKennzahl,
      zelle: (r) => (
        <div className="app-kz-zeilentitel">
          <span>
            {kennzahlName(r, sprache)}
            {r.einheit && ZAHLENTYPEN.has(r.typ) ? <span className="app-kz-einheit"> ({r.einheit})</span> : null}
            {r.angefordert ? <> <span className="app-kz-einheit">{k.angefordert}</span></> : null}
          </span>
          <div className="app-zusammenhang">
            <Verlaufslinie reihe={r} zeitraeume={zeitraumIndex} />
            {ZAHLENTYPEN.has(r.typ) && !lesend && darf("verwalter", fondsId, "kennzahlen") ?
              <Button variante="ruhig" groesse="s" aria-label={k.schwellen.fuer(kennzahlName(r, sprache))} onClick={() => setSchwellen(r)}>{r.thresholdOverride ? k.schwellen.eigenKurz : k.schwellen.titel}</Button> : null}
          </div>
        </div>
      ),
    },
    ...zeitraeume.map((z): TabelleSpalte<Reihe> => {
      const [beginn = "", ende = ""] = z.split("|");
      return {
        schluessel: z,
        kopf: periodeKurz(beginn, ende),
        zahl: true,
        zelle: (r) => {
          const punkt = jeKennzahl.get(r.schluessel)?.get(z);
          const w = wertDe(punkt);
          const plan = szenario === "ist" ? punkt?.plan : null;
          if (!w && !plan) return <span className="app-kz-kein">{k.kein}</span>;
          const abw = szenario === "ist" ? punkt?.abweichung : null;
          const stark = abw?.prozent != null && Math.abs(Number(abw.prozent)) >= ABWEICHUNG_SCHWELLE;
          const richtung = abw ? (Number(abw.absolut) < 0 ? "neg" : Number(abw.absolut) > 0 ? "pos" : "null") : null;
          return (
            <span className="app-kz-zelle">
              <span className="app-zahl">{szenario === "ist" ? <span className="app-kz-einheit">{k.istLinie} </span> : null}{w ? formatKennzahlWert(r.typ, w.wert, r.einheit, sprache, t) : k.kein}</span>
              {plan ? <span className="app-zahl"><span className="app-kz-einheit">{k.planLinie} </span>{formatKennzahlWert(r.typ, plan.wert, r.einheit, sprache, t)}</span> : null}
              {szenario === "ist" && punkt?.thresholdStatus ? (
                <span className={punkt.thresholdStatus === "critical" ? "app-kz-kritisch" : "app-kz-einheit"}>
                  <span aria-hidden="true">⚠ </span>{punkt.thresholdStatus === "critical" ? k.schwellen.kritischKurz : k.schwellen.warnung}
                </span>
              ) : null}
              {abw ? (
                // In der Tabelle kurz unter dem Wert (relative Abweichung), die Langform im Titel und für Screenreader; so passt die Tabelle in die Breite.
                <span className={`app-kz-abw app-kz-abw--${richtung}${stark ? " app-kz-abw--stark" : ""}`} title={formatAbweichung(r.typ, r.einheit, abw.absolut, abw.prozent, sprache, t)}>
                  <span aria-hidden="true">{richtung === "neg" ? "▼ " : richtung === "pos" ? "▲ " : "± "}</span>
                  <span className="cw-nur-lesen">{richtung === "neg" ? k.abweichungNeg : k.abweichungPos}: {formatAbweichung(r.typ, r.einheit, abw.absolut, abw.prozent, sprache, t)}</span>
                  <span aria-hidden="true">{formatAbweichungKurz(r.typ, r.einheit, abw.absolut, abw.prozent, sprache, t)}</span>
                </span>
              ) : null}
            </span>
          );
        },
      };
    }),
    ...(szenario === "ist"
      ? [
          {
            schluessel: "verdichtung",
            kopf: k.verdichtungSpalte,
            zahl: true,
            zelle: (r: Reihe) =>
              r.verdichtung ? (
                <span className="app-kz-zelle">
                  <span className="app-zahl">{formatKennzahlWert(r.typ, r.verdichtung.wert, r.einheit, sprache, t)}</span>
                  <span className="app-kz-einheit">{aufzaehlung(k.verdichtung, r.aggregation)}</span>
                </span>
              ) : (
                <span className="app-kz-kein">{k.kein}</span>
              ),
          } satisfies TabelleSpalte<Reihe>,
        ]
      : []),
  ];

  const offeneSpalten: TabelleSpalte<OffenerWert>[] = [
    { schluessel: "kennzahl", kopf: k.offen.spalten.kennzahl, zelle: (o) => (sprache === "de" ? o.bezeichnungDe : o.bezeichnungEn) },
    { schluessel: "zeitraum", kopf: k.offen.spalten.zeitraum, zelle: (o) => periodeKurz(o.periodeBeginn, o.periodeEnde) },
    { schluessel: "szenario", kopf: k.offen.spalten.szenario, zelle: (o) => aufzaehlung(k.szenario, o.szenario) },
    { schluessel: "wert", kopf: k.offen.spalten.wert, zahl: true, zelle: (o) => formatKennzahlWert(o.typ, o.wert, reihen.find((r) => r.schluessel === o.schluessel)?.einheit ?? "", sprache, t) },
    { schluessel: "quelle", kopf: k.offen.spalten.quelle, zelle: (o) => aufzaehlung(k.quelle, o.quelle) },
    { schluessel: "status", kopf: k.offen.spalten.status, zelle: (o) => <Status variante={o.status === "eingereicht" ? "pruefung" : "entwurf"}>{aufzaehlung(k.status, o.status)}</Status> },
    ...(schreiben
      ? [
          {
            schluessel: "aktion",
            kopf: k.offen.spalten.aktion,
            zelle: (o: OffenerWert) => {
              const name = `${sprache === "de" ? o.bezeichnungDe : o.bezeichnungEn}`;
              const z = periodeKurz(o.periodeBeginn, o.periodeEnde);
              return (
                <span className="app-zusammenhang">
                  <Button variante="sekundaer" aria-label={k.bestaetigenFuer(name, z)} disabled={bestaetigen.isPending || (o.quelle === "unternehmen" && o.status !== "eingereicht")} onClick={() => bestaetigen.mutate(o.id)}>
                    {k.bestaetigen}
                  </Button>
                  {o.quelle === "intern" ? (
                    <Button variante="ruhig" aria-label={k.aendernFuer(name, z)} onClick={() => setDialog({ bearbeiten: o })}>
                      {k.aendern}
                    </Button>
                  ) : null}
                  <Button variante="ruhig" aria-label={k.verwerfenFuer(name, z)} disabled={verwerfen.isPending} onClick={() => verwerfen.mutate(o.id)}>
                    {k.verwerfen}
                  </Button>
                </span>
              );
            },
          } satisfies TabelleSpalte<OffenerWert>,
        ]
      : []),
  ];

  return (
    <>
      <section className="app-karte" aria-labelledby="kennzahlen-titel">
        <div className="app-karte__kopf">
          <h2 id="kennzahlen-titel" className="cw-t-untertitel app-karte__titel">
            {k.titel}
          </h2>
          <div className="app-verlauf__steuerung">
            <Button variante="sekundaer" onClick={() => setBudgetOffen(true)}>{k.budget.titel}</Button>
            <Button variante="sekundaer" onClick={() => setAuswahlOffen(true)}>{k.unternehmensAuswahl.titel}</Button>
            {schreiben && darf("betrachter", fondsId, "dokumente") && darf("betrachter", fondsId, "portfolio") ?
              <Button variante="sekundaer" onClick={() => setAuslesen(true)}>{sprache === "de" ? "Kennzahlen aus Dokument" : "Metrics from a document"}</Button> : null}
            <Segment<Szenario> aria-label={k.szenarioWahl} value={szenario} onChange={setSzenario} options={SZENARIEN.map((s) => ({ wert: s, label: aufzaehlung(k.szenario, s) }))} />
            <Segment<Ansicht>
              aria-label={k.darstellung}
              value={ansicht}
              onChange={setAnsicht}
              options={[
                { wert: "tabelle", label: k.tabelle },
                { wert: "diagramme", label: k.diagramme },
              ]}
            />
            {schreiben ? <Button onClick={() => setDialog({})}>{k.erfassen}</Button> : null}
          </div>
        </div>
        <p className="app-leer-text">{zt.hilfe}</p>
        <form className="app-kz-filter" onSubmit={(e) => { e.preventDefault(); setBereich(entwurf); }}>
          <Auswahl label={zt.stufe} value={zeitraumArt} onChange={(e) => setZeitraumArt(e.target.value as Periodenart)}>
            {PERIODENARTEN.map((art) => <option key={art} value={art}>{aufzaehlung(k.zeitraumArt, art)}</option>)}
          </Auswahl>
          <Feld label={zt.von} type="date" max={entwurf.bis} required value={entwurf.von} onChange={(e) => setEntwurf({ ...entwurf, von: e.target.value })} />
          <Feld label={zt.bis} type="date" min={entwurf.von} required value={entwurf.bis} onChange={(e) => setEntwurf({ ...entwurf, bis: e.target.value })} />
          <Button type="submit" variante="sekundaer">{zt.anwenden}</Button>
          <Feld label={zt.suche} type="search" value={suche} onChange={(e) => setSuche(e.target.value)} />
          <Auswahl label={zt.kategorie} value={kategorie} onChange={(e) => setKategorie(e.target.value)}>
            <option value="">{zt.alle}</option>
            {Object.entries(k.kategorie).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </Auswahl>
          <label className="app-kz-schalter"><Kontrollfeld checked={auffaellig} onChange={(e) => setAuffaellig(e.target.checked)} /> {zt.auffaellig}</label>
        </form>
        {reihen.length === 0 ? (
          <p className="app-leer-text">{k.keine}</p>
        ) : ansicht === "tabelle" ? (
          <>
            <Tabelle beschriftung={`${k.titel}, ${aufzaehlung(k.szenario, szenario)}`} dicht spalten={spalten} zeilen={sichtbar} zeilenSchluessel={(r) => r.schluessel} leer={zt.keineTreffer} laedt={isPlaceholderData} />
            {szenario === "ist" ? <p className="app-leer-text app-kz-hinweis">{k.abweichungHinweis(ABWEICHUNG_SCHWELLE)}</p> : null}
          </>
        ) : (
          <div className="app-kz-multiples">
            {sichtbar
              .filter((r) => ZAHLENTYPEN.has(r.typ) && r.punkte.length > 0)
              .map((r) => (
                <Diagramm key={r.schluessel} reihe={r} />
              ))}
            {sichtbar.every((r) => !ZAHLENTYPEN.has(r.typ) || r.punkte.length === 0) ? <p className="app-leer-text">{k.keineWerte}</p> : null}
          </div>
        )}
      </section>

      <section className="app-karte" aria-labelledby="kennzahlen-offen">
        <h2 id="kennzahlen-offen" className="cw-t-untertitel app-karte__titel">
          {k.offen.titel}
        </h2>
        {data.offen.length === 0 ? <p className="app-leer-text">{k.offen.keine}</p> : <Tabelle beschriftung={k.offen.beschriftung} spalten={offeneSpalten} zeilen={data.offen} zeilenSchluessel={(o) => o.id} />}
        {bestaetigen.error ? <FehlerHinweis fehler={bestaetigen.error} /> : null}
        {verwerfen.error ? <FehlerHinweis fehler={verwerfen.error} /> : null}
      </section>

      <section className="app-karte">
        <h2 className="cw-t-untertitel">Runway</h2>
        {data.runway ? <p>{data.runway.calculation} {sprache === "de" ? "Monate" : "months"} · {data.runway.asOfDate}</p>
          : <p>{sprache === "de" ? "Offen: Kontostand und drei aufeinanderfolgende Monatswerte für den Netto-Mittelabfluss erforderlich." : "Pending: requires a cash balance and three consecutive monthly net cash burn values."}</p>}
      </section>
      <FehlendeKennzahlen beteiligungId={beteiligungId} schreiben={schreiben} nachtragen={(angabe) => setDialog({ nachtragen: angabe })} />
      {budgetOffen ? <Suspense fallback={<Skelettzeilen anzahl={3} />}>
        <KennzahlBudget id={beteiligungId} pruefen={schreiben} hochladen={schreiben && darf("bearbeiter", fondsId, "dokumente") && darf("bearbeiter", fondsId, "portfolio")} schliessen={() => setBudgetOffen(false)} />
      </Suspense> : null}
      {schwellen ? <SchwellenDialog id={beteiligungId} reihe={schwellen} onSchliessen={() => setSchwellen(null)} /> : null}
      {auswahlOffen ? <KennzahlUnternehmensAuswahl beteiligungId={beteiligungId} fondsId={fondsId} kannAendern={!lesend && darf("verwalter", fondsId, "kennzahlen")} onSchliessen={() => setAuswahlOffen(false)} /> : null}
      {auslesen ? <Suspense fallback={null}><KennzahlDokumentDialog id={beteiligungId} hochladen={darf("bearbeiter", fondsId, "dokumente") && darf("bearbeiter", fondsId, "portfolio")} schliessen={() => setAuslesen(false)} /></Suspense> : null}
      {dialog ? <WertDialog beteiligungId={beteiligungId} {...(dialog.bearbeiten ? { bearbeiten: dialog.bearbeiten } : {})} {...(dialog.nachtragen ? { nachtragen: dialog.nachtragen } : {})} onSchliessen={() => setDialog(null)} /> : null}
    </>
  );
}

function Verlaufslinie({ reihe, zeitraeume }: { reihe: Reihe; zeitraeume: Map<string, number> }) {
  const k = useT().kennzahlen.zeitreihe;
  if (!ZAHLENTYPEN.has(reihe.typ)) return null;
  const punkte = reihe.punkte.flatMap((p) => p.ist ? [{ x: zeitraeume.get(`${p.periodeBeginn}|${p.periodeEnde}`)!, y: Number(p.ist.wert) }] : []);
  if (punkte.length < 2) return <span className="app-kz-einheit">{k.keinTrend}</span>;
  const werte = punkte.map((p) => p.y);
  const min = Math.min(...werte);
  const max = Math.max(...werte);
  const graph = punkte.map(({ x, y }) => `${2 + 62 * x / (zeitraeume.size - 1)},${max === min ? 10 : 18 - 16 * (y - min) / (max - min)}`).join(" ");
  const differenz = werte.at(-1)! - werte[0]!;
  return (
    <span className="app-kz-trend">
      <svg viewBox="0 0 66 20" aria-hidden="true"><polyline className="app-kz-linie" points={graph} /></svg>
      <span>{differenz > 0 ? k.steigend : differenz < 0 ? k.fallend : k.stabil}</span>
    </span>
  );
}

/** Kleines Diagramm je Kennzahl: Ist als durchgezogene Linie in der Textfarbe, Plan gestrichelt, Skalen je Diagramm eigen; Werte als Text unter dem Diagramm. */
function Diagramm({ reihe }: { reihe: Reihe }) {
  const t = useT();
  const sprache = useSprache();
  const k = t.kennzahlen;
  const punkte = reihe.punkte;
  const werte = punkte.flatMap((p) => [p.ist, p.plan].filter((w) => w !== null).map((w) => Number(w!.wert)));
  const kleinste = Math.min(...werte);
  const groesste = Math.max(...werte);
  const spanne = groesste - kleinste || 1;
  const B = 200;
  const H = 64;
  const x = (i: number) => (punkte.length === 1 ? B / 2 : 8 + (i * (B - 16)) / (punkte.length - 1));
  const y = (w: number) => H - 8 - ((w - kleinste) / spanne) * (H - 16);
  const linie = (feld: "ist" | "plan") =>
    punkte
      .map((p, i) => (p[feld] ? `${x(i).toFixed(1)},${y(Number(p[feld]!.wert)).toFixed(1)}` : null))
      .filter((s): s is string => s !== null)
      .join(" ");
  const erster = punkte[0]!;
  const letzter = punkte.at(-1)!;
  const name = kennzahlName(reihe, sprache);
  const alternative = k.diagrammAlternative(name, punkte.length, periodeKurz(erster.periodeBeginn, erster.periodeEnde), periodeKurz(letzter.periodeBeginn, letzter.periodeEnde));
  const letzterIst = [...punkte].reverse().find((p) => p.ist)?.ist;
  return (
    <figure className="app-kz-diagramm">
      <figcaption className="app-kz-diagramm__titel">{name}</figcaption>
      <svg viewBox={`0 0 ${B} ${H}`} role="img" aria-label={alternative} className="app-kz-svg" style={{ "--punkte": punkte.length } as CSSProperties}>
        <line x1="0" y1={H - 1} x2={B} y2={H - 1} className="app-kz-achse" />
        {linie("plan") ? <polyline points={linie("plan")} className="app-kz-linie app-kz-linie--plan" /> : null}
        {linie("ist") ? <polyline points={linie("ist")} className="app-kz-linie app-kz-linie--ist" /> : null}
        {punkte.map((p, i) => (p.ist ? <circle key={`${p.periodeBeginn}-${p.periodeEnde}`} cx={x(i)} cy={y(Number(p.ist.wert))} r="2.5" className="app-kz-punkt" /> : null))}
      </svg>
      <div className="app-kz-diagramm__fuss">
        <span>
          {periodeKurz(erster.periodeBeginn, erster.periodeEnde)} – {periodeKurz(letzter.periodeBeginn, letzter.periodeEnde)}
        </span>
        <span className="app-zahl">{letzterIst ? formatKennzahlWert(reihe.typ, letzterIst.wert, reihe.einheit, sprache, t) : k.kein}</span>
      </div>
      <div className="app-kz-legende" aria-hidden="true">
        <span className="app-kz-legende__ist">{k.istLinie}</span>
        <span className="app-kz-legende__plan">{k.planLinie}</span>
      </div>
    </figure>
  );
}

/** Erfassen eines neuen Wertes oder Ändern eines offenen Wertes eigener Eingabe. */
function FehlendeKennzahlen({ beteiligungId, schreiben, nachtragen }: { beteiligungId: string; schreiben: boolean; nachtragen: (e: FehlendeAngabe) => void }) {
  const sprache = useSprache();
  const de = sprache === "de";
  const vorigerMonat = new Date();
  vorigerMonat.setDate(1);
  vorigerMonat.setMonth(vorigerMonat.getMonth() - 1);
  const [monat, setMonat] = useState(`${vorigerMonat.getFullYear()}-${String(vorigerMonat.getMonth() + 1).padStart(2, "0")}`);
  const [art, setArt] = useState<"monat" | "quartal">("quartal");
  const [jahr, m] = monat.split("-").map(Number);
  const nummer = art === "quartal" ? Math.ceil((m ?? 1) / 3) : (m ?? 1);
  const z = jahr && m ? zeitraum(art, jahr, nummer) : null;
  const { data, error, isPending } = useQuery({ ...kennzahlReihe(beteiligungId, z ? { von: z.beginn, bis: z.ende } : {}), enabled: !!z });
  const fehlend = z ? (data?.kennzahlen ?? []).filter((r) => r.angefordert && r.periodizitaet !== "jahr" &&
    (art === "quartal" || r.periodizitaet === "monat") &&
    !r.punkte.some((p) => p.periodeBeginn === z.beginn && p.periodeEnde === z.ende && p.ist)) : [];
  return (
    <section className="app-karte">
      <h2 className="cw-t-untertitel">{de ? "Fehlende bestätigte Ist-Angaben" : "Missing confirmed actuals"}</h2>
      <div className="app-knoepfe">
        <Feld label={de ? "Monat der Periode" : "Month in period"} type="month" value={monat} onChange={(e) => setMonat(e.target.value)} />
        <Auswahl label={de ? "Periode" : "Period"} value={art} onChange={(e) => setArt(e.target.value === "monat" ? "monat" : "quartal")}>
          <option value="monat">{de ? "Monat" : "Month"}</option>
          <option value="quartal">{de ? "Quartal" : "Quarter"}</option>
        </Auswahl>
      </div>
      {z && isPending ? <Skelettzeilen anzahl={2} /> : null}
      {error ? <FehlerHinweis fehler={error} /> : null}
      {z && data ? <p>{z.kurz} · {fehlend.length ? (de ? "Fehlende Angaben aus dem Kennzahlensatz" : "Missing metrics from the company’s metric set") : (de ? "Keine fehlenden Angaben aus dem Kennzahlensatz" : "No missing metrics from the company’s metric set")}</p> : null}
      {fehlend.length && jahr ? <ul>{fehlend.map((r) => <li key={r.schluessel}>
        {kennzahlName(r, sprache)}
        {schreiben ? <Button variante="ruhig" onClick={() => nachtragen({ schluessel: r.schluessel, art, jahr, nummer })}>{de ? "Nachtragen" : "Enter value"}</Button> : null}
      </li>)}</ul> : null}
    </section>
  );
}

function WertDialog({ beteiligungId, bearbeiten, nachtragen, onSchliessen }: { beteiligungId: string; bearbeiten?: OffenerWert; nachtragen?: FehlendeAngabe; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const k = t.kennzahlen;
  const { data: katalog } = useQuery(kennzahlKatalog());
  const anlegen = useWertAnlegen(beteiligungId);
  const aendern = useWertAendern();
  const q = aktuellesQuartal();
  const [schluessel, setSchluessel] = useState(bearbeiten?.schluessel ?? nachtragen?.schluessel ?? "");
  const [art, setArt] = useState<Periodenart>(nachtragen?.art ?? "quartal");
  const [jahr, setJahr] = useState(String(nachtragen?.jahr ?? q.jahr));
  const [nummer, setNummer] = useState(String(nachtragen?.nummer ?? q.nummer));
  const [szenario, setSzenario] = useState<Szenario>(bearbeiten?.szenario ?? "ist");
  const [wert, setWert] = useState(bearbeiten ? wertFuerFeld(bearbeiten.typ, bearbeiten.wert, sprache) : "");
  const [kommentar, setKommentar] = useState(bearbeiten?.kommentar ?? "");
  const [meldung, setMeldung] = useState<string | null>(null);
  const definition = katalog?.find((d) => d.schluessel === (bearbeiten?.schluessel ?? schluessel));
  const typ = (definition?.typ ?? bearbeiten?.typ ?? "betrag") as "betrag" | "zahl" | "prozent" | "ja_nein" | "text";
  const fehler = bearbeiten ? aendern.error : anlegen.error;

  function senden() {
    setMeldung(null);
    const g = parseWert(typ, wert, sprache);
    if ("fehler" in g) return setMeldung(k.wertHilfe[typ] ?? "");
    if (bearbeiten) {
      aendern.mutate({ id: bearbeiten.id, json: { wert: g.wert, kommentar: kommentar.trim() === "" ? null : kommentar.trim() } }, { onSuccess: onSchliessen });
      return;
    }
    if (!definition) return setMeldung(k.felder.kennzahl);
    const z = zeitraum(art, Number(jahr), Number(nummer));
    anlegen.mutate(
      { schluessel: definition.schluessel, periodeBeginn: z.beginn, periodeEnde: z.ende, szenario, wert: g.wert, ...(kommentar.trim() ? { kommentar: kommentar.trim() } : {}) },
      { onSuccess: onSchliessen },
    );
  }

  return (
    <Seitenpanel titel={bearbeiten ? k.aendernTitel : k.erfassenTitel} onSchliessen={onSchliessen}>
      <h2 className="cw-t-untertitel">{bearbeiten ? k.aendernTitel : k.erfassenTitel}</h2>
      {bearbeiten ? null : <Hinweis>{k.korrekturHinweis}</Hinweis>}
      <form
        className="app-formular"
        onSubmit={(e) => {
          e.preventDefault();
          senden();
        }}
      >
        {bearbeiten ? (
          <p>
            <strong>{sprache === "de" ? bearbeiten.bezeichnungDe : bearbeiten.bezeichnungEn}</strong> · {periodeKurz(bearbeiten.periodeBeginn, bearbeiten.periodeEnde)} · {aufzaehlung(k.szenario, bearbeiten.szenario)}
          </p>
        ) : (
          <>
            <Auswahl label={k.felder.kennzahl} value={schluessel} onChange={(e) => setSchluessel(e.target.value)} required>
              <option value="">–</option>
              {(katalog ?? []).map((d) => (
                <option key={d.schluessel} value={d.schluessel}>
                  {kennzahlName(d, sprache)}
                </option>
              ))}
            </Auswahl>
            <Auswahl label={k.felder.zeitraumArt} value={art} onChange={(e) => setArt(e.target.value as Periodenart)}>
              {(["monat", "quartal", "jahr"] as const).map((a) => (
                <option key={a} value={a}>
                  {aufzaehlung(k.zeitraumArt, a)}
                </option>
              ))}
            </Auswahl>
            <Feld label={k.felder.jahr} type="number" min={2000} max={2100} value={jahr} onChange={(e) => setJahr(e.target.value)} required />
            {art === "jahr" ? null : (
              <Auswahl label={k.felder.nummer} value={nummer} onChange={(e) => setNummer(e.target.value)}>
                {Array.from({ length: art === "monat" ? 12 : 4 }, (_, i) => (
                  <option key={i + 1} value={String(i + 1)}>
                    {art === "monat" ? k.nummerMonat(i + 1) : k.nummerQuartal(i + 1)}
                  </option>
                ))}
              </Auswahl>
            )}
            <Auswahl label={k.felder.szenario} value={szenario} onChange={(e) => setSzenario(e.target.value as Szenario)}>
              {SZENARIEN.map((s) => (
                <option key={s} value={s}>
                  {aufzaehlung(k.szenario, s)}
                </option>
              ))}
            </Auswahl>
          </>
        )}
        {typ === "ja_nein" ? (
          <Auswahl label={k.felder.wert} value={wert} onChange={(e) => setWert(e.target.value)} required>
            <option value="">–</option>
            <option value="ja">{k.jaNein.ja}</option>
            <option value="nein">{k.jaNein.nein}</option>
          </Auswahl>
        ) : (
          <Feld label={k.felder.wert} value={wert} onChange={(e) => setWert(e.target.value)} inputMode={typ === "text" ? "text" : "decimal"} hilfe={k.wertHilfe[typ]} fehler={meldung ?? undefined} required />
        )}
        <Textbereich label={k.felder.kommentar} value={kommentar} onChange={(e) => setKommentar(e.target.value)} maxLength={1000} />
        {fehler ? <FehlerHinweis fehler={fehler} /> : null}
        <Button type="submit" disabled={anlegen.isPending || aendern.isPending}>
          {k.speichern}
        </Button>
      </form>
    </Seitenpanel>
  );
}

