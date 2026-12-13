import { createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import type { InterneOperation } from "../erweiterung";
import type { Context } from "hono";
import type { McpUmfang } from "./umfang";
import { Fachfehler } from "../fehler";

/**
 * Zugang über ein Token einer Erweiterung (Open Core): Eine Erweiterung kann Bearer-Token mit eigenem Präfix prüfen, etwa die Anmeldung von KI-Clients
 * per OAuth (`ee/`). Sie sagt nur, welche Person, welchen Umfang und welche Verbindung das Token trägt; den `Akteur` mit den aktuellen Rechten der
 * Person baut der Kern (`akteurAusErweiterungsToken`), damit jeder Zugang dieselben Grenzen hat.
 */
export interface ErweiterungsToken {
  benutzerId: string;
  umfang: McpUmfang;
  mcpFachverwaltung?: boolean;
  /** Kennung der Verbindung, an die das Token gebunden ist (Widerruf, Zuordnung von Vorschauen). */
  verbindungId: string;
}

export interface BearerPruefer {
  /** Präfix der Token, die dieser Prüfer annimmt (zum Beispiel `cwo_`). */
  praefix: string;
  /** Prüft ein Token; `null` für unbekannt, abgelaufen, widerrufen oder ausgeschaltet. */
  pruefe: (token: string, c: Context) => Promise<ErweiterungsToken | null>;
  /**
   * Wert für `WWW-Authenticate` bei einem 401 dieser Anfrage (`null` = kein Hinweis). `tokenGesendet` ist `true`, wenn ein Bearer-Token da war, aber
   * nicht galt.
   */
  herausforderung?: (c: Context, tokenGesendet: boolean) => Promise<string | null> | string | null;
}

/**
 * Markiert Aufrufe, die der Server selbst an seine HTTP-App stellt (`ErweiterungsKontext.apiAnfrage`, etwa durch die Werkzeuge des MCP-Servers).
 * Ein Token einer Erweiterung gilt nur am Leseprotokoll selbst (`leseTransport`) und in so einem internen Aufruf, nie direkt an anderen Routen.
 */
interface AufrufKontext extends InterneOperation {
  /** Stammt aus der Authentifizierung der konkreten HTTP-Anfrage. */
  mcpAkteur?: { verb: string; connectionId?: string; apiKeyId?: string };
}

export const internerAufruf = new AsyncLocalStorage<true | AufrufKontext>();

export const MCP_DATENSATZ_STAND = "X-Carraway-MCP-Record-State";

/** Fingerabdruck eines Datensatzes für die Prüfung unter Zeilensperre. */
export function zustandsHash(wert: unknown): string {
  const kanonisch = JSON.stringify(wert, (_name, eintrag: unknown) =>
    eintrag !== null && typeof eintrag === "object" && !Array.isArray(eintrag)
      ? Object.fromEntries(Object.entries(eintrag).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : eintrag);
  return createHash("sha256").update(kanonisch).digest("hex");
}

/**
 * Probelauf einer MCP-Änderung (`InterneOperation.mcpStandErmitteln`): Der Schreibweg läuft bis zur Zeilensperre und wirft dann diesen Wert.
 * Die Transaktion rollt zurück; `behandleFehler` antwortet mit dem Stand im Kopf `X-Carraway-MCP-Record-State` und den Werten als `{ state }`.
 */
export class McpStandErmittelt extends Error {
  constructor(
    readonly hash: string,
    readonly stand: unknown,
  ) {
    super("MCP-Stand ermittelt");
  }
}

/**
 * Zustandsprüfung für MCP-Änderungen unter Zeilensperre (Deals und Fonds prüfen ihren Stand eigens). `stand` ist die API-Form genau des Ausschnitts,
 * den der Schreibweg gesperrt hat und ändert; `null`, wenn es ihn noch nicht gibt (Anlegen beim ersten Speichern). Ohne internen MCP-Aufruf wirkungslos.
 * Im Probelauf wirft sie `McpStandErmittelt`; bei der Ausführung einer freigegebenen Änderung 409 `mcp_state_changed`, wenn sich der Stand geändert hat.
 */
export function pruefeMcpStand(stand: unknown): void {
  const operation = internerAufruf.getStore();
  if (typeof operation !== "object") return;
  if (operation.mcpStandErmitteln) throw new McpStandErmittelt(zustandsHash(stand), stand);
  // Eine freigegebene Änderung an einem geprüften Schreibweg trägt immer den Stand aus der Vorschau; ohne ihn schreibt sie nicht.
  if (operation.mcpFreigabe && !operation.mcpErwarteterStand) throw new Fachfehler(409, "mcp_state_changed", "The record changed after the MCP preview.");
  if (operation.mcpErwarteterStand && operation.mcpErwarteterStand !== zustandsHash(stand)) {
    throw new Fachfehler(409, "mcp_state_changed", "The record changed after the MCP preview.");
  }
}
