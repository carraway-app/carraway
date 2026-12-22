import { describe, expect, it } from "vitest";
import { erreichteStufen, freigabeBeiMir, naechsterSchritt, quartalsSchritte, type QuartalsKontext, type QuartalsZeile } from "./quartalsschritt";

const alle: QuartalsKontext = { ich: "ich", schreiben: true, kennzahlen: true, planen: true, freigeber: true };
const leer: QuartalsZeile = { aktiv: true, memoOffen: false };
const entwurf = (extra: Partial<NonNullable<QuartalsZeile["entwurf"]>> = {}) => ({ erstelltVon: "andere", bewertungsfreigaben: 1, freigaben: [], ...extra });

describe("Quartalsschritte", () => {
  it("plant ohne Abfrage zuerst die Bewertung, sonst die Abfrage", () => {
    expect(quartalsSchritte(leer, alle)).toEqual(["bewerten", "freierWert", "planen"]);
    expect(quartalsSchritte(leer, { ...alle, schreiben: false })).toEqual(["planen"]);
    expect(quartalsSchritte({ ...leer, abfrage: { status: "eingereicht" } }, alle)[0]).toBe("abfragePruefen");
    expect(quartalsSchritte({ ...leer, abfrage: { status: "offen" } }, alle)).toEqual(["bewerten", "freierWert"]);
  });

  it("führt ohne Rechte und bei nicht aktiven Beteiligungen keinen Schritt", () => {
    const ohne: QuartalsKontext = { ich: "ich", schreiben: false, kennzahlen: false, planen: false, freigeber: false };
    expect(quartalsSchritte(leer, ohne)).toEqual([]);
    expect(quartalsSchritte({ ...leer, aktiv: false }, alle)).toEqual([]);
  });

  it("gibt frei, wenn der Entwurf von einer anderen Person stammt; bei Memo zuerst das Memo", () => {
    expect(quartalsSchritte({ ...leer, entwurf: entwurf() }, alle)).toEqual(["freigeben", "aendern", "verwerfen"]);
    expect(quartalsSchritte({ ...leer, entwurf: entwurf({ erstelltVon: "ich" }) }, alle)).toEqual(["aendern", "verwerfen"]);
    expect(quartalsSchritte({ ...leer, memoOffen: true, entwurf: entwurf() }, alle)[0]).toBe("memo");
    expect(quartalsSchritte({ ...leer, entwurf: entwurf() }, { ...alle, pruefposition: true })).toContain("memo");
  });

  it("zählt bei zwei Freigaben die eigene Freigabe und schließt Beteiligte am Bogen aus", () => {
    const zwei = entwurf({ bewertungsfreigaben: 2, freigaben: [{ von: "ich" }] });
    expect(freigabeBeiMir({ ...leer, entwurf: zwei }, alle)).toBe(false);
    expect(freigabeBeiMir({ ...leer, entwurf: { ...zwei, freigaben: [{ von: "dritte" }] } }, alle)).toBe(true);
    expect(freigabeBeiMir({ ...leer, entwurf: entwurf({ entwurfUrheber: ["ich"] }) }, alle)).toBe(false);
    expect(quartalsSchritte({ ...leer, entwurf: entwurf({ bogen: {} }) }, alle)).toEqual(["bogenPruefen"]);
    expect(quartalsSchritte({ ...leer, entwurf: entwurf({ bogen: {}, erstelltVon: "ich" }) }, alle)).toEqual(["bogenLesen"]);
  });

  it("ändert Ereignisbewertungen nicht und korrigiert freigegebene Werte", () => {
    expect(quartalsSchritte({ ...leer, entwurf: entwurf({ ereignisbewertung: true, erstelltVon: "ich" }) }, alle)).toEqual([]);
    expect(quartalsSchritte({ ...leer, freigegeben: {} }, alle)).toEqual(["korrigierenBogen", "korrigierenWert"]);
    expect(quartalsSchritte({ ...leer, freigegeben: { bogen: {} } }, alle)).toEqual(["bogenLesen", "korrigierenBogen", "korrigierenWert"]);
  });

  it("nennt als nächsten Schritt nur Schritte, die den Ablauf voranbringen", () => {
    expect(naechsterSchritt({ ...leer, freigegeben: {} }, alle)).toBeNull();
    expect(naechsterSchritt({ ...leer, entwurf: entwurf({ erstelltVon: "ich" }) }, alle)).toBeNull();
    expect(naechsterSchritt({ ...leer, entwurf: entwurf() }, alle)).toBe("freigeben");
    expect(naechsterSchritt(leer, alle)).toBe("bewerten");
  });

  it("zählt die erreichten Stufen", () => {
    expect(erreichteStufen(leer)).toBe(0);
    expect(erreichteStufen({ ...leer, abfrage: { status: "eingereicht" } })).toBe(1);
    expect(erreichteStufen({ ...leer, abfrage: { status: "bestaetigt" } })).toBe(2);
    expect(erreichteStufen({ ...leer, entwurf: entwurf() })).toBe(3);
    expect(erreichteStufen({ ...leer, freigegeben: {} })).toBe(4);
    expect(erreichteStufen({ ...leer, freigegeben: {}, meldelaufId: "m1" })).toBe(5);
  });
});
