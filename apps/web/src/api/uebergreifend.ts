import { infiniteQueryOptions, keepPreviousData } from "@tanstack/react-query";
import { auspackenPortfolio } from "./abbildung-portfolio";
import { ausBerichteBereich } from "./abbildung-berichte";
import { api } from "./client";

/**
 * Fondsübergreifende Listen (Entscheidung 530): Bewertungen zum Stichtag, Kennzahlenabfragen, Berichte und Meldeläufe über alle Fonds, die die Person im
 * jeweiligen Bereich sehen darf. Der Server filtert die Fonds und liefert seitenweise; hier nur Laden und Weiterblättern.
 */

const SEITE = "50";
const wurzel = ["uebergreifend"] as const;
const ausBerichten = ausBerichteBereich("report");
const ausMeldewesen = ausBerichteBereich("reporting");
const mitCursor = (cursor: string) => (cursor ? { cursor } : {});

/** `stichtag`: Ende des Zeitraums bzw. Stichtag (Quartal, Entscheidung 533). */
export type BewertungsFilter = { status?: "offen" | undefined; stichtag?: string | undefined };
export type AbfrageFilter = { status?: "offen" | "eingereicht" | "bestaetigt" | "widerrufen" | undefined; stichtag?: string | undefined };
export type FreigabeFilter = { status?: "entwurf" | "geprueft" | "freigegeben" | undefined; stichtag?: string | undefined };
const mitFilter = <S extends string>(filter: { status?: S | undefined; stichtag?: string | undefined }) => ({ ...(filter.status ? { status: filter.status } : {}), ...(filter.stichtag ? { stichtag: filter.stichtag } : {}) });

const ladeBewertungen = (filter: BewertungsFilter, cursor: string) =>
  auspackenPortfolio(api.api.v1.valuations.$get, { query: { limit: SEITE, ...mitFilter(filter), ...mitCursor(cursor) } });
const ladeAbfragen = (filter: AbfrageFilter, cursor: string) =>
  auspackenPortfolio(api.api.v1.metrics["metric-requests"].$get, { query: { limit: SEITE, ...mitFilter(filter), ...mitCursor(cursor) } });
/** Berichte und Meldeläufe nennen den Cursor nur, wenn mit `limit` geladen wird (hier immer). */
const mitNaechstem = <D>(s: { daten: D[] } | { daten: D[]; naechsterCursor: string | null }) => ({ daten: s.daten, naechsterCursor: "naechsterCursor" in s ? s.naechsterCursor : null });
const ladeBerichte = async (filter: FreigabeFilter, cursor: string) =>
  mitNaechstem(await ausBerichten(api.api.v1.reports.$get, { query: { limit: SEITE, ...mitFilter(filter), ...mitCursor(cursor) } }));
const ladeLaeufe = async (filter: FreigabeFilter, cursor: string) =>
  mitNaechstem(await ausMeldewesen(api.api.v1["reporting-runs"].$get, { query: { limit: SEITE, ...mitFilter(filter), ...mitCursor(cursor) } }));

export type BewertungsSeite = Awaited<ReturnType<typeof ladeBewertungen>>;
export type StichtagZeile = BewertungsSeite["daten"][number];
export type AbfrageZeile = Awaited<ReturnType<typeof ladeAbfragen>>["daten"][number];
export type BerichtZeile = Awaited<ReturnType<typeof ladeBerichte>>["daten"][number];
export type LaufZeile = Awaited<ReturnType<typeof ladeLaeufe>>["daten"][number];

/** Gemeinsame Einstellungen: erste Seite ohne Cursor, die nächste aus `naechsterCursor`; beim Filterwechsel bleibt die alte Liste stehen. */
function seiten<F, S extends { naechsterCursor?: string | null }>(name: string, filter: F, laden: (filter: F, cursor: string) => Promise<S>) {
  return infiniteQueryOptions({
    queryKey: [...wurzel, name, filter],
    queryFn: ({ pageParam }) => laden(filter, pageParam),
    initialPageParam: "",
    getNextPageParam: (letzte) => letzte.naechsterCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

export const bewertungenUebergreifend = (filter: BewertungsFilter) => seiten("bewertungen", filter, ladeBewertungen);
export const abfragenUebergreifend = (filter: AbfrageFilter) => seiten("abfragen", filter, ladeAbfragen);
export const berichteUebergreifend = (filter: FreigabeFilter) => seiten("berichte", filter, ladeBerichte);
export const laeufeUebergreifend = (filter: FreigabeFilter) => seiten("laeufe", filter, ladeLaeufe);
