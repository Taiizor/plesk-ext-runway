# Copyright 2026 Taiizor. Licensed under the MIT License.
"""Additional processes: validation, unit rendering, lifecycle paths, status, metrics and removal,
without systemd or Plesk."""

import contextlib
import importlib.machinery
import importlib.util
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock


@unittest.skipUnless(sys.platform.startswith("linux"), "Linux helper contracts")
class ProcessTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = Path(__file__).resolve().parents[1] / "src/sbin/runway-helper"
        loader = importlib.machinery.SourceFileLoader("runway_processes_test", str(path))
        cls.h = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cls.h)

    def setUp(self):
        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        self.root = Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        self.home = self.root / "home"
        (self.home / "apps/api").mkdir(parents=True)
        self.pw = SimpleNamespace(pw_name="fixture", pw_uid=os.getuid(), pw_gid=os.getgid(), pw_dir=str(self.home))
        for name, value in {"UNIT_DIR": "units", "ENV_DIR": "env", "LOCK_DIR": "locks", "APPS_DIR": "apps",
                            "OPS_CONFIG_DIR": "ops-config", "OPS_DATA_DIR": "ops-data", "ISOLATION_CONFIG_DIR": "isolation",
                            "JOBS_DIR": "jobs", "SCHEDULES_CONFIG_DIR": "schedules-config",
                            "SCHEDULES_STATE_DIR": "schedules-state", "TMPFILES_DIR": "tmpfiles"}.items():
            (self.root / value).mkdir(exist_ok=True)
            self.stack.enter_context(mock.patch.object(self.h, name, str(self.root / value)))
        self.units = self.root / "units"
        self.env = self.root / "env"
        self.systemctl = self.stack.enter_context(mock.patch.object(
            self.h, "systemctl", return_value=SimpleNamespace(returncode=0, stdout="", stderr="")))
        self.active = self.stack.enter_context(mock.patch.object(self.h, "unit_is_active", return_value=False))
        # systemctl show (app-apply asks it which calls are needed): systemd knows none of the units.
        self.stack.enter_context(mock.patch.object(self.h, "unit_show", return_value={}))
        self.stack.enter_context(mock.patch.object(self.h, "cached_systemd_version", return_value=255))
        self.stack.enter_context(mock.patch.object(self.h.grp, "getgrgid", return_value=SimpleNamespace(gr_name="psacln")))
        self.stack.enter_context(mock.patch.object(self.h, "ops_event"))
        self.stack.enter_context(mock.patch.object(self.h, "journal_note"))

    def state(self, listen="tcp", workers=None, **changes):
        payload = {"domain_id": 17, "domain": "api.test", "sysuser": "fixture", "runtime": "binary", "app_root": "apps/api",
                   "start_cmd": "./server --web", "build_cmd": "", "enabled": True, "listen": listen, "port": 25001,
                   "env": {"API_KEY": "super-secret-token"}, "limits": {"memory_mb": 256, "cpu_percent": 50, "tasks": 64}}
        if workers is not None:
            payload["workers"] = workers
        payload.update(changes)
        with mock.patch.object(self.h, "v_sysuser", return_value=self.pw):
            state, _pw = self.h.validate_app(payload)
        return state

    def workers(self):
        return [{"name": "queue", "command": "php artisan queue:work --tries=3", "enabled": True},
                {"name": "tick", "command": "while true; do echo tick; sleep 5; done", "enabled": True},
                {"name": "off", "command": "./never", "enabled": False}]

    def calls(self):
        return [call.args for call in self.systemctl.call_args_list]

    def test_processes_are_validated_like_the_start_command(self):
        self.assertEqual([], self.state()["workers"])
        self.assertEqual([], self.state(workers=[])["workers"])
        state = self.state(workers=[{"name": "queue", "command": "  ./worker  "}])
        self.assertEqual([{"name": "queue", "command": "./worker", "enabled": True}], state["workers"])
        # Workers (listen none) may have additional processes too.
        self.assertEqual(3, len(self.state("none", workers=self.workers())["workers"]))
        invalid = [
            [{"name": "Queue", "command": "x"}], [{"name": "1st", "command": "x"}], [{"name": "a" * 31, "command": "x"}],
            [{"name": "a_b", "command": "x"}], [{"name": "a\n", "command": "x"}], [{"name": "", "command": "x"}],
            [{"name": "a", "command": ""}], [{"name": "a", "command": "x\nExecStartPre=+/bin/sh"}],
            [{"name": "a", "command": "x" * 1001}], [{"name": "a", "command": "x", "enabled": "yes"}],
            [{"name": "a", "command": "x", "extra": 1}], [{"name": "a", "command": "x"}, {"name": "a", "command": "y"}],
            [{"name": "p%d" % index, "command": "x"} for index in range(6)], ["queue"], {"name": "a", "command": "x"}, "queue",
        ]
        for value in invalid:
            with self.subTest(value=value), self.assertRaises(self.h.HelperError):
                self.h.v_processes(value)
        self.assertEqual([], self.h.stored_processes({"workers": [{"name": "Bad"}]}))
        self.assertEqual("runway-app-17-proc-queue.service", self.h.process_unit(17, "queue"))

    def test_app_unit_and_environment_are_identical_with_and_without_processes(self):
        for listen in ("tcp", "unix", "none"):
            with self.subTest(listen=listen):
                plain, extra = self.state(listen), self.state(listen, workers=self.workers())
                self.assertEqual(self.h.render_app_unit(plain, self.pw), self.h.render_app_unit(extra, self.pw))
                self.assertEqual(self.h.render_env_file(plain, self.pw), self.h.render_env_file(extra, self.pw))
                self.assertEqual(self.h.render_deploy_service(plain), self.h.render_deploy_service(extra))
        # Without processes no process file is written, and nothing is stopped.
        self.assertFalse(self.h.write_process_units(self.state(), self.pw))
        self.assertEqual([], list(self.units.iterdir()) + list(self.env.iterdir()))
        self.systemctl.assert_not_called()

    def test_process_units_carry_the_application_settings_without_a_listener(self):
        state = self.state("unix", workers=self.workers())
        proc = state["workers"][0]
        unit = self.h.render_process_unit(self.h.process_view(state, proc), self.pw)
        app = self.h.render_app_unit(state, self.pw)
        for line in ("User=fixture", "Group=psacln", "WorkingDirectory=%s" % state["app_dir"],
                     "EnvironmentFile=%s/17-proc-queue.env" % self.env, "Environment=RUNWAY_PROCESS=queue",
                     "ExecStart=/bin/bash -c ${RUNWAY_START_CMD}", "Restart=always", "RestartSec=3",
                     "StartLimitIntervalSec=120", "StartLimitBurst=10", "SyslogIdentifier=runway-app-17-proc-queue",
                     "SocketBindDeny=any", "MemoryMax=256M", "CPUQuota=50%", "TasksMax=64", "MemoryPressureWatch=off",
                     "NoNewPrivileges=yes", "ProtectKernelTunables=yes", "IPAccounting=yes", "WantedBy=multi-user.target"):
            self.assertIn(line + "\n", unit)
        # The hardening of the application unit, line for line.
        hardening = [line for line in app.splitlines() if line.startswith(("Limit", "NoNew", "Private", "Protect", "Restrict",
                                                                           "LockPersonality", "Memory", "CPU", "Tasks", "IO",
                                                                           "BlockIO", "IPAccounting"))]
        self.assertEqual(hardening, [line for line in unit.splitlines() if line in hardening])
        # No listener, no socket, no customer text and no root-privileged Exec line.
        self.assertNotIn("ExecStartPre", unit)
        self.assertNotIn("SocketBindAllow", unit)
        self.assertNotIn("artisan", unit)
        self.assertNotIn("super-secret-token", unit)
        self.assertNotRegex(unit, r"(?m)^Exec\w*=[-@:+!]*[+!]")
        env = self.h.render_env_file(self.h.process_view(state, proc), self.pw)
        self.assertIn('RUNWAY_START_CMD="php artisan queue:work --tries=3"\n', env)
        self.assertIn('RUNWAY_PROCESS="queue"\n', env)
        self.assertIn('API_KEY="super-secret-token"\n', env)
        self.assertNotIn("RUNWAY_SLOT", env)

    def test_processes_follow_the_live_slot_and_release(self):
        state = self.state("tcp", workers=self.workers(), zero_downtime=True)
        state.update(slot="b", port_a=25001, port_b=25002)
        env = self.h.render_env_file(self.h.process_view(state, state["workers"][0]), self.pw)
        self.assertIn('PORT="25002"\n', env)
        self.assertNotIn("RUNWAY_SLOT", env)
        release = str(self.home / ".runway/releases/17/r1")
        with mock.patch.object(self.h, "ops_release_state",
                               return_value={"source": state["app_dir"], "sysuser": "fixture", "slots": {"b": "r1"}}), \
                mock.patch.object(self.h, "ops_valid_release", side_effect=lambda value: value), \
                mock.patch.object(self.h, "v_sysuser", return_value=self.pw):
            unit = self.h.render_process_unit(self.h.process_view(state, state["workers"][0]), self.pw)
        self.assertIn("WorkingDirectory=%s\n" % release, unit)

    def test_isolated_processes_use_the_isolation_launcher(self):
        state = self.state("unix", workers=self.workers())
        options = {"enabled": True, "network": "shared", "writable_paths": ["tmp"], "socket_paths": []}
        with mock.patch.object(self.h, "isolation_options", return_value=options):
            view = self.h.process_view(state, state["workers"][1])
            unit = self.h.render_process_unit(view, self.pw)
            env = self.h.render_env_file(view, self.pw)
        self.assertIn("ExecStart=%s _isolate " % self.h.HELPER_COPY, unit)
        self.assertIn("ProtectKernelTunables=no\n", unit)
        self.assertNotIn("tick", unit.replace("runway-app-17-proc-tick", "").replace("process tick", "").replace("17-proc-tick.env", "").replace("RUNWAY_PROCESS=tick", ""))
        self.assertIn("RUNWAY_ISOLATION_PARTS=", env)
        self.assertNotIn("RUNWAY_START_CMD", env)

    def test_write_units_renders_enabled_processes_and_removes_stale_ones(self):
        state = self.state(workers=self.workers())
        for name in ("runway-app-17-proc-gone.service", "runway-app-17-proc-off.service", "runway-app-170-proc-other.service"):
            (self.units / name).write_text("[Unit]\n")
        for name in ("17-proc-gone.env", "17-proc-off.env", "170-proc-other.env", "17.env"):
            (self.env / name).write_text("X=1\n")
        self.assertTrue(self.h.write_process_units(state, self.pw))
        self.assertEqual(["runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service", "runway-app-170-proc-other.service"],
                         sorted(path.name for path in self.units.iterdir()))
        self.assertEqual(["17-proc-queue.env", "17-proc-tick.env", "17.env", "170-proc-other.env"],
                         sorted(path.name for path in self.env.iterdir()))
        self.assertEqual(0o600, (self.env / "17-proc-queue.env").stat().st_mode & 0o777)
        self.assertIn(("disable", "--now", "runway-app-17-proc-gone.service", "runway-app-17-proc-off.service"), self.calls())
        self.systemctl.reset_mock()
        self.assertFalse(self.h.write_process_units(state, self.pw))
        self.systemctl.assert_not_called()
        # write_units() includes them.
        self.h.write_units(self.state(workers=[]), self.pw)
        self.assertEqual(["runway-app-170-proc-other.service"],
                         sorted(path.name for path in self.units.iterdir() if "-proc-" in path.name))

    def test_start_stop_and_restart_include_the_processes(self):
        state = self.state(workers=self.workers())
        with mock.patch.object(self.h, "prepare_start"), mock.patch.object(self.h, "update_state_flags"):
            for action, verb in (("start", "start"), ("restart", "restart"), ("recover", "start")):
                self.systemctl.reset_mock()
                self.h._classic_app_action(dict(state), self.pw, action, {})
                self.assertIn((verb, "--no-block", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"),
                              self.calls(), action)
                self.assertIn(("enable", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"), self.calls())
            self.systemctl.reset_mock()
            self.h._classic_app_action(dict(state), self.pw, "stop", {})
        self.assertIn(("disable", "--now", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"), self.calls())
        # Nothing starts while the application is stopped, disabled or suspended.
        for flags in ({"stopped": True}, {"tampered": True}, {"enabled": False}, {"suspended": True}):
            self.systemctl.reset_mock()
            self.assertEqual([], self.h.processes_start(dict(state, **flags), self.pw, restart=True))
            self.assertFalse([call for call in self.calls() if call[0] in ("start", "restart", "enable")], flags)

    def test_app_apply_starts_stops_and_enables_processes(self):
        state = self.state(workers=self.workers())
        with mock.patch.object(self.h, "call_as_user"), mock.patch.object(self.h, "prepare_start"), \
                mock.patch.object(self.h, "ensure_layout"), \
                mock.patch.object(self.h, "allocate_port", return_value=25001), \
                mock.patch.object(self.h, "trigger_mtimes", return_value={}), \
                mock.patch.object(self.h, "remove_socket_dir"):
            self.h._classic_app_apply(dict(state), self.pw, True, True, True)
            self.assertIn(("restart", "--no-block", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"), self.calls())
            # A build follows (start=False): enabled now, started by the deployment.
            self.systemctl.reset_mock()
            self.h._classic_app_apply(dict(state), self.pw, False, False, True)
            self.assertIn(("enable", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"), self.calls())
            self.assertFalse([call for call in self.calls() if call[:2] in (("start", "--no-block"), ("restart", "--no-block"))
                              and "runway-app-17-proc-queue.service" in call])
            for changes in ({"enabled": False}, {"suspended": True}):
                self.systemctl.reset_mock()
                self.h._classic_app_apply(dict(state, **changes), self.pw, True, True, True)
                self.assertIn(("disable", "--now", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"),
                              self.calls(), changes)

    def test_deployments_restart_the_processes_unless_the_application_was_stopped(self):
        state = self.state(workers=self.workers())
        self.h.write_process_units(state, self.pw)
        log = mock.Mock()
        with mock.patch.object(self.h, "load_app_state", return_value=(dict(state), self.pw)):
            self.assertIsNone(self.h.deploy_restart_processes(17, log))
        self.assertIn(("restart", "--no-block", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"), self.calls())
        log.line.assert_called_with("Restarted the additional processes: queue, tick")
        self.systemctl.reset_mock()
        with mock.patch.object(self.h, "load_app_state", return_value=(dict(state, stopped=True), self.pw)):
            self.assertIsNone(self.h.deploy_restart_processes(17, log))
        self.assertFalse([call for call in self.calls() if call[0] == "restart"])
        # A failure is a warning: the new version of the web process serves.
        with mock.patch.object(self.h, "load_app_state", return_value=(dict(state), self.pw)), \
                mock.patch.object(self.h, "processes_start", side_effect=self.h.HelperError("unit missing")):
            self.assertIn("unit missing", self.h.deploy_restart_processes(17, log))

    def test_zero_downtime_paths_restart_the_processes_in_place(self):
        state = self.state("unix", workers=self.workers(), zero_downtime=True)
        state.update(slot="a")
        self.h.write_process_units(state, self.pw)
        with mock.patch.object(self.h, "update_state_flags"):
            self.h._zd_app_action(dict(state), self.pw, "stop", False)
        self.assertIn(("disable", "--now", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"), self.calls())
        self.systemctl.reset_mock()
        self.active.return_value = True
        with mock.patch.object(self.h, "zd_plain_restart", return_value=(dict(state), "runway-app-17-a.service")) as plain:
            self.h._zd_app_action(dict(state), self.pw, "restart", True)
        plain.assert_called_once()
        self.assertIn(("restart", "--no-block", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"), self.calls())
        # Restart of a switchable application: the switch job restarts the processes after the switch.
        self.systemctl.reset_mock()
        with mock.patch.object(self.h, "start_deploy_job", return_value={"job": "deploy-17"}), \
                mock.patch.object(self.h, "zd_switchable", return_value=True):
            self.assertEqual("deploy-17", self.h._zd_app_action(dict(state), self.pw, "restart", False)["job"])
        self.assertFalse([call for call in self.calls() if call[0] in ("start", "restart")])
        # The deploy job's plain restart (e.g. restart_plain) restarts them after the web process.
        log = mock.Mock()
        with mock.patch.object(self.h, "zd_plain_restart", return_value=(dict(state), "runway-app-17-a.service")), \
                mock.patch.object(self.h, "restart_and_check", return_value=(True, None)), \
                mock.patch.object(self.h, "deploy_restart_processes", return_value=None) as restart:
            self.assertEqual((True, None), self.h.zd_restart(dict(state, restart_plain=True), self.pw, "deploy-17", log))
        restart.assert_called_once_with(17, log)

    def test_containment_and_removal_cover_the_processes(self):
        state = self.state("unix", workers=self.workers())
        self.h.write_process_units(state, self.pw)
        self.h.write_json(self.h.app_state_path(17), state)
        self.systemctl.reset_mock()
        with mock.patch.object(self.h, "unlink_socket_entry"):
            self.h.contain_tampering(dict(state), "a symbolic link")
        self.assertIn(("disable", "--now", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"), self.calls())
        self.systemctl.reset_mock()
        with mock.patch.object(self.h, "remove_socket_dir"), mock.patch.object(self.h, "remove_link"), \
                mock.patch.object(self.h, "remove_include"), mock.patch.object(self.h, "sync_health_units"), \
                mock.patch.object(self.h, "ops_remove_metadata"):
            self.h.remove_app(17)
        stopped = [unit for call in self.calls() if call[:2] == ("disable", "--now") for unit in call[2:]]
        self.assertIn("runway-app-17-proc-queue.service", stopped)
        self.assertIn("runway-app-17-proc-tick.service", stopped)
        self.assertEqual([], [path.name for path in self.units.iterdir()] + [path.name for path in self.env.iterdir()])
        for name in ("runway-app-17-proc-queue.service", "runway-app-1-proc-a-b.service"):
            self.assertTrue(self.h.RE_APP_UNIT_FILE.match(name), name)
        for name in ("runway-app-17-proc-Q.service", "runway-app-17-proc-.service", "runway-app-17-proc-a.timer"):
            self.assertFalse(self.h.RE_APP_UNIT_FILE.match(name), name)

    def test_status_metrics_and_logs_include_the_processes(self):
        state = self.state(workers=self.workers())
        self.assertEqual(["runway-app-17.service", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"],
                         self.h.metric_app_units(17, state))
        self.assertEqual(["runway-app-17.service"], self.h.metric_app_units(17, self.state()))
        shown = {"runway-app-17-proc-queue.service": {"ActiveState": "active", "SubState": "running", "MainPID": "4242",
                                                      "MemoryCurrent": "1048576", "NRestarts": "2", "Result": "success"},
                 "runway-app-17-proc-tick.service": {"ActiveState": "failed", "SubState": "failed", "MainPID": "0",
                                                     "MemoryCurrent": "[not set]", "NRestarts": "10", "Result": "exit-code"}}
        info = self.h.processes_info(state, shown)
        self.assertEqual(["queue", "tick", "off"], [item["name"] for item in info])
        self.assertEqual((4242, 1048576, 2, False), (info[0]["pid"], info[0]["memory_bytes"], info[0]["restarts"], info[0]["start_limit_hit"]))
        self.assertTrue(info[1]["start_limit_hit"])
        self.assertFalse(info[2]["enabled"])
        self.h.write_json(self.h.app_state_path(17), state)
        with mock.patch.object(self.h, "capped_output", return_value="") as journal:
            self.h.cmd_app_logs({"domain_id": 17, "kind": "app"})
        command = journal.call_args.args[0]
        for unit in ("runway-app-17.service", "runway-app-17-proc-queue.service", "runway-app-17-proc-off.service"):
            self.assertIn(unit, command)
        with mock.patch.object(self.h, "unit_show", return_value=shown), \
                mock.patch.object(self.h, "job_get_status", return_value=None), \
                mock.patch.object(self.h, "health_watch_status", return_value=None), \
                mock.patch.object(self.h, "listener_info", return_value=("ok", "", "ok", {})), \
                mock.patch.object(self.h, "record_app_metric_sample"):
            status = self.h.app_status(17, dict(state))
        self.assertEqual(["queue", "tick", "off"], [item["name"] for item in status["processes"]])
        # The application's own unit, for the "Technical details" of the console (administrators only).
        self.assertEqual("runway-app-17.service", status["service"]["unit"])
        self.assertEqual({"name", "enabled", "unit", "active_state", "sub_state", "pid", "memory_bytes", "memory_used_bytes",
                          "memory_cache_bytes", "restarts", "started_iso"}, set(status["processes"][0]))
        with mock.patch.object(self.h, "unit_show", return_value=shown), mock.patch.object(self.h, "reconcile_paused", return_value=False):
            listed = self.h.cmd_apps_list({})["apps"][0]
        self.assertEqual(1048576, listed["memory_bytes"])
        self.assertEqual([False, True, False], [item["start_limit_hit"] for item in listed["processes"]])


if __name__ == "__main__":
    unittest.main()
