import type { ReactNode } from "react";
import { InfoKnopf } from "@carraway/ui";

/**
 * Kopfzeile eines Bereichs: Überschrift links (mit Erklärung hinter einem Info-Symbol), Aktionen rechts auf derselben Mittellinie und in
 * derselben Höhe wie die Aktionen im Seitenkopf. Folgen Reiter, steht der Kopf darüber; Aktionen gehören hierher, nicht in die Ecke
 * zwischen Reitern und Inhalt.
 */
export function Bereichskopf({ id, titel, info, children }: { id?: string; titel: ReactNode; info?: ReactNode; children?: ReactNode }) {
  return (
    <div className="app-portfolio__tabellenkopf app-bereichskopf">
      <div className="app-bereichskopf__titel">
        <h2 id={id} className="cw-t-untertitel">
          {titel}
        </h2>
        {info ? <InfoKnopf>{info}</InfoKnopf> : null}
      </div>
      {children ? <div className="app-portfolio__aktionen">{children}</div> : null}
    </div>
  );
}
