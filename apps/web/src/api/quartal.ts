import { queryOptions } from "@tanstack/react-query";
import { api, auspacken } from "./client";
import { useApiMutation } from "./mutationen";

/** Quartal (Entscheidung 533): Zähler je Fonds und Stufe zum Stichtag; der Server filtert nach Bereich und Fonds. Nur mit der Seite geladen. */
const ladeQuartal = (stichtag: string | undefined) => auspacken(api.api.v1.quarter.$get({ query: stichtag ? { asOf: stichtag } : {} }));

export const quartalStand = (stichtag: string | undefined) => queryOptions({ queryKey: ["quartal", stichtag ?? "aktuell"], queryFn: () => ladeQuartal(stichtag) });

export type QuartalDaten = Awaited<ReturnType<typeof ladeQuartal>>;
export type QuartalFonds = QuartalDaten["funds"][number];
export type QuartalStufen = QuartalFonds["stages"];

/**
 * Sammelaktionen je Stufe (Entscheidung 536): Der Server führt die Einzelaktion je Datensatz aus (dieselben Regeln einschließlich Vier-Augen) und meldet
 * das Ergebnis je Datensatz (erledigt, teilweise, übersprungen mit Code).
 */
const sammelfreigabe = (e: { stichtag: string; valuations: { id: string; revision: string }[] }) =>
  auspacken(api.api.v1.quarter["approve-valuations"].$post({ json: { asOf: e.stichtag, valuations: e.valuations } }));
const ladeWartende = (stichtag: string) => auspacken(api.api.v1.quarter["pending-valuations"].$get({ query: { asOf: stichtag } }));
/** Liste vor der Sammelfreigabe; sie lädt beim Öffnen frisch und ändert sich nicht unter der Hand. */
export const wartendeBewertungen = (stichtag: string) =>
  queryOptions({ queryKey: ["quartal", "wartend", stichtag], queryFn: () => ladeWartende(stichtag), gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false });
export type WartendeBewertung = Awaited<ReturnType<typeof ladeWartende>>["valuations"][number];
const werteBestaetigen = (stichtag: string) => auspacken(api.api.v1.quarter["confirm-values"].$post({ json: { asOf: stichtag } }));
export type SammelAntwort = Awaited<ReturnType<typeof sammelfreigabe>>;
const NACH_SAMMELAKTION: readonly (readonly string[])[] = [["quartal"], ["heute"], ["uebergreifend"], ["runden"]];

/** Abfragen planen und Meldeläufe starten (Issue #648): dieselbe Antwort je Datensatz; `id` ist die Beteiligung bzw. der Schlüssel der Definition. */
const abfragenPlanen = (e: { stichtag: string; faelligAm: string; sprache: "de" | "en" }) =>
  auspacken(api.api.v1.quarter["plan-requests"].$post({ json: { asOf: e.stichtag, dueOn: e.faelligAm, language: e.sprache } }));
const meldelaeufeStarten = (e: { stichtag: string; sprache: "de" | "en" }) =>
  auspacken(api.api.v1.quarter["start-filings"].$post({ json: { asOf: e.stichtag, language: e.sprache } }));
export const useAbfragenPlanen = () => useApiMutation<Parameters<typeof abfragenPlanen>[0], SammelAntwort>({ aufruf: abfragenPlanen, invalidiert: () => [...NACH_SAMMELAKTION.map((k) => [...k]), ["kennzahlen"]] });
export const useMeldelaeufeStarten = () => useApiMutation<Parameters<typeof meldelaeufeStarten>[0], SammelAntwort>({ aufruf: meldelaeufeStarten, invalidiert: () => [...NACH_SAMMELAKTION.map((k) => [...k]), ["melde"]] });
export const useSammelfreigabe = () => useApiMutation<Parameters<typeof sammelfreigabe>[0], SammelAntwort>({ aufruf: sammelfreigabe, invalidiert: () => NACH_SAMMELAKTION.map((k) => [...k]) });
export const useWerteBestaetigen = () => useApiMutation<string, SammelAntwort>({ aufruf: werteBestaetigen, invalidiert: () => NACH_SAMMELAKTION.map((k) => [...k]) });
