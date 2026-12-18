# Copyright 2026 Taiizor. Licensed under the MIT License.
"""Linux helper contracts without Plesk, systemd, downloads or changes to server state."""

import importlib.machinery
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HELPER = Path(__file__).resolve().parent.parent / "src" / "sbin" / "runway-helper"
RUNTIMES = ("go", "rust", "bun", "java", "dotnet", "python", "ruby", "php", "binary")


@unittest.skipUnless(sys.platform.startswith("linux"), "the deployed helper requires Linux stdlib modules")
class HelperContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        loader = importlib.machinery.SourceFileLoader("runway_contract", str(HELPER))
        spec = importlib.util.spec_from_loader(loader.name, loader)
        cls.helper = importlib.util.module_from_spec(spec)
        loader.exec_module(cls.helper)

    def state(self, listen="tcp", **changes):
        pw = SimpleNamespace(pw_name="runwaytest", pw_uid=10001, pw_gid=10001, pw_dir="/srv/runwaytest")
        payload = {"domain_id": 17, "domain": "sample.test", "sysuser": pw.pw_name, "runtime": "binary",
                   "app_root": "apps/sample", "start_cmd": "./app", "build_cmd": "echo build", "enabled": True,
                   "listen": listen, "port": 25001, "env": {"APP_TOKEN": "secret with spaces"}}
        payload.update(changes)
        with mock.patch.object(self.helper, "v_sysuser", return_value=pw):
            return self.helper.validate_app(payload)

    def test_runtime_registry_and_public_metadata_are_complete(self):
        self.assertEqual(RUNTIMES, self.helper.RUNTIME_KEYS)
        metadata = self.helper.cmd_runtimes({})["runtimes"]
        self.assertEqual(list(RUNTIMES), [item["key"] for item in metadata])
        for item in metadata:
            self.assertTrue({"key", "version_re", "toolchain", "default_listen", "unix_toolchain_re", "install_commands"} <= item.keys())
            # Shown copyable under "How to add" on the Toolchains page: plain strings, never run.
            self.assertIsInstance(item["install_commands"], list)
            self.assertTrue(all(isinstance(command, str) and command.strip() for command in item["install_commands"]))
        ruby = next(item for item in metadata if item["key"] == "ruby")
        self.assertIn("plesk bin extension --install ruby", ruby["install_commands"])

    def test_default_site_marker_uses_the_active_nginx_configuration(self):
        with tempfile.TemporaryDirectory() as directory, mock.patch.object(self.helper, "vhosts_dir", return_value=directory):
            conf = Path(directory) / "system/sample.test/conf"
            conf.mkdir(parents=True)
            (conf / "nginx.conf").write_text("# Generated placeholder\n")
            default = "server {\n# Runway: zero-downtime #17\n}\n"
            (conf / "nginx_ip_default.conf").write_text(default)
            state = {"domain": "sample.test"}
            self.assertEqual(default, self.helper.generated_config(state, "nginx")[0])
            self.assertTrue(self.helper.config_references(state, "zero-downtime #17"))
            normal = "server {\n# Ordinary active vhost\n}\n"
            (conf / "nginx.conf").write_text(normal)
            self.assertEqual(normal, self.helper.generated_config(state, "nginx")[0])
            self.assertFalse(self.helper.config_references(state, "zero-downtime #17"))

    def test_seeded_toolchain_metadata_survives_rate_limited_forced_refresh(self):
        helper = self.helper
        cases = [
            ("oven-sh/bun", "bun-v1.2.3", ["SHASUMS256.txt", "bun-linux-x64.zip"]),
            ("astral-sh/uv", "0.9.0", ["uv-x86_64-unknown-linux-gnu.tar.gz"]),
            ("php/frankenphp", "v1.13.5", ["frankenphp-linux-x86_64"]),
        ]
        with tempfile.TemporaryDirectory() as directory, mock.patch.object(helper, "CACHE_DIR", directory):
            for repo, tag, assets in cases:
                raw = [{"tag_name": tag, "prerelease": False, "assets": [
                    {"name": asset, "browser_download_url": "https://github.com/%s/releases/download/%s/%s" % (repo, tag, asset),
                     "digest": "sha256:" + "a" * 64, "size": 123}
                    for asset in assets
                ]}]
                with mock.patch.object(helper, "http_json", return_value=raw):
                    seeded = helper.github_releases(repo, force=True)
                error = helper.urllib.error.HTTPError("https://api.github.com/", 403, "rate limited", {}, None)
                with mock.patch.object(helper, "http_json", side_effect=error) as refresh:
                    self.assertEqual(seeded, helper.github_releases(repo, force=True))
                    refresh.assert_called_once()
                self.assertEqual("a" * 64, seeded[0]["assets"][assets[-1]]["sha256"])
            # Installers force a refresh too; both adapters must keep using the seeded data.
            with mock.patch.object(helper, "http_json", side_effect=error), \
                    mock.patch.object(helper, "machine_arch", return_value="x86_64"):
                self.assertEqual("1.2.3", helper.RUNTIMES["bun"].releases(force=True)[0]["version"])
                self.assertEqual("1.13.5", helper.RUNTIMES["php"].releases(force=True)[0]["version"])

    def test_project_aware_defaults_resolve_across_source_sections(self):
        fixtures = [
            ("go", {}, "./bin/app"),
            ("rust", {"rust": {"package": "demo"}}, "./target/release/demo"),
            ("bun", {"bun": {"package": True, "lockfile": "bun.lock", "start_script": True}}, "bun run start"),
            ("java", {"java": {"main_java": "App.java", "main_class": "App"}}, "java -XX:MaxRAMPercentage=75 -cp build App"),
            ("dotnet", {"dotnet": {"project": "App.csproj", "assembly_name": "App"}}, "dotnet publish/App.dll"),
            ("python", {"python": {"script": "app.py"}}, ".venv/bin/python app.py"),
            ("binary", {"binary": {"executables": ["server"]}}, "./server"),
        ]
        for runtime, project, expected in fixtures:
            with self.subTest(runtime=runtime):
                self.assertEqual(expected, self.helper.runtime_defaults(runtime, project)["start_cmd"])
        bun = self.helper.runtime_defaults("bun", fixtures[2][1])
        self.assertEqual("bun install --frozen-lockfile", bun["build_cmd"])
        php = self.helper.runtime_defaults("php", {}, "unix", "plesk-8.4")
        self.assertFalse(php["unix_supported"])
        frankenphp = self.helper.runtime_defaults("php", {}, "unix", "frankenphp-1.13.5")
        self.assertIn("$RUNWAY_SOCKET", frankenphp["start_cmd"])

    def test_sample_templates_are_available_to_every_runtime(self):
        for key, runtime in self.helper.RUNTIMES.items():
            for listen in ("tcp", "unix"):
                with self.subTest(runtime=key, listen=listen):
                    samples = runtime.sample(listen, "10.0.100" if key == "dotnet" else "")
                    self.assertTrue(samples)
                    for name, (content, mode) in samples.items():
                        self.assertFalse(name.startswith("/"))
                        self.assertNotIn("..", name.split("/"))
                        self.assertTrue(content)
                        self.assertEqual(0, mode & 0o022)
        compile(self.helper.SAMPLE_PYTHON, "sample.py", "exec")

    def test_services_and_environment_keep_privilege_and_secret_boundaries(self):
        for listen in ("tcp", "unix", "none"):
            with self.subTest(listen=listen):
                state, pw = self.state(listen, limits={"memory_mb": 512, "cpu_percent": 50, "tasks": 256})
                with mock.patch.object(self.helper.grp, "getgrgid", return_value=SimpleNamespace(gr_name="psacln")), \
                        mock.patch.object(self.helper, "cached_systemd_version", return_value=255):
                    unit = self.helper.render_app_unit(state, pw)
                self.assertIn("User=runwaytest\n", unit)
                self.assertIn("NoNewPrivileges=yes\n", unit)
                self.assertIn("CPUAccounting=yes\n", unit)
                self.assertIn("MemoryAccounting=yes\n", unit)
                self.assertIn("IOAccounting=yes\n", unit)
                self.assertIn("BlockIOAccounting=yes\n", unit)
                self.assertIn("MemoryMax=512M\n", unit)
                self.assertIn("MemoryPressureWatch=off\n", unit)
                self.assertIn("ExecStart=/bin/bash -c ${RUNWAY_START_CMD}\n", unit)
                self.assertNotIn("secret with spaces", unit)
                self.assertNotIn("ExecStartPre=+", unit)
                env = self.helper.render_env_file(state, pw)
                self.assertIn("APP_TOKEN=", env)
                self.assertIn("secret with spaces", env)

    def test_workers_have_no_health_or_zero_downtime_and_slots_keep_distinct_endpoints(self):
        state, _ = self.state("none", health_path="/health", health_match="ok", health_watch=True, zero_downtime=True)
        self.assertEqual("worker", state["mode"])
        self.assertEqual("", state["health_path"])
        self.assertEqual("", state["health_match"])
        self.assertFalse(state["health_watch"])
        self.assertFalse(state["zero_downtime"])
        state, _ = self.state("tcp", zero_downtime=True)
        state.update(slot="a", port_a=25001, port_b=25002)
        self.assertEqual("b", self.helper.zd_target(state))
        self.assertEqual(25002, self.helper.slot_view(state, "b")["port"])
        self.assertNotEqual(self.helper.slot_view(state, "a")["_socket"], self.helper.slot_view(state, "b")["_socket"])

    def test_input_validation_still_rejects_traversal_injection_and_reserved_variables(self):
        for value in ("../outside", "apps/../../outside", "apps/./example"):
            with self.subTest(path=value), self.assertRaises(self.helper.HelperError):
                self.helper.v_app_root(value, "/srv/customer")
        for name in ("PORT", "HOST", "LD_PRELOAD", "GCONV_PATH"):
            with self.subTest(name=name), self.assertRaises(self.helper.HelperError):
                self.helper.v_env({name: "untrusted"})
        with self.assertRaises(self.helper.HelperError):
            self.helper.v_command("./app\nExecStartPre=+/bin/true", "start command", False, False)
        with self.assertRaises(self.helper.HelperError):
            self.helper.v_health_match("{bad json", "/health")

    @unittest.skipUnless(hasattr(os, "geteuid") and os.geteuid() == 0, "CLI protocol requires root")
    def test_copied_artifact_runs_in_isolation_without_the_source_tree(self):
        with tempfile.TemporaryDirectory() as directory:
            copied = Path(directory) / "runway-helper"
            copied.write_bytes(HELPER.read_bytes())
            for command, payload, exit_code in (("runtimes", "{}", 0), ("unknown-command", "{}", 1), ("runtimes", "[", 1)):
                with self.subTest(command=command, payload=payload):
                    result = subprocess.run([sys.executable, "-I", str(copied), command], input=payload,
                                            capture_output=True, text=True, cwd=directory, timeout=10)
                    self.assertEqual(exit_code, result.returncode, result.stderr)
                    self.assertEqual("", result.stderr)
                    response = json.loads(result.stdout)
                    self.assertEqual(exit_code == 0, response["ok"])
                    if command == "runtimes" and exit_code == 0:
                        self.assertEqual(list(RUNTIMES), [item["key"] for item in response["runtimes"]])

    def test_health_ping_validates_inputs_and_returns_status_code(self):
        state, _ = self.state("tcp", health_path="/health", env={})
        pw = SimpleNamespace(pw_name="runwaytest", pw_uid=10001, pw_gid=10001, pw_dir="/srv/runwaytest")
        with mock.patch.object(self.helper, "read_json", return_value=state), \
                mock.patch.object(self.helper, "v_sysuser", return_value=pw), \
                mock.patch.object(self.helper, "listener_info", return_value=("ok", "", None, {})), \
                mock.patch.object(self.helper, "health_check", return_value=("healthy", "ok", "http", {"code": 200, "path": "/ping"})):
            res = self.helper.cmd_health_ping({"domain_id": 17, "health_path": "/ping", "health_match": '{"ok":true}'})
            self.assertTrue(res["healthy"])
            self.assertEqual(200, res["status_code"])
            with self.assertRaises(self.helper.HelperError):
                self.helper.cmd_health_ping({"domain_id": 17, "health_path": "bad path"})
            with self.assertRaises(self.helper.HelperError):
                self.helper.cmd_health_ping({"domain_id": 17, "health_path": "/ping", "health_match": "{bad"})

    def test_server_metrics_summary_only_skips_sqlite_buckets(self):
        collected = {"latest": {"cpu_percent": 12.5}, "project_summary": {"cpu_percent": 4.0}, "errors": []}
        with mock.patch.object(self.helper, "collect_metric_samples", return_value=collected), \
                mock.patch.object(self.helper, "_open_metrics_db", side_effect=AssertionError("DB must not be opened")):
            res = self.helper.cmd_server_metrics({"range": "1h", "summary_only": True})
        self.assertTrue(res["ok"])
        self.assertEqual([], res["metrics"])
        self.assertEqual(collected["latest"], res["latest"])
        self.assertEqual(collected["project_summary"], res["project_summary"])

    def test_app_task_redacts_stored_secrets_and_logs_event(self):
        state, pw = self.state("tcp", env={"API_KEY": "super-secret-token"})
        events = []
        with mock.patch.object(self.helper, "load_app_state", return_value=(state, pw)), \
                mock.patch.object(self.helper, "unit_is_active", return_value=False), \
                mock.patch.object(self.helper, "call_as_user", return_value=True), \
                mock.patch.object(self.helper, "merged_env", return_value={"PATH": "/usr/bin", "API_KEY": "super-secret-token"}), \
                mock.patch.object(self.helper, "isolation_environment_home", return_value="/srv/runwaytest"), \
                mock.patch.object(self.helper, "isolation_options", return_value={"enabled": False}), \
                mock.patch.object(self.helper, "_run_bounded_task", return_value=(0, "key=super-secret-token ok", False, False, 0.25)), \
                mock.patch.object(self.helper, "ops_event", side_effect=lambda st, ev, detail=None: events.append((ev, detail))):
            res = self.helper.cmd_app_task({"domain_id": 17, "command": "echo test", "timeout": 30, "actor": "admin"})
        self.assertTrue(res["ok"])
        self.assertEqual(0, res["exit_code"])
        self.assertEqual("key=[REDACTED] ok", res["output"])
        self.assertEqual([("app_task", {"actor": "admin", "exit_code": 0, "timed_out": False, "duration_seconds": 0.25})], events)
        with self.assertRaises(self.helper.HelperError):
            self.helper.cmd_app_task({"domain_id": 17, "command": "echo\nbad"})
        with self.assertRaises(self.helper.HelperError):
            self.helper.cmd_app_task({"domain_id": 17, "command": "echo test", "timeout": 2})

    def test_download_job_refuses_a_disabled_application(self):
        """The order of the wizard's prebuilt binary (docs/UI-REDESIGN.md section 4.6, decided by WP4.1):
        the download job does not accept a disabled application, so "save disabled, download, enable on
        success" is not possible; the wizard saves the application enabled (stored and rendered, not
        started) and downloads then. A disabled application is refused before the deploy lock is taken
        and before any job is queued."""
        state, pw = self.state("tcp", enabled=False)
        state.setdefault("suspended", False)
        with mock.patch.object(self.helper, "load_app_state", return_value=(state, pw)), \
                mock.patch.object(self.helper, "fetch_insecure_allowed", return_value=False), \
                mock.patch.object(self.helper, "deploy_lock") as lock, \
                mock.patch.object(self.helper, "start_deploy_job") as start:
            with self.assertRaises(self.helper.HelperError) as refused:
                self.helper.cmd_app_deploy({"domain_id": 17, "fetch": {"url": "https://example.com/app.tar.gz", "extract": True}})
        self.assertEqual("The application is disabled", str(refused.exception))
        lock.assert_not_called()
        start.assert_not_called()

    def test_app_logs_reads_one_process_or_every_unit(self):
        """app-logs "process" (docs/DESIGN.md section 7): without it every unit of the application,
        "web" its own units, a name the unit of that additional process; nothing else reaches
        journalctl's command line."""
        helper = self.helper
        stored = {"domain_id": 17, "workers": [{"name": "queue", "command": "./queue", "enabled": True},
                                               {"name": "mailer", "command": "./mailer", "enabled": False}]}
        own = ["runway-app-17.service", "runway-app-17-a.service", "runway-app-17-b.service"]
        self.assertEqual(own, helper.all_app_units(17))
        processes = ["runway-app-17-proc-queue.service", "runway-app-17-proc-mailer.service"]
        for value in (None, ""):
            self.assertEqual(own + processes, helper.log_units(stored, value))
        self.assertEqual(own, helper.log_units(stored, "web"))
        self.assertEqual(processes[:1], helper.log_units(stored, "queue"))
        # A disabled process keeps its journal: its log can still be read.
        self.assertEqual(processes[1:], helper.log_units(stored, "mailer"))
        for value in ("cron", "Queue", "queue.service", "queue -u ssh", "../queue", "-u", "*", 17, ["queue"], True):
            with self.subTest(process=value), self.assertRaises(helper.HelperError) as refused:
                helper.log_units(stored, value)
            self.assertEqual("unknown_process", refused.exception.code)
        with self.assertRaises(helper.HelperError):
            helper.log_units({"domain_id": 17}, "queue")
        # A process that was saved as "web" by an older version cannot hide the application's log.
        self.assertEqual(own, helper.log_units(dict(stored, workers=[{"name": "web", "command": "./w", "enabled": True}]), "web"))

        commands = []

        def journal(cmd, *args, **kwargs):
            commands.append(cmd)
            return "second\nfirst"

        with mock.patch.object(helper, "read_json", return_value=dict(stored)), \
                mock.patch.object(helper, "capped_output", side_effect=journal):
            self.assertEqual({"log": "first\nsecond"}, helper.cmd_app_logs({"domain_id": 17, "process": "queue", "lines": 50}))
            self.assertEqual(["journalctl", "-u", processes[0], "-n", "50", "-r", "--no-pager", "-o", "short-iso", "--no-hostname"],
                             commands[-1])
            helper.cmd_app_logs({"domain_id": 17, "process": "web", "full": True})
            self.assertEqual(["journalctl", "-u", own[0], "-u", own[1], "-u", own[2], "-n", "10000"], commands[-1][:9])
            helper.cmd_app_logs({"domain_id": 17})
            self.assertEqual(5, commands[-1].count("-u"))
            with self.assertRaises(helper.HelperError):
                helper.cmd_app_logs({"domain_id": 17, "process": "cron"})
            self.assertEqual(3, len(commands))
        # The deployment log is one file of the job: "process" does not apply to it.
        with mock.patch.object(helper, "tail_file", return_value="build log") as tail:
            self.assertEqual({"log": "build log"}, helper.cmd_app_logs({"domain_id": 17, "kind": "deploy", "process": "nobody"}))
            tail.assert_called_once()

    def test_app_page_no_links_refuses_a_symbolic_link_before_reading(self):
        """app-page "no_links" (api/app?app_root=, docs/DESIGN.md section 7): a typed folder that is,
        or lies below, a symbolic link is refused with code app_root_link and nothing is inspected;
        a real folder (also one that does not exist yet) is inspected as before."""
        helper = self.helper
        with tempfile.TemporaryDirectory() as directory:
            home = os.path.join(directory, "home")
            os.makedirs(os.path.join(home, "apps", "real", "src"))
            os.makedirs(os.path.join(directory, "outside", "etc"))
            os.symlink(os.path.join(directory, "outside"), os.path.join(home, "out"))
            os.symlink("apps/real", os.path.join(home, "inside"))
            os.symlink("src", os.path.join(home, "apps", "real", "current"))
            with open(os.path.join(home, "apps", "real", "main.go"), "w") as handle:
                handle.write("package main\n")
            link = helper._user_link_on_path
            self.assertIsNone(link(home, home + "/apps/real/src"))
            self.assertIsNone(link(home, home + "/apps/missing/deeper"))
            self.assertEqual("out", link(home, home + "/out"))
            self.assertEqual("out", link(home, home + "/out/etc"))
            # A link that stays inside the home directory counts as well: the rule is "no link".
            self.assertEqual("inside", link(home, home + "/inside/src"))
            self.assertEqual("apps/real/current", link(home, home + "/apps/real/current"))
            self.assertIsNone(link(home, "/etc"))

            pw = SimpleNamespace(pw_name="runwaytest", pw_uid=10001, pw_gid=10001, pw_dir=home)
            inspected = []

            def as_user(_pw, func, *args, **kwargs):
                if func is helper._user_inspect_app_root:
                    inspected.append(args[0])
                return func(*args)

            payload = {"domain_id": 17, "sysuser": "runwaytest", "runtime": "go", "no_links": True}
            with mock.patch.object(helper, "v_sysuser", return_value=pw), \
                    mock.patch.object(helper, "call_as_user", side_effect=as_user), \
                    mock.patch.object(helper, "read_json", return_value=None), \
                    mock.patch.object(helper, "app_status", return_value={}), \
                    mock.patch.object(helper, "toolchain_list", return_value=[]), \
                    mock.patch.object(helper, "build_deps_status", return_value={}):
                for root in ("out", "out/etc", "inside/src", "apps/real/current"):
                    with self.subTest(app_root=root), self.assertRaises(helper.HelperError) as refused:
                        helper.cmd_app_page(dict(payload, app_root=root))
                    self.assertEqual("app_root_link", refused.exception.code)
                self.assertEqual([], inspected)
                with self.assertRaises(helper.HelperError):
                    helper.cmd_app_page(dict(payload, app_root="../outside"))
                self.assertEqual([], inspected)
                # The helper reads every path relative to the home directory (the panel refuses an
                # absolute path outside it before the helper is called).
                self.assertEqual(home + "/etc", helper.cmd_app_page(dict(payload, app_root="/etc"))["inspect"]["path"])
                page = helper.cmd_app_page(dict(payload, app_root="apps/real"))
                self.assertEqual(home + "/apps/real", page["inspect"]["path"])
                self.assertTrue(page["inspect"]["exists"])
                self.assertFalse(page["inspect"]["not_dir"])
                missing = helper.cmd_app_page(dict(payload, app_root="apps/new"))["inspect"]
                self.assertEqual((False, False), (missing["exists"], missing["not_dir"]))
                # A file is no folder either, but "not_dir" tells it from a free path (where a
                # deployment would create the folder).
                file_root = helper.cmd_app_page(dict(payload, app_root="apps/real/main.go"))["inspect"]
                self.assertEqual((False, True, []), (file_root["exists"], file_root["not_dir"], file_root["entries"]))
                # Without the flag (the stored application root) a link is followed as before.
                page = helper.cmd_app_page(dict(payload, app_root="inside", no_links=False))
                self.assertTrue(page["inspect"]["exists"])
                self.assertEqual([home + "/etc", home + "/apps/real", home + "/apps/new", home + "/apps/real/main.go", home + "/inside"],
                                 inspected)

    def test_isolation_detected_sockets_handles_missing_paths(self):
        sockets = self.helper.isolation_detected_sockets()
        self.assertIsInstance(sockets, list)


if __name__ == "__main__":
    unittest.main()
