import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { eq, isNotNull, sql } from "drizzle-orm";
import { mandantMarke, type Db } from "@carraway/db";
import { HEX_FARBE, markenAkzente } from "../marke/farbe";
import { LOGO_MAX_BYTES, normalisiereLogo } from "../marke/logo";
import { fehlerAntwort } from "../fehler";
import { pruefe } from "../pruefung";
import { KEIN_DATENSATZ, schreibe } from "../schreiben";
import { lese } from "../zeitlimit";

const BASE64_MAX = Math.ceil(LOGO_MAX_BYTES / 3) * 4;
const eingabe = z.strictObject({
  accent: z.string().regex(HEX_FARBE).transform(f => f.toLowerCase()).nullable(),
  logo: z.string().min(1).max(BASE64_MAX).nullable().optional(),
});

function ansicht(zeile?: { accent: string | null; hatLogo: boolean }) {
  const accent = zeile?.accent ?? null;
  return { accent, ...markenAkzente(accent), logo: zeile?.hatLogo ? "/api/v1/branding/logo" : null };
}

export function markenRouten(db: Db) {
  const felder = { accent: mandantMarke.akzent, hatLogo: isNotNull(mandantMarke.logo).mapWith(Boolean) };
  return new Hono()
    .use("*", async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    })
    .get("/", async c => {
      const [zeile] = await lese(db, tx => tx.select(felder).from(mandantMarke));
      return c.json(ansicht(zeile), 200);
    })
    .get("/logo", async c => {
      const [zeile] = await lese(db, tx => tx.select({ logo: mandantMarke.logo }).from(mandantMarke));
      if (!zeile?.logo) return c.body(null, 404);
      return c.body(new Uint8Array(Buffer.from(zeile.logo, "base64")), 200, {
        "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'",
      });
    })
    .put("/", bodyLimit({ maxSize: BASE64_MAX + 512, onError: c => fehlerAntwort(c, 413, "invalid_input", "The logo exceeds the maximum size.") }), pruefe("json", eingabe), async c => {
      const { accent, logo } = c.req.valid("json");
      const daten = typeof logo === "string" ? await normalisiereLogo(logo) : logo;
      const zeile = await schreibe(db, c, async (tx, protokoll) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('mandant_marke'))`);
        const [vorher] = await tx.select(felder).from(mandantMarke);
        const [nachher] = await tx.insert(mandantMarke).values({ akzent: accent, logo: daten ?? null })
          .onConflictDoUpdate({ target: mandantMarke.id, set: { akzent: accent, ...(daten !== undefined ? { logo: daten } : {}) } })
          .returning(felder);
        await protokoll("konfigurieren", "mandant_marke", KEIN_DATENSATZ, vorher ?? null, { ...nachher, logoGeaendert: daten !== undefined });
        return nachher;
      });
      return c.json(ansicht(zeile), 200);
    })
    .delete("/", async c => {
      await schreibe(db, c, async (tx, protokoll) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('mandant_marke'))`);
        const [vorher] = await tx.delete(mandantMarke).where(eq(mandantMarke.id, 1)).returning(felder);
        if (vorher) await protokoll("zuruecksetzen", "mandant_marke", KEIN_DATENSATZ, vorher, null);
      });
      return c.body(null, 204);
    });
}
