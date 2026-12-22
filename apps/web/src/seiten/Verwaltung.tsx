import { FormularDialog } from "../komponenten/FormularDialog";
import { ApiFehler } from "../api/client";
import { lazy, Suspense, useState } from "react";
import { useQueries, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Abschnitt, AddressBookIcon, ArrowsClockwiseIcon, Auswahl, BuildingsIcon, Button, ButtonLink, ChartLineUpIcon, DownloadSimpleIcon, EnvelopeSimpleIcon, Feld, FileTextIcon, Formulargruppe, GearIcon, GlobeSimpleIcon, Hinweis, KeyIcon, Kontrollfeld, LinkSimpleIcon, LockIcon, MonitorIcon, Randnotiz, Seitenkopf, Seitenraster, Status, Tabelle, Tabs, TreeStructureIcon, UsersIcon, formatDatum, type IconKomponente, type MenueEintrag, type TabelleSpalte } from "@carraway/ui";
import { fondsListe, type FondsEintrag } from "../api/abfragen";
import { umgebungAbfrage } from "../api/anmeldung";
import { DOKU_URL, EXPORT_URL } from "../api/import";
import FondsPeriodensperre from "../komponenten/FondsPeriodensperre";
import {
  aufbewahrungAnsicht,
  benutzerListe,
  betriebsstatus,
  fondsRollen,
  useEinladungSenden,
  schluesselListe,
  useBenutzerAendern,
  useBenutzerAnlegen,
  useRolleEntziehen,
  useRolleSetzen,
  useSchluesselWiderrufen,
  useVariantenNachholen,
  legeSchluesselAn,
  schluesselListeEntwerten,
  type Aufbewahrung,
  type BenutzerZeile,
  type RollenZeile,
  type SchluesselZeile,
} from "../api/verwaltung";
import { MailEinrichtungHinweis, Einladungslink } from "../komponenten/MailEinrichtungHinweis";
import { ZugangWahl } from "../komponenten/ZugangWahl";
import { alle, type VerwaltungBereich, type VerwaltungsOrt } from "../erweiterung";
import { useAnmeldeschritt } from "../komponenten/anmeldeschritt";
import { Wechselkurse } from "../komponenten/Wechselkurse";
import { ManagerProfilBereich } from "../komponenten/ManagerProfilBereich";
import { KontaktabgleichVerwaltung } from "../komponenten/KontakteAusPostfach";
import { Seitenpanel } from "@carraway/ui";
import { MailversandBereich } from "../komponenten/MailversandBereich";
import { RichtlinienVerwaltung } from "../komponenten/Bewertungsrichtlinie";
import { KennzahlenBereich } from "../komponenten/KennzahlKatalog";
import { MeldewesenBereich } from "../komponenten/MeldeVerwaltung";
import { PersonenRechtematrix } from "../komponenten/Rechtematrix";
import { useRechteVorschau } from "../komponenten/RechteVorschau";
import { stufeAnApi } from "../api/abbildung-verwaltung";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { useFormular } from "../komponenten/formular";
import { feldText } from "../i18n/fehler";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { MINDESTLAENGE_PASSWORT } from "../lib/passwort";
import { BereichsLeiste } from "../komponenten/BereichsLeiste";
import { ROLLEN, useRechte } from "../lib/rechte";
import { formatZeitpunkt } from "../lib/zeit";

const route = getRouteApi("/administration");

/** Rollen, Nutzergruppen und Fondszugriff: eigenes Paket, geladen erst beim Öffnen des Eintrags. */
const RechteVerwaltung = lazy(() => import("../komponenten/RechteVerwaltung"));

const DataProviderSettings = lazy(() => import("../komponenten/DataProviderSettings"));
const CrmIntegrationen = lazy(() => import("../komponenten/CrmIntegrationen"));
const MarkenVerwaltung = lazy(() => import("../marke/MarkenVerwaltung"));

export const BEREICHE = ["benutzer", "rollen", "rechte", "schluessel", "sperre", "kennzahlen", "meldewesen", "profil", "kurse", "kontaktabgleich", "integrationen", "datenanbieter", "daten", "betrieb", "mail", "marke"] as const;
export type Bereich = (typeof BEREICHE)[number];

/** Jeder Ort öffnet seinen ersten verfügbaren Reiter. Die Adressen referenzieren weiterhin die einzelnen Bereiche. */
const ORTE: readonly { id: VerwaltungsOrt; icon: IconKomponente; bereiche: readonly Bereich[] }[] = [
  { id: "benutzerrechte", icon: UsersIcon, bereiche: ["benutzer", "rechte", "rollen"] },
  { id: "zugangswege", icon: KeyIcon, bereiche: ["schluessel"] },
  { id: "anmeldung", icon: EnvelopeSimpleIcon, bereiche: ["mail"] },
  { id: "kennzahlen", icon: ChartLineUpIcon, bereiche: ["kennzahlen", "meldewesen", "kurse"] },
  { id: "kontakte", icon: AddressBookIcon, bereiche: ["kontaktabgleich", "integrationen", "datenanbieter"] },
  { id: "stammdaten", icon: BuildingsIcon, bereiche: ["profil", "marke"] },
  { id: "betrieb", icon: GearIcon, bereiche: ["sperre", "daten", "betrieb"] },
];
const BEREICH_ICON: Record<Bereich, IconKomponente> = {
  benutzer: UsersIcon, rechte: TreeStructureIcon, rollen: LockIcon, schluessel: KeyIcon,
  mail: EnvelopeSimpleIcon, kennzahlen: ChartLineUpIcon, meldewesen: FileTextIcon,
  kurse: ArrowsClockwiseIcon, kontaktabgleich: AddressBookIcon, integrationen: LinkSimpleIcon,
  datenanbieter: GlobeSimpleIcon, profil: BuildingsIcon, sperre: LockIcon,
  daten: DownloadSimpleIcon, betrieb: MonitorIcon, marke: MonitorIcon,
};
const ORT_DER_GRUPPE: Record<VerwaltungBereich["gruppe"], VerwaltungsOrt> = {
  zugaenge: "zugangswege", vorgaben: "kontakte", betrieb: "betrieb",
};

function orteMitErweiterungen(zusatz: VerwaltungBereich[]) {
  const orte = ORTE.map((o) => ({ ...o, bereiche: [...o.bereiche] as string[] }));
  for (const z of zusatz) {
    const ortId = z.ort ?? orte.find((o) => o.bereiche.includes(z.nach))?.id ?? ORT_DER_GRUPPE[z.gruppe];
    const { bereiche } = orte.find((o) => o.id === ortId)!;
    const nach = bereiche.indexOf(z.nach);
    bereiche.splice(nach < 0 ? bereiche.length : nach + 1, 0, z.id);
  }
  return orte;
}

/** Verwaltung für globale Verwalter: Benutzer, Rollen je Fonds, API-Schlüssel und Periodensperre. Die API prüft jede Anfrage selbst. */
export function VerwaltungSeite() {
  const t = useT();
  const v = t.verwaltung;
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  const zusatz = alle("verwaltungBereiche");
  const mitBedingung = zusatz.filter((z) => z.sichtbar);
  const bedingungen = useQueries({ queries: mitBedingung.map((z) => ({ queryKey: [...z.sichtbar!.schluessel], queryFn: z.sichtbar!.pruefe, staleTime: 60_000 })) });
  const verborgen = new Set(mitBedingung.filter((_, i) => bedingungen[i]?.data !== true).map((z) => z.id));
  const orte = orteMitErweiterungen(zusatz).map((o) => ({ ...o, bereiche: o.bereiche.filter((id) => !verborgen.has(id)) }));
  const erster = ORTE[0]!.bereiche[0]!;
  const tab = suche.tab ?? erster;
  const aktiv = orte.find((o) => o.bereiche.includes(tab));
  const aktiverBereich = aktiv ? tab : erster;
  const { ich } = useRechte();
  if (!ich?.globalVerwalter) return null;
  const inhalte: Record<Bereich, () => React.ReactNode> = {
    benutzer: () => <BenutzerBereich selbstId={ich.id} />,
    rollen: () => <RollenBereich />,
    rechte: () => (
      <Suspense fallback={<div aria-busy="true" />}>
        <RechteVerwaltung />
      </Suspense>
    ),
    schluessel: () => <SchluesselBereich />,
    sperre: () => <SperreBereich />,
    kennzahlen: () => <><KennzahlenBereich /><RichtlinienVerwaltung /></>,
    meldewesen: () => <MeldewesenBereich />,
    profil: () => <ManagerProfilBereich />,
    marke: () => <Suspense fallback={<div aria-busy="true" />}><MarkenVerwaltung /></Suspense>,
    kurse: () => <Wechselkurse />,
    kontaktabgleich: () => <KontaktabgleichVerwaltung />,
    datenanbieter: () => <Suspense fallback={null}><DataProviderSettings /></Suspense>,
    integrationen: () => <Suspense fallback={<div aria-busy="true" />}><CrmIntegrationen /></Suspense>,
    daten: () => <DatenBereich />,
    betrieb: () => <BetriebBereich />,
    mail: () => (
      <Suspense fallback={<div aria-busy="true" />}>
        <MailversandBereich />
      </Suspense>
    ),
  };
  const ziel = (bereich: string) => ({ to: "/administration" as const, search: { tab: bereich === erster ? undefined : bereich } });
  const reiter = (bereich: string) => {
    const z = zusatz.find((x) => x.id === bereich);
    if (z) {
      const label = z.label(t);
      return { id: bereich, label, icon: z.icon ?? FileTextIcon, inhalt: () => <Seitenraster>{z.inhalt()}</Seitenraster> };
    }
    const k = bereich as Bereich;
    const label = v.reiter[k];
    return {
      id: bereich,
      label,
      icon: BEREICH_ICON[k],
      inhalt: () => <Seitenraster>{inhalte[k]()}</Seitenraster>,
    };
  };
  // Seitentitel und Kopf der Bereichsleiste nennen den aktiven Ort.
  const seitentitel = v.orte[aktiv?.id ?? ORTE[0]!.id];
  return (
    <div className="app-seite">
      <Seitenkopf meta={v.etikett} titel={seitentitel} />
      <BereichsLeiste
        aria-label={v.bereiche}
        aktiv={aktiv?.id ?? ORTE[0]!.id}
        zurueck={{ label: t.nav.zurueck, ziel: { to: "/funds", search: {} } }}
        kopf={{ titel: seitentitel, untertitel: v.etikett }}
        pfad={[{ label: t.konto.beschriftung }, { label: t.nav.verwaltung, ziel: { to: "/administration", search: {} } }]}
        gruppen={[{
          id: "verwaltung",
          eintraege: orte.filter((o) => o.bereiche.length > 0).map(({ id, icon: Icon, bereiche }) => {
            const label = v.orte[id];
            const tabs = bereiche.map(reiter);
            return {
              id,
              label,
              icon: <Icon />,
              ziel: ziel(bereiche[0]!),
              reiter: tabs.length > 1 ? tabs.map((r) => ({ id: r.id, label: r.label, ziel: ziel(r.id) })) : undefined,
              inhalt: () => tabs.length === 1 ? tabs[0]!.inhalt() : (
                <Tabs key={id} fest aria-label={label} aktiv={aktiverBereich} onWechsel={(b) => void navigate(ziel(b))} tabs={tabs} />
              ),
            };
          }),
        }]}
      />
    </div>
  );
}

// Benutzer ---------------------------------------------------------------------------------------------------------

function BenutzerBereich({ selbstId }: { selbstId: string }) {
  const t = useT();
  const v = t.verwaltung.benutzer;
  const { data, isPending, error } = useQuery(benutzerListe());
  const aendern = useBenutzerAendern();
  const vorschau = useRechteVorschau(aendern.error, aendern.isPending);
  const einladen = useEinladungSenden();
  const sprache = useSprache();
  const [neu, setNeu] = useState(false);
  const [angelegt, setAngelegt] = useState<{ name: string; einladung: boolean } | null>(null);
  const [erneut, setErneut] = useState<string | null>(null);
  const [neuerLink, setNeuerLink] = useState("");
  const { data: umgebung } = useQuery(umgebungAbfrage());
  // Ohne Mailversand für Einladungen erzeugt der Knopf einen neuen Link zum Kopieren statt einer Mail (kein 409 mehr).
  const einladungsmail = Boolean(umgebung?.anmeldung.einladungsmail);
  const zeitpunkt = (iso: string) => new Date(iso).toLocaleString(sprache === "en" ? "en-GB" : "de-DE", { dateStyle: "short", timeStyle: "short" });
  // Technische Benutzer (je API-Schlüssel einer) gehören zur Schlüsselverwaltung.
  const personen = (data ?? []).filter((b) => !b.technisch);
  const [rechtePerson, setRechtePerson] = useState<BenutzerZeile | null>(null);

  const spalten: TabelleSpalte<BenutzerZeile>[] = [
    { schluessel: "name", kopf: v.spalten.name, zelle: (b) => <span className="app-zellstapel">{b.name}<span className="app-leer-text">{b.email}</span></span> },
    { schluessel: "status", kopf: v.spalten.status, zelle: (b) => <Status variante={b.aktiv ? "freigegeben" : "fehlt"}>{b.aktiv ? v.aktiv : v.gesperrt}</Status> },
    { schluessel: "verwalter", kopf: v.spalten.verwalter, zelle: (b) => (b.globalVerwalter ? v.ja : v.nein) },
    {
      schluessel: "zweiFaktor",
      kopf: v.spalten.zweiFaktor,
      zelle: (b) => (
        <span className="app-zusammenhang app-zusammenhang--stapel">
          {b.zweiFaktorAktiv ? v.zweiFaktorAktiv : v.zweiFaktorFehlt}
          {b.einladungOffen ? (
            b.einladungBis && new Date(b.einladungBis).getTime() < Date.now()
              ? <Status variante="fehlt">{t.verwaltung.einladung.abgelaufen(zeitpunkt(b.einladungBis))}</Status>
              : <Status variante="pruefung">{b.einladungBis ? t.verwaltung.einladung.offenBis(zeitpunkt(b.einladungBis)) : t.verwaltung.einladung.offen}</Status>
          ) : b.passwortAendern ? <Status variante="pruefung">{v.startpasswort}</Status> : null}
        </span>
      ),
    },
  ];

  // Die Aktionen liegen im Zeilenmenü am Zeilenende: Die Tabelle bleibt schmal und der Einladungsstatus wird nicht abgeschnitten.
  const aktionen = (b: BenutzerZeile): MenueEintrag[] => {
    const selbst = b.id === selbstId;
    return [
      ...(b.einladungOffen && b.aktiv
        ? [{
            id: "einladung",
            label: einladungsmail ? t.verwaltung.einladung.erneut : t.verwaltung.einladung.neuerLink,
            deaktiviert: einladen.isPending,
            onClick: () => einladen.mutate({ id: b.id, sprache, link: !einladungsmail }, {
              onSuccess: (antwort) => (antwort?.link ? setNeuerLink(antwort.link) : setErneut(b.name)),
            }),
          }]
        : []),
      { id: "wirksame-rechte", label: t.verwaltung.wirksam.titel, onClick: () => setRechtePerson(b) },
      { id: "sperre", label: b.aktiv ? v.sperren : v.entsperren, deaktiviert: aendern.isPending || selbst, onClick: () => aendern.mutate({ id: b.id, json: { aktiv: !b.aktiv } }) },
      { id: "verwalter", label: b.globalVerwalter ? v.verwaltungEntziehen : v.zumVerwalter, deaktiviert: aendern.isPending || selbst, onClick: () => {
        const enabled = !b.globalVerwalter;
        vorschau.pruefen({ eingabe: { change: "globalAdmin", userId: b.id, enabled }, hinweis: `${b.name} · ${enabled ? v.zumVerwalter : v.verwaltungEntziehen}`, speichern: (fertig) => aendern.mutate({ id: b.id, json: { globalVerwalter: enabled } }, { onSuccess: fertig }) });
      } },
    ];
  };

  return (
    <Abschnitt titel={v.titel} rand={<Randnotiz>{v.einleitung}</Randnotiz>} aktionen={<Button onClick={() => setNeu(true)}>{v.anlegen}</Button>}>
      {angelegt ? <Hinweis titel={v.angelegtTitel}>{angelegt.einladung ? t.verwaltung.einladung.angelegtText(angelegt.name) : v.angelegtText(angelegt.name)}</Hinweis> : null}
      {erneut ? <Hinweis>{t.verwaltung.einladung.erneutGesendet(erneut)}</Hinweis> : null}
      {einladen.error instanceof ApiFehler && einladen.error.code === "mail_not_configured" && <MailEinrichtungHinweis />}
      <FehlerHinweis fehler={error ?? aendern.error ?? einladen.error} />
      {isPending ? <p className="app-leer-text">{t.gemeinsam.laedt}</p> : null}
      {data ? <Tabelle karten beschriftung={v.titel} spalten={spalten} zeilen={personen} zeilenSchluessel={(b) => b.id} aktionen={aktionen} aktionenName={(b) => v.aktionenFuer(b.name)} /> : null}
      <p className="app-leer-text">{v.selbstHinweis}</p>
      {vorschau.element}
      {rechtePerson ? <PersonenRechtematrix person={rechtePerson} schliessen={() => setRechtePerson(null)} /> : null}
      {/* Der Link steht nur in diesem Panel und verschwindet mit ihm; er wird nicht gespeichert. */}
      {neuerLink ? <Einladungslink link={neuerLink} onSchliessen={() => setNeuerLink("")} /> : null}
      {neu ? (
        <BenutzerDialog
          onSchliessen={() => setNeu(false)}
          onAngelegt={(name, einladung) => {
            setAngelegt({ name, einladung });
            setErneut(null);
            setNeu(false);
          }}
        />
      ) : null}
    </Abschnitt>
  );
}

function BenutzerDialog({ onSchliessen, onAngelegt }: { onSchliessen: () => void; onAngelegt: (name: string, einladung: boolean) => void }) {
  const t = useT();
  const f = t.verwaltung.benutzer.form;
  const sprache = useSprache();
  const { data: umgebung } = useQuery(umgebungAbfrage());
  const mailMoeglich = Boolean(umgebung?.anmeldung.einladungsmail);
  const [zugang, setZugang] = useState<"passwort" | "einladung">("passwort");
  const einladung = zugang === "einladung";
  const [link, setLink] = useState("");
  const anlegen = useBenutzerAnlegen();
  const { werte, feld, setWerte } = useFormular({ name: "", email: "", passwort: "", globalVerwalter: "nein" });
  const zuKurz = !einladung && werte.passwort.length < MINDESTLAENGE_PASSWORT;
  const [versucht, setVersucht] = useState(false);
  const fehler = (name: string) => feldText(t, anlegen.error, name);
  if (link) return <Einladungslink link={link} onSchliessen={onSchliessen} />;
  return (
    <FormularDialog titel={f.titel} onSchliessen={onSchliessen} speichern={f.anlegen} laeuft={anlegen.isPending}
      onSubmit={(e) => {
          e.preventDefault();
          setVersucht(true);
          if (zuKurz) return;
          anlegen.mutate(
            einladung
              ? { ...(!mailMoeglich && { delivery: "link" as const }), name: werte.name.trim(), email: werte.email.trim(), globalVerwalter: werte.globalVerwalter === "ja", sprache }
              : { name: werte.name.trim(), email: werte.email.trim(), passwort: werte.passwort, globalVerwalter: werte.globalVerwalter === "ja" },
            {
              onSuccess: (neu) => {
                // Das Startpasswort steht nur hier im Formular und wird nach dem Anlegen verworfen.
                setWerte((alt) => ({ ...alt, passwort: "" }));
                if (neu.link) setLink(neu.link);
                else onAngelegt(neu.name, einladung);
              },
            },
          );
        }}
    >
      <p className="app-leer-text">{f.beschreibung}</p>
      <FehlerHinweis fehler={anlegen.error} bekannt={["name", "email", "password", "globalAdmin"]} />
      <Feld label={f.name} {...feld("name")} fehler={fehler("name")} />
      <Feld label={f.email} type="email" {...feld("email")} fehler={fehler("email")} />
      {umgebung && !mailMoeglich && <MailEinrichtungHinweis />}
      <ZugangWahl wert={zugang} onWahl={setZugang} mail={mailMoeglich} />
      {einladung ? null : (
        <Feld zugang
          label={f.passwort}
          type="password"
          autoComplete="new-password"
          hilfe={f.passwortHilfe(MINDESTLAENGE_PASSWORT)}
          {...feld("passwort")}
          fehler={versucht && zuKurz ? t.passwort.zuKurz(MINDESTLAENGE_PASSWORT) : fehler("password")}
        />
      )}
      <label className="app-haken">
        <Kontrollfeld checked={werte.globalVerwalter === "ja"} onChange={(e) => setWerte((alt) => ({ ...alt, globalVerwalter: e.target.checked ? "ja" : "nein" }))} />
        <span>{f.globalVerwalter}</span>
      </label>
    </FormularDialog>
  );
}

// Rollen -----------------------------------------------------------------------------------------------------------

/** Wahl des Fonds für die Bereiche Rollen und Periodensperre. */
function FondsWahl({ fonds, wert, onWahl }: { fonds: FondsEintrag[]; wert: string; onWahl: (id: string) => void }) {
  const t = useT();
  return (
    <Auswahl label={t.verwaltung.fonds} value={wert} onChange={(e) => onWahl(e.target.value)}>
      {fonds.map((f) => (
        <option key={f.id} value={f.id}>
          {f.name}
        </option>
      ))}
    </Auswahl>
  );
}

function RollenBereich() {
  const t = useT();
  const { data: fonds } = useSuspenseQuery(fondsListe());
  const [gewaehlt, setGewaehlt] = useState(fonds[0]?.id ?? "");
  if (fonds.length === 0) return <p className="app-leer-text">{t.platzhalter.fondsAnlegen} <Link to="/funds" search={{}}>{t.nav.fonds}</Link></p>;
  return (
    <Abschnitt titel={t.verwaltung.rollen.titel} rand={<Randnotiz>{t.verwaltung.rollen.einleitung}</Randnotiz>}>
      <FondsWahl fonds={fonds} wert={gewaehlt} onWahl={setGewaehlt} />
      <RollenFuerFonds key={gewaehlt} fondsId={gewaehlt} />
    </Abschnitt>
  );
}

function RollenFuerFonds({ fondsId }: { fondsId: string }) {
  const t = useT();
  const v = t.verwaltung.rollen;
  const { data, isPending, error } = useQuery(fondsRollen(fondsId));
  const { data: personen } = useQuery(benutzerListe());
  const setzen = useRolleSetzen(fondsId);
  const entziehen = useRolleEntziehen(fondsId);
  const vorschau = useRechteVorschau(setzen.error ?? entziehen.error, setzen.isPending || entziehen.isPending);
  const [person, setPerson] = useState("");
  const [rolle, setRolle] = useState<(typeof ROLLEN)[number]>("betrachter");
  const waehlbar = (personen ?? []).filter((b) => !b.technisch && b.aktiv);

  const pruefeZuweisung = (benutzerId: string, stufe: (typeof ROLLEN)[number], formular = false) => vorschau.pruefen({
    eingabe: { change: "setFundRole", fundId: fondsId, userId: benutzerId, role: stufeAnApi(stufe) },
    speichern: (fertig) => setzen.mutate({ benutzerId, rolle: stufe }, { onSuccess: () => { fertig(); if (formular) setPerson(""); } }),
  });

  const spalten: TabelleSpalte<RollenZeile>[] = [
    { schluessel: "name", kopf: v.spalten.name, zelle: (r) => r.name },
    { schluessel: "email", kopf: v.spalten.email, zelle: (r) => r.email },
    {
      schluessel: "rolle",
      kopf: v.spalten.rolle,
      zelle: (r) => (
        <Auswahl kompakt
          label={v.rolleFuer(r.name)} labelVersteckt
          value={r.rolle}
          disabled={setzen.isPending}
          onChange={(e) => pruefeZuweisung(r.benutzerId, e.target.value as (typeof ROLLEN)[number])}
        >
          {ROLLEN.map((x) => (
            <option key={x} value={x}>
              {aufzaehlung(t.rolle, x)}
            </option>
          ))}
        </Auswahl>
      ),
    },
    {
      schluessel: "aktion",
      kopf: <span className="cw-nur-lesen">{v.spalten.aktion}</span>,
      zelle: (r) => (
        <Button variante="gefahr" beschaeftigt={entziehen.isPending} aria-label={v.entziehenFuer(r.name)} onClick={() => vorschau.pruefen({ eingabe: { change: "removeFundRole", fundId: fondsId, userId: r.benutzerId }, hinweis: v.entziehenFuer(r.name), speichern: (fertig) => entziehen.mutate(r.benutzerId, { onSuccess: fertig }), gefahr: true })}>
          {v.entziehen}
        </Button>
      ),
    },
  ];

  return (
    <>
      <FehlerHinweis fehler={error ?? setzen.error ?? entziehen.error} />
      {vorschau.element}
      {isPending ? <p className="app-leer-text">{t.gemeinsam.laedt}</p> : null}
      {data && data.length === 0 ? <p className="app-leer-text">{v.keine}</p> : null}
      {data && data.length > 0 ? <Tabelle beschriftung={v.tabelle} spalten={spalten} zeilen={data} zeilenSchluessel={(r) => r.benutzerId} /> : null}
      <p className="app-leer-text">{v.globaleHinweis}</p>
      <form
        className="cw-formularstapel"
        aria-label={v.zuweisen}
        onSubmit={(e) => {
          e.preventDefault();
          if (person) pruefeZuweisung(person, rolle, true);
        }}
      >
        <div className="cw-formularraster">
          <Auswahl label={v.person} value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">{v.personWaehlen}</option>
            {waehlbar.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.email})
              </option>
            ))}
          </Auswahl>
          <Auswahl label={v.spalten.rolle} value={rolle} onChange={(e) => setRolle(e.target.value as (typeof ROLLEN)[number])}>
            {ROLLEN.map((x) => (
              <option key={x} value={x}>
                {aufzaehlung(t.rolle, x)}
              </option>
            ))}
          </Auswahl>
        </div>
        <div className="cw-formularaktionen">
          <Button type="submit" beschaeftigt={setzen.isPending} disabled={person === ""}>
            {v.zuweisen}
          </Button>
        </div>
      </form>
    </>
  );
}

// API-Schlüssel ----------------------------------------------------------------------------------------------------

function SchluesselBereich() {
  const t = useT();
  const sprache = useSprache();
  const v = t.verwaltung.schluessel;
  const { data: fonds } = useSuspenseQuery(fondsListe());
  const { data, isPending, error } = useQuery(schluesselListe());
  const widerrufen = useSchluesselWiderrufen();
  const [neu, setNeu] = useState(false);
  const [sicher, setSicher] = useState<string | null>(null);
  const fondsName = (id: string) => fonds.find((f) => f.id === id)?.name ?? id;

  const spalten: TabelleSpalte<SchluesselZeile>[] = [
    { schluessel: "name", kopf: v.spalten.name, zelle: (s) => s.name },
    { schluessel: "vorschau", kopf: v.spalten.vorschau, zelle: (s) => <code className="app-code">{s.vorschau}…</code> },
    {
      schluessel: "scopes",
      kopf: v.spalten.rechte,
      zelle: (s) => (
        <ul className="app-kapital-liste">
          {s.scopes.map((x) => (
            <li key={`${x.fondsId}-${x.recht}`}>{`${fondsName(x.fondsId)}: ${aufzaehlung(v.recht, x.recht)}`}</li>
          ))}
          {s.mcpUmfang === "schreiben" ? <li>{v.mcpSchreibenAn}</li> : null}
        </ul>
      ),
    },
    { schluessel: "ablauf", kopf: v.spalten.ablauf, zelle: (s) => formatDatum(s.ablauf.slice(0, 10), sprache) },
    { schluessel: "genutzt", kopf: v.spalten.genutzt, zelle: (s) => (s.zuletztGenutzt ? formatZeitpunkt(s.zuletztGenutzt, sprache) : t.gemeinsam.keinWert) },
    {
      schluessel: "status",
      kopf: v.spalten.status,
      zelle: (s) => <Status variante={s.status === "aktiv" ? "freigegeben" : "fehlt"}>{aufzaehlung(v.status, s.status)}</Status>,
    },
    {
      schluessel: "aktion",
      kopf: <span className="cw-nur-lesen">{v.spalten.aktion}</span>,
      zelle: (s) =>
        s.status === "aktiv" ? (
          sicher === s.id ? (
            <span className="app-knoepfe">
              <Button variante="gefahr" beschaeftigt={widerrufen.isPending} aria-label={v.endgueltigFuer(s.name)} onClick={() => widerrufen.mutate(s.id, { onSettled: () => setSicher(null) })}>
                {v.endgueltig}
              </Button>
              <Button variante="ruhig" onClick={() => setSicher(null)}>
                {v.abbrechen}
              </Button>
            </span>
          ) : (
            <Button variante="sekundaer" aria-label={v.widerrufenFuer(s.name)} onClick={() => setSicher(s.id)}>
              {v.widerrufen}
            </Button>
          )
        ) : null,
    },
  ];

  return (
    <Abschnitt titel={v.titel} rand={<Randnotiz>{v.einleitung}</Randnotiz>} aktionen={<Button onClick={() => setNeu(true)}>{v.anlegen}</Button>}>
      <FehlerHinweis fehler={error ?? widerrufen.error} />
      {isPending ? <p className="app-leer-text">{t.gemeinsam.laedt}</p> : null}
      {data && data.length === 0 ? <p className="app-leer-text">{v.keine}</p> : null}
      {data && data.length > 0 ? <Tabelle beschriftung={v.titel} spalten={spalten} zeilen={data} zeilenSchluessel={(s) => s.id} /> : null}
      <div className="app-gruppe">
        <h3 className="app-gruppen-titel">{v.api.titel}</h3>
        <p className="app-leer-text">{v.api.text}</p>
        <p>
          {v.api.basis}: <code className="app-code">{`${window.location.origin}/api/v1`}</code>
        </p>
        <div className="app-aktionen__knoepfe">
          <ButtonLink variante="sekundaer" href={DOKU_URL} target="_blank" rel="noopener noreferrer">
            {v.api.doku}
          </ButtonLink>
          <ButtonLink variante="sekundaer" href="/api/v1/openapi.json" target="_blank" rel="noopener noreferrer">
            {v.api.spec}
          </ButtonLink>
        </div>
      </div>
      {neu ? <SchluesselDialog fonds={fonds} onSchliessen={() => setNeu(false)} /> : null}
    </Abschnitt>
  );
}

const LAUFZEITEN = [30, 90, 180, 365] as const;
const TAG_MS = 24 * 60 * 60 * 1000;

/** Legt einen Schlüssel an. Danach zeigt derselbe Dialog den Klartext genau einmal; er liegt nur im Zustand dieser Komponente. */
function SchluesselDialog({ fonds, onSchliessen }: { fonds: FondsEintrag[]; onSchliessen: () => void }) {
  const t = useT();
  const f = t.verwaltung.schluessel.form;
  const qc = useQueryClient();
  const anlegen = useAnmeldeschritt();
  const [name, setName] = useState("");
  const [laufzeit, setLaufzeit] = useState<number>(90);
  const [rechte, setRechte] = useState<Record<string, "" | "lesen" | "schreiben">>({});
  const [mcpUmfang, setMcpUmfang] = useState<"lesen" | "schreiben">("lesen");
  const { data: umgebung } = useQuery(umgebungAbfrage());
  const mcpAn = umgebung?.module.includes("mcp") ?? false;
  const [klartext, setKlartext] = useState<string | null>(null);
  const [kopiert, setKopiert] = useState<boolean | null>(null);
  const [versucht, setVersucht] = useState(false);
  const scopes = Object.entries(rechte).flatMap(([fondsId, recht]) => (recht ? [{ fondsId, recht }] : []));
  const mcpBrauchtSchreibrecht = mcpAn && mcpUmfang === "schreiben" && !scopes.some((s) => s.recht === "schreiben");

  async function kopieren(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setKopiert(true);
    } catch {
      setKopiert(false);
    }
  }

  if (klartext) {
    return (
      <Seitenpanel titel={f.erzeugtTitel} onSchliessen={onSchliessen}>
        <h2 className="cw-t-untertitel">{f.erzeugtTitel}</h2>
        <Hinweis titel={f.einmalig}>{f.einmaligText}</Hinweis>
        <p>
          <code className="app-code app-schluessel" aria-label={f.schluessel}>
            {klartext}
          </code>
        </p>
        <div className="app-aktionen__knoepfe">
          <Button onClick={() => void kopieren(klartext)}>{f.kopieren}</Button>
          <span role="status" className="app-leer-text">
            {kopiert === true ? f.kopiert : kopiert === false ? t.zweiFaktor.kopierenFehlt : ""}
          </span>
        </div>
      </Seitenpanel>
    );
  }

  return (
    <Seitenpanel titel={f.titel} onSchliessen={onSchliessen} hauptaktion={<Button type="submit" form="panel-verwaltung-1" beschaeftigt={anlegen.laeuft}>{f.anlegen}</Button>}>
      <h2 className="cw-t-untertitel">{f.titel}</h2>
      <p className="app-leer-text">{f.beschreibung}</p>
      <form id="panel-verwaltung-1"
        className="cw-formularstapel"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setVersucht(true);
          if (name.trim() === "" || scopes.length === 0 || mcpBrauchtSchreibrecht) return;
          void anlegen.ausfuehren(async () => {
            const antwort = await legeSchluesselAn({ name: name.trim(), scopes, ...(mcpAn && { mcpUmfang }), ablauf: new Date(Date.now() + (laufzeit - 1) * TAG_MS).toISOString() });
            setKlartext(antwort.schluessel);
            await schluesselListeEntwerten(qc);
          });
        }}
      >
        <FehlerHinweis fehler={anlegen.fehler} bekannt={["name", "scopes", "expiresAt", "mcpScope"]} />
        <Feld label={f.name} hilfe={f.nameHilfe} value={name} onChange={(e) => setName(e.target.value)} fehler={versucht && name.trim() === "" ? f.nameFehlt : feldText(t, anlegen.fehler, "name")} />
        <Auswahl label={f.laufzeit} value={String(laufzeit)} onChange={(e) => setLaufzeit(Number(e.target.value))} fehler={feldText(t, anlegen.fehler, "expiresAt")}>
          {LAUFZEITEN.map((tage) => (
            <option key={tage} value={tage}>
              {f.tage(tage)}
            </option>
          ))}
        </Auswahl>
        <Formulargruppe className="app-gruppe">
          <legend className="cw-t-beschriftung">{f.rechte}</legend>
          {fonds.map((x) => (
            <Auswahl
              key={x.id}
              label={x.name}
              value={rechte[x.id] ?? ""}
              onChange={(e) => setRechte((alt) => ({ ...alt, [x.id]: e.target.value as "" | "lesen" | "schreiben" }))}
            >
              <option value="">{f.keinZugriff}</option>
              <option value="lesen">{t.verwaltung.schluessel.recht.lesen}</option>
              <option value="schreiben">{t.verwaltung.schluessel.recht.schreiben}</option>
            </Auswahl>
          ))}
          {versucht && scopes.length === 0 ? <p className="app-leer-text">{f.rechteFehlen}</p> : <p className="app-leer-text">{f.rechteHilfe}</p>}
        </Formulargruppe>
        {mcpAn ? (
          <Auswahl
            label={f.mcp}
            hilfe={f.mcpHilfe}
            value={mcpUmfang}
            onChange={(e) => setMcpUmfang(e.target.value as "lesen" | "schreiben")}
            fehler={versucht && mcpBrauchtSchreibrecht ? f.mcpBrauchtSchreibrecht : feldText(t, anlegen.fehler, "mcpScope")}
          >
            <option value="lesen">{f.mcpLesen}</option>
            <option value="schreiben">{f.mcpSchreiben}</option>
          </Auswahl>
        ) : null}
      </form>
    </Seitenpanel>
  );
}

// Export und API ---------------------------------------------------------------------------------------------------

/** Gelöschte Dokumente, deren Datei noch in der Ablage liegt, mit dem Datum, ab dem der Worker sie entfernt. */
function AufbewahrungAbschnitt() {
  const t = useT();
  const a = t.datenuebernahme.aufbewahrung;
  const sprache = useSprache();
  const { data, isPending, error } = useQuery(aufbewahrungAnsicht());
  const spalten: TabelleSpalte<Aufbewahrung["daten"][number]>[] = [
    { schluessel: "dokument", kopf: a.spalten.dokument, zelle: (z) => z.dateiname },
    { schluessel: "geloescht", kopf: a.spalten.geloescht, zelle: (z) => formatDatum(z.geloeschtAm.slice(0, 10), sprache) },
    { schluessel: "entferntAb", kopf: a.spalten.entferntAb, zelle: (z) => formatDatum(z.entferntAb.slice(0, 10), sprache) },
    {
      schluessel: "stand",
      kopf: a.spalten.stand,
      zelle: (z) => (z.haltegrund ? aufzaehlung(a.haltegrund, z.haltegrund) : z.faellig ? a.stand.faellig : a.stand.wartet),
    },
  ];
  return (
    <Abschnitt titel={a.titel} rand={data ? <Randnotiz>{a.text(data.aufbewahrungTage)}</Randnotiz> : undefined}>
      <FehlerHinweis fehler={error} />
      {isPending ? <p className="app-leer-text">{t.gemeinsam.laedt}</p> : null}
      {data && data.daten.length === 0 ? <p className="app-leer-text">{a.keine}</p> : null}
      {data && data.daten.length > 0 ? <Tabelle beschriftung={a.tabelle} spalten={spalten} zeilen={data.daten} zeilenSchluessel={(z) => z.id} /> : null}
      {data && data.endgueltigGeloescht > 0 ? <p className="app-leer-text">{a.endgueltig(data.endgueltigGeloescht)}</p> : null}
    </Abschnitt>
  );
}

/** Fassungen je Investor für früher freigegebene LP-Berichte nachholen (Aktion für globale Verwalter). */
function VariantenAbschnitt() {
  const t = useT();
  const x = t.datenuebernahme.varianten;
  const nachholen = useVariantenNachholen();
  const e = nachholen.data;
  return (
    <Abschnitt titel={x.titel} rand={<Randnotiz>{x.text}</Randnotiz>}>
      <FehlerHinweis fehler={nachholen.error} />
      <div>
        <Button variante="sekundaer" beschaeftigt={nachholen.isPending} onClick={() => nachholen.mutate()}>
          {nachholen.isPending ? x.laeuft : x.knopf}
        </Button>
      </div>
      {e ? (
        <div aria-live="polite">
          <p className="app-leer-text">{x.ergebnis(e.geprueft, e.angelegt.length)}</p>
          {e.uebersprungen.length > 0 ? (
            <ul className="app-liste">
              {e.uebersprungen.map((u) => (
                <li key={u.berichtId}>{x.uebersprungen(aufzaehlung(x.gruende, u.grund), u.berichtId)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Abschnitt>
  );
}

function DatenBereich() {
  const t = useT();
  const d = t.datenuebernahme;
  return (
    <>
      <Abschnitt titel={d.export.titel} rand={<Randnotiz>{d.export.text}</Randnotiz>}>
      <div className="cw-formularstapel">
        <div className="app-gruppe">
          <span className="cw-t-beschriftung">{d.export.enthaelt}</span>
          <ul className="app-liste">
            {d.export.enthaeltListe.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div className="app-gruppe">
          <span className="cw-t-beschriftung">{d.export.ausgeschlossen}</span>
          <ul className="app-liste">
            {d.export.ausgeschlossenListe.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <Hinweis>{d.export.protokolliert}</Hinweis>
        <p className="app-leer-text">{d.export.knopfHinweis}</p>
        <div className="cw-formularaktionen">
          <ButtonLink href={EXPORT_URL} download>
            {d.export.knopf}
          </ButtonLink>
        </div>
      </div>
      </Abschnitt>

      <AufbewahrungAbschnitt />

      <VariantenAbschnitt />

      <Abschnitt titel={d.api.titel} rand={<Randnotiz>{d.api.text}</Randnotiz>}>
      <div className="app-aktionen__knoepfe">
        <ButtonLink variante="sekundaer" href={DOKU_URL} target="_blank" rel="noopener noreferrer">
          {d.api.doku}
        </ButtonLink>
        <ButtonLink variante="sekundaer" href="/api/v1/openapi.json" target="_blank" rel="noopener noreferrer">
          {d.api.spec}
        </ButtonLink>
      </div>
      <div className="app-gruppe">
        <span className="cw-t-beschriftung">{d.api.hilfeTitel}</span>
        <ul className="app-liste">
          {d.api.hilfe.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
      </Abschnitt>
    </>
  );
}

// Betrieb ----------------------------------------------------------------------------------------------------------

type Zustand = "ok" | "warnung" | "fehler";
const STATUS_VARIANTE = { ok: "freigegeben", warnung: "pruefung", fehler: "fehlt" } as const;

interface BetriebZeile {
  id: string;
  pruefung: string;
  zustand: Zustand | null;
  einzelheit: string;
}

function BetriebBereich() {
  const t = useT();
  const b = t.verwaltung.betrieb;
  const sprache = useSprache();
  const { data, isPending, error, refetch, isFetching } = useQuery(betriebsstatus());
  const dauer = (sekunden: number) =>
    sekunden < 90 ? `${Math.round(sekunden)} ${b.einheiten.sekunden}` : sekunden < 5400 ? `${Math.round(sekunden / 60)} ${b.einheiten.minuten}` : `${Math.round(sekunden / 3600)} ${b.einheiten.stunden}`;
  const rueckstand = (name: "snapshots" | "mail" | "auslesung" | "register", r: { anzahl: number; aeltesterSekunden: number } | null, warnungSekunden: number): BetriebZeile => ({
    id: name,
    pruefung: b.rueckstand[name],
    zustand: r === null ? null : r.anzahl > 0 && r.aeltesterSekunden > warnungSekunden ? "warnung" : "ok",
    einzelheit: r === null ? b.rueckstand.unbekannt : r.anzahl === 0 ? b.rueckstand.leer : b.rueckstand.wartend(r.anzahl, dauer(r.aeltesterSekunden)),
  });
  const zeilen: BetriebZeile[] = data
    ? [
        { id: "datenbank", pruefung: b.datenbank.name, zustand: data.datenbank.erreichbar ? "ok" : "fehler", einzelheit: data.datenbank.erreichbar ? b.datenbank.ok : b.datenbank.fehler },
        {
          id: "migrationen",
          pruefung: b.migrationen.name,
          zustand: data.migrationen.ok ? "ok" : "fehler",
          einzelheit: data.migrationen.ok ? b.migrationen.ok(data.migrationen.angewendet ?? 0) : b.migrationen.fehler,
        },
        {
          id: "worker",
          pruefung: b.worker.name,
          zustand: data.worker.status === "ok" ? "ok" : "warnung",
          einzelheit:
            data.worker.herzschlagAlterSekunden === null || data.worker.status === "unbekannt"
              ? b.worker.unbekannt
              : data.worker.status === "ok"
                ? b.worker.ok(dauer(data.worker.herzschlagAlterSekunden))
                : b.worker.ausgefallen(dauer(data.worker.herzschlagAlterSekunden)),
        },
        rueckstand("snapshots", data.rueckstaende.snapshots, data.rueckstaende.warnungSekunden),
        rueckstand("mail", data.rueckstaende.mail, data.rueckstaende.warnungSekunden),
        // Rückstand der KI-Auslesung (Tabelle `auslesung`, gemeinsames Schema): nur, wenn eine Erweiterung ihn braucht.
        ...(Object.keys(data.erweiterungen).includes("ki") ? [rueckstand("auslesung", data.rueckstaende.auslesung, data.rueckstaende.warnungSekunden)] : []),
        rueckstand("register", data.rueckstaende.register, data.rueckstaende.warnungSekunden),
        { id: "speicher", pruefung: b.speicher.name, zustand: data.speicher.beschreibbar ? "ok" : "fehler", einzelheit: data.speicher.beschreibbar ? b.speicher.ok : b.speicher.fehler },
        { id: "smtp", pruefung: b.smtp.name, zustand: null, einzelheit: data.smtp.konfiguriert ? b.smtp.an : b.smtp.aus },
        // Angaben der Erweiterungen (z. B. KI-Anbieter).
        ...alle("betriebZeilen").flatMap((zeilen) => zeilen(data.erweiterungen, t).map((z) => ({ ...z, zustand: null }))),
      ]
    : [];
  const spalten: TabelleSpalte<BetriebZeile>[] = [
    { schluessel: "pruefung", kopf: b.spalten.pruefung, zelle: (z) => z.pruefung },
    { schluessel: "zustand", kopf: b.spalten.zustand, zelle: (z) => (z.zustand ? <Status variante={STATUS_VARIANTE[z.zustand]}>{b.zustand[z.zustand]}</Status> : b.zustand.info) },
    { schluessel: "einzelheit", kopf: b.spalten.einzelheit, umbruch: "vorschau", zelle: (z) => z.einzelheit },
  ];
  return (
    <Abschnitt titel={b.titel} rand={<Randnotiz>{b.einleitung}</Randnotiz>}>
      <FehlerHinweis fehler={error} />
      {isPending ? <p className="app-leer-text">{t.gemeinsam.laedt}</p> : null}
      {data ? (
        <>
          <p className="app-zusammenhang">
            <Status variante={STATUS_VARIANTE[data.ampel as Zustand]}>{b.ampel[data.ampel as Zustand]}</Status>
            <span className="app-leer-text">{b.stand(formatZeitpunkt(data.erzeugtAm, sprache))}</span>
          </p>
          <Tabelle beschriftung={b.tabelle} spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} />
        </>
      ) : null}
      <div className="app-aktionen__knoepfe">
        <Button variante="sekundaer" beschaeftigt={isFetching} onClick={() => void refetch()}>
          {b.aktualisieren}
        </Button>
      </div>
    </Abschnitt>
  );
}

// Periodensperre ---------------------------------------------------------------------------------------------------

function SperreBereich() {
  const t = useT();
  const { data: fonds } = useSuspenseQuery(fondsListe());
  const [gewaehlt, setGewaehlt] = useState(fonds[0]?.id ?? "");
  if (fonds.length === 0) return <p className="app-leer-text">{t.platzhalter.fondsAnlegen} <Link to="/funds" search={{}}>{t.nav.fonds}</Link></p>;
  return (
    <Abschnitt titel={t.verwaltung.sperre.titel} rand={<Randnotiz>{t.verwaltung.sperre.einleitung}</Randnotiz>}>
      <FondsWahl fonds={fonds} wert={gewaehlt} onWahl={setGewaehlt} />
      <FondsPeriodensperre key={gewaehlt} fondsId={gewaehlt} />
    </Abschnitt>
  );
}
