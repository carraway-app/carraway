import type { HTMLAttributes, ReactNode } from "react";
import { klassen } from "../hilfen";
import { CheckIcon, LockIcon } from "../icons";
import { useUiTexte } from "../sprache";

export type SchrittlistenZustand = "erledigt" | "offen" | "gesperrt";

export interface SchrittlistenEintrag {
  id: string;
  titel: ReactNode;
  /** Kurze Erklärung unter dem Titel. */
  beschreibung?: ReactNode;
  zustand: SchrittlistenZustand;
  /** Der nächste Schritt wird hervorgehoben (`aria-current="step"`). */
  naechster?: boolean;
  optional?: boolean;
  /** Hinweis oder Grund (zum Beispiel warum der Schritt nicht verfügbar ist). */
  hinweis?: ReactNode;
  /** Sprung an die richtige Stelle, meist ein Link. */
  aktion?: ReactNode;
}

export interface SchrittlisteProps extends Omit<HTMLAttributes<HTMLOListElement>, "children"> {
  schritte: SchrittlistenEintrag[];
}

/**
 * Checkliste mit Erklärung je Schritt. Der Zustand steht in Zeichen (Haken, Schloss, Kreis) und in Text für Screenreader, nie nur in der Farbe;
 * der nächste Schritt trägt `aria-current="step"`. Anders als `Schrittfolge` sind die Schritte unabhängig voneinander und einzeln erreichbar.
 */
export function Schrittliste({ schritte, className, ...rest }: SchrittlisteProps) {
  const t = useUiTexte();
  return (
    <ol className={klassen("cw-schrittliste", className)} {...rest}>
      {schritte.map((s) => (
        <li key={s.id} className={klassen("cw-schrittliste__eintrag", `cw-schrittliste__eintrag--${s.zustand}`, s.naechster && "cw-schrittliste__eintrag--naechster")} aria-current={s.naechster ? "step" : undefined}>
          <span className="cw-schrittliste__zeichen" aria-hidden="true">
            {s.zustand === "erledigt" ? <CheckIcon /> : s.zustand === "gesperrt" ? <LockIcon /> : null}
          </span>
          <div className="cw-schrittliste__inhalt">
            <p className="cw-schrittliste__titel">
              {s.titel}
              {s.optional ? <span className="cw-schrittliste__optional"> · {t.schrittOptional}</span> : null}
              <span className="cw-nur-lesen"> ({s.zustand === "erledigt" ? t.schrittErledigt : s.zustand === "gesperrt" ? t.schrittGesperrt : t.schrittOffen})</span>
            </p>
            {s.beschreibung && s.zustand !== "erledigt" ? <p className="cw-schrittliste__text">{s.beschreibung}</p> : null}
            {s.hinweis ? <p className="cw-schrittliste__hinweis">{s.hinweis}</p> : null}
            {s.aktion ? <div className="cw-schrittliste__aktion">{s.aktion}</div> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
