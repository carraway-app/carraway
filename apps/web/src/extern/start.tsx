import "./extern.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ExternesFormular, type ExternesFormularProps } from "./Formular";

/**
 * Startet die öffentliche Abfrageseite. Das Token steht in der Adresse; damit es nicht an andere Stellen gelangt, sendet die Seite ab hier keine
 * Referrer mehr (zusätzlich zur Angabe an jeder Anfrage).
 */
export function starteExtern(wurzel: HTMLElement, token: string, optionen?: Omit<ExternesFormularProps, "token">) {
  for (const [name, content] of [["referrer", "no-referrer"], ["robots", "noindex, nofollow"]] as const) {
    const meta = document.createElement("meta");
    meta.name = name;
    meta.content = content;
    document.head.append(meta);
  }
  createRoot(wurzel).render(
    <StrictMode>
      <ExternesFormular token={token} {...optionen} />
    </StrictMode>,
  );
}
