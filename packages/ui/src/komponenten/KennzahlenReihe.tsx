import type { HTMLAttributes, ReactNode } from "react";
import { klassen } from "../hilfen";

export interface KennzahlenReiheProps extends HTMLAttributes<HTMLElement> {
  "aria-label": string;
  /** Kurze Anmerkung zur ganzen Reihe (etwa was herausgerechnet ist); steht als letzte Zeile im Rahmen statt lose darunter. */
  fussnote?: ReactNode;
}

/** Kompakte Reihe von Kennzahlen (`<Kennzahl />`), die sich je nach Breite auf mehrere Zeilen verteilt. */
export function KennzahlenReihe({ className, fussnote, children, ...rest }: KennzahlenReiheProps) {
  return (
    <section className={klassen("cw-kennzahlen", className)} {...rest}>
      {children}
      {fussnote ? <p className="cw-kennzahlen__fuss">{fussnote}</p> : null}
    </section>
  );
}
