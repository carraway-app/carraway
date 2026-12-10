import { useLayoutEffect, useRef } from "react";

/** Stellt nach dem Schließen des Detailbereichs die Liste am gewählten Auslöser wieder her. */
export function useDetailAusloeser(id: string | undefined) {
  const rueckkehr = useRef<{ element: HTMLElement | null; oben: number; links: number } | null>(null);
  const warOffen = useRef(Boolean(id));

  useLayoutEffect(() => {
    const ziel = rueckkehr.current;
    if (!id && warOffen.current && ziel) {
      window.scrollTo({ top: ziel.oben, left: ziel.links, behavior: "instant" });
      if (ziel.element?.isConnected) ziel.element.focus({ preventScroll: true });
      rueckkehr.current = null;
    }
    warOffen.current = Boolean(id);
  }, [id]);

  return (element: HTMLElement | null) => {
    rueckkehr.current = { element, oben: window.scrollY, links: window.scrollX };
  };
}
