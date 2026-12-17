#!/usr/bin/env python3
"""Exercise the monitor's decisions and its HTTP success/failure signals."""

from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.util import module_from_spec, spec_from_file_location
import os
from pathlib import Path
from threading import Thread
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[2] / "deploy" / "externe-sicherung.py"
SPEC = spec_from_file_location("external_backup", SCRIPT)
backup = module_from_spec(SPEC)
SPEC.loader.exec_module(backup)

TIMER = "carraway-backup@instance-01.timer"
DAILY = "OnCalendar=*-*-* 02:00:00 UTC"
PROPERTIES = ("Unit=carraway-backup@instance-01.service\nLoadState=loaded\nUnitFileState=enabled\n"
              "ActiveState=active\nSubState=waiting\nNextElapseUSecRealtime=Thu 2026-12-17 02:00:00 UTC\n"
              f"TimersCalendar={{ {DAILY} ; next_elapse=Thu 2026-12-17 02:00:00 UTC }}\n")


class AlarmEndpoint(BaseHTTPRequestHandler):
    def do_POST(self):
        self.server.signals.append(self.path)
        self.send_response(204)
        self.end_headers()

    def log_message(self, *_):
        pass


class MonitorTest(unittest.TestCase):
    def test_alarm_delivery_with_simulated_schedule_and_backup(self):
        endpoint = ThreadingHTTPServer(("127.0.0.1", 0), AlarmEndpoint)
        self.addCleanup(endpoint.server_close)
        endpoint.signals = []
        server = Thread(target=endpoint.serve_forever)
        server.start()
        self.addCleanup(server.join)
        self.addCleanup(endpoint.shutdown)
        url = f"http://127.0.0.1:{endpoint.server_port}/synthetic"
        fresh = datetime.now(timezone.utc).strftime(backup.STAMP) + "-" + ("a" * 32)
        old = (datetime.now(timezone.utc) - timedelta(days=2)).strftime(backup.STAMP) + "-" + ("b" * 32)
        with patch.dict(os.environ, BACKUP_PING_URL=url, BACKUP_MAX_AGE_HOURS="28"), patch.object(backup, "Storage") as storage:
            storage.return_value.latest.return_value = fresh
            storage.return_value.verified.return_value = {"backup_id": fresh, "snapshot_utc": backup.timestamp(fresh).isoformat()}
            with patch.object(backup.subprocess, "check_output", side_effect=[PROPERTIES, "success\n"]):
                backup.monitor(TIMER)
            for properties in (
                PROPERTIES.replace(DAILY, "OnCalendar=*-*-01 02:00:00 UTC"),
                PROPERTIES.replace("UnitFileState=enabled", "UnitFileState=disabled"),
                PROPERTIES.replace("LoadState=loaded", "LoadState=not-found"),
                PROPERTIES.replace("NextElapseUSecRealtime=Thu 2026-12-17 02:00:00 UTC", "NextElapseUSecRealtime=n/a"),
            ):
                with self.subTest(properties=properties), patch.object(backup.subprocess, "check_output", return_value=properties):
                    with self.assertRaisesRegex(ValueError, "Daily backup timer"):
                        backup.monitor(TIMER)
            with patch.object(backup.subprocess, "check_output", side_effect=[PROPERTIES, "exit-code\n"]):
                with self.assertRaisesRegex(ValueError, "last scheduled backup run failed"):
                    backup.monitor(TIMER)
            storage.return_value.latest.return_value = old
            storage.return_value.verified.return_value = {"backup_id": old, "snapshot_utc": backup.timestamp(old).isoformat()}
            with patch.object(backup.subprocess, "check_output", side_effect=[PROPERTIES, "success\n"]):
                with self.assertRaisesRegex(ValueError, "overdue"):
                    backup.monitor(TIMER)
            self.assertEqual(endpoint.signals, ["/synthetic", *(["/synthetic/fail"] * 6)])

    def test_running_backup_without_next_activation(self):
        running = PROPERTIES.replace("SubState=waiting", "SubState=running").replace(
            "NextElapseUSecRealtime=Thu 2026-12-17 02:00:00 UTC", "NextElapseUSecRealtime=n/a"
        )
        with patch.object(backup.subprocess, "check_output", side_effect=[running, "success\n"]):
            backup.check_timer(TIMER)


if __name__ == "__main__":
    unittest.main()
