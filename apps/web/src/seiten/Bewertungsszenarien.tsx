import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { Bereichskopf } from "../komponenten/Bereichskopf";
import { Bewertungsszenarien } from "../komponenten/Bewertungsszenarien";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { Skelettzeilen } from "../komponenten/Skelett";
import { szenarienListe } from "../api/szenarien";
import { useT } from "../i18n";
import { useRechte } from "../lib/rechte";

const route = getRouteApi("/funds/$fundId/valuation-scenarios");

/**
 * Bewertungsszenarien eines Fonds als eigene Seite der Planung neben Szenarien und Reserven (Entscheidung 576): Fälle je Beteiligung zu einem
 * Szenario des Fonds. Ändern darf ein Bearbeiter, solange das Szenario ein Entwurf ist; die Rechnung liegt auf dem Server.
 */
export function BewertungsszenarienSeite() {
  const t = useT();
  const { fundId: fondsId } = route.useParams();
  const { data: liste, error, isPending } = useQuery(szenarienListe(fondsId));
  const { darf } = useRechte();
  return (
    <div className="app-seite">
      <Bereichskopf titel={t.szenarien.bewertung.titel} />
      {isPending ? <Skelettzeilen anzahl={3} /> : error ? <FehlerHinweis fehler={error} /> : <Bewertungsszenarien fondsId={fondsId} liste={liste} schreiben={darf("bearbeiter", fondsId, "portfolio")} />}
    </div>
  );
}
