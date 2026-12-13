import type { CSSProperties, ReactNode } from "react";
import { InfoKnopf, formatDatum } from "@carraway/ui";
import type { Reihe } from "../api/kennzahlen";
import { useSprache, useT } from "../i18n";
import { formatAchsenwert, formatKennzahlWert, kennzahlName, periodeKurz, periodenartVon, runwayZone, schwellenband } from "../lib/kennzahlen";

/** Runway aus der API (Monate als Dezimaltext mit Punkt). */
export interface RunwayWert {
  monate: string;
  asOfDate: string;
  calculation: string;
}

/** Schwellen der Runway-Warnung des Fonds in Monaten (Vorgabe 12 und 6). */
export interface RunwaySchwellen {
  warnungMonate: number;
  kritischMonate: number;
}

/**
 * Runway als Bullet Graph: Zonen nach den Schwellen des Fonds (Vorgabe unter 6 Monaten kritisch, 6 bis 12 Monate Warnung), der heutige Wert als Balken und
 * der Wert des Vorquartals als Marke. Der Wert steht immer auch als Text daneben; der Rechenweg liegt hinter einem Infoknopf.
 */
export function RunwayKarte({ runway, vorquartal, schwellen }: { runway: RunwayWert | null; vorquartal: RunwayWert | null; schwellen?: RunwaySchwellen | undefined }) {
  const t = useT();
  const sprache = useSprache();
  const r = t.kennzahlen.runway;
  const zahl = (wert: number) => new Intl.NumberFormat(sprache === "de" ? "de-DE" : "en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(wert);
  if (!runway) {
    return (
      <section className="app-karte app-runway app-runway--offen" aria-labelledby="runway-titel">
        <h2 id="runway-titel" className="cw-t-beschriftung app-runway__titel">{r.titel}</h2>
        <p className="app-runway__offen">{r.offen}</p>
        <p className="app-leer-text">{r.offenHilfe}</p>
      </section>
    );
  }
  const heute = Number(runway.monate);
  const vor = vorquartal ? Number(vorquartal.monate) : null;
  const warnung = schwellen?.warnungMonate ?? 12;
  const kritisch = schwellen?.kritischMonate ?? 6;
  const zone = runwayZone(heute, warnung, kritisch);
  const skala = Math.max(24, Math.ceil(Math.max(heute, vor ?? 0, warnung) / 6) * 6);
  const anteil = (wert: number) => `${Math.min(100, (wert / skala) * 100).toFixed(2)}%`;
  // Striche alle sechs Monate; nahe an einer Schwelle (unter zwei Monaten) weicht der Strich der Schwelle, damit sich die Beschriftungen nicht überlagern.
  const striche = [...new Set([0, kritisch, warnung, ...[6, 12, 18, 24, skala].filter((s) => s <= skala && Math.abs(s - kritisch) >= 2 && Math.abs(s - warnung) >= 2)])].sort((a, b) => a - b);
  const differenz = vor === null ? null : heute - vor;
  const richtung = differenz === null ? "" : differenz < 0 ? "▼ " : differenz > 0 ? "▲ " : "";
  return (
    <section className="app-karte app-runway" aria-labelledby="runway-titel">
      <div>
        <h2 id="runway-titel" className="cw-t-beschriftung app-runway__titel">{r.titel}</h2>
        <p className={`app-runway__wert app-runway__wert--${zone}`}>{r.monate(zahl(heute))}</p>
        <p className={`app-runway__vergleich app-runway__vergleich--${zone}`}>
          {differenz === null ? r.ohneVorquartal : `${richtung}${r.zumVorquartal(zahl(Math.abs(differenz)))}`} · {r.zone[zone]}
        </p>
        <p className="app-runway__stand">
          {r.stand(formatDatum(runway.asOfDate, sprache))}
          <InfoKnopf label={r.rechenweg}>
            <span>{r.rechenwegText}</span> <span className="app-zahl">{runway.calculation}</span>
          </InfoKnopf>
        </p>
      </div>
      <div>
        <div className="app-runway__balken" role="img" aria-label={r.alternative(zahl(heute), r.zone[zone], vor === null ? null : zahl(vor))}>
          <div className="app-runway__zonen" aria-hidden="true">
            <span className="app-runway__zone app-runway__zone--kritisch" style={{ flexGrow: kritisch }} />
            <span className="app-runway__zone app-runway__zone--warnung" style={{ flexGrow: warnung - kritisch }} />
            <span className="app-runway__zone app-runway__zone--ruhig" style={{ flexGrow: skala - warnung }} />
          </div>
          {vor === null ? null : <span className="app-runway__vorquartal" style={{ left: anteil(vor) } as CSSProperties} />}
          <span className="app-runway__heute" style={{ left: anteil(heute) } as CSSProperties} />
        </div>
        <div className="app-runway__achse" aria-hidden="true">
          {striche.map((s) => (
            <span key={s} style={{ left: anteil(s) } as CSSProperties}>
              {s === kritisch ? `${s} ${r.zone.kritisch}` : s === warnung ? `${s} ${r.zone.warnung}` : s === skala ? `${s} ${r.einheit}` : String(s)}
            </span>
          ))}
        </div>
        <p className="app-runway__legende">
          <span className="app-runway__legende-heute">{r.heute(zahl(heute))}</span>
          {vor === null ? null : <span className="app-runway__legende-vorquartal">{r.vorquartal(zahl(vor))}</span>}
          <span>{r.zonenHilfe(kritisch, warnung)}</span>
        </p>
      </div>
    </section>
  );
}

const ZAHLENTYPEN = new Set(["betrag", "zahl", "prozent"]);
export const istZahlenreihe = (r: Reihe) => ZAHLENTYPEN.has(r.typ) && r.punkte.length > 0;

/**
 * Diagramm je Kennzahl (Small Multiple): Ist durchgezogen, Plan gestrichelt, der letzte Ist-Wert hervorgehoben, Achsen mit
 * kleinstem und größtem Wert und die Schwellen als Band (Warnung, kritisch). Die Werte stehen auch in der Tabelle.
 */
export function SchwellenDiagramm({ reihe, aktion }: { reihe: Reihe; aktion?: ReactNode }) {
  const t = useT();
  const sprache = useSprache();
  const k = t.kennzahlen;
  const punkte = reihe.punkte;
  const erster = punkte[0]!;
  const letzter = punkte.at(-1)!;
  const band = schwellenband(reihe, periodenartVon(erster.periodeBeginn, erster.periodeEnde));
  const werte = punkte.flatMap((p) => [p.ist, p.plan].filter((w) => w !== null).map((w) => Number(w!.wert)));
  const alle = [...werte, ...(band?.linien.map((l) => l.wert) ?? [])];
  let kleinste = Math.min(...alle);
  let groesste = Math.max(...alle);
  if (kleinste === groesste) [kleinste, groesste] = [kleinste - 1, groesste + 1];
  const rand = (groesste - kleinste) * 0.08;
  kleinste = kleinste >= 0 && kleinste - rand < 0 ? 0 : kleinste - rand;
  groesste += rand;
  const achse = (wert: number) => formatAchsenwert(reihe.typ, wert, reihe.einheit, sprache);
  const B = 320;
  const H = 150;
  // Linker Rand nach der längsten Achsenbeschriftung (Monospace, 10 px), damit nichts abgeschnitten wird.
  const L = Math.max(56, Math.ceil(Math.max(achse(groesste).length, achse(kleinste).length) * 6.2) + 10);
  const R = 8;
  const O = 12;
  const U = 124;
  const x = (i: number) => (punkte.length === 1 ? (L + B - R) / 2 : L + (i * (B - R - L)) / (punkte.length - 1));
  const y = (w: number) => U - ((w - kleinste) / (groesste - kleinste)) * (U - O);
  const linie = (feld: "ist" | "plan") =>
    punkte.map((p, i) => (p[feld] ? `${x(i).toFixed(1)},${y(Number(p[feld]!.wert)).toFixed(1)}` : null)).filter((s): s is string => s !== null).join(" ");
  const name = kennzahlName(reihe, sprache);
  const alternative = k.diagrammAlternative(name, punkte.length, periodeKurz(erster.periodeBeginn, erster.periodeEnde), periodeKurz(letzter.periodeBeginn, letzter.periodeEnde));
  const letzterIstIndex = punkte.map((p) => Boolean(p.ist)).lastIndexOf(true);
  const letzterIst = letzterIstIndex >= 0 ? punkte[letzterIstIndex]! : null;
  const status = letzterIst?.thresholdStatus ?? null;
  const flaeche = (bereich: [number | null, number | null] | null) => {
    if (!bereich) return null;
    const oben = y(Math.min(groesste, bereich[1] ?? groesste));
    const unten = y(Math.max(kleinste, bereich[0] ?? kleinste));
    return unten > oben ? { y: oben, hoehe: unten - oben } : null;
  };
  const warnung = flaeche(band?.warnung ?? null);
  const kritisch = flaeche(band?.kritisch ?? null);
  return (
    <figure className="app-kz-diagramm">
      <figcaption className="app-kz-diagramm__kopf">
        <span className="app-kz-diagramm__titel">{name}</span>
        <span className="app-zahl app-kz-diagramm__letzt">{letzterIst?.ist ? formatKennzahlWert(reihe.typ, letzterIst.ist.wert, reihe.einheit, sprache, t) : k.kein}</span>
        {status ? <span className={status === "critical" ? "app-kz-kritisch" : "app-kz-warnung"}>{status === "critical" ? `▼ ${k.schwellen.kritischKurz}` : `▼ ${k.schwellen.warnung}`}</span> : null}
        {aktion ? <span className="app-kz-diagramm__aktion">{aktion}</span> : null}
      </figcaption>
      <svg viewBox={`0 0 ${B} ${H}`} role="img" aria-label={alternative} className="app-kz-svg">
        {kritisch ? <rect x={L} y={kritisch.y} width={B - R - L} height={kritisch.hoehe} className="app-kz-band app-kz-band--kritisch" /> : null}
        {warnung ? <rect x={L} y={warnung.y} width={B - R - L} height={warnung.hoehe} className="app-kz-band app-kz-band--warnung" /> : null}
        {band?.linien.map((l) => (
          <g key={l.art}>
            <line x1={L} x2={B - R} y1={y(l.wert)} y2={y(l.wert)} className={`app-kz-schwelle app-kz-schwelle--${l.art}`} />
            <text x={B - R - 2} y={y(l.wert) - 4} textAnchor="end" className="app-kz-achsentext">
              {l.art === "warnung" ? k.diagramm.warnung(achse(l.wert)) : k.diagramm.kritisch(achse(l.wert))}
            </text>
          </g>
        ))}
        <line x1={L} y1={U} x2={B - R} y2={U} className="app-kz-achse" />
        <line x1={L} y1={O} x2={L} y2={U} className="app-kz-achse" />
        <text x={L - 6} y={O + 4} textAnchor="end" className="app-kz-achsentext">{achse(groesste)}</text>
        <text x={L - 6} y={U} textAnchor="end" className="app-kz-achsentext">{achse(kleinste)}</text>
        <text x={L} y={H - 6} className="app-kz-achsentext">{periodeKurz(erster.periodeBeginn, erster.periodeEnde)}</text>
        <text x={B - R} y={H - 6} textAnchor="end" className="app-kz-achsentext">{periodeKurz(letzter.periodeBeginn, letzter.periodeEnde)}</text>
        {linie("plan") ? <polyline points={linie("plan")} className="app-kz-linie app-kz-linie--plan" /> : null}
        {linie("ist") ? <polyline points={linie("ist")} className="app-kz-linie app-kz-linie--ist" /> : null}
        {punkte.map((p, i) => (p.ist && i !== letzterIstIndex ? <circle key={`${p.periodeBeginn}-${p.periodeEnde}`} cx={x(i)} cy={y(Number(p.ist.wert))} r="2.5" className="app-kz-punkt" /> : null))}
        {letzterIst?.ist ? <circle cx={x(letzterIstIndex)} cy={y(Number(letzterIst.ist.wert))} r="4.5" className="app-kz-punkt app-kz-punkt--letzt" /> : null}
      </svg>
      <div className="app-kz-legende" aria-hidden="true">
        <span className="app-kz-legende__ist">{k.istLinie}</span>
        <span className="app-kz-legende__plan">{k.planLinie}</span>
        {band ? <span className="app-kz-legende__band">{k.schwellen.titel}</span> : null}
      </div>
    </figure>
  );
}
