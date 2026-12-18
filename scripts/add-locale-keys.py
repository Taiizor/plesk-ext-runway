#!/usr/bin/env python3
"""Adds locale keys to all locale files at once, each key on the same line of every file.

The 32 locales in src/plib/resources/locales mirror en-US line for line (tests/check_locales.py
fails otherwise), so one new key is 32 edited lines. This script makes that one step and refuses
anything the locale rules forbid (CONTRIBUTING.md, "Locales"; docs/UI-REDESIGN.md section 11.4).

    python3 scripts/add-locale-keys.py KEYS.json             # insert
    python3 scripts/add-locale-keys.py KEYS.json --dry-run   # validate and report only

KEYS.json:

    {
      "blocks": [{"name": "Ui", "comment": "Shared feedback and accessibility labels"}],
      "sections": ["Save and apply (docs/UI-REDESIGN.md section 7.5)"],
      "app": [
        {"key": "Ui.draft.text", "after": "Ui.nextStep",
         "values": {"en-US": "You left unsaved changes here.", "tr-TR": "...", "...": "..."}}
      ],
      "server": [
        {"key": "errorPrefs", "under": "Preferences", "values": {"en-US": "...", "...": "..."}}
      ]
    }

  blocks    top-level blocks of the app files (nested keys), created empty at the end of the file
            when they are missing, in this order; "comment" (a text or a list of texts) becomes
            comment lines above the block. A name alone works too: "blocks": ["Home"].
  sections  comment lines at the end of the server files (flat keys): a named place to insert under.
  app       keys of app/<locale>.php as dotted paths. A key goes to the end of its block (missing
            sub-blocks are created), or directly after the entry "after" of the same block.
  server    keys of server/<locale>.php. A key goes to the end of the file, after the entry "after",
            or to the end of the entries under the comment that starts with "under".

Every entry needs a value for every locale. A value is one line of plain text; the script writes
the PHP quoting. It refuses: a missing or unknown locale, an empty value, placeholders
(%%name%%) that differ from en-US, a value identical to en-US in another locale (list the locale
in "same" when the word really is the same there, like "Server" in German), a key that exists, a
key whose parent is not a block, and files that do not mirror en-US before or after the change.
Nothing is written unless every file passes. Run tests/check_locales.py afterwards.
"""

import argparse
import json
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
LOCALES = os.path.join(ROOT, "src", "plib", "resources", "locales")
REFERENCE = "en-US"
INDENT = "    "

RE_ENTRY = re.compile(r"""^(\s*)'([A-Za-z0-9_.-]+)'\s*=>\s*(?:'((?:[^'\\]|\\.)*)'|(\[))\s*,?\s*$""")
RE_CLOSE = re.compile(r"^\s*\],?\s*;?\s*$")
RE_END = re.compile(r"^\];\s*$")
RE_PLACEHOLDER = re.compile(r"%%(\w+)%%")
RE_KEY = re.compile(r"^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*$")
RE_VALUE = re.compile(r"""^(\s*'[A-Za-z0-9_.-]+'\s*=>\s*)'(?:[^'\\]|\\.)*'(\s*,?\s*)$""")


class LocaleError(Exception):
    """A problem with the request or with a locale file; nothing was written."""


def quote(value):
    """The value as a PHP single-quoted string literal."""
    return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"


def shape(line):
    """The line with its string value blanked: what has to be equal in every locale."""
    return RE_VALUE.sub(r"\1''\2", line)


def scan(lines):
    """[(index, path, kind)] for every entry and bracket of a locale file: kind is "leaf", "open"
    or "close"; path is the tuple of names down to the entry or block."""
    found = []
    stack = []
    for index, line in enumerate(lines):
        stripped = line.strip()
        if not stripped or stripped.startswith("//"):
            continue
        match = RE_ENTRY.match(line)
        if match:
            name = match.group(2)
            if match.group(4):
                stack.append(name)
                found.append((index, tuple(stack), "open"))
            else:
                found.append((index, tuple(stack) + (name,), "leaf"))
        elif RE_CLOSE.match(line) and stack:
            found.append((index, tuple(stack), "close"))
            stack.pop()
    return found


def end_of_file(lines):
    """Index of the line that closes the returned array ("];")."""
    for index in range(len(lines) - 1, -1, -1):
        if RE_END.match(lines[index]):
            return index
    raise LocaleError("no closing '];' found")


def find(entries, path, kind):
    for index, entry_path, entry_kind in entries:
        if entry_path == path and entry_kind == kind:
            return index
    return None


def after_index(entries, path, label):
    """Index of the line after the entry "path" (a leaf, or a block: after its closing line)."""
    leaf = find(entries, path, "leaf")
    if leaf is not None:
        return leaf + 1
    close = find(entries, path, "close")
    if close is not None:
        return close + 1
    raise LocaleError("%s: the entry %s to insert after does not exist" % (label, ".".join(path)))


def insert_app(lines, key, value, after=None):
    """Inserts the leaf "key" (dotted) into the lines of an app file; returns the line index."""
    path = tuple(key.split("."))
    if len(path) < 2:
        raise LocaleError("%s: an app key needs a block (Block.name)" % key)
    entries = scan(lines)
    if find(entries, path, "leaf") is not None or find(entries, path, "open") is not None:
        raise LocaleError("%s: the key exists already" % key)
    # Create the missing blocks from the outside in.
    for depth in range(1, len(path)):
        block = path[:depth]
        if find(entries, block, "leaf") is not None:
            raise LocaleError("%s: %s is a text, not a block" % (key, ".".join(block)))
        if find(entries, block, "open") is None:
            at = end_of_file(lines) if depth == 1 else find(entries, block[:-1], "close")
            lines[at:at] = ["%s'%s' => [" % (INDENT * depth, block[-1]), "%s]," % (INDENT * depth)]
            entries = scan(lines)
    parent = path[:-1]
    if after:
        after_path = tuple(after.split("."))
        if after_path[:-1] != parent:
            raise LocaleError("%s: \"after\" (%s) has to be an entry of the same block" % (key, after))
        at = after_index(entries, after_path, key)
    else:
        at = find(entries, parent, "close")
    lines.insert(at, "%s'%s' => %s," % (INDENT * len(path), path[-1], quote(value)))
    return at


def insert_server(lines, key, value, after=None, under=None):
    """Inserts the flat "key" into the lines of a server file; returns the line index."""
    entries = scan(lines)
    if find(entries, (key,), "leaf") is not None:
        raise LocaleError("%s: the key exists already" % key)
    if after:
        at = after_index(entries, (after,), key)
    elif under:
        starts = [index for index, line in enumerate(lines) if line.strip().startswith("// " + under)]
        if len(starts) != 1:
            raise LocaleError("%s: %d comment lines start with \"// %s\" (one is needed)" % (key, len(starts), under))
        at = starts[0] + 1
        while at < len(lines) and RE_ENTRY.match(lines[at]):
            at += 1
    else:
        at = end_of_file(lines)
    lines.insert(at, "%s'%s' => %s," % (INDENT, key, quote(value)))
    return at


def add_block(lines, name, comment=None):
    """Appends an empty top-level block (app file) unless it exists; returns True when added."""
    entries = scan(lines)
    if find(entries, (name,), "open") is not None:
        return False
    if find(entries, (name,), "leaf") is not None:
        raise LocaleError("block %s: a text of that name exists" % name)
    at = end_of_file(lines)
    comments = [comment] if isinstance(comment, str) else list(comment or [])
    if any(not isinstance(text, str) or "\n" in text for text in comments):
        raise LocaleError("block %s: a comment is one line of text, or a list of lines" % name)
    lines[at:at] = ["%s// %s" % (INDENT, text) for text in comments] + ["%s'%s' => [" % (INDENT, name), "%s]," % INDENT]
    return True


def add_section(lines, text):
    """Appends a comment line (server file) unless one with that text exists; returns True when added."""
    wanted = "%s// %s" % (INDENT, text)
    if wanted in lines:
        return False
    lines.insert(end_of_file(lines), wanted)
    return True


def check_entry(kind, entry, locales):
    """Validates one entry of the request against the locale rules."""
    key = entry.get("key")
    if not isinstance(key, str) or not RE_KEY.match(key):
        raise LocaleError("%s: invalid key %r" % (kind, key))
    values = entry.get("values")
    if not isinstance(values, dict):
        raise LocaleError("%s: \"values\" is missing" % key)
    unknown = sorted(set(values) - set(locales))
    missing = sorted(set(locales) - set(values))
    if unknown:
        raise LocaleError("%s: unknown locales: %s" % (key, ", ".join(unknown)))
    if missing:
        raise LocaleError("%s: no value for: %s" % (key, ", ".join(missing)))
    same = entry.get("same", [])
    reference = values[REFERENCE]
    for locale in locales:
        value = values[locale]
        if not isinstance(value, str) or not value.strip() or value != value.strip():
            raise LocaleError("%s: %s: the value is empty or has surrounding blanks" % (key, locale))
        if "\n" in value or "\r" in value or "\t" in value:
            raise LocaleError("%s: %s: a value is one line of plain text" % (key, locale))
        if sorted(set(RE_PLACEHOLDER.findall(value))) != sorted(set(RE_PLACEHOLDER.findall(reference))):
            raise LocaleError("%s: %s: the placeholders differ from %s" % (key, locale, REFERENCE))
        if locale != REFERENCE and value == reference and locale not in same:
            raise LocaleError("%s: %s: the value is identical to %s (translate it, or list the locale in \"same\")"
                              % (key, locale, REFERENCE))


def read(path):
    with open(path, encoding="utf-8", newline="") as handle:
        text = handle.read()
    if "\r" in text:
        raise LocaleError("%s: CRLF line endings (locale files use LF)" % path)
    return text.split("\n")


def mirror_problem(lines, reference, locale):
    """The first line where a locale file differs from en-US in more than its values, or None."""
    if len(lines) != len(reference):
        return "%d lines, %s has %d" % (len(lines), REFERENCE, len(reference))
    for number, (line, ref) in enumerate(zip(lines, reference), 1):
        if number == 3:
            continue
        if shape(line) != shape(ref.replace(REFERENCE, locale)):
            return "line %d differs from %s" % (number, REFERENCE)
    return None


def apply(request, locales_dir=LOCALES, dry_run=False):
    """Applies a request (the parsed KEYS.json). Returns report lines; raises LocaleError."""
    app_dir = os.path.join(locales_dir, "app")
    server_dir = os.path.join(locales_dir, "server")
    locales = sorted(name[:-4] for name in os.listdir(app_dir) if name.endswith(".php"))
    if REFERENCE not in locales:
        raise LocaleError("%s is missing in %s" % (REFERENCE, app_dir))
    unknown = sorted(set(request) - {"blocks", "sections", "app", "server"})
    if unknown:
        raise LocaleError("unknown parts of the request: %s" % ", ".join(unknown))
    for kind in ("app", "server"):
        seen = set()
        for entry in request.get(kind, []):
            check_entry(kind, entry, locales)
            if entry["key"] in seen:
                raise LocaleError("%s: listed twice" % entry["key"])
            seen.add(entry["key"])

    report = []
    files = {}
    for kind, directory in (("app", app_dir), ("server", server_dir)):
        touched = request.get(kind) or (kind == "app" and request.get("blocks")) or (kind == "server" and request.get("sections"))
        if not touched:
            continue
        files[kind] = {locale: read(os.path.join(directory, locale + ".php")) for locale in locales}
        for locale in locales:
            problem = mirror_problem(files[kind][locale], files[kind][REFERENCE], locale)
            if problem:
                raise LocaleError("%s/%s.php does not mirror %s before the change: %s" % (kind, locale, REFERENCE, problem))

    for block in request.get("blocks", []):
        name, comment = (block.get("name"), block.get("comment")) if isinstance(block, dict) else (block, None)
        if not isinstance(name, str) or not re.match(r"^[A-Za-z][A-Za-z0-9]*$", name):
            raise LocaleError("invalid block name %r" % (name,))
        added = [add_block(files["app"][locale], name, comment) for locale in locales]
        report.append("app: block %s %s" % (name, "added" if all(added) else "exists"))
    for text in request.get("sections", []):
        added = [add_section(files["server"][locale], text) for locale in locales]
        report.append("server: section \"%s\" %s" % (text, "added" if all(added) else "exists"))
    for entry in request.get("app", []):
        at = {insert_app(files["app"][locale], entry["key"], entry["values"][locale], entry.get("after")) for locale in locales}
        if len(at) != 1:
            raise LocaleError("%s: the files disagree about the line (%s)" % (entry["key"], sorted(at)))
        report.append("app: %s at line %d" % (entry["key"], at.pop() + 1))
    for entry in request.get("server", []):
        at = {insert_server(files["server"][locale], entry["key"], entry["values"][locale], entry.get("after"), entry.get("under"))
              for locale in locales}
        if len(at) != 1:
            raise LocaleError("%s: the files disagree about the line (%s)" % (entry["key"], sorted(at)))
        report.append("server: %s at line %d" % (entry["key"], at.pop() + 1))

    for kind, by_locale in files.items():
        for locale in locales:
            problem = mirror_problem(by_locale[locale], by_locale[REFERENCE], locale)
            if problem:
                raise LocaleError("%s/%s.php would not mirror %s: %s" % (kind, locale, REFERENCE, problem))
    if not dry_run:
        for kind, by_locale in files.items():
            for locale in locales:
                with open(os.path.join(locales_dir, kind, locale + ".php"), "w", encoding="utf-8", newline="") as handle:
                    handle.write("\n".join(by_locale[locale]))
    report.append("%s %d locales" % ("checked" if dry_run else "wrote", len(locales)))
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description="Add locale keys to every locale file at the same line.")
    parser.add_argument("request", help="KEYS.json (see the top of this file)")
    parser.add_argument("--dry-run", action="store_true", help="validate and report, write nothing")
    parser.add_argument("--locales", default=LOCALES, help="locale directory (default: src/plib/resources/locales)")
    args = parser.parse_args(argv)
    try:
        with open(args.request, encoding="utf-8") as handle:
            request = json.load(handle)
        if not isinstance(request, dict):
            raise LocaleError("the request has to be a JSON object")
        for line in apply(request, args.locales, args.dry_run):
            print(line)
    except (LocaleError, OSError, ValueError) as error:
        print("error: %s" % error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
