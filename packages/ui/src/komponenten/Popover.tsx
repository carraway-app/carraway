import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { klassen } from "../hilfen";
import { beobachtePopup, positionierePopup } from "../scrollen";

export interface PopoverProps {
  /** Inhalt des Auslösers (Text, Zeichen). */
  ausloeser: ReactNode;
  /** Name der Fläche für Screenreader; benennt auch den Auslöser, wenn `ausloeserLabel` fehlt. */
  "aria-label": string;
  ausloeserLabel?: string;
  /** Klassen des Auslöser-Buttons; ohne Angabe ein kleiner Sekundär-Button. */
  ausloeserKlasse?: string;
  /** Kante, an der die Fläche am Auslöser anliegt. */
  kante?: "rechts" | "links";
  /** Titel (Tooltip) des Auslösers, zum Beispiel die Erklärung. */
  title?: string;
  /** Zeigt am Auslöser an, dass etwas gesetzt ist. */
  aktiv?: boolean;
  className?: string;
  /** Klassen der Fläche (zum Beispiel für eine größere Breite). */
  flaechenKlasse?: string;
  /** Die Fläche öffnet über dem Auslöser, wenn dort Platz ist (Auslöser am unteren Rand). */
  nachOben?: boolean;
  /** Gesteuerter Zustand: Mit `offen` und `beiOffen` bestimmt der Aufrufer, ob die Fläche offen ist. */
  offen?: boolean;
  beiOffen?: (offen: boolean) => void;
  /** Beim Öffnen wandert der Fokus in die Fläche (erstes bedienbares Element); beim Schließen zurück zum Auslöser. */
  fokusEinfangen?: boolean;
  children: ReactNode;
}

/** Kleine Fläche am Auslöser für ein oder zwei Felder: Escape und Klick daneben schließen, der Fokus kehrt zurück. */
export function Popover({ ausloeser, "aria-label": ariaLabel, ausloeserLabel, ausloeserKlasse, kante = "rechts", title, aktiv, className, flaechenKlasse, nachOben, offen: gesteuert, beiOffen, fokusEinfangen, children }: PopoverProps) {
  const [eigen, setEigen] = useState(false);
  const offen = gesteuert ?? eigen;
  // Die zuletzt übergebene Funktion gilt auch in den Listenern des geöffneten Zustands (kein veralteter Stand).
  const beiOffenNeu = useRef(beiOffen);
  beiOffenNeu.current = beiOffen;
  const setOffen = useCallback((o: boolean) => {
    setEigen(o);
    beiOffenNeu.current?.(o);
  }, []);
  const huelle = useRef<HTMLDivElement>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  const flaeche = useRef<HTMLDivElement>(null);
  const id = useId();

  const schliessen = useCallback(() => {
    setOffen(false);
    knopf.current?.focus({ preventScroll: true });
  }, [setOffen]);

  function beiEscape(e: KeyboardEvent | ReactKeyboardEvent) {
    if (!offen || e.key !== "Escape" || e.defaultPrevented || ("nativeEvent" in e ? e.nativeEvent.isComposing : e.isComposing)) return;
    e.preventDefault();
    schliessen();
  }

  useLayoutEffect(() => {
    const anker = knopf.current;
    const popup = flaeche.current;
    if (!offen || !anker || !popup) return;
    return beobachtePopup(anker, popup, () => positionierePopup(anker, popup, { kante, nachOben: nachOben === true }));
  }, [offen, kante, nachOben]);

  useEffect(() => {
    if (!offen || !fokusEinfangen) return;
    flaeche.current?.querySelector<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled)")?.focus({ preventScroll: true });
  }, [offen, fokusEinfangen]);

  useEffect(() => {
    if (!offen) return;
    const beiKlick = (e: MouseEvent) => {
      if (huelle.current && e.target instanceof Node && !huelle.current.contains(e.target)) setOffen(false);
    };
    const beiTaste = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      schliessen();
    };
    document.addEventListener("mousedown", beiKlick);
    document.addEventListener("keydown", beiTaste);
    return () => {
      document.removeEventListener("mousedown", beiKlick);
      document.removeEventListener("keydown", beiTaste);
    };
  }, [offen, schliessen, setOffen]);

  return (
    <div ref={huelle} onKeyDown={beiEscape} className={klassen("cw-popover", kante === "links" && "cw-popover--links", className)}>
      <button
        ref={knopf}
        type="button"
        className={ausloeserKlasse ?? "cw-button cw-button--s cw-button--sekundaer"}
        aria-label={ausloeserLabel ?? ariaLabel}
        aria-expanded={offen}
        aria-controls={offen ? id : undefined}
        data-aktiv={aktiv || undefined}
        title={title}
        onClick={() => setOffen(!offen)}
      >
        {ausloeser}
      </button>
      {offen ? (
        <div ref={flaeche} id={id} role="group" aria-label={ariaLabel} className={klassen("cw-popover__flaeche", flaechenKlasse)}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
