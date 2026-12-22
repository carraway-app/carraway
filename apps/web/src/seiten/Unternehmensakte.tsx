import { lazy, Suspense, useRef, type ReactNode } from "react";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Auswahl, ChartPieSliceIcon, ClockIcon, FileTextIcon, Hinweis, ListIcon, Seitenkopf, TabLaedt, UsersIcon, BriefcaseIcon, HandshakeIcon } from "@carraway/ui";
import { unternehmensKopf, type UnternehmensKopf } from "../api/abfragen";
import { crmAufgaben } from "../api/crm";
import { BereichsLeiste } from "../komponenten/BereichsLeiste";
import { OrtInhalt, ortAusAdresse, type AktenOrt, type AktenSicht } from "../komponenten/akte/orte";
import type { Positionsakte, PositionsSuche, SucheAendern } from "../komponenten/akte/positionsakte";
import type { Firmenakte } from "../komponenten/akte/firmenakte";
import type { ChronikArt, ChronikZusatz } from "../komponenten/akte/Chronik";
import { alle as alleErweiterungen } from "../erweiterung";
import { ExternerLink } from "../komponenten/ExternerLink";
import type { TxFilter } from "../lib/transaktionen";
import { aufzaehlung, useT } from "../i18n";
import { DATENSPRACHE } from "../lib/datensprache";
import { useFensterbreite } from "../lib/fensterbreite";
import { useBereich } from "../lib/rechte";
import { firmaZiel } from "../lib/firma";

const route = getRouteApi("/companies/$organisationId");

/**
 * Unternehmensakte (Entscheidung 529): eine Seite je Firma. Die Abschnitte der Firma (Kontakte, Deals, Register, Attribute, Runden) bleiben stehen;
 * die Abschnitte einer Position (Lage, Wert, Kennzahlen, Anteile, Zahlungen, Ablage der Position, Förderung) gehören zum gewählten Fonds und
 * wechseln nur mit ihm (`?fonds=…`, ohne Angabe die erste Position). Positionen gibt es nur an Fonds mit dem Bereich Portfolio, die Abschnitte der
 * Firma nur mit dem Bereich Kontakte; die API setzt beides durch (`GET /companies/:id`), die Seite lädt nur, was erlaubt ist.
 */
export function UnternehmensakteSeite() {
  const { organisationId } = route.useParams();
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  const { data: kopf } = useSuspenseQuery(unternehmensKopf(organisationId));
  const position = kopf.beteiligungen.find((b) => b.fonds.id === suche.fonds) ?? kopf.beteiligungen[0] ?? null;
  const kopfRef = useRef<HTMLDivElement>(null);
  // Die Orte stehen erst nach dem Aufbau fest; Sprünge aus Kennzahlen und Quartalsband laufen erst beim Klick.
  const orteRef = useRef<AktenOrt[]>([]);
  const setzeOrt = (ortId: string, sichtId?: string, extra: Record<string, unknown> = {}) => void navigate({ search: (alt) => ({ ...alt, tab: ortId === orteRef.current[0]?.id ? undefined : ortId, unter: sichtId, ...extra }) });
  const springe = (zielOrt: string, zielSicht: string, filter?: TxFilter) => {
    setzeOrt(zielOrt, zielSicht === orteRef.current.find((o) => o.id === zielOrt)?.sichten[0]?.id ? undefined : zielSicht, filter ? { art: filter } : {});
    kopfRef.current?.scrollIntoView?.({ block: "start" });
  };
  const aendern: SucheAendern = (o) => void navigate(o as never);
  return (
    <MitPosition id={position?.id ?? null} suche={suche} aendern={aendern} springe={springe}>
      {(pos) => (
        <MitFirma id={kopf.kontakte ? organisationId : null} hervorgehoben={suche.hervorgehoben}>
          {(firma) => <Akte kopf={kopf} pos={pos} firma={firma} orteRef={orteRef} kopfRef={kopfRef} setzeOrt={setzeOrt} />}
        </MitFirma>
      )}
    </MitPosition>
  );
}

// Die Abschnitte von Position und Organisation laden als eigene Pakete, erst wenn die Akte sie braucht (Anfangsumfang des Routers).
const PositionLaden = lazy(() => import("../komponenten/akte/positionsakte").then((m) => ({ default: m.PositionLaden })));
const FirmaLaden = lazy(() => import("../komponenten/akte/firmenakte").then((m) => ({ default: m.FirmaLaden })));
const AktenZeitlinie = lazy(() => import("../komponenten/akte/AktenZeitlinie").then((m) => ({ default: m.AktenZeitlinie })));
const Chronik = lazy(() => import("../komponenten/akte/Chronik").then((m) => ({ default: m.Chronik })));

/** Quellen der Chronik und die Sicht der Akte, die sie voraussetzt (Rechte wie die Akte). Das Änderungsprotokoll prüft die Chronik selbst (alle Bereiche am Fonds). */
const CHRONIK_SICHT: Record<Exclude<ChronikArt, "protokoll">, string> = { zahlung: "transaktionen", bewertung: "bewertungen", runde: "runden", dokument: "dokumente", kennzahlen: "werte", abfrage: "werte", aktivitaet: "aktivitaeten", aufgabe: "aufgaben" };

/** Lädt die Abschnitte der Position nur, wenn es eine gibt (Hooks lassen sich nicht bedingt aufrufen). */
function MitPosition({ id, children, ...rest }: { id: string | null; suche: PositionsSuche; aendern: SucheAendern; springe: (ort: string, sicht: string, filter?: TxFilter) => void; children: (p: Positionsakte | null) => ReactNode }) {
  return id ? <PositionLaden key={id} id={id} {...rest}>{children}</PositionLaden> : <>{children(null)}</>;
}

/** Lädt die Abschnitte der Firma aus dem Bereich Kontakte nur mit diesem Bereich. */
function MitFirma({ id, hervorgehoben, children }: { id: string | null; hervorgehoben?: string | undefined; children: (f: Firmenakte | null) => ReactNode }) {
  return id ? <FirmaLaden id={id} hervorgehoben={hervorgehoben}>{children}</FirmaLaden> : <>{children(null)}</>;
}

/** Sichten einer Liste nach Kennung; fehlende fallen weg. */
const nach = <S extends { id: string }>(liste: readonly S[], ...ids: string[]): S[] => ids.flatMap((id) => liste.filter((x) => x.id === id));

function Akte({ kopf, pos, firma, orteRef, kopfRef, setzeOrt }: {
  kopf: UnternehmensKopf;
  pos: Positionsakte | null;
  firma: Firmenakte | null;
  orteRef: { current: AktenOrt[] };
  kopfRef: { current: HTMLDivElement | null };
  setzeOrt: (ort: string, sicht?: string) => void;
}) {
  const t = useT();
  const mitDealflow = useBereich("dealflow");
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  const { organisationId } = route.useParams();
  const posOrt = (id: string): AktenSicht[] => pos?.orte.find((o) => o.id === id)?.sichten ?? [];
  // Abschnitte der Firma als Sichten; die Kennungen bleiben die der Seite der Organisation.
  const firmaSichten: AktenSicht[] = (firma?.eintraege ?? []).map((e) => ({ id: e.id === "dokumente" ? "firmendokumente" : e.id, label: e.id === "dokumente" ? t.tabs.dokumenteFirma : e.label, zaehler: e.zaehler, inhalt: e.inhalt }));
  // Die Sprungmarke heißt nach der Firma; das Panel darin trägt den Namen „Attribute“ (Namen von Bereichen eindeutig).
  const attribute: AktenSicht[] = firma?.attribute ? [{ id: "attribute", label: t.tabs.gruppeUnternehmen, inhalt: () => firma.attribute }] : [];
  const positionsAblage = posOrt("ablage").map((x) => (x.id === "dokumente" && firmaSichten.some((f) => f.id === "firmendokumente") ? { ...x, label: t.tabs.dokumentePosition } : x));
  // Runden gehören der Firma: mit Position im Abschnitt der Position (Fonds fest), ohne Position mit Wahl des Fonds (Bereich Portfolio).
  const kapital = pos ? [...posOrt("kapitaltabelle"), ...nach(firmaSichten, "register")] : nach(firmaSichten, "runden", "register");
  // Ohne sichtbare Runden und Anteile (nur Kontakte) trägt der Abschnitt den Namen seines einzigen Inhalts, z. B. „Handelsregister“.
  const kapitalName = !pos && kapital.length === 1 && kapital[0] ? kapital[0].label : t.tabs.rundenUndAnteile;
  const basis = { to: "/companies/$organisationId" as const, params: { organisationId } };
  const kandidaten: AktenOrt[] = [
    ...(pos ? pos.orte.filter((o) => ["uebersicht", "bewertung", "kennzahlen"].includes(o.id)) : []),
    { id: "kapitaltabelle", label: kapitalName, icon: <ChartPieSliceIcon />, zaehler: pos?.orte.find((o) => o.id === "kapitaltabelle")?.zaehler, sichten: kapital },
    ...(pos ? pos.orte.filter((o) => o.id === "zahlungen") : []),
    { id: "kontakte", label: t.tabs.kontakteUndZusammenarbeit, icon: <UsersIcon />, sichten: nach(firmaSichten, "kontakte", "beziehungen", "aktivitaeten", "termine", "aufgaben") },
    { id: "deals", label: t.crm.verzeichnisEngagement, icon: <BriefcaseIcon />, sichten: nach(firmaSichten, "deals", "beteiligungen") },
    { id: "ablage", label: t.tabs.gruppeAblage, icon: <FileTextIcon />, sichten: [...positionsAblage, ...nach(firmaSichten, "firmendokumente", "verknuepft")] },
    { id: "stammdaten", label: t.tabs.gruppeStammdaten, icon: <ListIcon />, sichten: [...attribute, ...posOrt("stammdaten"), ...nach(firmaSichten, "vehikel")], sprungmarken: true },
  ];
  // Chronik der Position (Issue #616): nur Quellen, deren Sicht die Akte zeigt; steht nach der Ablage.
  let zeitlinienQuellen: { quellen: ReadonlySet<ChronikArt>; zusatz: ChronikZusatz[]; ziel: (ortId: string, sichtId?: string, extra?: Record<string, unknown>) => object } | null = null;
  if (pos) {
    const sichtbar = new Set(kandidaten.flatMap((o) => o.sichten.map((x) => x.id)));
    const quellen = new Set<ChronikArt>((Object.keys(CHRONIK_SICHT) as (keyof typeof CHRONIK_SICHT)[]).filter((art) => sichtbar.has(CHRONIK_SICHT[art])));
    // Reiter der Erweiterungen mit eigener Quelle (Issue #713): nur, wenn die Akte den Reiter zeigt; der Link führt an seinen Ort.
    const k = { beteiligungId: pos.d.beteiligung.id, organisationId: pos.d.organisation.id, fondsId: pos.d.fonds.id };
    const zusatz: ChronikZusatz[] = alleErweiterungen("beteiligungReiter").flatMap((r) => {
      const sichtId = r.unter ?? r.id;
      const ort = kandidaten.find((o) => o.sichten.some((x) => x.id === sichtId));
      return r.chronik && ort ? [{ art: r.id, label: r.label(t), ort: ort.id, sicht: sichtId, laden: () => r.chronik!(k) }] : [];
    });
    const chronikZiel = (ortId: string, sichtId?: string, extra: Record<string, unknown> = {}) => ({ ...basis, search: (alt: Record<string, unknown>) => ({ ...alt, tab: ortId === orte[0]?.id ? undefined : ortId, unter: sichtId, ...extra }) });
    zeitlinienQuellen = { quellen, zusatz, ziel: chronikZiel };
    const sicht: AktenSicht = { id: "chronik", label: t.tabs.chronik.titel, inhalt: () => <Suspense fallback={<TabLaedt />}><Chronik d={pos.d} quellen={quellen} ziel={chronikZiel} zusatz={zusatz} /></Suspense> };
    if (quellen.size > 0 || zusatz.length > 0) kandidaten.splice(kandidaten.findIndex((o) => o.id === "ablage") + 1, 0, { id: "chronik", label: t.tabs.chronik.titel, icon: <ClockIcon />, sichten: [sicht] });
  }
  // Ohne Position beginnt die Akte bei den Kontakten.
  const orte = kandidaten.filter((o) => o.sichten.length > 0).sort((a, b) => (pos ? 0 : Number(b.id === "kontakte") - Number(a.id === "kontakte")));
  orteRef.current = orte;
  const { ort, sicht } = ortAusAdresse(suche, orte);
  const schmal = useFensterbreite("(max-width: 807px)");
  const aufgabenSichtbar = firmaSichten.some((s) => s.id === "aufgaben");
  const { data: offeneAufgaben } = useQuery({
    ...crmAufgaben({ organisationId, status: "offen", zustaendig: "alle" }),
    enabled: schmal && aufgabenSichtbar && sicht?.id !== "aufgaben",
  });
  const ortZiel = (ortId: string, sichtId?: string) => ({ ...basis, search: (alt: Record<string, unknown>) => ({ ...alt, tab: ortId === orte[0]?.id ? undefined : ortId, unter: sichtId }) });
  const naechsterOrt = orte[orte.findIndex((o) => o.id === ort.id) + 1];
  const zumKopf = () => kopfRef.current?.scrollIntoView?.({ block: "start" });
  const inhalt = () => (
    <>
      <OrtInhalt ort={ort} sicht={sicht} waehle={(x) => setzeOrt(ort.id, x)} springe={(x) => void navigate({ search: (alt) => ({ ...alt, unter: x }), replace: true, resetScroll: false })} />
      {naechsterOrt ? (
        <p className="app-akte-weiter">
          <Link {...ortZiel(naechsterOrt.id)} onClick={zumKopf}>
            {t.tabs.weiterInDerAkte(naechsterOrt.label)} ↓
          </Link>
        </p>
      ) : null}
    </>
  );

  const d = pos?.d;
  const etikett = [aufzaehlung(t.organisationArt, kopf.art), kopf.sektor].filter(Boolean).join(" · ");
  // Wechsel des Fonds: Abschnitt und Sicht bleiben, die Auswahl innerhalb der Position (Runde, Bewertung, Filter) nicht.
  // Der Fonds steht in der Titelzeile neben dem Namen der Firma; die Art des Instruments in der zweiten Zeile.
  const fondsWahl = kopf.beteiligungen.length > 1 && d ? (
    <Auswahl label={t.tabs.fondsDerPosition} kompakt labelVersteckt value={d.fonds.id} onChange={(e) => void navigate({ search: (alt) => ({ ...alt, fonds: e.target.value, rundeId: undefined, bewertungId: undefined, art: undefined, gruppierung: undefined }) })}>
      {kopf.beteiligungen.map((b) => (
        <option key={b.id} value={b.fonds.id}>
          {b.fonds.name}
        </option>
      ))}
    </Auswahl>
  ) : d ? (
    <Link to="/funds/$fundId" params={{ fundId: d.fonds.id }} search={{}}>
      {d.fonds.name}
    </Link>
  ) : null;
  const angaben = [etikett, d ? aufzaehlung(t.instrument, d.beteiligung.instrument) : ""].filter(Boolean);
  // Heimat ist die Liste der Firmen (Navigation „Unternehmen“); wer nur Kontakte sieht, kommt aus den Kontakten.
  const zurueck = pos || !kopf.kontakte ? { label: t.nav.reiter.unternehmen, ziel: { to: "/companies" as const, search: {} } } : { label: t.nav.kontakte, ziel: { to: "/contacts" as const } };
  // Krümel nach der Heimat (Entscheidung 530): Fachgebiet / Eintrag / Firma.
  const pfad = [{ label: pos || !kopf.kontakte ? t.nav.gruppen.portfolio : t.nav.gruppen.beziehungen }, zurueck, { label: kopf.name }];

  return (
    <div className="app-seite">
      {firma?.gepflegt}
      <Seitenkopf
        zweizeilig
        status={pos?.status}
        zusatz={fondsWahl}
        meta={
          angaben.length || kopf.website ? (
            <>
              {angaben.length ? <span>{angaben.join(" · ")}</span> : null}
              {kopf.website ? (
                <>
                  {angaben.length ? <span aria-hidden="true">·</span> : null}
                  <ExternerLink url={kopf.website} kurz />
                </>
              ) : null}
            </>
          ) : undefined
        }
        titel={kopf.name}
        titelSprache={DATENSPRACHE}
        zeitbezug={pos?.zeitbezug}
        aktionen={
          <>
            {firma?.aktionen}
            {pos?.aktionenMit(firma?.mehr ?? [])}
          </>
        }
        // Mit Position stehen die Einträge der Firma im Menü der Position: ein Menü „Weitere Aktionen“ im Kopf.
        mehr={pos ? undefined : firma?.mehr}
      />

      {firma?.hinweise}
      {pos ? pos.oben(ort.id, ort.id === "uebersicht" && zeitlinienQuellen ? (
        <Suspense fallback={<TabLaedt />}><AktenZeitlinie key={pos.d.beteiligung.id} d={pos.d} {...zeitlinienQuellen} /></Suspense>
      ) : undefined) : kopf.art === "unternehmen" ? <Hinweis>{t.tabs.keinePosition}</Hinweis> : null}

      <div ref={kopfRef} className="app-sprungziel" />
      {schmal && aufgabenSichtbar && sicht?.id !== "aufgaben" && !!offeneAufgaben?.length ? (
        <div>
          <Link className="cw-button cw-button--sekundaer" {...ortZiel("kontakte", "aufgaben")}>{t.crm.offeneAufgaben}</Link>
        </div>
      ) : null}
      <BereichsLeiste
        aria-label={t.tabs.verzeichnisUnternehmen}
        aktiv={ort.id}
        zurueck={zurueck}
        kopf={{
          titel: kopf.name,
          titelSprache: DATENSPRACHE,
          untertitel: d ? `${d.fonds.kurzname ?? d.fonds.name} · ${aufzaehlung(t.instrument, d.beteiligung.instrument)}` : etikett || undefined,
          // Umschalter zu einer anderen Firma desselben Fonds; Fonds und Abschnitt bleiben.
          umschalter:
            pos && pos.geschwister.length > 1
              ? {
                  label: t.nav.beteiligungWaehlen,
                  aktuell: d!.beteiligung.id,
                  optionen: pos.geschwister.map((z) => ({ id: z.id, label: z.organisation.name, ziel: firmaZiel({ beteiligungId: z.id, organisationId: z.organisation.id, fondsId: d!.fonds.id }, suche.tab ? { tab: suche.tab } : {}) as never })),
                }
              : undefined,
        }}
        pfad={pfad}
        gruppen={[
          {
            id: "orte",
            eintraege: orte.map((o) => ({
              id: o.id,
              label: o.label,
              icon: o.icon,
              zaehler: o.zaehler,
              status: o.status,
              ziel: ortZiel(o.id) as never,
              reiter: o.sichten.length > 1 ? o.sichten.map((x, i) => ({ id: x.id, label: x.label, ziel: { ...basis, search: { ...(suche.fonds ? { fonds: suche.fonds } : {}), tab: o.id, ...(i > 0 ? { unter: x.id } : {}) } } as never })) : undefined,
              inhalt,
            })),
          },
          // Der Deal der Position gehört zum Dealflow: ohne den Bereich gäbe der Link 403.
          ...(d?.deal && mitDealflow
            ? [{ id: "verknuepft", label: t.tabs.verknuepft, eintraege: [{ id: "deal", label: d.deal.titel, icon: <HandshakeIcon />, ziel: { to: "/deals/$id", params: { id: d.deal.id } } as never, inhalt }] }]
            : []),
        ]}
      />

      {pos?.dialoge}
      {firma?.dialoge}
    </div>
  );
}
