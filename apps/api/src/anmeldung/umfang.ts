/**
 * Umfang einer Verbindung für KI-Clients (MCP): `lesen` oder `schreiben`. Das Modell ist für jede Art von Zugang dasselbe (API-Schlüssel heute,
 * später die Anmeldung per OAuth): Der Zugang trägt einen Umfang, `Akteur.mcpUmfang` gibt ihn weiter, und `umfangErlaubtSchreiben` entscheidet.
 * Der Umfang schaltet nie Rechte frei. Er schränkt nur ein; jede Änderung braucht zusätzlich das Schreibrecht am Fonds.
 */
export const MCP_UMFAENGE = ["lesen", "schreiben"] as const;
export type McpUmfang = (typeof MCP_UMFAENGE)[number];

/** Standard bei jedem neuen Zugang: nur lesen. */
export const STANDARD_MCP_UMFANG: McpUmfang = "lesen";

/** Namen an der Schnittstelle (`read`, `write`) und in der Datenbank (`lesen`, `schreiben`). */
export const MCP_UMFANG_AN_API = { lesen: "read", schreiben: "write" } as const satisfies Record<McpUmfang, string>;
export const MCP_UMFANG_AUS_API = { read: "lesen", write: "schreiben" } as const satisfies Record<string, McpUmfang>;

/** `true`, wenn der Umfang Schreibwerkzeuge zulässt. Ohne Umfang (Sitzung, unbekannter Zugang) nie. */
export const umfangErlaubtSchreiben = (umfang: McpUmfang | null | undefined): boolean => umfang === "schreiben";
