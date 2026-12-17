# Recovery and hosting-exit drills

Run one recovery drill per deployment variant every quarter and after major changes. Run the hosting-exit drill annually and after changes to the deployment or export format. Use a representative synthetic dataset containing funds, holdings, documents, and approved reports. Store completed operating records in a protected location. Leave credentials, identities, and backup contents out of the records.

## Measure recovery

Record all times in UTC and use seconds or minutes consistently. Use the same clock for an entire drill.

| Measurement | Start | End |
|---|---|---|
| Recovery time | T0, the decision to restore | T1, successful health, worker, sign-in, and integrity checks |
| Data-loss window | TB, the start of the database snapshot recorded in `INFO.txt` | TA, the simulated outage |
| Hosting-exit duration | E0, the start of the final export after pausing writes | E1, acceptance of the destination |

Use `Database backup started (UTC)` as the conservative snapshot timestamp. Record the backup and transfer times separately. Any later data changes that are missing from the recovered copy belong in the record. A representative operating measurement includes provisioning, retrieval from separate storage, and checks at the destination.

## Recovery protocol template

| Field | Record |
|---|---|
| Date, quarter, operator, independent reviewer or verification sample | |
| Variant, source and fresh target (provider, region, machine, image digest, PostgreSQL version) | |
| Synthetic dataset size (database, tables, files and volume) | |
| Separate backup storage (provider, region, account or project, transfer completion, backup ID and ciphertext sizes) | |
| Daily schedule, agreed retention, lifecycle and deletion evidence | |
| Monitoring recipient, simulated failure and missed-heartbeat alerts, recovery confirmation | |
| Secret versions and separate key custody verified, without recording secret values | |
| TA, TB, T0, T1, recovery time and data-loss window | |
| Decision (pass or fail), remaining work, owner and due date | |
| Cleanup of target and temporary copies (date, verified by) | |
| Managed instance technical acceptance (operator, date, next scheduled drill) | |

| Operator checklist | Start, finish, duration | Result, error or evidence |
|---|---|---|
| Retrieve the backup and the key separately. Verify access to the matching application secrets from protected storage. | | |
| Provision a fresh destination with the same image and separate database and file volumes. Record T0 before provisioning. | | |
| Transfer the backup and start PostgreSQL. Run `wiederherstellung.sh` with the protected age identity. Record the checksum checks. | | |
| Check the health endpoint, migrations, worker heartbeat and writable storage. Sign in with a second factor. | | |
| Compare database rows and file SHA-256 values. Run `pnpm ops:dateien-pruefen` and open a sample document or report. Record T1 when the checks pass. | | |
| Record any discrepancies, arrange the verification or review, and remove drill data from temporary storage. | | |

For managed installation acceptance, also follow the [external backup runbook](external-backups.md#restore-and-accept-the-installation).

See the [backup and recovery runbook](README.md#backup) for commands, and its [Compose verification section](README.md#backup-and-restore-verification-with-docker-compose) for the database and file comparisons.

## Hosting-exit protocol template

| Field | Record |
|---|---|
| Date, operator, reviewer or receiving operator | |
| Source and fresh destination (provider, region, distinct host, variant and image digest) | |
| Dataset size, cutover timestamp, comparison dates and sample investment | |
| Export ZIP and manifest, backup ID, transfer destination | |
| E0, E1, total duration, time spent provisioning, transferring, restoring and checking | |
| Decision (pass or fail), discrepancies, extension data available only through the database, follow-up owner and due date | |
| Cleanup of drill stacks and transferred copies (date, verified by) | |

| Operator checklist | Start, finish, duration | Result, error or evidence |
|---|---|---|
| Pause writes and integrations on the source. Record E0 and the cutover timestamp. Download the full export as a global administrator and verify its ZIP and manifest. | | |
| Transfer the encrypted backup to the separate host. Retrieve the private age identity and application secrets through separate protected storage. | | |
| Restore the database and files. If moving to a fresh authentication secret, re-encrypt second factors on the destination. | | |
| Verify the same fund and investment data, agreed reporting dates, sample cap table, documents and approved PDFs. Verify the destination sign-in and file storage. | | |
| Check the required extension records with read-only database access. Record receiving-side acceptance and E1. Remove drill resources after sign-off. | | |

Follow the [self-hosting handover guide](self-hosting-handover.md) for the export, restore, sign-in, and verification commands. The ZIP is the portable export. The encrypted backup is the input for the restore.

Use completed operating measurements as evidence when updating contractual and public recovery figures. Record the specific deployment variant and date that each figure represents.

## Local recovery record, 2026-12-01

Codex executed the drill with synthetic data on one arm64 host with Docker 29.8.2, Compose 5.6.0, PostgreSQL 18 and age 1.3.2. Each source and destination used its own Compose project and volumes. The backups were moved out of the source staging directory into separate local storage. The checks below served as the verification sample. An independent operator review and an off-host run remain open.

| Check | Core → core | Full → full |
|---|---|---|
| Source and restored database | 193 tables, 5,360 rows, 65 triggers, 119 migrations | 197 tables, 5,363 rows, 66 triggers, 119 migrations |
| Recovered file storage | 7 files across all 7 file types | 7 files across all 7 file types |
| Ciphertext sizes (database, file storage) | 978,075 B, 1,372 B | 987,803 B, 1,676 B |
| Snapshot start TB (UTC) | 14:09:52 | 14:13:18 |
| Simulated outage TA and decision T0 (UTC) | 14:09:54 | 14:13:20 |
| Fresh PostgreSQL ready (UTC) | 14:10:00 | 14:13:25 |
| Restore script completed (UTC) | 14:10:08 | 14:13:29 |
| T1 after verification (UTC) | 14:10:18 | 14:13:38 |
| Recovery time T1 − T0 | 24 s | 18 s |
| Data-loss window TA − TB | 2 s | 2 s |
| Result | Pass | Pass |

Table row counts and checksums, columns, triggers and migration journals matched before sign-in. Every file passed the byte comparison and the database-to-storage SHA-256 check. The application returned a healthy status, the worker heartbeat was present, and password and second-factor sign-in worked on the restored stacks.

The first Core trial stopped during archive validation before restore. Repeating the fixture transfer on macOS with `COPYFILE_DISABLE=1 tar -cf -` resolved the error. The early Full trials exposed a demo setup flag that flips on the first migration after seeding. The recorded Full run completed operator setup and reran migrations after seeding before the source snapshot. The isolated source and restore stacks and their volumes were removed on the day of the drill.

The next operator exercise needs separate storage and a fresh host in the intended environment. The two-second window is a result of simulating the outage immediately after the local backup transfer. Use a representative interval between the last available off-host backup and the simulated outage when measuring the operating window.

## Local hosting-exit record, 2026-12-01

Codex restored a synthetic dataset from a Full source to a fresh Core project with separate database and file volumes on the same local host as the recovery drill. The receiving installation used a new authentication secret. Independent receiving-side review and the exercise on a different host remain open.

| Step | Time (UTC) | Result |
|---|---|---|
| Writes paused, E0 | 14:14:47 | A global administrator downloaded the full export. ZIP integrity and SHA-256 values for all 147 manifest entries passed. The export held 141 CSV tables, one document metadata row and one approved PDF. The separate backup supplied the original document file. |
| Encrypted backup available separately | 14:14:50 | The database and file volume were encrypted with age and checksum-verified at the destination. |
| Fresh Core target restore and checks begin | 14:15:08 | The measured wall time includes the preceding Full-to-Full recovery checks. |
| E1 after destination verification | 14:15:39 | 52 s from export to verification, including 31 s from starting the Core destination. Pass. |

The Core database retained all 197 tables and 5,361 rows from the source with matching checksums before rotating the authentication secret. SHA-256 matched for all seven files. The handover check matched eight fund overviews across two dates, ten cap table rows, the original document and the approved PDF. The PDF had identical extracted text. Nine stored second factors were re-encrypted. Password and TOTP sign-in passed on both installations. The destination reported a healthy database, current migrations, writable storage and a worker heartbeat.

Extension records were checked through the database. Their application features require the Full image. An earlier run stopped at the sign-in check because the local test invocation passed an empty demo account field. The recorded run supplied the demo credentials and all checks passed. The isolated test projects, their volumes and temporary copies were removed on the day of the drill.


## Local external backup record, 2026-12-16

The direct-mode exercise used PostgreSQL 17 in a dedicated local UTF-8 test cluster with separate source and fresh target databases and file directories. AWS CLI v2 uploaded the age-encrypted bundle to a local Moto S3 emulator. The target retrieved its copy using the S3 interface and a separately generated test identity. All application data and configuration were synthetic.

| Measurement | Result |
|---|---|
| Database snapshot start TB (UTC) | 07:26:15 |
| Verified external completion (UTC) | 07:26:16 |
| Simulated outage TA and decision T0 (UTC) | 07:26:18.346 |
| Recovery time T1 − T0 | 1.62 s including retrieval, creation of the target database, restore and verification |
| Data-loss window TA − TB | About 3.35 s with an outage simulated immediately after transfer |
| Bundle and configuration | 923,483 B. SHA-256 verified on read-back and retrieval. The recovered configuration matched the fixture. |
| Database and file comparisons | 208 tables and 4,126 rows with matching checksums, 75 triggers, 144 migrations. All eight file types matched their recorded SHA-256 values. |
| Alarm exercise | A local HTTP receiver got a success signal and six failure signals covering a monthly, disabled, missing or unscheduled timer, a failed job and an overdue snapshot. The test simulated systemd responses. |
| Retention exercise | The S3 emulator returned both lifecycle rules. An incorrect duration and enabled or suspended versioning failed verification. Explicit deletion of a synthetic object was confirmed by a subsequent 404. |
| Result | The local transfer, recovery and disturbance checks passed. |

The local timing covers an already running PostgreSQL server. Provider-driven lifecycle deletion, an actual host timer and delivery to the real alert recipient belong to each managed installation's acceptance. A separate application run can verify health, worker and sign-in as in the earlier Compose record.
