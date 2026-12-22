import { describe, expect, it } from "vitest";
import type { Ich } from "../api/anmeldung";
import { de } from "../i18n/de";
import { ichDaten } from "../test/hilfen";
import { umschalterZiel } from "../lib/fondsumschalter";
import { brotkruemel, hauptNavigation, type Kontext } from "./navigation";

const als = (zusatz: Partial<Ich>) => ({ ...ichDaten, globalVerwalter: false, investor: false, rollen: [{ fondsId: "f1", rolle: "bearbeiter" as const }], ...zusatz }) as unknown as Ich;
const verwalter = (zusatz: Partial<Ich>) => als({ rollen: [{ fondsId: "f1", rolle: "verwalter" }], ...zusatz } as Partial<Ich>);
const ids = (fondsId: string | null, ich: Ich) => hauptNavigation(de, ich, fondsId).flatMap((g) => g.items.map((i) => i.id));

describe("Hauptnavigation nach Fachgebieten (Entscheidung 530)", () => {
  it("dieselben Fachgebiete und Einträge unter „Alle Fonds“ und im Fonds", () => {
    const gruppen = hauptNavigation(de, verwalter({ bereiche: null }), null);
    // Heute und Quartal stehen oben ohne Gruppenkopf (Entscheidung 534).
    expect(gruppen.map((g) => g.label)).toEqual(["", "Portfolio", "Fonds und Investoren", "Finanzen", "Beziehungen", "Daten"]);
    const alle = ["heute", "quartal", "uebersicht", "unternehmen", "bewertungen", "kennzahlen", "planung", "zielfonds", "fonds", "kapitalkonten", "investoren", "berichte", "meldungen", "stammdaten", "dokumente", "journal", "belege", "zinsen", "buchhaltung", "dealflow", "kontakte", "wiedervorlagen", "import", "register"];
    expect(ids(null, verwalter({ bereiche: null }))).toEqual(alle);
    expect(ids("f1", verwalter({ bereiche: null }))).toEqual(alle);
    // Finanzen ist eine Gruppe in „Fonds und Investoren“.
    expect(gruppen.find((g) => g.id === "finanzen")!.oben).toBe("Fonds und Investoren");
  });

  it("„Investoren und Zugänge“ nur mit der Stufe Verwalter: sonst führte der Eintrag bloß zu den Kapitalkonten", () => {
    for (const fonds of [null, "f1"]) {
      expect(ids(fonds, als({ bereiche: null }))).not.toContain("investoren");
      expect(ids(fonds, als({ bereiche: null }))).toContain("kapitalkonten");
    }
    expect(ids("f2", verwalter({ bereiche: null }))).not.toContain("investoren");
  });

  it("Ziele: Listen über alle Fonds, je Fonds die Seite im Fonds; Seiten nur je Fonds führen unter „Alle Fonds“ auf die Fondswahl", () => {
    const ziel = (fondsId: string | null, id: string) => hauptNavigation(de, als({ bereiche: null }), fondsId).flatMap((g) => g.items).find((i) => i.id === id)!.ziel;
    expect(ziel(null, "uebersicht")).toMatchObject({ to: "/portfolio" });
    expect(ziel("f1", "uebersicht")).toMatchObject({ to: "/funds/$fundId", params: { fundId: "f1" } });
    expect(ziel(null, "bewertungen")).toMatchObject({ to: "/valuations" });
    expect(ziel("f1", "bewertungen")).toMatchObject({ to: "/funds/$fundId/valuation-round", params: { fundId: "f1" } });
    expect(ziel(null, "kennzahlen")).toMatchObject({ to: "/metric-requests" });
    expect(ziel(null, "berichte")).toMatchObject({ to: "/reports" });
    expect(ziel(null, "meldungen")).toMatchObject({ to: "/filings" });
    expect(ziel("f1", "unternehmen")).toMatchObject({ to: "/companies", search: { fondsId: "f1" } });
    expect(ziel(null, "belege")).toMatchObject({ to: "/funds", search: { seite: "belege" } });
    expect(ziel("f1", "belege")).toMatchObject({ to: "/funds/$fundId/vouchers", params: { fundId: "f1" } });
    expect(ziel(null, "dealflow")).toEqual(ziel("f1", "dealflow"));
  });

  it("nach Bereichen: unter „Alle Fonds“ irgendwo, im Fonds an diesem Fonds; Gruppen ohne Eintrag entfallen", () => {
    expect(ids(null, als({ bereiche: ["kontakte"] }))).toEqual(["heute", "fonds", "stammdaten", "kontakte", "wiedervorlagen", "register"]);
    expect(ids("f1", als({ bereiche: ["finanzen", "berichte"] }))).toEqual(["heute", "quartal", "fonds", "kapitalkonten", "berichte", "stammdaten", "journal", "belege", "zinsen", "buchhaltung"]);
    // An einem Fonds ohne Rolle erscheinen nur Einträge ohne Bereich.
    expect(ids("f2", als({ bereiche: null }))).toEqual(["heute", "fonds", "stammdaten", "dealflow", "kontakte", "wiedervorlagen", "import", "register"]);
  });

  it("aktiv nach Pfad, in beiden Zuständen gleich", () => {
    const gruppen = hauptNavigation(de, verwalter({ bereiche: null }), "f1");
    const aktiv = (pfad: string, seite?: string) => gruppen.flatMap((g) => g.items).filter((i) => i.aktiv({ pfad, seite })).map((i) => i.id);
    expect(aktiv("/funds/f1")).toEqual(["uebersicht"]);
    expect(aktiv("/portfolio")).toEqual(["uebersicht"]);
    expect(aktiv("/valuations")).toEqual(["bewertungen"]);
    expect(aktiv("/funds/f1/reserves")).toEqual(["planung"]);
    expect(aktiv("/funds/f1/scenarios")).toEqual(["planung"]);
    expect(aktiv("/funds/f1/valuation-scenarios")).toEqual(["planung"]);
    expect(aktiv("/funds/f1/capital")).toEqual(["kapitalkonten"]);
    expect(aktiv("/funds/f1/investors")).toEqual(["investoren"]);
    expect(aktiv("/funds")).toEqual(["fonds"]);
    expect(aktiv("/funds", "belege")).toEqual(["belege"]);
    expect(aktiv("/funds/f1/interest")).toEqual(["zinsen"]);
    expect(aktiv("/interest-runs/z1")).toEqual(["zinsen"]);
    expect(aktiv("/reports/templates")).toEqual([]);
    expect(aktiv("/follow-ups")).toEqual(["wiedervorlagen"]);
  });

  it("Krümel: Fachgebiet / Gruppe / Eintrag / Seite", () => {
    const kontext: Kontext = { art: "fonds", gruppen: hauptNavigation(de, als({ bereiche: null }), "f1"), pfad: [] };
    expect(brotkruemel(de, { pfad: "/vouchers/b1" }, kontext).map((k) => k.label)).toEqual(["Fonds und Investoren", "Finanzen", "Belege", "Beleg"]);
    expect(brotkruemel(de, { pfad: "/funds/f1/capital-source/called/m1/p1" }, kontext).map((k) => k.label)).toEqual(["Fonds und Investoren", "Kapitalkonten", "Herkunft"]);
    expect(brotkruemel(de, { pfad: "/funds/f1/scenarios" }, kontext).map((k) => k.label)).toEqual(["Portfolio", "Planung"]);
    expect(brotkruemel(de, { pfad: "/funds/f1/valuation-scenarios" }, kontext).map((k) => k.label)).toEqual(["Portfolio", "Planung", "Bewertungsszenarien"]);
    expect(brotkruemel(de, { pfad: "/funds/f1/reserves" }, kontext).map((k) => k.label)).toEqual(["Portfolio", "Planung", "Reserven"]);
    const global: Kontext = { art: "global", gruppen: hauptNavigation(de, als({ bereiche: null }), null), pfad: [] };
    expect(brotkruemel(de, { pfad: "/deals/d1" }, global).map((k) => k.label)).toEqual(["Beziehungen", "Dealflow", "Deal"]);
    expect(brotkruemel(de, { pfad: "/metric-requests" }, global).map((k) => k.label)).toEqual(["Portfolio", "Kennzahlenabfragen"]);
  });
});

describe("Fonds-Umschalter", () => {
  const alles = () => true;
  const nurFinanzen = (_m: string, _f: string, bereich: string) => bereich === "finanzen" || bereich === "";
  const ort = (routeId: string, search: Record<string, unknown> = {}) => ({ routeId, search });

  it.each<[string, Record<string, unknown>, string, Record<string, unknown>]>([
    ["/portfolio", {}, "/funds/$fundId", {}],
    ["/valuations", {}, "/funds/$fundId/valuation-round", {}],
    ["/metric-requests", {}, "/funds/$fundId/metrics", {}],
    ["/reports", {}, "/funds/$fundId/reports", {}],
    ["/filings", {}, "/funds/$fundId/filings", {}],
    ["/funds", { seite: "belege" }, "/funds/$fundId/vouchers", {}],
    ["/funds/$fundId/journal", {}, "/funds/$fundId/journal", {}],
    ["/vouchers/$id", {}, "/funds/$fundId/vouchers", {}],
    ["/funds/$fundId/capital-source/$metric/$movementId/$positionId", {}, "/funds/$fundId/capital", {}],
    ["/dealflow", {}, "/funds/$fundId", {}],
  ])("„Alle Fonds“ → Fonds: %s %o führt auf %s", (route, search, ziel) => {
    expect(umschalterZiel(ort(route, search), "f2", alles)).toMatchObject({ to: ziel, params: { fundId: "f2" } });
  });

  it("Listen mit dem Fonds als Filter behalten ihn in der Suche", () => {
    expect(umschalterZiel(ort("/companies"), "f2", alles)).toEqual({ to: "/companies", search: { fondsId: "f2" } });
    expect(umschalterZiel(ort("/companies", { fondsId: "f2" }), null, alles)).toEqual({ to: "/companies", search: {} });
  });

  it.each<[string, string, Record<string, unknown>]>([
    ["/funds/$fundId/", "/portfolio", {}],
    ["/funds/$fundId/valuation-round", "/valuations", {}],
    ["/funds/$fundId/metrics", "/metric-requests", {}],
    ["/funds/$fundId/reports/templates", "/reports", {}],
    ["/reports/$id", "/reports", {}],
    ["/filings/$id", "/filings", {}],
    ["/funds/$fundId/reserves", "/funds", { seite: "planung" }],
    ["/funds/$fundId/valuation-scenarios", "/funds", { seite: "planung" }],
    ["/funds/$fundId/interest", "/funds", { seite: "zinsen" }],
    ["/interest-runs/$id", "/funds", { seite: "zinsen" }],
    ["/funds/$fundId/settings", "/funds", { seite: "stammdaten" }],
    ["/funds/$fundId/capital-source/$metric/$movementId/$positionId", "/funds", { seite: "kapitalkonten" }],
  ])("Fonds → „Alle Fonds“: %s führt auf %s %o", (route, ziel, search) => {
    expect(umschalterZiel(ort(route), null, alles)).toEqual({ to: ziel, search });
  });

  it("ohne Recht für den Bereich der Seite im anderen Fonds öffnen sich dessen Stammdaten", () => {
    expect(umschalterZiel(ort("/valuations"), "f2", nurFinanzen)).toMatchObject({ to: "/funds/$fundId/settings", params: { fundId: "f2" } });
    expect(umschalterZiel(ort("/funds/$fundId/journal"), "f2", nurFinanzen)).toMatchObject({ to: "/funds/$fundId/journal", params: { fundId: "f2" } });
    expect(umschalterZiel(ort("/funds/$fundId/reports"), "f2", nurFinanzen)).toMatchObject({ to: "/funds/$fundId/settings" });
  });
});
