import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Segment, Tabelle, formatBetrag, formatMultiple, type TabelleSpalte } from "@carraway/ui";
import type { Kurve } from "../api/abfragen";
import { useSprache, useT } from "../i18n";
import { formatMio } from "../lib/zahl";

type Ansicht = "diagramm" | "tabelle";
type Punkt = Kurve["punkte"][number];
type Knick = Kurve["knicke"][number];

const MAX_BREITE = 640;
const H = 280;
const RAND = { links: 64, rechts: 20, oben: 16, unten: 40 };

function rueckflussBei(punkte: Punkt[], exitwert: number): number {
  const index = punkte.findIndex((p) => Number(p.exitwert) >= exitwert);
  if (index <= 0) return Number(punkte.at(index)?.rueckfluss ?? 0);

  const links = punkte[index - 1]!;
  const rechts = punkte[index]!;
  const anteil = (exitwert - Number(links.exitwert)) / (Number(rechts.exitwert) - Number(links.exitwert));
  return Number(links.rueckfluss) + anteil * (Number(rechts.rueckfluss) - Number(links.rueckfluss));
}

/**
 * Rückfluss des Fonds über den Exitwert als Liniendiagramm aus Tokens (reines SVG, keine Diagrammbibliothek). Die Linie läuft durch
 * die gleichmäßigen Punkte und die Knickpunkte der API, dazwischen ist der Rückfluss linear. Das gewählte Szenario ist markiert.
 * Das Diagramm hat eine Textfassung und lässt sich in Tabellen umschalten, die dieselben Werte nennen.
 */
export function WasserfallDiagramm({ kurve, szenario, ereignisText }: { kurve: Kurve; szenario: { exitwert: string; rueckfluss: string } | null; ereignisText: (knick: Knick) => string }) {
  const t = useT();
  const d = t.wasserfall.diagramm;
  const sprache = useSprache();
  const [ansicht, setAnsicht] = useState<Ansicht>("diagramm");
  const [svgBreite, setSvgBreite] = useState(MAX_BREITE);
  const [vorschau, setVorschau] = useState<number | null>(null);
  const diagramm = useRef<HTMLDivElement>(null);
  const regler = useRef<HTMLDivElement>(null);
  const hinweisId = useId();

  useEffect(() => {
    const element = diagramm.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const beobachter = new ResizeObserver(([eintrag]) => {
      if (eintrag) setSvgBreite(Math.max(1, eintrag.contentRect.width));
    });
    beobachter.observe(element);
    return () => beobachter.disconnect();
  }, [ansicht]);

  const vorschauAktiv = vorschau !== null;
  useEffect(() => {
    if (!vorschauAktiv) return;
    const beiEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setVorschau(null);
    };
    const ausserhalb = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !diagramm.current?.contains(event.target)) setVorschau(null);
    };
    window.addEventListener("keydown", beiEscape);
    window.addEventListener("pointerdown", ausserhalb);
    return () => {
      window.removeEventListener("keydown", beiEscape);
      window.removeEventListener("pointerdown", ausserhalb);
    };
  }, [vorschauAktiv]);

  const punkte = Array.from(new Map([...kurve.punkte, ...kurve.knicke].map((p) => [Number(p.exitwert), p])).values())
    .sort((a, b) => Number(a.exitwert) - Number(b.exitwert));
  const bis = Number(kurve.bis);
  const hoechster = Math.max(0, ...punkte.map((p) => Number(p.rueckfluss)), szenario ? Number(szenario.rueckfluss) : 0);
  const yMax = hoechster > 0 ? hoechster : 1;
  const plotRechts = svgBreite - RAND.rechts;
  const breite = Math.max(1, plotRechts - RAND.links);
  const hoehe = H - RAND.oben - RAND.unten;
  const x = (wert: number) => RAND.links + (bis > 0 ? Math.min(1, wert / bis) : 0) * breite;
  const y = (wert: number) => RAND.oben + hoehe - (wert / yMax) * hoehe;
  const pfad = punkte.map((p, i) => `${i === 0 ? "M" : "L"}${x(Number(p.exitwert)).toFixed(1)} ${y(Number(p.rueckfluss)).toFixed(1)}`).join(" ");
  const nachkomma = bis >= 1_000_000 ? 1 : 2;
  const teilungen = svgBreite < 430 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
  const hoechsterText = formatBetrag(hoechster.toFixed(2), sprache);
  const alternative = d.alternative(kurve.punkte.length + kurve.knicke.length, formatBetrag(kurve.bis, sprache), hoechsterText);
  const begrenze = (wert: number) => Math.min(bis, Math.max(0, wert));
  const exitwert = begrenze(vorschau ?? 0);
  const rueckfluss = rueckflussBei(punkte, exitwert);
  const markierung = { x: x(exitwert), y: y(rueckfluss) };
  const exitwertText = formatBetrag(exitwert, sprache);
  const rueckflussText = formatBetrag(rueckfluss, sprache);

  function zeigeBeiZeiger(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = (event.clientX - rect.left) * svgBreite / rect.width;
    const wert = begrenze((svgX - RAND.links) / breite * bis);
    const knick = kurve.knicke.find((p) => Math.abs(x(Number(p.exitwert)) - svgX) < 4);
    setVorschau(knick ? Number(knick.exitwert) : wert);
  }

  function beiTaste(event: KeyboardEvent<HTMLDivElement>) {
    const schritt = bis / (event.key.startsWith("Page") ? 10 : 100);
    let naechster: number;
    switch (event.key) {
      case "Home": naechster = 0; break;
      case "End": naechster = bis; break;
      case "PageUp":
      case "ArrowUp":
      case "ArrowRight":
        naechster = Math.min(exitwert + schritt, ...kurve.knicke.map((p) => Number(p.exitwert)).filter((wert) => wert > exitwert));
        break;
      case "PageDown":
      case "ArrowDown":
      case "ArrowLeft":
        naechster = Math.max(exitwert - schritt, ...kurve.knicke.map((p) => Number(p.exitwert)).filter((wert) => wert < exitwert));
        break;
      default: return;
    }
    event.preventDefault();
    setVorschau(begrenze(naechster));
  }

  const punktSpalten: TabelleSpalte<Punkt>[] = [
    { schluessel: "exitwert", kopf: d.spalten.exitwert, zahl: true, zelle: (p) => formatBetrag(p.exitwert, sprache) },
    { schluessel: "rueckfluss", kopf: d.spalten.rueckfluss, zahl: true, zelle: (p) => formatBetrag(p.rueckfluss, sprache) },
    { schluessel: "multiple", kopf: d.spalten.multiple, zahl: true, zelle: (p) => (p.multiple === null ? t.gemeinsam.keinWert : formatMultiple(p.multiple, sprache)) },
  ];
  const knickSpalten: TabelleSpalte<Knick>[] = [
    ...(punktSpalten as unknown as TabelleSpalte<Knick>[]),
    { schluessel: "ereignis", kopf: d.spalten.ereignis, zelle: (k) => ereignisText(k) },
  ];

  return (
    <section className="app-karte" aria-labelledby="kurve-titel">
      <div className="app-karte__kopf">
        <h2 id="kurve-titel" className="cw-t-untertitel app-karte__titel">
          {d.titel}
        </h2>
        <div className="app-verlauf__steuerung">
          <span className="app-verlauf__einheit">{d.einheit}</span>
          <Segment<Ansicht>
            aria-label={d.darstellung}
            value={ansicht}
            onChange={(wert) => { setVorschau(null); setAnsicht(wert); }}
            options={[
              { wert: "diagramm", label: d.diagramm },
              { wert: "tabelle", label: d.tabelle },
            ]}
          />
        </div>
      </div>
      <p className="app-leer-text">{d.beschreibung}</p>
      {ansicht === "tabelle" ? (
        <>
          <h3 className="app-gruppen-titel">{d.knickeTitel}</h3>
          {kurve.knicke.length === 0 ? <p className="app-leer-text">{t.gemeinsam.keinWert}</p> : <Tabelle beschriftung={d.knickeTitel} spalten={knickSpalten} zeilen={kurve.knicke} zeilenSchluessel={(k) => `${k.exitwert}-${k.ereignisse.map((e) => e.art).join("")}`} />}
          <h3 className="app-gruppen-titel">{d.tabelleTitel}</h3>
          <Tabelle beschriftung={d.tabelleTitel} spalten={punktSpalten} zeilen={kurve.punkte} zeilenSchluessel={(p) => p.exitwert} />
        </>
      ) : (
        <div ref={diagramm} className="app-kurve"
          onPointerMove={zeigeBeiZeiger}
          onPointerDown={(event) => {
            regler.current?.blur();
            zeigeBeiZeiger(event);
          }}
          onPointerLeave={(event) => { if (event.pointerType !== "touch") setVorschau(null); }}
          onPointerCancel={() => setVorschau(null)}
        >
          <svg className="app-kurve__svg" viewBox={`0 0 ${svgBreite} ${H}`} role="img" aria-label={alternative}>
            {teilungen.map((anteil) => (
              <g key={anteil} aria-hidden="true">
                <line className="app-kurve__raster" x1={RAND.links} x2={plotRechts} y1={y(yMax * anteil)} y2={y(yMax * anteil)} />
                <text className="app-kurve__text" x={RAND.links - 8} y={y(yMax * anteil) + 4} textAnchor="end">
                  {formatMio((yMax * anteil).toFixed(2), sprache, yMax >= 1_000_000 ? 1 : 2)}
                </text>
                <text className="app-kurve__text" x={x(bis * anteil)} y={H - RAND.unten + 18} textAnchor={anteil === 0 ? "start" : anteil === 1 ? "end" : "middle"}>
                  {formatMio((bis * anteil).toFixed(2), sprache, nachkomma)}
                </text>
              </g>
            ))}
            <line className="app-kurve__achse" x1={RAND.links} x2={plotRechts} y1={RAND.oben + hoehe} y2={RAND.oben + hoehe} aria-hidden="true" />
            <path className="app-kurve__linie" d={pfad} fill="none" />
            {kurve.knicke.map((k) => (
              <circle key={`${k.exitwert}-${k.ereignisse.map((e) => e.art).join("")}`} className="app-kurve__knick" cx={x(Number(k.exitwert))} cy={y(Number(k.rueckfluss))} r={3.5}>
                <title>{`${formatBetrag(k.exitwert, sprache)}: ${ereignisText(k)}`}</title>
              </circle>
            ))}
            {szenario && Number(szenario.exitwert) <= bis ? (
              <g>
                <line className="app-kurve__szenario" x1={x(Number(szenario.exitwert))} x2={x(Number(szenario.exitwert))} y1={RAND.oben} y2={RAND.oben + hoehe} />
                <circle className="app-kurve__szenario-punkt" cx={x(Number(szenario.exitwert))} cy={y(Number(szenario.rueckfluss))} r={5}>
                  <title>{d.szenario(formatBetrag(szenario.exitwert, sprache))}</title>
                </circle>
              </g>
            ) : null}
            {vorschauAktiv ? (
              <g className="app-kurve__vorschau" aria-hidden="true">
                <line x1={RAND.links} x2={plotRechts} y1={markierung.y} y2={markierung.y} />
                <line x1={markierung.x} x2={markierung.x} y1={markierung.y} y2={H - RAND.unten} />
                <circle cx={markierung.x} cy={markierung.y} r={5} />
              </g>
            ) : null}
            <text className="app-kurve__text" x={plotRechts} y={H - 4} textAnchor="end" aria-hidden="true">
              {d.achseX}
            </text>
            <text className="app-kurve__text" x={RAND.links} y={10} aria-hidden="true">
              {d.achseY}
            </text>
          </svg>
          <div ref={regler} className="app-kurve__regler" role="slider" tabIndex={0}
            aria-label={d.vorschau.titel} aria-describedby={hinweisId}
            aria-valuemin={0} aria-valuemax={bis} aria-valuenow={exitwert}
            aria-valuetext={`${d.achseX} ${exitwertText}, ${d.achseY} ${rueckflussText}`}
            onFocus={() => setVorschau((wert) => wert ?? 0)} onBlur={() => setVorschau(null)} onKeyDown={beiTaste}
          />
          <span id={hinweisId} className="cw-nur-lesen">{d.vorschau.tastatur}</span>
          {vorschauAktiv ? (
            <dl className="app-kurve__werte" aria-hidden="true" style={{
              ...(markierung.x > svgBreite / 2 ? { right: svgBreite - markierung.x + 10 } : { left: markierung.x + 10 }),
              ...(markierung.y > H / 2 ? { bottom: H - markierung.y } : { top: markierung.y }),
            }}>
              <div><dt>{d.achseX}</dt><dd>{exitwertText}</dd></div>
              <div><dt>{d.achseY}</dt><dd>{rueckflussText}</dd></div>
            </dl>
          ) : null}
        </div>
      )}
    </section>
  );
}
