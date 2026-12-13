import { useDetailAusloeser } from "../komponenten/crm/useDetailAusloeser";
import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import { Auswahl, BuildingsIcon, Button, Detailbereich, Dialog, Feld as Eingabe, Segment, Seitenkopf, Tabs, UserCircleIcon, type IconKomponente } from "@carraway/ui";
import { crmListen, useListeAnlegen, type AbfrageEingabe, type Konfig } from "../api/crm";
import { CrmGitter } from "../komponenten/crm/CrmGitter";
import { FelderDialog } from "../komponenten/crm/FelderDialog";
import { ImportDialog } from "../komponenten/crm/ImportDialog";
import { Werkzeuge } from "../komponenten/crm/Werkzeuge";
import { useAnsicht } from "../komponenten/crm/zustand";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { useEntprellt } from "../komponenten/formular";
import { NurLesen } from "../komponenten/NurLesen";
import { OrganisationNeuDialog } from "../komponenten/OrganisationDialoge";
import { PersonDialog } from "../komponenten/PersonDialog";
import { Datensatzpanel } from "../komponenten/crm/Datensatzpanel";
import { useT } from "../i18n";
import { useRechte } from "../lib/rechte";
import { recordLink, schnellName } from "../komponenten/crm/typen";
import { DATENSPRACHE } from "../lib/datensprache";
import { KontaktvorschlaegeHinweis } from "../komponenten/KontakteAusPostfach";

const route = getRouteApi("/contacts");
// Nur für globale Verwalter und erst beim Öffnen geladen.
const ArchivierteUnternehmen = lazy(() => import("../komponenten/ArchivierteUnternehmen"));
type KontaktObjekt = "organisation" | "person";
const OBJEKTE: KontaktObjekt[] = ["organisation", "person"];
const OBJEKT_ICON: Record<KontaktObjekt, IconKomponente> = { organisation: BuildingsIcon, person: UserCircleIcon };

/**
 * CRM: Unternehmen und Kontakte als Tabellen mit eigenen Feldern, Filtern, gespeicherten Ansichten und Listen. Die Liste der Deals steht im Dealflow
 * (Darstellung „Liste“, dieselbe Tabelle; Entscheidung 530).
 */
export function KontaktePage() {
  const t = useT();
  const navigate = route.useNavigate();
  const router = useRouter();
  const { darf, ich } = useRechte();
  const suche = route.useSearch();
  const objekt: KontaktObjekt = suche.objekt === "person" ? "person" : "organisation";
  const ansichtTab = objekt;
  const darfBearbeiten = darf("bearbeiter", null, "kontakte");
  const darfAnlegen = darfBearbeiten;
  const listeId = suche.liste;
  const [eingabe, setEingabe] = useState(suche.suche ?? "");
  const entprellt = useEntprellt(eingabe.trim(), 250);
  const [offen, setOffen] = useState<null | "neu" | "import" | "felder" | "liste" | "archiviert">(null);
  const [listenName, setListenName] = useState("");

  // Die URL folgt der entprellten Eingabe, nicht jedem Tastendruck.
  useEffect(() => {
    if (entprellt !== (suche.suche ?? "")) void navigate({ search: (alt) => ({ ...alt, suche: entprellt || undefined }), replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entprellt]);
  // „Neu“ aus der Befehlsleiste: Dialog öffnen und den Parameter aus der Adresse nehmen.
  useEffect(() => {
    if (suche.neu === "1") {
      if (darfAnlegen) setOffen("neu");
      void navigate({ search: (alt) => ({ ...alt, neu: undefined }), replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suche.neu]);
  const z = useAnsicht(objekt, listeId, suche.ansicht);
  const listen = useQuery(crmListen(objekt));
  const aktuelleListe = listen.data?.find((l) => l.id === listeId);
  const listeAnlegen = useListeAnlegen();
  const auswahlFelder = z.felder.filter((f) => f.typ === "auswahl" && !f.archiviertAm);
  const detailId = suche.datensatz;
  const merkeAusloeser = useDetailAusloeser(detailId);
  const setzeDetail = (id: string | undefined) => void navigate({ search: (alt) => ({ ...alt, datensatz: id }), resetScroll: false });
  const exportEingabe: AbfrageEingabe = {
    ...(z.konfig.filter ? { filter: z.konfig.filter } : {}),
    sortierung: z.konfig.sortierung,
    spalten: z.konfig.spalten.map((s) => ({ feld: s.feld })),
    ...(entprellt ? { suche: entprellt } : {}),
    ...(listeId ? { listeId } : {}),
  };
  const istVerwalter = Boolean(ich?.globalVerwalter);
  const darfListenfelder = Boolean(aktuelleListe && (istVerwalter || aktuelleListe.besitzerId === ich?.id));
  const setzeSuche = (patch: Record<string, unknown>) => void navigate({ search: (alt) => ({ ...alt, ...patch }), replace: true });

  const neuKnopf = objekt === "organisation" ? t.crm.neuUnternehmen : t.crm.neuKontakt;

  return (
    <div className="app-seite">
      <Seitenkopf
        meta={t.crm.etikett}
        titel={t.crm.titel}
        aktionen={darfAnlegen ? <Button onClick={() => setOffen("neu")}>{neuKnopf}</Button> : undefined}
        mehr={[
          ...(darfBearbeiten ? [{ id: "import", label: t.crm.importieren, onClick: () => setOffen("import") }] : []),
          // Der ausführliche Import (Vorlage, Excel, Entscheidung je Zeile) hat eine eigene Seite.
          ...(darfBearbeiten
            ? [{
                id: "import-vorlage",
                label: t.crm.importMitVorlage,
                href: router.buildLocation({ to: "/contacts/import" }).href,
                onClick: (e: React.MouseEvent<HTMLElement>) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  void navigate({ to: "/contacts/import" });
                },
              }]
            : []),
          ...(darfBearbeiten ? [{ id: "liste", label: t.crm.neueListe, onClick: () => setOffen("liste") }] : []),
          ...(darfListenfelder ? [{ id: "listenfelder", label: t.crm.listenfelder, onClick: () => setOffen("felder") }] : []),
          ...(istVerwalter ? [{ id: "felder", label: t.crm.felderVerwalten, onClick: () => setOffen("felder"), trennerDavor: true }] : []),
          // Archivierte Unternehmen erscheinen sonst nirgends; wiederherstellen dürfen nur globale Verwalter.
          ...(istVerwalter ? [{ id: "archiviert", label: t.crm.archivierteUnternehmen, onClick: () => setOffen("archiviert") }] : []),
        ]}
      />
      <NurLesen />
      <KontaktvorschlaegeHinweis />

      <Tabs
        aria-label={t.crm.objekte.beschriftung}
        aktiv={ansichtTab}
        onWechsel={(id) => void navigate({ search: (alt) => ({ suche: alt.suche, objekt: id === "organisation" ? undefined : (id as "person") }), replace: false })}
        fest
        tabs={OBJEKTE.map((o) => ({ id: o as string, icon: OBJEKT_ICON[o], label: t.crm.objekte[o] }))}
      >
        <section className="app-karte app-crm" aria-label={t.crm.objekte[objekt]}>
          {aktuelleListe?.beschreibung ? <p className="app-leer-text">{aktuelleListe.beschreibung}</p> : null}

          <Werkzeuge
            z={z}
            objekt={objekt}
            listeId={listeId}
            suche={eingabe}
            onSuche={setEingabe}
            onAnsicht={(id) => setzeSuche({ ansicht: id ?? "keine" })}
            istVerwalter={istVerwalter}
            mitSpalten
            exportEingabe={exportEingabe}
            listenwahl={
              <Auswahl kompakt labelVersteckt label={t.crm.liste} value={listeId ?? ""} onChange={(e) => setzeSuche({ liste: e.target.value || undefined, ansicht: undefined })} className="app-crm__listenwahl">
                <option value="">{t.crm.alleDatensaetze(t.crm.objekte[objekt])}</option>
                {(listen.data ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {`${l.name} (${l.eintraege})`}
                  </option>
                ))}
              </Auswahl>
            }
            hinten={
              <Segment<"tabelle" | "kanban">
                aria-label={t.crm.darstellung}
                value={z.art}
                onChange={(wert) => {
                  if (wert === "kanban") {
                    // Spalten nach einem Auswahlfeld: das gewählte, sonst das erste eigene.
                    const feld = auswahlFelder.find((f) => f.schluessel === z.konfig.gruppierung) ?? auswahlFelder.find((f) => !f.system) ?? auswahlFelder[0];
                    z.setzeKonfig({ gruppierung: feld?.schluessel ?? null }, "kanban");
                  } else z.setzeKonfig({}, "tabelle");
                }}
                options={[
                  { wert: "tabelle", label: t.crm.darstellungTabelle },
                  { wert: "kanban", label: t.crm.darstellungBoard },
                ]}
              />
            }
          />

          <CrmGitter
            // Je Objekt eine eigene Tabelle: Auswahl und Ergebnis der Sammelaktion gehen beim Wechsel nicht auf das andere Objekt über.
            key={objekt}
            objekt={objekt}
            z={z}
            suche={entprellt}
            listeId={listeId}
            listen={listen.data ?? []}
            darfSchreiben={darfBearbeiten}
            darfListenfelder={darfListenfelder}
            mitBoard
            beschriftung={t.crm.objekte[objekt]}
            onOeffnen={(id, ausloeser) => {
              merkeAusloeser(ausloeser);
              setzeDetail(id);
            }}
            detailId={detailId}
            detail={(zeile, bezuege) => {
              const ziel = recordLink(objekt, detailId!, typeof zeile?.art === "string" ? zeile.art : null) as { to: string; params: unknown; search?: unknown };
              return (
              <Detailbereich
                key={detailId}
                titel={(zeile ? schnellName(objekt, zeile, bezuege) : undefined) || t.crm.objekte[objekt]}
                titelSprache={DATENSPRACHE}
                onSchliessen={() => setzeDetail(undefined)}
                aktionen={
                  <Link to={ziel.to as never} params={ziel.params as never} search={ziel.search as never} className="cw-button cw-button--s">
                    {t.crm.oeffnen}
                  </Link>
                }
              >
                <Datensatzpanel objekt={objekt} id={detailId!} darfSchreiben={darfBearbeiten} titel={(zeile ? schnellName(objekt, zeile, bezuege) : undefined) ?? ""} />
              </Detailbereich>
              );
            }}
          />
        </section>
      </Tabs>

      {offen === "neu" && objekt === "organisation" ? <OrganisationNeuDialog onSchliessen={() => setOffen(null)} /> : null}
      {offen === "neu" && objekt === "person" ? <PersonDialog onSchliessen={() => setOffen(null)} /> : null}
      {offen === "archiviert" ? (
        <Suspense fallback={null}>
          <ArchivierteUnternehmen onSchliessen={() => setOffen(null)} />
        </Suspense>
      ) : null}
      {offen === "import" ? <ImportDialog vorgabe={objekt} onSchliessen={() => setOffen(null)} /> : null}
      {offen === "felder" ? <FelderDialog objekt={objekt} {...(listeId && darfListenfelder && !istVerwalter ? { listeId } : {})} onSchliessen={() => setOffen(null)} /> : null}
      {offen === "liste" ? (
        <Dialog
          titel={t.crm.neueListe}
          onSchliessen={() => setOffen(null)}
          aktionen={
            <>
              <Button variante="sekundaer" onClick={() => setOffen(null)}>
                {t.crm.abbrechen}
              </Button>
              <Button
                type="submit"
                form="liste-neu"
                beschaeftigt={listeAnlegen.isPending}
              >
                {t.crm.anlegen}
              </Button>
            </>
          }
        >
          <form
            id="liste-neu"
            className="app-formular"
            onSubmit={(e) => {
              e.preventDefault();
              if (!listenName.trim()) return;
              listeAnlegen.mutate(
                { name: listenName.trim(), objekt },
                {
                  onSuccess: (neu) => {
                    setOffen(null);
                    setListenName("");
                    setzeSuche({ liste: neu.id, ansicht: undefined });
                  },
                },
              );
            }}
          >
            <FehlerHinweis fehler={listeAnlegen.error} />
            <Eingabe label={t.crm.listeName} value={listenName} onChange={(e) => setListenName(e.target.value)} />
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}

export type { Konfig };
