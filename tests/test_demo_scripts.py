"""scripts/demo-lib.sh, the shared part of the demo data scripts: the shapes of the paths that go
into commands inside the container, the readiness check of the panel, and whether the pre-seed
record belongs to the container (a record of a container made again would restore stale settings).
Run against stand-ins for docker, curl and the panel API; nothing here needs the test container."""

import json
import os
import shutil
import subprocess
import tempfile
import textwrap
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, "scripts", "demo-lib.sh")

# A docker client that answers from environment variables: the container's id, creation time and
# the sites "plesk bin site --list" prints.
FAKE_DOCKER = textwrap.dedent("""\
    #!/bin/bash
    if [ "$1" = inspect ]; then
        case "$3" in
            '{{.State.Running}}') echo "${FAKE_RUNNING:-true}" ;;
            '{{.Id}}') echo "$FAKE_ID" ;;
            '{{.Created}}') echo "$FAKE_CREATED" ;;
        esac
        exit 0
    fi
    if [ "$1" = exec ] && [ "$4" = bin ] && [ "$5" = site ]; then
        printf '%s\\n' $FAKE_SITES
        exit 0
    fi
    exit 1
    """)
# A curl that answers like a panel with the status FAKE_STATUS: with -f, a status of 400 or more
# is a failure (exit 22), as curl does.
FAKE_CURL = textwrap.dedent("""\
    #!/bin/bash
    fail=0
    for arg in "$@"; do case "$arg" in -*f*) case "$arg" in --*) ;; *) fail=1 ;; esac ;; esac; done
    if [ "$fail" = 1 ] && [ "${FAKE_STATUS:-200}" -ge 400 ]; then exit 22; fi
    exit 0
    """)


@unittest.skipUnless(shutil.which("bash"), "bash is not installed")
class DemoLibTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="runway-demo-lib-")
        self.bin = os.path.join(self.dir, "bin")
        os.makedirs(self.bin)
        for name, text in (("docker", FAKE_DOCKER), ("curl", FAKE_CURL)):
            path = os.path.join(self.bin, name)
            with open(path, "w", encoding="utf-8", newline="\n") as handle:
                handle.write(text)
            os.chmod(path, 0o755)
        self.pre = os.path.join(self.dir, "pre-seed.json")

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def bash(self, script, **env):
        """Runs `script` after sourcing demo-lib.sh; (exit code, output)."""
        values = dict(os.environ, DOCKER=os.path.join(self.bin, "docker"), DEMO_DIR=self.dir,
                      PATH=self.bin + os.pathsep + os.environ.get("PATH", ""))
        values.update(env)
        out = subprocess.run(["bash", "-c", '. "$1"; ' + script, "bash", LIB], env=values,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        return out.returncode, out.stdout.decode().strip()

    def test_path_shapes(self):
        for path in ("/var/www/vhosts/example.com", "/var/www/vhosts/a-b_c.example/sub"):
            self.assertEqual(self.bash('safe_home "$P"', P=path)[0], 0, path)
        for path in ("", "/var/www/vhosts/", "/home/user", "/var/www/vhosts/x/../../etc", "/var/www/vhosts/x'; rm -rf /'",
                     "/var/www/vhosts/x y", "/var/www/vhosts/$(id)"):
            self.assertEqual(self.bash('safe_home "$P"', P=path)[0], 1, path)
        for path in ("app", "apps/api.example.com", "httpdocs/app_1"):
            self.assertEqual(self.bash('safe_rel "$P"', P=path)[0], 0, path)
        for path in ("", "/abs", "../up", "a/../b", "a'b", "a b", "a;b", "$(id)", "a`id`"):
            self.assertEqual(self.bash('safe_rel "$P"', P=path)[0], 1, path)

    def test_a_panel_that_answers_with_an_error_is_not_ready(self):
        self.assertEqual(self.bash("panel_ready", FAKE_STATUS="200")[0], 0)
        self.assertNotEqual(self.bash("panel_ready", FAKE_STATUS="502")[0], 0)
        self.assertNotEqual(self.bash("panel_ready", FAKE_RUNNING="false")[0], 0)

    def record(self, **fields):
        record = {"recordedAt": "2026-12-15T06:36:02+00:00", "siteId": 1, "domain": "gotest.local",
                  "sites": ["gotest.local"]}
        record.update(fields)
        with open(self.pre, "w", encoding="utf-8") as handle:
            json.dump(record, handle)

    def problem(self, **env):
        # The panel's home lists the domain as site 1 unless LIVE_SITE says otherwise.
        script = textwrap.dedent("""\
            get() { printf '{"data": {"apps": [{"domain": "gotest.local", "domainId": %s}]}}' "${LIVE_SITE:-1}"; }
            record_problem
            """)
        values = {"FAKE_ID": "abc123", "FAKE_CREATED": "2026-12-14T23:10:53.123456789Z", "FAKE_SITES": "gotest.local"}
        values.update(env)
        code, out = self.bash(script, **values)
        self.assertEqual(code, 0, out)
        return out

    def test_a_record_of_this_container_has_no_problem(self):
        self.record(containerId="abc123")
        self.assertEqual(self.problem(), "")
        # The demo subdomains do not count, and an older record without the container id passes.
        self.assertEqual(self.problem(FAKE_SITES="gotest.local api.gotest.local worker.gotest.local fresh.gotest.local"), "")
        self.record()
        self.assertEqual(self.problem(), "")

    def test_a_record_of_another_container_is_refused(self):
        self.record(containerId="old999")
        self.assertIn("another container", self.problem())
        # A container made after the record was taken, whatever the record says about its id.
        self.record()
        self.assertIn("created at 2026-12-16T01:00:00", self.problem(FAKE_CREATED="2026-12-16T01:00:00Z"))
        # The recorded domain is another site now, or the panel has other sites.
        self.assertIn("is site 7 in the panel", self.problem(LIVE_SITE="7"))
        self.assertIn("in the panel, not recorded: other.example", self.problem(FAKE_SITES="gotest.local other.example"))
        self.record(sites=["gotest.local", "gone.example"])
        self.assertIn("recorded, not in the panel: gone.example", self.problem())


if __name__ == "__main__":
    unittest.main()
