import { useState, type ReactNode } from "react";
import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Abschnitt, Auswahl, Etikett, Hinweis, Randnotiz, Seitenraster, formatBetrag, formatDatum } from "@carraway/ui";
import type { BeteiligungDetail } from "../../api/abfragen";
import { organisationAktivitaeten } from "../../api/abfragen";
import { crmAufgaben } from "../../api/crm";
import { dokumenteZiel } from "../../api/dokumente";
import { api, auspacken } from "../../api/client";
import type { BereichName } from "../../api/abbildung";
import type { ChronikEintrag } from "../../erweiterung";
import { kennzahlAbfragenBeteiligung, kennzahlReihe } from "../../api/kennzahlen";
import { aufzaehlung, useSprache, useT } from "../../i18n";
import { useRechte } from "../../lib/rechte";
import { FehlerHinweis } from "../FehlerHinweis";

/**
 * Chronik der Position (Issue #616): alle Ereignisse aus den vorhandenen Abfragen der Akte in zeitlicher Folge, neueste zuerst. Jede Quelle lädt nur,
 * wenn die Akte ihre Sicht zeigt (`quellen`, aus den Rechten der Akte); damit sieht die Chronik nie mehr als die Akte selbst. Zahlungen, Bewertungen
 * und Runden kommen aus der Beteiligung zum Stichtag und Wissensstand. Die übrigen Quellen haben keinen Wissensstand: Mit Wissensstand fallen sie weg.
 * Das Änderungsprotokoll (`GET /changes?investmentId=`, Issue #713) verlangt wie die Route alle Bereiche am Fonds; es zeigt nur, wer wann was getan hat
 * (Aktion, Art des Datensatzes), nie die Werte. Mit Wissensstand erscheinen seine Zeilen bis zu diesem Zeitpunkt.
 * Reiter der Erweiterungen bringen eigene Quellen mit (`BeteiligungReiter.chronik`, `zusatz`); sie erscheinen nur, wenn die Akte den Reiter zeigt, ohne
 * Wissensstand und ohne Zwischenspeicher über die Ansicht hinaus.
 */

export const CHRONIK_ARTEN = ["zahlung", "bewertung", "runde", "dokument", "kennzahlen", "abfrage", "aktivitaet", "aufgabe", "protokoll"] as const;
export type ChronikArt = (typeof CHRONIK_ARTEN)[number];

/** Bereiche, die das Änderungsprotokoll verlangt (Bereich `alle` der Route, `rechte/bereiche.ts` der API). */
const ALLE_BEREICHE: readonly BereichName[] = ["portfolio", "finanzen", "kennzahlen", "berichte", "meldewesen", "dealflow", "kontakte", "dokumente", "daten", "fondsverwaltung", "einzelzuteilungen"];
/** Höchstens so viele Zeilen des Protokolls je Position (Seiten zu 1000); ältere fallen mit Hinweis weg. */
const PROTOKOLL_SEITEN = 5;

/** Änderungsprotokoll einer Beteiligung, alle Seiten bis zur Obergrenze; `abgeschnitten`, wenn es mehr gibt. */
const protokollDerBeteiligung = (beteiligungId: string) =>
  queryOptions({
    queryKey: ["chronik", "protokoll", beteiligungId],
    queryFn: async () => {
      const zeilen: { id: string; at: string; actorName: string | null; action: string; table: string }[] = [];
      let cursor: string | undefined;
      for (let seite = 0; seite < PROTOKOLL_SEITEN; seite++) {
        const antwort = await auspacken(api.api.v1.changes.$get({ query: { investmentId: beteiligungId, limit: "1000", ...(cursor ? { cursor } : {}) } }));
        zeilen.push(...antwort.data.map((z) => ({ id: z.id, at: z.at, actorName: z.actorName, action: z.action, table: z.table })));
        if (!antwort.hasMore || !antwort.nextCursor) return { zeilen, abgeschnitten: false };
        cursor = antwort.nextCursor;
      }
      return { zeilen, abgeschnitten: true };
    },
  });

/** Ziel eines Links in der Akte: Abschnitt, Sicht und weitere Suche (z. B. die gewählte Runde). */
export type AktenZiel = (ort: string, sicht?: string, extra?: Record<string, unknown>) => object;

export interface ChronikProps {
  d: BeteiligungDetail;
  /** Quellen, deren Sicht die Akte zeigt (Kennung der Art). */
  quellen: ReadonlySet<ChronikArt>;
  /** Link auf einen Abschnitt der Akte. */
  ziel: AktenZiel;
  /** Quellen aus Reitern der Erweiterungen, die die Akte zeigt: Art, Name im Filter, Ort und Sicht für den Link. */
  zusatz?: readonly ChronikZusatz[];
}

export interface ChronikZusatz {
  art: string;
  label: string;
  ort: string;
  sicht: string;
  laden: () => Promise<(t: ReturnType<typeof useT>, sprache: ReturnType<typeof useSprache>) => ChronikEintrag[]>;
}

interface Ereignis {
  schluessel: string;
  datum: string;
  art: string;
  titel: string;
  zusatz?: string | undefined;
  link?: { label: string; ziel: object } | undefined;
}

export function Chronik({ d, quellen, ziel, zusatz = [] }: ChronikProps) {
  const t = useT();
  const c = t.tabs.chronik;
  const sprache = useSprache();
  const [filter, setFilter] = useState("");
  const mitStand = d.stand !== null;
  const rechte = useRechte();
  const protokollErlaubt = ALLE_BEREICHE.every((b) => rechte.darf("betrachter", d.fonds.id, b));
  // Quellen ohne Wissensstand nur ohne Wissensstand; jede nur mit ihrer Sicht, das Protokoll nur mit allen Bereichen am Fonds.
  const darf = (art: ChronikArt) =>
    (art === "protokoll" ? protokollErlaubt : quellen.has(art)) && (!mitStand || art === "zahlung" || art === "bewertung" || art === "runde" || art === "protokoll");
  const orgId = d.organisation.id;
  const dokumente = useQuery({ ...dokumenteZiel("beteiligung", d.beteiligung.id), enabled: darf("dokument") });
  const kennzahlen = useQuery({ ...kennzahlReihe(d.beteiligung.id), enabled: darf("kennzahlen") });
  const abfragen = useQuery({ ...kennzahlAbfragenBeteiligung(d.beteiligung.id), enabled: darf("abfrage") });
  const protokoll = useQuery({ ...protokollDerBeteiligung(d.beteiligung.id), enabled: darf("protokoll") });
  const aktivitaeten = useQuery({ ...organisationAktivitaeten(orgId), enabled: darf("aktivitaet") });
  const aufgaben = useQuery({ ...crmAufgaben({ organisationId: orgId, status: "alle", zustaendig: "alle" }), enabled: darf("aufgabe") });
  // Quellen der Erweiterungen haben keinen Wissensstand; ihre Inhalte bleiben nur, solange die Chronik offen ist.
  const weitere = useQueries({
    queries: zusatz.map((z) => ({ queryKey: ["chronik", "zusatz", z.art, d.beteiligung.id], queryFn: z.laden, enabled: !mitStand, gcTime: 0, staleTime: 0, structuralSharing: false })),
  });
  const waehrung = d.fonds.waehrung;
  const betrag = (wert: string) => formatBetrag(wert, sprache, { waehrung });

  const ereignisse: Ereignis[] = [];
  if (darf("zahlung")) {
    for (const v of d.vorgaenge) {
      ereignisse.push({
        schluessel: `v:${v.id}`,
        datum: v.valuta,
        art: "zahlung",
        titel: `${aufzaehlung(t.vorgangArt, v.art)} ${betrag(v.betrag)}`,
        zusatz: [v.istStorno ? c.storno : v.storniert ? c.storniert : "", v.bemerkung ?? ""].filter(Boolean).join(" · ") || undefined,
        link: { label: c.zuZahlungen, ziel: ziel("zahlungen", "transaktionen") },
      });
    }
  }
  if (darf("bewertung")) {
    for (const b of d.bewertungsverlauf) {
      ereignisse.push({
        schluessel: `b:${b.stichtag}:${b.erfasstAm}`,
        datum: b.stichtag,
        art: "bewertung",
        titel: c.bewertung(betrag(b.wert), aufzaehlung(t.bewertungMethode, b.methode)),
        zusatz: b.begruendung ?? undefined,
        link: { label: c.zuBewertungen, ziel: ziel("bewertung", "bewertungen") },
      });
    }
  }
  if (darf("runde")) {
    for (const r of d.runden) {
      const eigene = r.positionen.filter((p) => p.diesesFonds).reduce((s, p) => s + Number(p.betrag), 0);
      ereignisse.push({
        schluessel: `r:${r.id}`,
        datum: r.datum,
        art: "runde",
        titel: r.bezeichnung,
        zusatz: eigene > 0 ? c.rundeAnteil(betrag(String(eigene))) : undefined,
        link: { label: c.zurRunde, ziel: ziel("kapitaltabelle", "runden", { rundeId: r.id }) },
      });
    }
  }
  for (const doc of darf("dokument") ? (dokumente.data ?? []) : []) {
    ereignisse.push({
      schluessel: `d:${doc.id}`,
      datum: doc.hochgeladenAm.slice(0, 10),
      art: "dokument",
      titel: doc.dateiname,
      zusatz: aufzaehlung(t.dokumente.klassifikation, doc.klassifikation),
      link: { label: c.zumDokument, ziel: { to: "/documents/$id", params: { id: doc.id } } },
    });
  }
  if (darf("kennzahlen") && kennzahlen.data) {
    // Je Berichtsperiode ein Ereignis mit der Zahl der Ist-Werte.
    const jePeriode = new Map<string, number>();
    for (const k of kennzahlen.data.kennzahlen) for (const p of k.punkte) if (p.ist) jePeriode.set(p.periodeEnde, (jePeriode.get(p.periodeEnde) ?? 0) + 1);
    for (const [ende, anzahl] of jePeriode) {
      ereignisse.push({ schluessel: `k:${ende}`, datum: ende, art: "kennzahlen", titel: c.kennzahlen(anzahl), link: { label: c.zuKennzahlen, ziel: ziel("kennzahlen", "werte") } });
    }
  }
  for (const a of darf("abfrage") ? (abfragen.data ?? []) : []) {
    // Je Abfrage bis zu drei Schritte: versendet, eingereicht, bestätigt (oder widerrufen).
    const periode = formatDatum(a.periodeEnde, sprache);
    const schritte: [string | null, string][] = [
      [a.erstelltAm, c.abfrageVersendet(periode)],
      [a.eingereichtAm, c.abfrageEingereicht(periode)],
      [a.bestaetigtAm, c.abfrageBestaetigt(periode)],
      [a.widerrufenAm, c.abfrageWiderrufen(periode)],
    ];
    for (const [am, titel] of schritte) {
      if (!am) continue;
      ereignisse.push({ schluessel: `q:${a.id}:${titel}`, datum: am.slice(0, 10), art: "abfrage", titel, link: { label: c.zuKennzahlen, ziel: ziel("kennzahlen", "werte") } });
    }
  }
  for (const z of darf("protokoll") ? (protokoll.data?.zeilen ?? []) : []) {
    // Mit Wissensstand nur, was bis dahin protokolliert war.
    if (d.stand && z.at > d.stand) continue;
    ereignisse.push({
      schluessel: `p:${z.id}`,
      datum: z.at.slice(0, 10),
      art: "protokoll",
      titel: `${c.protokollAktionen[z.action] ?? c.protokollAndereAktion}: ${c.protokollTabellen[z.table] ?? c.protokollAndereTabelle}`,
      zusatz: z.actorName ?? undefined,
    });
  }
  for (const a of darf("aktivitaet") ? (aktivitaeten.data ?? []) : []) {
    ereignisse.push({
      schluessel: `a:${a.id}`,
      datum: a.datum,
      art: "aktivitaet",
      titel: a.titel,
      zusatz: aufzaehlung(t.aktivitaetArt, a.art),
      link: { label: c.zuAktivitaeten, ziel: ziel("kontakte", "aktivitaeten") },
    });
  }
  for (const a of darf("aufgabe") ? (aufgaben.data ?? []) : []) {
    const datum = a.erledigtAm?.slice(0, 10) ?? a.faellig;
    if (!datum) continue;
    ereignisse.push({
      schluessel: `t:${a.id}`,
      datum,
      art: "aufgabe",
      titel: a.titel,
      zusatz: a.erledigtAm ? c.erledigt : c.faellig,
      link: { label: c.zuAufgaben, ziel: ziel("kontakte", "aufgaben") },
    });
  }

  zusatz.forEach((z, i) => {
    const bilde = mitStand ? undefined : weitere[i]?.data;
    for (const e of bilde ? bilde(t, sprache) : []) {
      ereignisse.push({ schluessel: `z:${z.art}:${e.id}`, datum: e.datum, art: z.art, titel: e.titel, zusatz: e.zusatz, link: { label: c.zuReiter(z.label), ziel: ziel(z.ort, z.sicht) } });
    }
  });

  // Bis zum Stichtag der Akte; neueste zuerst, am selben Tag in der Reihenfolge der Arten (Erweiterungen danach).
  const arten = [...CHRONIK_ARTEN, ...zusatz.map((z) => z.art)];
  const artLabel = (art: string) => (c.arten as Record<string, string>)[art] ?? zusatz.find((z) => z.art === art)?.label ?? art;
  const rang = (art: string) => arten.indexOf(art);
  const bisStichtag = ereignisse.filter((e) => e.datum <= d.stichtag);
  const vorhanden = arten.filter((art) => bisStichtag.some((e) => e.art === art));
  const sichtbar = bisStichtag
    .filter((e) => !filter || e.art === filter)
    .sort((a, b) => b.datum.localeCompare(a.datum) || rang(a.art) - rang(b.art) || a.schluessel.localeCompare(b.schluessel));
  const quellenAbfragen = [dokumente, kennzahlen, abfragen, protokoll, aktivitaeten, aufgaben, ...weitere];
  const laedt = quellenAbfragen.some((q) => q.isLoading);
  const fehler = quellenAbfragen.find((q) => q.error)?.error ?? null;

  const rand: ReactNode = <Randnotiz>{c.einleitung}</Randnotiz>;
  return (
    <Seitenraster>
      <Abschnitt
        titel={t.tabs.chronik.titel}
        unterzeile={c.bis(formatDatum(d.stichtag, sprache))}
        rand={rand}
        aktionen={
          <Auswahl kompakt label={c.filter} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{c.alleArten}</option>
            {vorhanden.map((art) => (
              <option key={art} value={art}>
                {artLabel(art)}
              </option>
            ))}
          </Auswahl>
        }
      >
        {mitStand ? <Hinweis>{c.mitStand}</Hinweis> : null}
        {darf("protokoll") && protokoll.data?.abgeschnitten ? <Hinweis>{c.protokollAbgeschnitten(PROTOKOLL_SEITEN * 1000)}</Hinweis> : null}
        <FehlerHinweis fehler={fehler} />
        {laedt ? <p className="app-leer-text">{c.laedt}</p> : null}
        {!laedt && sichtbar.length === 0 ? <p className="app-leer-text">{c.leer}</p> : null}
        {sichtbar.length > 0 ? (
          <ol className="app-zeitstrahl" aria-label={c.titel}>
            {sichtbar.map((e) => (
              <li key={e.schluessel} className="app-zeitstrahl__eintrag">
                <div className="app-zeitstrahl__kopf">
                  <Etikett>{artLabel(e.art)}</Etikett>
                  <time className="app-zahl" dateTime={e.datum}>
                    {formatDatum(e.datum, sprache)}
                  </time>
                </div>
                <p className="app-zeitstrahl__titel">{e.titel}</p>
                {e.zusatz ? <p className="app-zeitstrahl__notiz">{e.zusatz}</p> : null}
                {e.link ? (
                  <p className="app-zeitstrahl__notiz">
                    <Link {...(e.link.ziel as { to: "/" })}>{e.link.label}</Link>
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        ) : null}
      </Abschnitt>
    </Seitenraster>
  );
}
