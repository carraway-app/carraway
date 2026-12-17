/** Schiebt nur diesen Scrollbereich, bis das Ziel sichtbar ist. */
export function zeigeImScrollbereich(bereich: HTMLElement, ziel: HTMLElement) {
  const oben = bereich.getBoundingClientRect().top + bereich.clientTop;
  const unten = oben + bereich.clientHeight;
  const rechteck = ziel.getBoundingClientRect();
  if (rechteck.top < oben) bereich.scrollTop += rechteck.top - oben;
  else if (rechteck.bottom > unten) bereich.scrollTop += rechteck.bottom - unten;
}

interface PopupPosition {
  kante?: "links" | "rechts";
  nachOben?: boolean;
  ankerbreite?: boolean;
}

// Die feste Navigation liegt über dem Seitenkopf. Auch portierte Listen richten sich nach dem Bereich des Auslösers.
const popupBereich = (anker: HTMLElement) => anker.closest("[data-popup-bereich]");

/** Begrenzt eine feste Fläche auf den sichtbaren Ausschnitt und wechselt bei Platzmangel die Seite. */
export function positionierePopup(anker: HTMLElement, flaeche: HTMLElement, { kante = "links", nachOben = false, ankerbreite = false }: PopupPosition = {}) {
  const rand = 8;
  const abstand = 4;
  const ausschnitt = window.visualViewport;
  const sichtLinks = ausschnitt?.offsetLeft ?? 0;
  const bereich = popupBereich(anker)?.getBoundingClientRect();
  const links = Math.max(sichtLinks, bereich?.left ?? 0) + rand;
  const sichtOben = ausschnitt?.offsetTop ?? 0;
  const dialog = anker.closest(".cw-dialoghintergrund")?.getBoundingClientRect();
  const oben = Math.max(sichtOben, dialog?.top ?? 0) + rand;
  const sichtRechts = sichtLinks + (ausschnitt?.width ?? (document.documentElement.clientWidth || window.innerWidth));
  const rechts = Math.min(sichtRechts, bereich?.right ?? sichtRechts) - rand;
  const sichtUnten = sichtOben + (ausschnitt?.height ?? (document.documentElement.clientHeight || window.innerHeight));
  const unten = Math.min(sichtUnten, dialog?.bottom ?? sichtUnten) - rand;
  const r = anker.getBoundingClientRect();
  const platzOben = Math.max(0, r.top - oben - abstand);
  const platzUnten = Math.max(0, unten - r.bottom - abstand);
  flaeche.style.setProperty("--cw-popup-breite", `${Math.max(0, rechts - links)}px`);
  if (ankerbreite) flaeche.style.width = `${r.width}px`;
  const bedarf = flaeche.scrollHeight + flaeche.offsetHeight - flaeche.clientHeight;
  const ueberAnker = nachOben
    ? bedarf <= platzOben || platzOben > platzUnten
    : bedarf > platzUnten && platzOben > platzUnten;
  flaeche.style.setProperty("--cw-popup-hoehe", `${ueberAnker ? platzOben : platzUnten}px`);
  const x = kante === "links" ? r.left : r.right - flaeche.offsetWidth;
  const y = ueberAnker ? r.top - abstand - flaeche.offsetHeight : r.bottom + abstand;
  flaeche.style.left = `${Math.max(links, Math.min(x, rechts - flaeche.offsetWidth))}px`;
  flaeche.style.top = `${Math.max(oben, Math.min(y, unten - flaeche.offsetHeight))}px`;
}

/** Reagiert auf Platzwechsel und nachgeladene Inhalte. Scrollen innerhalb der Fläche bewegt den Anker nicht. */
export function beobachtePopup(anker: HTMLElement, flaeche: HTMLElement, positionieren: () => void, beiAussenScroll = positionieren) {
  const beiScroll = (e: Event) => {
    if (e.target instanceof Node && !flaeche.contains(e.target)) beiAussenScroll();
  };
  const ausschnitt = window.visualViewport;
  const groesse = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(positionieren);
  positionieren();
  const bereich = popupBereich(anker);
  if (bereich) groesse?.observe(bereich);
  groesse?.observe(anker);
  groesse?.observe(flaeche);
  document.addEventListener("scroll", beiScroll, true);
  window.addEventListener("resize", positionieren);
  ausschnitt?.addEventListener("resize", positionieren);
  ausschnitt?.addEventListener("scroll", positionieren);
  return () => {
    groesse?.disconnect();
    document.removeEventListener("scroll", beiScroll, true);
    window.removeEventListener("resize", positionieren);
    ausschnitt?.removeEventListener("resize", positionieren);
    ausschnitt?.removeEventListener("scroll", positionieren);
  };
}
