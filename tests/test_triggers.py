# Copyright 2026 Taiizor. Licensed under the MIT License.
"""The trigger watchers (one .path unit per trigger file, docs/UI-REDESIGN.md Q16) and the systemctl
calls of app-apply (H10: a live save makes only the calls that change something), without systemd."""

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

APP = "runway-app-17.service"
DEPLOY = "runway-deploy-17.service"
WATCH_DEPLOY = "runway-deploy-17.path"
WATCH_RESTART = "runway-deploy-17-restart.path"
ON = {"UnitFileState": "enabled", "ActiveState": "active", "NeedDaemonReload": "no"}
OFF = {"UnitFileState": "disabled", "ActiveState": "inactive", "NeedDaemonReload": "no"}
# What systemctl show says about a unit whose file systemd has not loaded yet.
UNKNOWN = {"UnitFileState": "", "ActiveState": "inactive", "NeedDaemonReload": "no"}


@unittest.skipUnless(sys.platform.startswith("linux"), "Linux helper contracts")
class TriggerWatcherTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = Path(__file__).resolve().parents[1] / "src/sbin/runway-helper"
        loader = importlib.machinery.SourceFileLoader("runway_triggers_test", str(path))
        cls.h = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cls.h)

    def setUp(self):
        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        self.root = Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        self.home = self.root / "home"
        for rel in ("apps/api", "apps/other"):
            (self.home / rel).mkdir(parents=True)
        self.pw = SimpleNamespace(pw_name="fixture", pw_uid=os.getuid(), pw_gid=os.getgid(), pw_dir=str(self.home))
        for name, value in {"UNIT_DIR": "units", "ENV_DIR": "env", "LOCK_DIR": "locks", "APPS_DIR": "apps",
                            "OPS_CONFIG_DIR": "ops-config", "OPS_DATA_DIR": "ops-data", "ISOLATION_CONFIG_DIR": "isolation",
                            "JOBS_DIR": "jobs", "SCHEDULES_CONFIG_DIR": "schedules-config",
                            "SCHEDULES_STATE_DIR": "schedules-state", "TMPFILES_DIR": "tmpfiles",
                            "RERENDER_DIR": "rerender"}.items():
            (self.root / value).mkdir(exist_ok=True)
            self.stack.enter_context(mock.patch.object(self.h, name, str(self.root / value)))
        self.units = self.root / "units"
        self.systemctl = self.stack.enter_context(mock.patch.object(
            self.h, "systemctl", return_value=SimpleNamespace(returncode=0, stdout="", stderr="")))
        self.stack.enter_context(mock.patch.object(self.h, "unit_is_active", return_value=False))
        # systemctl show: what systemd reports about each unit (self.facts; a unit it does not
        # know: UNKNOWN). Every call is recorded.
        self.facts = {}
        self.show = self.stack.enter_context(mock.patch.object(
            self.h, "unit_show", side_effect=lambda units, props: {unit: dict(self.facts.get(unit, UNKNOWN)) for unit in units}))
        self.stack.enter_context(mock.patch.object(self.h, "cached_systemd_version", return_value=255))
        self.stack.enter_context(mock.patch.object(self.h.grp, "getgrgid", return_value=SimpleNamespace(gr_name="psacln")))
        self.stack.enter_context(mock.patch.object(self.h, "ops_event"))
        self.stack.enter_context(mock.patch.object(self.h, "journal_note"))
        self.stack.enter_context(mock.patch.object(self.h, "v_sysuser", return_value=self.pw))
        # What app-apply does as the customer or outside the units.
        for name in ("call_as_user", "prepare_start", "ensure_layout", "remove_socket_dir", "web_server_group"):
            self.stack.enter_context(mock.patch.object(self.h, name))
        self.stack.enter_context(mock.patch.object(self.h, "allocate_port", return_value=25001))
        self.stack.enter_context(mock.patch.object(self.h, "trigger_mtimes", return_value={"deploy": None, "restart": None}))

    def state(self, **changes):
        payload = {"domain_id": 17, "domain": "api.test", "sysuser": "fixture", "runtime": "binary", "app_root": "apps/api",
                   "start_cmd": "./server --web", "build_cmd": "", "enabled": True, "listen": "tcp", "port": 25001,
                   "auto_deploy": True, "env": {"API_KEY": "secret-value"}, "limits": {}}
        payload.update(changes)
        state, _pw = self.h.validate_app(payload)
        return state

    def calls(self):
        return [call.args for call in self.systemctl.call_args_list]

    def running(self, **facts):
        """The application runs with both watchers on (facts of single units can be replaced)."""
        self.facts = {APP: dict(ON), WATCH_DEPLOY: dict(ON), WATCH_RESTART: dict(ON)}
        self.facts.update(facts)

    def apply(self, state, restart=False, start=False, resume=True):
        self.systemctl.reset_mock()
        return self.h._classic_app_apply(dict(state), self.pw, restart, start, resume)

    def installed(self, state):
        """The units of `state` on disk, as a previous apply left them."""
        self.h.write_json(self.h.app_state_path(17), state)
        self.h.write_units(state, self.pw)

    # --- one watcher per trigger file -------------------------------------------------------------

    def test_each_trigger_file_has_its_own_watcher_that_starts_the_deploy_unit(self):
        state = self.state()
        units = self.h.render_deploy_paths(state)
        self.assertEqual([WATCH_DEPLOY, WATCH_RESTART], [unit for unit, _text in units])
        self.assertEqual([WATCH_DEPLOY, WATCH_RESTART], self.h.trigger_units(17))
        for (unit, text), trigger in zip(units, ("tmp/deploy.txt", "tmp/restart.txt")):
            lines = text.splitlines()
            self.assertEqual(["PathChanged=%s/%s" % (state["app_dir"], trigger)],
                             [line for line in lines if line.startswith("Path")], unit)
            self.assertIn("Unit=%s" % DEPLOY, lines)
            self.assertIn("WantedBy=multi-user.target", lines)
            self.assertTrue(lines[0].startswith("# Managed by the Plesk Runway extension"))
        self.assertIn("Description=Runway restart trigger #17 (api.test)", units[1][1].splitlines())

    def test_write_units_reports_the_unit_files_that_changed(self):
        state = self.state()
        self.assertEqual({APP, DEPLOY, WATCH_DEPLOY, WATCH_RESTART}, self.h.write_units(state, self.pw))
        before = {path.name: path.stat().st_mtime_ns for path in self.units.iterdir()}
        self.assertEqual(set(), self.h.write_units(state, self.pw))
        self.assertEqual(before, {path.name: path.stat().st_mtime_ns for path in self.units.iterdir()})
        # A live field (the health check path) changes no unit file.
        self.assertEqual(set(), self.h.write_units(self.state(health_path="/healthz"), self.pw))
        # Another application root moves the working directory and both watchers.
        self.assertEqual({APP, WATCH_DEPLOY, WATCH_RESTART}, self.h.write_units(self.state(app_root="apps/other"), self.pw))
        self.assertIn("PathChanged=%s/apps/other/tmp/restart.txt" % self.home, (self.units / WATCH_RESTART).read_text().splitlines())
        # Additional processes report their units.
        workers = [{"name": "queue", "command": "./queue", "enabled": True}]
        self.assertEqual({"runway-app-17-proc-queue.service"}, self.h.write_units(self.state(app_root="apps/other", workers=workers), self.pw))

    # --- H10: a live save makes no systemctl call that changes nothing ---------------------------

    def test_a_live_save_that_changes_no_unit_makes_no_systemctl_call(self):
        state = self.state()
        self.installed(state)
        self.running()
        result = self.apply(self.state(health_path="/healthz"))
        self.assertEqual([], self.calls())
        self.assertEqual("/healthz", result["state"]["health_path"])
        # One systemctl show answered every question.
        self.assertEqual(1, self.show.call_count)
        self.assertEqual([APP, WATCH_DEPLOY, WATCH_RESTART], self.show.call_args.args[0])
        self.assertEqual(["UnitFileState", "ActiveState", "NeedDaemonReload"], self.show.call_args.args[1])

    def test_a_restart_restarts_the_application_but_neither_reloads_nor_restarts_the_watchers(self):
        state = self.state()
        self.installed(state)
        self.running()
        self.apply(state, restart=True, start=True)
        self.assertEqual([("reset-failed", APP), ("restart", "--no-block", APP)], self.calls())

    def test_a_changed_unit_file_reloads_systemd_and_restarts_only_what_changed(self):
        self.installed(self.state())
        self.running()
        self.apply(self.state(app_root="apps/other"))
        calls = self.calls()
        self.assertEqual(("daemon-reload",), calls[0])
        self.assertEqual({"check": True}, self.systemctl.call_args_list[0].kwargs)
        self.assertIn(("enable", WATCH_DEPLOY, WATCH_RESTART), calls)
        self.assertIn(("reset-failed", WATCH_DEPLOY, WATCH_RESTART), calls)
        self.assertIn(("restart", WATCH_DEPLOY, WATCH_RESTART), calls)
        self.assertIn(("enable", APP), calls)
        self.assertFalse([call for call in calls if call[0] == "restart" and APP in call])

    def test_systemd_with_an_older_copy_of_a_unit_is_reloaded(self):
        state = self.state()
        self.installed(state)
        self.running(**{APP: dict(ON, NeedDaemonReload="yes")})
        self.apply(state)
        self.assertEqual([("daemon-reload",)], self.calls())

    def test_a_missing_or_failed_watcher_is_brought_back_alone(self):
        state = self.state()
        self.installed(state)
        # The watcher of tmp/restart.txt of an application rendered before 1.6.0: not enabled yet.
        self.running(**{WATCH_RESTART: dict(UNKNOWN)})
        self.apply(state)
        self.assertEqual([("enable", WATCH_RESTART), ("reset-failed", WATCH_RESTART), ("restart", WATCH_RESTART)], self.calls())
        # systemd gave up on it ("start-limit-hit", which five saves within ten seconds caused when
        # every save restarted the watcher): its failed state and start counter are reset first.
        self.running(**{WATCH_DEPLOY: dict(ON, ActiveState="failed")})
        self.apply(state)
        self.assertEqual([("reset-failed", WATCH_DEPLOY), ("restart", WATCH_DEPLOY)], self.calls())

    def test_many_live_saves_never_restart_a_running_watcher(self):
        state = self.state()
        self.installed(state)
        self.running()
        for index in range(12):
            self.apply(self.state(health_path="/h%d" % index))
            self.assertFalse([call for call in self.calls() if call[0] in ("restart", "enable", "daemon-reload")], index)

    def test_the_watchers_follow_automatic_deployments(self):
        state = self.state()
        self.installed(state)
        self.running()
        self.apply(self.state(auto_deploy=False))
        self.assertEqual([("disable", "--now", WATCH_DEPLOY, WATCH_RESTART)], self.calls())
        self.running(**{WATCH_DEPLOY: dict(OFF), WATCH_RESTART: dict(OFF)})
        self.apply(self.state(auto_deploy=False))
        self.assertEqual([], self.calls())
        # Only the watcher that still runs is stopped.
        self.running(**{WATCH_DEPLOY: dict(OFF), WATCH_RESTART: dict(OFF, ActiveState="active")})
        self.apply(self.state(auto_deploy=False))
        self.assertEqual([("disable", "--now", WATCH_RESTART)], self.calls())
        # And back on: both are enabled and started.
        self.running(**{WATCH_DEPLOY: dict(OFF), WATCH_RESTART: dict(OFF)})
        self.apply(state)
        self.assertEqual([("enable", WATCH_DEPLOY, WATCH_RESTART), ("reset-failed", WATCH_DEPLOY, WATCH_RESTART),
                          ("restart", WATCH_DEPLOY, WATCH_RESTART)], self.calls())

    def test_a_stopped_application_is_disabled_only_while_it_is_not(self):
        state = self.state()
        self.installed(dict(state, stopped=True))
        self.running(**{APP: dict(OFF)})
        self.apply(state, resume=False)
        self.assertEqual([], self.calls())
        self.running(**{APP: dict(ON)})
        self.apply(state, resume=False)
        self.assertEqual([("disable", "--now", APP)], self.calls())
        # A failed unit is stopped already: "disable --now" would change nothing.
        self.running(**{APP: dict(OFF, ActiveState="failed")})
        self.apply(state, resume=False)
        self.assertEqual([], self.calls())

    def test_disabling_stops_both_watchers_and_names_only_those_with_a_unit_file(self):
        state = self.state()
        self.installed(state)
        self.running()
        self.apply(self.state(enabled=False))
        self.assertIn(("disable", "--now", WATCH_DEPLOY, WATCH_RESTART), self.calls())
        self.assertIn(("disable", "--now", APP), self.calls())
        # An application rendered before 1.6.0 has no restart watcher: systemctl refuses the whole
        # "disable --now" when one of its names has no unit file, so it is not named.
        (self.units / WATCH_RESTART).unlink()
        self.systemctl.reset_mock()
        with mock.patch.object(self.h, "_classic_app_apply", return_value={"state": state}):
            self.h._app_apply(dict(state, enabled=False))
        self.assertEqual(("disable", "--now", WATCH_DEPLOY), self.calls()[0])

    def test_a_zero_downtime_live_save_leaves_the_slots_and_watchers_alone(self):
        stored = dict(self.state(zero_downtime=True), slot="a", port_a=25001, port_b=25002)
        self.h.write_json(self.h.app_state_path(17), stored)
        slots = ["runway-app-17-a.service", "runway-app-17-b.service"]
        self.facts = {slots[0]: dict(ON), slots[1]: dict(OFF), WATCH_DEPLOY: dict(ON), WATCH_RESTART: dict(ON)}
        with mock.patch.object(self.h, "write_units", return_value=set()), \
                mock.patch.object(self.h, "pointer_wanted", return_value=False), \
                mock.patch.object(self.h, "ensure_converge_unit"), \
                mock.patch.object(self.h, "existing_app_units", return_value=list(slots)), \
                mock.patch.object(self.h, "processes_start", return_value=[]):
            state = self.state(zero_downtime=True, health_path="/healthz")
            self.h._zd_app_apply(dict(state), self.pw, False, False, True)
            self.assertEqual([], self.calls())
            # A standby slot that still runs is stopped; a changed live slot is enabled again.
            self.facts[slots[1]] = dict(ON, ActiveState="active")
            self.h._zd_app_apply(dict(state), self.pw, False, False, True)
            self.assertEqual([("disable", "--now", slots[1])], self.calls())
            self.systemctl.reset_mock()
            self.facts[slots[1]] = dict(OFF)
            self.h.write_units.return_value = {slots[0]}
            self.h._zd_app_apply(dict(state), self.pw, False, False, True)
            self.assertEqual([("daemon-reload",), ("enable", slots[0])], self.calls())

    def test_additional_processes_are_enabled_only_while_they_are_not(self):
        workers = [{"name": "queue", "command": "./queue", "enabled": True}, {"name": "tick", "command": "./tick", "enabled": True}]
        state = self.state(workers=workers)
        self.h.write_process_units(state, self.pw)
        self.facts = {"runway-app-17-proc-queue.service": dict(ON), "runway-app-17-proc-tick.service": dict(OFF)}
        self.assertEqual([], self.h.processes_start(state, self.pw, start=False))
        self.assertEqual([("enable", "runway-app-17-proc-tick.service")], self.calls())
        self.systemctl.reset_mock()
        self.facts["runway-app-17-proc-tick.service"] = dict(ON)
        self.h.processes_start(state, self.pw, start=False)
        self.assertEqual([], self.calls())
        # A start enables and starts all of them, as before.
        self.h.processes_start(state, self.pw, restart=True)
        self.assertIn(("enable", "runway-app-17-proc-queue.service", "runway-app-17-proc-tick.service"), self.calls())

    # --- status, removal, uninstall, upgrade -------------------------------------------------------

    def test_the_status_reports_both_watchers_as_one(self):
        status = self.h.watcher_status
        self.assertEqual({"active_state": "active", "enabled": "enabled"}, status([dict(ON), dict(ON)]))
        self.assertEqual({"active_state": "failed", "enabled": "enabled"}, status([dict(ON), dict(ON, ActiveState="failed")]))
        self.assertEqual({"active_state": "inactive", "enabled": ""}, status([dict(ON), dict(UNKNOWN)]))
        self.assertEqual({"active_state": "inactive", "enabled": "disabled"}, status([dict(OFF), dict(OFF)]))
        self.assertEqual({"active_state": None, "enabled": None}, status([{}, {}]))
        shown = {APP: {"ActiveState": "active", "LoadState": "loaded"}, WATCH_DEPLOY: dict(ON), WATCH_RESTART: dict(ON, ActiveState="failed")}
        state = self.state()
        with mock.patch.object(self.h, "unit_show", return_value=shown) as show, \
                mock.patch.object(self.h, "job_get_status", return_value=None), \
                mock.patch.object(self.h, "listener_info", return_value=("ok", "", "ok", {})), \
                mock.patch.object(self.h, "record_app_metric_sample"):
            result = self.h.app_status(17, state)
        self.assertIn(WATCH_RESTART, show.call_args.args[0])
        self.assertEqual({"active_state": "failed", "enabled": "enabled"}, result["watcher"])

    def test_removal_stops_and_deletes_both_watchers(self):
        state = self.state()
        self.installed(state)
        with contextlib.ExitStack() as stack:
            for name in ("remove_socket_dir", "remove_link", "remove_include", "ops_remove_metadata", "sync_health_units"):
                stack.enter_context(mock.patch.object(self.h, name))
            self.h.remove_app(17)
            stopped = [call for call in self.calls() if call[:2] == ("disable", "--now")]
            self.assertIn(WATCH_DEPLOY, stopped[0])
            self.assertIn(WATCH_RESTART, stopped[0])
            self.assertEqual([], [path.name for path in self.units.iterdir()])
            # Rendered before 1.6.0 (one watcher): only existing unit files are named, so systemctl
            # does not refuse the whole call; a restart watcher written meanwhile still goes.
            self.installed(state)
            (self.units / WATCH_RESTART).unlink()
            self.systemctl.reset_mock()
            self.systemctl.side_effect = lambda *args, **kwargs: (args[:2] == ("disable", "--now") and (self.units / WATCH_RESTART).write_text("[Path]\n"), SimpleNamespace(returncode=0, stdout="", stderr=""))[1]
            self.h.remove_app(17)
            first = [call for call in self.calls() if call[:2] == ("disable", "--now")][0]
            self.assertNotIn(WATCH_RESTART, first)
            self.assertEqual([], [path.name for path in self.units.iterdir()])

    def test_uninstall_sweeps_the_restart_watcher_too(self):
        for name in ("runway-deploy-17-restart.path", "runway-deploy-1-restart.path"):
            self.assertTrue(self.h.RE_APP_UNIT_FILE.match(name), name)
        for name in ("runway-deploy-17-other.path", "runway-deploy-x-restart.path", "runway-deploy-17-restart.service"):
            self.assertFalse(self.h.RE_APP_UNIT_FILE.match(name), name)
        for name in (WATCH_DEPLOY, WATCH_RESTART, "runway-health.timer"):
            (self.units / name).write_text("[Unit]\n")
        self.assertEqual([WATCH_RESTART, WATCH_DEPLOY], self.h.remove_leftover_app_units())
        self.assertEqual(["runway-health.timer"], [path.name for path in self.units.iterdir()])

    def test_reapply_all_moves_an_installed_application_to_one_watcher_per_file(self):
        state = self.state()
        self.installed(state)
        # The watcher as 1.5 rendered it: one unit, two PathChanged= lines; no restart watcher.
        (self.units / WATCH_RESTART).unlink()
        (self.units / WATCH_DEPLOY).write_text("[Path]\nPathChanged=%s/tmp/deploy.txt\nPathChanged=%s/tmp/restart.txt\nUnit=%s\n"
                                               % (state["app_dir"], state["app_dir"], DEPLOY))
        self.running(**{WATCH_RESTART: dict(UNKNOWN)})
        with mock.patch.object(self.h, "iter_app_states", return_value=[dict(state)]), \
                mock.patch.object(self.h, "load_app_state", return_value=(dict(state), self.pw)), \
                mock.patch.object(self.h, "sync_public_files_units"), mock.patch.object(self.h, "sync_health_units"), \
                mock.patch.object(self.h, "sync_metrics_units"):
            result = self.h.cmd_reapply_all(None)
        self.assertEqual((1, []), (result["count"], result["errors"]))
        self.assertEqual(["PathChanged=%s/tmp/deploy.txt" % state["app_dir"]],
                         [line for line in (self.units / WATCH_DEPLOY).read_text().splitlines() if line.startswith("Path")])
        self.assertTrue((self.units / WATCH_RESTART).exists())
        calls = self.calls()
        reload = calls.index(("daemon-reload",))
        self.assertEqual([("enable", WATCH_DEPLOY, WATCH_RESTART), ("reset-failed", WATCH_DEPLOY, WATCH_RESTART),
                          ("restart", WATCH_DEPLOY, WATCH_RESTART)], calls[reload + 1:reload + 4])
        # Without automatic deployments nothing is enabled or started; a second run changes nothing.
        for app, expected in ((dict(state, auto_deploy=False), []), (dict(state), [])):
            self.running(**{WATCH_DEPLOY: dict(OFF), WATCH_RESTART: dict(OFF)} if not app["auto_deploy"] else {})
            self.systemctl.reset_mock()
            with mock.patch.object(self.h, "iter_app_states", return_value=[app]), \
                    mock.patch.object(self.h, "load_app_state", return_value=(dict(app), self.pw)), \
                    mock.patch.object(self.h, "sync_public_files_units"), mock.patch.object(self.h, "sync_health_units"), \
                    mock.patch.object(self.h, "sync_metrics_units"):
                self.h.cmd_reapply_all(None)
            self.assertEqual(expected, [call for call in self.calls() if call[0] in ("enable", "restart", "disable")], app["auto_deploy"])

    def test_a_deferred_rerender_brings_the_watchers_in_line(self):
        state = self.state()
        self.installed(state)
        (self.units / WATCH_RESTART).unlink()
        self.running(**{WATCH_RESTART: dict(UNKNOWN)})
        with mock.patch.object(self.h, "load_app_state", return_value=(dict(state), self.pw)), \
                mock.patch.object(self.h, "sync_public_files_units"):
            self.h.internal_rerender(17)
        calls = self.calls()
        self.assertLess(calls.index(("daemon-reload",)), calls.index(("enable", WATCH_RESTART)))
        self.assertIn(("restart", WATCH_RESTART), calls)
        self.assertTrue((self.units / WATCH_RESTART).exists())


if __name__ == "__main__":
    unittest.main()
