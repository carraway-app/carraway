import { use, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { fondsListe } from "../api/abfragen-kern";
import { alle } from "../erweiterung";
import { beobachteTitel, liesSeite, SEITENNAMEN, seitenTitel, type SeitenName } from "../lib/seitentitel";

type Namen = Readonly<Record<string, SeitenName>>;
const geladen = new WeakMap<() => Promise<Namen>, Promise<Namen>>();
/** Die Namen einer Erweiterung, je Lader einmal; fehlt der Abschnitt (Netz), bleibt es beim Namen des Produkts. */
function einmal(lade: () => Promise<Namen>) {
  let namen = geladen.get(lade);
  if (!namen) geladen.set(lade, (namen = lade().catch((): Namen => ({}))));
  return namen;
}

/** Setzt den Titel im Browser-Tab für jede Seite der Anwendung; lädt nach dem ersten Zeichnen und steht einmal in der Wurzel. */
export default function Seitentitel() {
  const queryClient = useQueryClient();
  const treffer = useRouterState({ select: (z) => z.matches.at(-1) });
  const routeId = treffer?.routeId ?? "";
  const suche = (treffer?.search ?? {}) as { tab?: unknown; unter?: unknown; fondsId?: unknown };
  const fondsId = (treffer?.params as { fundId?: string } | undefined)?.fundId ?? (typeof suche.fondsId === "string" ? suche.fondsId : undefined);
  const { tab, unter } = suche;

  const weitere = alle("seitentitel").map((lade) => use(einmal(lade)));
  const seite = Object.assign({}, SEITENNAMEN, ...weitere)[routeId] as SeitenName | undefined;

  useEffect(() => {
    return beobachteTitel((sprache) => {
      const fonds = fondsId ? queryClient.getQueryData(fondsListe().queryKey)?.find((f) => f.id === fondsId)?.name : undefined;
      return seitenTitel(seite, sprache, liesSeite({ tab, unter }), fonds);
    });
  }, [queryClient, seite, fondsId, tab, unter]);

  return null;
}
