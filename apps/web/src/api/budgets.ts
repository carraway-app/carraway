import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, auspacken, ladeMitSitzung } from "./client";
import { wurzel as dokumente } from "./dokumente";
import { useApiMutation } from "./mutationen";

const budgets = api.api.v1.investments[":id"].metrics.budgets;
const fassung = budgets[":budgetId"];
const wurzel = ["kennzahlen", "budget"] as const;
const invalidiert = () => [["kennzahlen"] as const, dokumente];

export type BudgetVorschau = Exclude<InferResponseType<typeof budgets.preview.$post, 200>, { error: unknown }>;
export type BudgetVersion = Exclude<InferResponseType<typeof budgets.$get, 200>, { error: unknown }>["data"][number];
type BudgetEntwurf = Exclude<InferResponseType<typeof budgets.$post, 201>, { error: unknown }>;

export const budgetListe = (id: string) => queryOptions({
  queryKey: [...wurzel, id],
  queryFn: () => auspacken(budgets.$get({ param: { id } })).then((r) => r.data),
});

export const budgetDetail = (id: string, budgetId: string) => queryOptions({
  queryKey: [...wurzel, id, budgetId],
  queryFn: () => auspacken(fassung.$get({ param: { id, budgetId } })),
});

export const budgetVorlageUrl = (id: string, year: number, granularity: "month" | "quarter" | "year", language: "de" | "en") =>
  budgets.template.$url({ param: { id }, query: { year: String(year), granularity, language } }).href;

export const useBudgetVorschau = (id: string) => useApiMutation({
  aufruf: async (datei: File) => {
    const body = new FormData();
    body.append("file", datei);
    return await auspacken(ladeMitSitzung(budgets.preview.$url({ param: { id } }), { method: "POST", body })) as BudgetVorschau;
  },
  invalidiert: () => [],
});

export const useBudgetEntwurf = (id: string) => useApiMutation({
  aufruf: async ({ datei, digest, title }: { datei: File; digest: string; title: string }) => {
    const body = new FormData();
    body.append("file", datei);
    body.append("digest", digest);
    body.append("title", title);
    return await auspacken(ladeMitSitzung(budgets.$url({ param: { id } }), { method: "POST", body })) as BudgetEntwurf;
  },
  invalidiert,
});

export const useBudgetPruefen = (id: string, budgetId: string) => useApiMutation({
  aufruf: (decision: "confirmed" | "discarded") => auspacken(fassung.review.$post({ param: { id, budgetId }, json: { decision } })),
  invalidiert,
});
