import { useId, type HTMLAttributes, type ReactNode } from "react";
import { klassen } from "../hilfen";

/**
 * Seitenraster mit Randspalte (Bogen): nimmt `<Abschnitt />`-Blöcke untereinander auf. Der erste Abschnitt beginnt mit der Abschnittslinie
 * in Textfarbe, jeder weitere mit einer Haarlinie. Auf schmalen Breiten klappt die Randspalte über den Inhalt.
 */
export function Seitenraster({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={klassen("cw-seitenraster", className)} {...rest} />;
}

export interface AbschnittProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  /** Name des Abschnitts in der Randspalte (Newsreader). */
  titel?: ReactNode;
  /** Überschriftenebene des Titels (Standard 2). */
  ebene?: 2 | 3;
  /** Große Marke statt oder über dem Titel, zum Beispiel der Buchstabe eines Kriteriums („A“). */
  marke?: ReactNode;
  /** Kurze Angabe unter dem Titel (Stand, Datum, Zustand). */
  unterzeile?: ReactNode;
  /** Weitere Randnotizen und Hinweise in der Randspalte, zum Beispiel `<Randnotiz />`. */
  rand?: ReactNode;
  /** Leise Aktionen des Abschnitts in der Randspalte unter dem Titel. */
  aktionen?: ReactNode;
  /** Beginnt mit der Abschnittslinie in Textfarbe, auch außerhalb eines `<Seitenraster />` oder nicht an erster Stelle. */
  erster?: boolean;
}

/**
 * Abschnitt einer Seite: links die Randspalte mit Abschnittsname, kurzer Angabe, Aktionen und Randnotizen, rechts der Inhalt. Fließtext im
 * Inhalt bleibt bei rund 70 Zeichen Breite; Tabellen, Felder und Raster nutzen die ganze Breite. Ohne Titel und Marke trägt der Abschnitt
 * keinen Namen (dann `aria-label` mitgeben, wenn er als Region auffindbar sein soll).
 */
export function Abschnitt({ titel, ebene = 2, marke, unterzeile, rand, aktionen, erster, className, children, ...rest }: AbschnittProps) {
  const id = useId();
  const Titel = ebene === 2 ? "h2" : "h3";
  const benannt = Boolean(titel);
  return (
    <section className={klassen("cw-abschnitt", erster && "cw-abschnitt--erster", className)} aria-labelledby={benannt ? id : undefined} {...rest}>
      <div className="cw-abschnitt__rand">
        {marke ? <span className="cw-abschnitt__marke">{marke}</span> : null}
        {titel ? (
          <Titel id={id} className="cw-abschnitt__titel">
            {titel}
          </Titel>
        ) : null}
        {unterzeile ? <p className="cw-abschnitt__unterzeile">{unterzeile}</p> : null}
        {aktionen ? <div className="cw-abschnitt__aktionen">{aktionen}</div> : null}
        {rand}
      </div>
      <div className="cw-abschnitt__inhalt">{children}</div>
    </section>
  );
}

export interface RandnotizProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  /** `fehler` zeichnet den Strich in Fehlerrot (fehlende Angabe, die eine Berechnung verhindert). */
  ton?: "hinweis" | "fehler";
  /** Eine leise Aktion unter der Notiz (zum Beispiel ein ruhiger Knopf). */
  aktion?: ReactNode;
}

/** Randnotiz: Hinweis am Rand mit Strich im Akzent statt in einem Kasten. */
export function Randnotiz({ ton = "hinweis", aktion, className, children, ...rest }: RandnotizProps) {
  return (
    <div className={klassen("cw-randnotiz", ton === "fehler" && "cw-randnotiz--fehler", className)} {...rest}>
      <p>{children}</p>
      {aktion}
    </div>
  );
}
