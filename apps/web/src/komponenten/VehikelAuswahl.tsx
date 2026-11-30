import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { suche, vehikelAuswahl } from "../api/abfragen";
import { useT } from "../i18n";
import { useEntprellt } from "./formular";
import type { Treffer } from "./KontaktAuswahl";
import { Combobox } from "./Suchfeld";

/** Auswahl: ein Vehikel oder eine Organisation ohne Vehikel (dann nimmt die API ihr Standard-Vehikel und legt es bei Bedarf an). */
export interface VehikelTreffer extends Treffer {
  art: "vehikel" | "organisation";
}

/** Anzeige eines Vehikels mit seinem Investor: „Vehikel · Investor“ (gleicher Name nur einmal). */
export const vehikelLabel = (vehikel: string, investor: string) => (vehikel === investor ? vehikel : `${vehikel} · ${investor}`);

/**
 * Sucht Vehikel von Co-Investoren (in Vehikel- und Investornamen) und lässt eines auswählen. Organisationen ohne Vehikel stehen darunter: Für sie
 * entsteht beim Speichern der Position das Standard-Vehikel. `ausser` blendet eine Organisation aus (das Unternehmen der Runde investiert nicht in sich selbst).
 */
export function VehikelAuswahl({ label, ausser, gewaehlt, onWaehlen, fehler }: { label: string; ausser?: string | undefined; gewaehlt: Treffer | null; onWaehlen: (treffer: VehikelTreffer) => void; fehler?: string | undefined }) {
  const t = useT();
  const v = t.finanzierungsrunden.vehikel;
  const [eingabe, setEingabe] = useState("");
  const q = useEntprellt(eingabe.trim(), 250);
  const abfrage = useQuery({ ...vehikelAuswahl(q), enabled: q.length >= 2 });
  const organisationen = useQuery({ ...suche(q), enabled: q.length >= 2 });
  const treffer = q.length < 2 ? [] : (abfrage.data ?? []).filter((x) => x.investor.id !== ausser);
  const mitVehikel = new Set((abfrage.data ?? []).map((x) => x.investor.id));
  const ohneVehikel = q.length < 2 || !abfrage.data ? [] : (organisationen.data?.organisationen ?? []).filter((o) => o.id !== ausser && !mitVehikel.has(o.id));
  const suchtext = eingabe.trim();
  const laedt = suchtext.length >= 2 && (suchtext !== q || abfrage.isPending || organisationen.isPending);
  const optionen = [
    ...treffer.map((x) => {
      const label = vehikelLabel(x.name, x.investor.name);
      return {
        id: x.id,
        label,
        info: [v.arten[x.art] ?? x.art, x.auflagejahr, x.standard ? v.standard : null].filter(Boolean).join(" · "),
        wahl: () => onWaehlen({ id: x.id, label, art: "vehikel" }),
      };
    }),
    ...ohneVehikel.map((o) => ({
      id: o.id,
      label: o.name,
      info: [t.organisationArt[o.art], v.ohneVehikel].filter(Boolean).join(" · "),
      wahl: () => onWaehlen({ id: o.id, label: o.name, art: "organisation" }),
    })),
  ];
  return (
    <Combobox
      dauerhaft
      label={label}
      text={eingabe}
      onText={setEingabe}
      gewaehlt={gewaehlt?.id}
      hilfe={gewaehlt ? t.auswahl.gewaehlt(gewaehlt.label) : t.auswahl.hinweis}
      fehler={fehler}
      laedt={laedt}
      leerText={suchtext.length >= 2 ? t.auswahl.keine : undefined}
      optionen={laedt || suchtext.length < 2 ? [] : optionen}
    />
  );
}
