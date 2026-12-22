import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Button, Segment, Tabelle, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { useSprache, useT } from "../../i18n";
import { MARKEN_HOEHE, achsenMarken, buendle, pfad, platziere, punktBis, skalen, treppe, zeitraumBeginn, type Buendel, type MarkenWunsch, type Zeitraum } from "./geometrie";

export interface ZeitliniePunkt {
  datum: string;
  wert: number;
  /** Formatierter Wert. */
  text: string;
  quelle: string;
  nav?: string | undefined;
}

export interface ZeitlinieEreignis {
  id: string;
  datum: string;
  /** Art für den Filter. */
  art: string;
  artText: string;
  titel: string;
  betrag?: string | undefined;
  zusatz?: string | undefined;
  link?: { label: string; ziel: object } | undefined;
  /** Höher ist bedeutender: beschriftet zuerst und bestimmt den Ort eines Bündels. */
  rang: number;
  marke?: { titel: string; zusatz: string } | undefined;
}

export interface ZeitlinieArtWahl {
  id: string;
  label: string;
  aktiv: boolean;
}

export interface ZeitlinieProps {
  /** Textfassung des Diagramms. */
  alternative: string;
  /** Wie die Werte heißen (Wert oder Portfoliowert). */
  wertName: string;
  stichtag: string;
  punkte: readonly ZeitliniePunkt[];
  ereignisse: readonly ZeitlinieEreignis[];
  /** Bezugslinie, z. B. der investierte Betrag. */
  bezug?: { name: string; punkte: readonly { datum: string; wert: number; text: string }[] } | undefined;
  arten?: readonly ZeitlinieArtWahl[] | undefined;
  onArt?: ((id: string) => void) | undefined;
  gewaehlt?: string | null | undefined;
  onWahl?: ((id: string) => void) | undefined;
  hinweis?: ReactNode;
  titel?: string | undefined;
}

const NAHE = 26;
const POLSTER = 10;
const OBEN = MARKEN_HOEHE + 40;
const UNTEN = 26;

/** Breite des Behälters; ohne Messung (Server, Tests) eine mittlere Breite. */
function useBreite() {
  const ref = useRef<HTMLDivElement>(null);
  const [breite, setBreite] = useState(960);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const messe = () => { if (element.clientWidth > 0) setBreite(element.clientWidth); };
    messe();
    const beobachter = new ResizeObserver(messe);
    beobachter.observe(element);
    return () => beobachter.disconnect();
  });
  return [ref, breite] as const;
}

/**
 * Zeitlinie mit Fläche und markierten Ereignissen. Die Werte stehen als Treppe: Ein Wert gilt bis zum nächsten Stichtag, dazwischen wird nichts
 * behauptet. Ereignisse sind eigene Knöpfe über dem Diagramm (Maus, Berührung, Pfeiltasten); die Textfassung und die Tabellenansicht nennen dieselben Werte.
 */
export default function Zeitlinie({ alternative, wertName, stichtag, punkte, ereignisse, bezug, arten, onArt, gewaehlt, onWahl, hinweis, titel }: ZeitlinieProps) {
  const t = useT();
  const z = t.zeitlinie;
  const sprache = useSprache();
  const id = useId();
  const [zeitraum, setZeitraum] = useState<Zeitraum>("alle");
  const [ansicht, setAnsicht] = useState<"diagramm" | "tabelle">("diagramm");
  const [eigeneWahl, setEigeneWahl] = useState<string | null>(null);
  const wahl = gewaehlt !== undefined ? gewaehlt : eigeneWahl;
  const [ref, breite] = useBreite();
  const hoehe = breite < 560 ? 280 : 360;

  const alleDaten = useMemo(() => [...punkte.map((p) => p.datum), ...ereignisse.map((e) => e.datum)], [punkte, ereignisse]);
  const von = zeitraumBeginn(zeitraum, stichtag, alleDaten);
  const sichtbareEreignisse = ereignisse.filter((e) => e.datum >= von && e.datum <= stichtag);
  const sichtbarePunkte = punkte.filter((p) => p.datum >= von && p.datum <= stichtag);
  // Der Wert, der beim Beginn des Ausschnitts galt, steht am linken Rand.
  const davor = punkte.filter((p) => p.datum < von).at(-1);
  const hoechstwert = Math.max(0, ...punkte.filter((p) => p.datum <= stichtag).map((p) => p.wert), ...(bezug?.punkte.map((p) => p.wert) ?? []));
  const rahmen = { breite, hoehe, links: POLSTER, rechts: POLSTER, oben: OBEN, unten: UNTEN };
  const s = skalen(rahmen, von, stichtag, hoechstwert);

  const ecken = [...(davor ? [{ x: s.x(von), y: s.y(davor.wert) }] : []), ...sichtbarePunkte.map((p) => ({ x: s.x(p.datum), y: s.y(p.wert) }))];
  const zug = treppe(ecken, s.x(stichtag));
  const bezugDavor = bezug?.punkte.filter((p) => p.datum < von).at(-1);
  const bezugZug = bezug
    ? treppe([...(bezugDavor ? [{ x: s.x(von), y: s.y(bezugDavor.wert) }] : []), ...bezug.punkte.filter((p) => p.datum >= von && p.datum <= stichtag).map((p) => ({ x: s.x(p.datum), y: s.y(p.wert) }))], s.x(stichtag))
    : [];

  const lage = (datum: string) => {
    const p = punktBis(punkte, datum) ?? (bezug ? punktBis(bezug.punkte, datum) : undefined);
    return { x: s.x(datum), y: p ? s.y(p.wert) : s.grund };
  };
  const buendel = buendle(sichtbareEreignisse.map((e) => ({ ...lage(e.datum), rang: e.rang, ereignis: e })), NAHE);

  const hoechster = sichtbarePunkte.reduce<ZeitliniePunkt | undefined>((a, p) => (!a || p.wert > a.wert ? p : a), undefined);
  const letzter = punktBis(punkte, stichtag);
  const wuensche: MarkenWunsch[] = [
    ...(letzter && letzter.datum >= von ? [{ id: "stand", ...lage(letzter.datum), rang: 90, titel: `${z.marken.stand} ${formatDatum(letzter.datum, sprache)}`, zusatz: letzter.text }] : []),
    ...(hoechster && hoechster.datum !== letzter?.datum && sichtbarePunkte.length > 2 ? [{ id: "hoechster", x: s.x(hoechster.datum), y: s.y(hoechster.wert), rang: 70, titel: z.marken.hoechster, zusatz: hoechster.text }] : []),
    ...buendel.flatMap((b) => {
      const e = b.ereignisse.reduce((a, x) => (x.ereignis.rang > a.ereignis.rang ? x : a)).ereignis;
      // Am Stand steht der Wert schon; eine zweite Beschriftung mit demselben Wert entfällt.
      return e.marke && !(e.datum === letzter?.datum && e.marke.zusatz === letzter.text) ? [{ id: e.id, x: b.x, y: b.y, rang: e.rang, titel: e.marke.titel, zusatz: e.marke.zusatz }] : [];
    }),
  ];
  // Ruhiges Bild: höchstens so viele Beschriftungen, wie die Breite trägt, die wichtigsten zuerst.
  const marken = platziere(wuensche, breite, hoehe - UNTEN, buendel, zug).slice(0, Math.max(3, Math.floor(breite / 120)));
  const achse = achsenMarken(von, stichtag, s.x);

  const gewaehltesBuendel = buendel.find((b) => b.ereignisse.some((e) => e.ereignis.id === wahl));
  const gewaehltesEreignis = sichtbareEreignisse.find((e) => e.id === wahl);
  const waehle = (ereignisId: string) => {
    setEigeneWahl(ereignisId);
    onWahl?.(ereignisId);
  };
  const erstes = (b: Buendel<{ ereignis: ZeitlinieEreignis }>) => b.ereignisse.reduce((a, x) => (x.ereignis.rang > a.ereignis.rang ? x : a)).ereignis;

  const knoepfe = useRef<HTMLDivElement>(null);
  const aktivIndex = Math.max(0, gewaehltesBuendel ? buendel.indexOf(gewaehltesBuendel) : buendel.length - 1);
  function taste(e: KeyboardEvent, i: number) {
    const ziel = e.key === "ArrowRight" || e.key === "ArrowDown" ? i + 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? buendel.length - 1 : null;
    if (ziel === null) return;
    e.preventDefault();
    const index = Math.min(buendel.length - 1, Math.max(0, ziel));
    knoepfe.current?.querySelectorAll("button")[index]?.focus();
    waehle(erstes(buendel[index]!).id);
  }

  const leer = punkte.length === 0 && ereignisse.length === 0;

  const wertDazu = gewaehltesEreignis ? punktBis(punkte, gewaehltesEreignis.datum) : letzter;

  return (
    <section className="app-zeitlinie" aria-labelledby={`${id}-titel`}>
      <div className="app-zeitlinie__kopf">
        <h2 id={`${id}-titel`} className="cw-t-untertitel app-zeitlinie__titel">{titel ?? z.titel}</h2>
        <div className="app-zeitlinie__steuerung">
          <Segment<Zeitraum> aria-label={z.zeitraum} value={zeitraum} onChange={setZeitraum} options={(["j1", "j3", "alle"] as const).map((w) => ({ wert: w, label: z.zeitraeume[w] }))} />
          <Segment<"diagramm" | "tabelle"> aria-label={z.darstellung} value={ansicht} onChange={setAnsicht} options={[{ wert: "diagramm", label: z.diagramm }, { wert: "tabelle", label: z.tabelle }]} />
        </div>
      </div>
      {arten?.length ? (
        <div className="app-zeitlinie__arten" role="group" aria-label={z.arten}>
          {arten.map((a) => (
            <Button key={a.id} variante="sekundaer" groesse="s" className="app-zeitlinie__art" aria-pressed={a.aktiv} onClick={() => onArt?.(a.id)}>{a.label}</Button>
          ))}
        </div>
      ) : null}
      {hinweis}
      {leer ? (
        <p className="app-leer-text app-zeitlinie__leer">{z.leer}</p>
      ) : ansicht === "tabelle" ? (
        <Tabellen wertName={wertName} punkte={sichtbarePunkte} ereignisse={sichtbareEreignisse} bezug={bezug} von={von} />
      ) : (
        <>
          {punkte.length === 0 ? <p className="app-leer-text app-zeitlinie__leer">{z.ohneWert}</p> : null}
          {bezug ? (
            <p className="app-zeitlinie__legende">
              <span className="app-zeitlinie__muster" aria-hidden="true" />
              {wertName}
              <span className="app-zeitlinie__muster app-zeitlinie__muster--bezug" aria-hidden="true" />
              {bezug.name}
            </p>
          ) : null}
          <div ref={ref} className="app-zeitlinie__flaeche" style={{ height: hoehe }}>
            <svg width={breite} height={hoehe} viewBox={`0 0 ${breite} ${hoehe}`} role="img" aria-label={alternative}>
              <line className="app-zeitlinie__grund" x1={0} x2={breite} y1={s.grund} y2={s.grund} />
              {zug.length > 1 ? <path className="app-zeitlinie__fuellung" d={`${pfad(zug)} L${zug.at(-1)!.x.toFixed(1)} ${s.grund} L${zug[0]!.x.toFixed(1)} ${s.grund} Z`} /> : null}
              {bezugZug.length > 1 ? <path className="app-zeitlinie__bezug" d={pfad(bezugZug)} /> : null}
              {zug.length > 1 ? <path className="app-zeitlinie__linie" d={pfad(zug)} /> : null}
              {sichtbarePunkte.map((p) => (
                <circle key={p.datum} className="app-zeitlinie__wertpunkt" cx={s.x(p.datum)} cy={s.y(p.wert)} r={3} />
              ))}
              {marken.map((m) => (
                <line key={m.id} className="app-zeitlinie__stiel" x1={m.x} x2={m.x} y1={m.y} y2={m.ueber ? m.oben + m.hoehe : m.oben} />
              ))}
              {achse.length > 1
                ? achse.map((a) => (
                    <text key={a.datum} className="app-zeitlinie__achse" x={Math.min(breite - 24, Math.max(24, s.x(a.datum)))} y={hoehe - 6} textAnchor="middle">{a.text}</text>
                  ))
                : // Kurzer Zeitraum ohne Quartalsmarken: Anfang und Stichtag nennen.
                  [...new Set([von, stichtag])].map((datum) => (
                    <text key={datum} className="app-zeitlinie__achse" x={datum === stichtag ? breite - POLSTER : POLSTER} y={hoehe - 6} textAnchor={datum === stichtag ? "end" : "start"}>{formatDatum(datum, sprache)}</text>
                  ))}
            </svg>
            {marken.map((m) => (
              <div key={m.id} className="app-zeitlinie__marke" style={{ left: m.links, top: m.oben, width: m.breite, height: m.hoehe }} aria-hidden="true">
                <strong>{m.titel}</strong>
                <span>{m.zusatz}</span>
              </div>
            ))}
            {buendel.length ? (
              <div ref={knoepfe} role="group" aria-label={z.markierungen}>
                {buendel.map((b, i) => {
                  const e = erstes(b);
                  const anzahl = b.ereignisse.length;
                  const beschreibung = `${formatDatum(e.datum, sprache)}, ${e.titel}${anzahl > 1 ? `, ${z.anzahl(anzahl)}` : ""}`;
                  return (
                    <Button
                      key={e.id}
                      variante="sekundaer"
                      className="app-zeitlinie__punkt"
                      style={{ left: b.x, top: b.y }}
                      aria-label={beschreibung}
                      aria-pressed={b === gewaehltesBuendel}
                      tabIndex={i === aktivIndex ? 0 : -1}
                      onClick={() => waehle(e.id)}
                      onKeyDown={(ev) => taste(ev, i)}
                    >
                      <span aria-hidden="true">{anzahl > 1 ? anzahl : ""}</span>
                    </Button>
                  );
                })}
              </div>
            ) : null}
          </div>
          <div className="app-zeitlinie__karte" role="region" aria-label={z.auswahl} aria-live="polite">
            {gewaehltesEreignis ? (
              <>
                <p className="app-zeitlinie__karte-kopf">{`${formatDatum(gewaehltesEreignis.datum, sprache)} · ${gewaehltesEreignis.artText}`}</p>
                <p className="app-zeitlinie__karte-titel">{gewaehltesEreignis.titel}</p>
                {/* Steht der Betrag schon im Titel, folgt er nicht ein zweites Mal. */}
                {gewaehltesEreignis.betrag && !gewaehltesEreignis.titel.includes(gewaehltesEreignis.betrag) ? <p className="app-zahl">{gewaehltesEreignis.betrag}</p> : null}
                {gewaehltesEreignis.zusatz ? <p className="app-zeitlinie__notiz">{gewaehltesEreignis.zusatz}</p> : null}
                {gewaehltesEreignis.link ? <p><Link {...(gewaehltesEreignis.link.ziel as { to: "/" })}>{gewaehltesEreignis.link.label}</Link></p> : null}
              </>
            ) : null}
            {punkte.length ? (
              <p className="app-zeitlinie__notiz">
                {wertDazu ? `${z.wertZum(formatDatum(wertDazu.datum, sprache), wertDazu.text)} · ${wertDazu.quelle}${wertDazu.nav ? ` · ${z.nav} ${wertDazu.nav}` : ""}` : z.keinWertDavor}
              </p>
            ) : null}
            {gewaehltesBuendel && gewaehltesBuendel.ereignisse.length > 1 ? (
              <ul className="app-zeitlinie__gleichzeitig">
                {gewaehltesBuendel.ereignisse.map(({ ereignis }) => (
                  <li key={ereignis.id}>
                    <Button variante="sekundaer" groesse="s" className="app-zeitlinie__art" aria-pressed={ereignis.id === wahl} onClick={() => waehle(ereignis.id)}>
                      {`${formatDatum(ereignis.datum, sprache)} · ${ereignis.titel}`}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

/** Tabellenansicht mit denselben Werten wie das Diagramm (sichtbarer Zeitraum). */
function Tabellen({ wertName, punkte, ereignisse, bezug, von }: { wertName: string; punkte: readonly ZeitliniePunkt[]; ereignisse: readonly ZeitlinieEreignis[]; bezug: ZeitlinieProps["bezug"]; von: string }) {
  const t = useT();
  const z = t.zeitlinie;
  const sprache = useSprache();
  const mitNav = punkte.some((p) => p.nav);
  // Mit dem Wert, der zu Beginn des Zeitraums galt, wie im Diagramm.
  const bezugDavor = bezug?.punkte.filter((p) => p.datum < von).at(-1);
  const bezugReihe = [...(bezugDavor ? [bezugDavor] : []), ...(bezug?.punkte.filter((p) => p.datum >= von) ?? [])];
  const werte: TabelleSpalte<ZeitliniePunkt>[] = [
    { schluessel: "stichtag", kopf: z.stichtag, zelle: (p) => formatDatum(p.datum, sprache) },
    { schluessel: "wert", kopf: wertName, zahl: true, zelle: (p) => p.text },
    ...(mitNav ? [{ schluessel: "nav", kopf: z.nav, zahl: true, zelle: (p: ZeitliniePunkt) => p.nav ?? t.gemeinsam.keinWert }] : []),
    { schluessel: "quelle", kopf: z.quelle, umbruch: "vorschau", zelle: (p) => p.quelle },
  ];
  const zeilen: TabelleSpalte<ZeitlinieEreignis>[] = [
    { schluessel: "datum", kopf: z.datum, zelle: (e) => formatDatum(e.datum, sprache) },
    { schluessel: "art", kopf: z.art, zelle: (e) => e.artText },
    { schluessel: "ereignis", kopf: z.ereignis, umbruch: "vorschau", zelle: (e) => (e.link ? <Link {...(e.link.ziel as { to: "/" })}>{e.titel}</Link> : e.titel) },
    { schluessel: "betrag", kopf: z.betrag, zahl: true, zelle: (e) => e.betrag ?? t.gemeinsam.keinWert },
  ];
  return (
    <div className="app-zeitlinie__tabellen">
      {punkte.length ? <Tabelle beschriftung={z.punkte} spalten={werte} zeilen={[...punkte]} zeilenSchluessel={(p) => p.datum} /> : null}
      {bezug && bezugReihe.length ? <Tabelle beschriftung={bezug.name} spalten={[{ schluessel: "datum", kopf: z.datum, zelle: (p) => formatDatum(p.datum, sprache) }, { schluessel: "wert", kopf: bezug.name, zahl: true, zelle: (p) => p.text }]} zeilen={[...bezugReihe]} zeilenSchluessel={(p) => p.datum} /> : null}
      {ereignisse.length ? <Tabelle beschriftung={z.ereignisse} spalten={zeilen} zeilen={[...ereignisse]} zeilenSchluessel={(e) => e.id} /> : null}
    </div>
  );
}
