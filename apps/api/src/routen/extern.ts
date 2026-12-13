import { randomUUID } from "node:crypto";
import { kontaktJson, pruefeKontakt } from "../kontakte/http";
import { and, count, eq, isNull, sql } from "drizzle-orm";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { abfrageZugriff, beteiligung, kennzahlAbfrage, dokument, kennzahlAbfrageDatei, kennzahlWert, organisation, type Db, type KennzahlAbfrage } from "@carraway/db";
import { sha256, type Speicher } from "../berichte/speicher";
import { extrahierePdfIsoliert } from "../dokumente/isoliert";
import { legeDokumentAn, pruefeDokumentinhalt } from "../dokumente/speichern";
import { pruefeDokument } from "../dokumente/typ";
import { clientIp } from "../anmeldung/schutz";
import { Fachfehler } from "../fehler";
import { kanonischerWert } from "../kpi/wert";
import type { Konfiguration } from "../konfiguration";
import { schreibe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";
import { KONTOSTAND, ladeAbfragePositionen, pflichtGrundText, pflichtRegel } from "../kpi/abfrage-position";
import { tokenHash } from "./kennzahlen";

/**
 * Öffentliche Abfrage bei den Unternehmen: `/external/requests/:token`, ohne Konto. Das Token (256 Bit, nur als SHA-256 gespeichert) gehört zu
 * genau einer Anfrage; daraus ergibt sich alles andere (Unternehmen, Zeitraum, angeforderte Kennzahlen). Es gibt keinen Weg zu anderen Daten.
 *
 * - Kein Cookie, keine Sitzung: Die Anfrage wird nie einem angemeldeten Benutzer zugeordnet (Hülle und Rechteprüfung lassen sie als öffentlich
 *   durch, `c.get("akteur")` bleibt leer). Cookies werden nicht gelesen; CSRF trifft hier nicht zu, weil kein mitgesendeter Zugang (Cookie,
 *   Basic-Auth) eine Wirkung hat. Das Token steht in der Adresse, nicht in einem Kopf.
 * - Begrenzung je IP und je Token vor jeder Arbeit; unbekannte Token zählen als Fehlgriff je IP.
 * - Strenge Eingabe (`strict()`, nur angeforderte Kennzahlen, Wert nach Typ), Körper höchstens 64 KB.
 * - Jeder schreibende Zugriff wird mit dem Akteur `extern:<abfrage-id>` ins Änderungsprotokoll geschrieben.
 * - Nach dem Einreichen ist der Link nur noch lesbar; widerrufen oder abgelaufen heißt 410.
 * - Antworten sind `no-store` und `no-referrer` (das Token steht in der Adresse der Seite).
 */

const TOKEN_FORM = /^[A-Za-z0-9_-]{43}$/;
const MAX_KOERPER = 64 * 1024;
const MAX_DATEIGROESSE = 5 * 1024 * 1024;
const MAX_DATEIEN = 5;

const MAX_PARALLELE_UPLOADS = 2;
let laufendeUploads = 0;

const begrenzeUploads: MiddlewareHandler = async (c, next) => {
  if (laufendeUploads >= MAX_PARALLELE_UPLOADS) {
    c.header("Retry-After", "5");
    throw zuViele();
  }
  laufendeUploads++;
  try {
    await next();
  } finally {
    laufendeUploads--;
  }
};

async function pruefeExternesPdf(bytes: Uint8Array) {
  const auszug = await extrahierePdfIsoliert(bytes);
  if (auszug.status === "fehler" && auszug.grund !== "verschluesselt") {
    throw new Fachfehler(422, "document_unsafe", "The PDF could not be read within the upload limits.");
  }
  return auszug;
}

const eintrag = z
  .object({
    schluessel: z.string().regex(/^(?:[a-z][a-z0-9_]{1,59}|mittelabfluss_monat:[1-3])$/),
    /** `null` oder leer entfernt den Entwurf dieser Kennzahl. */
    wert: z.string().max(2100).nullable(),
    kommentar: z.string().trim().max(1000).nullable().optional(),
    /** Nur für ESG-Datenpunkte: Der Wert ist geschätzt; die Quelle dazu. */
    geschaetzt: z.boolean().optional(),
    quellenangabe: z.string().trim().max(500).nullable().optional(),
  })
  .strict();
const speichernSchema = z.object({ werte: z.array(eintrag).max(100) }).strict();

interface AbfrageZugang {
  abfrage: KennzahlAbfrage;
  akteur: string;
  pruefe: (tx: Tx, abfrage: KennzahlAbfrage, schreibend: boolean) => void | Promise<void>;
}

type Variablen = { Variables: { abfrageZugang: AbfrageZugang } };
const nichtGefunden = () => new Fachfehler(404, "metric_request_not_found", "This request does not exist.");

export async function zaehle(db: Db, schluessel: string, sekunden: number): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM abfrage_zugriff WHERE schluessel = ${schluessel} AND am > now() - ${`${sekunden} seconds`}::interval`);
  return rows[0]?.n ?? 0;
}
export const merke = async (db: Db, schluessel: string) => {
  await db.insert(abfrageZugriff).values({ schluessel });
  if (Math.random() < 0.02) await db.execute(sql`DELETE FROM abfrage_zugriff WHERE am < now() - interval '1 hour'`);
};

export const zuViele = () => new Fachfehler(429, "too_many_requests", "Too many requests. Please try again in a minute.");

export function externRouten(db: Db, konfig: Pick<Konfiguration, "externLimit" | "proxyVertrauen">, speicher: Speicher) {
  const limit = konfig.externLimit;

  /** Begrenzung, Token-Prüfung und Laden der Anfrage; legt die Zeile für die Handler ab. */
  const zugang: MiddlewareHandler<Variablen> = async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Robots-Tag", "noindex, nofollow");
    const ip = clientIp(c, konfig);
    if ((await zaehle(db, `ip:${ip}`, 60)) >= limit.ipProMinute || (await zaehle(db, `fehl:${ip}`, 600)) >= limit.fehlgriffeProZehnMinuten) {
      c.header("Retry-After", "60");
      throw zuViele();
    }
    await merke(db, `ip:${ip}`);
    const token = c.req.param("token") ?? "";
    const unbekannterLink = async () => {
      await merke(db, `fehl:${ip}`);
      return new Fachfehler(404, "metric_request_not_found", "This link does not exist.");
    };
    if (!TOKEN_FORM.test(token)) throw await unbekannterLink();
    const hash = tokenHash(token);
    const [zeile] = await lese(db, (tx) => tx.select().from(kennzahlAbfrage).where(eq(kennzahlAbfrage.tokenHash, hash)));
    if (!zeile) throw await unbekannterLink();
    if ((await zaehle(db, `token:${hash.slice(0, 16)}`, 60)) >= limit.tokenProMinute) {
      c.header("Retry-After", "60");
      throw zuViele();
    }
    await merke(db, `token:${hash.slice(0, 16)}`);
    c.set("abfrageZugang", {
      abfrage: zeile,
      akteur: `extern:${zeile.id}`,
      pruefe: (_tx, abfrage) => {
        if (abfrage.tokenHash !== hash) throw nichtGefunden();
      },
    });
    await next();
  };

  return abfrageRouten(db, speicher, "/requests/:token", zugang, "link");
}

/** Gemeinsame Eingabe-, Upload- und Einreichungswege. Jeder Zugang prüft seine eigene Berechtigung auch in der Schreibtransaktion. */
export function abfrageRouten<Pfad extends "/requests/:token" | "/requests/:id">(
  db: Db, speicher: Speicher, pfad: Pfad,
  zugang: MiddlewareHandler<Variablen>, art: "link" | "portal",
) {
  function pruefeZustand(a: KennzahlAbfrage, schreibend: boolean) {
    if (a.status === "widerrufen") throw new Fachfehler(410, "metric_request_revoked", "This request has been withdrawn.");
    if (art === "link" && a.tokenAblauf.getTime() < Date.now()) throw new Fachfehler(410, "metric_request_expired", "This link has expired.");
    if (schreibend && a.status !== "offen") throw new Fachfehler(409, "metric_request_submitted", "The data has been submitted and can no longer be changed.");
  }

  async function sperreAbfrage(tx: Tx, zugang: AbfrageZugang) {
    const [a] = await tx.select().from(kennzahlAbfrage).where(eq(kennzahlAbfrage.id, zugang.abfrage.id)).for("update");
    if (!a) throw nichtGefunden();
    await zugang.pruefe(tx, a, true);
    pruefeZustand(a, true);
    return a;
  }

  const zugangAus = (c: Context<Variablen>) => c.get("abfrageZugang");

  async function dateiAnzahl(tx: Tx, abfrageId: string) {
    const [z] = await tx.select({ n: count() }).from(kennzahlAbfrageDatei).where(eq(kennzahlAbfrageDatei.abfrageId, abfrageId));
    return z?.n ?? 0;
  }

  const koerperGrenze = (maxSize: number) => bodyLimit({
    maxSize,
    onError: () => { throw new Fachfehler(413, "request_too_large", "The request is too large."); },
  });
  const formularGrenze = koerperGrenze(MAX_KOERPER);
  const dateiGrenze = koerperGrenze(MAX_DATEIGROESSE + 32 * 1024);

  /** Inhalt der Seite: genau das, was die Person sehen darf. */
  async function inhalt(tx: Tx, a: KennzahlAbfrage) {
    const [b] = await tx.select({ name: organisation.name }).from(beteiligung).innerJoin(organisation, eq(organisation.id, beteiligung.organisationId)).where(eq(beteiligung.id, a.beteiligungId));
    const positionen = await ladeAbfragePositionen(tx, a);
    const werte = await tx.select().from(kennzahlWert).where(and(eq(kennzahlWert.abfrageId, a.id), isNull(kennzahlWert.verworfenAm), art === "portal" ? eq(kennzahlWert.quelle, "unternehmen") : undefined));
    const regel = await pflichtRegel(tx, a, positionen, werte);
    const runway = regel.runwayAbfrage;
    return {
      unternehmen: b?.name ?? "",
      periodeBeginn: a.periodeBeginn,
      periodeEnde: a.periodeEnde,
      faelligAm: a.faelligAm,
      sprache: a.sprache,
      hinweis: a.hinweis,
      /** `esg` = ESG-Fragebogen (Datenpunkte der Nachhaltigkeitsindikatoren), sonst gewöhnliche Kennzahlen. */
      art: a.art,
      ...(art === "link" ? { ablauf: a.tokenAblauf.toISOString() } : {}),
      status: a.status === "offen" ? ("offen" as const) : ("eingereicht" as const),
      schreibgeschuetzt: a.status !== "offen",
      uploadedDocumentCount: a.art === "kennzahlen" ? await dateiAnzahl(tx, a.id) : 0,
      kennzahlen: positionen.map((p) => {
        const { d, schluessel, monat, periodeBeginn, periodeEnde } = p;
        const w = werte.find((x) => x.definitionId === d.id && x.periodeBeginn === periodeBeginn);
        const kontostand = runway && d.schluessel === KONTOSTAND;
        // Bedingte Pflicht (Issues #583, #699): der Grund steht vor der Erläuterung der Kennzahl.
        const grund = regel.bedingt(p);
        return {
          schluessel,
          ...(monat ? { periodeEnde } : {}),
          bezeichnungDe: monat ? `${d.bezeichnungDe} · ${periodeEnde.slice(5, 7)}/${periodeEnde.slice(0, 4)}` : d.bezeichnungDe,
          bezeichnungEn: monat ? `${d.bezeichnungEn} · ${periodeEnde.slice(5, 7)}/${periodeEnde.slice(0, 4)}` : d.bezeichnungEn,
          einheit: d.einheit,
          typ: d.typ,
          pflicht: regel.pflicht(p),
          /** ESG-Datenpunkte (Kategorie esg_*) und die Hilfsgröße Unternehmenswert: Erläuterung, Schätzkennzeichen und Quelle werden angezeigt. */
          esg: d.kategorie.startsWith("esg_") || d.regelwerk !== null,
          regelwerk: d.regelwerk,
          erlaeuterungDe: kontostand
            ? "Für die finanzielle Reichweite zählen der Kontostand am Quartalsende und der Netto-Mittelabfluss der drei Monate. Tragen Sie Mittelabflüsse als positive Beträge ein."
            : grund
              ? [pflichtGrundText(grund, "de"), d.erlaeuterungDe].filter(Boolean).join(" ")
              : d.erlaeuterungDe,
          erlaeuterungEn: kontostand
            ? "Cash runway uses the quarter-end cash balance and the net cash burn for each of the three months. Enter cash outflows as positive amounts."
            : grund
              ? [pflichtGrundText(grund, "en"), d.erlaeuterungEn].filter(Boolean).join(" ")
              : d.erlaeuterungEn,
          wert: d.typ === "ja_nein" && w?.wert ? (w.wert === "ja" ? "yes" : "no") : (w?.wert ?? null),
          kommentar: w?.kommentar ?? null,
          geschaetzt: w?.geschaetzt ?? false,
          quellenangabe: w?.quellenangabe ?? null,
        };
      }),
    };
  }

  return new Hono<Variablen>()
    .use(`${pfad}/*`, (c, next) => c.req.method === "POST" && c.req.path.endsWith("/documents") ? next() : formularGrenze(c, next))
    // `/*` gilt in Hono auch für den Pfad ohne Anhang; eine einzige Zuordnung, damit die Begrenzung nicht doppelt zählt.
    .use(`${pfad}/*`, zugang)
    .get(pfad, async (c) => {
      const zugang = zugangAus(c);
      const antwort = await lese(db, async (tx) => {
        const [a] = await tx.select().from(kennzahlAbfrage).where(eq(kennzahlAbfrage.id, zugang.abfrage.id));
        if (!a) throw nichtGefunden();
        await zugang.pruefe(tx, a, false);
        pruefeZustand(a, false);
        return inhalt(tx, a);
      });
      return kontaktJson(c, antwort, 200);
    })
    /** Speichert Entwürfe (ersetzt die Werte der genannten Kennzahlen; `null` entfernt einen Entwurf). */
    .put(pfad, pruefeKontakt("json", speichernSchema), async (c) => {
      const { werte } = c.req.valid("json");
      const zugang = zugangAus(c);
      pruefeZustand(zugang.abfrage, true);
      const antwort = await schreibe(db, zugang.akteur, async (tx, protokoll) => {
        const a = await sperreAbfrage(tx, zugang);
        const positionen = await ladeAbfragePositionen(tx, a);
        const nachSchluessel = new Map(positionen.map((p) => [p.schluessel, p]));
        if (new Set(werte.map((w) => w.schluessel)).size !== werte.length) throw new Fachfehler(400, "invalid_input", "The input is invalid.", { felder: [{ feld: "werte", code: "custom", meldung: "Duplicate metrics" }] });
        for (const e of werte) {
          const position = nachSchluessel.get(e.schluessel);
          if (!position) throw new Fachfehler(400, "metric_not_requested", `The metric "${e.schluessel}" is not part of this request.`, { schluessel: e.schluessel });
          const { d, periodeBeginn, periodeEnde } = position;
          const [vorhanden] = await tx.select().from(kennzahlWert).where(and(eq(kennzahlWert.abfrageId, a.id), eq(kennzahlWert.definitionId, d.id), eq(kennzahlWert.periodeBeginn, periodeBeginn), isNull(kennzahlWert.verworfenAm))).for("update");
          if (e.wert === null || e.wert.trim() === "") {
            if (vorhanden) {
              const [zeile] = await tx.update(kennzahlWert).set({ verworfenAm: new Date(), verworfenVon: protokoll.akteur }).where(eq(kennzahlWert.id, vorhanden.id)).returning();
              await protokoll("verwerfen", "kennzahl_wert", vorhanden.id, vorhanden, zeile);
            }
            continue;
          }
          if (d.typ === "ja_nein" && e.wert !== "yes" && e.wert !== "no") {
            throw new Fachfehler(400, "metric_value_invalid", "The value must be yes or no.", { grund: "yes or no" });
          }
          const wert = kanonischerWert(d.typ, d.typ === "ja_nein" ? (e.wert === "yes" ? "ja" : "nein") : e.wert);
          const kommentar = e.kommentar && e.kommentar !== "" ? e.kommentar : null;
          const geschaetzt = e.geschaetzt ?? false;
          const quellenangabe = e.quellenangabe && e.quellenangabe !== "" ? e.quellenangabe : null;
          if (vorhanden) {
            if (vorhanden.wert === wert && vorhanden.kommentar === kommentar && vorhanden.geschaetzt === geschaetzt && vorhanden.quellenangabe === quellenangabe) continue;
            const [zeile] = await tx.update(kennzahlWert).set({ wert, kommentar, geschaetzt, quellenangabe, erfasstAm: new Date() }).where(eq(kennzahlWert.id, vorhanden.id)).returning();
            await protokoll("aendern", "kennzahl_wert", vorhanden.id, vorhanden, zeile);
          } else {
            const [zeile] = await tx
              .insert(kennzahlWert)
              .values({ beteiligungId: a.beteiligungId, definitionId: d.id, periodeBeginn, periodeEnde, szenario: "ist", wert, quelle: "unternehmen", erfasstVon: protokoll.akteur, status: "entwurf", kommentar, geschaetzt, quellenangabe, abfrageId: a.id })
              .returning();
            await protokoll("anlegen", "kennzahl_wert", zeile!.id, null, zeile);
          }
        }
        return inhalt(tx, a);
      });
      return kontaktJson(c, antwort, 200);
    })
    .post(`${pfad}/documents`, begrenzeUploads, dateiGrenze, async (c) => {
      const zugang = zugangAus(c);
      const anfrage = zugang.abfrage;
      pruefeZustand(anfrage, true);
      if (anfrage.art !== "kennzahlen") throw new Fachfehler(403, "forbidden", "Uploads are available for metric requests.");
      if (!/^multipart\/form-data/i.test(c.req.header("content-type") ?? "")) throw new Fachfehler(400, "file_missing", "A multipart file is required.");
      const formular = await c.req.parseBody({ all: true }).catch(() => null);
      const datei = formular?.file;
      if (!(datei instanceof File)) throw new Fachfehler(400, "file_missing", "Exactly one file is required.");
      if (datei.size > MAX_DATEIGROESSE) throw new Fachfehler(413, "document_too_large", "The file must be at most 5 MB.");
      const bytes = new Uint8Array(await datei.arrayBuffer());
      const hash = sha256(bytes);
      const pruefePlatz = async (tx: Tx) => {
        const vorhanden = await dateiAnzahl(tx, anfrage.id);
        const [gleich] = await tx.select({ id: dokument.id }).from(kennzahlAbfrageDatei)
          .innerJoin(dokument, eq(dokument.id, kennzahlAbfrageDatei.dokumentId))
          .where(and(eq(kennzahlAbfrageDatei.abfrageId, anfrage.id), eq(dokument.sha256, hash)));
        if (gleich) return { dublette: true, vorhanden };
        if (vorhanden >= MAX_DATEIEN) throw new Fachfehler(409, "metric_request_upload_limit", "This request already has five documents.");
        return { dublette: false, vorhanden };
      };
      const vorher = await lese(db, async (tx) => pruefePlatz(tx));
      if (vorher.dublette) {
        const platz = await schreibe(db, zugang.akteur, async (tx) => {
          await sperreAbfrage(tx, zugang);
          return pruefePlatz(tx);
        });
        if (platz.dublette) return c.json({ uploadedDocumentCount: platz.vorhanden }, 201);
      }
      const loesche = speicher.loesche?.bind(speicher);
      if (!loesche) throw new Fachfehler(503, "maintenance_storage", "Document upload storage is unavailable.");
      const vorbereitung = await pruefeDokumentinhalt(speicher, bytes, datei.name, pruefeExternesPdf, (bytes) => {
        const erkannt = pruefeDokument(bytes, { maxEntpackt: 20 * 1024 * 1024, maxEintraege: 300 });
        if (erkannt.art !== "pdf" && erkannt.art !== "xlsx") throw new Fachfehler(415, "document_type_not_allowed", "Upload a PDF or XLSX file.");
        return erkannt;
      });
      // Ein exklusiver Schlüssel erlaubt die Bereinigung ohne Zugriff auf Dateien anderer Uploads.
      const schluessel = `dokumente/extern/${randomUUID()}`;
      let uebernommen = false;
      try {
        await speicher.schreibe(schluessel, bytes);
        const ergebnis = await schreibe(db, zugang.akteur, async (tx, protokoll) => {
          const a = await sperreAbfrage(tx, zugang);
          const platz = await pruefePlatz(tx);
          if (platz.dublette) return { anzahl: platz.vorhanden, angelegt: false };
          const d = await legeDokumentAn(tx, protokoll, { id: protokoll.akteur, name: null }, vorbereitung, {
            klassifikation: "bericht", vertraulich: false, ziele: [{ typ: "beteiligung", id: a.beteiligungId }],
            vorabGespeichert: schluessel,
          });
          await tx.insert(kennzahlAbfrageDatei).values({ abfrageId: a.id, dokumentId: d.id });
          if (art === "portal") await protokoll("hochladen", "kennzahl_abfrage", a.id, null, { dokumentId: d.id });
          return { anzahl: platz.vorhanden + 1, angelegt: true };
        });
        uebernommen = ergebnis.angelegt;
        return c.json({ uploadedDocumentCount: ergebnis.anzahl }, 201);
      } finally {
        if (!uebernommen) {
          // Bei einem unklaren Transaktionsausgang bleibt eine möglicherweise referenzierte Datei erhalten.
          const verweise = await lese(db, (tx) => tx.select({ id: dokument.id }).from(dokument)
            .where(eq(dokument.gespeichertUnter, schluessel)).limit(1)).catch(() => null);
          if (verweise?.length === 0) await loesche(schluessel);
        }
      }
    })
    /** Reicht ein: alle Pflichtkennzahlen müssen einen Wert haben; danach ist der Link nur noch lesbar. */
    .post(`${pfad}/submit`, async (c) => {
      const zugang = zugangAus(c);
      pruefeZustand(zugang.abfrage, true);
      const antwort = await schreibe(db, zugang.akteur, async (tx, protokoll) => {
        const a = await sperreAbfrage(tx, zugang);
        const positionen = await ladeAbfragePositionen(tx, a);
        const entwuerfe = await tx.select().from(kennzahlWert).where(and(eq(kennzahlWert.abfrageId, a.id), isNull(kennzahlWert.verworfenAm), eq(kennzahlWert.status, "entwurf"))).for("update");
        // Im ESG-Fragebogen ist keine Angabe verpflichtend (Daten dürfen lückenhaft sein, die Abdeckung zeigt es); ein Wert muss aber da sein.
        const regel = await pflichtRegel(tx, a, positionen, entwuerfe);
        const fehlend = positionen.filter((p) => regel.pflicht(p) && !entwuerfe.some((w) => w.definitionId === p.d.id && w.periodeBeginn === p.periodeBeginn)).map(({ schluessel }) => schluessel);
        if (fehlend.length > 0 || (entwuerfe.length === 0 && await dateiAnzahl(tx, a.id) === 0)) {
          throw new Fachfehler(400, "metric_required_missing", fehlend.length > 0 ? "Values for required metrics are missing." : "No value has been entered yet.", { fehlend });
        }
        for (const w of entwuerfe) {
          const [zeile] = await tx.update(kennzahlWert).set({ status: "eingereicht" }).where(eq(kennzahlWert.id, w.id)).returning();
          await protokoll("einreichen", "kennzahl_wert", w.id, w, zeile);
        }
        const [neu] = await tx.update(kennzahlAbfrage).set({ status: "eingereicht", eingereichtAm: new Date() }).where(eq(kennzahlAbfrage.id, a.id)).returning();
        const { tokenHash: _h1, ...vorher } = a;
        const { tokenHash: _h2, ...nachher } = neu!;
        await protokoll("einreichen", "kennzahl_abfrage", a.id, vorher, nachher);
        return inhalt(tx, neu!);
      });
      return kontaktJson(c, antwort, 200);
    });
}
