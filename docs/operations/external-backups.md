# External backups for managed installations

Before releasing an installation to production, record its technical acceptance in the [recovery protocol](recovery-drills.md#recovery-protocol-template). Use synthetic data for acceptance. Keep the completed record in protected operating documentation.

## Storage and access

Set up a dedicated private S3-compatible bucket in a separate account or project and a separate failure domain from the installation. Record the source and backup provider, account or project, region, responsible operator, alarm recipient and restore contact. Choose a permitted backup region. Use a fresh bucket with versioning and Object Lock off. Retain the objects in a storage class with immediate retrieval.

For Scaleway Object Storage, select the backup region in the console and use the matching regional endpoint and region for AWS CLI v2. For example, Paris uses `https://s3.fr-par.scw.cloud` and `fr-par`. Select a different region if the source is in Paris and the agreed regions allow it. Use a dedicated API principal and bucket policy for the instance prefix. [Scaleway CLI setup](https://www.scaleway.com/en/docs/object-storage/api-clients/cli-tools-and-clients/) · [Bucket versioning](https://www.scaleway.com/en/docs/object-storage/how-to/use-bucket-versioning/)

| Role | Access |
|---|---|
| Backup service | Read database, file storage and the deployment configuration archive. Put and read objects under the instance prefix, including abort of its incomplete multipart uploads. |
| Monitoring service | List the instance prefix and read object metadata. Reach the independent monitoring endpoint. |
| Storage administrator | Set and check the bucket lifecycle policy and verify timed deletion. Keep these credentials separate from the backup service. |
| Restore operator | List and read the instance prefix. Obtain the private age identity separately. |

Use a dedicated `age` recipient. Keep the private identity in two secure locations separate from the running stack, job and bucket. Retain identities for all recoverable backup generations. Put configuration needed to recreate the stack in a protected tar archive on the source host. Include the image digest, deployment and proxy settings, and the matching `.env` values or retrievable secret versions. Check `SECRET_KEY`, any required `SECRET_KEY_PREVIOUS`, `BETTER_AUTH_SECRET` and credentials needed for recovery. Keep the private backup identity, bucket credentials and alert URL in separate protected storage. Replace the configuration tar atomically after changes, including secret rotations.

## Schedule and transfer

The host needs Python 3.9 or later, AWS CLI v2, `age`, and the [existing backup prerequisites](../../deploy/README.en.md#backup-and-restore). Provide AWS credentials through an AWS CLI profile or the usual environment variables. Protect the service environment files. This is a sample configuration for the upload service.

```dotenv
BACKUP_S3_ENDPOINT=https://s3.fr-par.scw.cloud
BACKUP_S3_REGION=fr-par
BACKUP_S3_BUCKET=example-carraway-backup
BACKUP_S3_PREFIX=instance-01
BACKUP_AGE_RECIPIENT=<public-age-recipient>
BACKUP_CONFIG_FILE=/etc/carraway/recovery/instance-01.tar
```

Run `deploy/externe-sicherung.py sichern --env-file /etc/carraway/stacks/instance-01.env` on the Compose host. For a managed PostgreSQL service, use `sichern --direkt` with `DATABASE_URL_BACKUP` and `STORAGE_DIR` set. Use a PostgreSQL client at least as recent as the server. Give the backup service a consistent view of the existing file volume. If the deployment uses a separate host to run jobs, provide read access to that volume and use the same direct mode.

The job takes the database snapshot before archiving the files. It packages the two age archives, their checksums, timestamps and the configuration tar inside an age-encrypted bundle. The AWS CLI uploads the bundle over HTTPS. The job reads the complete object back and verifies its SHA-256 and length before posting a success marker. The reported snapshot time comes from the start of `pg_dump`. The transfer completion time comes from the success marker in S3. Allow temporary disk space for both local encrypted copies and bandwidth for the upload and read-back. The job removes both local copies when it exits normally or with an error.

Example systemd units for one installation per instance name. Save these under `/etc/systemd/system/`. Set the service users and absolute paths for the host. Compose mode requires access to the Docker socket. Treat that access as equivalent to host administration. Direct mode can use a dedicated account with read access to the source files and database.

```ini
# carraway-backup@.service
[Unit]
Description=External Carraway backup for %i
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=carraway-backup
EnvironmentFile=/etc/carraway/backup/%i.upload.env
ExecStart=/opt/carraway/deploy/externe-sicherung.py sichern --env-file /etc/carraway/stacks/%i.env
TimeoutStartSec=3h
UMask=0077
PrivateTmp=yes
```

```ini
# carraway-backup@.timer
[Unit]
Description=Daily Carraway backup for %i

[Timer]
OnCalendar=*-*-* 02:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
```

## Retention and deletion

As the storage administrator, set `BACKUP_REMOTE_RETENTION_DAYS` to the agreed positive number of days (default 30). Put the following two rules on the dedicated instance bucket. Substitute the instance prefix, including the trailing slash, and the retention period.

```json
{
  "Rules": [
    {"ID": "expire-backups", "Status": "Enabled", "Filter": {"Prefix": "instance-01/"}, "Expiration": {"Days": 30}},
    {"ID": "abort-incomplete", "Status": "Enabled", "Filter": {"Prefix": "instance-01/"}, "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 1}}
  ]
}
```

```bash
aws --endpoint-url "$BACKUP_S3_ENDPOINT" --region "$BACKUP_S3_REGION" s3api put-bucket-lifecycle-configuration \
  --bucket "$BACKUP_S3_BUCKET" --lifecycle-configuration file://lifecycle.json
/opt/carraway/deploy/externe-sicherung.py aufbewahrung
```

The command reads the enabled rules and versioning state. It fails if objects remain beyond the retention period plus a two-day allowance for lifecycle processing. Run it at acceptance, after policy changes and as a separate periodic check under the storage administrator's credentials. For acceptance, verify deletion in the intended storage service using an isolated test bucket with the same rules and a one-day expiration. Upload a synthetic object and initiate a multipart upload without completing it. Record the object key, upload ID, creation time and the first verified absence in `list-objects-v2` and `list-multipart-uploads`. Confirm permissions and listings before starting the test. Record the production retention policy separately with `aufbewahrung`. [Scaleway lifecycle rules](https://www.scaleway.com/en/docs/object-storage/storage-classes/lifecycle-rules/)

## Monitor and exercise the alarm

Set up an independent monitoring service that accepts success at a private ping URL and failure at the same URL with `/fail` appended. Configure the recipient, a 15-minute interval and a grace time (for example 10 minutes). A missed heartbeat must also alert when the host or monitoring timer is down. Keep the on-call contact and recovery procedure in the operating record. [Healthchecks ping API and check configuration](https://healthchecks.io/docs/)

The monitoring environment file needs the four `BACKUP_S3_*` values and read-only credentials. Add `BACKUP_PING_URL` and set `BACKUP_MAX_AGE_HOURS` if a limit other than 28 hours is agreed. The check verifies the loaded and enabled daily UTC timer, last service result and age of the latest verified external snapshot. It also checks that the bundle still matches the recorded object size and ETag. Recovery rechecks all bytes against SHA-256. A failure exits with status 1 and signals the external monitor. The ping contains no backup details.

```ini
# carraway-backup-watch@.service
[Unit]
Description=Check Carraway backup for %i
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=carraway-monitor
EnvironmentFile=/etc/carraway/backup/%i.monitor.env
ExecStart=/opt/carraway/deploy/externe-sicherung.py ueberwachen carraway-backup@%i.timer
TimeoutStartSec=2min
```

```ini
# carraway-backup-watch@.timer
[Unit]
Description=Check Carraway backup every 15 minutes for %i

[Timer]
OnCalendar=*-*-* *:00/15:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
```

```bash
systemctl daemon-reload
systemctl enable --now carraway-backup@instance-01.timer
systemctl start carraway-backup@instance-01.service
systemctl enable --now carraway-backup-watch@instance-01.timer
systemctl start carraway-backup-watch@instance-01.service
```

In the synthetic installation, stop the backup timer and run the monitoring service. Confirm the alarm reaches the named recipient and record the time. Re-enable the timer, run the check again and confirm recovery. Then stop the monitoring timer long enough to test the missing-heartbeat alarm. Resume it and confirm recovery. Verify a failed run using an inaccessible synthetic bucket with the otherwise working timer. The `stand` command checks remote freshness independently of systemd. To test overdue detection immediately on a synthetic installation, set `BACKUP_MAX_AGE_HOURS=1` and run the check against a verified test snapshot older than one hour.

## Restore and accept the installation

1. Record the simulated outage time and recovery start. Provision a separate host or isolated stack with new database and file volumes and a separate Compose project. Keep outbound application integrations disabled. Obtain the read-only bucket credentials and retrieve the private age identity separately.
2. With the destination's S3 environment loaded, run `deploy/externe-sicherung.py stand` to identify the latest backup. Run `BACKUP_AGE_IDENTITY=/secure/recovery.agekey deploy/externe-sicherung.py holen <backup-id> <new-private-directory>` and record transfer time and the verified backup ID. The downloaded bundle is checked with SHA-256 and opened with age. The resulting `konfiguration.tar` contains sensitive material. Inspect it in protected storage and adapt the settings for the isolated destination before starting the stack. Match the image digest, database major version and applicable application secrets.
3. Run [`deploy/wiederherstellung.sh`](README.md#restore) against the fresh target with the same age identity and the retrieved directory. Confirm the inner checksums, migrations, operations status, worker heartbeat and second-factor sign-in. Compare representative database rows and file hashes, run `pnpm ops:dateien-pruefen` and open a sample file. Record the end time, recovered snapshot, checks, timing, outcome and cleanup in the [recovery protocol](recovery-drills.md#recovery-protocol-template).
4. Release the instance after the scheduled external backup, retention check, deletion evidence, alert delivery and isolated restore are signed off. Record the next exercise date and the responsibility for backup and alarm response.

## Local synthetic exercise

Start a local S3 emulator such as Moto on `127.0.0.1`. Create the empty test bucket `carraway-synthetic-backup-probe` there using the AWS CLI and synthetic credentials. Use the existing test database environment with an isolated UTF-8 PostgreSQL cluster. Start the optional transfer and restore exercise with `BACKUP_TEST_S3_ENDPOINT=http://127.0.0.1:<port> pnpm ops:sicherung-test`. Run `python3 scripts/ops/externe-sicherung-test.py` to exercise the monitoring decisions and signals through a local HTTP receiver. Shut down the emulator and test cluster afterwards. The restore exercise covers the S3 protocol, both layers of checksums, configuration retrieval and the database and file comparison. Use the actual storage service and configured alarm recipient for instance acceptance.
