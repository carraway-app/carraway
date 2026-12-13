#!/usr/bin/env bash
# Restore a backup made by sicherung.sh. This replaces both the tenant database and its files.
# Usage: wiederherstellung.sh <backup directory> [--env-file path] [--yes] [--direkt]
# --env-datei and --ja are accepted as aliases for --env-file and --yes.
# Without --yes the script asks for confirmation; type yes (or ja).
# Compose stops the application and worker, provisions the empty database, restores the
# dump and files, then starts both services after migration.
# In direct mode, stop the application first and prepare an empty target database.
# Set BACKUP_AGE_IDENTITY to the private key file for encrypted backups.
# Set DATABASE_URL_RESTORE, OWNER_ROLE and STORAGE_DIR. Run migrations before restarting.
set -euo pipefail

verzeichnis="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
modus="compose"
env_datei="${verzeichnis}/.env"
ja=0
sicherung=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --direkt) modus="direkt"; shift ;;
    --env-file|--env-datei) env_datei="${2:?$1 needs a path}"; shift 2 ;;
    --yes|--ja) ja=1; shift ;;
    -h|--help) sed -n '/^# /p' "${BASH_SOURCE[0]}"; exit 0 ;;
    -*) echo "Unknown option: $1" >&2; exit 2 ;;
    *) sicherung="$1"; shift ;;
  esac
done
[[ -d "$sicherung" ]] || { echo "Usage: $0 <backup directory> [--env-file ...] [--yes] [--direkt]" >&2; exit 2; }

dump="datenbank.dump"
archiv="speicher.tar.gz"
if [[ -e "$sicherung/$dump.age" || -e "$sicherung/$archiv.age" ]]; then
  dump="$dump.age"
  archiv="$archiv.age"
  verschluesselt=1
else
  verschluesselt=0
fi
echo "Verifying checksums ..."
for datei in "$dump" "$archiv" INFO.txt SHA256SUMS; do
  [[ -f "$sicherung/$datei" && ! -L "$sicherung/$datei" ]] || { echo "Backup file is missing or is a link: $datei" >&2; exit 2; }
done
awk -v dump="$dump" -v archiv="$archiv" '
  NF != 2 || length($1) != 64 || $1 !~ /^[[:xdigit:]]+$/ || ($2 != dump && $2 != archiv && $2 != "INFO.txt") { exit 1 }
  { gesehen[$2]++ }
  END { if (NR != 3 || gesehen[dump] != 1 || gesehen[archiv] != 1 || gesehen["INFO.txt"] != 1) exit 1 }
' "$sicherung/SHA256SUMS" || { echo "Invalid SHA256SUMS for this backup format." >&2; exit 2; }
(cd "$sicherung" && if command -v sha256sum > /dev/null; then sha256sum -c SHA256SUMS; else shasum -a 256 -c SHA256SUMS; fi)

if (( verschluesselt )); then
  : "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY is missing (private age key file)}"
  command -v age >/dev/null || { echo "age is not installed on this host." >&2; exit 2; }
  [[ -f "$BACKUP_AGE_IDENTITY" && -r "$BACKUP_AGE_IDENTITY" ]] || { echo "The age key file is not readable." >&2; exit 2; }
  lesen() { age --decrypt --identity "$BACKUP_AGE_IDENTITY" "$sicherung/$1"; }
else
  echo "WARNING: Restoring an unencrypted backup." >&2
  lesen() { cat "$sicherung/$1"; }
fi

if [[ "$modus" == "compose" ]]; then
  [[ -f "$env_datei" ]] || { echo "File $env_datei not found." >&2; exit 2; }
  # Compose resolves COMPOSE_FILE relative to its working directory.
  [[ "$env_datei" = /* ]] || env_datei="$PWD/$env_datei"
  dc() (cd "$verzeichnis" && docker compose --env-file "$env_datei" "$@")
  # Read the effective values from the database container, including Compose overrides and legacy settings.
  admin="$(dc exec -T postgres printenv POSTGRES_USER)"
  db="$(dc exec -T postgres printenv DB_NAME)"
  dump_pruefen() { dc exec -T postgres pg_restore --exit-on-error --file=/dev/null; }
  ziel_beschreibung="database ${db} and the file storage of the Compose stack"
else
  export DATABASE_URL_RESTORE="${DATABASE_URL_RESTORE:-${DATABASE_URL_WIEDERHERSTELLUNG:?set DATABASE_URL_RESTORE}}"
  export OWNER_ROLE="${OWNER_ROLE:-${EIGENTUEMER_ROLLE:?set OWNER_ROLE}}"
  export STORAGE_DIR="${STORAGE_DIR:-${SPEICHER_VERZEICHNIS:?set STORAGE_DIR}}"
  pg_restore_bin="${PG_RESTORE:-pg_restore}"
  dump_pruefen() { "$pg_restore_bin" --exit-on-error --file=/dev/null; }
  ziel_beschreibung="database $("$verzeichnis/pg-client.py" DATABASE_URL_RESTORE psql -Atc 'select current_database()') and ${STORAGE_DIR}"
fi

echo "WARNING: this overwrites ${ziel_beschreibung} with the state from ${sicherung}."
if (( ja == 0 )); then
  read -r -p "Type \"yes\" to continue: " antwort
  [[ "$antwort" == "yes" || "$antwort" == "ja" ]] || { echo "Aborted."; exit 1; }
fi

# Read both streams completely before touching the destination, including age authentication.
echo "Verifying backup contents ..."
lesen "$dump" | (dump_pruefen && cat >/dev/null)
lesen "$archiv" | (tar -tzf - >/dev/null && cat >/dev/null)

if [[ "$modus" == "compose" ]]; then
  [[ "$db" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "Invalid DB_NAME" >&2; exit 2; }
  dc stop carraway carraway-worker
  echo "Recreating database ..."
  dc exec -T postgres psql -U "$admin" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${db}\" WITH (FORCE)"
  dc run --rm --no-deps -T carraway-migrate ./bootstrap.sh
  echo "Restoring dump ..."
  lesen "$dump" | dc exec -T postgres pg_restore -U "$admin" -d "$db" --exit-on-error
  echo "Restoring file storage ..."
  lesen "$archiv" | dc run --rm --no-deps -T --entrypoint sh carraway -c 'find /daten/speicher -mindepth 1 -delete && tar -xzf - -C /daten/speicher && cat >/dev/null'
  dc up -d carraway carraway-worker
else
  echo "Restoring dump ..."
  lesen "$dump" | "$verzeichnis/pg-client.py" DATABASE_URL_RESTORE "$pg_restore_bin" --exit-on-error --no-owner --role="$OWNER_ROLE"
  echo "Restoring file storage ..."
  mkdir -p "$STORAGE_DIR"
  find "$STORAGE_DIR" -mindepth 1 -delete
  lesen "$archiv" | (tar -xzf - -C "$STORAGE_DIR" && cat >/dev/null)
fi
echo "Restore complete. Check /api/v1/health, the operations page in the administration area and a sign-in."
echo "Then verify the stored files against the database as described in docs/operations/README.md."
