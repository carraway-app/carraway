import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** Bereiche, deren Bedienelemente nur ein Zeichen zeigen: Bereichsleiste und eingeklappte Seitenleiste. */
const NUR_ZEICHEN = ".app-gebiete, .app-seitenleiste[data-schmal]";

/**
 * Sofortiger Hinweis für Bedienelemente, die nur ein Zeichen zeigen: bei Zeiger und Tastaturfokus erscheint der Name (`data-hinweis`, für Knöpfe
 * fremder Bausteine `data-hinweis-knopf` an einem umgebenden Element, sonst
 * `aria-label`) rechts neben dem Element, ohne die Verzögerung des nativen `title`. Der Hinweis liegt fest über der Seite und wird von keinem
 * Scrollbereich abgeschnitten; bei offenem Menü des Knopfs entfällt er. Er wiederholt nur den zugänglichen Namen und ist für Screenreader verborgen.
 */
export function Hinweisgeber() {
  const [hinweis, setHinweis] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const zeigen = (e: Event) => {
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>("a, button") : null;
      const text = el && !el.closest('[role="menu"]') && el.getAttribute("aria-expanded") !== "true" && el.closest(NUR_ZEICHEN) ? (el.dataset.hinweis ?? el.closest<HTMLElement>("[data-hinweis-knopf]")?.dataset.hinweisKnopf ?? el.getAttribute("aria-label")) : null;
      if (!el || !text) return setHinweis(null);
      const r = el.getBoundingClientRect();
      setHinweis({ text, x: r.right + 8, y: r.top + r.height / 2 });
    };
    const weg = () => setHinweis(null);
    const beiTaste = (e: KeyboardEvent) => {
      if (e.key === "Escape") weg();
    };
    document.addEventListener("pointerover", zeigen);
    document.addEventListener("focusin", zeigen);
    document.addEventListener("focusout", weg);
    document.addEventListener("pointerdown", weg);
    document.addEventListener("scroll", weg, true);
    document.addEventListener("keydown", beiTaste);
    return () => {
      document.removeEventListener("pointerover", zeigen);
      document.removeEventListener("focusin", zeigen);
      document.removeEventListener("focusout", weg);
      document.removeEventListener("pointerdown", weg);
      document.removeEventListener("scroll", weg, true);
      document.removeEventListener("keydown", beiTaste);
    };
  }, []);
  return hinweis
    ? createPortal(
        <div className="app-hinweis" aria-hidden="true" style={{ left: hinweis.x, top: hinweis.y }}>
          {hinweis.text}
        </div>,
        document.body,
      )
    : null;
}
