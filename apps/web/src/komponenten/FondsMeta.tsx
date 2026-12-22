import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { DATENSPRACHE } from "../lib/datensprache";
import { useRechte } from "../lib/rechte";

/**
 * Zeile unter der Überschrift jeder Seite eines Fonds: Die Überschrift nennt die Seite, hier steht der Fonds als Link. Ohne den Bereich Portfolio
 * führt er zu den Stammdaten (jede Rolle am Fonds), ebenso auf der Übersicht selbst (`ziel="stammdaten"`).
 */
export function FondsMeta({ fondsId, name, ziel, suche = {}, children }: { fondsId: string; name: string; ziel?: "stammdaten"; suche?: { stichtag?: string; stand?: string } | undefined; children?: ReactNode }) {
  const { darf } = useRechte();
  const uebersicht = ziel !== "stammdaten" && darf("betrachter", fondsId, "portfolio");
  return (
    <>
      <Link to={uebersicht ? "/funds/$fundId" : "/funds/$fundId/settings"} params={{ fundId: fondsId }} search={suche} lang={DATENSPRACHE}>
        {name}
      </Link>
      {children ? <>{" · "}{children}</> : null}
    </>
  );
}
