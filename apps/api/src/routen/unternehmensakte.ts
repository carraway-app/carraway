import { kontaktJson, pruefeKontakt } from "../kontakte/http";
import { and, asc, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { beteiligung, beteiligungStatus, fonds, organisation, type Db } from "@carraway/db";
import { aktuellerAkteur, fuerBereich, hatRolleOhneFonds } from "../anmeldung/akteur";
import { fehlerAntwort } from "../fehler";
import { hatBereich } from "../rechte/bereiche";
import { fondsSichtbar } from "../rechte/sichtbarkeit";
import { lese } from "../zeitlimit";

/**
 * Kontakte haben keinen Fonds: Es genügt der Bereich mit einer Stufe an irgendeinem Fonds oder über eine Gruppe ohne Fonds (wie in der Suche).
 */
export function siehtKontakte(c: Context): boolean {
  const akteur = aktuellerAkteur(c);
  return hatBereich(akteur, "kontakte") && hatRolleOhneFonds(fuerBereich(akteur, "kontakte"), "betrachter");
}

/**
 * Unternehmensakte (Entscheidung 529): eine Akte je Firma mit ihren Positionen je Fonds. Die Route gehört zu keinem einzelnen Bereich; der Handler
 * prüft selbst: Zugang mit dem Bereich Kontakte oder mit dem Bereich Portfolio an einem Fonds, der die Firma hält. Positionen erscheinen nur für Fonds,
 * an denen die Person den Bereich Portfolio hat. Die Abschnitte der Akte laden ihre Daten über die bestehenden Routen mit deren Rechten.
 */
export function unternehmensakteRouten(db: Db) {
  return new Hono()
  /**
   * Liste der Firmen im Portfolio: Organisationen mit mindestens einer Position an einem Fonds, an dem die Person den Bereich Portfolio hat, mit genau
   * diesen Positionen. Filter nach Fonds und Status der Position wirken auf dem Server; ohne Portfolio ist die Liste leer.
   */
  .get("/", pruefeKontakt("query", z.object({ fondsId: z.uuid().optional(), status: z.enum(beteiligungStatus.enumValues).optional() })), async (c) => {
    const { fondsId, status } = c.req.valid("query");
    const zeilen = await lese(db, (tx) =>
      tx
        .select({
          organisation: { id: organisation.id, name: organisation.name, art: organisation.art, sektor: organisation.sektor, ort: organisation.ort },
          beteiligung: { id: beteiligung.id, instrument: beteiligung.instrument, status: beteiligung.status, erstinvestment: beteiligung.erstinvestment },
          fonds: { id: fonds.id, name: fonds.name, kurzname: fonds.kurzname },
        })
        .from(beteiligung)
        .innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
        .innerJoin(fonds, eq(fonds.id, beteiligung.fondsId))
        .where(and(fondsSichtbar(c, beteiligung.fondsId, "portfolio"), fondsId ? eq(beteiligung.fondsId, fondsId) : undefined, status ? eq(beteiligung.status, status) : undefined))
        .orderBy(asc(organisation.name), asc(organisation.id), asc(beteiligung.erstinvestment), asc(fonds.name)),
    );
    const firmen = new Map<string, (typeof zeilen)[number]["organisation"] & { beteiligungen: ((typeof zeilen)[number]["beteiligung"] & { fonds: (typeof zeilen)[number]["fonds"] })[] }>();
    for (const z of zeilen) {
      const firma = firmen.get(z.organisation.id) ?? { ...z.organisation, beteiligungen: [] };
      firma.beteiligungen.push({ ...z.beteiligung, fonds: z.fonds });
      firmen.set(z.organisation.id, firma);
    }
    return kontaktJson(c, { daten: [...firmen.values()] }, 200);
  })
  .get("/:id", pruefeKontakt("param", z.object({ id: z.uuid() })), async (c) => {
    const { id } = c.req.valid("param");
    const kontakte = siehtKontakte(c);
    const ergebnis = await lese(db, async (tx) => {
      const [org] = await tx
        .select({ id: organisation.id, name: organisation.name, art: organisation.art, sektor: organisation.sektor, ort: organisation.ort, website: organisation.website, zusammengefuehrtIn: organisation.zusammengefuehrtIn, archiviertAm: organisation.archiviertAm })
        .from(organisation)
        .where(eq(organisation.id, id));
      if (!org) return null;
      const beteiligungen = await tx
        .select({
          id: beteiligung.id,
          fonds: { id: fonds.id, name: fonds.name, kurzname: fonds.kurzname, waehrung: fonds.waehrung },
          instrument: beteiligung.instrument,
          status: beteiligung.status,
          erstinvestment: beteiligung.erstinvestment,
        })
        .from(beteiligung)
        .innerJoin(fonds, eq(fonds.id, beteiligung.fondsId))
        .where(and(eq(beteiligung.organisationId, id), fondsSichtbar(c, beteiligung.fondsId, "portfolio")))
        .orderBy(asc(beteiligung.erstinvestment), asc(fonds.name), asc(beteiligung.id));
      return { org, beteiligungen };
    });
    // Eine Firma ist eine Organisation der Art Unternehmen oder eine mit einer Position, die die Person sieht; andere Arten bleiben Organisationen.
    if (!ergebnis || (ergebnis.org.art !== "unternehmen" && ergebnis.beteiligungen.length === 0)) return fehlerAntwort(c, 404, "organization_not_found", "Company not found.");
    // Ohne Kontakte genügt nur eine sichtbare Position; ohne beides bleibt die Firma verborgen.
    if (!kontakte && ergebnis.beteiligungen.length === 0) return fehlerAntwort(c, 403, "forbidden", "No access to this company.");
    return kontaktJson(c, { ...ergebnis.org, kontakte, beteiligungen: ergebnis.beteiligungen }, 200);
  });
}
