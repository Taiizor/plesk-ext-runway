# Copyright 2026 Taiizor. Licensed under the MIT License.
"""Scheduled tasks: validation, unit rendering, runs, events and removal, without systemd or Plesk."""

import contextlib
import importlib.machinery
import importlib.util
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ANALYZE = {
    "*:0/5": (0, "  Original form: *:0/5\nNormalized form: *-*-* *:00/5:00\n    Next elapse: Wed 2026-12-09 15:10:00 UTC\n"
                 "       From now: 2min 46s left\n   Iteration #2: Wed 2026-12-09 15:15:00 UTC\n       From now: 7min left\n"),
    "hourly": (0, "  Original form: hourly\nNormalized form: *-*-* *:00:00\n    Next elapse: Wed 2026-12-09 16:00:00 UTC\n"
                  "   Iteration #2: Wed 2026-12-09 17:00:00 UTC\n"),
    # systemd before 250 prints "Iter. #2".
    "daily": (0, "  Original form: daily\nNormalized form: *-*-* 00:00:00\n    Next elapse: Thu 2026-12-10 00:00:00 UTC\n"
                 "        Iter. #2: Fri 2026-12-11 00:00:00 UTC\n"),
    "*:*:0/10": (0, "  Original form: *:*:0/10\n    Next elapse: Wed 2026-12-09 15:07:20 UTC\n"
                    "   Iteration #2: Wed 2026-12-09 15:07:30 UTC\n"),
    "2020-01-01": (0, "  Original form: 2020-01-01\nNormalized form: 2020-01-01 00:00:00\n    Next elapse: never\n"),
    "2030-01-01": (0, "  Original form: 2030-01-01\n    Next elapse: Tue 2030-01-01 00:00:00 UTC\n"),
    "bogus": (1, "Failed to parse calendar specification 'bogus': Invalid argument\n"),
}


@unittest.skipUnless(sys.platform.startswith("linux"), "Linux helper contracts")
class ScheduleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = Path(__file__).resolve().parents[1] / "src/sbin/runway-helper"
        loader = importlib.machinery.SourceFileLoader("runway_schedules_test", str(path))
        cls.h = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cls.h)

    def setUp(self):
        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        self.root = Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        self.home = self.root / "home"
        (self.home / "apps/api").mkdir(parents=True)
        self.pw = SimpleNamespace(pw_name="fixture", pw_uid=os.getuid(), pw_gid=os.getgid(), pw_dir=str(self.home))
        self.state = {"domain_id": 17, "domain": "api.test", "sysuser": "fixture", "app_root": "apps/api",
                      "app_dir": str(self.home / "apps/api"), "runtime": "binary", "toolchain": "", "listen": "tcp",
                      "port": 25001, "build_cmd": "", "start_cmd": "./app", "env": {"API_KEY": "super-secret-token"},
                      "enabled": True, "suspended": False, "stopped": False, "tampered": False, "slot": "",
                      "switch": None, "zero_downtime": False, "limits": {}, "build_limits": {}, "build_timeout": 60}
        self.units = self.root / "units"
        for name, value in {"SCHEDULES_CONFIG_DIR": "schedules-config", "SCHEDULES_STATE_DIR": "schedules-state",
                            "UNIT_DIR": "units", "LOCK_DIR": "locks", "APPS_DIR": "apps", "OPS_CONFIG_DIR": "ops-config",
                            "OPS_DATA_DIR": "ops-data", "ISOLATION_CONFIG_DIR": "isolation", "JOBS_DIR": "jobs"}.items():
            (self.root / value).mkdir(exist_ok=True)
            self.stack.enter_context(mock.patch.object(self.h, name, str(self.root / value)))
        self.systemctl = self.stack.enter_context(mock.patch.object(
            self.h, "systemctl", return_value=SimpleNamespace(returncode=0, stdout="", stderr="")))
        self.active = self.stack.enter_context(mock.patch.object(self.h, "unit_is_active", return_value=False))
        self.enabled = self.stack.enter_context(mock.patch.object(self.h, "unit_enabled", return_value=False))
        self.stack.enter_context(mock.patch.object(self.h, "cached_systemd_version", return_value=255))
        self.analyze = self.stack.enter_context(mock.patch.object(self.h, "run", side_effect=self.fake_run))
        self.stack.enter_context(mock.patch.object(self.h, "load_app_state", side_effect=lambda _id: (dict(self.state), self.pw)))
        self.events = []
        self.stack.enter_context(mock.patch.object(self.h, "ops_event",
                                                   side_effect=lambda state, event, detail=None: self.events.append((event, detail))))

    def fake_run(self, cmd, **kwargs):
        if cmd[:4] != ["systemd-analyze", "calendar", "--iterations=2", "--"] or len(cmd) != 5:
            raise AssertionError("unexpected command %r" % (cmd,))
        self.assertEqual("UTC", kwargs["env"]["TZ"])
        code, out = ANALYZE.get(cmd[4], (1, ""))
        return SimpleNamespace(returncode=code, stdout=out if code == 0 else "", stderr=out if code else "")

    def task(self, **changes):
        task = {"name": "Cleanup", "command": "php artisan cleanup", "schedule": "hourly", "timeout": 600, "enabled": True}
        task.update(changes)
        return task

    def stored(self, *tasks):
        tasks = [dict(self.task(), id=index + 1, **changes) for index, changes in enumerate(tasks)]
        self.h.schedule_store(17, tasks)
        return tasks

    def unit_names(self):
        return sorted(path.name for path in self.units.iterdir())

    def calls(self):
        return [call.args for call in self.systemctl.call_args_list]

    def test_expressions_are_checked_by_systemd_without_a_shell(self):
        self.assertEqual(("*:0/5", "2026-12-09T15:10:00+00:00"), self.h.schedule_check("  *:0/5 "))
        self.analyze.assert_called_once()
        self.assertEqual(("daily", "2026-12-10T00:00:00+00:00"), self.h.schedule_check("daily"))
        # A single elapse (a fixed date) has no interval to check.
        self.assertEqual("2030-01-01", self.h.schedule_check("2030-01-01")[0])
        for value, code in (("*:*:0/10", "schedule_too_frequent"), ("bogus", "schedule_invalid"),
                            ("2020-01-01", "schedule_invalid")):
            with self.subTest(value=value), self.assertRaises(self.h.HelperError) as caught:
                self.h.schedule_check(value)
            self.assertEqual(code, caught.exception.code)
        self.analyze.reset_mock()
        for value in ("%n", "hourly\nExecStart=/bin/sh", "-h", "x" * 129, "a;b", "", "  ", "it's", None, 5, "\\x"):
            with self.subTest(value=value), self.assertRaises(self.h.HelperError):
                self.h.schedule_check(value)
        self.analyze.assert_not_called()
        with mock.patch.object(self.h, "cached_systemd_version", return_value=239), self.assertRaises(self.h.HelperError):
            self.h.schedule_check("hourly")

    def test_task_fields_are_validated_and_ids_stay_stable(self):
        previous = [dict(self.task(), id=1), dict(self.task(), id=2)]
        tasks = self.h.schedule_validate([dict(self.task(), id=2), dict(self.task(), id=2), self.task(name=" New ", timeout="30"),
                                          dict(self.task(), id=99, enabled=False)], previous)
        # A stored id is kept once; new tasks never inherit an id of the previous configuration.
        self.assertEqual([2, 3, 4, 5], [task["id"] for task in tasks])
        self.assertEqual(("New", 30), (tasks[2]["name"], tasks[2]["timeout"]))
        self.assertEqual(600, self.h.schedule_validate([self.task(timeout=None)], [])[0]["timeout"])
        self.assertEqual([], self.h.schedule_validate([], previous))
        invalid = [self.task(name=""), self.task(name="x" * 61), self.task(name="a\x07b"), self.task(name=5),
                   self.task(command=""), self.task(command="echo\nrm"), self.task(command="x" * 1001),
                   self.task(timeout=9), self.task(timeout=21601), self.task(timeout="abc"), self.task(timeout=True),
                   self.task(enabled="yes"), self.task(schedule="*:*:0/10"), dict(self.task(), extra=1), "task"]
        for value in invalid:
            with self.subTest(value=value), self.assertRaises(self.h.HelperError):
                self.h.schedule_validate([value], [])
        with self.assertRaises(self.h.HelperError) as caught:
            self.h.schedule_validate([self.task()] * 11, [])
        self.assertEqual("schedule_count", caught.exception.code)
        with self.assertRaises(self.h.HelperError):
            self.h.schedule_validate({"name": "x"}, [])

    def test_units_are_rendered_synced_and_stale_ones_removed(self):
        tasks = self.stored({}, {"enabled": False, "schedule": "*:0/5", "timeout": 30})
        for name in ("runway-task-17-5.timer", "runway-task-17-5.service", "runway-task-170-1.service"):
            (self.units / name).write_text("[Unit]\n")
        self.h.schedule_sync_units(self.state, tasks)
        self.assertEqual(["runway-task-17-1.service", "runway-task-17-1.timer", "runway-task-17-2.service",
                          "runway-task-170-1.service"], self.unit_names())
        service = (self.units / "runway-task-17-1.service").read_text()
        for line in ("Type=oneshot", "ExecStart=/opt/runway/bin/runway-helper _schedule 17 1", "TimeoutStartSec=720",
                     "TasksMax=4096", "Nice=10"):
            self.assertIn(line + "\n", service)
        self.assertNotIn("artisan", service)
        timer = (self.units / "runway-task-17-1.timer").read_text()
        for line in ("OnCalendar=hourly", "AccuracySec=1s", "Persistent=false", "Unit=runway-task-17-1.service",
                     "WantedBy=timers.target"):
            self.assertIn(line + "\n", timer)
        calls = self.calls()
        self.assertIn(("disable", "--now", "runway-task-17-5.timer"), calls)
        self.assertIn(("stop", "runway-task-17-5.service"), calls)
        self.assertLess(calls.index(("daemon-reload",)), calls.index(("enable", "runway-task-17-1.timer")))
        self.assertIn(("restart", "runway-task-17-1.timer"), calls)
        self.assertNotIn(("enable", "runway-task-17-2.timer"), calls)
        # Unchanged and active: nothing to do.
        self.systemctl.reset_mock()
        self.enabled.return_value = self.active.return_value = True
        self.h.schedule_sync_units(self.state, tasks)
        self.assertEqual([], self.calls())
        # A re-render (write_units) follows the build limits of the application.
        wanted, changed = self.h.schedule_write_units(dict(self.state, build_limits={"memory_mb": 256}))
        self.assertEqual(["runway-task-17-1.service", "runway-task-17-2.service"], sorted(changed))
        self.assertIn("MemoryMax=256M\n", (self.units / "runway-task-17-2.service").read_text())
        self.assertEqual(3, len(wanted))

    def test_save_stores_configuration_and_prunes_records_of_removed_tasks(self):
        self.stored({}, {"name": "Old"})
        state_dir = Path(self.h.schedule_state_dir(17))
        state_dir.mkdir(parents=True)
        for name in ("1.json", "1.log", "2.json", "2.log", "2.request"):
            (state_dir / name).write_text("{}")
        lock = mock.Mock()
        with mock.patch.object(self.h, "deploy_lock", return_value=lock), \
                mock.patch.object(self.h, "unit_show", return_value={}):
            result = self.h.cmd_schedules({"domain_id": 17, "action": "save",
                                           "schedules": [dict(self.task(name="Kept"), id=1), self.task(schedule="*:0/5")]})
        lock.release.assert_called_once()
        self.assertEqual([(1, "Kept"), (3, "Cleanup")], [(task["id"], task["name"]) for task in result["schedules"]])
        self.assertEqual(["1.json", "1.log"], sorted(os.listdir(state_dir)))
        self.assertEqual(result["schedules"], self.h.schedule_tasks(17))
        self.assertEqual(0o600, os.stat(self.h.schedule_config_path(17)).st_mode & 0o777)
        self.assertNotIn("runway-task-17-2.timer", self.unit_names())
        with mock.patch.object(self.h, "deploy_lock", return_value=lock), \
                mock.patch.object(self.h, "unit_show", return_value={}):
            self.assertEqual([], self.h.cmd_schedules({"domain_id": 17, "action": "save", "schedules": []})["schedules"])
        self.assertFalse(os.path.exists(self.h.schedule_config_path(17)))
        self.assertFalse(state_dir.exists())
        self.assertEqual([], [name for name in self.unit_names() if name.startswith("runway-task-17-")])

    def test_run_records_redacted_output_tail_and_reports_failure(self):
        self.stored({})
        raw = "x" * (70 * 1024) + "\nkey=super-secret-token\n"
        with mock.patch.object(self.h, "task_command", return_value=(["/bin/true"], {})) as command, \
                mock.patch.object(self.h, "_run_bounded_task", return_value=(3, raw, False, True, 1.5)) as runner, \
                contextlib.redirect_stdout(io.StringIO()):
            self.h.internal_schedule(17, 1)
        self.assertEqual("php artisan cleanup", command.call_args[0][3])
        self.assertTrue(runner.call_args.kwargs["keep_tail"])
        self.assertEqual(600, runner.call_args[0][2])
        record = self.h.schedule_record(17, 1)
        self.assertEqual((3, False, True, False, "timer", None), (record["exit_code"], record["ok"], record["truncated"],
                                                                 record["timed_out"], record["trigger"], record["skipped"]))
        log = Path(self.h.schedule_state_dir(17), "1.log")
        self.assertLessEqual(log.stat().st_size, self.h.SCHEDULE_OUTPUT_CAP)
        self.assertEqual(0o600, log.stat().st_mode & 0o777)
        text = log.read_text()
        self.assertIn("key=[REDACTED]", text)
        self.assertNotIn("super-secret", text)
        self.assertEqual([("schedule_failed", {"task": "Cleanup", "exit_code": 3, "timed_out": False, "duration_seconds": 1.5})],
                         self.events)
        # A successful run sends nothing; a timeout counts as a failure.
        self.events.clear()
        with mock.patch.object(self.h, "task_command", return_value=(["/bin/true"], {})), \
                mock.patch.object(self.h, "_run_bounded_task", return_value=(0, "ok\n", False, False, 0.2)), \
                contextlib.redirect_stdout(io.StringIO()):
            self.h.internal_schedule(17, 1)
        self.assertEqual(([], True, "ok\n"), (self.events, self.h.schedule_record(17, 1)["ok"], log.read_text()))
        with mock.patch.object(self.h, "task_command", return_value=(["/bin/true"], {})), \
                mock.patch.object(self.h, "_run_bounded_task", return_value=(-1, "", True, False, 600.0)), \
                contextlib.redirect_stdout(io.StringIO()):
            self.h.internal_schedule(17, 1)
        self.assertEqual([("schedule_failed", {"task": "Cleanup", "exit_code": -1, "timed_out": True, "duration_seconds": 600.0})],
                         self.events)

    def test_runs_are_skipped_while_the_application_cannot_run(self):
        self.stored({})
        for changes, reason in (({"enabled": False}, "disabled"), ({"suspended": True}, "suspended"),
                                ({"stopped": True}, "stopped"), ({"tampered": True}, "stopped"), ({}, "deployment")):
            self.state = dict(self.state, **dict({"enabled": True, "suspended": False, "stopped": False, "tampered": False}, **changes))
            self.active.return_value = reason == "deployment"
            with self.subTest(reason=reason), \
                    mock.patch.object(self.h, "schedule_execute", side_effect=AssertionError("must not run")), \
                    contextlib.redirect_stdout(io.StringIO()):
                self.h.internal_schedule(17, 1)
                self.assertEqual(reason, self.h.schedule_record(17, 1)["skipped"])
        self.assertEqual([], self.events)
        # A removed task or application runs nothing and records nothing.
        with mock.patch.object(self.h, "schedule_execute", side_effect=AssertionError("must not run")):
            self.h.internal_schedule(17, 9)
            with mock.patch.object(self.h, "load_app_state", side_effect=self.h.HelperError("removed")):
                self.h.internal_schedule(17, 1)

    def test_run_now_starts_the_service_and_records_the_actor(self):
        self.stored({}, {"name": "Second"})
        with self.assertRaises(self.h.HelperError):
            self.h.cmd_schedules({"domain_id": 17, "action": "run", "index": 0})  # no service rendered yet
        (self.units / "runway-task-17-1.service").write_text("[Service]\n")
        with mock.patch.object(self.h, "unit_show", return_value={}):
            result = self.h.cmd_schedules({"domain_id": 17, "action": "run", "index": 0, "id": 1, "actor": "admin"})
        self.assertEqual(1, result["started"])
        self.assertIn(("start", "--no-block", "runway-task-17-1.service"), self.calls())
        for payload in ({"index": 0, "id": 2}, {"index": 2}, {"index": -1}, {"index": "x"}):
            with self.subTest(payload=payload), self.assertRaises(self.h.HelperError):
                self.h.cmd_schedules(dict(payload, domain_id=17, action="run"))
        self.active.return_value = True
        with self.assertRaises(self.h.HelperError) as caught:
            self.h.cmd_schedules({"domain_id": 17, "action": "run", "index": 0})
        self.assertEqual("schedule_running", caught.exception.code)
        self.active.return_value = False
        # The run consumes the request; a command that cannot start is a failure too.
        with mock.patch.object(self.h, "task_command", side_effect=self.h.HelperError("The configured toolchain is not installed")), \
                contextlib.redirect_stdout(io.StringIO()):
            self.h.internal_schedule(17, 1)
        record = self.h.schedule_record(17, 1)
        self.assertEqual(("manual", "admin", -1, "The configured toolchain is not installed"),
                         (record["trigger"], record["actor"], record["exit_code"], record["error"]))
        self.assertFalse(os.path.exists(os.path.join(self.h.schedule_state_dir(17), "1.request")))
        self.assertEqual("schedule_failed", self.events[0][0])
        output = self.h.cmd_schedules({"domain_id": 17, "action": "output", "index": 0})
        self.assertEqual((1, ""), (output["id"], output["output"]))

    def test_output_buffer_keeps_the_head_or_the_tail(self):
        head = bytearray()
        self.assertFalse(self.h._task_output_append(head, b"abc", 5, False))
        self.assertTrue(self.h._task_output_append(head, b"defg", 5, False))
        self.assertTrue(self.h._task_output_append(head, b"h", 5, False))
        self.assertEqual(b"abcde", bytes(head))
        tail = bytearray()
        self.assertFalse(self.h._task_output_append(tail, b"abc", 5, True))
        self.assertTrue(self.h._task_output_append(tail, b"defg", 5, True))
        self.assertEqual(b"cdefg", bytes(tail))

    def test_removal_and_uninstall_delete_units_configuration_and_records(self):
        self.stored({})
        self.h.schedule_sync_units(self.state)
        Path(self.h.schedule_state_dir(17)).mkdir(parents=True)
        Path(self.h.schedule_state_dir(17), "1.json").write_text("{}")
        inside = str(self.root)

        def remove_quietly(path):
            if str(path).startswith(inside) and os.path.lexists(path):
                os.remove(path)

        self.systemctl.reset_mock()
        with contextlib.ExitStack() as stack:
            for name in ("remove_socket_dir", "remove_link", "remove_include", "ops_remove_metadata", "sync_health_units"):
                stack.enter_context(mock.patch.object(self.h, name))
            stack.enter_context(mock.patch.object(self.h, "remove_quietly", side_effect=remove_quietly))
            self.h.remove_app(17)
        stopped = next(call for call in self.calls() if call[:2] == ("disable", "--now"))
        self.assertIn("runway-task-17-1.timer", stopped)
        self.assertIn("runway-task-17-1.service", stopped)
        self.assertEqual([], self.unit_names())
        self.assertFalse(os.path.exists(self.h.schedule_config_path(17)))
        self.assertFalse(os.path.exists(self.h.schedule_state_dir(17)))
        # Uninstall sweeps task units of every application; reapply-all those without a state.
        for name in ("runway-task-99-1.service", "runway-task-99-1.timer"):
            (self.units / name).write_text("[Unit]\n")
            self.assertTrue(self.h.RE_APP_UNIT_FILE.match(name))
        self.h.schedule_store(99, [dict(self.task(), id=1)])
        self.h.schedule_store(17, [dict(self.task(), id=1)])
        Path(self.h.app_state_path(17)).write_text("{}")
        self.assertEqual([99], self.h.schedule_remove_orphans())
        self.assertEqual([], self.unit_names())
        self.assertFalse(os.path.exists(self.h.schedule_config_path(99)))
        self.assertTrue(os.path.exists(self.h.schedule_config_path(17)))
        (self.units / "runway-task-17-1.timer").write_text("[Unit]\n")
        self.assertEqual(["runway-task-17-1.timer"], self.h.remove_leftover_app_units())

    def test_schedule_failed_is_a_selectable_danger_event_with_labelled_detail(self):
        self.assertIn("schedule_failed", self.h.OPS_EVENTS)
        self.assertEqual(["schedule_failed"], self.h.ops_validate({"notification_events": ["schedule_failed"]})["notification_events"])
        view = self.h.ops_notification_view({"event": "schedule_failed", "domain": "api.test", "time": "2026-12-09T00:00:00Z",
                                             "detail": {"task": "Cleanup", "exit_code": 3, "timed_out": False,
                                                        "duration_seconds": 1.25}})
        self.assertEqual(("Scheduled task failed", "danger"), (view["title"], view["severity"]))
        self.assertIn(("Task", "Cleanup"), view["lines"])
        self.assertIn(("Exit code", "3"), view["lines"])
        self.assertIn(("Timed out", "no"), view["lines"])
        self.assertIn("schedule_failed", self.h.OPS_NOTIFY_THROTTLED)


if __name__ == "__main__":
    unittest.main()
