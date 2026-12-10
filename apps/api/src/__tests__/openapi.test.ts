import { Validator } from "@seriousme/openapi-schema-validator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REGELN } from "../rechte/tabelle";
import { json, leeren, oeffneTestdb } from "./hilfen";
import { grundbestand, ID } from "./hilfen-instrumente";
import { erstelleTestApp, legeInvestorAn, person } from "./hilfen-auth";

const { db, pool } = oeffneTestdb();
const t = erstelleTestApp(db);

type Operation = { parameters?: { name?: string; in?: string; required?: boolean; schema?: Record<string, unknown>; $ref?: string }[]; requestBody?: { content: Record<string, { schema: Record<string, unknown> }> }; responses: Record<string, { description: string }>; "x-carraway-access": unknown; security: unknown[] };
let doc: { openapi: string; paths: Record<string, Record<string, Operation>>; components: { schemas: Record<string, unknown> } };

beforeAll(async () => {
  const antwort = await t.request("/openapi.json");
  expect(antwort.status).toBe(200);
  doc = await json(antwort);
});
afterAll(async () => {
  await pool.end();
});

const alsPfad = (muster: string) => muster.replace(/:([A-Za-z0-9_]+)/g, "{$1}").replace(/\*/g, "{path}");

describe("OpenAPI 3.1", () => {
  it("ist mit Anmeldung abrufbar und ein gültiges OpenAPI-3.1-Dokument (Schema-Validator)", async () => {
    expect(doc.openapi).toBe("3.1.0");
    const ergebnis = await new Validator().validate(doc as never);
    expect(ergebnis.valid, JSON.stringify(ergebnis.errors)).toBe(true);
    // Gegenprobe: Der Validator erkennt ein kaputtes Dokument.
    const kaputt = { ...doc, paths: { "/x": { get: { responses: 42 } } } };
    expect((await new Validator().validate(kaputt as never)).valid).toBe(false);
  });

  it("deckt jede Route der Berechtigungstabelle ab und kennt keine Route ohne Regel", () => {
    const fehlend = REGELN.filter((r) => !doc.paths[alsPfad(r.muster)]?.[r.methode.toLowerCase()]).map((r) => `${r.methode} ${r.muster}`);
    expect(fehlend).toEqual([]);
    const ohneRegel: string[] = [];
    for (const [pfad, methoden] of Object.entries(doc.paths)) for (const [methode, op] of Object.entries(methoden)) if (!op["x-carraway-access"]) ohneRegel.push(`${methode} ${pfad}`);
    expect(ohneRegel).toEqual([]);
    const anzahl = Object.values(doc.paths).reduce((n, m) => n + Object.keys(m).length, 0);
    expect(anzahl).toBe(REGELN.length);
  });

  it("Schemata aus den Zod-Validatoren: Körper, Abfrage, Pfad, Idempotency-Key, Zugriff", () => {
    const neu = doc.paths["/organizations"]!.post!;
    const schema = neu.requestBody!.content["application/json"]!.schema as { properties: Record<string, { enum?: string[] }>; required: string[] };
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(["name", "kind", "sector", "city", "website", "duplicateConfirmed"]));
    expect(schema.properties.kind!.enum).toEqual(["company", "investor", "advisor", "other"]);
    expect(schema.required).toEqual(expect.arrayContaining(["name", "kind"]));
    expect(neu.parameters!.some((p) => p.$ref === "#/components/parameters/IdempotencyKey")).toBe(true);
    expect(neu["x-carraway-access"]).toMatchObject({ access: "role", role: "editor" });

    const liste = doc.paths["/organizations"]!.get!;
    expect(liste.parameters!.map((p) => p.name)).toEqual(expect.arrayContaining(["search", "kind", "limit", "cursor", "changedSince"]));
    const detail = doc.paths["/organizations/{id}"]!.get!;
    expect(detail.parameters![0]).toMatchObject({ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } });
    expect(doc.paths["/funds"]!.get!.parameters!.map((p) => p.name)).toContain("changedSince");
    expect(doc.paths["/investments/{id}/instrument-data"]!.get!.parameters!.map((p) => p.name)).toEqual(expect.arrayContaining(["asOf", "knowledgeDate"]));
    expect(doc.paths["/batch"]!.post!.requestBody!.content["application/json"]!.schema).toMatchObject({ properties: { operations: { maxItems: 100 } } });
    expect(doc.paths["/import/runs"]!.post!.requestBody!.content["multipart/form-data"]).toBeDefined();
    const upload = doc.paths["/documents"]!.post!.requestBody!.content["multipart/form-data"]!.schema as { required: string[]; properties: Record<string, unknown> };
    expect(upload.required).toEqual(["file", "targets"]);
    expect(Object.keys(upload.properties)).toEqual(expect.arrayContaining(["file", "targets", "classification", "confidential"]));
    expect(doc.paths["/documents/{id}/replace"]!.post!.requestBody!.content["multipart/form-data"]).toBeDefined();
    expect(doc.paths["/documents/{id}/file"]!.get!.parameters!.map((p) => p.name)).toEqual(expect.arrayContaining(["id", "inline"]));
    expect(doc.paths["/documents/search"]!.get!.parameters!.map((p) => p.name)).toEqual(expect.arrayContaining(["q", "limit"]));
    expect(doc.paths["/documents/{id}"]!.delete!["x-carraway-access"]).toMatchObject({ access: "role", role: "admin" });
    expect(doc.paths["/changes"]!.get!.parameters!.map((p) => p.name)).toEqual(expect.arrayContaining(["since", "table", "cursor", "limit"]));
    expect(doc.paths["/export"]!.get!["x-carraway-access"]).toMatchObject({ access: "global_admin" });
    expect(doc.paths["/health"]!.get!.security).toEqual([]);
    expect(doc.paths["/interest-runs/{id}/post"]!.post!["x-carraway-access"]).toMatchObject({ role: "approver", humanOnly: true });
    expect(doc.paths["/funds/{fundId}/investor-access/closings"]!.post!.parameters)
      .toContainEqual(expect.objectContaining({ name: "fundId", in: "path", required: true }));
    expect(doc.paths["/funds/{id}/fees-and-expenses"]!.post!.requestBody!.content["application/json"]!.schema)
      .toMatchObject({ properties: { type: { enum: ["management_fee", "fund_expense"] } } });
    expect(Object.keys(doc.components.schemas)).toEqual(expect.arrayContaining(["ErrorResponse", "FieldError"]));
  });

  it("dokumentiert die Bewertungseinstellungen bei Fondsdetails und Änderungen", () => {
    const fonds = doc.paths["/funds"]!;
    const fondsDetail = doc.paths["/funds/{id}"]!;
    const anlage = fonds.post!.requestBody!.content["application/json"]!.schema;
    expect(Object.keys(anlage.properties as object).sort()).toEqual(["currency", "name", "shortName", "subscribedCapital", "vintage"]);
    const aenderung = fondsDetail.patch!.requestBody!.content["application/json"]!.schema;
    expect(aenderung).toMatchObject({
      properties: {
        valuationApprovalsRequired: { anyOf: [{ const: 1 }, { const: 2 }] },
        valuationReview: {
          anyOf: [
            { properties: {
              active: { type: "boolean" },
              justificationMonths: { type: "integer", minimum: 1, maximum: 120 },
              concentrationMonths: { type: "integer", minimum: 1, maximum: 120 },
              concentrationPercent: { type: "number", minimum: 0, maximum: 100 },
            } },
            { type: "null" },
          ],
        },
      },
    });
    for (const feld of ["valuationApprovalsRequired", "valuationReview"]) {
      expect(fondsDetail.get!.responses["2XX"]!.description).toContain(feld);
      expect(fondsDetail.patch!.responses["2XX"]!.description).toContain(feld);
      expect(fonds.get!.responses["2XX"]!.description).not.toContain(feld);
      expect(fonds.post!.responses["2XX"]!.description).not.toContain(feld);
    }
  });

  it("beschreibt die englischen Buchhaltungsrouten einschließlich Upload und Belegprüfung", () => {
    expect(doc.paths["/funds/{id}/balance-runs"]!.post!.requestBody!.content["multipart/form-data"]!.schema)
      .toMatchObject({ required: ["file", "periodFrom", "periodTo"] });
    expect(doc.paths["/vouchers/{id}/stage"]!.post!.requestBody!.content["application/json"]!.schema)
      .toMatchObject({ properties: { stage: { enum: ["review", "approval"] }, result: { enum: ["ok", "returned"] } } });
    for (const pfad of ["/belege", "/stapel", "/fonds/{id}/buchungen", "/beteiligungen/{id}/vorgaenge", "/vorgaenge/{id}/storno"]) {
      expect(doc.paths[pfad]).toBeUndefined();
    }
  });

  it("veröffentlicht die englischen Berichts- und Meldeschemata", () => {
    expect(doc.paths["/reports"]!.post!.requestBody!.content["application/json"]!.schema).toMatchObject({
      properties: { reportType: { enum: expect.arrayContaining(["fund_report", "lp_report", "pai_statement"]) }, fundId: { format: "uuid" } },
    });
    const definition = doc.paths["/reporting-definitions"]!.post!.requestBody!.content["application/json"]!.schema;
    expect(definition).toMatchObject({ properties: { definition: { properties: { sections: {}, rules: {} } } } });
    expect(doc.paths["/funds/{id}/reports/fund-report"]!.get!.parameters!.map((p) => p.name)).toEqual(
      expect.arrayContaining(["asOf", "knowledgeDate", "language", "currencyView", "comparisonCurrency"]),
    );
    for (const pfad of ["/berichte", "/meldelaeufe", "/meldedefinitionen", "/dokumente", "/import/laeufe", "/beschlussvorlagen"]) {
      expect(doc.paths[pfad]).toBeUndefined();
    }
  });

  it("weist deutsche Dokumentpfade, Felder und Enum-Werte am HTTP-Eingang ab", async () => {
    const alt = await t.requestApi("/dokumente");
    expect(alt.status).toBe(403);
    const liste = await t.requestApi("/documents?status=active");
    expect(liste.status).toBe(200);
    const daten = await liste.json();
    expect(daten).toHaveProperty("data");
    expect(daten).not.toHaveProperty("daten");
    const falsch = await t.requestApi("/documents?status=aktiv");
    expect(falsch.status).toBe(400);
    expect(await falsch.json()).toMatchObject({ error: { code: "invalid_input", fields: [{ field: "status" }] } });
  });

  it("Docs-Seite: aus dem Dokument gerendert, ohne Skripte und externe Adressen", async () => {
    const antwort = await t.request("/docs");
    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("content-type")).toContain("text/html");
    expect(antwort.headers.get("content-security-policy")).toContain("default-src 'none'");
    const html = await antwort.text();
    expect(html).toContain("<title>Carraway API</title>");
    expect(html).toContain("/organizations/{id}");
    expect(html).toContain("openapi.json");
    expect(html).not.toMatch(/<script|<link|<img|src="|href="https?:/i);
    expect(html.match(/<details/g)!.length).toBe(REGELN.length);
  });
});

describe("Anmeldung für API-Beschreibung und Docs-Seite", () => {
  const adressen = ["/openapi.json", "/docs"];
  const oeffentlich = erstelleTestApp(db, { apiDokuOeffentlich: true });
  beforeAll(async () => {
    await leeren(db);
    await grundbestand(db);
  });

  it("verlangt standardmäßig Anmeldung: ohne Sitzung und ohne Schlüssel 401, mit falschem Schlüssel 401", async () => {
    for (const adresse of adressen) {
      const anonym = await t.request(adresse, { als: null });
      expect(anonym.status, adresse).toBe(401);
      expect((await json(anonym)).error.code).toBe("not_authenticated");
      expect((await t.request(adresse, { als: null, headers: { authorization: "Bearer falsch-falsch-falsch" } })).status, adresse).toBe(401);
    }
  });

  it("liefert mit Sitzung oder API-Schlüssel 200", async () => {
    const neu = await t.request("/api-keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Docs-Probe", scopes: [{ fundId: ID.fonds, permission: "read" }] }),
    });
    expect(neu.status).toBe(201);
    const { key } = (await json(neu)) as { key: string };
    for (const adresse of adressen) {
      expect((await t.request(adresse)).status, `${adresse} Sitzung`).toBe(200);
      expect((await t.request(adresse, { als: null, headers: { authorization: `Bearer ${key}` } })).status, `${adresse} Schlüssel`).toBe(200);
    }
  });

  it("liefert mit der Einstellung apiDokuOeffentlich auch ohne Anmeldung 200", async () => {
    for (const adresse of adressen) expect((await oeffentlich.request(adresse, { als: null })).status, adresse).toBe(200);
    // Andere Routen bleiben geschützt.
    expect((await oeffentlich.request("/funds", { als: null })).status).toBe(401);
  });

  it("zeigt Investor-Benutzern des LP-Portals die Beschreibung nicht", async () => {
    const portal = person("docs-portal");
    await legeInvestorAn(db, portal, []);
    for (const adresse of adressen) expect((await t.request(adresse, { als: portal })).status, adresse).toBe(403);
  });
});
