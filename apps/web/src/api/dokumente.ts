import { queryOptions } from "@tanstack/react-query";
import { api } from "./client";
import { useApiMutation } from "./mutationen";
import { ausBerichteBereich, bereichAbruf } from "./abbildung-berichte";

const ausDokumenten = ausBerichteBereich("document");

/** Dokumente (Etappe 13). Abfragen über den typisierten Client, Hochladen (multipart) als einfacher Aufruf. Die KI-Auslesung bringt die Erweiterung KI mit (`ee/web`). */

export const MAX_DOKUMENT = 25 * 1024 * 1024;
export const ZIEL_TYPEN = ["beteiligung", "deal", "vorgang", "organisation", "fonds", "bewertung", "finanzierungsrunde"] as const;
export type ZielTyp = (typeof ZIEL_TYPEN)[number];
export const KLASSIFIKATIONEN = ["vertrag", "beschluss", "bewertung", "bericht", "beleg", "sonstiges"] as const;
export type Klassifikation = (typeof KLASSIFIKATIONEN)[number];

export const wurzel = ["dokumente"] as const;

const ladeListe = async (zielTyp: ZielTyp, zielId: string) => (await ausDokumenten(api.api.v1.documents.$get, { query: { zielTyp, zielId } })).daten;
const ladeDetail = (id: string, stand?: string) => ausDokumenten(api.api.v1.documents[":id"].$get, { param: { id }, query: { stand } });

export type DokumentZeile = Awaited<ReturnType<typeof ladeListe>>[number];
export type DokumentDetail = Awaited<ReturnType<typeof ladeDetail>>;

/** Dokumente über alle Fonds (Entscheidung 535): Filter Ziel (Art), Fonds und Klassifikation; höchstens die neuesten 200. */
export const UEBERGREIFEND_GRENZE = 200;
export type UebergreifendFilter = { typ?: ZielTyp | undefined; fondsId?: string | undefined; art?: Klassifikation | undefined };
const ladeUebergreifend = async (f: UebergreifendFilter) =>
  (await ausDokumenten(api.api.v1.documents.$get, {
    query: { limit: String(UEBERGREIFEND_GRENZE), ...(f.typ ? { zielTyp: f.typ } : {}), ...(f.fondsId ? { fondsId: f.fondsId } : {}), ...(f.art ? { klassifikation: f.art } : {}) },
  })).daten;
export const dokumenteUebergreifend = (f: UebergreifendFilter) =>
  queryOptions({ queryKey: [...wurzel, "uebergreifend", f.typ ?? null, f.fondsId ?? null, f.art ?? null], queryFn: () => ladeUebergreifend(f), placeholderData: (alt) => alt });

export const dokumenteZiel = (typ: ZielTyp, id: string) => queryOptions({ queryKey: [...wurzel, "ziel", typ, id], queryFn: () => ladeListe(typ, id) });
/**
 * Ziel, in dessen Kontext ein Dokument steht (Krümel, Zurück und Seitenleiste): ein verknüpfter Fonds zuerst, sonst die erste benannte Verknüpfung.
 * Seite und Rahmen nutzen dieselbe Wahl, damit Leiste und Krümel nie auseinanderlaufen.
 */
export function kontextDesDokuments(d: Pick<DokumentDetail, "verknuepfungen"> | undefined): DokumentDetail["verknuepfungen"][number] | undefined {
  return d?.verknuepfungen.find((v) => v.typ === "fonds" && v.name) ?? d?.verknuepfungen.find((v) => v.name);
}

export const dokumentDetail = (id: string, stand?: string) => queryOptions({ queryKey: [...wurzel, "detail", id, stand ?? null], queryFn: () => ladeDetail(id, stand) });
/** Normale Links (Cookie und Rechte prüft die API). `seite` öffnet den Browser-Betrachter an dieser Seite. */
export const dokumentDateiUrl = (id: string, optionen: { inline?: boolean; seite?: number } = {}) =>
  `/api/v1/documents/${id}/file${optionen.inline ? "?inline=1" : ""}${optionen.seite ? `#page=${optionen.seite}` : ""}`;
export const dokumentSeiteUrl = (id: string, seite?: number) => `/documents/${id}${seite ? `?page=${seite}` : ""}`;

export interface UploadEingabe {
  datei: File;
  ziele: { typ: ZielTyp; id: string }[];
  klassifikation: Klassifikation;
  vertraulich: boolean;
}

export const useDokumentHochladen = () =>
  useApiMutation({
    aufruf: async ({ datei, ziele, klassifikation, vertraulich }: UploadEingabe) => {
      const { berichtAnApi } = await import("@carraway/api/berichte-vertrag");
      const { targets, classification, confidential } = berichtAnApi("document", { ziele, klassifikation, vertraulich });
      const f = new FormData();
      f.append("file", datei);
      f.append("targets", JSON.stringify(targets));
      f.append("classification", classification);
      f.append("confidential", String(confidential));
      return bereichAbruf("document", "/documents", "POST", f) as Promise<Record<string, unknown>>;
    },
    invalidiert: () => [wurzel],
  });

export const useDokumentErsetzen = () =>
  useApiMutation({
    aufruf: ({ id, datei }: { id: string; datei: File }) => {
      const f = new FormData();
      f.append("file", datei);
      return bereichAbruf("document", `/documents/${id}/replace`, "POST", f) as Promise<Record<string, unknown>>;
    },
    invalidiert: () => [wurzel],
  });

export const useDokumentLoeschen = () =>
  useApiMutation({
    aufruf: (id: string) => ausDokumenten(api.api.v1.documents[":id"].$delete, { param: { id } }),
    invalidiert: () => [wurzel],
  });
