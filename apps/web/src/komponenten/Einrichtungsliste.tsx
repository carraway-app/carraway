import { useEffect, type MouseEvent, type ReactNode } from "react";
import { Link, useRouter, useRouterState, type NavigateOptions } from "@tanstack/react-router";
import { Button, ButtonLink, Fortschrittsring, Schrittliste, useUiSprache, type SchrittlistenEintrag } from "@carraway/ui";
import { einrichtungSichtbar, useEinrichtung, useEinrichtungAktion, type EinrichtungSchritt, type EinrichtungStand } from "../api/onboarding";
import { useT } from "../i18n";
import { useRechte } from "../lib/rechte";
import { FehlerHinweis } from "./FehlerHinweis";

/**
 * Einrichtungsliste (nur globale Verwalter). Ihre Heimat ist Heute (Entscheidung 531): dort steht die Checkliste als Karte. Unten links in der
 * Seitenleiste steht nur der Stand („Einrichtung · 3 von 5“ mit Fortschrittsring) als Link auf Heute. Der Zustand kommt vom Server (aus den Daten
 * abgeleitet, nie abgehakt) und lädt nach Schreibaktionen und Seitenwechseln neu. Beim ersten Login begrüßt die Karte kurz, ohne etwas zu
 * blockieren. Später erinnern und Schließen gelten je Person.
 */

/** Ziel eines Schritts in der Oberfläche; Schritte von Modulen bringen ihre Adresse mit. */
function zielFuer(s: EinrichtungSchritt, ersterFonds: string | null): NavigateOptions {
  if (s.module) return { to: s.module.path } as NavigateOptions;
  switch (s.id) {
    case "mail": return { to: "/administration", search: { tab: "mail" } };
    case "fund": return { to: "/funds", search: {} };
    case "investment": return ersterFonds ? { to: "/funds/$fundId", params: { fundId: ersterFonds }, search: {} } : { to: "/funds", search: {} };
    case "users":
    case "roles": return { to: "/administration", search: { tab: "benutzer" } };
    case "import": return { to: "/import" };
    default: return ersterFonds ? { to: "/funds/$fundId/reports", params: { fundId: ersterFonds }, search: {} } : { to: "/reports", search: {} };
  }
}

/** Stand der Einrichtung für globale Verwalter; nach einem Seitenwechsel neu geladen (Fonds, Beteiligungen und Benutzer entstehen auf anderen Seiten). */
function useStand() {
  const { ich } = useRechte();
  const verwalter = ich?.globalVerwalter === true;
  const abfrage = useEinrichtung(verwalter);
  const pfad = useRouterState({ select: (s) => s.location.pathname });
  const { refetch } = abfrage;
  useEffect(() => {
    if (verwalter) void refetch();
  }, [pfad, verwalter, refetch]);
  return { verwalter, abfrage, stand: abfrage.data };
}

/** Seitenleiste: nur der Stand, als Link auf Heute (dort steht die Liste). In der Bereichsleiste (`mitZaehler`) der Ring mit „3/5“ darunter. */
export default function Einrichtungsliste({ schmal, mitZaehler }: { schmal?: boolean | undefined; mitZaehler?: boolean | undefined }) {
  const t = useT().onboarding;
  const { verwalter, abfrage, stand } = useStand();
  if (!verwalter || !stand || !einrichtungSichtbar(stand)) return abfrage.isPending && verwalter ? <div className="app-einrichtung app-einrichtung--platz" aria-hidden="true" /> : null;
  const text = stand.done === stand.total ? t.ausloeserFertig : t.ausloeser(stand.done, stand.total);
  return (
    <div className="app-einrichtung" data-schmal={schmal ? "ja" : undefined}>
      {/* Der Zähler „3/5“ steht nur im Stil (data-zaehler), damit der Name des Links genau der Stand in Worten bleibt. */}
      <Link to="/today" hash="einrichtung" className="app-einrichtung__knopf" aria-label={text} data-zaehler={mitZaehler ? `${stand.done}/${stand.total}` : undefined}>
        <span aria-hidden="true"><Fortschrittsring wert={stand.done} max={stand.total} aria-label={t.fortschritt(stand.done, stand.total)} /></span>
        {schmal ? null : <span className="app-einrichtung__text">{text}</span>}
      </Link>
    </div>
  );
}

/** Heute: die Checkliste als Karte, mit Willkommen beim ersten Login, Später erinnern, Schließen und dem Weg zur Hilfe. */
export function EinrichtungKarte() {
  const { verwalter, stand } = useStand();
  const aktion = useEinrichtungAktion();
  const router = useRouter();
  if (!verwalter || !stand || !einrichtungSichtbar(stand)) return null;
  return <Karte stand={stand} aktion={aktion} navigiere={(z) => void router.navigate(z)} href={(z) => router.buildLocation(z).href} />;
}

function Karte({ stand, aktion, navigiere, href }: {
  stand: EinrichtungStand; aktion: ReturnType<typeof useEinrichtungAktion>; navigiere: (z: NavigateOptions) => void; href: (z: NavigateOptions) => string;
}) {
  const t = useT().onboarding;
  const sprache = useUiSprache();
  const fertig = stand.done === stand.total;
  const fortschritt = t.fortschritt(stand.done, stand.total);
  const naechster = stand.steps.find((s) => !s.optional && s.state === "open")?.id;
  const verweis = (ziel: NavigateOptions, inhalt: ReactNode, art: "primaer" | "sekundaer" | "ruhig") => (
    <ButtonLink variante={art} groesse="s" href={href(ziel)} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      navigiere(ziel);
    }}>{inhalt}</ButtonLink>
  );

  const eintrag = (s: EinrichtungSchritt): SchrittlistenEintrag => {
    const k = t.schritte[s.id];
    const titel = s.module ? s.module.title[sprache] : (k?.titel ?? s.id);
    const gesperrt = s.state === "unavailable";
    const hinweis = s.reason === "mail_untested" ? k?.untested : s.reason === "mail_missing" ? k?.mailMissing : s.reason ? t.gruende[s.reason] : undefined;
    const mailLink = s.reason === "mail_missing" ? verweis({ to: "/administration", search: { tab: "mail" } }, k?.mailEinrichten, "ruhig") : null;
    return {
      id: s.id, titel, optional: s.optional,
      beschreibung: s.module ? s.module.description[sprache] : k?.text,
      zustand: s.state === "done" ? "erledigt" : gesperrt ? "gesperrt" : "offen",
      naechster: s.id === naechster,
      hinweis,
      aktion: s.state === "done" || gesperrt ? null : <>{verweis(zielFuer(s, stand.firstFundId), s.module ? t.modulAktion : (k?.aktion ?? t.modulAktion), s.id === naechster ? "primaer" : "sekundaer")}{mailLink}</>,
    };
  };
  const pflicht = stand.steps.filter((s) => !s.optional);
  const optional = stand.steps.filter((s) => s.optional);

  return (
    <section id="einrichtung" className="app-karte app-einrichtung__karte" aria-labelledby="einrichtung-titel">
      <div className="app-einrichtung__kopf">
        <Fortschrittsring wert={stand.done} max={stand.total} groesse={28} aria-label={fortschritt} />
        <div>
          <h2 id="einrichtung-titel" className="app-einrichtung__titel">{t.titel}</h2>
          <p className="app-einrichtung__beschreibung">{fertig ? t.fertig : fortschritt}</p>
        </div>
      </div>
      {!stand.preferences.welcomeSeen ? (
        <div className="app-einrichtung__willkommen">
          <p className="app-einrichtung__titel">{t.willkommen.titel}</p>
          <p className="app-einrichtung__beschreibung">{t.willkommen.text}</p>
          <div className="app-einrichtung__aktionen">
            <Button groesse="s" beschaeftigt={aktion.isPending} onClick={() => aktion.mutate("welcome_seen")}>{t.willkommen.start}</Button>
          </div>
        </div>
      ) : null}
      <Schrittliste aria-label={t.titel} schritte={pflicht.map(eintrag)} />
      {optional.length > 0 ? (
        <>
          <p className="app-einrichtung__gruppe">{t.optionalTitel}</p>
          <Schrittliste aria-label={t.optionalTitel} schritte={optional.map(eintrag)} />
        </>
      ) : null}
      <FehlerHinweis fehler={aktion.error} />
      <div className="app-einrichtung__aktionen app-einrichtung__aktionen--fuss">
        <Button groesse="s" variante="ruhig" beschaeftigt={aktion.isPending} onClick={() => aktion.mutate("snooze")}>{t.spaeter}</Button>
        <Button groesse="s" variante="ruhig" beschaeftigt={aktion.isPending} onClick={() => aktion.mutate("close")}>{t.schliessen}</Button>
      </div>
      <p className="app-einrichtung__beschreibung">{t.schliessenHilfe}{" "}
        <a href={href({ to: "/help/setup-list" })} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          navigiere({ to: "/help/setup-list" });
        }}>{t.hilfeLink}</a>
      </p>
    </section>
  );
}
