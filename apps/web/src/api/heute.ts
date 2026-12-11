import { queryOptions } from "@tanstack/react-query";
import { api, auspacken } from "./client";
import { schluessel } from "./abfragen-kern";

/** Heute (Entscheidung 531): alle Quellen „offen für mich“; der Server filtert nach Bereich und Fonds. Nur mit der Seite geladen. */
const ladeHeute = () => auspacken(api.api.v1.today.$get());

export const heuteListe = () => queryOptions({ queryKey: [...schluessel.heute, "liste"], queryFn: ladeHeute, refetchInterval: 60_000 });

export type HeuteDaten = Awaited<ReturnType<typeof ladeHeute>>;
export type HeuteAbschnitt = HeuteDaten["sections"][number];
export type HeuteZeile = HeuteAbschnitt["rows"][number];
