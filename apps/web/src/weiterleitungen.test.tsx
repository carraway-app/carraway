import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { tabSuche } from "./lib/tabs";
import { SEITEN } from "./sitemap";
import { alsRolle, fehler, FONDS_ID, rendereApp, spieleApi } from "./test/hilfen";
import { ALTE_ORTE, alterOrt, DATEN_ADRESSEN, ORGANISATION_ORTE, ortUmschreiben, SUCH_ALIASE, suchAlias, WEITERLEITUNGEN, weiterleitungVon, type Weiterleitung } from "./weiterleitungen";
import { BEISPIELE } from "./weiterleitungen.beispiele";
import { kannWeiterleiten, NUR_FRUEHERE_ADRESSEN } from "./weiterleitungen.sofort";

/** Das Beispiel zu einer Weiterleitung (Test-Daten getrennt von der Tabelle). */
const beispiel = (w: Weiterleitung) => {
  const b = BEISPIELE[w.id];
  if (!b) throw new Error(`Kein Beispiel für ${w.id}`);
  return b;
};

const ids = new Set(SEITEN.map((s) => s.id));
/** Die Kennung der Route zu einer Navigation (`/funds/$fundId` ist die Übersicht, Kennung mit Schrägstrich). */
const routeZu = (to: string) => (to === "/funds/$fundId" ? "/funds/$fundId/" : to);
/** Orte der Akte der Beteiligung (`komponenten/akte/orte.tsx`), auf die frühere Reiter zeigen dürfen. */
const ORTE = ["uebersicht", "bewertung", "kennzahlen", "kapitaltabelle", "zahlungen", "ablage", "stammdaten"];

describe("Weiterleitungstabelle", () => {
  it("Kennungen sind eindeutig; Quelle und Ziel jeder Weiterleitung sind Routen der Sitemap", () => {
    const kennungen = WEITERLEITUNGEN.map((w) => w.id);
    expect(new Set(kennungen).size).toBe(kennungen.length);
    for (const w of WEITERLEITUNGEN) {
      expect(ids.has(w.von), `${w.id}: Quelle ${w.von}`).toBe(true);
      // Die Seiten der Erweiterungen kennt nur die Sitemap der Erweiterungen (dort geprüft).
      if (w.nach !== "erweiterung") expect(ids.has(w.nach), `${w.id}: Ziel ${w.nach}`).toBe(true);
    }
  });

  it("die Vorprüfung des Routers lässt jede Regel zu: frühere Adressen immer, sonst mit einem früheren Parameter; ohne ihn gilt keine Regel", () => {
    for (const w of WEITERLEITUNGEN) {
      const b = beispiel(w);
      // Regeln an aufgelösten Daten (Firma hinter Beteiligung oder Organisation): der Router fragt mit Firma immer, ohne sie gilt keine Regel.
      if (DATEN_ADRESSEN.includes(w.von)) {
        expect(b.eingabe.firma, w.id).toBeDefined();
        expect(w.ziel({ ...b.eingabe, firma: undefined }), w.id).toBeUndefined();
        continue;
      }
      expect(kannWeiterleiten(w.von, b.eingabe.search), w.id).toBe(true);
      // Wo die Vorprüfung ohne frühere Parameter abwinkt, darf die Regel ohne sie auch nicht gelten.
      if (!NUR_FRUEHERE_ADRESSEN.includes(w.von)) {
        // Frühere Parameter: `tab`, `fondsId` und unter `/contacts` `objekt=deal` (die frühere Tabelle der Deals) und `objekt=heute` (heute Heute).
        const ohne = Object.fromEntries(Object.entries(b.eingabe.search).filter(([k, v]) => k !== "tab" && k !== "fondsId" && !(w.von === "/contacts" && k === "objekt" && (v === "deal" || v === "heute"))));
        expect(kannWeiterleiten(w.von, ohne), w.id).toBe(false);
        expect(w.ziel({ ...b.eingabe, search: ohne }), w.id).toBeUndefined();
      }
    }
    for (const route of NUR_FRUEHERE_ADRESSEN) expect(WEITERLEITUNGEN.some((w) => w.von === route), route).toBe(true);
  });

  it("jede Weiterleitung hat genau ein Beispiel, und es gibt keine Beispiele ohne Weiterleitung", () => {
    expect(Object.keys(BEISPIELE).sort()).toEqual(WEITERLEITUNGEN.map((w) => w.id).sort());
  });

  it("jedes Beispiel führt auf das erwartete Ziel; ohne die Bedingung gilt die Weiterleitung nicht", () => {
    for (const w of WEITERLEITUNGEN) {
      const b = beispiel(w);
      expect(w.ziel(b.eingabe), w.id).toEqual(b.ziel);
      if (b.wenn !== "immer") expect(w.ziel({ params: b.eingabe.params, search: {}, zeit: {} }), w.id).toBeUndefined();
    }
  });

  it("keine Kette: das Ziel jedes Beispiels löst keine weitere Weiterleitung aus und ist selbst keine Quelle", () => {
    const quellen = new Set(WEITERLEITUNGEN.map((w) => w.von));
    for (const w of WEITERLEITUNGEN) {
      const { ziel, eingabe } = beispiel(w);
      const route = routeZu(ziel.to);
      if (w.nach !== "erweiterung") expect(route, w.id).toBe(w.nach);
      const naechste = weiterleitungVon(route, { params: ziel.params ?? {}, search: ziel.search, zeit: {}, eigeneSeiten: eingabe.eigeneSeiten ?? [] });
      expect(naechste, `${w.id} → ${ziel.to}`).toBeUndefined();
      if (w.nach !== "erweiterung") expect(quellen.has(w.nach) && naechste !== undefined, w.id).toBe(false);
    }
  });

  it("die Weiterleitung nimmt nur die erste passende Regel einer Route", () => {
    const eingabe = { params: { fundId: "f1" }, search: { tab: "termine" }, zeit: {} };
    expect(weiterleitungVon("/funds/$fundId/", eingabe)).toEqual({ to: "/today", search: {} });
    expect(weiterleitungVon("/funds/$fundId/", { ...eingabe, search: { tab: "kennzahlen" } })).toBeUndefined();
    expect(weiterleitungVon("/portfolio", eingabe)).toBeUndefined();
  });
});

describe("Frühere Adressen einer Firma", () => {
  /** Orte und Sichten der Unternehmensakte (`seiten/Unternehmensakte.tsx`), auf die frühere Orte der Organisation zeigen dürfen. */
  const AKTE: Record<string, readonly string[]> = {
    kontakte: ["kontakte", "beziehungen", "aktivitaeten", "termine", "aufgaben"],
    deals: ["deals", "beteiligungen"],
    kapitaltabelle: ["runden", "anteile", "wasserfall", "register"],
    ablage: ["dokumente", "gremien", "firmendokumente", "verknuepft"],
    stammdaten: ["attribute", "foerderung", "felder-beteiligung", "felder-instrument", "vehikel"],
  };
  const firma = { organisationId: "o1" };

  it("jeder frühere Ort der Organisation führt auf einen Ort und eine Sicht der Akte, ohne frühere Kennung (keine Kette)", () => {
    for (const [alt, ort] of Object.entries(ORGANISATION_ORTE)) {
      expect(Object.keys(AKTE), alt).toContain(ort.tab);
      if (ort.unter) expect(AKTE[ort.tab!], alt).toContain(ort.unter);
      expect(alterOrt(ort.tab!), alt).toBeUndefined();
      expect(ortUmschreiben(ort.tab, ort.unter), alt).toBeUndefined();
    }
  });

  it.each([
    [{}, { tab: "kontakte" }],
    [{ tab: "uebersicht", unter: "beziehungen" }, { tab: "kontakte", unter: "beziehungen" }],
    [{ tab: "engagement", unter: "beteiligungen" }, { tab: "deals", unter: "beteiligungen" }],
    [{ tab: "engagement", unter: "vehikel" }, { tab: "stammdaten", unter: "vehikel" }],
    [{ tab: "runden" }, { tab: "kapitaltabelle" }],
    [{ tab: "register" }, { tab: "kapitaltabelle", unter: "register" }],
    [{ tab: "aktivitaet", unter: "termine" }, { tab: "kontakte", unter: "termine" }],
    [{ tab: "aufgaben" }, { tab: "kontakte", unter: "aufgaben" }],
    [{ tab: "dokumente" }, { tab: "ablage", unter: "firmendokumente" }],
    [{ tab: "verknuepft" }, { tab: "ablage", unter: "verknuepft" }],
    [{ tab: "gibt-es-nicht" }, { tab: "kontakte" }],
  ])("Organisation %o → Akte %o", (alt, neu) => {
    expect(weiterleitungVon("/organizations/$id", { params: { id: "o1" }, search: alt, zeit: {}, firma })).toEqual({ to: "/companies/$organisationId", params: { organisationId: "o1" }, search: neu });
  });

  it("die frühere ansicht=kennzahlen|esg der Beteiligung führt in die Kennzahlen der Akte; ein tab geht vor", () => {
    const zu = (search: Record<string, unknown>) => weiterleitungVon("/investments/$id", { params: { id: "b1" }, search, zeit: {}, firma: { organisationId: "o1", fondsId: "f1" } })?.search;
    expect(zu({ ansicht: "esg" })).toEqual({ fonds: "f1", tab: "kennzahlen", unter: "esg" });
    expect(zu({ ansicht: "kennzahlen" })).toEqual({ fonds: "f1", tab: "kennzahlen" });
    expect(zu({ ansicht: "unbekannt" })).toEqual({ fonds: "f1" });
    expect(zu({ ansicht: "esg", tab: "zahlungen" })).toEqual({ fonds: "f1", tab: "zahlungen" });
  });

  it("die Beteiligung behält Ort, Sicht, Stichtag, Wissensstand und Auswahl; der Fonds der Position kommt dazu", () => {
    const search = { tab: "bewertung", unter: "bewertungen", bewertungId: "w1", stichtag: "2026-06-30", stand: "2026-07-01T00:00:00Z" };
    expect(weiterleitungVon("/investments/$id", { params: { id: "b1" }, search, zeit: {}, firma: { organisationId: "o1", fondsId: "f1" } })).toEqual({ to: "/companies/$organisationId", params: { organisationId: "o1" }, search: { fonds: "f1", ...search } });
    // Ohne aufgelöste Firma (keine Rechte, unbekannt) bleibt die Adresse und zeigt ihren Fehler wie bisher.
    expect(weiterleitungVon("/investments/$id", { params: { id: "b1" }, search, zeit: {} })).toBeUndefined();
    expect(weiterleitungVon("/organizations/$id", { params: { id: "o1" }, search: {}, zeit: {} })).toBeUndefined();
  });
});

describe("Frühere Suchparameter", () => {
  it("jeder Alias gehört zu einer Route der Sitemap und bildet nur auf tab und unter ab", () => {
    for (const a of SUCH_ALIASE) {
      expect(ids.has(a.route), a.id).toBe(true);
      expect(Object.keys(a.abbildung("kennzahlen")).every((k) => k === "tab" || k === "unter"), a.id).toBe(true);
    }
  });

  it("tabSuche liest den früheren Parameter, solange kein tab angegeben ist", () => {
    expect(tabSuche({ bereich: "saldenlisten" }, suchAlias("buchhaltung-bereich"))).toEqual({ tab: "saldenlisten" });
    expect(tabSuche({ bereich: "mail" }, suchAlias("verwaltung-bereich"))).toEqual({ tab: "mail" });
    expect(tabSuche({ tab: "bewertung", bereich: "export" }, suchAlias("buchhaltung-bereich"))).toEqual({ tab: "bewertung" });
  });

  it("ein unbekannter Alias ist ein Fehler", () => {
    expect(() => suchAlias("gibt-es-nicht")).toThrow();
  });
});

describe("Frühere Orte der Beteiligung", () => {
  it("Ziele sind Orte der Akte und selbst keine früheren Orte (keine Kette)", () => {
    const ziele = Object.values(ALTE_ORTE).map(([ort]) => ort);
    for (const ort of ziele) {
      expect(ORTE, ort).toContain(ort);
      expect(alterOrt(ort), ort).toBeUndefined();
    }
    for (const [tab, unter] of [["finanzierung", "kapitaltabelle"], ["finanzierung", "wasserfall"], ["felder", undefined], ["felder", "instrument"]] as const) {
      const neu = ortUmschreiben(tab, unter);
      expect(ORTE).toContain(neu?.tab);
      expect(ortUmschreiben(neu?.tab, neu?.unter)).toBeUndefined();
      expect(alterOrt(neu?.tab ?? "")).toBeUndefined();
    }
  });

  it("Umschreibung und Tabelle antworten wie bisher", () => {
    expect(ortUmschreiben("finanzierung", "kapitaltabelle")).toEqual({ tab: "kapitaltabelle", unter: "anteile" });
    expect(ortUmschreiben("finanzierung", "wasserfall")).toEqual({ tab: "kapitaltabelle", unter: "wasserfall" });
    expect(ortUmschreiben("felder", undefined)).toEqual({ tab: "stammdaten", unter: "felder-beteiligung" });
    expect(ortUmschreiben("felder", "instrument")).toEqual({ tab: "stammdaten", unter: "felder-instrument" });
    expect(ortUmschreiben("finanzierung", "runden")).toBeUndefined();
    expect(alterOrt("finanzierung")).toEqual(["kapitaltabelle", "runden"]);
    expect(alterOrt("unternehmen")).toEqual(["kennzahlen", undefined]);
    // Namen aus dem Prototyp von Object sind keine früheren Reiter.
    expect(alterOrt("constructor")).toBeUndefined();
  });
});

describe("Der Router führt die Tabelle aus", () => {
  it("/administration/mail führt auf den Reiter Mail der Verwaltung", async () => {
    spieleApi();
    const { router } = rendereApp("/administration/mail");
    await waitFor(() => expect(router.state.location.pathname).toBe("/administration"));
    expect(router.state.location.search).toEqual({ tab: "mail" });
  });

  it("der Reiter Termine der Fondsübersicht und Kontakte › Heute führen auf Heute, die Reiter der Fondsverwaltung dorthin mit Stichtag", async () => {
    spieleApi();
    const termine = rendereApp(`/funds/${FONDS_ID}?tab=termine`);
    await waitFor(() => expect(termine.router.state.location.pathname).toBe("/today"));
    expect(termine.router.state.location.search).toEqual({});
    termine.unmount();

    const kontakteHeute = rendereApp("/contacts?object=today");
    await waitFor(() => expect(kontakteHeute.router.state.location.pathname).toBe("/today"));
    kontakteHeute.unmount();

    const abgrenzung = rendereApp(`/funds/${FONDS_ID}?tab=abgrenzung&asOf=2026-06-30`);
    await waitFor(() => expect(abgrenzung.router.state.location.pathname).toBe(`/funds/${FONDS_ID}/settings`));
    expect(abgrenzung.router.state.location.search).toEqual({ tab: "abgrenzung", stichtag: "2026-06-30" });
  });

  it.each([
    ["", "settings", {}],
    ["&tab=gremien", "settings", { tab: "gremien" }],
    ["&tab=stammdaten", "settings", {}],
    ["&tab=kapital&movementId=0b7f3a52-1c2d-4e5f-8a9b-0c1d2e3f4a5b&asOf=2026-06-30", "capital", { bewegungId: "0b7f3a52-1c2d-4e5f-8a9b-0c1d2e3f4a5b", stichtag: "2026-06-30" }],
    ["&tab=investoren", "investors", {}],
    ["&tab=dokumente", "documents", {}],
  ])("die frühere Fondsverwaltung /funds?fundId=…%s führt auf den Bereich im Fonds", async (rest, ziel, suche) => {
    spieleApi();
    const { router } = rendereApp(`/funds?fundId=${FONDS_ID}${rest}`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/${ziel}`));
    expect(router.state.location.search).toEqual(suche);
  });

  it.each([
    ["/vouchers", "vouchers"],
    ["/interest-runs", "interest-runs"],
    ["/accounting", "accounting"],
    ["/reports/templates", "reports/templates"],
  ])("die frühere Liste %s führt in den Fonds aus fundId, ohne fundId in den zuletzt gewählten", async (alt, neu) => {
    spieleApi();
    const mitFonds = rendereApp(`${alt}?fundId=${FONDS_ID}`);
    await waitFor(() => expect(mitFonds.router.state.location.pathname).toBe(`/funds/${FONDS_ID}/${neu}`));
    expect(mitFonds.router.state.location.search).toEqual({});
    mitFonds.unmount();
    const ohneFonds = rendereApp(alt);
    await waitFor(() => expect(ohneFonds.router.state.location.pathname).toBe(`/funds/${FONDS_ID}/${neu}`));
  });

  it("/reports mit fundId führt in den Fonds, mit Reiter in den zuletzt gewählten; ohne beides bleibt die Liste über alle Fonds", async () => {
    spieleApi({ "/api/v1/reports": { koerper: { data: [], nextCursor: null } } });
    const mitFonds = rendereApp(`/reports?fundId=${FONDS_ID}`);
    await waitFor(() => expect(mitFonds.router.state.location.pathname).toBe(`/funds/${FONDS_ID}/reports`));
    expect(mitFonds.router.state.location.search).toEqual({});
    mitFonds.unmount();
    const mitReiter = rendereApp("/reports?tab=downloads");
    await waitFor(() => expect(mitReiter.router.state.location.pathname).toBe(`/funds/${FONDS_ID}/reports`));
    expect(mitReiter.router.state.location.search).toEqual({ tab: "downloads" });
    mitReiter.unmount();
    const liste = rendereApp("/reports");
    await screen.findByRole("heading", { name: "Berichte", level: 1 });
    expect(liste.router.state.location.pathname).toBe("/reports");
  });

  it("die frühere Buchhaltung behält Reiter (auch section), Saldenlauf, Konto, Stichtag und Wissensstand", async () => {
    spieleApi();
    const stand = "2026-07-01T10:00:00.000Z";
    const { router } = rendereApp(`/accounting?fundId=${FONDS_ID}&section=export&runId=l1&account=0120&asOf=2026-06-30&knowledgeDate=${encodeURIComponent(stand)}`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/accounting`));
    expect(router.state.location.search).toEqual({ tab: "export", laufId: "l1", konto: "0120", stichtag: "2026-06-30", stand });
  });

  it("die früheren Berichte behalten Reiter, Stichtag und Sprache; ein Bericht bleibt unter seiner Adresse", async () => {
    spieleApi();
    const { router } = rendereApp(`/reports?fundId=${FONDS_ID}&tab=downloads&asOf=2026-06-30&language=en`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/reports`));
    expect(router.state.location.search).toEqual({ tab: "downloads", stichtag: "2026-06-30", sprache: "en" });
    expect(weiterleitungVon("/reports/$id", { params: { id: "r1" }, search: {}, zeit: {} })).toBeUndefined();
  });

  it("Fachseiten im Fondsrahmen lesen die Übersicht des Fonds nicht (Finanzen ohne Portfolio)", async () => {
    const api = spieleApi({ "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["finanzen"], bereicheJeFonds: { [FONDS_ID]: { finanzen: "bearbeiter" } } }), "/api/v1/vouchers": { koerper: { data: [] } } });
    const { router } = rendereApp(`/vouchers?fundId=${FONDS_ID}`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/funds/${FONDS_ID}/vouchers`));
    await screen.findByRole("heading", { name: "Belege", level: 1 });
    expect(api.aufrufe.some((a) => a.pfad.endsWith("/uebersicht"))).toBe(false);
  });

  it("der frühere Suchparameter bereich der Verwaltung gilt weiter", async () => {
    spieleApi();
    const verwaltung = rendereApp("/administration?section=mail");
    await waitFor(() => expect(verwaltung.router.state.matches.at(-1)?.routeId).toBe("/administration"));
    expect(verwaltung.router.state.matches.at(-1)?.search).toMatchObject({ tab: "mail" });
  });
});

describe("/investments/$id ist nur noch eine Weiterleitung (Entscheidung 529)", () => {
  const UNBEKANNT = "00000000-0000-4000-8000-0000000000ee";
  it("unbekannte Beteiligung: Adresse bleibt, Meldung „nicht gefunden“, keine Akte", async () => {
    spieleApi({ [`/api/v1/investments/${UNBEKANNT}`]: fehler(404, "investment_not_found") });
    const { router } = rendereApp(`/investments/${UNBEKANNT}`);
    expect(await screen.findByText("Die Beteiligung wurde nicht gefunden.")).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/investments/${UNBEKANNT}`);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("ohne Recht an der Position: Ansicht „Kein Zugriff für Ihre Rolle“, keine Weiterleitung", async () => {
    spieleApi({ [`/api/v1/investments/${UNBEKANNT}`]: fehler(403, "forbidden") });
    const { router } = rendereApp(`/investments/${UNBEKANNT}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Kein Zugriff für Ihre Rolle" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/investments/${UNBEKANNT}`);
  });
});
