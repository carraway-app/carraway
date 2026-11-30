import type { InputHTMLAttributes, ReactNode, Ref } from "react";
import { klassen } from "../hilfen";

export interface KontrollfeldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "children"> {
  type?: "checkbox" | "radio";
  label?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

/** Kontrollkästchen oder Optionsfeld. Ohne label beschriftet die aufrufende Stelle das Feld. */
export function Kontrollfeld({ type = "checkbox", label, className, ...rest }: KontrollfeldProps) {
  const feld = <input {...rest} type={type} className={klassen("cw-kontrollfeld", className)} />;
  return label == null ? feld : <label className="cw-kontrollfeld-zeile">{feld}<span>{label}</span></label>;
}
