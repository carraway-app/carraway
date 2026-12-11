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
const sammelfreigabe = (stichtag: string) => auspacken(api.api.v1.quarter["approve-valuations"].$post({ json: { asOf: stichtag } }));
const werteBestaetigen = (stichtag: string) => auspacken(api.api.v1.quarter["confirm-values"].$post({ json: { asOf: stichtag } }));
export type SammelAntwort = Awaited<ReturnType<typeof sammelfreigabe>>;
const NACH_SAMMELAKTION: readonly (readonly string[])[] = [["quartal"], ["heute"], ["uebergreifend"]];

export const useSammelfreigabe = () => useApiMutation<string, SammelAntwort>({ aufruf: sammelfreigabe, invalidiert: () => NACH_SAMMELAKTION.map((k) => [...k]) });
export const useWerteBestaetigen = () => useApiMutation<string, SammelAntwort>({ aufruf: werteBestaetigen, invalidiert: () => NACH_SAMMELAKTION.map((k) => [...k]) });
