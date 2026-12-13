import { useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import { klassen } from "../hilfen";
import { DotsThreeIcon } from "../icons/DotsThree";
import { useUiTexte } from "../sprache";
import { Menue, type MenueEintrag } from "./Menue";
import { InfoKnopf } from "./InfoKnopf";

export interface SeitenkopfProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  /** Kurze Angaben hinter dem Titel in derselben Zeile: Zugehörigkeit, Art, Stand (Links erlaubt). */
  meta?: ReactNode;
  /** Titel der Seite (Ebene 1), einmal je Seite. */
  titel: ReactNode;
  /** Zweck der Seite in einem Satz, als eigene Zeile unter dem Titel. Längere Erklärungen gehören in `info`. */
  untertitel?: ReactNode;
  /** Status des Objekts direkt hinter dem Titel (zum Beispiel ein `<Status />`). */
  status?: ReactNode;
  /** Stichtag-Menü und zugehörige Zeitwahl, rechts vor den Aktionen. */
  zeitbezug?: ReactNode;
  /** Die Hauptaktion der Seite (eine Schaltfläche, ganz rechts); alles Weitere gehört in `mehr`. */
  aktionen?: ReactNode;
  /** Weitere Aktionen im Menü „⋯“, sichtbar auf der Seite (nie nur über die Suche). */
  mehr?: MenueEintrag[];
  /** Erklärtext der Seite hinter einem Info-Symbol neben dem Titel. */
  info?: ReactNode;
  /**
   * Sprache des Titels (`lang`), wenn er aus Daten kommt und nicht in der Sprache der Oberfläche steht.
   * Die Silbentrennung folgt dieser Sprache.
   */
  titelSprache?: string;
  /** Zugehörigkeit in der Titelzeile, gleich groß wie der Titel, aber leiser (zum Beispiel der Fonds einer Beteiligung). */
  zusatz?: ReactNode;
  /**
   * Zweizeiliger Kopf (Akten): Zeile 1 trägt Titel, Zusatz und rechts den Stichtag, Zeile 2 Status und kurze Angaben in kleinerer Schrift,
   * rechts daneben die Aktionen.
   * Der Titel bricht um statt abgekürzt zu werden; der Kopf liegt auf der Fläche und hebt sich vom Grund der Seite ab.
   */
  zweizeilig?: boolean;
}

/**
 * Kontextkopf: eine Zeile mit Titel, Status und kurzen Angaben links, rechts in fester Reihenfolge Stichtag-Menü, „⋯“ und die Hauptaktion ganz
 * außen. Ein `untertitel` steht als eigene Zeile unter dem Titel. Angaben, Links und das
 * Info-Symbol neben dem Titel stehen in kleinerer Schrift auf seiner Grundlinie. Mit `zweizeilig` stehen Status und Angaben in einer zweiten Zeile.
 * In der Anwendung bleibt er beim Scrollen unter der Kopfleiste stehen; Kennzahlen und Erklärungen darunter scrollen weg.
 */
export function Seitenkopf({ meta, titel, untertitel, status, zeitbezug, aktionen, mehr, info, titelSprache, zusatz, zweizeilig, className, ...rest }: SeitenkopfProps) {
  const t = useUiTexte();
  const mitMehr = Boolean(mehr && mehr.length > 0);
  const kopf = useRef<HTMLElement>(null);
  // Der Kopf ist unterschiedlich hoch (Titel in der Serifenschrift, Umbruch im zweizeiligen Kopf); stehende Reiter und Sprungmarken darunter
  // richten sich nach seiner gemessenen Höhe.
  useLayoutEffect(() => {
    const el = kopf.current;
    const eltern = el?.parentElement;
    if (!el || !eltern || typeof ResizeObserver === "undefined") return;
    const setze = () => eltern.style.setProperty("--kontextkopf-h", `${Math.ceil(el.getBoundingClientRect().height)}px`);
    setze();
    const beobachten = new ResizeObserver(setze);
    beobachten.observe(el);
    return () => {
      beobachten.disconnect();
      eltern.style.removeProperty("--kontextkopf-h");
    };
  }, [zweizeilig]);
  const angaben = (
    <>
      {status ? <span className="cw-seitenkopf__status">{status}</span> : null}
      {zweizeilig ? null : info ? <InfoKnopf>{info}</InfoKnopf> : null}
      {meta ? <div className="cw-seitenkopf__meta">{meta}</div> : null}
    </>
  );
  const aktionsleiste = (mitZeit: boolean) =>
    (mitZeit && zeitbezug) || aktionen || mitMehr ? (
      <div className="cw-seitenkopf__aktionen">
        {mitZeit && zeitbezug ? <div className="cw-seitenkopf__zeitbezug">{zeitbezug}</div> : null}
        {mitMehr ? <Menue aria-label={t.weitereAktionen} title={t.weitereAktionen} ausloeserKlasse="cw-button cw-button--sekundaer cw-button--s cw-seitenkopf__mehr" ausloeser={<DotsThreeIcon size={18} />} eintraege={mehr!} /> : null}
        {aktionen}
      </div>
    ) : null;
  const unterzeileText = untertitel ? <p className="cw-seitenkopf__untertitel">{untertitel}</p> : null;
  const titelzeile = (
    <div className="cw-seitenkopf__text">
      <h1 className="cw-seitenkopf__titel" lang={titelSprache}>
        {titel}
      </h1>
      {zusatz ? <div className="cw-seitenkopf__zusatz">{zusatz}</div> : null}
      {zweizeilig ? (info ? <InfoKnopf>{info}</InfoKnopf> : null) : angaben}
    </div>
  );
  if (!zweizeilig) {
    return (
      <header ref={kopf} className={klassen("cw-seitenkopf", Boolean(untertitel) && "cw-seitenkopf--mit-untertitel", className)} {...rest}>
        {unterzeileText ? (
          <div className="cw-seitenkopf__block">
            {titelzeile}
            {unterzeileText}
          </div>
        ) : (
          titelzeile
        )}
        {aktionsleiste(true)}
      </header>
    );
  }
  return (
    <header ref={kopf} className={klassen("cw-seitenkopf", "cw-seitenkopf--zweizeilig", className)} {...rest}>
      <div className="cw-seitenkopf__zeile">
        {titelzeile}
        {zeitbezug ? <div className="cw-seitenkopf__zeitbezug">{zeitbezug}</div> : null}
      </div>
      {unterzeileText}
      <div className="cw-seitenkopf__zeile">
        {status || meta ? <div className="cw-seitenkopf__unterzeile">{angaben}</div> : <span />}
        {aktionsleiste(false)}
      </div>
    </header>
  );
}
