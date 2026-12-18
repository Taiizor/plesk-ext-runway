"""tests/check_locales.py: keys marked in data with k('...') are seen, whatever hides a key (a
call without a literal, k under another name, k passed on) is refused, comments are no uses,
app keys nobody uses are reported, and against a base revision a new key must be translated and
the en-US value of an existing key must not change; in ar and he-IL a path inside a sentence that
the bidirectional algorithm draws out of order (bracket pairs included) is an error, PHP fills
the placeholders of a server message only through Modules_Runway_Text::lmsg(), and Hebrew
addresses the user in the singular."""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_locales  # noqa: E402

REGISTRY = """// Copyright
import { k } from './keys';

/**
 * A registry. k('Doc.example') in this comment is documentation, not a use.
 */
export const CARDS = [
    { id: 'health', title: k('Domain.status.health'), benefit: k( "Card.health.benefit" ) },
    // { id: 'old', title: k('Card.old.title') },
    { id: 'env', title: k('Domain.form.env') },
];
const labels = { running: 'Overview.state.running', build: `Common.jobTitle.deploy_build` };
export const pick = (list, key) => list.filter(item => check(item) && mark(key));
"""
TEXTS = """// Copyright
import { Translate } from '@plesk/plesk-ext-sdk';
// i18n-keys: Runtime.go.hint Runtime.rust.hint
export const Title = () => <Translate content="Card.health.title" />;
export const other = translate => translate('Ui.retry', {}) + lmsg('Ui.copy');
"""
MISUSE = """import { k } from '../lib/keys';
const name = 'Card.health.title';
export const a = k(name);
export const b = k(`Card.${name}.title`);
export const c = k('Card.fine.title');
export const d = k('Card.' + name);
"""
HIDDEN = {
    "an alias": "import { k as key } from './keys';\nexport const a = key('Card.hidden.title');\n",
    "a namespace import": "import * as keys from '../lib/keys';\nexport const a = keys.k('Card.hidden.title');\n",
    "a default with a namespace": "import all, * as keys from './keys.js';\nexport const a = keys.k('Card.hidden.title');\n",
    "a re-export": "export { k } from './keys';\n",
    "a re-export of everything": "export * from './keys';\n",
    "a renamed re-export": "export { k as key } from './keys';\n",
    "a dynamic import": "export const load = () => import('./keys').then(keys => keys.k('Card.hidden.title'));\n",
    "require": "const { k: key } = require('../lib/keys');\nexport const a = key('Card.hidden.title');\n",
    "a second name in the import": "import { k, k as key } from './keys';\nexport const a = [k('Card.fine.title'), key('Card.hidden.title')];\n",
}
PASSED_ON = """import { k } from './keys';
const mark = k;
export const a = ['Card.hidden.title'].map(k);
export const b = mark('Card.hidden.title');
export const c = k?.('Card.hidden.title');
export const d = k.call(null, 'Card.hidden.title');
export const e = k ('Card.spaced.title');
export const f = k(
    'Card.split.title'
);
export const g = { k };
export const h = event => event.key === 'k';
"""
MULTILINE_IMPORT = """import {
    k,
} from './keys';
export const a = k('Card.fine.title',);
"""
COMMENTS = """import { k } from './keys';
/*
   k('Doc.block') without a leading star is still documentation
k('Doc.flush')
*/
export const a = k('Card.one.title'); // like k('Doc.trailing')
export const url = { href: 'https://example.com/a', title: k('Card.two.title') }; // k('Doc.afterUrl')
export const re = /\\//; export const b = k('Card.three.title');
/* k('Doc.inline') */ export const c = k('Card.four.title');
/* a block that
   ends here */ export const d = k('Card.five.title');
export const text = "call k('Card.string.title') to mark a key";
"""
TEMPLATES = """import { Translate } from '@plesk/plesk-ext-sdk';
// i18n-keys: Common.job.queued Common.job.running
export const Badge = ({ job }) => <Translate content={`Common.job.${KNOWN[job.state] ? job.state : 'none'}`} />;
export const title = entry => `Card.${entry.open ? 'open' : "shut"}.title`;
export const run = summary => `Schedules.${summary.key}`;
export const two = (a, b) => `Card.${a}.${b ? 'x' : 'y'}`;
export const id = name => `${name}-${'label'}`;
// const old = `Doc.${x ? 'commented' : 'out'}`;
"""
OWN_K = """// A file with a function of its own that happens to be called k: not the marker.
const k = value => value * 2;
export const doubled = [1, 2].map(item => k(item));
"""


class CheckLocalesFrontendTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="runway-frontend-")
        os.makedirs(os.path.join(self.dir, "lib"))
        os.makedirs(os.path.join(self.dir, "app"))

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def write(self, name, text):
        with open(os.path.join(self.dir, name), "w", encoding="utf-8", newline="") as handle:
            handle.write(text)

    def test_keys_marked_in_data_are_required(self):
        self.write("lib/cards.js", REGISTRY)
        required, mentioned, problems = check_locales.frontend_keys(self.dir)
        self.assertEqual(problems, [])
        for key in ("Domain.status.health", "Card.health.benefit", "Domain.form.env"):
            self.assertIn(key, required)
        # A comment line is documentation: neither the block comment's example nor the
        # commented-out entry makes a key required.
        self.assertNotIn("Doc.example", required)
        self.assertNotIn("Card.old.title", required)
        # A bare string in a map is not checked (that is what k() is for), but it counts as a use
        # for the report of unused keys; so does a key in a template literal without placeholders.
        self.assertNotIn("Overview.state.running", required)
        self.assertIn("Overview.state.running", mentioned)
        self.assertIn("Common.jobTitle.deploy_build", mentioned)
        # Functions whose name merely ends in k are not the marker.
        self.assertEqual(required - set(check_locales.DYNAMIC_APP), {"Domain.status.health", "Card.health.benefit", "Domain.form.env"})

    def test_the_older_patterns_still_count(self):
        self.write("app/texts.js", TEXTS)
        required, mentioned, problems = check_locales.frontend_keys(self.dir)
        self.assertEqual(problems, [])
        for key in ("Card.health.title", "Ui.retry", "Ui.copy", "Runtime.go.hint", "Runtime.rust.hint"):
            self.assertIn(key, required)
            self.assertIn(key, mentioned)
        # The page titles the SDK looks up itself are always required.
        self.assertTrue(set(check_locales.DYNAMIC_APP) <= required)

    def test_k_must_carry_one_string_literal(self):
        self.write("app/texts.js", MISUSE)
        required, _mentioned, problems = check_locales.frontend_keys(self.dir)
        self.assertIn("Card.fine.title", required)
        self.assertEqual(problems, [
            "app/texts.js:3: k() must be called with one string literal (a locale key)",
            "app/texts.js:4: k() must be called with one string literal (a locale key)",
            "app/texts.js:6: k() must be called with one string literal (a locale key)",
        ])

    def test_k_under_another_name_is_refused(self):
        # Every one of these would hide 'Card.hidden.title' from the checker: an error, not silence.
        for name, source in HIDDEN.items():
            with self.subTest(name):
                self.write("app/texts.js", source)
                required, _mentioned, problems = check_locales.frontend_keys(self.dir)
                self.assertTrue(problems, name)
                self.assertTrue(all("app/texts.js:1: import k as" in line for line in problems[:1]), problems)
                self.assertNotIn("Card.hidden.title", required)

    def test_k_passed_on_is_refused(self):
        self.write("app/texts.js", PASSED_ON)
        required, _mentioned, problems = check_locales.frontend_keys(self.dir)
        passed = "k must be called where it stands, with one string literal: passed on or renamed, it hides its keys"
        literal = "k() must be called with one string literal (a locale key)"
        self.assertEqual(problems, [
            "app/texts.js:2: " + passed,
            "app/texts.js:3: " + passed,
            "app/texts.js:5: " + passed,
            "app/texts.js:6: " + passed,
            # A call that is split over lines: the key is not on the line of the call.
            "app/texts.js:8: " + literal,
            "app/texts.js:11: " + passed,
        ])
        # A blank before the parenthesis is still a call; the letter in a string is no use of k.
        self.assertIn("Card.spaced.title", required)
        self.assertNotIn("Card.hidden.title", required)

    def test_an_import_over_several_lines_is_the_plain_import(self):
        self.write("app/texts.js", MULTILINE_IMPORT)
        required, _mentioned, problems = check_locales.frontend_keys(self.dir)
        self.assertEqual(problems, [])
        self.assertIn("Card.fine.title", required)

    def test_another_module_called_keys_something_is_not_the_marker(self):
        self.write("app/texts.js", "import { k as hot } from './hotkeys';\nimport * as api from '../lib/api-keys';\nexport const a = [hot, api];\n")
        _required, _mentioned, problems = check_locales.frontend_keys(self.dir)
        self.assertEqual(problems, [])

    def test_comments_are_no_uses(self):
        self.write("app/texts.js", COMMENTS)
        required, _mentioned, problems = check_locales.frontend_keys(self.dir)
        self.assertEqual(problems, [])
        marked = required - set(check_locales.DYNAMIC_APP)
        # A block comment whose lines have no leading star, the comment that ends a line of code
        # (also after a URL in a string) and a comment before code on the same line are skipped;
        # the code next to them is read.
        self.assertEqual(marked, {"Card.one.title", "Card.two.title", "Card.three.title", "Card.four.title", "Card.five.title",
                                  # Inside a string a call still counts: the safe direction.
                                  "Card.string.title"})

    def test_a_key_built_from_a_literal_in_a_template_is_required(self):
        # The fallback of a key built at runtime is a key too: the review of WP6.3 found
        # "[Common.job.none]" on the Server page after the key had left as unused, since only the
        # keys of the template's i18n-keys comment counted.
        self.write("app/Badge.js", TEMPLATES)
        required, mentioned, problems = check_locales.frontend_keys(self.dir)
        self.assertEqual(problems, [])
        self.assertEqual(required - set(check_locales.DYNAMIC_APP),
                         {"Common.job.queued", "Common.job.running", "Common.job.none", "Card.open.title", "Card.shut.title"})
        self.assertTrue(required <= mentioned)
        # A template of a value only, one of two placeholders, one without a key prefix and a
        # commented line add nothing.
        self.assertEqual(check_locales.template_keys("`Schedules.${summary.key}`"), set())
        self.assertEqual(check_locales.template_keys("`Card.${a}.${b ? 'x' : 'y'}`"), set())
        self.assertEqual(check_locales.template_keys("`${name}-${'label'}`"), set())

    def test_a_local_function_named_k_is_left_alone(self):
        self.write("lib/math.js", OWN_K)
        required, _mentioned, problems = check_locales.frontend_keys(self.dir)
        self.assertEqual(problems, [])
        self.assertEqual(required, set(check_locales.DYNAMIC_APP))

    def test_a_missing_folder_is_no_error(self):
        required, mentioned, problems = check_locales.frontend_keys(os.path.join(self.dir, "nope"))
        self.assertEqual((required, mentioned, problems), (set(check_locales.DYNAMIC_APP), set(), []))

    def test_code_lines_skip_comments(self):
        text = "a();\n// b();\n   * c();\n/* d(); */\ne(); // f();\n/*\ng();\n*/ h();\n"
        self.assertEqual([line for _number, line in check_locales.code_lines(text)], ["a();", "e(); ", " h();", ""])
        self.assertEqual([number for number, _line in check_locales.code_lines(text)], [1, 5, 8, 9])

    def test_code_part_cuts_the_comment_that_ends_a_line(self):
        for line, code in (
            ("a(); // b", "a(); "),
            ("const u = 'https://example.com'; // b", "const u = 'https://example.com'; "),
            ('const u = "a // b";', 'const u = "a // b";'),
            ("const u = `a // b`;", "const u = `a // b`;"),
            ("const q = 'it\\'s // here'; // b", "const q = 'it\\'s // here'; "),
            # A regular expression is not followed: its // has no white space before it and stays.
            ("const re = /\\//; k('A.b')", "const re = /\\//; k('A.b')"),
            ("a / b / c", "a / b / c"),
            ("", ""),
        ):
            self.assertEqual(check_locales.code_part(line), code)

    def test_the_repository_marks_its_keys_correctly(self):
        # The real frontend: no misused k(), and every marked key is a key of en-US.
        required, mentioned, problems = check_locales.frontend_keys()
        self.assertEqual(problems, [])
        reference = check_locales.parse_file(os.path.join(check_locales.LOCALES, "app", check_locales.REFERENCE), True)
        self.assertEqual(sorted(required - set(reference)), [])
        self.assertTrue(required <= mentioned)


class CheckLocalesReportTest(unittest.TestCase):
    def test_unused_app_keys_are_warnings_not_errors(self):
        import io
        from contextlib import redirect_stdout
        argv = sys.argv
        sys.argv = ["check_locales.py"]
        out = io.StringIO()
        try:
            with redirect_stdout(out):
                code = check_locales.main()
        finally:
            sys.argv = argv
        text = out.getvalue()
        self.assertEqual(code, 0, text[-2000:])
        self.assertIn(" 0 errors", text)
        # The checks against a base ran, or say why they did not.
        self.assertRegex(text, r"(?m)^(checked against .+: \d+ new app keys, \d+ new server keys|not checked against a base .+)$")
        # The report names keys of the app file as it does keys of the server file, and a key
        # the frontend uses is never in it.
        unused = [line.split("unused key ")[1] for line in text.splitlines() if line.startswith("warning: app/en-US.php: unused key ")]
        required, mentioned, _problems = check_locales.frontend_keys()
        self.assertEqual([key for key in unused if key in mentioned], [])
        self.assertNotIn("Common.save", unused)



def locale_data(**values):
    """{name: {"server": {...}, "app": {...}}} from keyword arguments such as en_US={"app": {...}}."""
    data = {}
    for code, parts in values.items():
        data[code.replace("_", "-") + ".php"] = {"server": dict(parts.get("server", {})), "app": dict(parts.get("app", {}))}
    return data


class CheckLocalesBaseTest(unittest.TestCase):
    """The checks against a base: new keys translated, en-US values unchanged (WP1.6)."""

    BASE = {"server": {"errorOld": "Old error"}, "app": {"Old.title": "Title", "Old.same": "Status"}}

    def check(self, data, base=None):
        return check_locales.base_checks(data, self.BASE if base is None else base, "develop (abc)")

    def test_a_translated_new_key_passes(self):
        data = locale_data(
            en_US={"app": {"Old.title": "Title", "Old.same": "Status", "New.title": "Add application"}, "server": {"errorOld": "Old error"}},
            fi_FI={"app": {"Old.title": "Otsikko", "Old.same": "Status", "New.title": "Lisää sovellus"}, "server": {"errorOld": "Vanha virhe"}},
        )
        # An old key whose translation equals the English one is not this check's business.
        self.assertEqual(self.check(data), [])
        self.assertEqual(check_locales.new_keys(data, self.BASE), {"server": 0, "app": 1})

    def test_a_new_key_left_in_english_fails_in_that_locale(self):
        data = locale_data(
            en_US={"app": {"Old.title": "Title", "New.title": "Add application"}, "server": {"errorOld": "Old error", "errorNew": "New error"}},
            fi_FI={"app": {"Old.title": "Otsikko", "New.title": "Add application"}, "server": {"errorOld": "Vanha virhe", "errorNew": "Uusi virhe"}},
            tr_TR={"app": {"Old.title": "Başlık", "New.title": "Uygulama ekle"}, "server": {"errorOld": "Eski hata", "errorNew": "New error"}},
        )
        errors = self.check(data)
        self.assertEqual(len(errors), 2, errors)
        self.assertTrue(errors[0].startswith("server/tr-TR.php: errorNew is new since develop (abc) and has the en-US value 'New error'"), errors)
        self.assertTrue(errors[1].startswith("app/fi-FI.php: New.title is new since develop (abc) and has the en-US value 'Add application'"), errors)

    def test_english_on_purpose(self):
        keep = sorted(check_locales.KEEP_ENGLISH)[0].split(":", 1)
        tag = "app:Same.word"
        data = locale_data(
            en_US={keep[0]: {keep[1]: "systemd"}, "app": {"Same.word": "Errors: %%count%%"}},
            ca_ES={keep[0]: {keep[1]: "systemd"}, "app": {"Same.word": "Errors: %%count%%"}},
            de_DE={keep[0]: {keep[1]: "systemd"}, "app": {"Same.word": "Errors: %%count%%"}},
        )
        original = dict(check_locales.SAME_AS_ENGLISH)
        check_locales.SAME_AS_ENGLISH[tag] = {"ca-ES"}
        try:
            errors = self.check(data, {"server": {}, "app": {}})
        finally:
            check_locales.SAME_AS_ENGLISH.clear()
            check_locales.SAME_AS_ENGLISH.update(original)
        # KEEP_ENGLISH holds in every locale; SAME_AS_ENGLISH only in the locales it names.
        self.assertEqual([line.split(":")[0] for line in errors], ["app/de-DE.php"])

    def test_a_changed_en_us_value_fails(self):
        data = locale_data(
            en_US={"app": {"Old.title": "Heading", "Old.same": "Status"}, "server": {"errorOld": "Old error"}},
            fi_FI={"app": {"Old.title": "Otsikko", "Old.same": "Tila"}, "server": {"errorOld": "Vanha virhe"}},
        )
        errors = self.check(data)
        self.assertEqual(errors, ["app/en-US.php: the value of Old.title changed since develop (abc) ('Heading', before 'Title'): "
                                  "a text that changes its wording gets a new key, the old one keeps its translations"])

    def test_a_removed_key_is_no_error(self):
        data = locale_data(en_US={"app": {"Old.same": "Status"}}, fi_FI={"app": {"Old.same": "Tila"}})
        self.assertEqual(self.check(data), [])

    def test_arguments(self):
        self.assertEqual(check_locales.parse_args([]), (False, None))
        self.assertEqual(check_locales.parse_args(["--base", "origin/develop", "--untranslated"]), (True, "origin/develop"))
        self.assertEqual(check_locales.parse_args(["--base=abc123"]), (False, "abc123"))
        with self.assertRaises(SystemExit):
            check_locales.parse_args(["--base"])
        with self.assertRaises(SystemExit):
            check_locales.parse_args(["--what"])

    def test_the_repository_passes_against_its_default_base(self):
        commit, label, problem = check_locales.resolve_base()
        self.assertIsNone(problem)
        if commit is None:
            self.skipTest("no git repository: %s" % label)
        data = {}
        for name in sorted(os.listdir(check_locales.LOCALES)):
            if name.endswith(".php"):
                data[name] = {kind: check_locales.parse_file(os.path.join(check_locales.LOCALES, kind, name), kind == "app")
                              for kind in ("server", "app")}
        self.assertEqual(check_locales.base_checks(data, check_locales.base_reference(commit), label), [])


@unittest.skipUnless(shutil.which("git"), "git is not installed")
class CheckLocalesGitTest(unittest.TestCase):
    """resolve_base() and base_reference() on a throw-away repository."""

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="runway-locales-git-")
        self.locales = os.path.join(self.dir, "locales")
        for kind in ("server", "app"):
            os.makedirs(os.path.join(self.locales, kind))
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "test")
        self.git("config", "commit.gpgsign", "false")

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def git(self, *args):
        return subprocess.run(["git"] + list(args), cwd=self.dir, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout.decode().strip()

    def write(self, kind, text):
        with open(os.path.join(self.locales, kind, check_locales.REFERENCE), "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)
        return self.git("rev-parse", "HEAD")

    def test_no_repository_skips_and_a_requested_base_fails(self):
        empty = tempfile.mkdtemp(prefix="runway-locales-none-")
        try:
            commit, label, problem = check_locales.resolve_base(None, empty)
            self.assertEqual((commit, problem), (None, None))
            self.assertTrue(label)
            commit, _label, problem = check_locales.resolve_base("develop", empty)
            self.assertIsNone(commit)
            self.assertIn("--base develop", problem)
        finally:
            shutil.rmtree(empty, ignore_errors=True)

    def test_merge_base_and_reference(self):
        self.write("server", "<?php\nreturn [\n    'errorOld' => 'Old error',\n];\n")
        self.write("app", "<?php\nreturn [\n    'Old' => [\n        'title' => 'It\\'s old',\n    ],\n];\n")
        first = self.commit("base")
        self.git("branch", "-M", "develop")
        self.git("checkout", "-q", "-b", "feature")
        self.write("app", "<?php\nreturn [\n    'Old' => [\n        'title' => 'Changed',\n    ],\n];\n")
        self.commit("feature")
        # Without a request: the merge base with develop (origin/develop does not exist here).
        commit, label, problem = check_locales.resolve_base(None, self.dir)
        self.assertEqual((commit, label, problem), (first, "develop", None))
        commit, label, problem = check_locales.resolve_base("develop", self.dir)
        self.assertEqual((commit, label, problem), (first, "develop", None))
        commit, _label, problem = check_locales.resolve_base("no-such-branch", self.dir)
        self.assertIsNone(commit)
        self.assertIn("fetch-depth: 0", problem)
        reference = check_locales.base_reference(first, self.locales)
        self.assertEqual(reference, {"server": {"errorOld": "Old error"}, "app": {"Old.title": "It\\'s old"}})
        # A revision without the files: nothing is known there, every key is new.
        self.assertEqual(check_locales.base_reference("0" * 40, self.locales), {"server": {}, "app": {}})

    def test_without_a_main_branch_head_is_the_base(self):
        self.write("server", "<?php\nreturn [\n];\n")
        self.write("app", "<?php\nreturn [\n];\n")
        self.git("checkout", "-q", "-b", "topic")
        head = self.commit("only")
        self.assertEqual(check_locales.resolve_base(None, self.dir), (head, "HEAD", None))

    def ci_step(self):
        """The shell script of the CI step that runs the locale check (.github/workflows/ci.yml)."""
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".github", "workflows", "ci.yml")
        with open(path, encoding="utf-8") as handle:
            lines = handle.read().splitlines()
        for index, line in enumerate(lines):
            if line.strip() != "run: |":
                continue
            indent = len(lines[index + 1]) - len(lines[index + 1].lstrip())
            body = []
            for later in lines[index + 1:]:
                if later.strip() and len(later) - len(later.lstrip()) < indent:
                    break
                body.append(later[indent:])
            if any(item.lstrip().startswith("python tests/check_locales.py") for item in body):
                return "\n".join(body)
        self.fail("no step runs tests/check_locales.py")

    @unittest.skipUnless(shutil.which("bash"), "bash is not installed")
    def test_the_ci_step_falls_back_when_the_base_is_not_fetched(self):
        # After a force push github.event.before names a commit that no fetched ref reaches: the
        # step must not pass it on (the check would fail on an unknown revision).
        script = self.ci_step().replace("python tests/check_locales.py", "echo ARGS")
        self.assertIn("echo ARGS", script)
        self.write("server", "<?php\nreturn [\n];\n")
        self.write("app", "<?php\nreturn [\n];\n")
        head = self.commit("only")

        def run(base):
            env = dict(os.environ, LOCALE_BASE=base)
            out = subprocess.run(["bash", "-c", script], cwd=self.dir, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(out.returncode, 0, out.stderr.decode())
            return [line for line in out.stdout.decode().splitlines() if line.startswith("ARGS")]

        self.assertEqual(run(head), ["ARGS --base %s" % head])
        self.assertEqual(run("f" * 40), ["ARGS"])
        self.assertEqual(run("origin/no-such-branch"), ["ARGS"])
        self.assertEqual(run("0" * 40), ["ARGS"])
        self.assertEqual(run(""), ["ARGS"])


class RightToLeftFragmentsTest(unittest.TestCase):
    """A path, address, file name, option or version inside a sentence of ar or he-IL is isolated
    (docs/UI-REDESIGN.md section 11.2, rule 1): what the bidirectional algorithm would draw out of
    order is an error, with the order a reader would see."""

    LRI, PDI = "\u2066", "\u2069"

    def fragments(self, value):
        return check_locales.unisolated_fragments(value)

    def test_a_path_or_address_at_the_edge_of_a_right_to_left_sentence_breaks(self):
        self.assertEqual(self.fragments("اختياري، مثل /healthz. تعرض بطاقة الحالة النتيجة."), [("/healthz", "healthz/")])
        self.assertEqual(self.fragments("أدخل عنوان URL يبدأ بـ https://."), [("https://", "//:https")])
        self.assertEqual(self.fragments("ملف .env خام"), [(".env", "env.")])
        self.assertEqual(self.fragments(".env גולמי"), [(".env", "env.")])
        self.assertEqual(self.fragments("ومتغيرات RUNWAY_* تلقائيًا"), [("RUNWAY_*", "*_RUNWAY")])
        self.assertEqual(self.fragments("127.0.0.1:PORT، جاهز للاستخدام"), [("127.0.0.1:PORT", "PORT:127.0.0.1")])
        self.assertEqual(self.fragments("يتطلب C++ أو Node.js فقط"), [("C++", "++C")])
        # A number and its unit: drawn apart unless a Latin word before them holds the run together.
        self.assertEqual(self.fragments("القيم الافتراضية 1 GiB من الذاكرة"), [("1 GiB", "GiB 1")])
        self.assertEqual(self.fragments("ברירת מחדל: 1 GiB זיכרון"), [("1 GiB", "GiB 1")])
        self.assertEqual(self.fragments("بُني باستخدام Go 1.27.4 فقط"), [])
        self.assertEqual(self.fragments("القيم الافتراضية %s1 GiB%s من الذاكرة" % (self.LRI, self.PDI)), [])
        # Behind a Hebrew prefix the hyphen belongs to the prefix; the dot of ".venv" does not.
        self.assertEqual(self.fragments("היישומים משתמשים ב-.venv בשורש היישום."), [(".venv", "venv.")])

    def test_what_the_algorithm_keeps_in_order_passes(self):
        for value in (
            "لمس الملف tmp/deploy.txt في جذر التطبيق",            # neutral characters between Latin letters
            "מ-GitHub, מאומת באמצעות SHA-256.",                  # a Hebrew prefix, a version that ends in a digit
            "(plesk bin extension --install ruby) أو",            # an option between words of the same run
            "متغير واحد بالصيغة KEY=value في كل سطر",
            "الإصدار %%version%% جاهز",                           # a placeholder: the code fills it with an isolated value
            "Runway %%version%%",
            "استخدم 'latest' أو (TCP)",                            # quotes and brackets around a word
            "تبدأ بعلامة #.",                                       # no Latin letter
            "بين 10–3600 و 0.10+",                                 # numbers follow the language's own conventions
        ):
            self.assertEqual(self.fragments(value), [], value)

    def test_an_isolated_fragment_passes(self):
        self.assertEqual(self.fragments("اختياري، مثل %s/healthz%s." % (self.LRI, self.PDI)), [])
        self.assertEqual(self.fragments("اختياري، مثل \u2068/healthz%s." % self.PDI), [])
        self.assertEqual(self.fragments("(مثلًا %s%%%%key%%%%=... ./app%s)." % (self.LRI, self.PDI)), [])
        # Without the isolate the example breaks next to the placeholder.
        self.assertEqual(self.fragments("(مثلًا %%key%%=... ./app)."), [("./app", "app/.")])
        # PHP escapes are undone before the reading.
        self.assertEqual(self.fragments("القناة \\'latest\\' فقط"), [])

    def test_a_bracket_pair_takes_the_direction_of_its_content(self):
        # Rule N0: "(2048 ... Arabic)" holds letters of the sentence's direction, so its brackets take it, and
        # "://" between the Latin "https" and "(" with them: the address is drawn as "//:https".
        sentence = "أدخل عنوان https:// (2048 حرفًا كحد أقصى، بدون مسافات)."
        self.assertEqual(self.fragments(sentence), [("https://", "//:https")])
        self.assertEqual(self.fragments(sentence.replace("https://", self.LRI + "https://" + self.PDI)), [])
        # Latin inside: the pair is left to right only where Latin text stands before it too.
        self.assertEqual(check_locales.rtl_levels("ab (cd) עד"), [2, 2, 2, 2, 2, 2, 2, 1, 1, 1])
        self.assertEqual(check_locales.rtl_levels("עד (cd) ab"), [1, 1, 1, 1, 2, 2, 1, 1, 2, 2])
        self.assertEqual(check_locales.rtl_levels("ab (עד) cd"), [2, 2, 1, 1, 1, 1, 1, 1, 2, 2])
        # No pair, no strong type inside: N1 and N2 decide.
        self.assertEqual(check_locales.rtl_levels("ab (cd ef"), [2] * 9)
        self.assertEqual(check_locales.rtl_levels("ab () עד"), [2, 2, 1, 1, 1, 1, 1, 1])
        # A Latin word in brackets behind a path: the closing bracket takes the sentence's direction.
        self.assertEqual(self.fragments("מוגדר ב-/etc/runway (קובץ)"), [("/etc/runway", "etc/runway/")])

    def test_bracket_pairs(self):
        # BD16: a closing bracket closes the nearest open one of its kind and the ones opened after it.
        text = "a(b[c)d]e{f}"
        types = ["ON" if char in "()[]{}" else "L" for char in text]
        self.assertEqual(check_locales.bracket_pairs(text, types), [(1, 5), (9, 11)])
        # Only brackets of type ON pair; U+2329 pairs with U+3009, its canonical equivalent's partner.
        self.assertEqual(check_locales.bracket_pairs("(x)", ["L", "L", "ON"]), [])
        self.assertEqual(check_locales.bracket_pairs("\u2329x\u3009", ["ON", "L", "ON"]), [(0, 2)])

    def test_resolved_levels_and_the_visual_order(self):
        text = "مثل /api"
        levels = check_locales.rtl_levels(text)
        self.assertEqual(levels, [1, 1, 1, 1, 1, 2, 2, 2])
        self.assertEqual(check_locales.visual(text[4:], levels[4:]), "api/")
        # Numbers stand left to right inside a right-to-left sentence; Arabic letters right to left.
        self.assertEqual(check_locales.rtl_levels("عدد 25"), [1, 1, 1, 1, 2, 2])

    def test_the_directional_controls_are_balanced(self):
        self.assertEqual(check_locales.isolate_problems("a %s/b%s c" % (self.LRI, self.PDI)), [])
        self.assertEqual(check_locales.isolate_problems("a %s/b c" % self.LRI), ["an isolate (U+2066 or U+2068) is not closed with U+2069"])
        self.assertEqual(check_locales.isolate_problems("a /b%s c" % self.PDI), ["U+2069 without an isolate to close"])
        self.assertEqual(len(check_locales.isolate_problems("a \u202b/b\u202c c")), 2)
        self.assertEqual(check_locales.isolate_problems("\u2067x" + self.PDI), ["U+2067 is not used (isolate technical text with U+2066 ... U+2069)"])

    def test_the_errors_name_the_file_the_key_and_the_order(self):
        data = {
            "en-US.php": {"server": {"errorPath": "Like /api."}, "app": {"Hint": "Like /api.", "Open": "Bad \u2066 open"}},
            "ar.php": {"server": {"errorPath": "مثل /api.", "cli.commands.status": "الحالة: --status <domain>"},
                       "app": {"Hint": "مثل %s/api%s." % (self.LRI, self.PDI), "Open": "مثل /api \u2066"}},
            "de-DE.php": {"server": {"errorPath": "Wie /api."}, "app": {"Hint": "Wie /api.", "Open": "ok"}},
        }
        errors = check_locales.direction_errors(data)
        self.assertEqual(errors, [
            "server/ar.php: errorPath: '/api' is not isolated and shows as 'api/' in right-to-left text: wrap it in U+2066 ... "
            "U+2069 (docs/GLOSSARY.md, \"Right-to-left locales\")",
            "app/ar.php: Open: an isolate (U+2066 or U+2068) is not closed with U+2069",
            "app/ar.php: Open: '/api' is not isolated and shows as 'api/' in right-to-left text: wrap it in U+2066 ... U+2069 "
            "(docs/GLOSSARY.md, \"Right-to-left locales\")",
            "app/en-US.php: Open: an isolate (U+2066 or U+2068) is not closed with U+2069",
        ])
        # The terminal's help texts (cli.commands.*) are not read; left-to-right locales only for their controls.
        self.assertFalse(any("cli.commands" in line or "de-DE" in line for line in errors))

    def test_the_locale_files_of_the_extension_pass(self):
        data = {}
        for name in sorted(os.listdir(check_locales.LOCALES)):
            if name.endswith(".php"):
                data[name] = {kind: check_locales.parse_file(os.path.join(check_locales.LOCALES, kind, name), kind == "app")
                              for kind in ("server", "app")}
        self.assertIn("he-IL.php", data)
        self.assertEqual(check_locales.direction_errors(data), [])
        # The fixed values carry their isolates (one example per file).
        self.assertIn(self.LRI + "/healthz" + self.PDI, data["ar.php"]["app"]["Domain.form.healthPathHint"])
        self.assertIn(self.LRI + "https://" + self.PDI, data["he-IL.php"]["server"]["errorFetchHttps"])
        self.assertIn(self.LRI + "https://" + self.PDI, data["ar.php"]["server"]["errorFetchUrl"])


class ServerPlaceholdersTest(unittest.TestCase):
    """PHP fills the placeholders of a server message with isolated values (Modules_Runway_Text::lmsg()):
    pm_Locale::lmsg() with parameters is an error outside library/Text.php."""

    def test_a_call_with_parameters_is_refused(self):
        text = "\n".join((
            "$a = pm_Locale::lmsg('errorAppRoot');",
            "$b = pm_Locale::lmsg('errorStaticPath', ['path' => $path]);",
            "$c = Modules_Runway_Text::lmsg('errorLimit', ['name' => pm_Locale::lmsg('field' . ucfirst($key))]);",
            "$d = pm_Locale::lmsg(",
            "    $rule[2],",
            "    ['min' => 1, 'max' => 'a,b']);",
            "// pm_Locale::lmsg() with parameters is documented here.",
            "$e = pm_Locale::lmsg($result['active'] ? 'messageA' : 'messageB');",
            "$f = pm_Locale::lmsg('a(b,c');",
        ))
        problems = check_locales.lmsg_parameter_problems(text, "library/X.php")
        self.assertEqual(problems, ["library/X.php:2: " + check_locales.LMSG_RULE, "library/X.php:4: " + check_locales.LMSG_RULE])

    def test_the_extension_isolates_its_placeholders(self):
        self.assertEqual(check_locales.php_message_problems(), [])
        with open(check_locales.TEXT_HELPER, encoding="utf-8") as fh:
            helper = fh.read()
        self.assertIn("pm_Locale::lmsg($key, array_map([self::class, 'isolate'], $params))", helper)


class HebrewFormOfAddressTest(unittest.TestCase):
    """Hebrew addresses the user in the masculine singular (docs/GLOSSARY.md, "Style"): no plural
    imperative or plural "you" in he-IL, the same message reads the same on the server and in the app."""

    PLURAL = ("הזינו", "בחרו", "לחצו", "נסו", "השתמשו", "הגדירו", "בדקו", "הוסיפו", "התקינו", "פתחו", "שמרו",
              "הפעילו", "צרו", "ודאו", "וודאו", "אשרו", "הקלידו", "המתינו", "רעננו", "ציינו", "שלכם", "לכם",
              "אתכם", "עליכם", "תוכלו", "תרצו")
    # The library's own text of an empty filtered list, which Runway takes over unchanged.
    LIBRARY = {"app:ListEmptyView.filteredDescription"}

    def test_no_plural_address(self):
        found = []
        for kind in ("server", "app"):
            values = check_locales.parse_file(os.path.join(check_locales.LOCALES, kind, "he-IL.php"), kind == "app")
            for key, value in values.items():
                words = set(re.findall(r"[\u05d0-\u05ea]+", value))
                if "%s:%s" % (kind, key) not in self.LIBRARY and words.intersection(self.PLURAL):
                    found.append("%s:%s" % (kind, key))
        self.assertEqual(found, [])

    def test_twins_read_the_same(self):
        server = check_locales.parse_file(os.path.join(check_locales.LOCALES, "server", "he-IL.php"), False)
        app = check_locales.parse_file(os.path.join(check_locales.LOCALES, "app", "he-IL.php"), True)
        self.assertEqual(server["errorWorkerCmd"], app["Card.processes.commandInvalid"])


if __name__ == "__main__":
    unittest.main()
