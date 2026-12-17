# Open core: core and extensions

Carraway consists of a **core** under the GNU Affero General Public License 3.0 (`LICENSE`) and **extensions** under a proprietary licence
(`ee/LICENSE`). The source repository produces two builds.

- **Core** includes everything outside `ee/` and builds, tests and runs without that directory. This is the build for self-hosting.
- **Full** includes the core and every extension, available only through Rehlytics managed hosting. See [Entry points and images](#entry-points-and-images).

The core never imports from `ee/`. Extensions register through **extension points** provided by the core.

## Features in the core and extensions

| Core | Extension (`ee/`) |
|---|---|
| [One-time CRM import](integrations/crm.md) | Continuous CRM synchronization and provider-managed records |
| [Import from source systems](import-from-source-systems.md): pipeline, intermediate model, dry run and acceptance log | Adapters for specific source systems |
| Dealflow, contacts, records and documents | Excel add-in: personal value keys, manifest, values API and reviewed imports (`/excel`, `/values`, `/value-keys`), Excel tab in settings |
| Capital and journal, subscriptions, closings and investor commitment changes | LP portal: investor access (`/portal`), investor users (`/investors`) and access management for fund investors (`…/investor-access/access`) |
| [Valuation policies, worksheets, portfolio metrics and link-based requests](bewertungsablauf.md) | ESG and SFDR: questionnaires, PAI indicators, Article 6/8/9 classification and PAI statement report type |
| Reports with approval, PDF and Excel export | Single sign-on with Microsoft Entra ID or Google |
| HTTP API with webhooks and live updates, import and full export | AI features: document extraction, contact enrichment from signatures and websites, and future AI features |
| Two-factor authentication, roles and groups, audit log | MCP server with read tools and one optional write use case for AI clients with a write scope (API key or sign-in), a preview and a person's approval in the application at `/api/v1/mcp`; AI clients connect with an address and a sign-in (OAuth) or with an API key |
| Mailbox and calendar integration, local non-AI text recognition (OCR), operations | |

## Hosting modules

The full build groups its extensions into **modules**. Core and hosting base are always present in the full build; the optional modules ESG, Agents and drafts, and source import are switched on per installation.

| Area | Core | Hosting base | ESG | Agents and drafts |
|---|---|---|---|---|
| Funds, deals, contacts, records, documents, reports, capital and journal, valuations and metrics, API, audit log | yes | | | |
| Local text recognition (OCR), mailbox and calendar integration, one-time CRM import | yes | | | |
| Portfolio Runway, recurring metric requests and reminders, reviewed BWA and trial balance extraction | yes | | | |
| AI document extraction started on a document (suggestions with quotation, confirmed by a person); off only through the installation's AI setting (`KI_ANBIETER`) | | yes | | |
| Contact suggestions from public company websites, installation setting for them | | yes | | |
| MCP server with its tools, sign-in for AI clients by address (OAuth, switchable per installation with `MCP_OAUTH`) | | yes | | |
| Single sign-on, Excel add-in, LP portal, continuous CRM synchronization, data providers | | yes | | |
| ESG and SFDR: questionnaires, PAI indicators, Article 6/8/9 classification, PAI statement report type | | | yes | |
| Suggestions for the ESG questionnaire from sustainability reports (needs the ESG module and the AI setting) | | | yes | |
| Contact suggestions from signatures of incoming mail, release of the own mailbox for it | | | | yes |
| Extraction started directly on a mail attachment (mailbox intake) | | | | yes |
| Future agent and draft functions | | | | yes |

Module identifiers: `ai` and `mcp` (base, always on), `esg`, `agents` and `source-import` (optional). The list lives in `ee/api/src/module.ts`.

- **Setting per installation:** the operator setting `CARRAWAY_MODULES` takes precedence over the environment of the API and worker. Unset or empty enables all optional modules, so existing installations keep their scope on update. A comma-separated list (`esg`, `agents`, `esg,agents`) enables exactly those, `none` enables none. An unknown identifier stops the start.
- **Combined paths:** a function that needs two modules runs only if both are active. Reading a sustainability report for the ESG questionnaire belongs to the ESG module and uses the AI base function: without the ESG module the extraction type is refused (`409 module_disabled`), its routes do not exist and a queued job is never sent to the provider; without AI (`KI_ANBIETER=aus`) its routes answer `409 ai_disabled`. It does not need the module "Agents and drafts".
- **API:** an inactive module registers none of its extensions. It adds no routes, permission rules, report types, queues, workers or mailbox hooks; its addresses are not reachable (unknown addresses answer 401 or 403, see `rechte/pruefen.ts`).
- **Web app:** `GET /environment` lists the active modules under `modules` (empty in the core). The full entry point (`ee/web/src/anmelden.ts`) registers only extensions of active modules, so tabs, sections and actions of an inactive module do not appear. If the request fails, only the base modules apply.
- **New module:** add an entry to `MODULE`, set `modul` on the API extensions (`ApiErweiterung.modul`) and on the web extensions (`WebErweiterung.modul`) that belong to it, and update the table above. A module that only the operator may activate is added the same way with its own kind in `ModulArt`.

### Operator configuration

In the full build, the installation operator can edit settings under `/operator`. The operator API accepts a partial update at `PATCH /api/v1/operator/configuration` with `{"schemaVersion":1,"settings":{"CARRAWAY_MODULES":"esg,source-import"}}`. Omitted fields retain their values. A null value restores the environment default. The API records changed field names in the operator event log and returns only the presence of configured secrets. The installation encryption key stays in the deployment.

Restart the API and worker after changing startup settings, then reload the web app for the new module selection. MCP reads its write setting on each request. Register monitoring picks up its rate limits on the worker distribution cycle. The worker memory setting records the desired container limit. Set the corresponding deployment limit and recreate the worker to apply it.

Changes to sign-in settings require approval by a signed-in global tenant administrator. Requests expire after 72 hours. Operator SMTP belongs to the installation operator. The core includes the mail channels, queue, encryption and tenant SMTP form under **Administration → Sign-in and email**. The full build adds operator configuration, administrator invitations and notices to active administrators. [Configure outgoing mail](operations/README.md#outgoing-mail-channels)

Über **Verwaltung → Anmeldung und Mail** richtet ein Verwalter den Mailserver des Mandanten ein. Der Betreiber verwaltet seinen Kanal unter **Betreiberportal → Mail**. Der Reiter **Anmeldeeinstellungen** dient der Freigabe von Änderungen an der Anmeldung. Im Selbstbetrieb kann der Mandantenkanal vor der Einrichtung die Deployment-Konfiguration verwenden. Im Managed Hosting ist dieser Rückfall standardmäßig ausgeschaltet. [Mailkanäle einrichten](operations/README.md#mailkanäle)

The operator can check AI connectivity with a read-only model catalogue request. This requires provider permission to list models. The local provider runs in process.

### Administrator invitations / Administrator-Einladungen

In the full build, open **Operator portal → Invitations** to invite the first tenant administrator. The portal shows the password link once, including when SMTP is unavailable. With mail configured, the invitation email contains the same link. Further requests require approval by a signed-in tenant administrator and expire after 72 hours. The operator can generate a new link for the first administrator’s open invitation. After tenant approval, resending is available by email only, and the link goes directly to the invited person. [Recover an invitation](operations/README.md#recover-an-administrator-invitation)

Im Betreiberportal stehen die Grundeinstellungen in den Bereichen Zugang und Mandant, Mail, KI-Einrichtung, Module und Betrieb. Optionale Felder findest du unter **Weitere Einstellungen**. Unter **Erweitert** steht zusätzlich der jeweilige Variablenname für das Deployment. Die Hinweise im Formular zeigen, wann eine Änderung wirksam wird.

Im Vollbuild lädt der Betreiber unter **Betreiberportal → Zugang und Mandant** den ersten Mandanten-Administrator ein. Das Portal zeigt den Link zum Festlegen des Passworts einmalig an, auch ohne SMTP. Bei eingerichtetem Versand enthält die Einladungsmail denselben Link. Weitere Anfragen erfordern die Bestätigung eines angemeldeten Mandanten-Administrators und verfallen nach 72 Stunden. Für die offene Ersteinladung kann der Betreiber einen neuen Link erstellen oder den Versand nach einem Fehler erneut anstoßen. Nach Mandantenbestätigung ist nur der erneute Versand per E-Mail möglich, und der Link geht direkt an die eingeladene Person. [Eine Einladung wiederherstellen](operations/README.md#eine-administrator-einladung-wiederherstellen)

### Tenant-authorized support access

A tenant administrator grants access under **Administration → Support-Zugriff**. The default is off. Read access lets support see the business data available to a selected account in the regular application. Combined access also permits updates to existing people, organizations, and deals. A write-only grant cannot open a user view. The administration page shows the current grant and the target account, scope, and expiration of any active session. Changes to the grant end the session.

In **Operator → Support**, an authenticated operator searches by name or email, selects an eligible account, and confirms the session scope. Read is the default. Combined access requires both the tenant grant and an explicit choice. The application opens under `/support-view` with a persistent banner that identifies the installation, target, scope, and remaining time. Ending support returns to the operator portal, where a new operator sign-in is required.

The support credential is stored as a hash on the installation and belongs to the current operator login. The browser keeps it in the tab's session storage for reloads and sends it only in the authorization header. Support requests use today's fund and group permissions of the target account. The application blocks account and permission changes, approvals, exports, downloads, and external messages. Changing the grant, locking the target, replacing the session, or ending the operator login invalidates access. The tenant change log identifies the operator and target separately and records session events and allowed routes without credentials or record contents. Session start and end also appear in the operator log.


## Repository layout

| Directory | Package | Contents |
|---|---|---|
| `apps/api` | `@carraway/api` | Core API. Core entry points `src/server.ts` and `src/worker.ts`. |
| `apps/web` | `@carraway/web` | Core web app. Core entry point `src/main.tsx`. |
| `ee/api` | `@carraway/ee-api` | API extensions. Full entry points `src/server.ts` and `src/worker.ts`. |
| `ee/web` | `@carraway/ee-web` | Web app extensions. Full entry point `src/main.tsx` (same `index.html` and public files as `apps/web`). |
| `ee/excel-addin` | `@carraway/excel-addin` | Excel add-in files, built into `ee/web/oeffentlich/excel-addin/`. |

Packages in `ee/` use the core through package names with subpaths, for example `@carraway/api/rechte/tabelle` or `@carraway/web/i18n`.

## Extension points

**API** (`apps/api/src/erweiterung.ts`, type `ApiErweiterung`, passed to `erstelleApp`, `starteServer` and `starteWorker`)

- `routen` adds Hono routes under `/api/v1`, mounted after the core routes.
- `regeln` adds permission table entries for those routes using the building blocks in `rechte/tabelle.ts`. Prefer specifying the area in the row. The application's rules combine core and extension entries.
- `apiAnfrage` in the route context calls the HTTP application internally with authentication, permission checks and access logging. These calls count as internal: a token from `bearerPruefer` is valid only here and at routes marked `leseTransport`.
- `wurzelRouten` adds routes at the server root instead of `/api/v1`, for example `/.well-known/…` discovery documents. They run without the API permission check and are served before the web app, so they must validate access and input themselves.
- The core records credential changes in the database transaction that changes the password, sign-in provider or second factor. Extensions can use `nachAnmeldedatenAenderung` to revoke connections and record the reason. The core logs hook failures and reports the saved change as successful. The MCP extension checks the stored cutoff whenever it accepts a code or token.
- `bearerPruefer` accepts bearer tokens with an own prefix, such as the OAuth access tokens of AI clients. The extension only names the person, the scope (`read` or `write`) and the connection. The core builds the actor from the person's current rights, capped by the scope, refuses deactivated, technical and investor users, and limits such a token to the MCP transport and the internal calls of the tools (never routes for administrators, human-only approvals or the batch endpoint, and writes only with the `write` scope). The checker can also supply the `WWW-Authenticate` challenge for a 401.
- `anmeldeanbieter` registers Better Auth providers for single sign-on. `GET /environment` lists them.
- `berichtsarten` adds report types with files, control reports, free-text fields and creation defaults (`berichte/arten.ts`).
- `betrieb` adds operational status under `erweiterungen.<name>`.
- `vorsysteme` registers adapters for the [import from source systems](import-from-source-systems.md) (`/import/sources`).
- `anhaenge` in the route context imports an attachment from the user's own mailbox as a document, with a size limit, type validation and an action inside the write transaction.
- `postfachMails` runs during mailbox sync after newly arrived mail from known people is saved. Text is available through a callback and isn't stored. Errors leave sync running.
- `warteschlangen`, `worker` and `verteilen` add queues, workers and dispatch steps to the worker (pg-boss).

**Web app** (`apps/web/src/erweiterung.ts`, type `WebErweiterung`, registered with `meldeErweiterungAn`)

- `routen` adds routes at the root or in the fund layout (`/funds/$fundId/…`). URL types cover the core only.
- `texte` adds translation namespaces that load with the pages that need them.
- `fondsReiter`, `beteiligungReiter`, `einstellungenReiter` and `verwaltungBereiche` add entries to navigation lists. A `beteiligungReiter` may also bring a `chronik` source: the timeline of the position loads it only while the file shows that tab, never with a knowledge date.
- `datensatzErgaenzung` (section on a person or company page), `postfachEinstellungen` (card under Mailbox and calendar), `fondsInvestoren`, `dokumentAktion`, `anhangAktion`, `berichtsarten`, `anmeldung` and `betriebZeilen` add components in predefined places on core pages.
- `einstiege` adds entry points alongside the main application, such as the LP portal at `/portal` with its own router.

The core displays menu items and buttons for registered extensions only.

## Register an extension

1. Add code under `ee/api/src/<name>/` and `ee/web/src/<name>/`. Access the core only through `@carraway/api/…` and `@carraway/web/…`.
2. For the API, create a function returning `ApiErweiterung` with its routes and rules.

   ```ts
   export function beispielErweiterung(): ApiErweiterung {
     return {
       name: "beispiel",
       routen: (k) => new Hono().get("/beispiel", (c) => c.json({ ok: true }, 200)),
       regeln: [regel("GET", "/beispiel", "betrachter", [], { bereich: "allgemein" })],
     };
   }
   ```

   Add it to `vollErweiterungen` (`ee/api/src/index.ts`); set `modul` if it belongs to a [hosting module](#hosting-modules). Extend the client type for the web app in `ee/api/src/typ.ts`.
3. For the web app, add a `WebErweiterung` object in `ee/web/src/erweiterungen.tsx`. Lazy-load components (`traege`) to keep the startup bundle small.
4. Put tests in `ee/api/src/__tests__/` (helpers from `hilfen-voll.ts` build the full application) and beside the components under `ee/web/src/`.

## Entry points and images

| | Core | Full |
|---|---|---|
| API | `apps/api/src/server.ts` | `ee/api/src/server.ts` |
| Worker | `apps/api/src/worker.ts` | `ee/api/src/worker.ts` |
| Web app | `apps/web` (`pnpm --filter @carraway/web build`) | `ee/web` (`pnpm --filter @carraway/ee-web build`) |
| Image | `docker build --build-arg VARIANTE=kern .` | `docker build --build-arg VARIANTE=voll .` (private repository only) |

The public Compose stack pulls the release's core image. A local source build additionally uses `deploy/docker-compose.build.yml`. **The full build is exclusive to Rehlytics managed hosting.**
It is built from the private repository and distributed only through a private registry.

- The public repository excludes `ee/`. Building with `VARIANTE=voll` fails in the `Dockerfile`, and the `dev:voll` scripts cannot find the required packages.
- The core entry points (`starteServer()`, `starteWorker()`, `apps/web/src/main.tsx`) pass no extensions. Environment variables and dynamic imports cannot load them at runtime. Core bundles contain no `ee/` code and the import rule enforces this.

## Database schema

Tables used only by extensions (`werte_schluessel`, `excel_uebernahme`, `investor_benutzer`, `investor_zugang`, `auslesung`, `fonds_offenlegung` and ESG data points stored as metrics) remain in the shared `packages/db` schema. Migrations remain a single linear sequence, while the code is separate.

Separate migration sequences would need a second journal, a fixed order between sequences and cross-schema references. Investor access depends on users and organisations, and extractions depend on documents. Moving between core and full would then need a migration instead of a different image. Tables stay empty in core unless an extension populates them. Where the core reads them, it follows the shared schema rules. It recognises investor users and denies them internal routes (403 `portal_only`). A value key (`cww_`) cannot open any route outside `/values/`.

## Checks

- **Import rule** (`eslint.config.mjs`). Any import from `ee/` in `apps/`, `packages/` or `scripts/` is an error, including package imports (`@carraway/ee-*`, `@carraway/excel-addin`), relative paths and dynamic imports (`import(…)`). `scripts/ci/importregel.mjs` verifies the rule with deliberate violations.
- **Core-only** (CI job `kern-allein`). `scripts/ci/kern-kopie.sh` makes and installs a copy without `ee/`. It runs lint, type checks, builds, the web bundle budget and web app tests, and selected API tests. The corresponding local commands are:

  ```sh
  bash scripts/ci/kern-kopie.sh /tmp/kern-kopie
  cd /tmp/kern-kopie && pnpm typecheck && pnpm build && pnpm --filter @carraway/web test
  ```

- **Full.** Regular CI includes type checks, builds, the bundle budget (`node scripts/ci/bundle-budget.mjs --voll`) and `ee/` tests.
- Both builds test the full permission table in `apps/api/src/__tests__/rechte.test.ts` (core) and `ee/api/src/__tests__/rechte-voll.test.ts` (full).

### Frontend secret check

On code changes, CI scans the existing `apps/web/dist` and `ee/web/dist` outputs. These cover the internal application, public requests and, in Full, the LP portal and Excel add-in. After a local build, run `node scripts/ci/frontend-geheimnisse.mjs --kern` or `node scripts/ci/frontend-geheimnisse.mjs --voll` from the repository root.

The check looks for secret patterns, secret variable names from the deployment example and API configuration, and source maps in the build. It also checks browser source for `import.meta.env` and `process.env` access outside tests. Both source and build reject `VITE_` and `NEXT_PUBLIC_` variables by default. For intentionally public variables, add an exact `name` and a nonempty `grund` (reason) to `scripts/ci/frontend-geheimnisse-ausnahmen.json`. Findings report the file and pattern without printing matched values.

## Public repository

Each release publishes the core as **one snapshot commit** (“Release vX.Y.Z”) in a public repository, without history or `ee/`. The full hosting image is still built only from the private repository.

- **The allowlist controls exports** (`scripts/oss/erlaubt.txt`). Hard exclusions (`scripts/oss/ausgeschlossen.txt`) cover `ee/`, internal plans and working documents, tools for customer data and private CI. Directory entries such as `apps/`, `packages/` and `docs/` include new files automatically. Add private documents in these directories to the exclusions before export.
- **Harmless references to `ee/` stay in the core.** These include `ee/*` in `pnpm-workspace.yaml`, the import rule in `eslint.config.mjs`, the `VARIANTE` switch in the `Dockerfile` (a public build with `voll` fails with an explicit error), and this page. They describe the managed hosting build. The export omits `dev:voll` and extension-only pages such as `docs/excel.md` and the internal AI extraction guide.
- **Lockfile.** `pnpm-lock.yaml` is exported unchanged. `pnpm install --frozen-lockfile` succeeds without `ee/` because pnpm skips missing workspace entries and core needs no other version. The export rehearsal and the core-only CI job verify this.
- **Shared export and CI selection.** `scripts/ci/kern-kopie.sh` (core-only CI job) selects the same files as the export (`node scripts/oss/export.ts --kopie <directory>`). It checks the exact file set that would be published.
- `docs/releases.md` in the private repository describes the release procedure, export checks and how to bring back contributions from the public repository.
