import { describe, expect, it } from "vitest";
import { ladeVorliebe, speichereVorliebe } from "./vorliebe";

describe("Vorlieben je Person", () => {
  it("merkt die Wahl je Person und fällt bei unbekannten Werten auf den Standard zurück", () => {
    const erlaubt = ["diagramme", "tabelle"] as const;
    expect(ladeVorliebe("p1", "ansicht", erlaubt, "diagramme")).toBe("diagramme");
    speichereVorliebe("p1", "ansicht", "tabelle");
    expect(ladeVorliebe("p1", "ansicht", erlaubt, "diagramme")).toBe("tabelle");
    expect(ladeVorliebe("p2", "ansicht", erlaubt, "diagramme")).toBe("diagramme");
    speichereVorliebe("p1", "ansicht", "unsinn");
    expect(ladeVorliebe("p1", "ansicht", erlaubt, "diagramme")).toBe("diagramme");
    // Ohne angemeldete Person wird nichts gemerkt.
    speichereVorliebe("", "ansicht", "tabelle");
    expect(ladeVorliebe("", "ansicht", erlaubt, "diagramme")).toBe("diagramme");
  });
});
