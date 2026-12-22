import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { klassen } from "../hilfen";
import { useUiTexte } from "../sprache";
import { texte } from "../texte";
import { Button } from "./Button";
import { zeigeImScrollbereich } from "../scrollen";

const FOKUSSIERBAR = "a[href], button, input, select, textarea, [tabindex]";
const stapel: { dialog: HTMLElement; ausloeser: HTMLElement | null }[] = [];

function fokusziele(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOKUSSIERBAR)).filter((element) =>
    element.tabIndex >= 0 && !element.matches(":disabled, input[type=hidden]") &&
    !element.closest("[hidden], [inert]") &&
    (element.checkVisibility?.({ visibilityProperty: true }) ?? getComputedStyle(element).visibility !== "hidden"),
  );
}

function fokussiereDialog(dialog: HTMLElement) {
  (fokusziele(dialog)[0] ?? dialog).focus({ preventScroll: true });
}

/**
 * Gemeinsames Verhalten von Seitenpanel und Dialog: Fokus wandert hinein und bleibt beim Tabulator drin,
 * Escape und Klick auf den Hintergrund schließen, der Fokus kehrt zum Auslöser zurück.
 */
function useUeberlagerung(onSchliessen: () => void, anfangsfokus: SeitenpanelProps["anfangsfokus"]) {
  const panel = useRef<HTMLDivElement>(null);
  const fokusBeimOeffnen = useRef(anfangsfokus);
  const schliessen = useRef(onSchliessen);
  schliessen.current = onSchliessen;

  useEffect(() => {
    const dialog = panel.current;
    if (!dialog) return;
    const ausloeser = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const ebene = { dialog, ausloeser };
    const bisher = stapel.at(-1);
    stapel.push(ebene);
    const wunsch = dialog.querySelector<HTMLElement>("[data-anfangsfokus]");
    if (wunsch) wunsch.focus({ preventScroll: true });
    else if (fokusBeimOeffnen.current === "dialog") dialog.focus({ preventScroll: true });
    else fokussiereDialog(dialog);
    if (bisher) bisher.dialog.inert = true;
    const beiTaste = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || stapel.at(-1) !== ebene) return;
      if (e.key === "Escape") {
        e.preventDefault();
        schliessen.current();
      }
    };
    document.addEventListener("keydown", beiTaste);
    return () => {
      document.removeEventListener("keydown", beiTaste);
      const index = stapel.indexOf(ebene);
      const darueber = stapel[index + 1];
      stapel.splice(index, 1);
      if (darueber) {
        if (dialog.contains(darueber.ausloeser)) darueber.ausloeser = ebene.ausloeser;
        return;
      }
      const darunter = stapel.at(-1);
      if (darunter) darunter.dialog.inert = false;
      if (ebene.ausloeser?.isConnected && (!darunter || darunter.dialog.contains(ebene.ausloeser))) {
        ebene.ausloeser.focus({ preventScroll: true });
      }
      if (darunter && !darunter.dialog.contains(document.activeElement)) fokussiereDialog(darunter.dialog);
    };
  }, []);

  function haltFokus(e: ReactKeyboardEvent) {
    if (e.defaultPrevented || e.key !== "Tab" || !panel.current || stapel.at(-1)?.dialog !== panel.current) return;
    const elemente = fokusziele(panel.current);
    const ziel = e.shiftKey ? elemente.at(-1) : elemente[0];
    const rand = e.shiftKey ? elemente[0] : elemente.at(-1);
    if (document.activeElement === rand || !elemente.includes(document.activeElement as HTMLElement)) {
      e.preventDefault();
      const element = ziel ?? panel.current;
      element.focus({ preventScroll: true });
      zeigeImScrollbereich(element.closest<HTMLElement>(".cw-dialog__inhalt") ?? panel.current, element);
    }
  }
  return { panel, haltFokus };
}

/** Klicks auf diese Elemente ändern eine Eingabe, ohne ein `input`-Ereignis auszulösen. */
const WAHL = '[role="option"], [role="radio"], [role="switch"], [role="checkbox"], [aria-pressed="false"], [aria-checked="false"]';
/** Suche und Filter sind keine Eingaben, die verloren gehen können. */
const OHNE_SCHUTZ = '[data-kein-verwerfschutz], [role="search"], input[type="search"]';
const ABBRUCHTEXTE = new Set(Object.values(texte).flatMap((t) => [t.abbrechen, t.schliessen]));

type Nachfrage = { art: "schliessen" } | { art: "klick"; knopf: HTMLButtonElement };

/**
 * Merkt sich Eingaben im Dialog und fragt vor dem Verwerfen nach: bei Escape, Klick auf den Hintergrund und bei „Abbrechen“ oder „Schließen“
 * im Fuß (oder an Knöpfen mit `data-schliessen`). Schließt die Seite den Dialog selbst, etwa nach dem Speichern, fragt nichts nach.
 */
function useVerwerfschutz(onSchliessen: () => void, { verwerfschutz = "formular", ungespeichert, gespeichert }: Verwerfschutz) {
  const geaendert = useRef(false);
  const durchlassen = useRef(false);
  const element = useRef<HTMLDivElement | null>(null);
  const [nachfrage, setNachfrage] = useState<Nachfrage | null>(null);
  const [bestaetigt, setBestaetigt] = useState<Nachfrage | null>(null);

  const stand = useRef(gespeichert);
  useLayoutEffect(() => {
    if (Object.is(stand.current, gespeichert)) return;
    stand.current = gespeichert;
    geaendert.current = false;
  }, [gespeichert]);

  function hatEingaben() {
    if (verwerfschutz === "aus" || durchlassen.current) return false;
    if (ungespeichert !== undefined) return ungespeichert;
    // Ohne Formular im Dialog (etwa nach dem Speichern durch eine Erfolgsansicht ersetzt) ist nichts mehr zu verlieren.
    return geaendert.current && (verwerfschutz === "alle" || Boolean(element.current?.querySelector("form:not([role=search])")));
  }

  function merke(ziel: EventTarget | null) {
    if (!(ziel instanceof Element) || !element.current?.contains(ziel) || ziel.closest(OHNE_SCHUTZ)) return;
    if (verwerfschutz !== "alle" && !((ziel as HTMLInputElement).form ?? ziel.closest("form"))) return;
    geaendert.current = true;
  }

  // Eigene Eingabebausteine ohne Formularfeld (etwa eine sortierbare Liste) melden Änderungen mit `cw-eingabe`.
  useEffect(() => {
    const dialog = element.current;
    if (!dialog) return;
    const beiEingabe = (e: Event) => merke(e.target);
    dialog.addEventListener("cw-eingabe", beiEingabe);
    return () => dialog.removeEventListener("cw-eingabe", beiEingabe);
  });

  // Erst nach dem Schließen der Rückfrage ausführen, damit Fokus und Stapel wieder stimmen.
  useEffect(() => {
    if (!bestaetigt) return;
    setBestaetigt(null);
    durchlassen.current = true;
    if (bestaetigt.art === "klick") bestaetigt.knopf.click();
    else onSchliessen();
    durchlassen.current = false;
  }, [bestaetigt, onSchliessen]);

  const ereignisse = {
    onInputCapture: (e: { target: EventTarget }) => merke(e.target),
    onChangeCapture: (e: { target: EventTarget }) => merke(e.target),
    onDropCapture: (e: { target: EventTarget }) => merke(e.target),
    onKeyDownCapture: (e: ReactKeyboardEvent) => {
      if (e.key === "Enter" && (e.target as Element).getAttribute("aria-activedescendant")) merke(e.target);
    },
    onClickCapture: (e: ReactMouseEvent) => {
      const ziel = e.target as Element;
      if (!element.current?.contains(ziel)) return;
      const knopf = ziel.closest("button");
      const bricht = knopf && knopf.type !== "submit" && knopf.getAttribute("aria-disabled") !== "true" &&
        (knopf.hasAttribute("data-schliessen") || (knopf.closest(".cw-dialog__fuss") && ABBRUCHTEXTE.has(knopf.textContent?.trim() ?? "")));
      if (bricht && hatEingaben()) {
        e.preventDefault();
        e.stopPropagation();
        setNachfrage({ art: "klick", knopf });
        return;
      }
      if (ziel.closest(WAHL)) merke(ziel);
    },
  };

  return {
    element,
    ereignisse,
    nachfrage,
    versucheSchliessen: () => (hatEingaben() ? setNachfrage({ art: "schliessen" }) : onSchliessen()),
    weiter: () => setNachfrage(null),
    verwerfen: () => {
      setBestaetigt(nachfrage);
      setNachfrage(null);
    },
  };
}

export interface Verwerfschutz {
  /**
   * Welche Eingaben eine Rückfrage vor dem Schließen auslösen: in Formularen (Vorgabe), alle im Dialog (Eingaben ohne `<form>`)
   * oder keine (`"aus"`).
   */
  verwerfschutz?: "formular" | "alle" | "aus" | undefined;
  /** Die Seite weiß selbst, ob Eingaben offen sind; ersetzt die Erkennung im Dialog. */
  ungespeichert?: boolean | undefined;
  /** Ändert sich der Wert (etwa nach dem Speichern, wenn der Dialog offen bleibt), gelten die bisherigen Eingaben als gespeichert. */
  gespeichert?: unknown;
}

export interface SeitenpanelProps extends Verwerfschutz {
  /** Name für Screenreader; die Überschrift steht im Inhalt. */
  titel: string;
  onSchliessen: () => void;
  breit?: boolean;
  /** Fokus beim Öffnen auf den Dialog setzen, bevor ein Formularfeld betreten wird. */
  anfangsfokus?: "dialog";
  /** Schaltflächen im Fuß; ohne Angabe nur „Schließen“, bei Formularen „Abbrechen“. */
  aktionen?: ReactNode;
  /** Hauptaktion rechts neben „Schließen“ im Fuß (zum Beispiel „Speichern“ mit `form=` auf das Formular im Inhalt). Gilt nicht zusammen mit `aktionen`. */
  hauptaktion?: ReactNode;
  children: ReactNode;
}

/** Formulare und Detailansichten liefern ihre sichtbare Überschrift im Inhalt. */
export function Seitenpanel(props: SeitenpanelProps) {
  return <Dialogfenster {...props} titelImInhalt />;
}

export interface DialogProps extends SeitenpanelProps {
  /** Nur der Inhalt scrollt. Titel und Fuß bleiben sichtbar. */
  scrollbarerInhalt?: boolean;
}

export function Dialog(props: DialogProps) {
  return <Dialogfenster {...props} />;
}

function Dialogfenster({ titel, onSchliessen, breit, aktionen, hauptaktion, scrollbarerInhalt, anfangsfokus, children, titelImInhalt, rolle = "dialog", verwerfschutz, ungespeichert, gespeichert }: DialogProps & { titelImInhalt?: boolean; rolle?: "dialog" | "alertdialog" }) {
  const t = useUiTexte();
  const schutz = useVerwerfschutz(onSchliessen, { verwerfschutz, ungespeichert, gespeichert });
  const { panel, haltFokus } = useUeberlagerung(schutz.versucheSchliessen, anfangsfokus);
  const titelId = useId();
  const [hatFormular, setHatFormular] = useState(false);
  // Ohne Abhängigkeiten: Formulare erscheinen auch erst nach dem Laden; gleicher Wert rendert nicht neu.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    setHatFormular(Boolean(panel.current?.querySelector("form:not([role=search])")));
  });
  return createPortal(
    <div
      className="cw-ueberlagerung cw-dialoghintergrund"
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        schutz.versucheSchliessen();
      }}
    >
      <div
        {...schutz.ereignisse}
        ref={(el) => {
          panel.current = el;
          schutz.element.current = el;
        }}
        className={klassen("cw-dialog", breit && "cw-dialog--breit", (titelImInhalt || scrollbarerInhalt) && "cw-dialog--inhalt", scrollbarerInhalt && "cw-dialog--fester-titel")}
        role={rolle}
        tabIndex={-1}
        aria-modal="true"
        aria-label={titelImInhalt ? titel : undefined}
        aria-labelledby={titelImInhalt ? undefined : titelId}
        onKeyDown={haltFokus}
      >
        {titelImInhalt ? (
          <div className="cw-dialog__inhalt">{children}</div>
        ) : (
          <>
            <h2 id={titelId} className="cw-dialog__titel">{titel}</h2>
            {scrollbarerInhalt ? <div className="cw-dialog__inhalt">{children}</div> : children}
          </>
        )}
        <div className="cw-dialog__fuss">
          {aktionen ?? <><Button variante="sekundaer" onClick={onSchliessen}>{hatFormular || hauptaktion ? t.abbrechen : t.schliessen}</Button>{hauptaktion}</>}
        </div>
      </div>
      {schutz.nachfrage ? (
        <Dialogfenster titel={t.verwerfenTitel} rolle="alertdialog" verwerfschutz="aus" onSchliessen={schutz.weiter} aktionen={<>
          <Button variante="sekundaer" onClick={schutz.verwerfen}>{t.verwerfen}</Button>
          <Button data-anfangsfokus onClick={schutz.weiter}>{t.weiterBearbeiten}</Button>
        </>}>
          <p>{t.verwerfenText}</p>
        </Dialogfenster>
      ) : null}
    </div>,
    document.body,
  );
}
