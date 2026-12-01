#!/usr/bin/env bash
# Back up the tenant database and file storage with checksums and a retention policy.
# Usage: sicherung.sh [--env-datei path] [--direkt]
# BACKUP_DIR defaults to ./sicherungen. Use separate storage for backups.
# BACKUP_RETENTION_DAYS defaults to 30. Set it to 0 to retain all backups.
# Set BACKUP_AGE_RECIPIENT to the public age key. BACKUP_ENCRYPTION=off is for tests only.
# In direct mode, set DATABASE_URL_BACKUP and STORAGE_DIR and install matching pg_dump.
# Direct PostgreSQL URLs are passed via the environment and require Python 3.
# The database snapshot precedes the file archive. Files are immutable, so the archive
# may contain extra files written after the snapshot. A concurrent retention run can
# remove expired documents. After restore run pnpm ops:dateien-pruefen.
# The dump excludes the transient pg-boss queue.
set -euo pipefail

verzeichnis="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
modus="compose"
env_datei="${verzeichnis}/.env"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --direkt) modus="direkt"; shift ;;
    --env-datei) env_datei="${2:?--env-datei braucht einen Pfad}"; shift 2 ;;
    -h|--help) sed -n '/^# /p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "Unbekannte Option: $1" >&2; exit 2 ;;
  esac
done

ziel="${BACKUP_DIR:-${SICHERUNG_ZIEL:-./sicherungen}}"
tage="${BACKUP_RETENTION_DAYS:-${SICHERUNG_AUFBEWAHREN_TAGE:-30}}"
[[ "$tage" =~ ^[0-9]+$ ]] || { echo "SICHERUNG_AUFBEWAHREN_TAGE muss eine Zahl sein." >&2; exit 2; }

endungen=""
case "${BACKUP_ENCRYPTION:-on}" in
  on)
    : "${BACKUP_AGE_RECIPIENT:?BACKUP_AGE_RECIPIENT fehlt (öffentlicher age-Schlüssel)}"
    command -v age >/dev/null || { echo "age fehlt auf dem Host." >&2; exit 2; }
    age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" </dev/null >/dev/null
    endungen=".age"
    sichern() { age --encrypt --recipient "$BACKUP_AGE_RECIPIENT"; }
    ;;
  off)
    echo "WARNUNG: Die Sicherung wird unverschlüsselt geschrieben (BACKUP_ENCRYPTION=off)." >&2
    sichern() { cat; }
    ;;
  *) echo "BACKUP_ENCRYPTION muss on oder off sein." >&2; exit 2 ;;
esac

umask 077
zeitstempel="$(date -u +%Y%m%d-%H%M%S)"

if [[ "$modus" == "compose" ]]; then
  [[ -f "$env_datei" ]] || { echo "Datei $env_datei fehlt (--env-datei oder deploy/.env anlegen)." >&2; exit 2; }
  # Compose resolves COMPOSE_FILE relative to its working directory.
  [[ "$env_datei" = /* ]] || env_datei="$PWD/$env_datei"
  dc() (cd "$verzeichnis" && docker compose --env-file "$env_datei" "$@")
  # Read the effective values from the database container, including Compose overrides and legacy settings.
  admin="$(dc exec -T postgres printenv POSTGRES_USER)"
  db="$(dc exec -T postgres printenv DB_NAME)"
  dump_befehl() { dc exec -T postgres pg_dump -U "$admin" -d "$db" -Fc --exclude-schema=pgboss; }
  speicher_befehl() {
    if dc exec -T carraway true 2>/dev/null; then dc exec -T carraway tar -czf - -C /daten/speicher .
    else dc run --rm --no-deps -T --entrypoint tar carraway -czf - -C /daten/speicher .; fi
  }
  server_info() { dc exec -T postgres psql -U "$admin" -d "$db" -Atc 'show server_version'; }
else
  export DATABASE_URL_BACKUP="${DATABASE_URL_BACKUP:-${DATABASE_URL_SICHERUNG:?set DATABASE_URL_BACKUP}}"
  export STORAGE_DIR="${STORAGE_DIR:-${SPEICHER_VERZEICHNIS:?set STORAGE_DIR}}"
  db="$("$verzeichnis/pg-client.py" DATABASE_URL_BACKUP psql -Atc 'select current_database()')"
  server_haupt="$("$verzeichnis/pg-client.py" DATABASE_URL_BACKUP psql -Atc 'show server_version_num' | cut -c1-2)"
  pg_dump_bin="${PG_DUMP:-pg_dump}"
  client_haupt="$("$pg_dump_bin" --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')"
  if (( client_haupt < server_haupt )); then
    echo "pg_dump ${client_haupt} ist älter als der Server ${server_haupt}: Sicherung abgebrochen (Client aktualisieren oder den Compose-Modus nutzen)." >&2
    exit 1
  fi
  dump_befehl() { "$verzeichnis/pg-client.py" DATABASE_URL_BACKUP "$pg_dump_bin" -Fc --exclude-schema=pgboss; }
  speicher_befehl() { tar -czf - -C "$STORAGE_DIR" .; }
  server_info() { "$verzeichnis/pg-client.py" DATABASE_URL_BACKUP psql -Atc 'show server_version'; }
fi

[[ "$db" != */* && "$db" != *$'\n'* ]] || { echo "Datenbankname ist für das Sicherungsverzeichnis ungeeignet." >&2; exit 2; }
name="carraway-${db}-${zeitstempel}"
mkdir -p "$ziel"
ablage="$(mktemp -d "${ziel}/.${name}.XXXXXXXX")"
trap 'rm -rf "$ablage"' EXIT
name="${name}-${ablage##*.}"
dump="datenbank.dump${endungen}"
archiv="speicher.tar.gz${endungen}"

echo "Sicherung ${name}: Datenbank ..."
start_datenbank="$(date -u +%Y%m%d-%H%M%S)"
dump_befehl | sichern > "${ablage}/${dump}"
zeit_datenbank="$(date -u +%Y%m%d-%H%M%S)"
echo "Sicherung ${name}: Dateiablage ..."
speicher_befehl | sichern > "${ablage}/${archiv}"
zeit_speicher="$(date -u +%Y%m%d-%H%M%S)"

# The backup host has only the public key. Verify the encrypted archives during restore.
if [[ -z "$endungen" ]]; then
  if [[ "$modus" == "compose" ]]; then
    dc exec -T postgres pg_restore -l < "${ablage}/${dump}" > /dev/null
  else
    "${PG_RESTORE:-pg_restore}" -l "${ablage}/${dump}" > /dev/null
  fi
  tar -tzf "${ablage}/${archiv}" > /dev/null
fi

cat > "${ablage}/INFO.txt" <<EOF
Mandant (Datenbank): ${db}
Erstellt (UTC): ${zeitstempel}
Datenbanksicherung begonnen (UTC): ${start_datenbank}
Datenbank gezogen (UTC, Ende von pg_dump): ${zeit_datenbank}
Dateiablage gezogen (UTC, Ende von tar): ${zeit_speicher}
Reihenfolge: erst Datenbank, dann Dateiablage (siehe docs/operations/README.md)
Postgres-Server: $(server_info)
Modus: ${modus}
Inhalt: ${dump} (pg_dump -Fc, Schemas public und drizzle), ${archiv} (Dateiablage: Dokumente, Berichte, Berichtsfassungen, Mitteilungen, Belege, Buchungsexporte, Meldedateien)
EOF
(cd "$ablage" && if command -v sha256sum > /dev/null; then sha256sum "$dump" "$archiv" INFO.txt; else shasum -a 256 "$dump" "$archiv" INFO.txt; fi > SHA256SUMS)

mv "$ablage" "${ziel}/${name}"
trap - EXIT
echo "Sicherung fertig: ${ziel}/${name}"

if (( 10#$tage > 0 )); then
  # Treat wildcard characters in database names literally in the find pattern.
  db_name_muster="${db//\\/\\\\}"
  db_name_muster="${db_name_muster//\*/\\*}"
  db_name_muster="${db_name_muster//\?/\\?}"
  db_name_muster="${db_name_muster//\[/\\[}"
  find "$ziel" -maxdepth 1 -type d -name "carraway-${db_name_muster}-*" -mtime "+${tage}" -print -exec rm -rf {} + | sed 's/^/gelöscht (Aufbewahrungsfrist): /'
fi
