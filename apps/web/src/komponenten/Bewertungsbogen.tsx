import { useQuery } from "@tanstack/react-query";
import { portfolioMetrikVonApi } from "@carraway/api/portfolio-vertrag";
import { Fakten, Markdown, Seitenpanel, formatDatum } from "@carraway/ui";
import type { BewertungZeile } from "../api/abfragen";
import { kennzahlKatalog } from "../api/kennzahlen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { formatKennzahlWert, kennzahlName, periodeKurz } from "../lib/kennzahlen";
import { formatBetragCent } from "../lib/zahl";
import { richtlinien } from "./Bewertungsrichtlinie";
import { FehlerHinweis } from "./FehlerHinweis";
import { Skelettzeilen } from "./Skelett";

type Bogen = NonNullable<BewertungZeile["bogen"]>;

const KRITERIUM = "criterion:";

/**
 * Gespeicherter Bewertungsbogen zum Lesen vor der Freigabe. Fragen und Abschlagsstufen kommen aus der Richtlinienversion des Bogens,
 * die Namen der Kennzahlen aus dem Katalog. Die internen Schlüssel erscheinen nur, wenn es dazu keinen Eintrag gibt.
 */
export function BewertungsbogenPanel({ zeile, bogen, waehrung, onSchliessen }: { zeile: BewertungZeile; bogen: Bogen; waehrung?: string; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const b = t.bewertungen;
  const f = b.bogen;
  const regeln = useQuery(richtlinien);
  // Ohne Leserecht für Kennzahlen liefert die API den Bogen ohne Kennzahlen; dann bleibt auch der Katalog ungefragt.
  const katalog = useQuery({ ...kennzahlKatalog(true), enabled: bogen.metrics.length > 0 });
  const regel = regeln.data?.find((r) => r.version === bogen.policyVersion);
  const kriterium = (key: string) => regel?.criteria.find((k) => k.key === key);
  const frage = (key: string) => kriterium(key)?.question ?? key;
  /** Der Bogen trägt die Schlüssel der API, der Katalog die internen. Es zählt die am Stichtag geltende Version, sonst die neueste. */
  const definition = (key: string) => {
    const intern = portfolioMetrikVonApi(key);
    const versionen = katalog.data?.filter((d) => d.schluessel === intern) ?? [];
    return versionen.find((d) => d.gueltigAb <= zeile.stichtag) ?? versionen[0];
  };
  const kennzahl = (key: string) => {
    const d = definition(key);
    return d ? kennzahlName(d, sprache) : key;
  };
  const kennzahlWert = (m: Bogen["metrics"][number]) => {
    if (m.value === null) return f.fehlt;
    const d = definition(m.key);
    const wert = d ? formatKennzahlWert(d.typ, m.value, d.einheit, sprache, t) : m.value;
    return m.periodStart && m.periodEnd ? `${wert} · ${periodeKurz(m.periodStart, m.periodEnd)}` : wert;
  };
  const prozent = (wert: number) => formatKennzahlWert("prozent", String(wert), "", sprache, t);
  const stufe = (a: Bogen["answers"][number]) => {
    if (a.level === null) return f.offen;
    const k = kriterium(a.key);
    const bezeichnung = a.level === 0 ? k?.observation : k?.levels.find((s) => s.discountPercent === a.level)?.label;
    return bezeichnung ? `${prozent(a.level)} · ${bezeichnung}` : prozent(a.level);
  };
  const freitext = (text: string) => <span className="app-mehrzeilig">{text}</span>;
  const betrag = (wert: string) => formatBetragCent(wert, sprache, waehrung);
  const kennzahlenAusgeblendet = bogen.metrics.length === 0 && regel?.criteria.some((k) => k.metrics.length > 0);
  const titel = f.titel(bogen.policyVersion);

  return (
    <Seitenpanel titel={titel} breit onSchliessen={onSchliessen}>
      <h2 className="cw-t-untertitel">{titel}</h2>
      {/* Fokussierbar, damit sich der Inhalt mit den Pfeiltasten und Bild auf/ab lesen lässt. */}
      <div className="app-bogen" role="region" aria-label={f.inhalt} tabIndex={0}>
        <FehlerHinweis fehler={regeln.error ?? katalog.error} />
        {regeln.isLoading || katalog.isLoading ? (
          <Skelettzeilen anzahl={4} />
        ) : (
          <>
            <Fakten
              eintraege={[
                ...(regel ? [{ id: "richtlinie", label: f.richtlinie, wert: `${regel.name} v${regel.version}` }] : []),
                { id: "stichtag", label: b.spalten.stichtag, wert: formatDatum(zeile.stichtag, sprache) },
                { id: "status", label: b.spalten.status, wert: aufzaehlung(b.status, zeile.status) },
                { id: "referenz", label: f.referenzwert, wert: betrag(bogen.referenceValue) },
                { id: "abschlag", label: f.abschlag, wert: prozent(bogen.discountPercent) },
                { id: "vorschlag", label: f.vorschlag, wert: betrag(bogen.proposedValue) },
                { id: "wert", label: f.erfassterWert, wert: betrag(zeile.wert) },
              ]}
            />
            <section className="app-unterabschnitt">
              <h3 className="cw-t-untertitel">{b.spalten.begruendung}</h3>
              <Markdown text={zeile.begruendung ?? t.gemeinsam.keinWert} />
            </section>
            <section className="app-unterabschnitt">
              <h3 className="cw-t-untertitel">{f.fehlendeAngaben}</h3>
              {kennzahlenAusgeblendet ? <p className="app-leer-text">{f.ausgeblendet}</p> : null}
              {bogen.missing.length ? (
                <ul className="app-liste-klein">
                  {bogen.missing.map((m) => (
                    <li key={m}>{m.startsWith(KRITERIUM) ? f.kriteriumOffen(frage(m.slice(KRITERIUM.length))) : f.kennzahlFehlt(kennzahl(m))}</li>
                  ))}
                </ul>
              ) : kennzahlenAusgeblendet ? null : (
                <p className="app-leer-text">{f.keineFehlenden}</p>
              )}
            </section>
            <section className="app-unterabschnitt">
              <h3 className="cw-t-untertitel">{f.antworten}</h3>
              {bogen.answers.map((a) => (
                <div key={a.key} className="app-bogen__kriterium">
                  <h4 className="cw-t-text-stark">{frage(a.key)}</h4>
                  <Fakten
                    className="app-bogen__angaben"
                    eintraege={[
                      { id: "stufe", label: kriterium(a.key)?.levels.length === 0 ? f.beobachtung : f.abschlagsstufe, wert: stufe(a) },
                      { id: "antwort", label: f.antwort, wert: a.answer ? freitext(a.answer) : f.fehlt },
                      { id: "beleg", label: f.beleg, wert: a.evidence ? freitext(a.evidence) : t.gemeinsam.keinWert },
                      ...(a.notes ? [{ id: "notizen", label: f.notizen, wert: freitext(a.notes) }] : []),
                    ]}
                  />
                </div>
              ))}
            </section>
            {bogen.metrics.length ? (
              <section className="app-unterabschnitt">
                <h3 className="cw-t-untertitel">{f.kennzahlen}</h3>
                <Fakten eintraege={bogen.metrics.map((m) => ({ id: m.key, label: kennzahl(m.key), wert: kennzahlWert(m) }))} />
              </section>
            ) : null}
          </>
        )}
      </div>
    </Seitenpanel>
  );
}
