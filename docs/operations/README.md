# Operations: backup, restore, key rotation and upgrades

Runbook for the Compose stack in `deploy/`. See the [self-hosting guide](../../deploy/README.en.md) for installation, proxy and role details. Run commands from `deploy/` unless stated otherwise.

See [Move an existing installation to the self-hosted core](self-hosting-handover.md) for the cutover procedure, key transfer and verification.

## Recover an administrator invitation

1. In the full build, sign in at `/operator` and open **Invitations**. Enter the first administrator’s name and address, then choose **Send invitation**. **Copy** the link shown next to the form and give it to the intended recipient through a confidential channel. With SMTP configured, the same link is queued for email. Without SMTP, use the link directly.
2. If the email does not arrive, select **Refresh list** under **Open invitations**. **Queued** includes automatic retries. **Failed** shows the final error code. Correct the transport problem and choose **Resend** to email the link to the invited person. **New link** is available only for the first administrator’s invitation. Either action invalidates earlier password links. Even if an older email arrives later, use the newest link.
3. The recipient opens the link and sets a password within 72 hours. The portal cannot retrieve a previously issued link. Both audit logs record each disclosure as `administrator_invite_link_shown` with the account ID. Keep the link out of tickets and logs.
4. Further administrator requests await confirmation under **Administration → Administrator invitations**. If nobody can confirm a request, recover the first account’s invitation. **Delete request** removes an unnecessary pending request and records the deletion. Confirmable requests remain available for tenant review.

## Eine Administrator-Einladung wiederherstellen

1. Im Vollbuild unter `/operator` anmelden und **Einladungen** öffnen. Name und E-Mail-Adresse des ersten Administrators eingeben und **Einladung senden** wählen. Den Link am Formular mit **Kopieren** übernehmen und über einen vertraulichen Kanal an die eingeladene Person weitergeben. Bei eingerichtetem SMTP steht derselbe Link in der E-Mail. Ohne SMTP erfolgt die Übergabe direkt.
2. Fehlt die E-Mail, unter **Offene Einladungen** die **Liste aktualisieren**. **Wartend** umfasst automatische Wiederholungen. Bei **Fehlgeschlagen** erscheint der endgültige Fehlercode. Nach Behebung des Versandfehlers **Erneut senden** wählen, um der eingeladenen Person den Link per E-Mail zu schicken. **Neuer Link** steht nur für die Ersteinladung zur Verfügung. Beide Aktionen machen frühere Passwortlinks ungültig. Auch bei verspäteter Zustellung gilt der neueste Link.
3. Die eingeladene Person öffnet den Link und legt innerhalb von 72 Stunden ihr Passwort fest. Ein ausgegebener Link lässt sich im Portal nicht erneut abrufen. Betreiberereignisse und Änderungsprotokoll vermerken jede Ausgabe als `administrator_invite_link_shown` mit der Benutzer-ID. Der Link gehört weder in Tickets noch in Protokolle.
4. Weitere Anfragen warten unter **Verwaltung → Administrator-Einladungen** auf Bestätigung. Wenn niemand bestätigen kann, zuerst die Einladung zum ersten Konto erneuern. **Anfrage löschen** entfernt eine überflüssige wartende Anfrage und vermerkt die Löschung. Bestätigbare Anfragen verbleiben zur Entscheidung in der Mandantenverwaltung.

## Outgoing mail channels

1. Set the installation encryption key (`SECRET_KEY` in Compose) for the API and worker. Configure operator SMTP and its sender through deployment settings or **Operator portal → Mail**. Restart the API and worker after changing operator startup settings.
2. As a global tenant administrator, open **Administration → Sign-in and email**. Enter the SMTP host, port, TLS mode, credentials, sender address and optional display name. Save and send a test to your own address. The worker uses saved settings for its next delivery. Both From and Reply-To use the channel's sender. A blank password retains the saved password for the same server, port, TLS mode and username. Changing these requires re-entering the credentials.
3. Use STARTTLS or implicit TLS in production. Tenant SMTP targets normally require public addresses. To allow a trusted relay on a private network, set `MAIL_MANDANT_PRIVATES_RELAY` in the deployment to its exact `host:port` and restart the worker. For a timeout, check DNS, port and firewall. For a rejected login, re-enter credentials. For an envelope rejection, check the provider's allowed sender and the recipient address.
4. Under **Operator portal → Mail**, check pending and failed jobs for each channel. Preview a notice in the intended language before sending it to this installation’s active administrators. The history records the subject, time and number queued. The hourly limit defaults to 200 per channel, with a maximum of 50 per recipient domain and channel. Excess jobs remain queued. Failure counts reflect final delivery errors observed by the worker.

Set `METRIC_REQUEST_REMINDERS=0` in the Compose environment and recreate the worker to disable automatic overdue reminders. A reminder for an active link refers the recipient to the original email. For an expired link the worker sends a fresh one. A manually renewed link is shared independently of the mail reminder flow.


Migration `0115` keeps existing SMTP settings and encrypted outbox messages. It assigns existing password resets and identifiable operator invitations to the operator channel and other jobs to the tenant channel. In the core, deployment SMTP can carry tenant notifications until the tenant saves a server. In managed hosting this fallback is off by default. To continue an existing shared transport deliberately, enable `MAIL_MANDANT_RUECKFALL=1` before upgrading or configure tenant SMTP before resuming the worker. Tenant-created user invitations require a dedicated tenant server. Without one, administrators can hand over the new account's one-time link confidentially. Password resets go only to active human accounts and use the operator channel until the tenant configures SMTP.

## Mailkanäle

1. Den Installationsschlüssel (`SECRET_KEY` in Compose) für API und Worker setzen. SMTP-Zugang und Absender des Betreibers im Deployment oder unter **Betreiberportal → Mail** einrichten. Nach geänderten Startwerten API und Worker neu starten.
2. Als Verwalter unter **Verwaltung → Anmeldung und Mail** Server, Port, TLS, Zugangsdaten, Absender und optionalen Anzeigenamen eintragen. Speichern und eine Testmail an die eigene Adresse senden. Die Einstellungen gelten beim nächsten Versand. Absender und Antwortadresse stammen aus dem jeweiligen Kanal. Ein leeres Passwortfeld behält das gespeicherte Passwort bei, solange Server, Port, TLS und Benutzer gleich bleiben. Nach einem Wechsel dieser Angaben das Passwort erneut eingeben.
3. Im Echtbetrieb STARTTLS oder direktes TLS verwenden. Der Mandantenserver muss normalerweise öffentlich erreichbar sein. Für ein vertrauenswürdiges privates Relay im Deployment genau dessen `host:port` in `MAIL_MANDANT_PRIVATES_RELAY` eintragen und den Worker neu starten. Bei Zeitüberschreitung DNS, Port und Firewall prüfen. Bei abgelehnter Anmeldung Zugangsdaten neu eingeben. Bei abgelehnter Adresse den freigegebenen Absender und die Empfängeradresse prüfen.
4. Unter **Betreiberportal → Mail** stehen wartende und endgültig fehlgeschlagene Aufträge je Kanal. Bei einer Mitteilung die gewünschte Sprache wählen, die Vorschau prüfen und an die aktiven Administratoren dieser Installation senden. Das Protokoll hält Betreff, Zeitpunkt und Anzahl eingereihter Empfänger fest. Pro Kanal gelten standardmäßig 200 Versandversuche pro Stunde, davon höchstens 50 je Empfängerdomäne. Weitere Aufträge warten im Ausgangskorb. Die Fehlerzahl umfasst vom Worker festgestellte endgültige Versandfehler.

Migration `0115` erhält die bestehenden SMTP-Werte und verschlüsselten Nachrichten. Bisherige Passwort-Resets und erkennbare Betreiber-Einladungen werden dem Betreiberkanal zugeordnet, die übrigen Aufträge dem Mandantenkanal. Im Kern kann die Deployment-Konfiguration den Mandantenversand bis zur Einrichtung übernehmen. Im Managed Hosting ist der Rückfall standardmäßig aus. Wer dort einen bisherigen gemeinsamen Transport weiterverwenden möchte, setzt vor dem Upgrade bewusst `MAIL_MANDANT_RUECKFALL=1` oder richtet vor dem Wiederanlauf des Workers Mandanten-SMTP ein. Benutzer-Einladungen des Mandanten benötigen einen eigenen Server. Ohne ihn kann der Verwalter den einmaligen Link eines neuen Kontos vertraulich weitergeben. Passwort-Resets gehen nur an aktive persönliche Konten und nutzen den Betreiberkanal bis zur Einrichtung des eigenen Servers.

## What makes up an installation

| Component | Location | Included in the backup |
|---|---|---|
| Database (`public` and `drizzle` schemas) | Postgres | Yes, `datenbank.dump.age` |
| File storage: documents, reports, per-investor report versions, notices, vouchers, posting exports, regulatory reporting files | Volume `speicher` (`/daten/speicher`) | Yes, `speicher.tar.gz.age` |
| Job queue (`pgboss`) | Postgres | No. Jobs are transient, and metric snapshots can be recalculated. |
| `.env` with `SECRET_KEY`, `BETTER_AUTH_SECRET` and database passwords | Server | No. Store these separately from the backup. |
| Proxy configuration and certificates | Server | No |

Without the matching `SECRET_KEY`, saved mailbox credentials and SMTP outbox contents are unreadable. Without `BETTER_AUTH_SECRET`, second factors are invalid. Keep both secrets in a separate password manager or vault for as long as you retain the backups that depend on them.

## Backup

Install [age](https://age-encryption.org/) 1.1 or later on the backup and restore hosts, including the host that runs Docker Compose. The scripts use the host tools `age` and `age-keygen`. On a trusted machine, generate an identity and derive its public recipient.

```bash
umask 077
age-keygen -o backup.agekey
age-keygen -y backup.agekey
```

Set `BACKUP_AGE_RECIPIENT` to the public `age1…` value in the environment of the backup job. Keep the private identity in two secure locations separate from the backup and the source server. **Losing the private identity makes all backups encrypted for that recipient unrecoverable.** Keep the matching `.env` values, including `SECRET_KEY`, any needed `SECRET_KEY_PREVIOUS`, `BETTER_AUTH_SECRET` and database passwords, in protected storage separate from the archives.

```bash
export BACKUP_AGE_RECIPIENT="<public age recipient>"
BACKUP_DIR=/mnt/backup ./sicherung.sh
```

The script pipes the database dump and file archive through age before writing them. The dump uses the custom format and excludes the `pgboss` queue. `SHA256SUMS` covers the encrypted files and `INFO.txt`, which records the database and archive timestamps in plaintext. Missing or invalid recipients abort the backup. For local development or tests, setting `BACKUP_ENCRYPTION=off` writes plaintext and emits a warning.

**Order and consistency.** Files are immutable and are written before their referring database rows. Every row in the dump therefore has its file in the later archive. The archive may contain extra files created between the two steps, which is harmless. Reversing the order could leave rows pointing to files missing from the archive. One exception occurs if the retention job removes an expired document file between the steps. The row in the dump still says deleted and the file is absent. The first retention run after restoration marks it permanently deleted, since its retention period had already elapsed.

For scheduling, retention (`BACKUP_RETENTION_DAYS`, default 30) and storage location, see [Backup and restore](../../deploy/README.en.md#backup-and-restore). Keep backups on separate media at another location. Take an additional backup before each upgrade involving a migration.

## Restore

```bash
BACKUP_AGE_IDENTITY=/secure/backup.agekey ./wiederherstellung.sh /mnt/backup/BACKUP-DIRECTORY
```

The script verifies checksums and reads both decrypted streams before changing the destination. It also reads older unencrypted backups and prints a warning. In Compose mode it stops `carraway` and `carraway-worker`, recreates the database with the same roles and privileges, restores the dump, empties file storage and restores the archive, then starts `carraway` and `carraway-worker`. It overwrites the current installation and prompts for confirmation. `--ja` skips the prompt. Startup migrations have no effect when the schema is already current.

Then verify the following.

1. Run `curl -s http://127.0.0.1:8787/api/v1/health` and check Administration → Operations. The database should be reachable, migrations applied, file storage writable and the worker reporting a heartbeat within a few seconds.
2. Sign in with a second factor.
3. Check files against the database. Every row referring to a file must have that file, and its SHA-256 must match.

   ```bash
   DATABASE_URL=postgres://… SPEICHER_VERZEICHNIS=/pfad/zur/dateiablage pnpm ops:dateien-pruefen
   ```

   The repository script is read-only and covers all file types. For Compose, set `SPEICHER_VERZEICHNIS` to the host's `speicher` volume mount point and `DATABASE_URL` to a read connection to the database.

**Practise restoring** once a quarter and after major changes. Use the [drill protocols](recovery-drills.md) to record the recovery time and data-loss window. Restore to an empty test stack with a separate `COMPOSE_PROJECT_NAME` and run all three checks. `pnpm ops:sicherung-test` also checks the procedure on every revision of `main` in CI. It dumps and restores to a fresh database, compares the row counts and checksums of all tables and verifies the SHA-256 of one file of **each** type after extraction. It also verifies that a corrupt file is detected. The test fails if a new file column lacks an entry in `scripts/ops/dateiablage.ts`.

## Key rotation

### Backup identity

Generate a new identity, store both secure copies, and set its public recipient on the backup host. Make a new backup and verify a restore before relying on the new key. Record which identity protects each backup generation. Retain the previous identity until every backup that requires it has expired or been replaced by a verified copy encrypted for the new recipient.

### `SECRET_KEY` (stored credentials)

1. Generate a new key with `openssl rand -base64 32`.
2. In `.env`, move the previous key to `SECRET_KEY_PREVIOUS` (separate multiple keys with commas) and set the new key as
   `SECRET_KEY`. Run `docker compose up -d carraway carraway-worker`. New encryption uses the new key and existing values remain readable.
3. Run `docker compose exec carraway-worker node dist/geheimnis-rotieren.js` to re-encrypt all values. The output counts newly encrypted, already current and unreadable values. The script exits with an error if any value is unreadable and leaves those values alone.
4. If every value is readable, retain the old key until **even the oldest retained backups** are no longer needed. Backups from before rotation contain values only the old key can decrypt. Restoring them requires `SECRET_KEY_PREVIOUS` or another rotation after restoration.
5. Keep the key in separate storage. See [Mail and calendar](../security/mail-and-calendar.md).

### `BETTER_AUTH_SECRET`

Changing this secret invalidates existing session cookies. It also makes stored second factors unreadable until they are re-encrypted with the new secret or set up again. The [handover procedure](self-hosting-handover.md#export-restore-and-sign-in) describes offline re-encryption on a restored database. Passwords remain valid because they are hashed.

### Database passwords

Back up first. Update `DB_APP_PASSWORD` and `DB_OWNER_PASSWORD` in `.env` and update the Postgres roles (`ALTER ROLE … PASSWORD …` as an admin). Then run `docker compose up -d`.

## Verify the release image

Sign in with the GitHub CLI and replace `X.Y.Z` with the version you intend to run. The first command verifies the build provenance of the image index. The second verifies the signed SPDX software bills of materials (SBOMs) for that index.

```bash
gh attestation verify oci://ghcr.io/carraway-app/carraway:X.Y.Z --repo carraway-app/carraway
gh attestation verify oci://ghcr.io/carraway-app/carraway:X.Y.Z --repo carraway-app/carraway \
  --predicate-type https://spdx.dev/Document/v2.3
```

Download `carraway-linux-amd64.spdx.json` or `carraway-linux-arm64.spdx.json` from the corresponding GitHub Release. To compare the file with the signed SBOM, add `--format json` to the second command and compare the file's JSON with the matching `verificationResult.statement.predicate`.

## Upgrade with migrations

Migrations run **forward only**.

Check the platform of both the upgrade and rollback images when moving an installation to another architecture. Core images from
`0.8.1` onward support `linux/amd64` and `linux/arm64` under the same version tag. Images tagged `0.6.0` or earlier are available
for `linux/amd64` only. No image was published for `0.8.0`.
The release branch tests publication in a local registry. The public version tag triggers publication to GHCR.
Before upgrading, confirm that the target version is available and includes your platform with
`docker buildx imagetools inspect ghcr.io/carraway-app/carraway:VERSION`.

1. Back up with `./sicherung.sh`. Record the installed version by image tag or digest so you can restore it.
2. When switching from the old service names for the first time, stop the stack with `docker compose down` before changing versions and keep the volumes. Update under the same project name with `git pull --ff-only && docker compose pull && docker compose up -d`. For a local source build, add the build override file from the installation guide. `carraway-migrate` sets up and migrates the database; `carraway` and `carraway-worker` start only after it succeeds.
   The stack builds the core (see [Open core](../open-core.md)). Deployments with extensions on Rehlytics managed hosting pull the full image from a private registry (`CARRAWAY_IMAGE`). Set `CARRAWAY_ENVIRONMENT` in `.env`. Existing installations can keep using `CARRAWAY_UMGEBUNG` as a fallback.
3. Check `docker compose ps`, `curl -s http://127.0.0.1:8787/api/v1/health` and Administration → Operations.

If `postgres` or `carraway-migrate` exits because a required setting is missing, `docker compose logs postgres carraway-migrate` shows which variable to set in `.env`.

**Version check.** At startup, the API and worker check that the database has exactly the migrations the code knows about. On a mismatch, they exit with a line such as `api startet nicht: Migrationsstand passt nicht zum Code` or its `worker …` equivalent, and give the reason.

- *The database lacks migrations known to the code.* The migration has not run. Run `docker compose run --rm carraway-migrate` or `pnpm db:migrate`, then start the services.
- *The database contains migrations unknown to the code.* The image is older than the database. Follow the recovery steps below.

In development and CI, `pnpm migrationen:pruefen` checks that journal timestamps are strictly increasing and numbers have no gaps or duplicates. Drizzle would otherwise silently skip a branch migration whose timestamp predates one already applied.

### Restore the previous release

- There are no down migrations. Startup rejects an older image against a newer database.
- **To revert an upgrade, restore the pre-upgrade backup and start the previous image.** This loses writes made since that backup. Rehearse the upgrade in a test environment first if the installation is busy.
- Fix a problem in the new release by building a corrected image and upgrading as above.
- Leave `drizzle.__drizzle_migrations` to the migration tooling. The startup check compares its contents with the files in the image.

## Routine status checks

Administration → Operations (global admins only) shows the database, migration status, worker heartbeat age, backlogs (metric snapshots, outgoing mail, AI extraction and register monitoring), file storage writability, SMTP and the AI provider. The backlogs and heartbeat age also appear in `/metriken` (`carraway_rueckstand_*`, `carraway_worker_herzschlag_alter_sekunden`) for alerting. As a guide, a heartbeat older than 30 seconds indicates a worker outage, and a backlog older than five minutes is worth investigating.

## Image and OCR verification (arm64, Docker 29, separate Compose project)

All roles use **one** image (API with the web app, worker, migration). The command selects the role. These measurements are from a local ARM64 source build with `docker build -t carraway:lokal .`, including OCR.

| Component | Size in the image |
|---|---|
| Alpine 3.24 with `libstdc++` | 18 MB |
| Node binary | 128 MB |
| Runtime modules (Typst 48 MB, `tesseract.js-core` 44 MB, `@napi-rs/canvas` 25 MB, German and English language data 22 MB) | 149 MB |
| API and worker bundles (`dist`), web app (`web`), migrations (`drizzle`) | 29 MB, 4 MB, 11 MB |
| Total layers | About 340 MB unpacked and about 140 MB as a compressed archive (`docker save \| gzip`) |

The language data comes from the exact pinned npm packages `@tesseract.js-data/deu` and `eng` (checksums in `deploy/laufzeit/package-lock.json`, installed with `npm ci`). The worker fetches no language data at runtime and runs with `read_only`, with write access only to `/tmp`. Set `OCR=lokal` in `.env` to enable OCR. See [Document retention and local text recognition](../security/document-processing.md) for processing and limits.

The check used a running stack with migrations, demo data and a fictional scanned PDF with no text layer. To repeat it, run `node scripts/ops/ocr-image-pruefen.mjs --pdf <scan.pdf> --basis http://127.0.0.1:<Port>`. It signs in as the demo admin, uploads the file and waits for recognised text.

- From upload to recognised text and a search result: 3.2 s.
- The result had source `ocr` and mean confidence 95. OCR recognised the full sample text “Rechnung 4711 vom 3. Maerz 2026 Gesamtbetrag 1234 Euro netto Zahlbar innerhalb von 14 Tagen”, and document search returned it.
- Worker memory after OCR was below 100 MiB (3 GiB ceiling, see `WORKER_SPEICHER`).
- `/api/v1/health` reported the database reachable and a worker heartbeat after 2 s.

## Backup and restore verification with Docker Compose

The earlier run below used the legacy unencrypted format and exercised `sicherung.sh` and `wiederherstellung.sh` against a real Compose stack with a separate `COMPOSE_PROJECT_NAME`, separate volumes and fictional demo data. The run ended with `docker compose down -v`.

1. Start the stack and load demo data (`pnpm db:seed` with the stack's `BETTER_AUTH_SECRET` so the demo accounts' second factors can be decrypted). Publish the test stack's database port locally only. Create a file of each type (`tsx scripts/ops/compose-sicherung-probe.ts anlegen <Adresse> <Verzeichnis>`, then copy to file storage with `tar`. On macOS, use `COPYFILE_DISABLE=1 tar -cf -` for the fixture stream).
2. Stop `carraway` and `carraway-worker` because the worker recalculates metrics and changes tables. Capture the database state
   (`… compose-sicherung-probe.ts abbild <Adresse> vorher.json`, row count and checksum per table, columns, triggers and migrations) and list SHA-256 checksums for every stored file (`find /daten/speicher -type f | sort | xargs sha256sum` in the container).
3. Set `BACKUP_AGE_RECIPIENT` and run `./sicherung.sh`, then `docker compose down -v` (removes the database and file storage), `docker compose up -d` (empty stack) and `BACKUP_AGE_IDENTITY=/secure/backup.agekey ./wiederherstellung.sh <Sicherung> --ja`.
4. Stop the services again, capture and compare the database state (`… compose-sicherung-probe.ts vergleichen vorher.json nachher.json`), compare the file list and run `pnpm ops:dateien-pruefen` against a copy of file storage. Restart `carraway` and `carraway-worker` and run `node scripts/ops/betrieb-status-pruefen.mjs --basis http://127.0.0.1:<Port>`.

Results (Docker 29, arm64, Postgres 18):

| Step | Result |
|---|---|
| State before backup | 114 tables, 3,474 rows, 38 triggers, 50 migrations, 31 files (264 KiB) across all seven file types, 18 MB database |
| Backup | About 1 s. `datenbank.dump` was 574 KiB and `speicher.tar.gz` 64 KiB. Both file backup paths worked, with the API stopped and running. |
| Start an empty stack after `down -v` | 7 s until all services were running |
| Restore | 8 s including the API and worker restart |
| Row count and checksum for each table, columns, triggers and migrations | Identical (114 tables) |
| SHA-256 of all 31 files | Identical. `ops:dateien-pruefen` reported a match for each type (3 documents and 1 of each of the other six types). |
| Application after restore | `/health` ok, `/operations/status` overall status “ok” (50 of 50 migrations, worker heartbeat and writable storage), sign-in with a second factor and OCR of a new scan working |

The scripts ran without changes. On Docker Desktop (macOS, Windows), `SPEICHER_VERZEICHNIS` for `ops:dateien-pruefen` must point to a local copy because the volume mount point is inaccessible from the host. Copy file storage first with
`docker compose run --rm --no-deps -T --entrypoint tar carraway -cf - -C /daten/speicher . | tar -x -C <Verzeichnis>`. If an override file publishes the database port, pass it to `wiederherstellung.sh` as well. Otherwise `up -d` recreates the database service without the published port and keeps the data.
