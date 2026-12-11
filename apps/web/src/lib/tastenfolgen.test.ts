import { describe, expect, it } from "vitest";
import { FOLGE_MS, folgeSchritt, setzeTastenfolgen, tastenfolgenAn, zaehltFuerFolge } from "./tastenfolgen";

const taste = (key: string, zusatz: Partial<KeyboardEvent> = {}, ziel: EventTarget | null = document.body) =>
  ({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, defaultPrevented: false, target: ziel, ...zusatz }) as KeyboardEvent;

describe("Tastenfolgen", () => {
  it("„g“ und ein bekannter Buchstabe innerhalb der Frist ergeben den Eintrag", () => {
    const z = { gSeit: null as number | null };
    expect(folgeSchritt(z, "g", 1000)).toBeUndefined();
    expect(folgeSchritt(z, "b", 1200)).toBe("bewertungen");
    // Nach dem Treffer beginnt die Folge neu.
    expect(folgeSchritt(z, "b", 1300)).toBeUndefined();
  });

  it("zu spät, unbekannter Buchstabe oder ohne „g“: kein Sprung", () => {
    const z = { gSeit: null as number | null };
    folgeSchritt(z, "g", 0);
    expect(folgeSchritt(z, "h", FOLGE_MS + 1)).toBeUndefined();
    folgeSchritt(z, "g", 0);
    expect(folgeSchritt(z, "x", 10)).toBeUndefined();
    expect(folgeSchritt(z, "h", 20)).toBeUndefined();
  });

  it("zählt nicht mit Modifikator, in Eingabefeldern, Tabellen oder bei offenem Dialog", () => {
    expect(zaehltFuerFolge(taste("g"))).toBe(true);
    expect(zaehltFuerFolge(taste("g", { ctrlKey: true }))).toBe(false);
    expect(zaehltFuerFolge(taste("g", { metaKey: true }))).toBe(false);
    expect(zaehltFuerFolge(taste("Enter"))).toBe(false);
    const feld = document.createElement("input");
    document.body.append(feld);
    expect(zaehltFuerFolge(taste("g", {}, feld))).toBe(false);
    const gitter = document.createElement("div");
    gitter.setAttribute("role", "grid");
    const zelle = document.createElement("span");
    gitter.append(zelle);
    document.body.append(gitter);
    expect(zaehltFuerFolge(taste("g", {}, zelle))).toBe(false);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    expect(zaehltFuerFolge(taste("g"))).toBe(false);
    feld.remove();
    gitter.remove();
    dialog.remove();
  });

  it("lässt sich je Person abschalten (Standard: an)", () => {
    expect(tastenfolgenAn("u1")).toBe(true);
    setzeTastenfolgen("u1", false);
    expect(tastenfolgenAn("u1")).toBe(false);
    expect(tastenfolgenAn("u2")).toBe(true);
    setzeTastenfolgen("u1", true);
    expect(tastenfolgenAn("u1")).toBe(true);
    expect(tastenfolgenAn(undefined)).toBe(false);
  });
});
