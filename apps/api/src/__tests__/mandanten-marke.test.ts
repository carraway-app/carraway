import { createCanvas } from "@napi-rs/canvas";
import { aenderung, mandantMarke } from "@carraway/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { erstelleTestApp, person, type Testperson } from "./hilfen-auth";
import { json, oeffneTestdb } from "./hilfen";

const { db, pool } = oeffneTestdb();
const app = erstelleTestApp(db);
const fremd = person("marke-ohne-verwaltung");
const png = createCanvas(12, 4).toBuffer("image/png");
const send = (method: string, body?: unknown, als?: Testperson | null) => app.requestApi("/branding", {
  method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  ...(als === undefined ? {} : { als }),
});
const logo = () => app.requestApi("/branding/logo", { als: null });

beforeEach(async () => { await db.delete(mandantMarke); });
afterAll(async () => { await db.delete(mandantMarke); await pool.end(); });

describe("Marke der Installation", () => {
  it("liefert den Standard, speichert Logo und Akzent für öffentliche Seiten und setzt beides zurück", async () => {
    expect(await json(await send("GET", undefined, null))).toEqual({ accent: null, light: null, dark: null, logo: null });
    expect((await logo()).status).toBe(404);

    const hoch = await send("PUT", { accent: "#19316B", logo: Buffer.concat([png, Buffer.from("Metadaten")]).toString("base64") });
    expect(hoch.status).toBe(200);
    expect(await json(hoch)).toEqual({ accent: "#19316b", light: "#19316b", dark: null, logo: "/api/v1/branding/logo" });
    const bild = await logo();
    expect(bild.headers.get("content-type")).toBe("image/png");
    expect(bild.headers.get("x-content-type-options")).toBe("nosniff");
    expect(bild.headers.get("cache-control")).toBe("no-store");
    expect(Buffer.from(await bild.arrayBuffer()).includes("Metadaten")).toBe(false);

    expect(await json(await send("PUT", { accent: "#FFDD88" }))).toEqual({ accent: "#ffdd88", light: null, dark: "#ffdd88", logo: "/api/v1/branding/logo" });
    expect((await send("DELETE")).status).toBe(204);
    expect((await logo()).status).toBe(404);
    const audit = await db.select().from(aenderung).where(eq(aenderung.tabelle, "mandant_marke"));
    expect(audit.some(a => a.aktion === "zuruecksetzen")).toBe(true);
    expect(JSON.stringify(audit)).not.toContain(png.toString("base64"));
  });

  it("normalisiert JPEG und weist SVG, falsche Signaturen, übergroße Bilder und CSS zurück", async () => {
    for (const datei of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), png.subarray(0, 23), createCanvas(1201, 1).toBuffer("image/png")]) {
      expect((await send("PUT", { accent: null, logo: datei.toString("base64") })).status).toBe(422);
    }
    const jpeg = createCanvas(12, 4).toBuffer("image/jpeg").toString("base64");
    expect((await send("PUT", { accent: "red; background:black", logo: jpeg })).status).toBe(400);
    expect((await send("PUT", { accent: null, logo: Buffer.alloc(512 * 1024 + 1024).toString("base64") })).status).toBe(413);
    expect((await send("PUT", { accent: null, logo: jpeg })).status).toBe(200);
    expect((await logo()).headers.get("content-type")).toBe("image/png");
    expect((await send("PUT", { accent: null, logo: null })).status).toBe(200);
    expect((await logo()).status).toBe(404);
  });

  it("begrenzt Änderungen auf die globale Verwaltung der Installation", async () => {
    expect((await send("PUT", { accent: "#19316b" }, null)).status).toBe(401);
    expect((await send("PUT", { accent: "#19316b" }, fremd)).status).toBe(403);
    expect((await send("DELETE", undefined, fremd)).status).toBe(403);
    expect((await send("PUT", { accent: "#19316b", installation: "andere-installation" })).status).toBe(400);
    expect(await json(await send("GET", undefined, null))).toEqual({ accent: null, light: null, dark: null, logo: null });
  });
});
