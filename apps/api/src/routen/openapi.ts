import { Hono, type Context } from "hono";
import { Fachfehler } from "../fehler";
import { erzeugeDocsHtml, erzeugeOpenApi, type OpenApiDokument } from "../openapi";
import type { Regelwerk } from "../rechte/tabelle";

/** `GET /openapi.json` (OpenAPI 3.1) und `GET /docs` (Seite ohne Skripte und ohne externe Dateien), beide nur mit Anmeldung (Sitzung oder API-Schlüssel), außer `API_DOKU_OEFFENTLICH=1`; die Regel steht in `rechte/tabelle.ts`. */
export function openapiRouten(holeApp: () => Hono, regelwerk?: Regelwerk) {
  let dokument: OpenApiDokument | undefined;
  let seite: string | undefined;
  const doc = () => (dokument ??= erzeugeOpenApi(holeApp(), undefined, regelwerk));
  // Investor-Benutzer des LP-Portals gehören nicht zur internen Anwendung und sehen die Beschreibung nicht (ohne Anmeldung ist `akteur` leer).
  const nurInterne = (c: Context) => {
    if ((c.get("akteur" as never) as { investor?: unknown } | undefined)?.investor) throw new Fachfehler(403, "portal_only", "This access belongs to the LP portal and has no access to the API description.");
  };
  return new Hono()
    .get("/openapi.json", (c) => { nurInterne(c); return c.json(doc(), 200); })
    .get("/docs", (c) => {
      nurInterne(c);
      seite ??= erzeugeDocsHtml(doc());
      return c.html(seite, 200, { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" });
    });
}
