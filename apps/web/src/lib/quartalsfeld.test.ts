import { describe, expect, it } from "vitest";
import { feldSummen, feldzeile, feldzellen } from "./quartalsfeld";
import { QUARTALSSTUFEN, type QuartalsZeile } from "./quartalsschritt";

const stufen = QUARTALSSTUFEN.slice(0, -1);
const leer: QuartalsZeile = { aktiv: true, memoOffen: false };
const entwurf = { erstelltVon: "andere", bewertungsfreigaben: 1, freigaben: [], erfasstAm: "2026-07-01T10:00:00Z" };
const arten = (z: QuartalsZeile, s: Parameters<typeof feldzellen>[1]) => feldzellen(z, s, stufen).map((c) => c.art);

describe("Quartalsfeld", () => {
  it("zeigt bei offener Abfrage das Warten auf das Unternehmen neben dem eigenen Schritt", () => {
    const z = { ...leer, abfrage: { status: "offen" } };
    expect(arten(z, "bewerten")).toEqual(["wartet", "leer", "schritt", "leer"]);
    expect(arten(z, null)).toEqual(["wartet", "leer", "leer", "leer"]);
  });

  it("setzt den eigenen Schritt in die Spalte, zu der er führt, auch wenn die Stufe schon eingeschlossen ist", () => {
    const z = { ...leer, abfrage: { status: "eingereicht" }, entwurf };
    expect(arten(z, "abfragePruefen")).toEqual(["erledigt", "schritt", "erledigt", "wartet"]);
    expect(arten(leer, "planen")).toEqual(["schritt", "leer", "leer", "leer"]);
  });

  it("nennt, worauf gewartet wird, und seit wann, wenn bekannt", () => {
    expect(feldzellen({ ...leer, entwurf }, null, stufen)[3]).toEqual({ art: "wartet", auf: "freigabe", seit: entwurf.erfasstAm });
    expect(feldzellen({ ...leer, abfrage: { status: "eingereicht" } }, null, stufen)[1]).toEqual({ art: "wartet", auf: "bestaetigung" });
    expect(feldzellen({ ...leer, abfrage: { status: "bestaetigt" } }, null, stufen)[2]).toEqual({ art: "wartet", auf: "bewertung" });
  });

  it("zählt nicht aktive Beteiligungen ohne Stand nicht mit und lässt sie leer", () => {
    const zeilen = [
      feldzeile({ ...leer, aktiv: false }, null, stufen),
      feldzeile({ ...leer, freigegeben: {} }, null, stufen),
      feldzeile({ ...leer, abfrage: { status: "offen" } }, null, stufen),
      feldzeile(leer, "bewerten", stufen),
    ];
    expect(zeilen.map((x) => x.offen)).toEqual([false, false, true, true]);
    expect(feldSummen(zeilen, stufen)).toEqual({ beiMir: 1, wartet: 1, erledigt: 4, gesamt: 12, zeilen: 3, jeStufe: [1, 1, 1, 1] });
  });
});
