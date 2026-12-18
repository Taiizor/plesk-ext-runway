# Copyright 2026 Taiizor. Licensed under the MIT License.
"""Optional operations using disposable Linux fixtures, without Plesk/systemd/network access."""

import contextlib
import hashlib
import hmac
import importlib.machinery
import importlib.util
import json
import os
import re
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock


@unittest.skipUnless(sys.platform.startswith("linux"), "Linux helper contracts")
class OperationsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = Path(__file__).resolve().parents[1] / "src/sbin/runway-helper"
        loader = importlib.machinery.SourceFileLoader("runway_operations_test", str(path))
        cls.h = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cls.h)

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.home = self.root / "home"
        self.source = self.home / "apps/api"
        self.source.mkdir(parents=True)
        self.pw = SimpleNamespace(pw_name="fixture", pw_dir=str(self.home), pw_uid=os.getuid(), pw_gid=os.getgid())
        self.state = {"domain_id": 17, "domain": "api.test", "sysuser": "fixture", "app_dir": str(self.source),
                      "runtime": "binary", "toolchain": "", "start_cmd": "./app", "build_cmd": "", "env": {},
                      "slot": "", "zero_downtime": False, "stopped": False, "enabled": True, "suspended": False,
                      "listen": "tcp", "port": 25001, "build_timeout": 60}
        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        for name, value in {"OPS_CONFIG_DIR": str(self.root / "config"), "OPS_DATA_DIR": str(self.root / "ops"),
                            "CONF_DIR": str(self.root / "conf"), "STATE_DIR": str(self.root / "state"),
                            "APPS_DIR": str(self.root / "state/apps"),
                            "JOBS_DIR": str(self.root / "jobs"), "LOCK_DIR": str(self.root / "locks")}.items():
            self.stack.enter_context(mock.patch.object(self.h, name, value))
        self.stack.enter_context(mock.patch.object(self.h, "v_sysuser", return_value=self.pw))
        self.stack.enter_context(mock.patch.dict(os.environ, {"HOME": str(self.home)}))
        self.release = "20261115T120000-012345abcdef"

    def options(self, **changes):
        return dict(self.h.ops_defaults(), **changes)

    def as_user(self, _pw, function, *args, **_kwargs):
        return function(*args)

    def test_defaults_do_not_create_metadata_or_change_execution(self):
        options = self.h.ops_options(17)
        for key in ("history", "diagnostics", "preflight", "releases", "notifications", "backup", "backup_secrets", "restore_start"):
            self.assertIs(options[key], False)
        self.assertIsNone(self.h.ops_begin(self.state, "build", "panel", "customer"))
        self.assertEqual(self.state, self.h.ops_execution_state(self.state))
        self.h.ops_preflight(self.state, self.pw, options)
        self.assertFalse((self.root / "ops").exists())

    def test_frontend_mirrors_the_defaults_a_restore_falls_back_to(self):
        # "Restore recovery settings" shows what a file changes before it asks; an option the file
        # leaves out becomes the helper's default (ops_check_import() validates on top of them), so
        # the frontend keeps a copy of them (OPERATION_DEFAULTS of src/frontend/lib/operations.js).
        path = Path(__file__).resolve().parents[1] / "src/frontend/lib/operations.js"
        source = path.read_text(encoding="utf-8")
        start = source.index("export const OPERATION_DEFAULTS = Object.freeze({")
        body = source[source.index("{", start):source.index("});", start) + 1]
        body = re.sub(r"^(\s*)(\w+):", r'\1"\2":', body, flags=re.M).replace("'", '"')
        body = re.sub(r",(\s*[}\]])", r"\1", body)
        self.assertEqual(json.loads(body), self.h.ops_defaults())
        # An omitted option is the default after validation, as the frontend assumes.
        config, _env = self.h.ops_check_import({"schema": 1, "operations": {"history": True}}, False)
        self.assertEqual(config, dict(self.h.ops_defaults(), history=True))

    def test_settings_validate_bounds_paths_secret_and_default_off(self):
        previous = self.options(notification_secret="abcdefghijklmnop")
        self.assertEqual("abcdefghijklmnop", self.h.ops_validate({"notification_secret": ""}, previous)["notification_secret"])
        self.assertEqual("", self.h.ops_validate({"clear_notification_secret": True}, previous)["notification_secret"])
        invalid = [{"history": "true"}, {"history_limit": 0}, {"release_limit": 1}, {"shared_paths": ["../wwwroot"]},
                   {"shared_paths": ["/etc"]}, {"shared_paths": ["a", "a/b"]}, {"shared_paths": ["tmp/files"]},
                   {"shared_paths": ["uploads"], "exclude_paths": ["uploads/private"]},
                   {"notifications": True}, {"notification_url": "http://example.com/hook"},
                   {"notification_url": "https://127.0.0.1/hook"}, {"notification_secret": "short"}, {"unknown": True}]
        for values in invalid:
            with self.subTest(values=values), self.assertRaises(self.h.HelperError):
                self.h.ops_validate(values)

    def test_shared_tree_is_skipped_before_size_scan_copy_and_publish(self):
        (self.source / "app").write_bytes(b"code")
        shared = self.source / "wwwroot"
        shared.mkdir()
        (shared / "media.bin").write_bytes(b"m" * 512 * 1024)
        # An unreadable/symlinked descendant is never visited either.
        (shared / "outside").symlink_to(self.root)
        options = self.options(shared_paths=["wwwroot"], release_max_mb=1, min_free_mb=0)
        candidate = self.h._user_prepare_release(str(self.home), 17, str(self.source), self.release, options)
        self.assertEqual(4, candidate["bytes"])
        target = Path(candidate["path"])
        self.assertFalse((target / "wwwroot").exists())
        (target / "publish").mkdir()
        self.h._user_shared_links(str(self.source), str(target), ["wwwroot"], "dotnet")
        self.assertEqual(shared.resolve(), (target / "wwwroot").resolve())
        self.assertEqual(shared.resolve(), (target / "publish/wwwroot").resolve())
        self.h._user_remove_release(str(self.home), 17, self.release)
        self.assertTrue((shared / "media.bin").is_file())
        self.assertFalse(target.exists())

    def test_size_symlink_deadline_and_free_disk_fail_before_copy(self):
        (self.source / "app").write_bytes(b"12345")
        with self.assertRaises(self.h.HelperError):
            self.h._user_release_walk(str(self.source), [], 4, time.monotonic() + 10)
        with self.assertRaises(self.h.HelperError):
            self.h._user_release_walk(str(self.source), [], 100, time.monotonic() - 1)
        with mock.patch.object(self.h.shutil, "disk_usage", return_value=SimpleNamespace(free=0)), self.assertRaises(self.h.HelperError):
            self.h._user_prepare_release(str(self.home), 17, str(self.source), self.release, self.options())
        (self.source / "link").symlink_to(self.root)
        with self.assertRaises(self.h.HelperError):
            self.h._user_release_walk(str(self.source), [], 100, time.monotonic() + 10)
        self.assertFalse(Path(self.h.ops_release_path(self.pw, 17, self.release)).exists())

    def test_release_walk_bounds_directory_descriptors_and_closes_on_failure(self):
        for i in range(140):
            (self.source / str(i)).mkdir()
        before = len(os.listdir("/proc/self/fd"))
        self.assertEqual(140, self.h._user_release_walk(str(self.source), [], 100, time.monotonic() + 10)["entries"])
        self.assertEqual(before, len(os.listdir("/proc/self/fd")))
        current = self.source
        for _depth in range(65):
            current = current / "nested"
            current.mkdir()
        with self.assertRaises(self.h.HelperError):
            self.h._user_release_walk(str(self.source), [], 100, time.monotonic() + 10)
        self.assertEqual(before, len(os.listdir("/proc/self/fd")))

    def test_build_generated_virtualenv_and_dependency_links_are_not_followed(self):
        (self.source / ".venv/bin").mkdir(parents=True)
        (self.source / ".venv/bin/python").symlink_to("/usr/local/bin/python")
        with self.assertRaises(self.h.HelperError):
            self.h._user_release_walk(str(self.source), [], 100, time.monotonic() + 10)
        result = self.h._user_release_walk(str(self.source), [], 100, time.monotonic() + 10, None, True)
        self.assertLess(result["bytes"], 100)

    def test_release_storage_and_cleanup_refuse_symlink_escapes(self):
        (self.home / ".runway").symlink_to(self.root)
        with self.assertRaises(OSError):
            self.h._user_prepare_release(str(self.home), 17, str(self.source), self.release, self.options())
        self.assertFalse((self.root / "releases").exists())

    def test_customer_child_cannot_choose_root_rendered_execution_path(self):
        forged = {"path": "/tmp/forged\nUser=root", "bytes": 1, "entries": 1}
        with mock.patch.object(self.h, "call_as_user", return_value=forged):
            state, copied = self.h.ops_prepare_release(self.state, self.pw, self.options(), self.release)
        expected = self.h.ops_release_path(self.pw, 17, self.release)
        self.assertEqual(expected, state["_release_dir"])
        self.assertEqual(expected, copied["path"])

    def test_shared_link_attachment_refuses_build_output_and_parent_escape(self):
        release_dir = self.home / "candidate"
        (release_dir / "wwwroot").mkdir(parents=True)
        (release_dir / "wwwroot/app.css").write_text("versioned")
        with self.assertRaises(self.h.HelperError):
            self.h._user_shared_links(str(self.source), str(release_dir), ["wwwroot"], "dotnet")
        (release_dir / "outside").symlink_to(self.root)
        with self.assertRaises(self.h.HelperError):
            self.h._user_shared_links(str(self.source), str(release_dir), ["outside/files"], "binary")
        self.assertFalse((self.root / "files").exists())

    def test_execution_selects_each_slot_without_rewriting_logical_source(self):
        data = {"source": self.state["app_dir"], "sysuser": "fixture", "slots": {"": self.release, "a": self.release}}
        with mock.patch.object(self.h, "ops_release_state", return_value=data):
            result = self.h.ops_execution_state(self.state)
            self.assertEqual(self.h.ops_release_path(self.pw, 17, self.release), result["app_dir"])
            self.assertEqual(str(self.source), self.state["app_dir"])
            self.assertEqual(result["app_dir"], self.h.ops_execution_state(dict(self.state, _slot="a"))["app_dir"])
            self.assertEqual(str(self.source), self.h.ops_execution_state(dict(self.state, _slot="b"))["app_dir"])
            self.assertEqual("/changed", self.h.ops_execution_state(dict(self.state, app_dir="/changed"))["app_dir"])

    def test_staging_does_not_replace_live_slot_and_failed_switch_restores_mapping(self):
        first = "20261115T110000-012345abcdef"
        old = {"source": str(self.source), "sysuser": "fixture", "slots": {"a": first}, "records": []}
        self.h.ensure_dir(self.h.ops_dir(17), 0o700)
        self.h.write_json(self.h.ops_dir(17) + "/releases.json", old)
        state = dict(self.state, slot="a", zero_downtime=True)
        previous = self.h.ops_stage_release(state, self.release)
        self.assertEqual({"a": first, "b": self.release}, self.h.ops_release_state(17)["slots"])
        with mock.patch.object(self.h, "unit_is_active", return_value=False), mock.patch.object(self.h, "call_as_user"):
            self.assertTrue(self.h.ops_release_result(state, self.pw, self.options(), self.release, previous, False, True, switched=True))
        self.assertEqual(old, self.h.ops_release_state(17))

    def test_ambiguous_switch_never_removes_a_running_candidate(self):
        state = dict(self.state, slot="a", zero_downtime=True)
        previous = self.h.ops_stage_release(state, self.release)
        with mock.patch.object(self.h, "unit_is_active", return_value=True), mock.patch.object(self.h, "call_as_user") as remove:
            self.assertFalse(self.h.ops_release_result(state, self.pw, self.options(), self.release, previous, False, True, switched=True))
            remove.assert_not_called()
        self.assertEqual(self.release, self.h.ops_release_state(17)["slots"]["b"])

    def test_ambiguous_switch_to_original_sources_preserves_unmapped_target(self):
        data = {"source": self.state["app_dir"], "sysuser": "fixture", "slots": {"": self.release, "a": self.release}}
        self.h.ensure_dir(self.h.ops_dir(17), 0o700)
        self.h.write_json(self.h.ops_dir(17) + "/releases.json", data)
        state = dict(self.state, slot="a", zero_downtime=False)
        previous = self.h.ops_stage_release(state, None, target="")
        with mock.patch.object(self.h, "unit_is_active", return_value=True):
            self.assertFalse(self.h.ops_release_result(state, self.pw, self.options(), None, previous, False, False, switched=True))
        self.assertNotIn("", self.h.ops_release_state(17)["slots"])

    def test_history_redacts_env_values_and_prunes_only_logs(self):
        self.h.ops_save(17, {"history": True, "history_limit": 1})
        self.h.ensure_dir(str(self.root / "jobs"), 0o700)
        self.state["env"] = {"TOKEN": "fixture-secret"}
        self.h.write_file_atomic(self.h.job_paths("deploy-17")[1], "build fixture-secret", 0o600)
        record = self.h.ops_begin(self.state, "build", "panel", "customer\nadmin")
        with mock.patch.object(self.h, "ops_event"):
            self.h.ops_finish(self.state, record, False, "failed", "deploy-17")
            self.assertEqual("customeradmin", self.h.ops_history(17)[0]["actor"])
            self.assertNotIn("fixture-secret", Path(self.h.ops_dir(17), record["id"] + ".log").read_text())
            next_record = self.h.ops_begin(self.state, "restart", "cli", "cli")
            self.h.ops_finish(self.state, next_record, True, "", "deploy-17")
        self.assertEqual(1, len(self.h.ops_history(17)))
        self.assertFalse(Path(self.h.ops_dir(17), record["id"] + ".log").exists())

    def test_history_records_whether_the_application_was_stopped(self):
        # The panel titles a record like its job: "Build (application stopped)", "Restart skipped".
        self.h.ops_save(17, {"history": True})
        self.h.ensure_dir(str(self.root / "jobs"), 0o700)
        self.h.write_file_atomic(self.h.job_paths("deploy-17")[1], "build", 0o600)
        with mock.patch.object(self.h, "ops_event"):
            for stopped in (False, True):
                self.state["stopped"] = stopped
                record = self.h.ops_begin(self.state, "build", "panel", "admin")
                self.h.ops_finish(self.state, record, True, "", "deploy-17")
            self.state.pop("stopped")
            record = self.h.ops_begin(self.state, "restart", "panel", "admin")
            self.h.ops_finish(self.state, record, True, "", "deploy-17")
        self.assertEqual([(False, "restart"), (True, "build"), (False, "build")],
                         [(entry["stopped"], entry["mode"]) for entry in self.h.ops_history(17)])

    def test_recovery_secrets_require_both_export_and_import_opt_in(self):
        options = self.options(backup=True, notifications=True, notification_url="https://example.com/hook", notification_secret="abcdefghijklmnop")
        self.state["env"] = {"TOKEN": "fixture-only"}
        plain = self.h.ops_export(self.state, options)["bundle"]
        self.assertNotIn("environment", plain)
        self.assertFalse(plain["operations"]["notifications"])
        secret_bundle = self.h.ops_export(self.state, dict(options, backup_secrets=True))["bundle"]
        clean, environment = self.h.ops_check_import(secret_bundle, False)
        self.assertEqual("", clean["notification_secret"])
        self.assertIsNone(environment)
        restored, environment = self.h.ops_check_import(secret_bundle, True)
        self.assertEqual("abcdefghijklmnop", restored["notification_secret"])
        self.assertEqual(self.state["env"], environment)
        with self.assertRaises(self.h.HelperError):
            self.h.ops_export(self.state, self.options())

    def test_preflight_is_independent_and_never_blocks_when_disabled(self):
        with mock.patch.object(self.h, "ops_diagnostics", return_value={"checks": [{"key": "disk", "ok": False}]}) as check:
            self.h.ops_preflight(self.state, self.pw, self.options(preflight=True))
            check.assert_not_called()
            with self.assertRaises(self.h.HelperError):
                self.h.ops_preflight(self.state, self.pw, self.options(diagnostics=True, preflight=True))

    def opener(self, code=204, error=None):
        response = mock.MagicMock()
        response.__enter__.return_value.getcode.return_value = code
        opener = mock.Mock()
        if error is not None:
            opener.open.side_effect = error
        else:
            opener.open.return_value = response
        return opener

    def test_notification_signs_exact_body_and_disables_redirects_and_proxies(self):
        options = self.options(notification_url="https://example.com/hook", notification_secret="abcdefghijklmnop")
        event = {"id": self.release, "event": "deploy_failed", "time": "2026-12-01T00:00:00Z", "domain": "api.test",
                 "server": "host.test", "detail": {"deployment": self.release}}
        opener = self.opener()
        with mock.patch.object(self.h.urllib.request, "build_opener", return_value=opener) as create:
            result = self.h._user_send_notification(options, event)
        self.assertEqual({"state": "succeeded", "status": 204}, result)
        request = opener.open.call_args[0][0]
        expected = "sha256=" + hmac.new(b"abcdefghijklmnop", request.data, hashlib.sha256).hexdigest()
        self.assertEqual(expected, request.get_header("X-runway-signature"))
        self.assertEqual(self.release, request.get_header("X-runway-delivery"))
        body = json.loads(request.data)
        self.assertEqual({"schema": 1, "id": self.release, "event": "deploy_failed", "title": "Deployment failed",
                          "severity": "danger", "time": "2026-12-01T00:00:00Z", "domain": "api.test",
                          "server": "host.test", "detail": {"deployment": self.release}}, body)
        self.assertEqual({}, create.call_args[0][0].proxies)
        self.assertIsInstance(create.call_args[0][1], self.h._PinnedHTTPSHandler)
        self.assertIsNone(create.call_args[0][2].redirect_request(None, None, 302, "", {}, "http://127.0.0.1"))

    def test_send_reports_status_retry_after_and_redacted_reasons(self):
        options = self.options(notification_url="https://example.com/secret-token?key=hidden")
        event = {"event": "deploy_failed", "detail": {}}
        limited = self.h.urllib.error.HTTPError(options["notification_url"], 429, "Too Many", {"Retry-After": "7"}, None)
        with mock.patch.object(self.h.urllib.request, "build_opener", return_value=self.opener(error=limited)):
            result = self.h._user_send_notification(options, event)
        self.assertEqual(("failed", 429, 7.0), (result["state"], result["status"], result["retry_after"]))
        self.assertTrue(self.h._ops_retryable(result))
        failure = self.h.urllib.error.URLError("cannot reach https://example.com/secret-token?key=hidden")
        with mock.patch.object(self.h.urllib.request, "build_opener", return_value=self.opener(error=failure)):
            result = self.h._user_send_notification(options, event)
        self.assertIsNone(result["status"])
        self.assertNotIn("secret-token", result["reason"])
        self.assertNotIn("hidden", result["reason"])
        self.assertTrue(self.h._ops_retryable(result))
        with mock.patch.object(self.h.urllib.request, "build_opener", return_value=self.opener(code=202)):
            self.assertEqual("succeeded", self.h._user_send_notification(options, event)["state"])
        refused = self.h._user_send_notification(dict(options, notification_url="http://example.com/hook"), event)
        self.assertTrue(refused["final"])
        self.assertFalse(self.h._ops_retryable(refused))
        self.assertFalse(self.h._ops_retryable({"state": "failed", "status": 404}))

    def enable_notifications(self, **changes):
        values = {"notifications": True, "notification_url": "https://example.com/secret-token",
                  "notification_events": list(self.h.OPS_EVENTS)}
        values.update(changes)
        self.h.ops_save(17, values)

    def test_event_is_queued_without_sending_in_the_caller(self):
        self.enable_notifications()
        with mock.patch.object(self.h, "_ops_start_delivery", return_value=True) as start, \
                mock.patch.object(self.h, "call_as_user") as send:
            self.h.ops_event(self.state, "app_stop", {"action": "stop", "actor": "admin"})
        send.assert_not_called()
        event_id = start.call_args[0][0]
        job = json.loads(Path(self.h.ops_outbox_dir(), event_id + ".json").read_text())
        self.assertEqual(["domain"], job["targets"])
        self.assertEqual("app_stop", job["event"]["event"])
        self.assertEqual({"action": "stop", "actor": "admin"}, job["event"]["detail"])
        self.assertIn("server", job["event"])

    def test_delivery_retries_transient_failures_with_backoff_and_records_outcome(self):
        self.enable_notifications()
        outcomes = [{"state": "failed", "status": 503, "error": "HTTPError", "retry_after": 12.0},
                    {"state": "failed", "status": None, "error": "URLError"},
                    {"state": "succeeded", "status": 200}]
        with mock.patch.object(self.h, "_ops_start_delivery", return_value=True) as start:
            self.h.ops_event(self.state, "deploy_failed", {"mode": "build"})
        with mock.patch.object(self.h, "call_as_user", side_effect=outcomes) as send, \
                mock.patch.object(self.h.time, "sleep") as sleep:
            self.h.ops_deliver(start.call_args[0][0])
        self.assertEqual(3, send.call_count)
        self.assertIs(self.pw, send.call_args[0][0])
        self.assertEqual([mock.call(12.0), mock.call(30.0)], sleep.call_args_list)
        record = json.loads(Path(self.h.ops_dir(17), "notification.json").read_text())
        self.assertEqual(("succeeded", 200, 3, "deploy_failed"), (record["state"], record["status"], record["attempts"], record["event"]))
        self.assertEqual([], os.listdir(self.h.ops_outbox_dir()))

    def test_delivery_stops_at_client_errors_and_never_stores_credential_url(self):
        self.enable_notifications()
        with mock.patch.object(self.h, "_ops_start_delivery", return_value=True) as start:
            self.h.ops_event(self.state, "deploy_failed", {})
        with mock.patch.object(self.h, "call_as_user", return_value={"state": "failed", "status": 404, "error": "HTTPError"}) as send:
            self.h.ops_deliver(start.call_args[0][0])
        send.assert_called_once()
        record = json.loads(Path(self.h.ops_dir(17), "notification.json").read_text())
        self.assertEqual((404, 1), (record["status"], record["attempts"]))
        with mock.patch.object(self.h, "_ops_start_delivery", return_value=False), \
                mock.patch.object(self.h, "call_as_user", side_effect=OSError("https://example.com/secret-token")) as send, \
                mock.patch.object(self.h.time, "sleep") as sleep:
            self.h.ops_event(self.state, "deploy_failed", {})
        # Without a delivery unit: exactly one inline attempt.
        send.assert_called_once()
        sleep.assert_not_called()
        result = Path(self.h.ops_dir(17), "notification.json").read_text()
        self.assertNotIn("secret-token", result)
        self.assertEqual("OSError", json.loads(result)["error"])

    def test_repeated_pause_and_crash_restart_events_are_throttled(self):
        self.enable_notifications()
        with mock.patch.object(self.h, "_ops_start_delivery", return_value=True) as start:
            for _ in range(2):
                self.h.ops_event(self.state, "health_paused", {"restarts_last_hour": 5})
                self.h.ops_event(self.state, "app_crashed", {"state": "restarted", "restarts": 1})
                self.h.ops_event(self.state, "app_crashed", {"state": "failed", "restarts": 1})
        events = [json.loads(Path(self.h.ops_outbox_dir(), call.args[0] + ".json").read_text())["event"]
                  for call in start.call_args_list]
        self.assertEqual(["health_paused", "app_crashed", "app_crashed", "app_crashed"], [event["event"] for event in events])
        self.assertEqual(["restarted", "failed", "failed"], [event["detail"]["state"] for event in events[1:]])

    def test_server_wide_webhook_runs_as_unprivileged_account_and_hides_secret(self):
        nobody = SimpleNamespace(pw_name="nobody", pw_dir="/nonexistent", pw_uid=65534, pw_gid=65534)
        status = self.h.cmd_server_notifications({"action": "save", "options": {
            "notifications": True, "notification_format": "teams", "notification_url": "https://example.com/admin",
            "notification_secret": "abcdefghijklmnop", "notification_events": ["app_crashed"]}})
        self.assertEqual("", status["options"]["notification_secret"])
        self.assertTrue(status["options"]["has_notification_secret"])
        self.assertEqual("abcdefghijklmnop", self.h.ops_server_options()["notification_secret"])
        with self.assertRaises(self.h.HelperError):
            self.h.cmd_server_notifications({"action": "save", "options": {"history": True}})
        # The domain itself has no webhook: only the server target is queued.
        with mock.patch.object(self.h, "_ops_start_delivery", return_value=True) as start:
            self.h.ops_event(self.state, "app_stop", {})
            self.h.ops_event(self.state, "app_crashed", {"state": "failed"})
        start.assert_called_once()
        with mock.patch.object(self.h.pwd, "getpwnam", return_value=nobody) as account, \
                mock.patch.object(self.h, "call_as_user", return_value={"state": "succeeded", "status": 202}) as send:
            self.h.ops_deliver(start.call_args[0][0])
        account.assert_called_with("nobody")
        self.assertIs(nobody, send.call_args[0][0])
        self.assertEqual("teams", send.call_args[0][2]["notification_format"])
        last = self.h.cmd_server_notifications({"action": "status"})["last"]
        self.assertEqual(("succeeded", "api.test", "app_crashed"), (last["state"], last["domain"], last["event"]))
        self.assertFalse(Path(self.h.ops_dir(17), "notification.json").exists())

    def test_health_watch_reports_recovery_once_after_a_restart(self):
        self.stack.enter_context(mock.patch.object(self.h, "HEALTH_WATCH_DIR", str(self.root / "health")))
        (self.root / "health").mkdir()
        state = dict(self.state, health_watch=True, health_failures=1, health_interval=30, tampered=False)
        unit = self.h.UNIT_APP % 17
        shown = {unit: {"ActiveState": "active", "SubState": "running",
                        "ActiveEnterTimestampMonotonic": str(int((time.monotonic() - 3600) * 1e6))}}
        checks = iter([("unhealthy", "HTTP 500", "status", {}), ("healthy", "", "", {}), ("healthy", "", "", {})])
        events = []
        with mock.patch.object(self.h, "unit_show", return_value=shown), \
                mock.patch.object(self.h, "listener_info", return_value=("ok", "", "", {})), \
                mock.patch.object(self.h, "health_check", side_effect=lambda *args: next(checks)), \
                mock.patch.object(self.h, "journal_note"), mock.patch.object(self.h, "systemctl"), \
                mock.patch.object(self.h, "prepare_start"), \
                mock.patch.object(self.h, "ops_event", side_effect=lambda st, event, detail=None: events.append(event)):
            for _ in range(3):
                self.h._health_watch_locked(state, self.pw, self.h.read_health_watch(17), True)
        self.assertEqual(["health_restart", "health_recovered"], events)

    def test_crash_watch_reports_automatic_restarts_and_failure_once(self):
        self.enable_notifications()
        unit = self.h.app_unit(17)
        events = []
        with mock.patch.object(self.h, "ops_event", side_effect=lambda state, event, detail=None: events.append((event, detail))):
            for restarts, active, result in (("0", "active", "success"), ("2", "active", "exit-code"),
                                             ("2", "active", "exit-code"), ("5", "failed", "oom-kill"),
                                             ("5", "failed", "oom-kill"), ("0", "active", "success")):
                self.h.ops_watch_crash(self.state, {unit: {"NRestarts": restarts, "ActiveState": active, "Result": result}})
            self.h.ops_watch_crash(dict(self.state, stopped=True), {unit: {"NRestarts": "3", "ActiveState": "failed"}})
        self.assertEqual([("app_crashed", {"state": "restarted", "result": "exit-code", "restarts": 2}),
                          ("app_crashed", {"state": "failed", "result": "oom-kill", "restarts": 3})], events)

    def resource_samples(self, state, values, start=1000, shown=None, isolated=False):
        """Feeds (memory MiB, CPU %) samples a minute apart to ops_watch_resources; returns the events."""
        shown = shown or {self.h.app_unit(17): {"ActiveState": "active"}}
        events = []
        with mock.patch.object(self.h, "ops_event", side_effect=lambda st, event, detail=None: events.append((event, detail))), \
                mock.patch.object(self.h, "isolation_options", return_value={"enabled": isolated}):
            for index, (memory_mb, cpu) in enumerate(values):
                sample = {"timestamp": start + 60 * index, "memory_used_bytes": memory_mb * 1048576, "cpu_percent": cpu}
                self.h.ops_watch_resources(state, shown, sample)
        return events

    def test_resource_alerts_need_five_samples_and_rearm_below_80_percent(self):
        self.enable_notifications()
        state = dict(self.state, limits={"memory_mb": 100, "cpu_percent": 50})
        alerts = Path(self.h.ops_dir(17), "alerts.json")
        # Memory: four high samples and a dip do not count; the fifth consecutive one fires once; a
        # sample between 80 and 90 % does not re-arm; one below 80 % does.
        memory = [95, 95, 95, 95, 89] + [95] * 5 + [99, 85] + [95] * 5 + [79] + [90] * 5
        events = self.resource_samples(state, [(value, 5.0) for value in memory])
        self.assertEqual([("memory_high", {"used_mb": 95, "limit_mb": 100, "percent": 95.0}),
                          ("memory_high", {"used_mb": 90, "limit_mb": 100, "percent": 90.0})], events)
        self.assertEqual({"count": 5, "fired": True}, json.loads(alerts.read_text())["memory_high"])
        # A reused measurement (the same timestamp) counts once.
        self.assertEqual([], self.resource_samples(state, [(10, 5.0)], start=10000))
        self.assertFalse(alerts.exists())
        for _ in range(5):
            self.assertEqual([], self.resource_samples(state, [(95, 5.0)], start=20000))
        self.assertEqual({"count": 1, "fired": False}, json.loads(alerts.read_text())["memory_high"])
        # CPU: 95 % of the 50 % quota; 47.5 % (95 %) counts, 47 % (94 %) resets the count.
        os.remove(alerts)
        cpu = [48.0] * 4 + [47.0] + [47.5] * 5 + [47.0] + [48.0] * 5 + [39.0] + [49.0] * 5
        events = self.resource_samples(state, [(10, value) for value in cpu], start=30000)
        self.assertEqual([("cpu_high", {"cpu_percent": 47.5, "limit_percent": 50}),
                          ("cpu_high", {"cpu_percent": 49.0, "limit_percent": 50})], events)
        # Nothing pending: the state file goes away.
        self.resource_samples(state, [(10, 5.0)], start=40000)
        self.assertFalse(alerts.exists())

    def test_resource_alerts_skip_apps_without_limits_and_reset_stopped_apps(self):
        busy = [(4096, 800.0)] * 6
        # Events off: nothing is evaluated or written, even with limits.
        self.assertEqual([], self.resource_samples(dict(self.state, limits={"memory_mb": 100}), busy))
        self.assertFalse(Path(self.h.ops_dir(17)).exists())
        self.enable_notifications()
        alerts = Path(self.h.ops_dir(17), "alerts.json")
        self.assertEqual([], self.resource_samples(dict(self.state, limits={"memory_mb": 0, "cpu_percent": 0}), busy))
        self.assertEqual([], self.resource_samples(self.state, busy, start=5000))
        self.assertFalse(alerts.exists())
        # Isolation applies its default limits (1 GiB, one CPU): those are effective limits too.
        events = self.resource_samples(self.state, [(1000, 99.0)] * 5, start=6000, isolated=True)
        self.resource_samples(self.state, [(10, 1.0)], start=6500, isolated=True)
        self.assertEqual(["memory_high", "cpu_high"], [event for event, _detail in events])
        self.assertEqual(1024, events[0][1]["limit_mb"])
        self.assertFalse(alerts.exists())
        state = dict(self.state, limits={"memory_mb": 100})
        for down in (dict(state, stopped=True), dict(state, enabled=False), dict(state, suspended=True)):
            with self.subTest(down={key: down[key] for key in ("stopped", "enabled", "suspended")}):
                self.assertEqual(["memory_high"], [event for event, _ in self.resource_samples(state, [(95, 0)] * 5, start=7000)])
                self.assertTrue(alerts.exists())
                # Stopped, disabled or suspended: never an alert, and the state is reset.
                self.assertEqual([], self.resource_samples(down, [(95, 0)] * 6, start=8000))
                self.assertFalse(alerts.exists())
                self.assertEqual([], self.resource_samples(state, [(95, 0)] * 4, start=9000))
                self.assertEqual(["memory_high"], [event for event, _ in self.resource_samples(state, [(95, 0)], start=9600)])
                self.resource_samples(down, [(0, 0)], start=9700)
                self.assertFalse(alerts.exists())
        # A unit that is not running counts as idle; two running slots double the limit.
        self.resource_samples(state, [(95, 0)] * 4, start=11000)
        failed = {self.h.app_unit(17): {"ActiveState": "failed"}}
        self.assertEqual([], self.resource_samples(state, [(95, 0)], start=11300, shown=failed))
        self.assertFalse(alerts.exists())
        slots = dict(state, zero_downtime=True, slot="a")
        both = {unit: {"ActiveState": "active"} for unit in (self.h.app_unit(17, "a"), self.h.app_unit(17, "b"))}
        self.assertEqual([], self.resource_samples(slots, [(150, 0)] * 5, start=12000, shown=both))
        events = self.resource_samples(slots, [(190, 0)] * 5, start=13000, shown=both)
        self.assertEqual([("memory_high", {"used_mb": 190, "limit_mb": 200, "percent": 95.0})], events)

    def test_disk_low_goes_only_to_the_server_webhook_and_is_throttled(self):
        gib = 1024 ** 3
        alerts = Path(self.h.OPS_DATA_DIR, "server-alerts.json")
        queued = []

        def check(free, total):
            with mock.patch.object(self.h, "ops_disk_usage", return_value=("/var/www/vhosts", free, total)), \
                    mock.patch.object(self.h, "_ops_start_delivery", side_effect=lambda event_id: queued.append(event_id) or True):
                self.h.ops_watch_disk()

        # Without a server webhook that selects it: nothing is measured, queued or written.
        self.enable_notifications()
        with mock.patch.object(self.h, "ops_disk_usage") as usage:
            self.h.ops_watch_disk()
        usage.assert_not_called()
        self.assertFalse(self.h.ops_server_event("disk_low", {}))
        self.h.cmd_server_notifications({"action": "save", "options": {
            "notifications": True, "notification_url": "https://example.com/admin", "notification_events": ["app_crashed"]}})
        check(1 * gib, 100 * gib)
        self.assertEqual(([], False), (queued, alerts.exists()))
        self.h.cmd_server_notifications({"action": "save", "options": {"notification_events": ["disk_low", "memory_high"]}})
        check(1 * gib, 100 * gib)
        self.assertEqual(1, len(queued))
        job = json.loads(Path(self.h.ops_outbox_dir(), queued[0] + ".json").read_text())
        self.assertEqual(["server"], job["targets"])
        self.assertNotIn("sysuser", job)
        self.assertNotIn("domain_id", job)
        self.assertEqual(("disk_low", ""), (job["event"]["event"], job["event"]["domain"]))
        self.assertEqual({"path": "/var/www/vhosts", "free_mb": 1024, "total_mb": 102400, "free_percent": 1.0},
                         job["event"]["detail"])
        # Still low: at most once every six hours.
        check(1 * gib, 100 * gib)
        check(5 * gib, 100 * gib)
        self.assertEqual(1, len(queued))
        stored = json.loads(alerts.read_text())
        stored["disk_low"]["sent_epoch"] -= self.h.OPS_DISK_REPEAT + 1
        alerts.write_text(json.dumps(stored))
        check(1 * gib, 100 * gib)
        self.assertEqual(2, len(queued))
        # Between the thresholds nothing changes; above 15 % and 3 GiB it re-arms.
        check(12 * gib, 100 * gib)
        self.assertTrue(alerts.exists())
        check(20 * gib, 100 * gib)
        self.assertFalse(alerts.exists())
        # Low by the absolute bound (15 % free, but less than 2 GiB): sent at once after re-arming.
        check(int(1.5 * gib), 10 * gib)
        self.assertEqual(3, len(queued))
        # Delivery: the server target only, as nobody; no domain record.
        nobody = SimpleNamespace(pw_name="nobody", pw_dir="/nonexistent", pw_uid=65534, pw_gid=65534)
        with mock.patch.object(self.h.pwd, "getpwnam", return_value=nobody), \
                mock.patch.object(self.h, "call_as_user", return_value={"state": "succeeded", "status": 204}) as send:
            self.h.ops_deliver(queued[-1])
        send.assert_called_once()
        self.assertIs(nobody, send.call_args[0][0])
        last = self.h.cmd_server_notifications({"action": "status"})["last"]
        self.assertEqual(("succeeded", "", "disk_low"), (last["state"], last["domain"], last["event"]))
        self.assertFalse(Path(self.h.ops_dir(17), "notification.json").exists())
        self.assertFalse(Path(self.h.ops_dir(17), "events.json").exists())
        # Only server events can take this path, and a server event never reaches a domain target.
        self.assertFalse(self.h.ops_server_event("app_crashed", {}))
        with self.assertRaises(self.h.HelperError):
            self.h.ops_queue_notification(None, {"id": self.release, "event": "disk_low"}, ["domain"])

    def test_disk_low_is_selectable_only_for_the_server_webhook(self):
        for events in (["disk_low"], ["memory_high", "disk_low"], ["unknown"], [["memory_high"]]):
            with self.subTest(events=events), self.assertRaises(self.h.HelperError):
                self.h.ops_validate({"notification_events": events})
        self.assertEqual(["memory_high", "cpu_high"],
                         self.h.ops_save(17, {"notification_events": ["memory_high", "cpu_high", "memory_high"]})["notification_events"])
        with self.assertRaises(self.h.HelperError):
            self.h.cmd_operations({"domain_id": 17, "action": "save", "options": {"notification_events": ["disk_low"]}})
        status = self.h.cmd_server_notifications({"action": "save", "options": {
            "notification_events": ["disk_low", "memory_high", "cpu_high", "app_crashed"]}})
        self.assertEqual(["disk_low", "memory_high", "cpu_high", "app_crashed"], status["options"]["notification_events"])
        with self.assertRaises(self.h.HelperError):
            self.h.cmd_server_notifications({"action": "save", "options": {"notification_events": ["test"]}})
        # Payloads: the server event has an empty domain; chat formats label the new details.
        event = {"id": self.release, "event": "disk_low", "time": "2026-12-09T12:00:00+00:00", "domain": "",
                 "server": "host.test", "detail": {"path": "/var/www/vhosts", "free_mb": 1024, "free_percent": 4.5}}
        body = json.loads(self.h._ops_notification_request({"notification_format": "generic"}, event)[0])
        self.assertEqual(("", "Server disk space is low", "danger"), (body["domain"], body["title"], body["severity"]))
        text = json.loads(self.h._ops_notification_request({"notification_format": "google_chat"}, event)[0])["text"]
        self.assertIn("Free space: 1024 MiB", text)
        self.assertIn("Free: 4.5 %", text)
        self.assertNotIn("Domain", text)
        view = self.h.ops_notification_view(dict(event, event="memory_high", domain="api.test",
                                                 detail={"used_mb": 95, "limit_mb": 100, "percent": 95.0}))
        self.assertEqual(("Memory use is close to the limit", "warning"), (view["title"], view["severity"]))
        self.assertEqual([("Memory used", "95 MiB"), ("Memory limit", "100 MiB"), ("Share of the limit", "95.0 %")], view["lines"])

    def test_running_app_refuses_recovery_or_release_clear(self):
        self.h.ops_save(17, {"backup": True})
        bundle = self.h.ops_export(self.state, self.options(backup=True))["bundle"]
        with mock.patch.object(self.h, "unit_is_active", return_value=True), self.assertRaises(self.h.HelperError):
            self.h.ops_import(self.state, self.pw, bundle)
        with mock.patch.object(self.h, "load_app_state", return_value=(self.state, self.pw)), self.assertRaises(self.h.HelperError):
            self.h.cmd_operations({"domain_id": 17, "action": "clear-releases"})

    def deployment_fixture(self, mode="build", stopped=False, slots=False):
        self.state, self.pw = self.h.validate_app({"domain_id": 17, "domain": "api.test", "sysuser": "fixture",
            "app_root": "apps/api", "runtime": "binary", "start_cmd": "./app", "build_cmd": "echo build",
            "enabled": True, "port": 25001, "build_timeout": 60, "zero_downtime": slots})
        self.state.update(stopped=stopped, slot="a" if slots else "")
        self.h.ops_save(17, {"releases": True, "history": True, "min_free_mb": 0, "shared_paths": ["wwwroot"]})
        (self.source / "app").write_text("versioned")
        (self.source / "wwwroot").mkdir()
        (self.source / "wwwroot/media.bin").write_bytes(b"x" * 1024)
        for path in (self.h.app_state_path(17), self.h.job_paths("deploy-17")[2], self.h.app_triggers_path(17)):
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.h.write_json(self.h.app_state_path(17), self.state)
        self.h.write_json(self.h.job_paths("deploy-17")[2], {"mode": mode, "actor": "customer"})
        patches = {"load_app_state": mock.Mock(return_value=(self.state, self.pw)),
                   "trigger_mtimes": mock.Mock(return_value={}), "call_as_user": mock.Mock(side_effect=self.as_user),
                   "job_set_status": mock.Mock(), "JobLog": mock.Mock(), "merged_env": mock.Mock(return_value={}),
                   "_build_preexec": mock.Mock(return_value=None), "stream_process": mock.Mock(return_value=0),
                   "deploy_open_public_files": mock.Mock(), "write_units": mock.Mock(),
                   "systemctl": mock.Mock(), "prepare_start": mock.Mock(), "unit_is_active": mock.Mock(return_value=False),
                   "restart_and_check": mock.Mock(return_value=(True, None)), "zd_restart": mock.Mock(return_value=(True, None))}
        for name, value in patches.items():
            self.stack.enter_context(mock.patch.object(self.h, name, value))
        return patches

    def test_full_deploy_builds_candidate_and_stopped_deploy_never_starts(self):
        patches = self.deployment_fixture(stopped=True)
        self.h._deploy_once(17, "deploy-17")
        patches["restart_and_check"].assert_not_called()
        patches["zd_restart"].assert_not_called()
        selected = self.h.ops_release_state(17)["slots"][""]
        release_path = self.h.ops_release_path(self.pw, 17, selected)
        self.assertEqual(release_path, patches["_build_preexec"].call_args[0][1])
        self.assertTrue(Path(release_path, "wwwroot").is_symlink())
        self.assertEqual("succeeded", self.h.ops_history(17)[0]["state"])
        self.assertEqual("customer", self.h.ops_history(17)[0]["actor"])
        self.assertGreater(self.h.ops_release_state(17)["records"][0].get("size_bytes", 0), 0)

    def test_full_failed_classic_deploy_restores_old_mapping_and_records_failure(self):
        patches = self.deployment_fixture()
        old = {"source": self.state["app_dir"], "sysuser": "fixture", "slots": {"": self.release},
               "records": [self.h.ops_release_record(self.state, self.release)]}
        self.h.ensure_dir(self.h.ops_dir(17), 0o700)
        self.h.write_json(self.h.ops_dir(17) + "/releases.json", old)
        patches["restart_and_check"].side_effect = self.h.HelperError("candidate failed")
        self.h._deploy_once(17, "deploy-17")
        self.assertEqual(old, self.h.ops_release_state(17))
        patches["systemctl"].assert_any_call("restart", self.h.UNIT_APP % 17, timeout=120)
        self.assertEqual("failed", self.h.ops_history(17)[0]["state"])
        self.assertFalse(Path(self.h.ops_release_path(self.pw, 17, self.h.ops_history(17)[0]["release"])).exists())

    def test_full_failed_slot_deploy_keeps_live_mapping(self):
        restart = self.h.zd_restart
        patches = self.deployment_fixture(slots=True)
        old = {"source": self.state["app_dir"], "sysuser": "fixture", "slots": {"a": self.release},
               "records": [self.h.ops_release_record(self.state, self.release)]}
        self.h.ensure_dir(self.h.ops_dir(17), 0o700)
        self.h.write_json(self.h.ops_dir(17) + "/releases.json", old)
        patches["unit_is_active"].side_effect = lambda unit: unit == self.h.app_unit(17, "a")
        patches["zd_restart"].side_effect = restart
        with mock.patch.object(self.h, "zd_switch", side_effect=self.h.HelperError("readiness failed")), \
                mock.patch.object(self.h, "read_pointer_slot", return_value="a"):
            self.h._deploy_once(17, "deploy-17")
        self.assertEqual(old, self.h.ops_release_state(17))
        patches["restart_and_check"].assert_not_called()
        self.assertFalse(any(call.args[:1] == ("restart",) for call in patches["systemctl"].call_args_list))
        self.assertEqual("failed", self.h.ops_history(17)[0]["state"])

    def test_rollback_rejects_incompatible_start_command_without_switching(self):
        patches = self.deployment_fixture(mode="rollback")
        old = {"source": self.state["app_dir"], "sysuser": "fixture", "slots": {"": self.release},
               "records": [dict(self.h.ops_release_record(self.state, self.release), start_hash="incompatible")]}
        self.h.ensure_dir(self.h.ops_dir(17), 0o700)
        self.h.write_json(self.h.ops_dir(17) + "/releases.json", old)
        self.h.write_json(self.h.job_paths("deploy-17")[2], {"mode": "rollback", "release": self.release})
        self.h._deploy_once(17, "deploy-17")
        patches["restart_and_check"].assert_not_called()
        self.assertEqual(old, self.h.ops_release_state(17))
        self.assertEqual("failed", self.h.ops_history(17)[0]["state"])

    def test_first_zero_downtime_start_selects_code_for_actual_classic_unit(self):
        restart = self.h.zd_restart
        self.deployment_fixture(slots=True)
        self.state["slot"] = ""
        context = {"selected": self.release}
        with mock.patch.object(self.h, "zd_plain_restart", return_value=(self.state, self.h.UNIT_APP % 17)):
            restart(self.state, self.pw, "deploy-17", mock.Mock(), release_context=context)
        self.assertEqual({"": self.release}, self.h.ops_release_state(17)["slots"])
        self.assertFalse(context["switch"])

    def test_running_switch_selects_code_for_other_slot(self):
        restart = self.h.zd_restart
        patches = self.deployment_fixture(slots=True)
        patches["unit_is_active"].return_value = True
        context = {"selected": self.release}
        with mock.patch.object(self.h, "zd_switch", return_value=(True, None)):
            restart(self.state, self.pw, "deploy-17", mock.Mock(), release_context=context)
        self.assertEqual({"b": self.release}, self.h.ops_release_state(17)["slots"])
        self.assertTrue(context["switch"])

    def test_forced_plain_restart_selects_code_for_current_slot(self):
        restart = self.h.zd_restart
        self.deployment_fixture(slots=True)
        self.state["restart_plain"] = True
        context = {"selected": self.release}
        with mock.patch.object(self.h, "zd_plain_restart", return_value=(self.state, self.h.app_unit(17, "a"))):
            restart(self.state, self.pw, "deploy-17", mock.Mock(), release_context=context)
        self.assertEqual({"a": self.release}, self.h.ops_release_state(17)["slots"])
        self.assertFalse(context["switch"])

    def test_retiring_slots_preserves_live_code_or_explicitly_staged_classic_code(self):
        old = "20261115T110000-012345abcdef"
        self.h.ensure_dir(self.h.ops_dir(17), 0o700)
        data = {"source": self.state["app_dir"], "sysuser": "fixture", "slots": {"": old, "a": self.release}}
        self.h.write_json(self.h.ops_dir(17) + "/releases.json", data)
        self.h.ops_retire_slots(dict(self.state, slot="a"))
        self.assertEqual({"": self.release}, self.h.ops_release_state(17)["slots"])
        self.h.write_json(self.h.ops_dir(17) + "/releases.json", data)
        self.h.ops_retire_slots(dict(self.state, slot="a"), True)
        self.assertEqual({"": old}, self.h.ops_release_state(17)["slots"])

    def payload(self, fmt, event):
        body, content_type, headers = self.h._ops_notification_request({"notification_format": fmt}, event)
        return (json.loads(body) if content_type == "application/json" else body.decode("utf-8")), headers

    def test_chat_formats_render_readable_titles_and_detail_lines(self):
        event = {"id": self.release, "event": "deploy_failed", "domain": "<app.test>", "server": "host.test",
                 "time": "2026-12-01T00:00:00Z",
                 "detail": {"deployment": self.release, "mode": "rollback", "actor": "A & B", "duration_seconds": 12.345}}
        rendered = []
        slack = self.payload("slack", event)[0]
        self.assertIn("Rollback failed", slack["text"])
        self.assertIn("&lt;app.test&gt;", slack["blocks"][0]["text"]["text"])
        self.assertIn({"type": "mrkdwn", "text": "*By*\nA &amp; B"}, slack["blocks"][1]["fields"])
        rendered.append(json.dumps(slack))
        discord = self.payload("discord", event)[0]
        self.assertEqual(0xEF4444, discord["embeds"][0]["color"])
        self.assertEqual({"parse": []}, discord["allowed_mentions"])
        self.assertIn({"name": "Duration", "value": "12.3 s", "inline": True}, discord["embeds"][0]["fields"])
        rendered.append(json.dumps(discord))
        telegram = self.payload("telegram", event)[0]
        self.assertEqual("HTML", telegram["parse_mode"])
        self.assertIn("&lt;app.test&gt;", telegram["text"])
        self.assertIn("By: <code>A &amp; B</code>", telegram["text"])
        rendered.append(telegram["text"])
        teams = self.payload("teams", event)[0]
        card = teams["attachments"][0]["content"]
        self.assertEqual(("AdaptiveCard", "Attention"), (card["type"], card["body"][0]["color"]))
        self.assertIn({"title": "Mode", "value": "rollback"}, card["body"][1]["facts"])
        rendered.append(json.dumps(teams))
        chat = self.payload("google_chat", event)[0]
        self.assertTrue(chat["text"].startswith("*Rollback failed*"))
        self.assertNotIn("<", chat["text"])
        rendered.append(chat["text"])
        text, headers = self.payload("ntfy", event)
        self.assertEqual({"Title": "Runway: Rollback failed", "Priority": "high", "Tags": "rotating_light"}, headers)
        self.assertIn("Deployment: " + self.release, text)
        rendered.append(text)
        for body in rendered:
            # Detail is rendered as labelled lines, never as a Python dict.
            self.assertNotIn("{'", body)
            self.assertNotIn("duration_seconds", body)
        restart = self.payload("slack", dict(event, event="app_start", detail={"action": "restart"}))[0]
        self.assertIn("Application restarted", restart["text"])
        size = len(self.h._ops_notification_request({"notification_format": "discord"},
                                                    dict(event, detail={"k%d" % i: "x" * 1000 for i in range(40)}))[0])
        self.assertLess(size, self.h.OPS_NOTIFY_BODY_LIMIT)

    def test_notification_formats_and_unsaved_test_override(self):

        self.h.ops_save(17, {"notifications": True, "notification_format": "generic", "notification_url": "https://example.com/saved"})
        sent = []

        def deliver(pw, fn, opts, ev, timeout=10):
            sent.append((opts, ev))
            return {"state": "succeeded", "status": 200}
        with mock.patch.object(self.h, "load_app_state", return_value=(self.state, self.pw)), \
                mock.patch.object(self.h, "call_as_user", side_effect=deliver):
            res = self.h.cmd_operations({
                "domain_id": 17,
                "action": "test-notification",
                "options": {"notification_url": "https://example.com/unsaved", "notification_format": "discord"},
            })
        self.assertEqual({"ok": True, "result": {"state": "succeeded", "status": 200}}, res)
        self.assertEqual("https://example.com/unsaved", sent[0][0]["notification_url"])
        self.assertEqual("discord", sent[0][0]["notification_format"])
        # The test event has the shape of a real one.
        self.assertEqual({"id", "event", "time", "domain", "detail", "server"}, set(sent[0][1]))
        with mock.patch.object(self.h, "load_app_state", return_value=(self.state, self.pw)), \
                mock.patch.object(self.h, "call_as_user", return_value={"state": "failed", "status": 404}), \
                self.assertRaises(self.h.HelperError) as failed:
            self.h.cmd_operations({"domain_id": 17, "action": "test-notification"})
        self.assertEqual("HTTP 404", str(failed.exception))
        # Saved config was not mutated by the dry-run override.
        self.assertEqual("https://example.com/saved", self.h.ops_options(17)["notification_url"])


if __name__ == "__main__":
    unittest.main()
