import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button, Dialog, Tabelle, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { ausKontakten } from "../api/abbildung-kontakte";
import { schluessel } from "../api/abfragen";
import { api } from "../api/client";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { DATENSPRACHE } from "../lib/datensprache";
import { firmaZiel } from "../lib/firma";
import { FehlerHinweis } from "./FehlerHinweis";

const laden = (cursor?: string) => ausKontakten(api.api.v1.organizations.$get, { query: { archiviert: "1", limit: "100", ...(cursor ? { cursor } : {}) } });
type Zeile = Awaited<ReturnType<typeof laden>>["daten"][number];

/**
 * Archivierte Unternehmen (nur globale Verwalter, die API lehnt andere ab): die einzige Liste, in der sie noch erscheinen. Wiederherstellen in der Akte.
 * Seitenweise nach Name, je 100; „Mehr laden“ holt die nächste Seite über den Cursor der API.
 */
export default function ArchivierteUnternehmen({ onSchliessen }: { onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const liste = useInfiniteQuery({
    queryKey: [...schluessel.organisationListe, "archiviert"],
    queryFn: ({ pageParam }) => laden(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (seite) => seite.naechsterCursor ?? undefined,
  });
  const spalten: TabelleSpalte<Zeile>[] = [
    {
      schluessel: "name",
      kopf: t.crm.objekte.organisation,
      zelle: (o) => (
        <Link {...firmaZiel({ organisationId: o.id, art: o.art })} lang={DATENSPRACHE}>
          {o.name}
        </Link>
      ),
    },
    { schluessel: "art", kopf: t.organisationForm.art, zelle: (o) => aufzaehlung(t.organisationArt, o.art) },
    { schluessel: "archiviertAm", kopf: t.crm.archiviertAm, zelle: (o) => (o.archiviertAm ? formatDatum(o.archiviertAm, sprache) : t.gemeinsam.keinWert) },
  ];
  return (
    <Dialog titel={t.crm.archivierteUnternehmen} breit scrollbarerInhalt onSchliessen={onSchliessen} aktionen={<Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.schliessen}</Button>}>
      <p className="app-leer-text">{t.crm.archivierteHinweis}</p>
      {liste.isError ? <FehlerHinweis fehler={liste.error} /> : null}
      <Tabelle dicht beschriftung={t.crm.archivierteUnternehmen} spalten={spalten} zeilen={liste.data?.pages.flatMap((s) => s.daten) ?? []} zeilenSchluessel={(o) => o.id} leer={liste.isPending ? undefined : t.crm.archivierteLeer} />
      {liste.hasNextPage ? (
        <Button variante="sekundaer" beschaeftigt={liste.isFetchingNextPage} onClick={() => void liste.fetchNextPage()}>
          {t.kontakte.mehrLaden}
        </Button>
      ) : null}
    </Dialog>
  );
}
