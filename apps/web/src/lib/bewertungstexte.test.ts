import { describe, expect, it } from "vitest";
import type { Texte } from "../i18n";
import { begruendungAnzeigen, standardbegruendungVersion } from "./bewertungstexte";

/** Nur die Schlüssel, die die Anzeige liest; die echten Wörterbücher prüfen die Konsistenztests. */
const texte = (standard: (v: number) => string) =>
  ({ bewertungen: { richtlinie: { standardbegruendung: standard } }, gemeinsam: { keinWert: "—" }, runde: {} }) as unknown as Texte;
const DE = texte((v) => `Bewertungsrichtlinie v${v}`);
const EN = texte((v) => `Valuation policy v${v}`);

/** Automatische Begründung in der Oberflächensprache (Issue #549); selbst erfasste Texte bleiben unverändert. */
describe("begruendungAnzeigen", () => {
  it("zeigt die automatische Begründung in der Oberflächensprache, gleich in welcher Sprache sie gespeichert wurde", () => {
    for (const gespeichert of ["Valuation policy v2", "Bewertungsrichtlinie v2"]) {
      expect(begruendungAnzeigen(gespeichert, 2, DE, "de")).toBe("Bewertungsrichtlinie v2");
      expect(begruendungAnzeigen(gespeichert, 2, EN, "en")).toBe("Valuation policy v2");
      // ohne bekannte Version (Bewertungsverlauf, Referenzhistorie)
      expect(begruendungAnzeigen(gespeichert, undefined, EN, "en")).toBe("Valuation policy v2");
      expect(begruendungAnzeigen(gespeichert, undefined, DE, "de")).toBe("Bewertungsrichtlinie v2");
    }
  });

  it("lässt erfasste Begründungen unverändert", () => {
    expect(begruendungAnzeigen("Liquidität deutlich gesunken", 2, EN, "en")).toBe("Liquidität deutlich gesunken");
    expect(begruendungAnzeigen("Valuation policy v2, angepasst", 2, EN, "en")).toBe("Valuation policy v2, angepasst");
    // Text einer anderen Version als der des Bogens ist erfasst, nicht automatisch
    expect(begruendungAnzeigen("Valuation policy v1", 2, EN, "en")).toBe("Valuation policy v1");
    expect(begruendungAnzeigen(null, 2, EN, "en")).toBe("—");
  });

  it("erkennt nur den genauen Ersatztext", () => {
    expect(standardbegruendungVersion("Bewertungsrichtlinie v12")).toBe(12);
    expect(standardbegruendungVersion("Bewertungsrichtlinie v")).toBeNull();
    expect(standardbegruendungVersion(null)).toBeNull();
  });
});
