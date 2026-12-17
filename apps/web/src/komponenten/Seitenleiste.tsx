import { lazy, Suspense, useEffect, useRef, type MouseEvent, type RefObject } from "react";
import { ArrowLeftIcon, CaretDownIcon, CaretUpDownIcon, Logo, Menue, NavLeiste, SidebarSimpleIcon, XIcon, type NavGruppe } from "@carraway/ui";
import type { Gebiet } from "./Gebietsleiste";
import { Kontomenue } from "./Kontomenue";
import { Rechtsverweise } from "./Rechtsverweise";
import { useRechte } from "../lib/rechte";
import { useT } from "../i18n";

// Die Einrichtungsliste lädt erst nach dem ersten Zeichnen und nur für globale Verwalter (Budget des Anfangsumfangs).
const Einrichtungsliste = lazy(() => import("./Einrichtungsliste"));

interface Link {
  href: string;
  onClick: (e: MouseEvent<HTMLAnchorElement>) => void;
  onVorladen: () => void;
}

/** Kopf des Kontexts (Fonds oder Objekt): Name, kurze Angaben und ein Umschalter zu einem anderen Fonds oder Objekt. */
export interface LeistenKopf {
  titel: string;
  untertitel?: string | undefined;
  titelSprache?: string | undefined;
  umschalter?: { label: string; optionen: ({ id: string; label: string; aktiv: boolean } & Link)[] } | undefined;
}

/** Fonds-Umschalter (Entscheidung 530): „Alle Fonds“ oder ein Fonds; `aktuell` ist der Name des gewählten Zustands. */
export interface FondsUmschalter {
  label: string;
  aktuell: string;
  optionen: ({ id: string; label: string; aktiv: boolean } & Link)[];
}

export interface SeitenleisteProps {
  gruppen: NavGruppe[];
  mobilGebiete?: Gebiet[];
  schmal: boolean;
  onSchmal: (schmal: boolean) => void;
  /** Mit Bereichsleiste stehen Einrichtung, Konto und Rechtsverweise unten in der Bereichsleiste (`LeistenFuss`), nicht hier. */
  fussInLeiste?: boolean;
  /** Kontext der Leiste; im Fonds und im Objekt stehen Rückweg und Kopf über den Einträgen. */
  kontextArt: "global" | "fonds" | "objekt";
  kopf?: LeistenKopf | undefined;
  /** Global und im Fonds: der Umschalter ganz oben, in der schmalen Leiste als Zeichen. */
  fondsUmschalter?: FondsUmschalter | undefined;
  zurueck?: ({ label: string } & Link) | undefined;
  /** Schmale Fenster: Die Leiste liegt als Schublade über dem Inhalt und ist nur offen, solange das Menü offen ist. */
  mobilOffen: boolean;
  mobilAusloeser: RefObject<HTMLButtonElement | null>;
  onMobilSchliessen: () => void;
}

/**
 * Seitenleiste: klebt am linken Rand über die volle Höhe und scrollt für sich. Global und im Fonds steht oben der Fonds-Umschalter, darunter die
 * Fachgebiete (Portfolio, Fonds und Investoren, Finanzen, Beziehungen, Daten); im Objekt (Beteiligung, Deal, Organisation, Person) ein Rückweg und der
 * Kopf des Objekts mit Umschalter. Unten das Konto, solange keine Bereichsleiste daneben steht. Auf schmalen Fenstern ist sie eine Schublade über dem
 * Inhalt mit der ganzen Navigation und dem Konto. Eingeklappt zeigt sie nur Zeichen; ihre Namen erscheinen sofort als Hinweis (`Hinweisgeber`).
 */
export function Seitenleiste({ gruppen, mobilGebiete = [], schmal, onSchmal, fussInLeiste, kontextArt, kopf, fondsUmschalter, zurueck, mobilOffen, mobilAusloeser, onMobilSchliessen }: SeitenleisteProps) {
  const t = useT();
  const huelle = useRef<HTMLElement>(null);
  const schliessenKnopf = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobilOffen) return;
    const ausloeser = mobilAusloeser.current;
    schliessenKnopf.current?.focus({ preventScroll: true });
    return () => ausloeser?.focus({ preventScroll: true });
  }, [mobilOffen, mobilAusloeser]);

  return (
    <>
      {mobilOffen ? <div className="app-leiste-hintergrund cw-dialoghintergrund" onClick={onMobilSchliessen} aria-hidden="true" /> : null}
      <aside
        ref={huelle}
        id="app-seitenleiste"
        className="app-seitenleiste"
        data-schmal={schmal ? "ja" : undefined}
        data-mobil-offen={mobilOffen ? "ja" : undefined}
        data-kontext={kontextArt}
        role={mobilOffen ? "dialog" : undefined}
        aria-modal={mobilOffen || undefined}
        aria-label={mobilOffen ? t.nav.beschriftung : t.nav.seitenleiste}
        onKeyDown={(e) => {
          if (!mobilOffen || e.defaultPrevented || huelle.current?.querySelector('[role="menu"]')) return;
          if (e.key === "Escape") onMobilSchliessen();
          if (e.key !== "Tab") return;
          const knoepfe = huelle.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), a[href]');
          const erster = knoepfe?.[0];
          const letzter = knoepfe?.[knoepfe.length - 1];
          if (e.shiftKey && e.target === erster) {
            e.preventDefault();
            letzter?.focus();
          } else if (!e.shiftKey && e.target === letzter) {
            e.preventDefault();
            erster?.focus();
          }
        }}
      >
        <div className="app-seitenleiste__kopf">
          <Logo nurZeichen={schmal} className="cw-logo--licht" />
          {mobilOffen ? (
            <button type="button" ref={schliessenKnopf} className="app-menueknopf" onClick={onMobilSchliessen} aria-label={t.nav.menueSchliessen}>
              <XIcon />
            </button>
          ) : (
            <button
              type="button"
              className="app-leiste-umschalter"
              aria-label={schmal ? t.nav.ausklappen : t.nav.einklappen}
              aria-expanded={!schmal}
              aria-controls="app-seitenleiste"
              onClick={() => onSchmal(!schmal)}
            >
              <SidebarSimpleIcon />
            </button>
          )}
        </div>
        <div className="app-seitenleiste__mitte">
          {mobilOffen && mobilGebiete.length > 0 ? (
            <Menue
              className="app-kontext__umschalter app-kontext--fonds"
              aria-label={t.nav.gebiete.leiste}
              ausloeserKlasse="app-kontext__kopf"
              ausloeser={<>{t.nav.gebiete.leiste}<CaretDownIcon /></>}
              kante="links"
              portal
              eintraege={mobilGebiete.map((g) => ({ id: g.id, label: g.label, href: g.href, onClick: g.onClick as (e: MouseEvent<HTMLElement>) => void }))}
            />
          ) : null}
          {fondsUmschalter ? <Umschalter umschalter={fondsUmschalter} schmal={schmal} /> : null}
          {zurueck || kopf ? (
            <div className="app-kontext">
              {zurueck ? (
                <a className="app-kontext__zurueck" href={zurueck.href} onClick={zurueck.onClick} onPointerEnter={zurueck.onVorladen} onFocus={zurueck.onVorladen} aria-label={schmal ? zurueck.label : undefined}>
                  <ArrowLeftIcon />
                  {schmal ? null : <span>{zurueck.label}</span>}
                </a>
              ) : null}
              {kopf && !schmal ? (
                kopf.umschalter && kopf.umschalter.optionen.length > 1 ? (
                  <Menue
                    className="app-kontext__umschalter"
                    aria-label={kopf.umschalter.label}
                    ausloeserLabel={`${[kopf.titel, kopf.untertitel].filter(Boolean).join(" ")}, ${kopf.umschalter.label}`}
                    ausloeserKlasse="app-kontext__kopf"
                    kante="links"
                    portal
                    ausloeser={<KopfText kopf={kopf} mitPfeil />}
                    eintraege={kopf.umschalter.optionen.map((o) => ({ id: o.id, label: o.label, href: o.href, onClick: o.onClick as (e: MouseEvent<HTMLElement>) => void, ausgewaehlt: o.aktiv }))}
                  />
                ) : (
                  <div className="app-kontext__kopf">
                    <KopfText kopf={kopf} />
                  </div>
                )
              ) : null}
            </div>
          ) : null}
          <NavLeiste aria-label={t.nav.beschriftung} gruppen={gruppen} schmal={schmal} zeilenumbruch={kontextArt === "objekt"} />
        </div>
        {fussInLeiste ? null : (
          <div className="app-seitenleiste__fuss">
            <LeistenFuss schmal={schmal} />
          </div>
        )}
      </aside>
    </>
  );
}

/**
 * Fuß der Navigation: Stand der Einrichtung (nur globale Verwalter), Konto und Rechtsverweise. In der Bereichsleiste (`inLeiste`) nur als Zeichen:
 * Fortschrittsring mit Zähler und der runde Knopf mit den Initialen; die Rechtsverweise stehen dann im Kontomenü.
 */
export function LeistenFuss({ schmal, inLeiste }: { schmal: boolean; inLeiste?: boolean }) {
  const verwalter = useRechte().ich?.globalVerwalter === true;
  return (
    <>
      {verwalter ? (
        <Suspense fallback={<div className="app-einrichtung app-einrichtung--platz" aria-hidden="true" />}>
          <Einrichtungsliste schmal={schmal || inLeiste} mitZaehler={inLeiste} />
        </Suspense>
      ) : null}
      <Kontomenue schmal={schmal || inLeiste} mitRechtsverweisen={inLeiste} />
      {schmal || inLeiste ? null : <Rechtsverweise className="app-rechtsverweise--leiste" />}
    </>
  );
}

function Umschalter({ umschalter, schmal }: { umschalter: FondsUmschalter; schmal: boolean }) {
  const eintraege = umschalter.optionen.map((o, i) => ({ id: o.id || "alle", label: o.label, href: o.href, onClick: o.onClick as (e: MouseEvent<HTMLElement>) => void, ausgewaehlt: o.aktiv, trennerDavor: i === 1 }));
  return (
    <div className="app-kontext app-kontext--fonds">
      <Menue
        className="app-kontext__umschalter"
        aria-label={umschalter.label}
        ausloeserLabel={`${umschalter.aktuell}, ${umschalter.label}`}
        ausloeserKlasse={schmal ? "app-leiste-umschalter" : "app-kontext__kopf"}
        kante="links"
        portal
        ausloeser={schmal ? <CaretUpDownIcon /> : <KopfText kopf={{ titel: umschalter.aktuell }} mitPfeil />}
        eintraege={eintraege}
      />
    </div>
  );
}

function KopfText({ kopf, mitPfeil }: { kopf: LeistenKopf; mitPfeil?: boolean }) {
  return (
    <>
      <span className="app-kontext__text">
        <span className="app-kontext__titel" lang={kopf.titelSprache}>
          {kopf.titel}
        </span>
        {kopf.untertitel ? " " : null}
        {kopf.untertitel ? <span className="app-kontext__untertitel">{kopf.untertitel}</span> : null}
      </span>
      {mitPfeil ? <CaretDownIcon /> : null}
    </>
  );
}
