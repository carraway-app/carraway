/**
 * Das Quartal eines Fonds als Feld: je Beteiligung eine Zeile, je Stufe eine Zelle. Zellen, Summen und Filter lesen aus derselben Zuordnung,
 * damit die Zahlen über dem Feld immer zu dem passen, was darin steht.
 */
import { erreichteStufen, type QuartalsSchritt, type Quartalsstufe, type QuartalsZeile } from "./quartalsschritt";

/** Stufe, zu der ein nächster Schritt führt. */
const SPALTE: Partial<Record<QuartalsSchritt, Quartalsstufe>> = {
  planen: "werteDa", abfragePruefen: "werteBestaetigt", bewerten: "bewertet", memo: "freigegeben", bogenPruefen: "freigegeben", freigeben: "freigegeben",
};

export type Wartegrund = "unternehmen" | "bestaetigung" | "bewertung" | "freigabe";

export type Feldzelle =
  | { art: "erledigt" }
  | { art: "schritt" }
  | { art: "wartet"; auf: Wartegrund; seit?: string }
  | { art: "leer" };

type Zeile = QuartalsZeile & { entwurf?: (NonNullable<QuartalsZeile["entwurf"]> & { erfasstAm?: string | null | undefined }) | null | undefined };

/** Zellen einer Beteiligung in der Reihenfolge der Stufen; `schritt` ist der eigene nächste Schritt (oder keiner). */
export function feldzellen(z: Zeile, schritt: QuartalsSchritt | null, stufen: readonly Quartalsstufe[]): Feldzelle[] {
  const erreicht = erreichteStufen(z);
  const eigene = schritt ? SPALTE[schritt] : undefined;
  // Nicht aktive Beteiligungen ohne Entwurf haben keinen offenen Ablauf, auf den jemand warten müsste.
  const laeuft = z.aktiv || Boolean(z.entwurf);
  return stufen.map((stufe, i): Feldzelle => {
    if (stufe === eigene) return { art: "schritt" };
    if (i < erreicht) return { art: "erledigt" };
    if (!laeuft) return { art: "leer" };
    if (stufe === "werteDa" && z.abfrage?.status === "offen") return { art: "wartet", auf: "unternehmen" };
    if (i !== erreicht) return { art: "leer" };
    if (stufe === "werteBestaetigt") return { art: "wartet", auf: "bestaetigung" };
    if (stufe === "bewertet") return { art: "wartet", auf: "bewertung" };
    if (stufe === "freigegeben") {
      const seit = z.entwurf?.erfasstAm;
      return { art: "wartet", auf: "freigabe", ...(seit ? { seit } : {}) };
    }
    return { art: "leer" };
  });
}

export interface Feldzeile<Z> {
  z: Z;
  zellen: Feldzelle[];
  /** Es gibt einen eigenen nächsten Schritt. */
  beiMir: boolean;
  /** Kein eigener Schritt, aber jemand anderes ist dran. */
  wartet: boolean;
  /** Noch nicht alle Stufen erledigt. */
  offen: boolean;
  /** Zählt in „erledigt von gesamt“ (nicht aktive Beteiligungen ohne Stand zählen nicht). */
  zaehlt: boolean;
}

export function feldzeile<Z extends Zeile>(z: Z, schritt: QuartalsSchritt | null, stufen: readonly Quartalsstufe[]): Feldzeile<Z> {
  const zellen = feldzellen(z, schritt, stufen);
  const beiMir = zellen.some((c) => c.art === "schritt");
  const zaehlt = z.aktiv || erreichteStufen(z) > 0;
  return { z, zellen, beiMir, zaehlt, wartet: !beiMir && zellen.some((c) => c.art === "wartet"), offen: zaehlt && zellen.some((c) => c.art !== "erledigt") };
}

export function feldSummen(zeilen: readonly Feldzeile<unknown>[], stufen: readonly Quartalsstufe[]) {
  const gezaehlt = zeilen.filter((x) => x.zaehlt);
  const jeStufe = stufen.map((_, i) => gezaehlt.filter((x) => x.zellen[i]?.art === "erledigt").length);
  return {
    beiMir: zeilen.filter((x) => x.beiMir).length,
    wartet: zeilen.filter((x) => x.wartet).length,
    erledigt: jeStufe.reduce((a, b) => a + b, 0),
    gesamt: gezaehlt.length * stufen.length,
    zeilen: gezaehlt.length,
    jeStufe,
  };
}
