#!/usr/bin/env python3
"""Transfer and verify Carraway backups in a dedicated S3-compatible bucket."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from uuid import uuid4


DEPLOY = Path(__file__).resolve().parent
ARCHIVE_FILES = ("datenbank.dump.age", "speicher.tar.gz.age", "INFO.txt", "SHA256SUMS")
CONFIG = "konfiguration.tar"
STAMP = "%Y%m%d-%H%M%S"
BACKUP_ID = re.compile(r"[0-9]{8}-[0-9]{6}-[0-9a-f]{32}")
DAILY_UTC = re.compile(r"(?:^|\{\s*)OnCalendar=\*-\*-\* (?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9] UTC\s*;")


def required(name):
    value = os.environ.get(name)
    if not value:
        raise ValueError(f"{name} must be set.")
    return value


def positive(name, default):
    value = int(os.environ.get(name, default))
    if value < 1:
        raise ValueError(f"{name} must be positive.")
    return value


def endpoint(name):
    value = required(name)
    url = urlsplit(value)
    # Loopback HTTP is used only for offline rehearsals with synthetic data.
    if not url.hostname or url.username or url.password or url.query or url.fragment or not (
        url.scheme == "https" or (url.scheme == "http" and url.hostname in {"127.0.0.1", "::1"})
    ):
        raise ValueError(f"{name} must be an HTTPS URL (HTTP allowed on loopback).")
    return value.rstrip("/")


def timestamp(backup_id):
    if not BACKUP_ID.fullmatch(backup_id):
        raise ValueError("Invalid backup ID.")
    return datetime.strptime(backup_id[:15], STAMP).replace(tzinfo=timezone.utc)


def digest(stream):
    result = hashlib.sha256()
    while chunk := stream.read(1024 * 1024):
        result.update(chunk)
    return result.hexdigest()


class Storage:
    def __init__(self):
        self.bucket = required("BACKUP_S3_BUCKET")
        prefix = required("BACKUP_S3_PREFIX")
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", prefix):
            raise ValueError("BACKUP_S3_PREFIX must be a single opaque instance identifier.")
        self.prefix = prefix + "/"
        self.cli = ["aws", "--no-cli-pager", "--endpoint-url", endpoint("BACKUP_S3_ENDPOINT"),
                    "--region", required("BACKUP_S3_REGION"), "--output", "json"]

    def api(self, action, *options):
        result = subprocess.check_output([*self.cli, "s3api", action, "--bucket", self.bucket, *options])
        return json.loads(result or b"{}")

    def objects(self):
        return self.api("list-objects-v2", "--prefix", self.prefix).get("Contents", [])

    def uri(self, key):
        return f"s3://{self.bucket}/{key}"

    def cp(self, source, target):
        return [*self.cli, "s3", "cp", "--only-show-errors", source, target]

    def latest(self):
        ids = []
        for entry in self.objects():
            name = entry["Key"].removeprefix(self.prefix)
            if name.endswith(".ok") and BACKUP_ID.fullmatch(name[:-3]):
                ids.append(name[:-3])
        if not ids:
            raise ValueError("No successful external backup found.")
        return max(ids)

    def verified(self, backup_id):
        snapshot = timestamp(backup_id)
        key = self.prefix + backup_id
        marker = self.api("head-object", "--key", key + ".ok")
        archive = self.api("head-object", "--key", key + ".tar.age")
        metadata = marker.get("Metadata", {})
        if (marker["ContentLength"] != 0 or not re.fullmatch(r"[0-9a-f]{64}", metadata.get("sha256", ""))
                or archive["ContentLength"] <= 0 or str(archive["ContentLength"]) != metadata.get("bytes")
                or archive["ETag"] != metadata.get("etag")):
            raise ValueError("External backup object does not match the verified transfer.")
        return {"backup_id": backup_id, "snapshot_utc": snapshot.isoformat(),
                "completed_utc": marker["LastModified"], "bytes": archive["ContentLength"],
                "sha256": metadata["sha256"]}


def upload(storage, backup_args):
    recipient = required("BACKUP_AGE_RECIPIENT")
    config = Path(required("BACKUP_CONFIG_FILE"))
    if not config.is_file() or not tarfile.is_tarfile(config):
        raise ValueError("BACKUP_CONFIG_FILE must be a readable configuration tar archive.")
    with tempfile.TemporaryDirectory(prefix="carraway-external-") as temp:
        staging = Path(temp)
        local = staging / "backup"
        env = dict(os.environ, BACKUP_DIR=str(local), BACKUP_RETENTION_DAYS="0", BACKUP_ENCRYPTION="on")
        subprocess.run([str(DEPLOY / "sicherung.sh"), *backup_args], env=env, check=True, stdout=sys.stderr)
        backup, = local.iterdir()
        found = re.search(r"^Database backup started \(UTC\): ([0-9]{8}-[0-9]{6})$",
                          (backup / "INFO.txt").read_text(), re.MULTILINE)
        if not found:
            raise ValueError("The database snapshot timestamp is missing.")
        backup_id = f"{found[1]}-{uuid4().hex}"
        key = storage.prefix + backup_id
        bundle = staging / "backup.tar.age"
        with subprocess.Popen(["age", "--encrypt", "--recipient", recipient, "-o", str(bundle)],
                              stdin=subprocess.PIPE) as encrypt:
            with encrypt.stdin, tarfile.open(fileobj=encrypt.stdin, mode="w|") as archive:
                for name in ARCHIVE_FILES:
                    archive.add(backup / name, arcname=name, recursive=False)
                archive.add(config.resolve(), arcname=CONFIG, recursive=False)
            if encrypt.wait():
                raise ValueError("Could not encrypt the external backup bundle.")
        with bundle.open("rb") as stream:
            sha256 = digest(stream)
        uri = storage.uri(key + ".tar.age")
        subprocess.run(storage.cp(str(bundle), uri), check=True)
        head = storage.api("head-object", "--key", key + ".tar.age")
        with subprocess.Popen(storage.cp(uri, "-"), stdout=subprocess.PIPE) as download:
            with download.stdout:
                remote_sha256 = digest(download.stdout)
            if download.wait() or remote_sha256 != sha256 or head["ContentLength"] != bundle.stat().st_size:
                raise ValueError("Read-back of the external backup failed SHA-256 or size verification.")
        metadata = {"sha256": sha256, "bytes": str(head["ContentLength"]), "etag": head["ETag"]}
        storage.api("put-object", "--key", key + ".ok", "--metadata", json.dumps(metadata))
        print(json.dumps(storage.verified(backup_id)))


def retrieve(storage, backup_id, target):
    identity = required("BACKUP_AGE_IDENTITY")
    verified = storage.verified(backup_id)
    if target.exists() or target.is_symlink():
        raise ValueError("Choose a new directory for the retrieved backup.")
    with tempfile.TemporaryDirectory(prefix="carraway-retrieve-", dir=target.parent) as temp:
        bundle = Path(temp) / "backup.tar.age"
        clear = Path(temp) / "backup.tar"
        subprocess.run(storage.cp(storage.uri(storage.prefix + backup_id + ".tar.age"), str(bundle)), check=True)
        with bundle.open("rb") as stream:
            if digest(stream) != verified["sha256"]:
                raise ValueError("SHA-256 of the downloaded backup does not match.")
        subprocess.run(["age", "--decrypt", "--identity", identity, "-o", str(clear), str(bundle)], check=True)
        with tarfile.open(clear, mode="r:") as archive:
            members = archive.getmembers()
            if sorted(member.name for member in members) != sorted((*ARCHIVE_FILES, CONFIG)) or any(
                not member.isfile() for member in members
            ):
                raise ValueError("Unexpected entries in the external backup bundle.")
            target.mkdir(mode=0o700)
            try:
                for member in members:
                    with archive.extractfile(member) as source, (target / member.name).open("xb") as output:
                        shutil.copyfileobj(source, output)
            except BaseException:
                shutil.rmtree(target)
                raise
    print(json.dumps(verified))


def status(storage):
    verified = storage.verified(storage.latest())
    age = datetime.now(timezone.utc) - timestamp(verified["backup_id"])
    if age < -timedelta(minutes=5) or age > timedelta(hours=positive("BACKUP_MAX_AGE_HOURS", "28")):
        raise ValueError(f"External backup timestamp is overdue or implausible: {verified['snapshot_utc']}.")
    print(json.dumps(verified))


def check_timer(unit):
    if not re.fullmatch(r"[\w@.-]+\.timer", unit):
        raise ValueError("Expected the systemd backup timer name.")
    result = subprocess.check_output(["systemctl", "show", "--property=Unit,LoadState,UnitFileState,ActiveState,"
                                      "SubState,NextElapseUSecRealtime,TimersCalendar", unit], text=True)
    timer = dict(line.split("=", 1) for line in result.splitlines())
    has_trigger = timer.get("NextElapseUSecRealtime") not in {None, "", "n/a"} or timer.get("SubState") == "running"
    if (timer.get("LoadState") != "loaded" or timer.get("UnitFileState") != "enabled"
            or timer.get("ActiveState") != "active" or not DAILY_UTC.search(timer.get("TimersCalendar", ""))
            or not has_trigger or not timer.get("Unit")):
        raise ValueError("Daily backup timer is missing, disabled or has no next scheduled activation.")
    result = subprocess.check_output(["systemctl", "show", "--property=Result", "--value", timer["Unit"]], text=True)
    if result.strip() != "success":
        raise ValueError("The last scheduled backup run failed.")


def monitor(unit):
    url = endpoint("BACKUP_PING_URL")
    try:
        check_timer(unit)
        status(Storage())
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        ping(url + "/fail")
        raise
    ping(url)


def ping(url):
    try:
        with urlopen(Request(url, method="POST"), timeout=10) as response:
            if not 200 <= response.status < 300:
                raise OSError()
    except OSError:
        # Do not log the ping credential or send operational details to the alert service.
        raise ValueError("Could not signal the external backup monitor.") from None


def retention(storage):
    days = positive("BACKUP_REMOTE_RETENTION_DAYS", "30")
    if storage.api("get-bucket-versioning").get("Status") not in {None, "Unversioned"}:
        raise ValueError("Use a dedicated bucket that has never been versioned.")
    rules = storage.api("get-bucket-lifecycle-configuration").get("Rules", [])
    enabled = [rule for rule in rules if rule.get("Status") == "Enabled"]
    expected_rules = [
        {"Filter": {"Prefix": storage.prefix}, "Expiration": {"Days": days}},
        {"Filter": {"Prefix": storage.prefix}, "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 1}},
    ]
    actual_rules = [{key: value for key, value in rule.items() if key not in {"ID", "Status"}} for rule in enabled]
    if len(actual_rules) != len(expected_rules) or any(rule not in actual_rules for rule in expected_rules):
        raise ValueError("Lifecycle policy must expire this instance prefix and abort incomplete uploads as documented.")
    threshold = datetime.now(timezone.utc) - timedelta(days=days + 2)
    for entry in storage.objects():
        if datetime.fromisoformat(entry["LastModified"].replace("Z", "+00:00")) < threshold:
            raise ValueError("An object remains past expiration and the two-day lifecycle processing allowance.")
    print(f"Retention verified: {days} day(s). Incomplete multipart uploads expire after 1 day.")


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    write = commands.add_parser("sichern", help="make, upload and verify an encrypted external backup")
    write.add_argument("--direkt", action="store_true")
    write.add_argument("--env-file")
    commands.add_parser("stand", help="check the latest verified external backup")
    commands.add_parser("aufbewahrung", help="check lifecycle settings and look for expired objects")
    watch = commands.add_parser("ueberwachen", help="check the timer, the last run and external freshness, then signal monitoring")
    watch.add_argument("timer")
    fetch = commands.add_parser("holen", help="verify, decrypt and unpack an external backup into a new directory")
    fetch.add_argument("backup_id")
    fetch.add_argument("directory", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "ueberwachen":
            monitor(args.timer)
        else:
            storage = Storage()
            if args.command == "sichern":
                backup_args = ["--direkt"] if args.direkt else []
                if args.env_file:
                    backup_args.extend(["--env-file", args.env_file])
                upload(storage, backup_args)
            elif args.command == "holen":
                retrieve(storage, args.backup_id, args.directory)
            elif args.command == "stand":
                status(storage)
            else:
                retention(storage)
    except (OSError, ValueError, KeyError, tarfile.TarError, subprocess.SubprocessError) as error:
        print(f"External backup: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
