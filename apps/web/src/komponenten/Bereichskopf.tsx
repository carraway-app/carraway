import { createContext, useContext, type ReactNode } from "react";
import { InfoKnopf } from "@carraway/ui";

/** Überschrift der Seite, in der der Bereich steht (Fondsrahmen): Ein gleichlautender Bereichstitel steht nicht ein zweites Mal sichtbar da. */
export const SeitenName = createContext("");

/**
 * Kopfzeile eines Bereichs: Überschrift links (mit Erklärung hinter einem Info-Symbol), Aktionen rechts auf derselben Mittellinie und in
 * derselben Höhe wie die Aktionen im Seitenkopf. Folgen Reiter, steht der Kopf darüber; Aktionen gehören hierher, nicht in die Ecke
 * zwischen Reitern und Inhalt.
 */
export function Bereichskopf({ id, titel, info, children }: { id?: string; titel: ReactNode; info?: ReactNode; children?: ReactNode }) {
  const doppelt = useContext(SeitenName) === titel;
  return (
    <div className={doppelt && !info && !children ? "cw-nur-lesen" : "app-portfolio__tabellenkopf app-bereichskopf"}>
      <div className="app-bereichskopf__titel">
        <h2 id={id} className={doppelt ? "cw-nur-lesen" : "cw-t-untertitel"}>
          {titel}
        </h2>
        {info ? <InfoKnopf>{info}</InfoKnopf> : null}
      </div>
      {children ? <div className="app-portfolio__aktionen">{children}</div> : null}
    </div>
  );
}
