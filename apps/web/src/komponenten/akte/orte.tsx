import type { ReactElement, ReactNode } from "react";
import { Seitenraster, SprungAbschnitt, Sprungmarken, Tabs, type IconKomponente, type NavStatus } from "@carraway/ui";
import { alterOrt, ortUmschreiben } from "../../weiterleitungen";

/** Orte und Sichten einer Akte (Beteiligung, Unternehmensakte): Form, Auswahl aus der Adresse und Darstellung eines Ortes. */

/** Eine Sicht eines Ortes (Reiter oder Abschnitt mit Sprungmarke); `recht` ist die Kennung für die Bereiche, wenn sie von `id` abweicht. */
export interface AktenSicht {
  id: string;
  recht?: string;
  label: string;
  icon?: IconKomponente;
  zaehler?: number | undefined;
  inhalt: () => ReactNode;
}

/** Ein Ort der Akte in der Seitenleiste mit seinen Sichten. */
export interface AktenOrt {
  id: string;
  label: string;
  icon: ReactElement;
  zaehler?: number | undefined;
  status?: NavStatus | undefined;
  sichten: AktenSicht[];
  /** Sichten untereinander mit Sprungmarken statt als Reiter. */
  sprungmarken?: boolean;
}

/**
 * Abschnitt und Sicht aus der Adresse. Bisherige Adressen bleiben gültig: Nennt `tab` keinen Abschnitt mehr oder steht die Sicht `unter` in einem
 * anderen Abschnitt, gilt der Abschnitt, der die Sicht enthält (zum Beispiel `tab=financing&subtab=instruments` → Zahlungen); ohne `unter` gilt
 * die Tabelle der früheren Orte in `weiterleitungen.ts`, die auch `subtab=cap-table`, `subtab=waterfall` (Kapitaltabelle) und `tab=fields` (Stammdaten) umschreibt.
 */
export function ortAusAdresse<O extends { id: string; sichten: { id: string }[] }>(suche: { tab?: string; unter?: string }, orte: O[]): { ort: O; sicht: O["sichten"][number] | undefined } {
  let tab = suche.tab;
  let unter = suche.unter;
  const umgeschrieben = ortUmschreiben(tab, unter);
  if (umgeschrieben) ({ tab, unter } = umgeschrieben);
  const mitSicht = unter ? orte.find((o) => o.sichten.some((x) => x.id === unter)) : undefined;
  let ort = orte.find((o) => o.id === tab);
  if (!ort || (mitSicht && !ort.sichten.some((x) => x.id === unter))) {
    if (mitSicht) ort = mitSicht;
    else if (tab && alterOrt(tab)) {
      const [alt, altUnter] = alterOrt(tab)!;
      ort = orte.find((o) => o.id === alt);
      unter = altUnter;
    }
  }
  ort ??= orte[0]!;
  const sicht = ort.sichten.find((x) => x.id === unter) ?? ort.sichten[0];
  return { ort, sicht };
}

/**
 * Inhalt eines Ortes der Akte: eine Sicht direkt, mehrere als Reiter oder (mit `sprungmarken`) untereinander mit Sprungmarken. `waehle` schreibt die Sicht
 * in die Adresse (`undefined` = erste Sicht).
 */
export function OrtInhalt({ ort, sicht, waehle, springe }: { ort: AktenOrt; sicht: AktenSicht | undefined; waehle: (sicht: string | undefined) => void; springe: (sicht: string | undefined) => void }) {
  const erste = ort.sichten[0]?.id;
  if (ort.sprungmarken) {
    return (
      <>
        <Sprungmarken className="cw-sprungmarken--fest" aria-label={ort.label} marken={ort.sichten.map((x) => ({ id: x.id, label: x.label }))} ziel={sicht?.id === erste ? undefined : sicht?.id} onWahl={(x) => springe(x === erste ? undefined : x)} />
        <Seitenraster>
          {ort.sichten.map((x) => (
            <SprungAbschnitt key={x.id} id={x.id} label={x.label} raster>
              {x.inhalt()}
            </SprungAbschnitt>
          ))}
        </Seitenraster>
      </>
    );
  }
  if (ort.sichten.length === 1) return <>{ort.sichten[0]!.inhalt()}</>;
  return (
    <Tabs
      fest
      aria-label={ort.label}
      aktiv={sicht?.id ?? ""}
      onWechsel={(x) => waehle(x === erste ? undefined : x)}
      tabs={ort.sichten.map((x) => ({ id: x.id, label: x.label, ...(x.icon ? { icon: x.icon } : {}), zaehler: x.zaehler, inhalt: x.inhalt }))}
    />
  );
}
