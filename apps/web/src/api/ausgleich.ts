import { queryOptions } from "@tanstack/react-query";
import { ausFonds, type FondsEingabe } from "./abbildung-fonds";
import { schluessel } from "./abfragen-kern";
import { api, auspacken } from "./client";
import { useApiMutation } from "./mutationen";

/** Ausgleich bei weiteren Closings (Issue #615): Übersicht, Vorschau, Entwurf, Storno und Mitteilungen. */

const ausgleich = api.api.v1.funds[":id"].equalizations;
export type AusgleichEingabe = FondsEingabe<typeof ausgleich.$post>["json"];

export const fondsAusgleiche = (fondsId: string) => queryOptions({
  queryKey: [...schluessel.bewegungen, fondsId, "ausgleiche"],
  queryFn: () => ausFonds(ausgleich.$get, { param: { id: fondsId } }),
});
export type AusgleichUebersicht = Awaited<ReturnType<NonNullable<ReturnType<typeof fondsAusgleiche>["queryFn"]>>>;
export type AusgleichClosing = AusgleichUebersicht["closings"][number];
export type GebuchterAusgleich = AusgleichClosing["ausgleiche"][number];

export const ladeAusgleichVorschau = (fondsId: string, json: AusgleichEingabe) => ausFonds(ausgleich.preview.$post, { param: { id: fondsId }, json });
export type AusgleichVorschau = Awaited<ReturnType<typeof ladeAusgleichVorschau>>;

export const useAusgleichErfassen = (fondsId: string) =>
  useApiMutation({
    aufruf: (json: AusgleichEingabe) => ausFonds(ausgleich.$post, { param: { id: fondsId }, json }),
    invalidiert: () => [[...schluessel.bewegungen, fondsId]],
  });

export const useAusgleichStorno = (fondsId: string) =>
  useApiMutation({
    aufruf: ({ ausgleichId, grund }: { ausgleichId: string; grund: string }) =>
      ausFonds(ausgleich[":equalizationId"].reverse.$post, { param: { id: fondsId, ausgleichId }, json: { grund } }),
    invalidiert: () => [[...schluessel.bewegungen, fondsId]],
  });

export const useAusgleichMitteilungenFreigeben = (fondsId: string) =>
  useApiMutation({
    aufruf: ({ ausgleichId, sprache }: { ausgleichId: string; sprache: "de" | "en" }) =>
      ausFonds(ausgleich[":equalizationId"].notices.approve.$post, { param: { id: fondsId, ausgleichId }, json: { sprache } }),
    invalidiert: () => [[...schluessel.bewegungen, fondsId]],
  });

/** PDF der Mitteilung eines Investors (ohne Angabe der erste) mit Wasserzeichen; speichert nichts. */
export async function ladeAusgleichMitteilungsVorschau(fondsId: string, ausgleichId: string, sprache: "de" | "en"): Promise<Blob> {
  const antwort = await ausgleich[":equalizationId"].notices.preview.$post({ param: { id: fondsId, equalizationId: ausgleichId }, json: { language: sprache } });
  if (!antwort.ok) await auspacken(Promise.resolve(antwort));
  return antwort.blob();
}

export const ausgleichMitteilungUrl = (fundId: string, noticeId: string, asOf: string, knowledgeDate: string) =>
  `/api/v1/funds/${fundId}/equalizations/notices/${noticeId}/file?${new URLSearchParams({ asOf, knowledgeDate })}`;
