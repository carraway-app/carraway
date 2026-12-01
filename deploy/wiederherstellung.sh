#!/usr/bin/env bash
# Restore a backup made by sicherung.sh. This replaces both the tenant database and its files.
# Usage: wiederherstellung.sh <backup directory> [--env-datei path] [--ja] [--direkt]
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
    --env-datei) env_datei="${2:?--env-datei braucht einen Pfad}"; shift 2 ;;
    --ja) ja=1; shift ;;
    -h|--help) sed -n '/^# /p' "${BASH_SOURCE[0]}"; exit 0 ;;
    -*) echo "Unbekannte Option: $1" >&2; exit 2 ;;
    *) sicherung="$1"; shift ;;
  esac
done
[[ -d "$sicherung" ]] || { echo "Aufruf: $0 <Sicherungsverzeichnis> [--env-datei ...] [--ja] [--direkt]" >&2; exit 2; }

dump="datenbank.dump"
archiv="speicher.tar.gz"
if [[ -e "$sicherung/$dump.age" || -e "$sicherung/$archiv.age" ]]; then
  dump="$dump.age"
  archiv="$archiv.age"
  verschluesselt=1
else
  verschluesselt=0
fi
echo "Prüfsummen ..."
for datei in "$dump" "$archiv" INFO.txt SHA256SUMS; do
  [[ -f "$sicherung/$datei" && ! -L "$sicherung/$datei" ]] || { echo "Sicherungsdatei fehlt oder ist ein Link: $datei" >&2; exit 2; }
done
awk -v dump="$dump" -v archiv="$archiv" '
  NF != 2 || length($1) != 64 || $1 !~ /^[[:xdigit:]]+$/ || ($2 != dump && $2 != archiv && $2 != "INFO.txt") { exit 1 }
  { gesehen[$2]++ }
  END { if (NR != 3 || gesehen[dump] != 1 || gesehen[archiv] != 1 || gesehen["INFO.txt"] != 1) exit 1 }
' "$sicherung/SHA256SUMS" || { echo "Ungültige SHA256SUMS für dieses Sicherungsformat." >&2; exit 2; }
(cd "$sicherung" && if command -v sha256sum > /dev/null; then sha256sum -c SHA256SUMS; else shasum -a 256 -c SHA256SUMS; fi)

if (( verschluesselt )); then
  : "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY fehlt (privater age-Schlüssel)}"
  command -v age >/dev/null || { echo "age fehlt auf dem Host." >&2; exit 2; }
  [[ -f "$BACKUP_AGE_IDENTITY" && -r "$BACKUP_AGE_IDENTITY" ]] || { echo "age-Schlüsseldatei nicht lesbar." >&2; exit 2; }
  lesen() { age --decrypt --identity "$BACKUP_AGE_IDENTITY" "$sicherung/$1"; }
else
  echo "WARNUNG: Unverschlüsselte Sicherung wird wiederhergestellt." >&2
  lesen() { cat "$sicherung/$1"; }
fi

if [[ "$modus" == "compose" ]]; then
  [[ -f "$env_datei" ]] || { echo "Datei $env_datei fehlt." >&2; exit 2; }
  # Compose resolves COMPOSE_FILE relative to its working directory.
  [[ "$env_datei" = /* ]] || env_datei="$PWD/$env_datei"
  dc() (cd "$verzeichnis" && docker compose --env-file "$env_datei" "$@")
  # Read the effective values from the database container, including Compose overrides and legacy settings.
  admin="$(dc exec -T postgres printenv POSTGRES_USER)"
  db="$(dc exec -T postgres printenv DB_NAME)"
  dump_pruefen() { dc exec -T postgres pg_restore --exit-on-error --file=/dev/null; }
  ziel_beschreibung="Datenbank ${db} und Dateiablage des Compose-Stacks"
else
  export DATABASE_URL_RESTORE="${DATABASE_URL_RESTORE:-${DATABASE_URL_WIEDERHERSTELLUNG:?set DATABASE_URL_RESTORE}}"
  export OWNER_ROLE="${OWNER_ROLE:-${EIGENTUEMER_ROLLE:?set OWNER_ROLE}}"
  export STORAGE_DIR="${STORAGE_DIR:-${SPEICHER_VERZEICHNIS:?set STORAGE_DIR}}"
  pg_restore_bin="${PG_RESTORE:-pg_restore}"
  dump_pruefen() { "$pg_restore_bin" --exit-on-error --file=/dev/null; }
  ziel_beschreibung="Datenbank $("$verzeichnis/pg-client.py" DATABASE_URL_RESTORE psql -Atc 'select current_database()') und ${STORAGE_DIR}"
fi

echo "ACHTUNG: überschreibt ${ziel_beschreibung} mit dem Stand aus ${sicherung}."
if (( ja == 0 )); then
  read -r -p "Zum Fortfahren \"ja\" eingeben: " antwort
  [[ "$antwort" == "ja" ]] || { echo "Abgebrochen."; exit 1; }
fi

# Read both streams completely before touching the destination, including age authentication.
echo "Sicherungsinhalt prüfen ..."
lesen "$dump" | (dump_pruefen && cat >/dev/null)
lesen "$archiv" | (tar -tzf - >/dev/null && cat >/dev/null)

if [[ "$modus" == "compose" ]]; then
  [[ "$db" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "Invalid DB_NAME" >&2; exit 2; }
  dc stop carraway carraway-worker
  echo "Datenbank neu anlegen ..."
  dc exec -T postgres psql -U "$admin" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${db}\" WITH (FORCE)"
  dc run --rm --no-deps -T carraway-migrate ./bootstrap.sh
  echo "Dump einspielen ..."
  lesen "$dump" | dc exec -T postgres pg_restore -U "$admin" -d "$db" --exit-on-error
  echo "Dateiablage zurückspielen ..."
  lesen "$archiv" | dc run --rm --no-deps -T --entrypoint sh carraway -c 'find /daten/speicher -mindepth 1 -delete && tar -xzf - -C /daten/speicher && cat >/dev/null'
  dc up -d carraway carraway-worker
else
  echo "Dump einspielen ..."
  lesen "$dump" | "$verzeichnis/pg-client.py" DATABASE_URL_RESTORE "$pg_restore_bin" --exit-on-error --no-owner --role="$OWNER_ROLE"
  echo "Dateiablage zurückspielen ..."
  mkdir -p "$STORAGE_DIR"
  find "$STORAGE_DIR" -mindepth 1 -delete
  lesen "$archiv" | (tar -xzf - -C "$STORAGE_DIR" && cat >/dev/null)
fi
echo "Wiederherstellung fertig. Kontrolle: /api/v1/health, Verwaltung → Betrieb, eine Anmeldung, und die Dateien gegen die Datenbank:"
echo "  DATABASE_URL=<Verbindung> SPEICHER_VERZEICHNIS=<Dateiablage> pnpm ops:dateien-pruefen   (Ablauf: docs/operations/README.md)"
