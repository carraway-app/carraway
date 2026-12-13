import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { suche } from "../api/abfragen";
import { useT } from "../i18n";
import { useEntprellt } from "./formular";
import { Combobox } from "./Suchfeld";

export interface Treffer {
  id: string;
  label: string;
  /** Art der Organisation (nur Treffer von Organisationen), damit Links gleich in die Akte führen. */
  art?: string;
}

/** Sucht Organisationen oder Personen über die globale Suche der API und lässt eine auswählen. */
export function KontaktAuswahl({
  art,
  label,
  ausser,
  gewaehlt,
  onWaehlen,
  fehler,
}: {
  art: "organisation" | "person";
  label: string;
  ausser?: string | undefined;
  gewaehlt: Treffer | null;
  onWaehlen: (treffer: Treffer) => void;
  fehler?: string | undefined;
}) {
  const t = useT();
  const [eingabe, setEingabe] = useState("");
  const q = useEntprellt(eingabe.trim(), 250);
  const abfrage = useQuery({ ...suche(q), enabled: q.length >= 2 });
  const treffer: (Treffer & { info: string })[] =
    q.length < 2
      ? []
      : art === "organisation"
        ? (abfrage.data?.organisationen ?? []).map((o) => ({ id: o.id, label: o.name, art: o.art, info: [t.organisationArt[o.art], o.ort].filter(Boolean).join(" · ") }))
        : (abfrage.data?.personen ?? []).map((p) => ({ id: p.id, label: `${p.vorname} ${p.nachname}`, info: p.organisation?.name ?? t.suche.ohneOrganisation }));
  const suchtext = eingabe.trim();
  const laedt = suchtext.length >= 2 && (suchtext !== q || abfrage.isPending);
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
      optionen={(laedt || suchtext.length < 2 ? [] : treffer).filter((x) => x.id !== ausser).map((x) => ({
        ...x,
        wahl: () => onWaehlen({ id: x.id, label: x.label }),
      }))}
    />
  );
}
