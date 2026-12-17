import { DokumenteAbschnitt } from "../DokumenteAbschnitt";
import { AufgabenAbschnitt, Datensatzpanel, VerknuepftAbschnitt } from "../crm/Datensatzpanel";
import { Verbindungen, useVerbindungen } from "../crm/Verbindungen";
import { Schnellaktionen } from "../crm/Zelle";
import { lazy, Suspense, useState, type ReactElement, type ReactNode } from "react";
import { alle as erweiterungsPunkt } from "../../erweiterung";
import { KontaktHerkunft } from "../KontakteAusPostfach";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BriefcaseIcon, Button, type MenueEintrag, CalendarCheckIcon, ChartPieSliceIcon, ClockIcon, CoinsIcon, FileTextIcon, HandshakeIcon, Hinweis, LinkSimpleIcon, ListChecksIcon, StackIcon, Status, TableIcon, Tabelle, UsersIcon, formatBetrag, formatDatum, type StatusVariante, type TabelleSpalte } from "@carraway/ui";
import { dublettenSuche, organisationAktivitaeten, organisationDetail, type Organisation } from "../../api/abfragen";
import { AktivitaetDialog, AktivitaetenListe } from "../Aktivitaeten";
import { NaechsteTermine } from "../NaechsteTermine";
import { OrganisationBearbeitenDialog } from "../OrganisationDialoge";
import { BeziehungenAbschnitt } from "../Beziehungen";
import { RegisterAbschnitt } from "../Register";
import { RundenMitFondswahl } from "../Runden";
import { VehikelAbschnitt } from "../VehikelAbschnitt";
import { ZusammenfuehrenDialog } from "../Zusammenfuehren";
import { ArchivierenDialog, ArchiviertHinweis } from "./Archivieren";
import { NurLesen } from "../NurLesen";
import { aufzaehlung, useSprache, useT } from "../../i18n";
import { useSichtbar } from "../../lib/bereiche";
import { useRechte } from "../../lib/rechte";
import { Datensatzlink } from "../crm/Datensatzlink";
import { firmaZiel } from "../../lib/firma";

/**
 * Abschnitte einer Organisation aus dem Bereich Kontakte (Kontakte, Beziehungen, Deals, Beteiligungen, Vehikel, Runden, Register, Aktivitäten,
 * Termine, Aufgaben, Dokumente, Verknüpfungen), dazu Attribute, Aktionen im Kopf, Hinweise und Dialoge. Die Seite der Organisation und die
 * Unternehmensakte ordnen sie in ihr Inhaltsverzeichnis. Lädt die Organisation mit Suspense; nur mit dem Bereich Kontakte aufrufen.
 */

const CompanyProviders = lazy(() => import("../CompanyProviders"));

type OrgDeal = Organisation["deals"][number];
type OrgBeteiligung = Organisation["beteiligungen"][number];

const DEAL_STATUS: Record<string, StatusVariante> = { offen: "pruefung", investiert: "freigegeben", abgesagt: "fehlt" };
const BETEILIGUNG_STATUS: Record<string, StatusVariante> = { aktiv: "freigegeben", exit: "entwurf", insolvent: "fehlt", abgeschrieben: "fehlt" };

/** Ein Abschnitt der Organisation mit seiner früheren Adresse (`tab`, `unter`) und Gruppe im Inhaltsverzeichnis. */
export interface FirmenEintrag {
  id: string;
  label: string;
  icon: ReactElement;
  zaehler?: number | undefined;
  inhalt: () => ReactNode;
  gruppe: string;
  tab: string;
  unter?: string;
}

type Offen = null | "bearbeiten" | "aktivitaet" | "zusammenfuehren" | "archivieren";

export interface Firmenakte {
  o: Organisation;
  /** Abschnitte nach Rechten (`lib/bereiche.ts`), in der Reihenfolge der Seite der Organisation. */
  eintraege: FirmenEintrag[];
  /** Attribute der Organisation (`null` nach dem Zusammenführen). */
  attribute: ReactNode;
  /** Aktionen im Seitenkopf: Schnellaktionen, Mail, Zusammenführen, Bearbeiten. */
  aktionen: ReactNode;
  /** Seltene Aktionen im Menü „Weitere Aktionen“ des Seitenkopfs (Archivieren). */
  mehr: MenueEintrag[];
  /** Hinweise unter dem Kopf (gepflegt in einem anderen System, Herkunft, zusammengeführt). */
  hinweise: ReactNode;
  dialoge: ReactNode;
  /** Art und Sektor. */
  etikett: string;
  /** Hinweis, dass die Organisation in einem anderen System gepflegt wird. */
  gepflegt: ReactNode;
  weg: boolean;
}

export function useFirmenakte(id: string, hervorgehoben?: string): Firmenakte {
  const t = useT();
  const sprache = useSprache();
  const { data: o } = useSuspenseQuery(organisationDetail(id));
  const { data: aktivitaeten } = useSuspenseQuery(organisationAktivitaeten(id));
  const { darf } = useRechte();
  const [offen, setOffen] = useState<Offen>(null);
  const weg = o.zusammengefuehrtIn !== null;
  // Archiviert (Entscheidung 376): nur lesen; die CRM-Abschnitte (Attribute, Verknüpfungen) kennen archivierte Datensätze nicht.
  const archiviert = Boolean(o.archiviertAm);
  const managedBy = o.providerSources?.find(source => source.mirrored)?.anbieter;
  const schreiben = !managedBy && darf("bearbeiter") && !weg && !archiviert;
  const dubletten = useQuery({ ...dublettenSuche(o.name), enabled: offen === "zusammenfuehren" });
  const schliessen = () => setOffen(null);
  const keinWert = t.gemeinsam.keinWert;
  const s = t.organisation.spalten;
  const { abfrage: kontaktabfrage, anzahl } = useVerbindungen("organisation", o.id, o.rollen, o.personen);

  const deals: TabelleSpalte<OrgDeal>[] = [
    {
      schluessel: "titel",
      kopf: s.deal,
      zelle: (d) => (
        <Datensatzlink objekt="deal" id={d.id}>
          {d.titel}
        </Datensatzlink>
      ),
    },
    { schluessel: "phase", kopf: s.phase, zelle: (d) => aufzaehlung(t.dealPhase, d.phase) },
    { schluessel: "status", kopf: s.status, zelle: (d) => <Status variante={DEAL_STATUS[d.status] ?? "entwurf"}>{aufzaehlung(t.dealStatus, d.status)}</Status> },
    { schluessel: "ticket", kopf: s.ticket, zahl: true, zelle: (d) => (d.ticket === null ? keinWert : formatBetrag(d.ticket, sprache)) },
    { schluessel: "aktualisiert", kopf: s.aktualisiert, zelle: (d) => formatDatum(d.aktualisiertAm, sprache) },
  ];
  const unternehmen = o.art === "unternehmen";
  const beteiligungen: TabelleSpalte<OrgBeteiligung>[] = [
    {
      schluessel: "fonds",
      kopf: s.fonds,
      zelle: (b) => (
        <Link to="/funds/$fundId" params={{ fundId: b.fonds.id }} search={{}}>
          {b.fonds.name}
        </Link>
      ),
    },
    {
      schluessel: "instrument",
      kopf: s.instrument,
      zelle: (b) => (
        <Link {...firmaZiel({ beteiligungId: b.id, organisationId: o.id, fondsId: b.fonds.id })}>
          {aufzaehlung(t.instrument, b.instrument)}
        </Link>
      ),
    },
    { schluessel: "status", kopf: s.status, zelle: (b) => <Status variante={BETEILIGUNG_STATUS[b.status] ?? "entwurf"}>{aufzaehlung(t.beteiligungStatus, b.status)}</Status> },
    { schluessel: "erstinvestment", kopf: s.erstinvestment, zahl: true, zelle: (b) => formatDatum(b.erstinvestment, sprache) },
    ...(unternehmen ? [{
      schluessel: "kennzahlen",
      kopf: t.tabs.kennzahlen,
      zelle: (b: OrgBeteiligung) => darf("betrachter", b.fonds.id, "kennzahlen")
        ? <Link {...firmaZiel({ beteiligungId: b.id, organisationId: o.id, fondsId: b.fonds.id }, { tab: "kennzahlen" })} aria-label={t.organisation.kennzahlenImFonds(b.fonds.name)}>{t.tabs.kennzahlen}</Link>
        : keinWert,
    }] : []),
  ];

  const alle: FirmenEintrag[] = [
    { gruppe: "unternehmen", id: "kontakte", tab: "uebersicht", icon: <UsersIcon />, label: t.crm.tabKontakte, zaehler: kontaktabfrage.data ? anzahl.aktuell : undefined, inhalt: () => <Verbindungen seite="organisation" id={o.id} rollen={o.rollen} altePersonen={o.personen} schreiben={schreiben} /> },
    { gruppe: "unternehmen", id: "beziehungen", tab: "uebersicht", unter: "beziehungen", icon: <HandshakeIcon />, label: t.crm.tabBeziehungen, zaehler: o.beziehungen.length, inhalt: () => <BeziehungenAbschnitt organisationId={o.id} zeilen={o.beziehungen} /> },
    {
      gruppe: "engagement",
      id: "deals",
      tab: "engagement",
      unter: "deals",
      icon: <BriefcaseIcon />,
      label: t.tabs.deals,
      zaehler: o.deals.length,
      inhalt: () => (
        <Abschnitt id="deals" titel={t.organisation.deals} leer={t.organisation.keineDeals} zeilen={o.deals.length}>
          <Tabelle dicht beschriftung={t.organisation.deals} spalten={deals} zeilen={o.deals} zeilenSchluessel={(d) => d.id} />
        </Abschnitt>
      ),
    },
    {
      gruppe: "engagement",
      id: "beteiligungen",
      tab: "engagement",
      unter: "beteiligungen",
      icon: <ChartPieSliceIcon />,
      label: t.tabs.beteiligungen,
      zaehler: o.beteiligungen.length,
      inhalt: () => (
        <Abschnitt id="beteiligungen" titel={t.organisation.beteiligungen} leer={t.organisation.keineBeteiligungen} zeilen={o.beteiligungen.length}>
          <Tabelle dicht beschriftung={t.organisation.beteiligungen} spalten={beteiligungen} zeilen={o.beteiligungen} zeilenSchluessel={(b) => b.id} />
        </Abschnitt>
      ),
    },
    // Vehikel nur bei Investoren (und bei Organisationen, die aus dem Bestand schon Vehikel haben).
    ...(o.art === "investor" || o.vehikelAnzahl > 0
      ? [{ gruppe: "engagement", id: "vehikel", tab: "engagement", unter: "vehikel", icon: <StackIcon />, label: t.finanzierungsrunden.vehikel.titel, zaehler: o.vehikelAnzahl, inhalt: () => <VehikelAbschnitt organisationId={o.id} schreiben={schreiben} /> }]
      : []),
    ...(unternehmen ? [{ gruppe: "kapital", id: "runden", tab: "runden", icon: <CoinsIcon />, label: t.tabs.runden, inhalt: () => <RundenMitFondswahl organisationId={o.id} /> }] : []),
    ...(unternehmen && !weg ? [{ gruppe: "kapital", id: "register", tab: "register", icon: <TableIcon />, label: t.tabs.register, inhalt: () => <><Suspense fallback={null}><CompanyProviders id={o.id} name={o.name} edit={schreiben} targets={o.beteiligungen.filter(b => darf("bearbeiter", b.fonds.id, "kennzahlen")).map(b => ({ id: b.id, label: b.fonds.name + " · " + b.erstinvestment }))} /></Suspense><RegisterAbschnitt organisationId={o.id} /></> }] : []),
    {
      gruppe: "zusammenarbeit",
      id: "aktivitaeten",
      tab: "aktivitaet",
      unter: "aktivitaeten",
      icon: <ClockIcon />,
      label: t.tabs.aktivitaeten,
      zaehler: aktivitaeten.length,
      inhalt: () => (
        <Abschnitt
          id="aktivitaeten"
          titel={t.aktivitaeten.titel}
          leer={t.aktivitaeten.keine}
          zeilen={aktivitaeten.length}
          aktion={schreiben ? <Button variante="sekundaer" onClick={() => setOffen("aktivitaet")}>{t.aktivitaeten.erfassen}</Button> : undefined}
          mitInhalt
        >
          <AktivitaetenListe aktivitaeten={aktivitaeten} />
        </Abschnitt>
      ),
    },
    { gruppe: "zusammenarbeit", id: "termine", tab: "aktivitaet", unter: "termine", icon: <CalendarCheckIcon />, label: t.tabs.termine, inhalt: () => <NaechsteTermine filter={{ organisationId: o.id }} /> },
    { gruppe: "zusammenarbeit", id: "aufgaben", tab: "aufgaben", icon: <ListChecksIcon />, label: t.crm.tabAufgaben, inhalt: () => <AufgabenAbschnitt bezug={{ organisationId: o.id }} hervorgehoben={hervorgehoben} /> },
    { gruppe: "ablage", id: "dokumente", tab: "dokumente", icon: <FileTextIcon />, label: t.tabs.dokumente, inhalt: () => <DokumenteAbschnitt zielTyp="organisation" zielId={o.id} fondsId={null} /> },
    ...(archiviert ? [] : [{ gruppe: "ablage", id: "verknuepft", tab: "verknuepft", icon: <LinkSimpleIcon />, label: t.crm.tabVerknuepft, inhalt: () => <VerknuepftAbschnitt objekt="organisation" id={o.id} /> }]),
  ];
  // Abschnitte anderer Bereiche (Deals, Beteiligungen, Runden, Dokumente) erscheinen nur mit dem Bereich (`lib/bereiche.ts`).
  const eintraege = useSichtbar("organisation", alle);
  // Die Attribute stehen in einem Abschnitt, keine dauerhafte dritte Spalte; Felder aus dem Kopf stehen dort nicht noch einmal.
  const attribute = weg || archiviert ? null : <Datensatzpanel objekt="organisation" id={o.id} darfSchreiben={schreiben} titel={o.name} doppelt={["art", "sektor", "website"]} />;
  // Ort und weitere Angaben stehen in den Attributen (bearbeitbar), hier nur Art und Sektor.
  const etikett = [aufzaehlung(t.organisationArt, o.art), o.sektor].filter(Boolean).join(" · ");

  // Im Seitenkopf bleiben nur die Schnellaktionen sichtbar; Mail, Zusammenführen, Bearbeiten und Archivieren stehen im Menü „⋯“, damit die
  // Hauptaktion der Position allein steht.
  const aktionen = <Schnellaktionen werte={{ telefon: o.telefon, linkedin: o.linkedin }} name={o.name} />;
  // Archivieren im Menü; mit Beteiligung, Deal oder Zugang erklärt der Dialog, warum es nicht geht.
  const mehr: MenueEintrag[] = [
    ...(o.email ? [{ id: "mail", label: t.crm.mailSchreiben, href: `mailto:${o.email}` }] : []),
    ...(schreiben
      ? [
          { id: "bearbeiten", label: t.organisation.bearbeiten, onClick: () => setOffen("bearbeiten") },
          { id: "zusammenfuehren", label: t.zusammenfuehren.knopf, onClick: () => setOffen("zusammenfuehren") },
          { id: "archivieren", label: t.organisation.archivieren, onClick: () => setOffen("archivieren"), trennerDavor: true },
        ]
      : []),
  ];

  const hinweise = (
    <>
      <NurLesen />
      <ArchiviertHinweis o={o} />
      <KontaktHerkunft herkunft={o.herkunft} />
      {erweiterungsPunkt("datensatzErgaenzung").map((E, i) => (
        <E key={i} objekt="organisation" id={o.id} darfSchreiben={schreiben} />
      ))}
      {weg ? (
        <Hinweis>
          {t.organisation.zusammengefuehrt}{" "}
          <Link {...firmaZiel({ organisationId: o.zusammengefuehrtIn!, art: o.zusammengefuehrtInArt })}>
            {t.organisation.zumBleibenden}
          </Link>
        </Hinweis>
      ) : null}
    </>
  );

  const dialoge = (
    <>
      {offen === "zusammenfuehren" ? (
        <ZusammenfuehrenDialog
          art="organisation"
          id={o.id}
          name={o.name}
          organisationsart={o.art}
          vorschlaege={(dubletten.data ?? []).filter((k) => k.id !== o.id).map((k) => ({ id: k.id, label: k.name, art: k.art, info: [aufzaehlung(t.organisationArt, k.art), k.ort].filter(Boolean).join(" · ") }))}
          onSchliessen={schliessen}
        />
      ) : null}
      {offen === "bearbeiten" ? <OrganisationBearbeitenDialog organisation={o} onSchliessen={schliessen} /> : null}
      {offen === "archivieren" ? <ArchivierenDialog o={o} onSchliessen={schliessen} /> : null}
      {offen === "aktivitaet" ? <AktivitaetDialog organisationId={o.id} personen={o.personen} onSchliessen={schliessen} /> : null}
    </>
  );

  const gepflegt = managedBy ? <Hinweis>{sprache === "de" ? "Wird in " + managedBy + " gepflegt." : "Managed in " + managedBy + "."}</Hinweis> : null;

  return { o, eintraege, attribute, aktionen, mehr, hinweise, dialoge, etikett, gepflegt, weg };
}

function Abschnitt({
  id,
  titel,
  leer,
  zeilen,
  aktion,
  mitInhalt,
  children,
}: {
  id: string;
  titel: string;
  leer: string;
  zeilen: number;
  aktion?: ReactNode;
  /** Die Kinder zeigen den Leerzustand selbst. */
  mitInhalt?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="app-karte">
      <div className="app-karte__kopf">
        <h2 id={`abschnitt-${id}`} className="cw-t-untertitel app-karte__titel">
          {titel}
        </h2>
        {aktion}
      </div>
      {zeilen === 0 && !mitInhalt ? <p className="app-leer-text">{leer}</p> : children}
    </section>
  );
}

/** Lädt die Abschnitte der Organisation und gibt sie an `children` (für Seiten, die sie nur bei Bedarf und erst nachgeladen zeigen). */
export function FirmaLaden({ id, hervorgehoben, children }: { id: string; hervorgehoben?: string | undefined; children: (f: Firmenakte) => ReactNode }) {
  return <>{children(useFirmenakte(id, hervorgehoben))}</>;
}
