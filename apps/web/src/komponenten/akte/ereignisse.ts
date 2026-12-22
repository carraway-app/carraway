import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { aufzaehlung, useSprache, useT } from "../../i18n";
import { formatBetrag, formatDatum } from "@carraway/ui";
import type { BeteiligungDetail } from "../../api/abfragen";
import { organisationAktivitaeten } from "../../api/abfragen";
import { crmAufgaben } from "../../api/crm";
import { dokumenteZiel } from "../../api/dokumente";
import { api, auspacken } from "../../api/client";
import type { BereichName } from "../../api/abbildung";
import type { ChronikEintrag } from "../../erweiterung";
import { kennzahlAbfragenBeteiligung, kennzahlReihe } from "../../api/kennzahlen";
import { useRechte } from "../../lib/rechte";

/**
 * Ereignisse einer Position aus den vorhandenen Abfragen der Akte, für die Liste der Chronik und die Zeitlinie (Regeln zu Rechten, Stichtag und
 * Wissensstand siehe `Chronik.tsx`).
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

export interface Ereignis {
  schluessel: string;
  datum: string;
  art: string;
  titel: string;
  zusatz?: string | undefined;
  /** Buchung hinter einer Zahlung (nicht bei Stornos). */
  vorgang?: { art: string; betrag: string } | undefined;
  /** Wert einer Bewertung. */
  wert?: string | undefined;
  link?: { label: string; ziel: object } | undefined;
}

export function useEreignisse({ d, quellen, ziel, zusatz = [], nur }: ChronikProps & { nur?: ReadonlySet<string> | undefined }) {
  const t = useT();
  const c = t.tabs.chronik;
  const sprache = useSprache();
  const mitStand = d.stand !== null;
  const rechte = useRechte();
  const protokollErlaubt = ALLE_BEREICHE.every((b) => rechte.darf("betrachter", d.fonds.id, b));
  // Quellen ohne Wissensstand nur ohne Wissensstand; jede nur mit ihrer Sicht, das Protokoll nur mit allen Bereichen am Fonds.
  const moeglich = (art: ChronikArt) =>
    (art === "protokoll" ? protokollErlaubt : quellen.has(art)) && (!mitStand || art === "zahlung" || art === "bewertung" || art === "runde" || art === "protokoll");
  // `nur` schränkt ein, was geladen wird: Eine Quelle, die niemand zeigt, fragt auch nicht an.
  const darf = (art: ChronikArt) => moeglich(art) && (nur === undefined || nur.has(art));
  const orgId = d.organisation.id;
  const dokumente = useQuery({ ...dokumenteZiel("beteiligung", d.beteiligung.id), enabled: darf("dokument") });
  const kennzahlen = useQuery({ ...kennzahlReihe(d.beteiligung.id), enabled: darf("kennzahlen") });
  const abfragen = useQuery({ ...kennzahlAbfragenBeteiligung(d.beteiligung.id), enabled: darf("abfrage") });
  const protokoll = useQuery({ ...protokollDerBeteiligung(d.beteiligung.id), enabled: darf("protokoll") });
  const aktivitaeten = useQuery({ ...organisationAktivitaeten(orgId), enabled: darf("aktivitaet") });
  const aufgaben = useQuery({ ...crmAufgaben({ organisationId: orgId, status: "alle", zustaendig: "alle" }), enabled: darf("aufgabe") });
  // Quellen der Erweiterungen haben keinen Wissensstand; ihre Inhalte bleiben nur, solange die Chronik offen ist.
  const weitere = useQueries({
    queries: zusatz.map((z) => ({ queryKey: ["chronik", "zusatz", z.art, d.beteiligung.id], queryFn: z.laden, enabled: !mitStand && (nur === undefined || nur.has(z.art)), gcTime: 0, staleTime: 0, structuralSharing: false })),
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
        vorgang: v.istStorno || v.storniert ? undefined : { art: v.art, betrag: v.betrag },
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
        wert: b.wert,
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
  // Arten, die sich für diese Position zuschalten lassen (auch wenn noch nichts geladen ist).
  const waehlbar: string[] = [...CHRONIK_ARTEN.filter(moeglich), ...(mitStand ? [] : zusatz.map((z) => z.art))];
  const sortiert = [...bisStichtag].sort((a, b) => b.datum.localeCompare(a.datum) || rang(a.art) - rang(b.art) || a.schluessel.localeCompare(b.schluessel));
  const quellenAbfragen = [dokumente, kennzahlen, abfragen, protokoll, aktivitaeten, aufgaben, ...weitere];
  return {
    ereignisse: sortiert,
    arten: vorhanden,
    waehlbar,
    artLabel,
    laedt: quellenAbfragen.some((q) => q.isLoading),
    fehler: quellenAbfragen.find((q) => q.error)?.error ?? null,
    mitStand,
    protokollAbgeschnitten: darf("protokoll") && protokoll.data?.abgeschnitten ? PROTOKOLL_SEITEN * 1000 : null,
  };
}
