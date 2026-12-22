import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { beobachteTitel, seitenTitel, SEITENNAMEN } from "./lib/seitentitel";
import { titelAus } from "./lib/titel";
import { SEITEN } from "./sitemap";
import { FONDS_ID, rendereApp, spieleApi } from "./test/hilfen";

const seiten = SEITEN.filter((s) => s.art === "seite" || s.art === "fallback");

describe("Titel im Browser-Tab", () => {
  beforeEach(() => {
    document.title = "";
  });

  it.each(["de", "en"] as const)("jede Seite der Sitemap hat einen eigenen Titel (%s)", (sprache) => {
    const titel = seiten.map((s) => [s.id, seitenTitel(SEITENNAMEN[s.id], sprache)] as const);
    expect(titel.filter(([, name]) => name === titelAus([]))).toEqual([]);
    expect(titel.filter(([, name], i) => titel.findIndex(([, anderer]) => anderer === name) !== i)).toEqual([]);
  });

  it("die Tabelle nennt nur Routen der Sitemap", () => {
    const ids = new Set(SEITEN.map((s) => s.id));
    expect(Object.keys(SEITENNAMEN).filter((id) => !ids.has(id))).toEqual([]);
  });

  it("setzt Seite, Fonds oder Datensatz, Reiter und Produkt zusammen", () => {
    expect(seitenTitel(SEITENNAMEN["/funds/$fundId/metrics"], "de", {}, "Beispielfonds I")).toBe("Kennzahlenabfragen · Beispielfonds I · Carraway");
    expect(seitenTitel(SEITENNAMEN["/funds/$fundId/accounting"], "en", { reiter: "Export" }, "Example Fund I")).toBe("Export · Accounting · Example Fund I · Carraway");
    expect(seitenTitel(SEITENNAMEN["/people/$id"], "de", { ueberschrift: "Person A" })).toBe("Person · Person A · Carraway");
    expect(seitenTitel(SEITENNAMEN["/companies/$organisationId"], "de", { ueberschrift: "Firma A", reiter: "Kennzahlen" })).toBe("Kennzahlen · Firma A · Carraway");
    expect(seitenTitel(SEITENNAMEN["/companies"], "de")).toBe("Unternehmen · Carraway");
  });

  it.each([
    ["/today", "Heute · Carraway"],
    [`/funds/${FONDS_ID}/metrics`, "Kennzahlenabfragen · Beispielfonds I · Carraway"],
    [`/funds/${FONDS_ID}/reserves`, "Reserven · Beispielfonds I · Carraway"],
    ["/settings/display", "Darstellung · Carraway"],
    ["/gibt-es-nicht", "Seite nicht gefunden · Carraway"],
  ])("zeigt auf %s den Titel „%s“", async (pfad, titel) => {
    spieleApi();
    rendereApp(pfad);
    await waitFor(() => expect(document.title).toBe(titel));
  });

  it("nennt den gewählten Reiter aus der Adresse", async () => {
    spieleApi();
    rendereApp(`/funds/${FONDS_ID}/metrics?tab=erinnerungen`);
    await waitFor(() => expect(document.title).toBe("Erinnerungen · Kennzahlenabfragen · Beispielfonds I · Carraway"));
  });
});

describe("Beobachtung des Titels", () => {
  it("zwei Beobachter schreiben nicht endlos gegeneinander", async () => {
    let aufrufe = 0;
    const enden = ["A", "B"].map((name) => beobachteTitel(() => (++aufrufe > 50 ? document.title : name)));
    await new Promise((fertig) => setTimeout(fertig, 20));
    enden.forEach((ende) => ende());
    expect(aufrufe).toBe(2);
  });
});

describe("Zusammenfassen je Bild", () => {
  it("liest nach vielen Änderungen am Inhalt nur einmal", async () => {
    let aufrufe = 0;
    const ende = beobachteTitel(() => `Seite ${++aufrufe}`);
    const element = document.body.appendChild(document.createElement("div"));
    for (let i = 0; i < 20; i++) {
      element.appendChild(document.createElement("span"));
      await Promise.resolve();
    }
    await new Promise((fertig) => setTimeout(fertig, 60));
    expect(aufrufe).toBe(2);
    ende();
    element.remove();
  });
});
