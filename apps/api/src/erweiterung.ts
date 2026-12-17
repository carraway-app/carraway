import type { Hono, MiddlewareHandler } from "hono";
import type { PgBoss } from "pg-boss";
import type { Db } from "@carraway/db";
import type { Auth } from "./anmeldung/auth";
import type { BearerPruefer } from "./anmeldung/erweiterungs-zugang";
import { registriereBerichtsarten, type Berichtsart } from "./berichte/arten";
import type { Speicher } from "./berichte/speicher";
import type { Logger } from "./beobachtung/protokoll";
import type { Konfiguration } from "./konfiguration";
import type { AnhangDienst } from "./routen/anhaenge";
import type { NachNeuenMails } from "./postfach/typen";
import type { OpenApiDokument } from "./openapi";
import type { Regel, Regelwerk } from "./rechte/tabelle";

/**
 * Erweiterungspunkte der API (Open Core, docs/open-core.md). Der Kern importiert nie aus `ee/`; eine Erweiterung meldet sich an, indem der
 * Einstieg „Voll“ (`ee/api/src/server.ts`, `ee/api/src/worker.ts`) sie an `erstelleApp` bzw. `starteWorker` übergibt. Jeder Punkt ist optional.
 */

/** Angaben zu einem geprüften internen Aufruf. Sie werden im Prozess übergeben, nie als HTTP-Kopf. */
export interface InterneOperation {
  muster: string;
  lesend: boolean;
  nurRechte?: boolean;
  /** Kennung einer bereits menschlich bestätigten MCP-Änderung für das Änderungsprotokoll. */
  mcpFreigabe?: string;
  mcpErwarteterStand?: string;
  /** Probelauf: Der Schreibweg ermittelt seinen Stand unter Zeilensperre und schreibt nichts (`pruefeMcpStand`). */
  mcpStandErmitteln?: boolean;
}

/** Was eine Erweiterung beim Bau der Anwendung bekommt. */
export interface ErweiterungsKontext {
  /** Interner Aufruf der fertigen HTTP-App einschließlich Anmeldung, Rechtetabelle und Zugriffsprotokoll. */
  apiAnfrage: (anfrage: Request, operation?: InterneOperation) => Response | Promise<Response>;
  /** Vertrag der aktiven Routen, nachdem alle Erweiterungen eingehängt sind. */
  apiVertrag: () => OpenApiDokument;
  db: Db;
  auth: Auth;
  konfig: Konfiguration;
  speicher: Speicher;
  /** Anhänge synchronisierter Mails: laden und als Dokument übernehmen, mit denselben Prüfungen wie die Routen des Kerns (nur die Besitzerin der Verbindung, Rechte am Ziel). */
  anhaenge: AnhangDienst;
}

/**
 * Änderung der Anmeldedaten einer Person: Zugänge, die an diese Anmeldung geknüpft sind (etwa Verbindungen von KI-Clients per OAuth in `ee/`), sollen
 * dann enden. `art` sagt, was geschehen ist.
 */
export interface AnmeldedatenAenderung {
  benutzerId: string;
  art: "passwort_zuruecksetzen" | "passwort_geaendert" | "sitzungen_beendet" | "zwei_faktor_neu" | "anmeldeanbieter_geaendert";
}

/** Läuft nach der gespeicherten Änderung. Fehler werden protokolliert. Die Zeitgrenze für Codes und Token gilt bereits mit dem Commit. */
export type NachAnmeldedatenAenderung = (aenderung: AnmeldedatenAenderung) => Promise<void>;

/** Was eine Erweiterung im Worker bekommt. */
export interface WorkerKontext {
  db: Db;
  boss: PgBoss;
  logger: Logger;
  appBasis: string;
}

/** Anbieter für die Anmeldung über Better Auth (`socialProviders`) und die, deren Konten per Adresse verknüpft werden dürfen. */
export interface Anmeldeanbieter {
  socialProviders: Record<string, Record<string, unknown>>;
  vertraut: string[];
  /** Anbieter, die eine bestätigte Adresse verlangen. Der Wert erlaubt die Verknüpfung mit einem bestehenden Konto. */
  bestaetigteAdresse?: Record<string, boolean>;
}

export interface ApiErweiterung {
  /** Kurzer Name (Protokoll, Fehlermeldungen). */
  name: string;
  /** Kennung des Moduls, zu dem die Erweiterung gehört. `GET /environment` listet die Module der übergebenen Erweiterungen unter `modules`; die Oberfläche richtet sich danach. */
  modul?: string;
  /**
   * Die `apiAnfrage` dieser Erweiterung ist ein interner Aufruf des Servers: Das Token einer Erweiterung (`bearerPruefer`) gilt darin an den Routen der API (`rechtePruefung`).
   * Nur für den MCP-Server gedacht, dessen Werkzeuge im Namen der Person die API aufrufen; ohne die Angabe (Vorgabe) ist so ein Token in Aufrufen der Erweiterung wertlos.
   */
  interneAufrufe?: boolean;
  dataProviders?: readonly import("./data-providers/types").DataProvider[];
  /** Adapter für die Übernahme aus einem Vorsystem über dessen API (`/import/sources`, docs/import-from-source-systems.md). */
  vorsysteme?: readonly import("@carraway/import/vorsystem").VorsystemAdapter[];
  /** Zusätzliche Routen, unter `/api/v1` eingehängt (nach den Routen des Kerns). Jede braucht eine Regel in `regeln`. */
  routen?: (k: ErweiterungsKontext) => Hono<any, any, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- jede Hono-Unter-App
  /** Prüfung am HTTP-Eingang vor Authentifizierung und statischer Oberfläche. */
  eingangsPruefung?: (k: Pick<ErweiterungsKontext, "konfig">) => MiddlewareHandler;
  /**
   * Routen am Wurzelverzeichnis des Servers statt unter `/api/v1` (zum Beispiel `/.well-known/…` für die Erkennung der Anmeldung von Clients). Sie laufen
   * ohne die Rechteprüfung der API und müssen Zugriff, Eingaben und Begrenzung selbst prüfen; sie stehen vor der ausgelieferten Oberfläche.
   */
  wurzelRouten?: (k: ErweiterungsKontext) => Hono<any, any, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- jede Hono-Unter-App
  /**
   * Pfade unter `/api/v1` (genau, ohne Parameter), die Anfragen von fremden Ursprüngen ohne Cookie annehmen: Browser-Clients, die sich mit einem Token oder gar nicht
   * ausweisen (`ursprungPruefung`). Mit einem Cookie bleibt ein fremder Ursprung abgelehnt; die CORS-Kopfzeilen setzt die Erweiterung selbst.
   */
  browserPfade?: readonly string[];
  /** Prüfer für Bearer-Token mit eigenem Präfix (`anmeldung/erweiterungs-zugang.ts`): Die Person und ihre aktuellen Rechte bestimmt weiter der Kern. */
  bearerPruefer?: (k: Pick<ErweiterungsKontext, "db" | "konfig">) => BearerPruefer;
  /**
   * Benachrichtigt Erweiterungen über Änderungen am Anmeldeanbieter oder zweiten Faktor sowie Passwort zurückgesetzt oder geändert, „überall abmelden“, zweiter Faktor neu eingerichtet (Wege des Kerns
   * unter `/account/*` und `/auth/*`). Eine Erweiterung beendet damit Zugänge, die an die Anmeldung der Person gebunden sind.
   */
  nachAnmeldedatenAenderung?: (k: Pick<ErweiterungsKontext, "db" | "konfig">) => NachAnmeldedatenAenderung;
  /** Prüft eigene Zugangsdaten vor der normalen Rechteprüfung. Die Fachrouten prüfen auch delegierte Identitäten gegen das Regelwerk. */
  zugangsMiddleware?: (k: Pick<ErweiterungsKontext, "db" | "konfig"> & { regelwerk: Regelwerk }) => MiddlewareHandler;
  /** Einträge der Berechtigungstabelle für die Routen der Erweiterung (Bausteine aus `rechte/tabelle.ts`, Bereich am besten in der Zeile). */
  regeln?: readonly Regel[];
  /** Anmeldeanbieter (Single Sign-On); mehrere Erweiterungen werden zusammengeführt. */
  anmeldeanbieter?: (konfig: Konfiguration) => Anmeldeanbieter;
  /** Berichtsarten (Datei, Kontrolle, Freitexte, Vorgaben beim Anlegen), siehe `berichte/arten.ts`. */
  berichtsarten?: Record<string, Berichtsart>;
  /** Schritte der Einrichtungsliste für Verwalter (`GET /setup/status`); der Zustand wird aus den Daten abgeleitet. Nur aktive Module melden sie an. */
  einrichtungsschritte?: import("./einrichtung/schritte").ModulSchrittQuelle;
  /** Zeilen für Heute (`GET /today`, Entscheidung 531), etwa die Morgenliste; nur Zeilen, die die Person sehen darf. */
  heute?: import("./routen/heute").HeuteBeitrag;
  /**
   * Überschreibt die Verweise auf Impressum, Datenschutz und Nutzungsbedingungen der Anmeldeseiten und der Fußleiste (Vorgabe: `LEGAL_*_URL` aus der Umgebung).
   * Bekommt die bisherigen Werte und gibt die gültigen zurück; sie erscheinen in `GET /environment` und im ausgelieferten HTML.
   */
  rechtsverweise?: import("./rechtsverweise").RechtsverweiseUeberschreibung;
  /** Zusätzliche Angaben im Betriebsstatus (`GET /operations/status`), unter `extensions.<name>`. */
  betrieb?: () => Record<string, unknown>;
  /** Warteschlangen in pg-boss anlegen (Worker und Tests, beim Start der Jobs). */
  warteschlangen?: (boss: PgBoss) => Promise<void>;
  /** Arbeiter im Worker anmelden (`boss.work`). */
  worker?: (k: WorkerKontext) => Promise<void>;
  /** Wird nach dem Speichern neuer eingehender Mails bekannter Personen aufgerufen (Abgleich im Worker); ohne Erweiterung bleibt der Abgleich unverändert. */
  postfachMails?: (k: WorkerKontext) => NachNeuenMails;
  /** Läuft im Takt des Workers neben dem Verteilen der Snapshot-Aufträge (z. B. eigene Ausgangskörbe an pg-boss übergeben). */
  verteilen?: (k: WorkerKontext) => Promise<unknown>;
}

/** Meldet die Berichtsarten der Erweiterungen an (beim Bau der Anwendung und beim Start des Workers). */
export function meldeBerichtsartenAn(erweiterungen: readonly ApiErweiterung[]): void {
  for (const e of erweiterungen) if (e.berichtsarten) registriereBerichtsarten(e.berichtsarten);
}

/** Führt die Anmeldeanbieter aller Erweiterungen zusammen. */
export function anmeldeanbieterAus(erweiterungen: readonly ApiErweiterung[], konfig: Konfiguration): Anmeldeanbieter {
  const ergebnis: Anmeldeanbieter = { socialProviders: {}, vertraut: [] };
  for (const e of erweiterungen) {
    const a = e.anmeldeanbieter?.(konfig);
    if (!a) continue;
    Object.assign(ergebnis.socialProviders, a.socialProviders);
    ergebnis.vertraut.push(...a.vertraut);
    if (a.bestaetigteAdresse) ergebnis.bestaetigteAdresse = { ...ergebnis.bestaetigteAdresse, ...a.bestaetigteAdresse };
  }
  return ergebnis;
}
