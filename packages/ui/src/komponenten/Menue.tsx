import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { klassen } from "../hilfen";
import { CheckIcon } from "../icons";
import { beobachtePopup, positionierePopup, zeigeImScrollbereich } from "../scrollen";

export interface MenueEintrag {
  id: string;
  label: ReactNode;
  icon?: ReactNode;
  /** Mit Adresse wird der Eintrag ein Link; `onClick` kann die Navigation übernehmen (Router). */
  href?: string;
  onClick?: (e: MouseEvent<HTMLElement>) => void;
  gefahr?: boolean;
  deaktiviert?: boolean;
  /** Auswahleintrag (zum Beispiel die Sprache): `true` markiert den gewählten, `false` die anderen. */
  ausgewaehlt?: boolean;
  /** Linie über dem Eintrag. */
  trennerDavor?: boolean;
  /** Der Link öffnet in einem neuen Tab. */
  extern?: boolean;
  /** Zwischenüberschrift über dem Eintrag. */
  gruppe?: string;
}

export interface MenueProps {
  /** Inhalt des Auslösers (Zeichen, Name, Avatar). */
  ausloeser: ReactNode;
  /** Name des Menüs für Screenreader (und des Auslösers, wenn er nur ein Zeichen zeigt). */
  "aria-label": string;
  eintraege: MenueEintrag[];
  /** Kopf im Menü (zum Beispiel Name und Adresse), ohne Funktion. */
  kopf?: ReactNode;
  /** Eigener Block unter dem Kopf mit sichtbarer Beschriftung (zum Beispiel ein `MenueSegment` für das Thema; es trägt seinen Namen selbst); seine Schaltflächen sind Menüeinträge (`menuitemradio`) und lassen das Menü offen. */
  block?: { label: string; inhalt: ReactNode };
  /** Fuß im Menü (zum Beispiel die Version), ohne Funktion. */
  fuss?: ReactNode;
  /** Das Menü klappt nach unten (Standard, rechtsbündig) oder nach oben auf (für Auslöser am unteren Rand). */
  richtung?: "unten" | "oben";
  /** Kante, an der das Menü am Auslöser anliegt. */
  kante?: "rechts" | "links";
  /** Name des Auslösers, wenn er sichtbaren Text trägt (der Name muss den Text enthalten); sonst gilt `aria-label`. */
  ausloeserLabel?: string;
  /** Klassen des Auslöser-Buttons; ohne Angabe ein schlichter Icon-Button. */
  ausloeserKlasse?: string;
  /** Titel (Tooltip) des Auslösers. */
  title?: string;
  className?: string;
  /** Im Dokument positionieren, damit ein scrollender Container die Liste nicht abschneidet. */
  portal?: boolean;
}

/**
 * Auslöser mit aufklappendem Menü (`role="menu"`): Pfeiltasten, Pos1/Ende, Escape schließt und gibt den Fokus zurück,
 * Tab und Klick daneben schließen. Einträge sind Buttons oder Links.
 */
export function Menue({ ausloeser, "aria-label": ariaLabel, eintraege, kopf, block, fuss, richtung = "unten", kante = "rechts", ausloeserLabel, ausloeserKlasse, title, className, portal = false }: MenueProps) {
  const [offen, setOffen] = useState(false);
  const [portalZiel, setPortalZiel] = useState<HTMLElement | null>(null);
  const huelle = useRef<HTMLDivElement>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  const startFokus = useRef<"erster" | "letzter" | null>(null);
  const id = useId();
  const eintragElemente = () => Array.from(liste.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? []);

  useEffect(() => {
    if (!offen) return;
    const klickEreignis = portal ? "pointerdown" : "mousedown";
    const beiKlick = (e: globalThis.MouseEvent) => {
      if (!(e.target instanceof Node) || huelle.current?.contains(e.target) || liste.current?.contains(e.target)) return;
      if (portal && liste.current?.contains(document.activeElement)) knopf.current?.focus({ preventScroll: true });
      setOffen(false);
    };
    // Escape schließt von überall aus, auch wenn der Fokus noch auf dem Auslöser liegt (Öffnen per Maus).
    const beiTaste = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      setOffen(false);
      knopf.current?.focus({ preventScroll: true });
    };
    document.addEventListener(klickEreignis, beiKlick);
    document.addEventListener("keydown", beiTaste);
    return () => {
      document.removeEventListener(klickEreignis, beiKlick);
      document.removeEventListener("keydown", beiTaste);
    };
  }, [offen, portal]);

  useLayoutEffect(() => {
    const el = liste.current;
    const ausloeser = knopf.current;
    if (!offen || !el || !ausloeser) return;
    const scrollRahmen = ausloeser.closest<HTMLElement>('[tabindex="0"]');
    const scrollStart = { links: scrollRahmen?.scrollLeft, oben: scrollRahmen?.scrollTop };
    let letztePosition = ausloeser.getBoundingClientRect();
    const positionieren = () => {
      letztePosition = ausloeser.getBoundingClientRect();
      positionierePopup(ausloeser, el, { kante: richtung === "oben" ? "links" : kante, nachOben: richtung === "oben" });
    };
    const beobachtungBeenden = beobachtePopup(ausloeser, el, positionieren, () => {
      if (!portal) return positionieren();
      const anker = ausloeser.getBoundingClientRect();
      // Der Fokus auf den Auslöser kann beim Öffnen noch ein Scroll-Ereignis auslösen.
      if (anker.x === letztePosition.x && anker.y === letztePosition.y && scrollRahmen?.scrollLeft === scrollStart.links && scrollRahmen?.scrollTop === scrollStart.oben) return;
      if (el.contains(document.activeElement)) (scrollRahmen ?? ausloeser).focus({ preventScroll: true });
      setOffen(false);
    });
    if (startFokus.current) {
      const elemente = Array.from(el.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])'));
      fokussiere(startFokus.current === "erster" ? elemente[0] : elemente.at(-1));
    }
    return beobachtungBeenden;
  }, [offen, portal, kante, richtung]);

  function fokussiere(ziel: HTMLElement | undefined) {
    if (!ziel || !liste.current) return;
    ziel.focus({ preventScroll: true });
    zeigeImScrollbereich(liste.current, ziel);
  }

  function beiAusloeserTaste(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "Escape" && offen) {
      e.preventDefault();
      setOffen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      startFokus.current = e.key === "ArrowDown" ? "erster" : "letzter";
      if (offen) {
        const elemente = eintragElemente();
        fokussiere(startFokus.current === "erster" ? elemente[0] : elemente.at(-1));
      } else {
        oeffne(e.currentTarget);
      }
    }
  }

  function oeffne(ausloeser: HTMLButtonElement) {
    // Im Dialog bleibt das Menü im modalen Bereich und über dessen Inhalt sichtbar.
    if (portal) setPortalZiel(ausloeser.closest<HTMLElement>('[role="dialog"][aria-modal="true"]') ?? document.body);
    setOffen(true);
  }

  function beiListenTaste(e: KeyboardEvent<HTMLDivElement>) {
    const elemente = eintragElemente();
    const index = elemente.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setOffen(false);
      knopf.current?.focus({ preventScroll: true });
    } else if (e.key === "Tab") {
      if (portal) knopf.current?.focus({ preventScroll: true });
      setOffen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      fokussiere(elemente[(index + 1) % elemente.length]);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      fokussiere(elemente[(index - 1 + elemente.length) % elemente.length]);
    } else if (e.key === "Home") {
      e.preventDefault();
      fokussiere(elemente[0]);
    } else if (e.key === "End") {
      e.preventDefault();
      fokussiere(elemente.at(-1));
    }
  }

  function waehle(eintrag: MenueEintrag, e: MouseEvent<HTMLElement>) {
    if (eintrag.deaktiviert) {
      e.preventDefault();
      return;
    }
    if (portal) knopf.current?.focus({ preventScroll: true });
    eintrag.onClick?.(e);
    setOffen(false);
    // Der Fokus kehrt zum Auslöser zurück, außer der Eintrag hat die Seite gewechselt.
    if (!portal) knopf.current?.focus({ preventScroll: true });
  }

  const listenInhalt = offen ? (
        <div ref={liste} id={id} role="menu" tabIndex={-1} aria-label={ariaLabel} className={klassen("cw-menue__liste", portal && "cw-menue__liste--portal")} onKeyDown={beiListenTaste}>
          {kopf ? <div className="cw-menue__kopf">{kopf}</div> : null}
          {block ? (
            <div role="none" className="cw-menue__block">
              <span className="cw-menue__gruppe" aria-hidden="true">
                {block.label}
              </span>
              {block.inhalt}
            </div>
          ) : null}
          {eintraege.map((e) => {
            const rolle = e.ausgewaehlt === undefined ? "menuitem" : "menuitemradio";
            const gemeinsam = {
              role: rolle,
              "aria-checked": e.ausgewaehlt === undefined ? undefined : e.ausgewaehlt,
              "aria-disabled": e.deaktiviert ? true : undefined,
              className: klassen("cw-menue__eintrag", e.gefahr && "cw-menue__eintrag--gefahr"),
              tabIndex: -1,
              onClick: (ev: MouseEvent<HTMLElement>) => waehle(e, ev),
            } as const;
            return (
              <div key={e.id} role="none">
                {e.trennerDavor ? <div className="cw-menue__trenner" role="separator" /> : null}
                {e.gruppe ? <span className="cw-menue__gruppe">{e.gruppe}</span> : null}
                {e.href ? (
                  <a {...gemeinsam} href={e.href} {...(e.extern ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                    {e.icon}
                    {e.label}
                  </a>
                ) : (
                  <button {...gemeinsam} type="button" disabled={e.deaktiviert}>
                    {e.icon}
                    {e.label}
                    {e.ausgewaehlt ? <CheckIcon className="cw-menue__haken" /> : null}
                  </button>
                )}
              </div>
            );
          })}
          {fuss ? <div className="cw-menue__fuss">{fuss}</div> : null}
        </div>
  ) : null;
  return (
    <div ref={huelle} className={klassen("cw-menue", `cw-menue--${richtung}`, block && "cw-menue--mit-block", kante === "links" && "cw-menue--links", className)}>
      <button
        ref={knopf}
        type="button"
        className={ausloeserKlasse ?? "cw-button cw-button--sekundaer cw-button--icon"}
        aria-label={ausloeserLabel ?? ariaLabel}
        title={title}
        aria-haspopup="menu"
        aria-expanded={offen}
        aria-controls={offen ? id : undefined}
        onClick={(e) => {
          startFokus.current = portal ? "erster" : null;
          if (offen) setOffen(false);
          else oeffne(e.currentTarget);
        }}
        onKeyDown={beiAusloeserTaste}
      >
        {ausloeser}
      </button>
      {portal && portalZiel && listenInhalt ? createPortal(listenInhalt, portalZiel) : listenInhalt}
    </div>
  );
}
