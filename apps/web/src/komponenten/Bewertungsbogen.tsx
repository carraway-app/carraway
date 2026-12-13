import { begruendungAnzeigen } from "../lib/bewertungstexte";
import { useQuery } from "@tanstack/react-query";
import { portfolioMetrikVonApi } from "@carraway/api/portfolio-vertrag";
import { Button, Dialog, Fakten, Hinweis, Markdown, Status, formatDatum } from "@carraway/ui";
import { fondsListe, type BewertungZeile } from "../api/abfragen";
import { useBewertungAktion } from "../api/mutationen";
import { useRechte } from "../lib/rechte";
import { kennzahlKatalog } from "../api/kennzahlen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { formatKennzahlWert, kennzahlName, periodeKurz } from "../lib/kennzahlen";
import { formatBetragCent } from "../lib/zahl";
import { formatDifferenz, richtlinien } from "./Bewertungsrichtlinie";
import { FehlerHinweis } from "./FehlerHinweis";
import { Skelettzeilen } from "./Skelett";

type Bogen = NonNullable<BewertungZeile["bogen"]>;

const KRITERIUM = "criterion:";

/**
 * Gespeicherter Bewertungsbogen zum Lesen vor der Freigabe. Fragen und Abschlagsstufen kommen aus der Richtlinienversion des Bogens,
 * die Namen der Kennzahlen aus dem Katalog. Die internen Schlüssel erscheinen nur, wenn es dazu keinen Eintrag gibt.
 */
export function BewertungsbogenPanel({ zeile, bogen, waehrung, fondsId, organisation, neueresEreignis, onAendern, onSchliessen }: { zeile: BewertungZeile; bogen: Bogen; waehrung?: string; fondsId?: string; organisation: string; neueresEreignis?: boolean; onAendern?: () => void; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const b = t.bewertungen;
  const f = b.bogen;
  const { ich, darf } = useRechte();
  const aktion = useBewertungAktion();
  const kannFreigeben = Boolean(fondsId && darf("freigeber", fondsId, "portfolio"));
  const eigenerBogen = Boolean(fondsId && ich?.id === zeile.erstelltVon && darf("bearbeiter", fondsId, "portfolio"));
  // Wer den Ausgangswert als Ausnahme übernommen hat, gibt ebenfalls nicht frei (Issue #686).
  const selbst = ich !== undefined && (zeile.erstelltVon === ich.id || zeile.entwurfUrheber?.includes(ich.id) || zeile.bogen?.referenceExceptionBy === ich.id);
  const sperrgrund = selbst ? t.rechte.vierAugenBewertung
    : !kannFreigeben ? t.rechte.braucht(aufzaehlung(t.rolle, "freigeber"))
    : neueresEreignis ? b.ereignisAbgeloest
    : zeile.freigaben?.some((x) => x.von === ich?.id) && zeile.bewertungsfreigaben === 2 ? b.weiterePerson : null;
  const regeln = useQuery(richtlinien);
  const { data: fonds } = useQuery(fondsListe());
  const fondsName = fonds?.find((x) => x.id === fondsId)?.name;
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
  const kennzahlWert = (m: Omit<Bogen["metrics"][number], "key">, key: string) => {
    if (m.value === null) return f.fehlt;
    const d = definition(key);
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
  /** Fehlende Stufe und fehlende Antwort getrennt; beides zusammen macht ein Kriterium unvollständig. */
  const kriteriumFehlt = (key: string) => {
    const a = bogen.answers.find((x) => x.key === key);
    if (!a) return f.kriteriumOffen(frage(key));
    const stufe = a.level === null;
    const antwort = !a.answer.trim();
    return stufe && antwort ? f.beidesFehlt(frage(key)) : stufe ? f.stufeFehlt(frage(key)) : antwort ? f.antwortFehlt(frage(key)) : f.kriteriumOffen(frage(key));
  };
  const differenz = Number(zeile.wert) - Number(bogen.proposedValue);
  const weichtAb = Math.abs(differenz) >= 0.005;
  const betrag = (wert: string) => formatBetragCent(wert, sprache, waehrung);
  const kennzahlenAusgeblendet = bogen.metrics.length === 0 && regel?.criteria.some((k) => k.metrics.length > 0);
  const titel = `${f.titel(bogen.policyVersion)} · ${organisation}`;

  return (
    <Dialog titel={titel} breit scrollbarerInhalt onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.schliessen}</Button>
      {fondsId && zeile.status === "entwurf" ? <>
        {!zeile.ereignisbewertung && (kannFreigeben || eigenerBogen) ? <Button variante="ruhig" beschaeftigt={aktion.isPending}
          onClick={() => aktion.mutate({ id: zeile.id, aktion: "verwerfen" }, { onSuccess: onSchliessen })}>{b.verwerfen}</Button> : null}
        {eigenerBogen && onAendern ? <Button variante="sekundaer" onClick={onAendern}>{t.runde.aendern}</Button> : null}
        <Button beschaeftigt={aktion.isPending} disabled={sperrgrund !== null}
          onClick={() => aktion.mutate({ id: zeile.id, aktion: "freigeben" }, { onSuccess: onSchliessen })}>{b.freigeben}</Button>
      </> : null}
    </>}>
      <FehlerHinweis fehler={aktion.error} />
      {fondsId && zeile.status === "entwurf" && sperrgrund ? <Hinweis>{sperrgrund}</Hinweis> : null}
      {/* Fokussierbar, damit sich der Inhalt mit den Pfeiltasten und Bild auf/ab lesen lässt. */}
      <div className="app-bogen" role="region" aria-label={f.inhalt} tabIndex={0}>
        <FehlerHinweis fehler={regeln.error ?? katalog.error} />
        {regeln.isLoading || katalog.isLoading ? (
          <Skelettzeilen anzahl={4} />
        ) : (
          <>
            <Fakten
              eintraege={[
                ...(fondsName ? [{ id: "fonds", label: t.nav.fonds, wert: fondsName }] : []),
                ...(regel ? [{ id: "richtlinie", label: f.richtlinie, wert: `${regel.name} v${regel.version}` }] : []),
                { id: "stichtag", label: b.spalten.stichtag, wert: formatDatum(zeile.stichtag, sprache) },
                { id: "status", label: b.spalten.status, wert: aufzaehlung(b.status, zeile.status) },
                { id: "referenz", label: f.referenzwert, wert: betrag(bogen.referenceValue) },
                { id: "abschlag", label: f.abschlag, wert: prozent(bogen.discountPercent) },
                { id: "vorschlag", label: f.vorschlag, wert: betrag(bogen.proposedValue) },
                { id: "wert", label: f.erfassterWert, wert: betrag(zeile.wert) },
                ...(weichtAb ? [{ id: "abweichung", label: f.abweichung, wert: <span className="app-zahl">{formatDifferenz(differenz, sprache, waehrung ?? "EUR")}</span> }] : []),
                ...(bogen.referenceException ? [{ id: "ausnahme", label: f.ausnahme, wert: <Status variante="fehlt">{f.ausnahmeWert}</Status> }] : []),
              ]}
            />
            {bogen.referenceException ? (
              <section className="app-unterabschnitt">
                <h3 className="cw-t-untertitel">{f.ausnahmeBegruendung}</h3>
                {bogen.referenceExceptionJustification ? freitext(bogen.referenceExceptionJustification) : <p className="app-leer-text">{t.gemeinsam.keinWert}</p>}
              </section>
            ) : null}
            {weichtAb ? (
              <section className="app-unterabschnitt">
                <h3 className="cw-t-untertitel">{f.abweichungsbegruendung}</h3>
                {bogen.overrideJustification ? freitext(bogen.overrideJustification) : <p className="app-leer-text">{t.gemeinsam.keinWert}</p>}
              </section>
            ) : null}
            <section className="app-unterabschnitt">
              <h3 className="cw-t-untertitel">{b.spalten.begruendung}</h3>
              <Markdown text={begruendungAnzeigen(zeile.begruendung, bogen.policyVersion, t, sprache)} />
            </section>
            <section className="app-unterabschnitt">
              <h3 className="cw-t-untertitel">{f.fehlendeAngaben}</h3>
              {kennzahlenAusgeblendet ? <p className="app-leer-text">{f.ausgeblendet}</p> : null}
              {bogen.missing.length ? (
                <ul className="app-liste-klein">
                  {bogen.missing.map((m) => (
                    <li key={m}>{m.startsWith(KRITERIUM) ? kriteriumFehlt(m.slice(KRITERIUM.length)) : f.kennzahlFehlt(kennzahl(m))}</li>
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
                <Fakten eintraege={bogen.metrics.map((m) => ({ id: m.key, label: kennzahl(m.key), wert: <>
                  <span>{b.richtlinie.standAktuell}: {kennzahlWert(m, m.key)}</span>
                  {m.previous ? <span className="app-kz-einheit">{b.richtlinie.vorquartal}: {kennzahlWert(m.previous, m.key)}</span> : null}
                </> }))} />
              </section>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  );
}
