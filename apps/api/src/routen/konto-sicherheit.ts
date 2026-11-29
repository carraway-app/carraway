import { einmaligeAntwort } from "../idempotenz";
import { and, desc, eq, like, ne, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { symmetricDecrypt, symmetricEncrypt, generateRandomString } from "better-auth/crypto";
import { z } from "zod";
import { benutzer, konto, sitzung, verifizierung, zweiFaktor, type Db } from "@carraway/db";
import { aktuellerAkteur } from "../anmeldung/akteur";
import { FRISCH_SEKUNDEN, frischBestaetigt, merkeBestaetigung } from "../anmeldung/bestaetigung";
import type { NachAnmeldedatenAenderung } from "../erweiterung";
import { MINDESTLAENGE_PASSWORT, RESET_KENNUNG_PRAEFIX, type Auth } from "../anmeldung/auth";
import { reserviereVersuch } from "../anmeldung/begrenzung";
import { clientIp } from "../anmeldung/schutz";
import { totpAdresse, totpSchritt } from "../anmeldung/totp";
import { Fachfehler } from "../fehler";
import type { Konfiguration } from "../konfiguration";
import { pruefe } from "../pruefung";
import { schreibe } from "../schreiben";
import { lese, type Tx } from "../zeitlimit";

/**
 * Eigene Sicherheit einer angemeldeten Person (Einstellungen → Sicherheit): Passwort ändern, aktive Sitzungen sehen und beenden, zweiten Faktor
 * neu einrichten, Wiederherstellungscodes erneuern. Alles gilt nur für die eigene Person und nur mit Sitzung (nie mit API-Schlüssel).
 *
 * Wege, die das Passwort prüfen, zählen Fehlversuche in dieselbe Begrenzung wie die Anmeldung (je IP und je Person). Geheimnisse (Passwort,
 * TOTP-Geheimnis, Codes) stehen weder im Änderungsprotokoll noch in Antworten außer den Wiederherstellungscodes, die genau einmal erscheinen.
 * Die Neueinrichtung des zweiten Faktors ersetzt das alte Geheimnis erst, wenn ein Code des neuen gültig ist; bis dahin hält die Datenbank
 * den Ansatz verschlüsselt in `verifizierung` (15 Minuten).
 */

const NEU_SEKUNDEN = 15 * 60;
const NEU_KENNUNG = (benutzerId: string) => `zf-neu:${benutzerId}`;

const passwortFeld = z.string().min(1).max(128);
const aendernPasswort = z.object({ currentPassword: passwortFeld, newPassword: z.string().min(MINDESTLAENGE_PASSWORT).max(128), endOtherSessions: z.boolean().default(true) }).strict();
const mitPasswort = z.object({ password: passwortFeld.optional() }).strict();
const ausweisen = z.object({ password: passwortFeld.optional(), code: z.string().trim().min(6).max(12).optional() }).strict().refine((e) => (e.password === undefined) !== (e.code === undefined), "Send either password or code.");
const bestaetigen = z.object({ code: z.string().trim().min(6).max(12), endOtherSessions: z.boolean().default(false) }).strict();
const sitzungsId = z.object({ id: z.uuid() });

function codeListe(): string[] {
  return Array.from({ length: 10 }, () => generateRandomString(10, "a-z", "0-9", "A-Z")).map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

export function kontoSicherheitRouten(db: Db, auth: Auth, konfig: Konfiguration, nachAenderung: NachAnmeldedatenAenderung = async () => undefined) {
  const nurPerson = (c: Context) => {
    const akteur = aktuellerAkteur(c);
    if (akteur.quelle !== "sitzung" || akteur.technisch) throw new Fachfehler(403, "technical_user", "These settings apply only to signed-in persons, not to API keys.");
    return akteur;
  };
  const aktuelleSitzungId = async (c: Context): Promise<string> => {
    const daten = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!daten) throw new Fachfehler(401, "not_authenticated", "Please sign in.");
    return daten.session.id;
  };
  const schluessel = async () => (await auth.$context).secretConfig;

  /**
   * Reserviert einen Versuch, bevor Passwort oder Code geprüft werden: Zählen und Eintragen laufen unter Sperren je Zähler (in fester Reihenfolge)
   * in einer Transaktion, damit gleichzeitige Anfragen die Grenze nicht gemeinsam unterlaufen. Wirft 429, wenn sie erreicht ist. Gelingt die Prüfung,
   * gibt `freigeben` die reservierten Einträge wieder frei (nur Fehlversuche zählen); sonst bleiben sie stehen.
   */
  const pruefeSperre = async (c: Context, benutzerId: string) => {
    const freigeben = await reserviereVersuch(db, [`ip:${clientIp(c, konfig)}`, `konto-sicherheit:${benutzerId}`], konfig.anmeldeLimit);
    if (!freigeben) {
      c.header("Retry-After", String(Math.round(konfig.anmeldeLimit.fensterMs / 1000)));
      throw new Fachfehler(429, "too_many_attempts", "Too many failed attempts. Please try again later.");
    }
    return freigeben;
  };

  const passwortZeile = (benutzerId: string) =>
    lese(db, async (tx) => (await tx.select().from(konto).where(and(eq(konto.userId, benutzerId), eq(konto.providerId, "credential"))))[0]);

  /** Prüft das aktuelle Passwort; ohne Passwort-Zugang (nur Anmeldung über einen Anbieter) entfällt die Abfrage. */
  const bestaetigePasswort = async (c: Context, benutzerId: string, passwort: string | undefined) => {
    const freigeben = await pruefeSperre(c, benutzerId);
    const zeile = await passwortZeile(benutzerId);
    if (!zeile?.password) {
      await freigeben();
      return { hatPasswort: false };
    }
    const ok = passwort !== undefined && (await (await auth.$context).password.verify({ hash: zeile.password, password: passwort }));
    if (!ok) throw new Fachfehler(400, "password_incorrect", "The current password is not correct.");
    await freigeben();
    return { hatPasswort: true };
  };

  const bestaetigePasswortOderSitzung = async (c: Context, benutzerId: string, passwort: string | undefined) => {
    const { hatPasswort } = await bestaetigePasswort(c, benutzerId, passwort);
    if (!hatPasswort && !(await frischBestaetigt(db, auth, c))) {
      throw new Fachfehler(403, "reauthentication_required", "Confirm your current second factor or sign in again.");
    }
  };

  const zweiFaktorZeile = (benutzerId: string) => lese(db, async (tx) => (await tx.select().from(zweiFaktor).where(eq(zweiFaktor.userId, benutzerId)))[0]);

  return new Hono()
    .get("/security", async (c) => {
      const akteur = nurPerson(c);
      // Nacheinander: Abfragen auf demselben Client dürfen nicht parallel laufen.
      const [konten, zeile, sitzungen] = await lese(db, async (tx) => {
        const konten = await tx.select({ anbieter: konto.providerId, aktualisiertAm: konto.updatedAt, passwort: konto.password }).from(konto).where(eq(konto.userId, akteur.id));
        const zeile = await tx.select().from(zweiFaktor).where(eq(zweiFaktor.userId, akteur.id));
        const sitzungen = await tx.select({ id: sitzung.id }).from(sitzung).where(eq(sitzung.userId, akteur.id));
        return [konten, zeile, sitzungen] as const;
      });
      let codesUebrig: number | null = null;
      const z = zeile[0];
      if (akteur.zweiFaktorAktiv && z) {
        try {
          const roh = JSON.parse(await symmetricDecrypt({ key: await schluessel(), data: z.backupCodes })) as unknown;
          codesUebrig = Array.isArray(roh) ? roh.length : null;
        } catch {
          codesUebrig = null;
        }
      }
      const pw = konten.find((k) => k.anbieter === "credential" && k.passwort);
      return c.json(
        {
          passwordSet: Boolean(pw),
          passwordChangedAt: pw?.aktualisiertAm.toISOString() ?? null,
          providers: konten.filter((k) => k.anbieter !== "credential").map((k) => k.anbieter),
          twoFactorEnabled: akteur.zweiFaktorAktiv,
          twoFactorRequired: konfig.zweiFaktorPflicht,
          recoveryCodesRemaining: codesUebrig,
          sessionCount: sitzungen.length,
        },
        200,
      );
    })
    .post("/password", pruefe("json", aendernPasswort), async (c) => {
      const akteur = nurPerson(c);
      const { currentPassword: aktuell, newPassword: neu, endOtherSessions: andereSitzungenBeenden } = c.req.valid("json");
      const aktuelleId = await aktuelleSitzungId(c);
      const { hatPasswort } = await bestaetigePasswort(c, akteur.id, aktuell);
      if (!hatPasswort) throw new Fachfehler(400, "no_password", "This sign-in uses a provider and has no password.");
      if (neu === aktuell) throw new Fachfehler(400, "password_unchanged", "The new password must differ from the previous one.");
      const hash = await (await auth.$context).password.hash(neu);
      const beendet = await schreibe(db, c, async (tx, protokoll) => {
        await tx.update(konto).set({ password: hash, updatedAt: new Date() }).where(and(eq(konto.userId, akteur.id), eq(konto.providerId, "credential")));
        await tx.update(benutzer).set({ passwortAendern: false, updatedAt: new Date() }).where(eq(benutzer.id, akteur.id));
        // Offene Token zum Zurücksetzen oder Einladen sind mit dem neuen Passwort überholt.
        await tx.delete(verifizierung).where(and(eq(verifizierung.value, akteur.id), like(verifizierung.identifier, `${RESET_KENNUNG_PRAEFIX}%`)));
        const weg = andereSitzungenBeenden ? await tx.delete(sitzung).where(and(eq(sitzung.userId, akteur.id), ne(sitzung.id, aktuelleId))).returning({ id: sitzung.id }) : [];
        await protokoll("passwort_aendern", "benutzer", akteur.id, null, { andereSitzungenBeendet: weg.length });
        return weg.length;
      });
      await nachAenderung({ benutzerId: akteur.id, art: "passwort_geaendert" });
      return c.json({ ok: true as const, otherSessionsEnded: beendet }, 200);
    })
    // Frische Bestätigung für heikle Handlungen (`anmeldung/bestaetigung.ts`): Passwort oder Code des zweiten Faktors, gleiche Fehlversuchsbegrenzung wie die Anmeldung.
    .post("/confirm", pruefe("json", ausweisen), async (c) => {
      const akteur = nurPerson(c);
      const { password, code } = c.req.valid("json");
      const sitzungId = await aktuelleSitzungId(c);
      let bestaetigeFaktor: ((tx: Tx) => Promise<void>) | undefined;
      let freigeben: (() => Promise<void>) | undefined;
      if (password !== undefined) {
        const { hatPasswort } = await bestaetigePasswort(c, akteur.id, password);
        if (!hatPasswort) throw new Fachfehler(400, "no_password", "This sign-in uses a provider and has no password. Use the code of the second factor.");
      } else {
        freigeben = await pruefeSperre(c, akteur.id);
        const zeile = akteur.zweiFaktorAktiv ? await zweiFaktorZeile(akteur.id) : undefined;
        if (!zeile) {
          await freigeben();
          throw new Fachfehler(400, "two_factor_disabled", "The second factor is not set up.");
        }
        const geheimnis = await symmetricDecrypt({ key: await schluessel(), data: zeile.secret });
        const schritt = totpSchritt(geheimnis, code!);
        const ungueltig = () => new Fachfehler(400, "code_invalid", "Please enter a new code from the app.");
        if (schritt === null) throw ungueltig();
        bestaetigeFaktor = async tx => {
          const verwendet = await tx.update(zweiFaktor).set({ letzterBestaetigungsschritt: schritt })
            .where(and(eq(zweiFaktor.id, zeile.id), eq(zweiFaktor.secret, zeile.secret), sql`COALESCE(${zweiFaktor.letzterBestaetigungsschritt}, -1) < ${schritt}`))
            .returning({ id: zweiFaktor.id });
          if (!verwendet.length) throw ungueltig();
        };
      }
      await schreibe(db, c, async (tx, protokoll) => {
        await bestaetigeFaktor?.(tx);
        await merkeBestaetigung(tx, sitzungId);
        await protokoll("bestaetigung_erneuern", "benutzer", akteur.id, null, { gueltigSekunden: FRISCH_SEKUNDEN });
      });
      await freigeben?.();
      return c.json({ ok: true as const, validForSeconds: FRISCH_SEKUNDEN }, 200);
    })
    .get("/sessions", async (c) => {
      const akteur = nurPerson(c);
      const aktuelleId = await aktuelleSitzungId(c);
      const zeilen = await lese(db, (tx) =>
        tx
          .select({ id: sitzung.id, erstelltAm: sitzung.createdAt, zuletztAktivAm: sitzung.updatedAt, laeuftAbAm: sitzung.expiresAt, ip: sitzung.ipAddress, geraet: sitzung.userAgent })
          .from(sitzung)
          .where(eq(sitzung.userId, akteur.id))
          .orderBy(desc(sitzung.updatedAt)),
      );
      const jetzt = Date.now();
      return c.json(
        zeilen
          .filter((z) => z.laeuftAbAm.getTime() > jetzt)
          .map((z) => ({
            id: z.id,
            current: z.id === aktuelleId,
            createdAt: z.erstelltAm.toISOString(),
            lastActiveAt: z.zuletztAktivAm.toISOString(),
            expiresAt: z.laeuftAbAm.toISOString(),
            ip: z.ip,
            device: z.geraet?.slice(0, 300) ?? null,
          })),
        200,
      );
    })
    // Zuerst die feste Adresse, damit `end-others` nicht als Kennung gelesen wird.
    .post("/sessions/end-others", async (c) => {
      const akteur = nurPerson(c);
      const aktuelleId = await aktuelleSitzungId(c);
      const anzahl = await schreibe(db, c, async (tx, protokoll) => {
        const weg = await tx.delete(sitzung).where(and(eq(sitzung.userId, akteur.id), ne(sitzung.id, aktuelleId))).returning({ id: sitzung.id });
        await tx.update(benutzer).set({ anmeldedatenGeaendertAm: sql`clock_timestamp()` }).where(eq(benutzer.id, akteur.id));
        if (weg.length > 0) await protokoll("sitzungen_beenden", "benutzer", akteur.id, null, { anzahl: weg.length });
        return weg.length;
      });
      await nachAenderung({ benutzerId: akteur.id, art: "sitzungen_beendet" });
      return c.json({ ended: anzahl }, 200);
    })
    .delete("/sessions/:id", pruefe("param", sitzungsId), async (c) => {
      const akteur = nurPerson(c);
      const { id } = c.req.valid("param");
      if (id === (await aktuelleSitzungId(c))) throw new Fachfehler(400, "session_current", "The current session is ended with 'Sign out'.");
      await schreibe(db, c, async (tx, protokoll) => {
        const weg = await tx.delete(sitzung).where(and(eq(sitzung.id, id), eq(sitzung.userId, akteur.id))).returning({ id: sitzung.id });
        if (weg.length === 0) throw new Fachfehler(404, "not_found", "The session does not exist.");
        await protokoll("sitzung_beenden", "sitzung", id, null, null);
      });
      return c.body(null, 204);
    })
    .post("/two-factor/restart", pruefe("json", mitPasswort), async (c) => {
      const akteur = nurPerson(c);
      if (!akteur.zweiFaktorAktiv) throw new Fachfehler(400, "two_factor_disabled", "The second factor is not set up; the initial setup runs through the setup page.");
      await bestaetigePasswortOderSitzung(c, akteur.id, c.req.valid("json").password);
      const geheimnis = generateRandomString(32);
      const codes = codeListe();
      const key = await schluessel();
      const wert = await symmetricEncrypt({ key, data: JSON.stringify({ geheimnis, codes }) });
      await schreibe(db, c, async (tx, protokoll) => {
        await tx.delete(verifizierung).where(eq(verifizierung.identifier, NEU_KENNUNG(akteur.id)));
        await tx.insert(verifizierung).values({ identifier: NEU_KENNUNG(akteur.id), value: wert, expiresAt: new Date(Date.now() + NEU_SEKUNDEN * 1000) });
        await protokoll("zwei_faktor_neu_beginnen", "benutzer", akteur.id, null, { ablaufSekunden: NEU_SEKUNDEN });
      });
      einmaligeAntwort(c);
      return c.json({ totpUri: totpAdresse(geheimnis, "Carraway", akteur.email), recoveryCodes: codes, expiresInSeconds: NEU_SEKUNDEN }, 200);
    })
    .post("/two-factor/restart/confirm", pruefe("json", bestaetigen), async (c) => {
      const akteur = nurPerson(c);
      const { code, endOtherSessions: andereSitzungenBeenden } = c.req.valid("json");
      const aktuelleId = await aktuelleSitzungId(c);
      const freigeben = await pruefeSperre(c, akteur.id);
      const [offen] = await lese(db, (tx) => tx.select().from(verifizierung).where(eq(verifizierung.identifier, NEU_KENNUNG(akteur.id))));
      if (!offen || offen.expiresAt.getTime() <= Date.now()) throw new Fachfehler(400, "setup_expired", "The new setup has expired or was not started. Please start again.");
      const key = await schluessel();
      const { geheimnis, codes } = JSON.parse(await symmetricDecrypt({ key, data: offen.value })) as { geheimnis: string; codes: string[] };
      const schritt = totpSchritt(geheimnis, code);
      if (schritt === null) throw new Fachfehler(400, "code_invalid", "The code is not correct. Please enter the current code from the app.");
      await freigeben();
      const geheim = await symmetricEncrypt({ key, data: geheimnis });
      const codesVerschluesselt = await symmetricEncrypt({ key, data: JSON.stringify(codes) });
      const vorhanden = await zweiFaktorZeile(akteur.id);
      const beendet = await schreibe(db, c, async (tx, protokoll) => {
        if (vorhanden) await tx.update(zweiFaktor).set({ secret: geheim, letzterBestaetigungsschritt: schritt, backupCodes: codesVerschluesselt, verified: true, failedVerificationCount: 0, lockedUntil: null }).where(eq(zweiFaktor.id, vorhanden.id));
        else await tx.insert(zweiFaktor).values({ userId: akteur.id, secret: geheim, letzterBestaetigungsschritt: schritt, backupCodes: codesVerschluesselt, verified: true });
        await tx.update(benutzer).set({ anmeldedatenGeaendertAm: sql`clock_timestamp()`, twoFactorEnabled: true, updatedAt: new Date() }).where(eq(benutzer.id, akteur.id));
        await tx.delete(verifizierung).where(eq(verifizierung.identifier, NEU_KENNUNG(akteur.id)));
        const weg = andereSitzungenBeenden ? await tx.delete(sitzung).where(and(eq(sitzung.userId, akteur.id), ne(sitzung.id, aktuelleId))).returning({ id: sitzung.id }) : [];
        await protokoll("zwei_faktor_neu", "benutzer", akteur.id, null, { andereSitzungenBeendet: weg.length });
        return weg.length;
      });
      await nachAenderung({ benutzerId: akteur.id, art: "zwei_faktor_neu" });
      return c.json({ ok: true as const, otherSessionsEnded: beendet }, 200);
    })
    .post("/recovery-codes", pruefe("json", mitPasswort), async (c) => {
      const akteur = nurPerson(c);
      if (!akteur.zweiFaktorAktiv) throw new Fachfehler(400, "two_factor_disabled", "The second factor is not set up.");
      await bestaetigePasswortOderSitzung(c, akteur.id, c.req.valid("json").password);
      const zeile = await zweiFaktorZeile(akteur.id);
      if (!zeile) throw new Fachfehler(400, "two_factor_disabled", "The second factor is not set up.");
      const codes = codeListe();
      const verschluesselt = await symmetricEncrypt({ key: await schluessel(), data: JSON.stringify(codes) });
      await schreibe(db, c, async (tx, protokoll) => {
        await tx.update(zweiFaktor).set({ backupCodes: verschluesselt }).where(eq(zweiFaktor.id, zeile.id));
        await protokoll("wiederherstellungscodes_erneuern", "benutzer", akteur.id, null, { anzahl: codes.length });
      });
      einmaligeAntwort(c);
      return c.json({ recoveryCodes: codes }, 200);
    });
}
