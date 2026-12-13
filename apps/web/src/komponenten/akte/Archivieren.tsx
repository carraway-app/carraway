import { Button, Dialog, Hinweis, formatDatum } from "@carraway/ui";
import { ausKontakten } from "../../api/abbildung-kontakte";
import { schluessel, type Organisation } from "../../api/abfragen";
import { api } from "../../api/client";
import { useApiMutation } from "../../api/mutationen";
import { useSprache, useT } from "../../i18n";
import { useRechte } from "../../lib/rechte";
import { FehlerHinweis } from "../FehlerHinweis";

/**
 * Archivieren und Wiederherstellen einer Organisation (Entscheidung 376). Archivieren nur ohne Beteiligung, Deal oder Zugang zum Investorenportal;
 * die API nennt die Sperren in `archivSperren` und prüft beim Archivieren noch einmal. Wiederherstellen dürfen nur globale Verwalter.
 * Liegt neben der Firmenakte, damit es mit ihr nachgeladen wird.
 */

// Archiviert oder wiederhergestellt: Listen, Suche, Auswahlfelder, Akte und CRM-Tabellen laden neu.
const betroffen = () => [schluessel.organisationen, ["crm"] as const, ["suche"] as const];

const useArchivieren = (id: string) =>
  useApiMutation({ aufruf: () => ausKontakten(api.api.v1.organizations[":id"].archive.$post, { param: { id } }), invalidiert: betroffen });

const useWiederherstellen = (id: string) =>
  useApiMutation({ aufruf: () => ausKontakten(api.api.v1.organizations[":id"].restore.$post, { param: { id } }), invalidiert: betroffen });

/** Bestätigung mit Erklärung; mit Verknüpfungen nur der Hinweis, warum es nicht geht. */
export function ArchivierenDialog({ o, onSchliessen }: { o: Organisation; onSchliessen: () => void }) {
  const t = useT();
  const archivieren = useArchivieren(o.id);
  // Die API nennt nur Verknüpfungen, die die Person sieht; `archivierbar` gilt für alle.
  const sperren = o.archivSperren;
  const gesperrt = !o.archivierbar;
  return (
    <Dialog
      titel={t.organisation.archivierenTitel(o.name)}
      onSchliessen={onSchliessen}
      aktionen={
        <>
          <Button variante="sekundaer" onClick={onSchliessen}>
            {t.crm.abbrechen}
          </Button>
          {gesperrt ? null : (
            <Button beschaeftigt={archivieren.isPending} onClick={() => archivieren.mutate(undefined, { onSuccess: onSchliessen })}>
              {t.organisation.archivierenBestaetigen}
            </Button>
          )}
        </>
      }
    >
      {gesperrt ? (
        <>
          {sperren.length ? (
            <div className="cw-formularstapel app-archiv-sperren">
              <p>{t.organisation.archivierenGesperrt}</p>
              <ul className="app-liste-klein">
                {sperren.map((s) => (
                  <li key={s}>{t.organisation.archivSperre[s]}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p>{t.organisation.archivierenGesperrtVerborgen}</p>
          )}
          <p className="app-leer-text">{t.organisation.archivierenGesperrtHilfe}</p>
        </>
      ) : (
        <p>{t.organisation.archivierenErklaerung}</p>
      )}
      <FehlerHinweis fehler={archivieren.error} />
    </Dialog>
  );
}

/** Hinweis über der Akte einer archivierten Organisation; globale Verwalter können sie hier wiederherstellen. */
export function ArchiviertHinweis({ o }: { o: Organisation }) {
  const t = useT();
  const sprache = useSprache();
  const { ich } = useRechte();
  const wiederherstellen = useWiederherstellen(o.id);
  if (!o.archiviertAm) return null;
  return (
    <>
      <Hinweis>
        {t.organisation.archiviert(formatDatum(o.archiviertAm, sprache))}{" "}
        {ich?.globalVerwalter ? (
          <Button variante="sekundaer" groesse="s" beschaeftigt={wiederherstellen.isPending} onClick={() => wiederherstellen.mutate(undefined)}>
            {t.organisation.wiederherstellen}
          </Button>
        ) : null}
      </Hinweis>
      <FehlerHinweis fehler={wiederherstellen.error} />
    </>
  );
}
