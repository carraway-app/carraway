import { sql } from "drizzle-orm";
import { eigenerKanal } from "../mail/kanaele";
import { Hono } from "hono";
import type { Db } from "@carraway/db";
import { aktuellerAkteur } from "../anmeldung/akteur";
import { MCP_UMFANG_AN_API } from "../anmeldung/umfang";
import { bereicheJeFondsAuszug } from "../rechte/aufloesung";
import { bereichAnApi, stufeAnApi, stufeAnApiOderNull } from "../rechte/api-namen";
import type { Konfiguration } from "../konfiguration";
import { istPseudonymisiert } from "../pseudonymisierung";
import { lese } from "../zeitlimit";
import type { RechtsverweiseLeser } from "../rechtsverweise";

/** Wer bin ich, in welcher Umgebung läuft der Server: für Anmeldeseite, Kopfzeile und das Banner „Test-/Demobestand“. */
/** `anbieter`: Namen der Anmeldeanbieter aus den Erweiterungen (Single Sign-On); im Kern leer. `module`: Kennungen der Module der angemeldeten Erweiterungen; im Kern leer. */
export function kontoRouten(konfig: Konfiguration, db: Db, anbieter: readonly string[] = [], module: readonly string[] = [], rechtsverweise: RechtsverweiseLeser = async () => ({})) {
  const pseudonymisiert = istPseudonymisiert(db);
  return new Hono()
    .get("/environment", async (c) => {
      // Wie `POST /setup`: offen, solange es noch keine Person gibt (technische Benutzer zählen nicht).
      const { rows } = await lese(db, (tx) => tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM benutzer WHERE NOT technisch`));
      const mandant = Boolean(konfig.schluessel && await eigenerKanal(db));
      const legal = await rechtsverweise();
      return c.json(
        {
          /** `demo`, `test` oder `production`. */
          environment: konfig.umgebung === "echt" ? ("production" as const) : konfig.umgebung,
          /** `true` in einer pseudonymisierten Kopie (Zeile in `pseudonymisierung`): Die Oberfläche zeigt es im Band der Umgebung, auch auf der Anmeldeseite. */
          pseudonymized: await pseudonymisiert(),
          setupOpen: (rows[0]?.n ?? 0) === 0,
          primaryOrigin: konfig.appOrigins[0]!,
          /** Aktive Module dieser Installation (Hosting); im Kern leer. Die Oberfläche zeigt nur Menüs und Aktionen aktiver Module. */
          modules: [...module],
          /** Verweise auf Impressum, Datenschutzerklärung und Nutzungsbedingungen (https) für Anmeldeseiten und Fußleiste; `null`, wenn nicht hinterlegt. Nur diese drei Werte. */
          legal: { imprintUrl: legal.impressum ?? null, privacyUrl: legal.datenschutz ?? null, termsUrl: legal.nutzungsbedingungen ?? null },
          signIn: {
            twoFactorRequired: konfig.zweiFaktorPflicht,
            registrationOpen: konfig.registrierungOffen,
            providers: [...anbieter],
            /** `true`, wenn Mailversand eingerichtet ist: Die Anmeldeseite bietet dann „Passwort vergessen“ an, und Einladungen per Mail sind möglich. */
            invitationMailAvailable: mandant,
            passwordResetAvailable: Boolean(konfig.schluessel && (konfig.mail || mandant)),
          },
        },
        200,
      );
    })
    .get("/me", (c) => {
      const akteur = aktuellerAkteur(c);
      return c.json(
        {
          id: akteur.id,
          name: akteur.name,
          email: akteur.email,
          technicalUser: akteur.technisch,
          globalAdmin: akteur.globalVerwalter,
          twoFactorEnabled: akteur.zweiFaktorAktiv,
          /** `true`: bis zur Änderung des Startpassworts antwortet jede andere Route mit 403 `password_change_required`. */
          passwordChangeRequired: akteur.passwortAendern,
          /** `true`: bis zur Einrichtung des zweiten Faktors antwortet jede andere Route mit 403 `two_factor_required`. */
          twoFactorSetupRequired: akteur.zweiFaktorFehlt,
          /** Wirksame Stufe je Fonds (eigene Fondsrolle, sonst aus den Gruppen): `viewer`, `editor`, `approver` oder `admin`. */
          roles: [...akteur.rollen].map(([fondsId, rolle]) => ({ fundId: fondsId, role: stufeAnApi(rolle) })),
          /** Bereiche aus den Rollen der Gruppen; `null` = alle Bereiche. Die Oberfläche blendet Bereiche ohne Recht aus. */
          areas: akteur.globalVerwalter || akteur.bereiche === null ? null : [...akteur.bereiche].map(bereichAnApi).sort(),
          /** Höchste Stufe der Gruppen unabhängig vom Fonds (Daten ohne Fonds wie Kontakte); `null` ohne Gruppe. */
          levelWithoutFund: stufeAnApiOderNull(akteur.stufeOhneFonds),
          /**
           * Bereiche je Fonds: Stufe je Fonds und Bereich (`areaLevelsPerFund`) und je Bereich für Daten ohne Fonds (`levelWithoutFundPerArea`);
           * `null` = keine Unterscheidung, dann gelten `roles` und `areas`.
           */
          ...bereicheJeFondsAuszug(akteur),
          /** `true`: Investor-Benutzer des LP-Portals; die Oberfläche führt ihn nach `/portal`, alle internen Routen sind für ihn gesperrt. */
          investor: akteur.investor,
          /** Umfang des API-Schlüssels für KI-Clients (MCP): `read` oder `write`; `null` bei einer Anmeldung als Person. */
          mcpScope: akteur.mcpUmfang === undefined ? null : MCP_UMFANG_AN_API[akteur.mcpUmfang],
        },
        200,
      );
    });
}
