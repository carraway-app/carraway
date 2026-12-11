import { createElement } from "react";
import { FileTextIcon } from "@carraway/ui";
import { describe, expect, it } from "vitest";
import { ortAusAdresse } from "../komponenten/akte/orte";
import { mitZielen } from "../komponenten/BereichsLeiste";
import { aktiverEintrag, tabSuche } from "./tabs";

const eintraege = [
  { id: "uebersicht", tab: "uebersicht" },
  { id: "transaktionen", tab: "transaktionen" },
  { id: "runden", tab: "kapital", unter: "runden" },
  { id: "kapitaltabelle", tab: "kapital", unter: "tabelle" },
  { id: "esg", tab: "kennzahlen", unter: "esg" },
];

describe("aktiverEintrag", () => {
  it("nimmt tab und unter genau", () => {
    expect(aktiverEintrag({ tab: "kapital", unter: "tabelle" }, eintraege)?.id).toBe("kapitaltabelle");
    expect(aktiverEintrag({ tab: "kennzahlen", unter: "esg" }, eintraege)?.id).toBe("esg");
  });
  it("nur tab oder unbekanntes unter: erster Eintrag dieses Reiters", () => {
    expect(aktiverEintrag({ tab: "kapital" }, eintraege)?.id).toBe("runden");
    expect(aktiverEintrag({ tab: "kapital", unter: "gibtsnicht" }, eintraege)?.id).toBe("runden");
  });
  it("nichts oder unbekannt: erster Eintrag", () => {
    expect(aktiverEintrag({}, eintraege)?.id).toBe("uebersicht");
    expect(aktiverEintrag({ tab: "unbekannt" }, eintraege)?.id).toBe("uebersicht");
    expect(aktiverEintrag({}, [])).toBeUndefined();
  });
  it("Adressen aus tabSuche funktionieren unverändert", () => {
    expect(aktiverEintrag(tabSuche({ tab: "kennzahlen", unter: "esg" }), eintraege)?.id).toBe("esg");
  });
});

describe("Adressen der Leiste (mitZielen)", () => {
  it("schreibt tab und unter wie bisher; der erste Eintrag steht ohne tab in der Adresse", () => {
    const gruppen = mitZielen([{ id: "g", eintraege: eintraege.map((e) => ({ id: e.id, label: e.id, icon: createElement(FileTextIcon), inhalt: () => null })) }], eintraege, { to: "/x/$id", params: { id: "1" } });
    const ziel = (id: string) => gruppen[0]!.eintraege.find((e) => e.id === id)!.ziel;
    expect(ziel("uebersicht")).toEqual({ to: "/x/$id", params: { id: "1" }, search: {} });
    expect(ziel("kapitaltabelle")).toEqual({ to: "/x/$id", params: { id: "1" }, search: { tab: "kapital", unter: "tabelle" } });
    expect(ziel("transaktionen")).toEqual({ to: "/x/$id", params: { id: "1" }, search: { tab: "transaktionen", unter: undefined } });
  });
});

describe("Beteiligung: bisherige Adressen führen auf die neue Gliederung", () => {
  // Abschnitte der Akte (Lage, Wert, Kennzahlen, Kapital, Zahlungen, Ablage, Stammdaten).
  const orte = [
    { id: "uebersicht", sichten: [{ id: "uebersicht" }] },
    { id: "bewertung", sichten: [{ id: "bewertungen" }, { id: "verlauf" }, { id: "waehrung" }] },
    { id: "kennzahlen", sichten: [{ id: "werte" }, { id: "esg" }, { id: "early-warnings" }] },
    { id: "kapitaltabelle", sichten: [{ id: "runden" }, { id: "anteile" }, { id: "wasserfall" }] },
    { id: "zahlungen", sichten: [{ id: "instrumente" }, { id: "transaktionen" }, { id: "zinsen" }] },
    { id: "ablage", sichten: [{ id: "dokumente" }, { id: "gremien" }, { id: "board-briefing" }] },
    { id: "stammdaten", sichten: [{ id: "foerderung" }, { id: "felder-beteiligung" }, { id: "felder-instrument" }] },
  ];
  it.each([
    [{}, "uebersicht", "uebersicht"],
    [{ tab: "finanzierung" }, "kapitaltabelle", "runden"],
    [{ tab: "finanzierung", unter: "runden" }, "kapitaltabelle", "runden"],
    [{ tab: "finanzierung", unter: "instrumente" }, "zahlungen", "instrumente"],
    [{ tab: "finanzierung", unter: "transaktionen" }, "zahlungen", "transaktionen"],
    [{ tab: "finanzierung", unter: "zinsen" }, "zahlungen", "zinsen"],
    [{ tab: "finanzierung", unter: "kapitaltabelle" }, "kapitaltabelle", "anteile"],
    [{ tab: "finanzierung", unter: "wasserfall" }, "kapitaltabelle", "wasserfall"],
    [{ tab: "bewertung", unter: "verlauf" }, "bewertung", "verlauf"],
    [{ tab: "kennzahlen", unter: "werte" }, "kennzahlen", "werte"],
    [{ tab: "kennzahlen", unter: "esg" }, "kennzahlen", "esg"],
    [{ tab: "unternehmen" }, "kennzahlen", "werte"],
    [{ tab: "unternehmen", unter: "gremien" }, "ablage", "gremien"],
    [{ tab: "unternehmen", unter: "early-warnings" }, "kennzahlen", "early-warnings"],
    [{ tab: "unternehmen", unter: "board-briefing" }, "ablage", "board-briefing"],
    [{ tab: "gremien" }, "ablage", "gremien"],
    [{ tab: "foerderung" }, "stammdaten", "foerderung"],
    [{ tab: "felder", unter: "instrument" }, "stammdaten", "felder-instrument"],
    [{ tab: "dokumente" }, "ablage", "dokumente"],
    [{ tab: "kapitaltabelle", unter: "transaktionen" }, "zahlungen", "transaktionen"],
    [{ tab: "unbekannt" }, "uebersicht", "uebersicht"],
  ])("%o → %s / %s", (suche, ort, sicht) => {
    const r = ortAusAdresse(suche, orte);
    expect([r.ort.id, r.sicht?.id]).toEqual([ort, sicht]);
  });
});
