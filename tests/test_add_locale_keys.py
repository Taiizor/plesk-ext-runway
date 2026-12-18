"""scripts/add-locale-keys.py: a key lands on the same line of every locale file, and what the
locale rules forbid is refused before anything is written."""

import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SCRIPT = os.path.join(ROOT, "scripts", "add-locale-keys.py")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_locales  # noqa: E402

spec = importlib.util.spec_from_file_location("add_locale_keys", SCRIPT)
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)

APP = """<?php
// Copyright
// {language}
return [
    'Common' => [
        'save' => '{save}',
        'job' => [
            'queued' => '{queued}',
        ],
        'retry' => '{retry}',
    ],
    'Domain' => [
        'title' => 'Runway',
    ],
];
"""
SERVER = """<?php
// Copyright
// {language}
return [
    'errorInternal' => '{internal}',
    // Navigation
    'buttonTitle' => 'Runway',
    'cli.commands.logs' => '{logs}',
];
"""
TEXTS = {
    "en-US": dict(language="", save="Save", queued="Queued", retry="Retry", internal="An internal error occurred.", logs="Show log lines"),
    "tr-TR": dict(language="Türkçe", save="Kaydet", queued="Sırada", retry="Tekrar dene", internal="Dahili bir hata oluştu.", logs="Günlük satırlarını göster"),
    "de-DE": dict(language="Deutsch", save="Speichern", queued="In Warteschlange", retry="Erneut versuchen", internal="Ein interner Fehler ist aufgetreten.", logs="Protokollzeilen anzeigen"),
}


def values(en, tr, de):
    return {"en-US": en, "tr-TR": tr, "de-DE": de}


class AddLocaleKeysTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="runway-locales-")
        for kind, template in (("app", APP), ("server", SERVER)):
            os.makedirs(os.path.join(self.dir, kind))
            for locale, texts in TEXTS.items():
                with open(os.path.join(self.dir, kind, locale + ".php"), "w", encoding="utf-8", newline="") as handle:
                    handle.write(template.format(**texts))

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def lines(self, kind, locale):
        with open(os.path.join(self.dir, kind, locale + ".php"), encoding="utf-8", newline="") as handle:
            return handle.read().split("\n")

    def parsed(self, kind, locale):
        return check_locales.parse_file(os.path.join(self.dir, kind, locale + ".php"), kind == "app")

    def snapshot(self):
        return {(kind, locale): self.lines(kind, locale) for kind in ("app", "server") for locale in TEXTS}

    def assert_mirrored(self):
        for kind in ("app", "server"):
            for locale in TEXTS:
                if locale != "en-US":
                    problems = check_locales.check_layout("%s/%s.php" % (kind, locale), os.path.join(self.dir, kind, locale + ".php"),
                                                          os.path.join(self.dir, kind, "en-US.php"), locale)
                    self.assertEqual(problems, [])

    def refused(self, request, text):
        before = self.snapshot()
        with self.assertRaises(tool.LocaleError) as caught:
            tool.apply(request, self.dir)
        self.assertIn(text, str(caught.exception))
        self.assertEqual(self.snapshot(), before, "a refused request must not change any file")

    def test_a_key_goes_to_the_end_of_its_block_on_the_same_line_of_every_file(self):
        report = tool.apply({"app": [{"key": "Common.loading", "values": values("Loading...", "Yükleniyor...", "Wird geladen...")}]}, self.dir)
        self.assertEqual(report, ["app: Common.loading at line 11", "wrote 3 locales"])
        for locale, text in (("en-US", "Loading..."), ("tr-TR", "Yükleniyor..."), ("de-DE", "Wird geladen...")):
            self.assertEqual(self.lines("app", locale)[10], "        'loading' => '%s'," % text)
            self.assertEqual(self.parsed("app", locale)["Common.loading"], text)
            # The neighbours are untouched and the file still ends with one line break.
            self.assertEqual(self.lines("app", locale)[9], "        'retry' => '%s'," % TEXTS[locale]["retry"])
            self.assertEqual(self.lines("app", locale)[-2:], ["];", ""])
        self.assert_mirrored()

    def test_after_puts_a_key_behind_an_entry_or_behind_a_whole_block(self):
        tool.apply({"app": [
            {"key": "Common.cancel", "after": "Common.save", "values": values("Cancel", "İptal", "Abbrechen")},
            {"key": "Common.close", "after": "Common.job", "values": values("Close", "Kapat", "Schließen")},
        ]}, self.dir)
        self.assertEqual(list(self.parsed("app", "tr-TR")), ["Common.save", "Common.cancel", "Common.job.queued", "Common.close", "Common.retry", "Domain.title"])
        self.assert_mirrored()
        self.refused({"app": [{"key": "Common.x", "after": "Domain.title", "values": values("X", "Y", "Z")}]}, "same block")
        self.refused({"app": [{"key": "Common.x", "after": "Common.nothing", "values": values("X", "Y", "Z")}]}, "does not exist")

    def test_missing_blocks_are_created_also_nested_ones(self):
        report = tool.apply({"app": [
            {"key": "Ui.draft.text", "values": values("You left unsaved changes here.", "Burada kaydedilmemiş değişiklikler bıraktınız.", "Sie haben hier ungespeicherte Änderungen hinterlassen.")},
            {"key": "Ui.draft.restore", "values": values("Restore unsaved changes", "Kaydedilmemiş değişiklikleri geri yükle", "Ungespeicherte Änderungen wiederherstellen")},
            {"key": "Ui.undo", "values": values("Undo", "Geri al", "Rückgängig")},
            {"key": "Common.job.failed", "values": values("Failed", "Başarısız", "Fehlgeschlagen")},
        ]}, self.dir)
        self.assertEqual(report[-1], "wrote 3 locales")
        self.assertEqual(self.lines("app", "tr-TR")[15:22], [
            "    'Ui' => [",
            "        'draft' => [",
            "            'text' => 'Burada kaydedilmemiş değişiklikler bıraktınız.',",
            "            'restore' => 'Kaydedilmemiş değişiklikleri geri yükle',",
            "        ],",
            "        'undo' => 'Geri al',",
            "    ],",
        ])
        self.assertEqual(self.parsed("app", "de-DE")["Common.job.failed"], "Fehlgeschlagen")
        self.assert_mirrored()

    def test_empty_blocks_and_server_sections_are_created_once(self):
        request = {
            "blocks": [{"name": "Nav", "comment": "Runway navigation"}, "Home"],
            "sections": ["Save and apply (section 7.5)", "Preferences (section 7.6)"],
        }
        self.assertEqual(tool.apply(request, self.dir), [
            "app: block Nav added", "app: block Home added",
            'server: section "Save and apply (section 7.5)" added', 'server: section "Preferences (section 7.6)" added', "wrote 3 locales",
        ])
        self.assertEqual(self.lines("app", "de-DE")[13:20], ["    ],", "    // Runway navigation", "    'Nav' => [", "    ],", "    'Home' => [", "    ],", "];"])
        self.assertEqual(self.lines("server", "tr-TR")[7:11], ["    'cli.commands.logs' => 'Günlük satırlarını göster',", "    // Save and apply (section 7.5)", "    // Preferences (section 7.6)", "];"])
        # An empty block parses, and has no keys.
        self.assertEqual(len(self.parsed("app", "en-US")), 4)
        self.assert_mirrored()
        before = self.snapshot()
        self.assertEqual(tool.apply(request, self.dir)[:4], [
            "app: block Nav exists", "app: block Home exists",
            'server: section "Save and apply (section 7.5)" exists', 'server: section "Preferences (section 7.6)" exists',
        ])
        self.assertEqual(self.snapshot(), before)
        # A key then goes into its block, and two packages that fill different places do not touch the same lines.
        tool.apply({
            "app": [{"key": "Home.title", "values": values("Applications", "Uygulamalar", "Anwendungen")}],
            "server": [
                {"key": "errorPrefs", "under": "Preferences", "values": values("Invalid preference.", "Geçersiz tercih.", "Ungültige Einstellung.")},
                {"key": "messageSavedLive", "under": "Save and apply", "values": values("Saved.", "Kaydedildi.", "Gespeichert.")},
                {"key": "messageSavedLater", "under": "Save and apply", "values": values("Saved for later.", "Sonrası için kaydedildi.", "Für später gespeichert.")},
            ],
        }, self.dir)
        self.assertEqual(self.lines("app", "tr-TR")[17:20], ["    'Home' => [", "        'title' => 'Uygulamalar',", "    ],"])
        self.assertEqual(self.lines("server", "de-DE")[8:14], [
            "    // Save and apply (section 7.5)", "    'messageSavedLive' => 'Gespeichert.',", "    'messageSavedLater' => 'Für später gespeichert.',",
            "    // Preferences (section 7.6)", "    'errorPrefs' => 'Ungültige Einstellung.',", "];",
        ])
        self.assert_mirrored()
        self.refused({"server": [{"key": "x", "under": "Nothing", "values": values("X", "Y", "Z")}]}, "0 comment lines")

    def test_server_keys_are_flat_and_go_to_the_end_or_after_an_entry(self):
        tool.apply({"server": [
            {"key": "errorApplyMode", "values": values("Invalid apply mode.", "Geçersiz uygulama modu.", "Ungültiger Anwendungsmodus.")},
            {"key": "cli.commands.status", "after": "errorInternal", "values": values("Show the status", "Durumu göster", "Status anzeigen")},
        ]}, self.dir)
        self.assertEqual(list(self.parsed("server", "tr-TR")), ["errorInternal", "cli.commands.status", "buttonTitle", "cli.commands.logs", "errorApplyMode"])
        self.assert_mirrored()

    def test_quotes_and_backslashes_are_written_as_php_and_read_back(self):
        text = {"en-US": "Don't ask again", "tr-TR": "Runway'e dön \\ bir daha sorma", "de-DE": "Nicht 'noch einmal' fragen"}
        tool.apply({"app": [{"key": "Common.quote", "values": text}]}, self.dir)
        self.assertEqual(self.lines("app", "tr-TR")[10], "        'quote' => 'Runway\\'e dön \\\\ bir daha sorma',")
        if shutil.which("php"):
            for locale in TEXTS:
                out = subprocess.run(["php", "-r", "$m = require $argv[1]; echo $m['Common']['quote'];", os.path.join(self.dir, "app", locale + ".php")],
                                     capture_output=True, text=True, check=True).stdout
                self.assertEqual(out, text[locale])
        self.assert_mirrored()

    def test_every_locale_needs_a_real_translation_with_the_same_placeholders(self):
        self.refused({"app": [{"key": "Common.x", "values": {"en-US": "X", "tr-TR": "Y"}}]}, "no value for: de-DE")
        self.refused({"app": [{"key": "Common.x", "values": dict(values("X", "Y", "Z"), **{"xx-XX": "Q"})}]}, "unknown locales: xx-XX")
        self.refused({"app": [{"key": "Common.x", "values": values("Updated %%time%%", "Güncellendi", "Aktualisiert %%time%%")}]}, "tr-TR: the placeholders differ")
        self.refused({"app": [{"key": "Common.x", "values": values("Updated", "Güncellendi %%time%%", "Aktualisiert")}]}, "tr-TR: the placeholders differ")
        self.refused({"app": [{"key": "Common.x", "values": values("Undo", "Undo", "Rückgängig")}]}, "tr-TR: the value is identical to en-US")
        self.refused({"app": [{"key": "Common.x", "values": values("Undo", "", "Rückgängig")}]}, "tr-TR: the value is empty")
        self.refused({"app": [{"key": "Common.x", "values": values("Undo", " Geri al", "Rückgängig")}]}, "surrounding blanks")
        self.refused({"app": [{"key": "Common.x", "values": values("Undo", "Geri\nal", "Rückgängig")}]}, "one line")
        # A word that really is the same in a language is named as such.
        tool.apply({"app": [{"key": "Common.server", "same": ["de-DE"], "values": values("Server", "Sunucu", "Server")}]}, self.dir)
        self.assertEqual(self.parsed("app", "de-DE")["Common.server"], "Server")

    def test_keys_that_exist_or_cannot_exist_are_refused(self):
        self.refused({"app": [{"key": "Common.save", "values": values("Save", "Kaydet!", "Speichern!")}]}, "exists already")
        self.refused({"app": [{"key": "Common.job", "values": values("Job", "İş", "Auftrag")}]}, "exists already")
        self.refused({"app": [{"key": "Common.save.again", "values": values("Again", "Yine", "Nochmal")}]}, "is a text, not a block")
        self.refused({"app": [{"key": "Loose", "values": values("A", "B", "C")}]}, "needs a block")
        self.refused({"app": [{"key": "Common.bad key", "values": values("A", "B", "C")}]}, "invalid key")
        self.refused({"app": [{"key": "Common.x", "values": values("A", "B", "C")}, {"key": "Common.x", "values": values("A", "B", "C")}]}, "listed twice")
        self.refused({"server": [{"key": "errorInternal", "values": values("A", "B", "C")}]}, "exists already")
        self.refused({"keys": []}, "unknown parts")
        self.refused({"blocks": ["Not a name"]}, "invalid block name")
        # Nothing of a request is written when a later entry is refused.
        self.refused({"app": [
            {"key": "Common.fine", "values": values("Fine", "İyi", "Gut")},
            {"key": "Common.save", "values": values("Save", "Kaydet!", "Speichern!")},
        ]}, "exists already")
        self.assertNotIn("Common.fine", self.parsed("app", "en-US"))

    def test_files_that_do_not_mirror_en_us_are_refused(self):
        path = os.path.join(self.dir, "app", "de-DE.php")
        with open(path, encoding="utf-8", newline="") as handle:
            text = handle.read()
        with open(path, "w", encoding="utf-8", newline="") as handle:
            handle.write(text.replace("        'retry' => 'Erneut versuchen',\n", ""))
        self.refused({"app": [{"key": "Common.x", "values": values("A", "B", "C")}]}, "app/de-DE.php does not mirror en-US before the change")
        with open(path, "w", encoding="utf-8", newline="") as handle:
            handle.write(text.replace("\n", "\r\n"))
        self.refused({"app": [{"key": "Common.x", "values": values("A", "B", "C")}]}, "CRLF")

    def test_a_dry_run_reports_and_writes_nothing_and_the_command_line_says_what_is_wrong(self):
        before = self.snapshot()
        request = {"app": [{"key": "Common.loading", "values": values("Loading...", "Yükleniyor...", "Wird geladen...")}]}
        self.assertEqual(tool.apply(request, self.dir, dry_run=True), ["app: Common.loading at line 11", "checked 3 locales"])
        self.assertEqual(self.snapshot(), before)
        path = os.path.join(self.dir, "keys.json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(request, handle)
        done = subprocess.run([sys.executable, SCRIPT, path, "--locales", self.dir], capture_output=True, text=True)
        self.assertEqual((done.returncode, done.stdout.splitlines()), (0, ["app: Common.loading at line 11", "wrote 3 locales"]))
        again = subprocess.run([sys.executable, SCRIPT, path, "--locales", self.dir], capture_output=True, text=True)
        self.assertEqual((again.returncode, again.stdout), (1, ""))
        self.assertIn("error: Common.loading: the key exists already", again.stderr)
        with open(path, "w", encoding="utf-8") as handle:
            handle.write("[]")
        self.assertEqual(subprocess.run([sys.executable, SCRIPT, path, "--locales", self.dir], capture_output=True, text=True).returncode, 1)

    def test_the_real_locale_files_mirror_en_us_as_the_script_sees_it(self):
        """The script and tests/check_locales.py agree on today's files."""
        locales = os.path.join(ROOT, "src", "plib", "resources", "locales")
        for kind in ("app", "server"):
            reference = tool.read(os.path.join(locales, kind, "en-US.php"))
            for name in sorted(os.listdir(os.path.join(locales, kind))):
                self.assertIsNone(tool.mirror_problem(tool.read(os.path.join(locales, kind, name)), reference, name[:-4]), "%s/%s" % (kind, name))


if __name__ == "__main__":
    unittest.main()
