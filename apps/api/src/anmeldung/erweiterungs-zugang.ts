import { AsyncLocalStorage } from "node:async_hooks";
import type { Context } from "hono";
import type { McpUmfang } from "./umfang";

/**
 * Zugang über ein Token einer Erweiterung (Open Core): Eine Erweiterung kann Bearer-Token mit eigenem Präfix prüfen, etwa die Anmeldung von KI-Clients
 * per OAuth (`ee/`). Sie sagt nur, welche Person, welchen Umfang und welche Verbindung das Token trägt; den `Akteur` mit den aktuellen Rechten der
 * Person baut der Kern (`akteurAusErweiterungsToken`), damit jeder Zugang dieselben Grenzen hat.
 */
export interface ErweiterungsToken {
  benutzerId: string;
  umfang: McpUmfang;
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
export const internerAufruf = new AsyncLocalStorage<true>();
