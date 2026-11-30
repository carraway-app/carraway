import type { FieldsetHTMLAttributes } from "react";
import { klassen } from "../hilfen";

export interface FormulargruppeProps extends FieldsetHTMLAttributes<HTMLFieldSetElement> {
  rahmen?: boolean;
}

/** Zusammengehörende Eingaben mit nativer Beschriftung über legend und gemeinsamem disabled-Zustand. */
export function Formulargruppe({ rahmen, className, ...rest }: FormulargruppeProps) {
  return <fieldset {...rest} className={klassen("cw-formulargruppe", rahmen && "cw-formulargruppe--rahmen", className)} />;
}
