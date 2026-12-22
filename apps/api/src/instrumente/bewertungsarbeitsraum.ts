import { and, asc, desc, eq, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import { beteiligung, bewertung, bewertungsreferenz, bewertungsrunde, finanzierungsrunde, fonds, kennzahlAbfrage, organisation } from "@carraway/db";
import { sichtbareFonds, type aktuellerAkteur } from "../anmeldung/akteur";
import { ermittleBeteiligungsstatus } from "../kennzahlen/beteiligungsstatus";
import { BEWERTUNGSTABELLE } from "../melde/bewertungen";
import type { Tx } from "../zeitlimit";
import { ohneBogenKennzahlen } from "./bewertung";
import { bewertungIstFreigabebereit, ladeBewertungspruefung, pruefzeitraum } from "./bewertungspruefung";
import { ladeVorwerte } from "./vorwert";

export async function ladeBewertungsarbeitsraum(tx: Tx, fondsId: string, stichtag: string, sicht: { kennzahlen: boolean; meldewesen: boolean }) {
  const [f] = await tx.select({ waehrung: fonds.waehrung, freigaben: fonds.bewertungsfreigaben }).from(fonds).where(eq(fonds.id, fondsId));
  const status = await ermittleBeteiligungsstatus(tx, { fondsId }, stichtag);
  // Wartende Entwürfe bleiben sichtbar, auch wenn die Beteiligung zum Stichtag schon ausgeschieden ist.
  const wartend = new Set((await tx.select({ id: bewertung.beteiligungId }).from(bewertung)
    .innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId))
    .where(and(eq(beteiligung.fondsId, fondsId), eq(bewertung.stichtag, stichtag), eq(bewertung.status, "entwurf")))).map((w) => w.id));
  const bestand = (await tx.select({
    beteiligungId: beteiligung.id, organisationId: organisation.id, organisation: organisation.name,
    erstinvestment: beteiligung.erstinvestment, status: beteiligung.status,
  }).from(beteiligung).innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
    .where(and(eq(beteiligung.fondsId, fondsId), or(lte(beteiligung.erstinvestment, stichtag), wartend.size ? inArray(beteiligung.id, [...wartend]) : undefined)))
    .orderBy(asc(organisation.name), asc(beteiligung.id)))
    .map((b) => ({ ...b, status: status.get(b.beteiligungId)?.status ?? b.status }))
    .filter((b) => b.status !== "exit" || wartend.has(b.beteiligungId))
    .map(({ status, ...b }) => ({ ...b, aktiv: status === "aktiv" }));
  const ids = bestand.map((b) => b.beteiligungId);
  const runden = await tx.select().from(bewertungsrunde)
    .where(and(eq(bewertungsrunde.fondsId, fondsId), eq(bewertungsrunde.stichtag, stichtag)))
    .orderBy(desc(bewertungsrunde.erstelltAm), desc(bewertungsrunde.id));
  const aktuelleRunde = runden.find((r) => r.status === "entwurf") ?? runden[0];
  const pruefung = aktuelleRunde ? await ladeBewertungspruefung(tx, aktuelleRunde) : null;
  const bewertungen = ids.length ? await tx.select().from(bewertung)
    .where(and(inArray(bewertung.beteiligungId, ids), eq(bewertung.stichtag, stichtag), inArray(bewertung.status, ["entwurf", "freigegeben"])))
    .orderBy(desc(bewertung.erfasstAm), desc(bewertung.id)) : [];
  const vorherige = ids.length ? await tx.selectDistinct({ id: bewertung.beteiligungId }).from(bewertung)
    .where(and(inArray(bewertung.beteiligungId, ids), lt(bewertung.stichtag, stichtag), eq(bewertung.status, "freigegeben"))) : [];
  const abfragen = ids.length && sicht.kennzahlen ? await tx.select({
    id: kennzahlAbfrage.id, beteiligungId: kennzahlAbfrage.beteiligungId, status: kennzahlAbfrage.status,
  }).from(kennzahlAbfrage)
    .where(and(inArray(kennzahlAbfrage.beteiligungId, ids), eq(kennzahlAbfrage.periodeEnde, stichtag), eq(kennzahlAbfrage.art, "kennzahlen")))
    .orderBy(desc(kennzahlAbfrage.periodeBeginn), desc(kennzahlAbfrage.erstelltAm)) : [];
  const referenzen = ids.length ? await tx.selectDistinctOn([bewertungsreferenz.beteiligungId], {
    id: bewertungsreferenz.beteiligungId, stichtag: bewertungsreferenz.stichtag,
  }).from(bewertungsreferenz)
    .where(and(inArray(bewertungsreferenz.beteiligungId, ids), lte(bewertungsreferenz.stichtag, stichtag), sql`${bewertungsreferenz.wert} IS NOT NULL`))
    .orderBy(asc(bewertungsreferenz.beteiligungId), desc(bewertungsreferenz.stichtag)) : [];
  const organisationen = [...new Set(bestand.map((b) => b.organisationId))];
  const markt = organisationen.length ? await tx.selectDistinctOn([finanzierungsrunde.organisationId], {
    id: finanzierungsrunde.organisationId, stichtag: finanzierungsrunde.datum,
  }).from(finanzierungsrunde)
    .where(and(inArray(finanzierungsrunde.organisationId, organisationen), eq(finanzierungsrunde.status, "abgeschlossen"),
      eq(finanzierungsrunde.art, "eigenkapital"), lte(finanzierungsrunde.datum, stichtag)))
    .orderBy(asc(finanzierungsrunde.organisationId), desc(finanzierungsrunde.datum)) : [];
  const meldungen = sicht.meldewesen && bewertungen.some((w) => w.status === "freigegeben")
    ? await tx.execute<{ lauf_id: string; bewertung_id: string }>(sql`
      SELECT DISTINCT r.id::text AS lauf_id, q.id AS bewertung_id
      FROM melde_lauf r JOIN melde_wert w ON w.lauf_id = r.id
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(w.herkunft->'schritte', '[]'::jsonb)) s
      CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(s->'quellen', '[]'::jsonb)) q(id)
      WHERE r.fonds_id = ${fondsId} AND r.periode_ende = ${stichtag}::date AND r.definition_schluessel <> ${BEWERTUNGSTABELLE} AND r.status = 'freigegeben'
        AND w.art IN ('bewertungsdetail', 'bestand')
      ORDER BY r.id::text, q.id
    `) : null;
  const waehrung = f?.waehrung ?? "EUR";
  const bewertungFuer = (b: (typeof bewertungen)[number] | undefined) => b ? {
    ...(sicht.kennzahlen ? b : ohneBogenKennzahlen(b)), bewertungsfreigaben: f?.freigaben ?? 1,
  } : null;
  return {
    waehrung, runden, pruefung, pruefRundeId: aktuelleRunde?.id ?? null,
    zeilen: bestand.map((b) => {
      const eigene = bewertungen.filter((w) => w.beteiligungId === b.beteiligungId);
      const entwurf = eigene.find((w) => w.status === "entwurf" && !w.ereignisbewertung) ??
        (eigene.find((w) => w.ereignisbewertung)?.status === "entwurf" ? eigene.find((w) => w.ereignisbewertung) : undefined);
      const freigegeben = eigene.find((w) => w.status === "freigegeben");
      const runde = runden.find((r) => r.id === entwurf?.bewertungsrundeId);
      const position = pruefung?.positionen.find((p) => p.beteiligungId === b.beteiligungId);
      const memo = runde?.kurzMemos[b.beteiligungId];
      const letzteRunde = markt.find((r) => r.id === b.organisationId)?.stichtag ?? null;
      const referenzStichtag = referenzen.find((r) => r.id === b.beteiligungId)?.stichtag ?? null;
      return {
        ...b, entwurf: bewertungFuer(entwurf), freigegeben: bewertungFuer(freigegeben),
        abfrage: abfragen.find((a) => a.beteiligungId === b.beteiligungId && a.status !== "widerrufen") ?? null,
        meldelaufId: meldungen?.rows.find((m) => m.bewertung_id === freigegeben?.id)?.lauf_id ?? null,
        fortschreiben: vorherige.some((w) => w.id === b.beteiligungId),
        memoOffen: Boolean(entwurf && runde?.pruefpflicht && pruefzeitraum(stichtag) &&
          (!memo?.notiz || (position?.begruendungNoetig && !memo.begruendung))),
        letzteRunde, referenzStichtag, ersteBewertung: !vorherige.some((v) => v.id === b.beteiligungId),
      };
    }),
  };
}

export async function ausstehendeFreigaben(tx: Tx, akteur: ReturnType<typeof aktuellerAkteur>, fondsId?: string, grenze = 20) {
  if (akteur.technisch) return [];
  const ids = sichtbareFonds(akteur, "freigeber", "portfolio");
  if (ids !== "alle" && (!ids.length || (fondsId && !ids.includes(fondsId)))) return [];
  const kandidaten = await tx.select({ w: bewertung, b: beteiligung, fundName: fonds.name, company: organisation.name, waehrung: fonds.waehrung })
    .from(bewertung).innerJoin(beteiligung, eq(beteiligung.id, bewertung.beteiligungId))
    .innerJoin(fonds, eq(fonds.id, beteiligung.fondsId)).innerJoin(organisation, eq(organisation.id, beteiligung.organisationId))
    .where(and(eq(bewertung.status, "entwurf"), ne(bewertung.erstelltVon, akteur.id), fondsId ? eq(fonds.id, fondsId) : ids === "alle" ? undefined : inArray(fonds.id, ids),
      sql`NOT ${bewertung.freigaben} @> ${JSON.stringify([{ von: akteur.id }])}::jsonb`,
      sql`NOT ${bewertung.entwurfUrheber} @> ${JSON.stringify([akteur.id])}::jsonb`))
    .orderBy(desc(bewertung.stichtag), asc(organisation.name), asc(bewertung.id)).limit(Math.max(50, grenze));
  const zeilen = [];
  for (const { b, w, fundName, company, waehrung } of kandidaten) {
    if (await bewertungIstFreigabebereit(tx, b, w)) {
      zeilen.push({ id: w.id, fundId: b.fondsId, fundName, company, asOfDate: w.stichtag, investmentId: b.id, organizationId: b.organisationId, value: w.wert, currency: waehrung });
      if (zeilen.length === grenze) break;
    }
  }
  const vorher = await ladeVorwerte(tx, zeilen.map((z) => ({ id: z.id, beteiligungId: z.investmentId, stichtag: z.asOfDate, status: "entwurf" })));
  return zeilen.map((z) => ({ ...z, previousValue: vorher.get(z.id)?.wert ?? null }));
}

