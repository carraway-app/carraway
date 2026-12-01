import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useRouter, useRouterState, type NavigateOptions } from "@tanstack/react-router";
import { Button, ButtonLink, Fortschrittsring, Popover, Schrittliste, useUiSprache, type SchrittlistenEintrag } from "@carraway/ui";
import { einrichtungSichtbar, useEinrichtung, useEinrichtungAktion, type EinrichtungSchritt, type EinrichtungStand } from "../api/onboarding";
import { useT } from "../i18n";
import { useRechte } from "../lib/rechte";
import { FehlerHinweis } from "./FehlerHinweis";

/**
 * Einrichtungsliste unten links in der Seitenleiste (nur globale Verwalter): Fortschrittsring mit „Einrichtung · 3 von 5“, ein Klick öffnet die
 * Checkliste. Der Zustand kommt vom Server (aus den Daten abgeleitet, nie abgehakt) und lädt nach Schreibaktionen, Seitenwechseln und beim Öffnen neu.
 * Beim ersten Login erscheint ein kurzes Willkommen, das nichts blockiert. Später erinnern und Schließen gelten je Person.
 */

type Ansicht = "willkommen" | "liste";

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
    default: return { to: "/reports", search: {} };
  }
}

export default function Einrichtungsliste({ schmal }: { schmal?: boolean }) {
  const { ich } = useRechte();
  const verwalter = ich?.globalVerwalter === true;
  const abfrage = useEinrichtung(verwalter);
  const aktion = useEinrichtungAktion();
  const router = useRouter();
  const pfad = useRouterState({ select: (s) => s.location.pathname });
  const [ansicht, setAnsicht] = useState<Ansicht | null>(null);
  const willkommenGezeigt = useRef(false);
  const stand = abfrage.data;

  // Nach einem Seitenwechsel neu laden: Fonds, Beteiligungen und Benutzer entstehen auf anderen Seiten.
  const { refetch } = abfrage;
  useEffect(() => {
    if (verwalter) void refetch();
  }, [pfad, verwalter, refetch]);

  // Erster Login: ein kurzes Willkommen, einmal je Person, ohne den Fokus zu nehmen.
  useEffect(() => {
    if (stand && !willkommenGezeigt.current && !stand.preferences.welcomeSeen && einrichtungSichtbar(stand)) {
      willkommenGezeigt.current = true;
      setAnsicht("willkommen");
    }
  }, [stand]);

  if (!verwalter || !stand || !einrichtungSichtbar(stand)) return abfrage.isPending && verwalter ? <div className="app-einrichtung app-einrichtung--platz" aria-hidden="true" /> : null;
  return <Inhalt stand={stand} schmal={schmal === true} ansicht={ansicht} setAnsicht={setAnsicht} aktion={aktion} navigiere={(z) => void router.navigate(z)} href={(z) => router.buildLocation(z).href} />;
}

function Inhalt({ stand, schmal, ansicht, setAnsicht, aktion, navigiere, href }: {
  stand: EinrichtungStand; schmal: boolean; ansicht: Ansicht | null; setAnsicht: (a: Ansicht | null) => void;
  aktion: ReturnType<typeof useEinrichtungAktion>; navigiere: (z: NavigateOptions) => void; href: (z: NavigateOptions) => string;
}) {
  const t = useT().onboarding;
  const sprache = useUiSprache();
  const fertig = stand.done === stand.total;
  const text = fertig ? t.ausloeserFertig : t.ausloeser(stand.done, stand.total);
  const fortschritt = t.fortschritt(stand.done, stand.total);
  const offen = ansicht !== null;

  const naechster = stand.steps.find((s) => !s.optional && s.state === "open")?.id;
  const schliesseAnsicht = (o: boolean) => {
    if (o) return setAnsicht("liste");
    // Das Willkommen gilt als gesehen, sobald es geschlossen wird (Escape, Klick daneben, „Später“).
    if (ansicht === "willkommen" && !aktion.isPending) aktion.mutate("welcome_seen");
    setAnsicht(null);
  };

  const eintrag = (s: EinrichtungSchritt): SchrittlistenEintrag => {
    const k = t.schritte[s.id];
    const titel = s.module ? s.module.title[sprache] : (k?.titel ?? s.id);
    const ziel = zielFuer(s, stand.firstFundId);
    const link = (beschriftung: string, primaer: boolean) => (
      <ButtonLink variante={primaer ? "primaer" : "sekundaer"} groesse="s" href={href(ziel)} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        setAnsicht(null);
        navigiere(ziel);
      }}>{beschriftung}</ButtonLink>
    );
    const gesperrt = s.state === "unavailable";
    const hinweis = s.reason === "mail_untested" ? k?.untested : s.reason === "mail_missing" ? k?.mailMissing : s.reason ? t.gruende[s.reason] : undefined;
    const mailLink = s.reason === "mail_missing" ? (
      <ButtonLink variante="ruhig" groesse="s" href={href({ to: "/administration", search: { tab: "mail" } })} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        e.preventDefault();
        setAnsicht(null);
        navigiere({ to: "/administration", search: { tab: "mail" } });
      }}>{k?.mailEinrichten}</ButtonLink>
    ) : null;
    return {
      id: s.id, titel, optional: s.optional,
      beschreibung: s.module ? s.module.description[sprache] : k?.text,
      zustand: s.state === "done" ? "erledigt" : gesperrt ? "gesperrt" : "offen",
      naechster: s.id === naechster,
      hinweis,
      aktion: s.state === "done" || gesperrt ? null : <>{link(s.module ? t.modulAktion : (k?.aktion ?? t.modulAktion), s.id === naechster)}{mailLink}</>,
    };
  };
  const pflicht = stand.steps.filter((s) => !s.optional);
  const optional = stand.steps.filter((s) => s.optional);

  return (
    <div className="app-einrichtung" data-schmal={schmal ? "ja" : undefined}>
      <Popover
        aria-label={t.titel}
        ausloeserLabel={text}
        title={schmal ? text : undefined}
        ausloeserKlasse="app-einrichtung__knopf"
        kante="links"
        nachOben
        flaechenKlasse="app-einrichtung__flaeche"
        offen={offen}
        beiOffen={schliesseAnsicht}
        fokusEinfangen={ansicht === "liste"}
        ausloeser={<>
          <span aria-hidden="true"><Fortschrittsring wert={stand.done} max={stand.total} aria-label={fortschritt} /></span>
          {schmal ? null : <span className="app-einrichtung__text">{text}</span>}
        </>}
      >
        {ansicht === "willkommen" ? (
          <div className="app-einrichtung__willkommen">
            <p className="app-einrichtung__titel">{t.willkommen.titel}</p>
            <p className="app-einrichtung__beschreibung">{t.willkommen.text}</p>
            <div className="app-einrichtung__aktionen">
              <Button groesse="s" onClick={() => { aktion.mutate("welcome_seen"); setAnsicht("liste"); }}>{t.willkommen.start}</Button>
              <Button groesse="s" variante="ruhig" onClick={() => schliesseAnsicht(false)}>{t.willkommen.spaeter}</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="app-einrichtung__kopf">
              <Fortschrittsring wert={stand.done} max={stand.total} groesse={28} aria-label={fortschritt} />
              <div>
                <p className="app-einrichtung__titel">{t.titel}</p>
                <p className="app-einrichtung__beschreibung">{fertig ? t.fertig : fortschritt}</p>
              </div>
            </div>
            <Schrittliste aria-label={t.titel} schritte={pflicht.map(eintrag)} />
            {optional.length > 0 ? (
              <>
                <p className="app-einrichtung__gruppe">{t.optionalTitel}</p>
                <Schrittliste aria-label={t.optionalTitel} schritte={optional.map(eintrag)} />
              </>
            ) : null}
            <FehlerHinweis fehler={aktion.error} />
            <div className="app-einrichtung__aktionen app-einrichtung__aktionen--fuss">
              <Button groesse="s" variante="ruhig" disabled={aktion.isPending} onClick={() => { aktion.mutate("snooze"); setAnsicht(null); }}>{t.spaeter}</Button>
              <Button groesse="s" variante="ruhig" disabled={aktion.isPending} onClick={() => { aktion.mutate("close"); setAnsicht(null); }}>{t.schliessen}</Button>
            </div>
            <p className="app-einrichtung__beschreibung">{t.schliessenHilfe}{" "}
              <a href={href({ to: "/help/setup-list" })} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                setAnsicht(null);
                navigiere({ to: "/help/setup-list" });
              }}>{t.hilfeLink}</a>
            </p>
          </>
        )}
      </Popover>
    </div>
  );
}
