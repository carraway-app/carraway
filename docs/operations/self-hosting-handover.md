# Move an existing installation to the self-hosted core

Use the standard backup to restore an existing installation into a separate deployment of the public core. Keep the full export ZIP as a portable copy of the data and the approved reports it contains. The ZIP has no restore procedure. Record rehearsal results in the [hosting-exit protocol](recovery-drills.md#hosting-exit-protocol-template).

## Before the switch

- Choose a core release that supports the source database's migration history. Start with the matching release wherever possible. Use a compatible PostgreSQL major version and a core image for the target architecture. Record the source image and keep the source backup until the cutover is accepted.
- Create an isolated destination with its own Compose project, Postgres instance, storage volume, application origin, port and database passwords. With the Compose restore script, keep the same logical `DB_NAME` and role names on the separate Postgres instance. PostgreSQL records owners and grants by role name in the dump.
- Give the target a fresh `BETTER_AUTH_SECRET`. Securely obtain the source authentication secret to re-encrypt the existing second factors at the destination. Keep the database and these secrets in separate protected locations. Arrange a password sign-in with a second factor for at least one global administrator before leaving any extension that supplies sign-in.
- Plan access to the target database for an authorized operator and install the dependencies of the matching source checkout with `pnpm install --frozen-lockfile`. Restrict database access to a private connection, such as a temporary loopback port or tunnel.
- Quiesce changes at the source for the final export and backup. Block user writes, pause background services that change data, and keep inbound and outbound integrations paused through validation. Use the recorded cutover time as the knowledge timestamp in before-and-after calculations.

## Export, restore and sign in

1. In the source, as a global administrator, download the full export from **Administration → Export and API**. Check the ZIP and retain its `manifest.json`. Then run the backup on the source. It encrypts the PostgreSQL dump and file archive with age and adds checksums. Install age 1.1 or later on both hosts and configure the public recipient on the source. Keep the matching private identity in two separate secure locations. Transfer it to the authorized operator separately from the backup. Transfer the entire backup directory securely to the destination.

   ```bash
   export BACKUP_AGE_RECIPIENT="<public age recipient>"
   BACKUP_DIR=/secure/backup ./sicherung.sh --env-datei /secure/source.env
   ```

2. In the destination release's `deploy/` directory, start only its PostgreSQL service. Restore into that dedicated stack. The restore script checks the archive, recreates the destination database and file volume contents, and starts the core and worker after migration. Confirm the displayed destination before proceeding. Keep the application private during validation.

   ```bash
   docker compose --env-file /secure/target.env up -d --wait postgres
   BACKUP_AGE_IDENTITY=/secure/backup.agekey ./wiederherstellung.sh /secure/backup/BACKUP-DIRECTORY --env-datei /secure/target.env
   docker compose --env-file /secure/target.env ps -a
   ```

3. If the authentication secret changes, stop the destination API and worker and run the following command from the root of the matching checkout. Supply `HANDOVER_DATABASE_URL` for the **restored database only**, with permission to read and update `zwei_faktor`, and supply `SOURCE_BETTER_AUTH_SECRET` and the destination's `BETTER_AUTH_SECRET` through your secret store. The command rewrites TOTP secrets and recovery codes in one transaction. If either value cannot be decrypted, the transaction rolls back. This handles the standard single-secret configuration. If the source uses versioned Better Auth keys, arrange a key migration for that configuration before cutover.

   ```bash
   # From deploy/
   docker compose --env-file /secure/target.env stop carraway carraway-worker
   cd ..
   pnpm --filter @carraway/api exec tsx scripts/uebergabe-anmeldung.ts
   # After clearing the source secret from the process environment, from deploy/
   cd deploy
   docker compose --env-file /secure/target.env up -d carraway carraway-worker
   ```

4. Verify the destination before routing users to it.

   - Check the health endpoint and **Administration → Operations** for a reachable database, current migrations, writable storage and a recent worker heartbeat.
   - Compare the fund list, holdings, and key figures at two fixed reporting dates using the same knowledge timestamp. Compare the cap table for an investment with share movements before the earlier date.
   - Compare active document counts and download checksums. Open approved PDFs and compare their SHA-256 digests and content. Use the [file storage check](README.md#restore) for every file referenced by the database, including files outside the document and report download routes.
   - Sign in with an existing password and its authenticator, and test a recovery code if agreed with the account holder. Verify user roles and arrange new sign-in for every user.
   - Check the relevant extension data on a read-only connection to the restored database. Record the results before accepting writes.

The repository checker, `node scripts/ops/uebergabe-pruefen.mjs`, compares both APIs and both databases while business writes are paused. It expects matching migration journals. It uses Node, the repository's PostgreSQL client, `unzip` and Poppler's `pdftotext`. Supply these variables through the environment.

| Variables | Values |
| --- | --- |
| `SOURCE_API_ORIGIN`, `TARGET_API_ORIGIN` | Each installation's origin |
| `SOURCE_DATABASE_URL`, `TARGET_DATABASE_URL` | Read access to the checked tables in `public` and the migration journal in `drizzle` |
| `HANDOVER_DATES`, `HANDOVER_AS_OF`, `HANDOVER_CAP_TABLE_INVESTMENT` | Comma-separated reporting dates, cutover timestamp with offset, investment UUID |
| `HANDOVER_EMAIL`, `HANDOVER_PASSWORD`, `HANDOVER_TOTP_SECRET` | Credentials and Base32 authenticator key of a dedicated global administrator present on both installations |
| `HANDOVER_EXPORT_ZIP` | Local path to the ZIP from the source |
| `HANDOVER_SOURCE_COOKIE` | Optional cookie header of a source session created before the backup, for the old-session check |

Run the checker from a trusted operator machine and clear credentials from its environment afterwards. For a dry run, seed an isolated `test` installation with synthetic data.

## Data and key boundaries

| Component | Treatment during the move |
| --- | --- |
| Database and file volume | The backup retains application rows, relationships, document bytes and approved reports. The ZIP carries selected CSV tables, document metadata and approved report files. Its manifest lists the included tables and checksums. |
| Extension data | The database retains extension records where present. Authorized database operators can query the restored tables or export them with PostgreSQL tooling. Extension-only screens, APIs and background processing are unavailable in the core. |
| Stored secrets | Transfer `SECRET_KEY` and any required `SECRET_KEY_PREVIOUS` values separately while their ciphertext is needed. The ring protects stored mailbox and provider credentials, queued mail, OAuth verifiers, webhook signing secrets and encrypted operator data. Core reads the stored secrets used by its features. Reconfigure integrations at the destination where appropriate. Treat hosting-wide credentials and the operator's private signing key as deployment credentials and leave them with the original operator. |
| Authentication | The restore retains accounts, roles and password hashes. A fresh authentication secret invalidates old session cookies. Factor re-encryption preserves existing authenticators and recovery codes. Session rows may remain until expiry, and users sign in again. The ZIP omits password hashes, second-factor material and sessions. |
| Jobs and deployment | The backup excludes the transient `pgboss` queue. Derived metrics can be recalculated. Configure the target's routing, TLS and secrets separately. Review outstanding work and integration credentials before enabling delivery. |

### Extension records in the CSV export

| CSV table | Included fields |
| --- | --- |
| `vertragsfrist` | Confirmed contract deadlines: type, date, source document ID and page, company or investment, and reminder metadata. |
| `bericht_anforderung` | Report requests: investment, period, due date, status, recipient contact, reminder history and linked document metadata. |
| `ki_entwurf`, `deal_draft` | Approved drafts: identifiers, type, links to the fund, investment or deal, and approval metadata. |
| `fund_criteria`, `early_warning_rule` | Fund investment criteria and structured early-warning rules, including thresholds. |
| `bericht_ki_freigabe` | Existing approvals for a report to be used by an AI function, with the provider, region and model recorded as the recipient. |
| `vorgang_zuordnung` | Confirmed transaction assignments, as in earlier exports. |

Use `schema.json` for CSV columns and keys, and `manifest.json` for row counts and checksums. The deadline export omits quotations, labels and extraction IDs. The draft CSVs omit draft text, evidence, calculations and links to precursor drafts. Early-warning rule labels and report request extraction IDs also stay in the database.

Use the PostgreSQL dump for the complete records, including those omitted fields, drafts without current approval, extracted text and proposals, board proposals and resolutions, deal intake proposals, warning findings, the morning list, nightly runs, AI usage history and tariffs, and stored operator settings. Stored integration credentials and tokens belong to the protected backup. The file volume holds the source documents.

If validation fails, keep the source available as the rollback point and correct or repeat the restore. Once users have written to the destination, returning to the old copy requires reconciling those writes.
