import { useRouter, useRouterState, type NavigateOptions } from "@tanstack/react-router";
import { lazy, Suspense, type MouseEvent } from "react";
import { ArrowSquareOutIcon, CaretUpIcon, GearIcon, GlobeSimpleIcon, ListChecksIcon, LockIcon, Menue, QuestionIcon, SignOutIcon, type MenueEintrag, type Sprache } from "@carraway/ui";
import { aufzaehlung, useSetzeSprache, useSprache, useT } from "../i18n";
import { hoechsteRolle, useRechte } from "../lib/rechte";
import { einrichtungSichtbar, useEinrichtung, useEinrichtungAktion } from "../api/onboarding";
import { abgetrennteAnsicht } from "../lib/abgetrennte-ansicht";
import { useAbmelden } from "./abmelden";
import { FehlerHinweis } from "./FehlerHinweis";
import { useRechtsverweise } from "./Rechtsverweise";

// Die Wahl des Themas lädt erst mit dem geöffneten Menü (Budget des Anfangsumfangs).
const ThemaWahl = lazy(() => import("./ThemaWahl").then((m) => ({ default: m.ThemaWahl })));

/** Anfangsbuchstaben von Vor- und Nachname für den Avatar. */
export function initialen(name: string): string {
  const teile = name.trim().split(/\s+/).filter(Boolean);
  const erster = Array.from(teile[0] ?? "")[0] ?? "";
  const letzter = teile.length > 1 ? (Array.from(teile.at(-1) ?? "")[0] ?? "") : "";
  return (erster + letzter).toUpperCase();
}

/**
 * Konto unten links in der Seitenleiste: Avatar und Name öffnen nach oben ein Menü mit Sprache, Thema (System, Hell, Dunkel), Einstellungen, Verwaltung (nur
 * globale Verwalter) und Abmelden. Mailversand und API-Hilfe gehören zur Verwaltung (Bereiche „Mailversand“ und „API-Schlüssel“). In der schmalen Leiste bleibt nur der Avatar.
 * In der Bereichsleiste (`mitRechtsverweisen`) stehen Impressum und die weiteren Rechtsverweise als eigene Einträge im Menü.
 */
export function Kontomenue({ schmal, mitRechtsverweisen }: { schmal?: boolean | undefined; mitRechtsverweisen?: boolean | undefined }) {
  const t = useT();
  const { ich } = useRechte();
  const router = useRouter();
  // Einstellungen und Verwaltung merken sich, woher die Person kam: „Zurück“ in der Leiste führt dorthin (`back=<pfad>`).
  const herkunft = useRouterState({
    select: (s) => (/^\/(settings|administration|help)(\/|$)/.test(s.location.pathname) ? (s.location.search as { herkunft?: unknown }).herkunft : s.location.href),
  });
  const mitHerkunft = typeof herkunft === "string" ? { herkunft } : {};
  const sprache = useSprache();
  const setzeSprache = useSetzeSprache();
  const { abmelden, laeuft, fehler } = useAbmelden();
  // Die Einrichtungsliste (nur globale Verwalter) lässt sich hier wieder einblenden, wenn sie ausgeblendet oder geschlossen wurde.
  const getrennt = Boolean(abgetrennteAnsicht());
  const einrichtung = useEinrichtung(!getrennt && ich?.globalVerwalter === true);
  const einrichtungAktion = useEinrichtungAktion();
  const einrichtungAus = einrichtung.data !== undefined && !einrichtungSichtbar(einrichtung.data);
  const rechtsverweise = useRechtsverweise();
  if (!ich) return null;
  const rolle = hoechsteRolle(ich);

  const nach = (ziel: NavigateOptions): Pick<MenueEintrag, "href" | "onClick"> => ({
    href: router.buildLocation(ziel).href,
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      void router.navigate(ziel);
    },
  });

  const eintraege: MenueEintrag[] = [
    ...(["de", "en"] as Sprache[]).map((s, i): MenueEintrag => ({
      id: `sprache-${s}`,
      label: t.konto.sprachen[s],
      icon: i === 0 ? <GlobeSimpleIcon /> : <span aria-hidden="true" style={{ width: 16 }} />,
      ausgewaehlt: s === sprache,
      onClick: () => setzeSprache(s),
      ...(i === 0 ? { gruppe: t.konto.sprache } : {}),
    })),
    { id: "einstellungen", label: t.nav.einstellungen, icon: <GearIcon />, trennerDavor: true, ...nach({ to: "/settings/notifications", search: mitHerkunft as never }) },
    ...(ich.globalVerwalter ? [{ id: "verwaltung", label: t.nav.verwaltung, icon: <LockIcon />, ...nach({ to: "/administration", search: mitHerkunft as never }) }] : []),
    { id: "hilfe", label: t.konto.hilfe, icon: <QuestionIcon />, ...nach({ to: "/help", search: mitHerkunft as never }) },
    ...(einrichtungAus ? [{ id: "einrichtung", label: t.konto.einrichtungAnzeigen, icon: <ListChecksIcon />, onClick: () => einrichtungAktion.mutate("reopen") }] : []),
    ...(mitRechtsverweisen ? rechtsverweise.map(([href, label], i): MenueEintrag => ({ id: `recht-${i}`, label, href, extern: true, icon: <ArrowSquareOutIcon />, trennerDavor: i === 0 })) : []),
    { id: "abmelden", label: t.konto.abmelden, icon: <SignOutIcon />, trennerDavor: true, deaktiviert: laeuft, onClick: () => void abmelden() },
  ];
  return (
    // Der Hinweis am Avatar nennt nur das Menü; der volle Name steht im Menü und im Namen des Knopfs für Screenreader.
    <div className="app-konto" data-hinweis-knopf={schmal ? t.konto.menue : undefined}>
      <FehlerHinweis fehler={fehler} />
      <Menue
        aria-label={t.konto.menue}
        ausloeserLabel={`${t.konto.menue}: ${ich.name}`}
        richtung="oben"
        kante="links"
        ausloeserKlasse="app-konto__knopf"
        ausloeser={
          <>
            {/* Die Buchstaben stehen im Stil, nicht im Text: Der Name des Knopfs enthält so genau den sichtbaren Namen. */}
            <span className="app-avatar" aria-hidden="true" data-initialen={initialen(ich.name)} />
            {schmal ? null : (
              <>
                <span className="app-konto__name">{ich.name}</span>
                <CaretUpIcon aria-hidden="true" size={14} />
              </>
            )}
          </>
        }
        kopf={
          <>
            <strong>{ich.name}</strong>
            <span>{ich.email}</span>
            <span>{ich.globalVerwalter ? t.konto.globalVerwalter : rolle ? aufzaehlung(t.rolle, rolle) : t.konto.keineRolle}</span>
          </>
        }
        {...(!getrennt && { block: {
          label: t.konto.thema.beschriftung,
          inhalt: (
            <Suspense fallback={<div className="cw-segment cw-segment--leer" aria-hidden="true" />}>
              <ThemaWahl texte={t.konto.thema} inMenue />
            </Suspense>
          ),
        } })}
        fuss={t.version}
        eintraege={getrennt ? eintraege.filter(e => e.id === "hilfe" || e.id.startsWith("recht-")) : eintraege}
      />
    </div>
  );
}
