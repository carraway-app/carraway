import { lazy, Suspense, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Auswahl, Button, DotsThreeIcon, Feld, Hinweis, InfoKnopf, Kontrollfeld, Menue, Segment, Status, Tabelle, Textbereich, useUiTexte, type TabelleSpalte } from "@carraway/ui";
import { parseWert } from "../extern/wert-eingabe";
import { wertFuerFeld } from "../extern/abfrage";
import { kennzahlKatalog, kennzahlReihe, useWertAendern, useWertAnlegen, useWertBestaetigen, useWertVerwerfen, SZENARIEN, type OffenerWert, type Punkt, type Reihe, type Szenario } from "../api/kennzahlen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { ABWEICHUNG_SCHWELLE, aktuellesQuartal, PERIODENARTEN, formatAbweichung, formatAbweichungKurz, formatKennzahlWert, kennzahlName, periodeKurz, zeitraum, type Periodenart } from "../lib/kennzahlen";
import { useRechte } from "../lib/rechte";
import { useVorliebe } from "../lib/vorliebe";
import { Seitenpanel } from "@carraway/ui";
import { FehlerHinweis } from "./FehlerHinweis";
import { KennzahlUnternehmensAuswahl } from "./KennzahlUnternehmensAuswahl";
import { SchwellenDialog } from "./KennzahlSchwellen";
import { RunwayKarte, SchwellenDiagramm, istZahlenreihe } from "./KennzahlGrafik";
import { Skelettzeilen } from "./Skelett";

const KennzahlDokumentDialog = lazy(() => import("./KennzahlDokumente").then((m) => ({ default: m.KennzahlDokumentDialog })));

const KennzahlBudget = lazy(() => import("./KennzahlBudget").then((m) => ({ default: m.KennzahlBudget })));

export type FehlendeAngabe = { schluessel: string; art: Periodenart; jahr: number; nummer: number };

type Ansicht = "tabelle" | "diagramme";
const ANSICHTEN: readonly Ansicht[] = ["diagramme", "tabelle"];
const ZAHLENTYPEN = new Set(["betrag", "zahl", "prozent"]);
const KATEGORIEN = ["finanzen", "betrieb", "esg_umwelt", "esg_sozial", "esg_governance"];

/** Stabile Sortierung nach Kategorie in der Reihenfolge des Katalogs; unbekannte Kategorien am Ende. */
function nachKategorie<R extends { kategorie: string }>(reihen: R[]): R[] {
  const rang = (k: string) => (KATEGORIEN.includes(k) ? KATEGORIEN.indexOf(k) : KATEGORIEN.length);
  return reihen.map((r, i) => ({ r, i })).sort((a, b) => rang(a.r.kategorie) - rang(b.r.kategorie) || a.i - b.i).map((x) => x.r);
}

/**
 * Kennzahlen an der Beteiligung: Runway als Bullet Graph, je Kennzahl ein Diagramm mit Schwellenband (Tabelle als Alternative), Werte je Zeitraum
 * und Szenario (Ist, Plan, Forecast) mit Abweichung gegen den Plan, Erfassen und Ändern sowie die Prüfung offener Werte (Bestätigen, Verwerfen).
 */
export function KennzahlenTab({ beteiligungId, fondsId, lesend }: { beteiligungId: string; fondsId: string; lesend: boolean }) {
  const t = useT();
  const ui = useUiTexte();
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
  // Diagramme sind der Standard; die Wahl merkt sich die Anwendung je Person.
  const [ansicht, setAnsicht] = useVorliebe<Ansicht>("kennzahlen.ansicht", ANSICHTEN, "diagramme");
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
  const schwellenKnopf = (r: Reihe) =>
    ZAHLENTYPEN.has(r.typ) && !lesend && darf("verwalter", fondsId, "kennzahlen") ?
      <Button variante="ruhig" groesse="s" aria-label={k.schwellen.fuer(kennzahlName(r, sprache))} onClick={() => setSchwellen(r)}>{r.thresholdOverride ? k.schwellen.eigenKurz : k.schwellen.titel}</Button> : null;
  const ohneDiagramm = sichtbar.filter((r) => !istZahlenreihe(r)).length;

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
            {r.einheit && ZAHLENTYPEN.has(r.typ) ? <> <span className="app-kz-einheit">({r.einheit})</span></> : null}
            {r.angefordert ? <> <span className="app-kz-einheit">{k.angefordert}</span></> : null}
          </span>
          <div className="app-zusammenhang">
            <Verlaufslinie reihe={r} zeitraeume={zeitraumIndex} />
            {schwellenKnopf(r)}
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
                  <Button variante="sekundaer" aria-label={k.bestaetigenFuer(name, z)} beschaeftigt={bestaetigen.isPending} disabled={(o.quelle === "unternehmen" && o.status !== "eingereicht")} onClick={() => bestaetigen.mutate(o.id)}>
                    {k.bestaetigen}
                  </Button>
                  {o.quelle === "intern" ? (
                    <Button variante="ruhig" aria-label={k.aendernFuer(name, z)} onClick={() => setDialog({ bearbeiten: o })}>
                      {k.aendern}
                    </Button>
                  ) : null}
                  <Button variante="ruhig" aria-label={k.verwerfenFuer(name, z)} beschaeftigt={verwerfen.isPending} onClick={() => verwerfen.mutate(o.id)}>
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
      <RunwayKarte runway={data.runway} vorquartal={data.runwayVorquartal ?? null} schwellen={data.runwaySchwellen} />
      <section className="app-karte" aria-labelledby="kennzahlen-titel">
        <div className="app-karte__kopf">
          <div className="app-bereichskopf__titel">
            <h2 id="kennzahlen-titel" className="cw-t-untertitel app-karte__titel">
              {k.titel}
            </h2>
            <InfoKnopf>{zt.hilfe}</InfoKnopf>
          </div>
          <div className="app-verlauf__steuerung">
            <Segment<Szenario> aria-label={k.szenarioWahl} value={szenario} onChange={setSzenario} options={SZENARIEN.map((s) => ({ wert: s, label: aufzaehlung(k.szenario, s) }))} />
            <Segment<Ansicht>
              aria-label={k.darstellung}
              value={ansicht}
              onChange={setAnsicht}
              options={[
                { wert: "diagramme", label: k.diagramme },
                { wert: "tabelle", label: k.tabelle },
              ]}
            />
            {/* Budget, Kennzahlensatz und Auslesen aus Dokumenten stehen im Menü „⋯“, die Hauptaktion allein ganz außen. */}
            <Menue
              aria-label={ui.weitereAktionen}
              title={ui.weitereAktionen}
              ausloeser={<DotsThreeIcon size={18} />}
              ausloeserKlasse="cw-button cw-button--sekundaer cw-seitenkopf__mehr"
              eintraege={[
                { id: "budget", label: k.budget.titel, onClick: () => setBudgetOffen(true) },
                { id: "satz", label: k.unternehmensAuswahl.titel, onClick: () => setAuswahlOffen(true) },
                ...(schreiben && darf("betrachter", fondsId, "dokumente") && darf("betrachter", fondsId, "portfolio") ? [{ id: "dokument", label: k.ausDokument, onClick: () => setAuslesen(true) }] : []),
              ]}
            />
            {schreiben ? <Button onClick={() => setDialog({})}>{k.erfassen}</Button> : null}
          </div>
        </div>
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
            {/* Ohne Filter auf eine Kategorie nach Kategorie gruppiert (Gruppenzeilen, Entscheidung 552), Reihenfolge des Katalogs innerhalb der Gruppe. */}
            <Tabelle className="app-kz-tabelle" beschriftung={`${k.titel}, ${aufzaehlung(k.szenario, szenario)}`} dicht spalten={spalten}
              zeilen={kategorie ? sichtbar : nachKategorie(sichtbar)} zeilenSchluessel={(r) => r.schluessel} leer={zt.keineTreffer} laedt={isPlaceholderData}
              {...(kategorie ? {} : { gruppen: { schluessel: (r: Reihe) => r.kategorie, titel: (g: string) => aufzaehlung(k.kategorie, g) } })} />
            {szenario === "ist" ? <p className="app-leer-text app-kz-hinweis">{k.abweichungHinweis(ABWEICHUNG_SCHWELLE)}</p> : null}
          </>
        ) : (
          <>
            <div className="app-kz-multiples">
              {sichtbar.filter(istZahlenreihe).map((r) => <SchwellenDiagramm key={r.schluessel} reihe={r} aktion={schwellenKnopf(r)} />)}
              {sichtbar.some(istZahlenreihe) ? null : <p className="app-leer-text">{sichtbar.length === 0 ? zt.keineTreffer : k.keineWerte}</p>}
            </div>
            {ohneDiagramm > 0 ? (
              <p className="app-leer-text app-kz-hinweis">
                {k.ohneDiagramm(ohneDiagramm)} <Button variante="ruhig" groesse="s" onClick={() => setAnsicht("tabelle")}>{k.zurTabelle}</Button>
              </p>
            ) : null}
          </>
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

/** Erfassen eines neuen Wertes oder Ändern eines offenen Wertes eigener Eingabe. */
function FehlendeKennzahlen({ beteiligungId, schreiben, nachtragen }: { beteiligungId: string; schreiben: boolean; nachtragen: (e: FehlendeAngabe) => void }) {
  const t = useT();
  const sprache = useSprache();
  const f = t.kennzahlen.fehlend;
  const vorigerMonat = new Date();
  vorigerMonat.setDate(1);
  vorigerMonat.setMonth(vorigerMonat.getMonth() - 1);
  const [monat, setMonat] = useState(`${vorigerMonat.getFullYear()}-${String(vorigerMonat.getMonth() + 1).padStart(2, "0")}`);
  const [art, setArt] = useState<"monat" | "quartal">("quartal");
  const [jahr, m] = monat.split("-").map(Number);
  const nummer = art === "quartal" ? Math.ceil((m ?? 1) / 3) : (m ?? 1);
  const z = jahr && m ? zeitraum(art, jahr, nummer) : null;
  const { data, error, isPending } = useQuery({ ...kennzahlReihe(beteiligungId, z ? { von: z.beginn, bis: z.ende } : {}), enabled: !!z });
  // Monatskennzahlen (z. B. Mittelabfluss) sind im Quartal erst vollständig, wenn alle drei Monatswerte bestätigt sind.
  const monate = z && art === "quartal" && jahr ? [0, 1, 2].map((i) => zeitraum("monat", jahr, (nummer - 1) * 3 + 1 + i)) : [];
  const vorhanden = (r: Reihe, p: { beginn: string; ende: string }) => r.punkte.some((x) => x.periodeBeginn === p.beginn && x.periodeEnde === p.ende && x.ist);
  const fehlend = z ? (data?.kennzahlen ?? []).filter((r) => r.angefordert && r.periodizitaet !== "jahr" &&
    (art === "quartal" || r.periodizitaet === "monat") &&
    !(art === "quartal" && r.periodizitaet === "monat" ? monate.every((m) => vorhanden(r, m)) : vorhanden(r, z))) : [];
  return (
    <section className="app-karte">
      <h2 className="cw-t-untertitel">{f.titel}</h2>
      <div className="app-knoepfe">
        <Feld label={f.monat} type="month" value={monat} onChange={(e) => setMonat(e.target.value)} />
        <Auswahl label={f.periode} value={art} onChange={(e) => setArt(e.target.value === "monat" ? "monat" : "quartal")}>
          <option value="monat">{aufzaehlung(t.kennzahlen.zeitraumArt, "monat")}</option>
          <option value="quartal">{aufzaehlung(t.kennzahlen.zeitraumArt, "quartal")}</option>
        </Auswahl>
      </div>
      {z && isPending ? <Skelettzeilen anzahl={2} /> : null}
      {error ? <FehlerHinweis fehler={error} /> : null}
      {z && data ? <p>{z.kurz} · {fehlend.length ? f.welche : f.keine}</p> : null}
      {fehlend.length && jahr ? <ul>{fehlend.map((r) => <li key={r.schluessel}>
        {kennzahlName(r, sprache)}
        {schreiben ? <Button variante="ruhig" onClick={() => nachtragen({ schluessel: r.schluessel, art, jahr, nummer })}>{f.nachtragen}</Button> : null}
      </li>)}</ul> : null}
    </section>
  );
}

export function WertDialog({ beteiligungId, bearbeiten, nachtragen, onSchliessen }: { beteiligungId: string; bearbeiten?: OffenerWert; nachtragen?: FehlendeAngabe; onSchliessen: () => void }) {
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

  function senden(confirm: boolean) {
    setMeldung(null);
    const g = parseWert(typ, wert, sprache);
    if ("fehler" in g) return setMeldung(k.wertHilfe[typ] ?? "");
    if (bearbeiten) {
      aendern.mutate({ id: bearbeiten.id, json: { ...(confirm ? { confirm } : {}), wert: g.wert, kommentar: kommentar.trim() === "" ? null : kommentar.trim() } }, { onSuccess: onSchliessen });
      return;
    }
    if (!definition) return setMeldung(k.felder.kennzahl);
    const z = zeitraum(art, Number(jahr), Number(nummer));
    anlegen.mutate(
      { ...(confirm ? { confirm } : {}), schluessel: definition.schluessel, periodeBeginn: z.beginn, periodeEnde: z.ende, szenario, wert: g.wert, ...(kommentar.trim() ? { kommentar: kommentar.trim() } : {}) },
      { onSuccess: onSchliessen },
    );
  }

  return (
    <Seitenpanel titel={bearbeiten ? k.aendernTitel : k.erfassenTitel} onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.schliessen}</Button>
      <Button type="submit" form="panel-komponenten-kennzahlentab-1" beschaeftigt={anlegen.isPending || aendern.isPending}>{k.speichern}</Button>
          <Button type="submit" value="confirm" variante="sekundaer" beschaeftigt={anlegen.isPending || aendern.isPending}>{k.speichernUndBestaetigen}</Button>
    </>}>
      <h2 className="cw-t-untertitel">{bearbeiten ? k.aendernTitel : k.erfassenTitel}</h2>
      {bearbeiten ? null : <Hinweis>{k.korrekturHinweis}</Hinweis>}
      <form id="panel-komponenten-kennzahlentab-1"
        className="app-formular"
        onSubmit={(e) => {
          e.preventDefault();
          senden((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "confirm");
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
      </form>
    </Seitenpanel>
  );
}

