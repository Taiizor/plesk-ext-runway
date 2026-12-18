#!/usr/bin/env python3
"""Verifies the locale files of the extension (src/plib/resources/locales):

  <locale>.php          loader: $messages = server/<locale>.php + ['app' => app/<locale>.php]
  server/<locale>.php   flat keys used by PHP (pm_Locale::lmsg), including the
                        "cli.commands.<command>" descriptions of "plesk ext runway --help"
  app/<locale>.php      nested keys of the React frontend (arrive flattened: "Domain.title")

Checks:
- every locale has a loader that requires its server and app file;
- every key used by PHP (lmsg('...'), dynamic keys below, one "cli.commands.<command>" per
  <command>Command() method of hooks/ApiCli.php) exists in every server file;
- PHP fills the %%placeholders%% of a server message through Modules_Runway_Text::lmsg(), which
  isolates every value (U+2068 ... U+2069): pm_Locale::lmsg() with parameters is an error outside
  library/Text.php, since the check of the right-to-left locales below reads a placeholder as an
  isolated value;
- every key used by the frontend (<Translate content="..."/>, content={'...'},
  translate('...') / lmsg('...') / t('...'), keys marked in data with k('...') (lib/keys.js: a
  registry, an id-to-key map), keys listed in "// i18n-keys: A.b C.d" comments for keys
  built at runtime, and the keys a template literal builds from a string literal of its
  placeholder (`A.b.${known ? state : 'none'}` uses A.b.none: the fallback of a built key is a
  key too)) exists in every app file;
- k() is imported under its own name (`import { k } from '.../keys'`: no alias, no namespace
  import, no re-export) and every use of it is a call with one string literal: the checker
  cannot see a key behind a variable, another name or a function that is passed on;
- every locale defines the same keys as en-US, with the same %%placeholders%%;
- every locale file (loader, server, app) mirrors its en-US counterpart line for line: only the
  string values and line 3 (a comment naming the language) differ, so a key has the same line
  number in every locale;
- the directional controls of every value are balanced (an isolate is closed by U+2069; no
  embedding, override or right-to-left isolate), and in the right-to-left locales (ar, he-IL) no
  path, address, file name, option or size inside a sentence is drawn out of order: such a run of
  Latin text is isolated (U+2066 ... U+2069) or a placeholder (docs/GLOSSARY.md, "Right-to-left
  locales"; docs/UI-REDESIGN.md section 11.2, rules 1 and 2). The levels are resolved with the
  rules of UAX #9 that apply to one paragraph without explicit embeddings: W1 to W7, N0 (bracket
  pairs), N1, N2 and I2. A placeholder counts as an isolated value: the server isolates every one
  (Modules_Runway_Text::lmsg(), checked above), the frontend the ones it fills with isolate() or
  CodeText; a value the frontend fills without isolating it is not seen here, the UI smoke test
  reads it from the rendering (auditPage, kind "direction");
- against a base revision (the merge base of HEAD and --base REV; without --base, of HEAD and
  origin/develop, else develop, else HEAD itself): a key that is new since the base is translated
  in every locale (no value equal to en-US outside KEEP_ENGLISH and SAME_AS_ENGLISH), and the
  en-US value of a key that the base has did not change (a text that changes gets a new key,
  docs/UI-REDESIGN.md section 11.4, rule 7). Without git (a source archive, a container without
  it) and without --base these two checks are skipped with a note; --base that cannot be
  resolved is an error.

Unused keys are reported as warnings only: a server key that no PHP file mentions, an app key
that no pattern above finds and no frontend file mentions as a quoted string.
"""

import os
import re
import subprocess
import sys
import unicodedata

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src")
LOCALES = os.path.join(ROOT, "plib", "resources", "locales")
FRONTEND = os.path.join(ROOT, "frontend")
CLI_HOOK = os.path.join(ROOT, "plib", "hooks", "ApiCli.php")
REFERENCE = "en-US.php"

# Server keys built dynamically in PHP code.
DYNAMIC = {
    "fieldMemoryMb", "fieldCpuPercent", "fieldTasks",
    "messageAction_start", "messageAction_stop", "messageAction_restart",
}

# Frontend keys looked up by the SDK itself: the page title of every route component.
DYNAMIC_APP = {"Overview.title", "Toolchains.title", "Server.title", "Domain.title", "AddApplication.title"}

RE_ENTRY = re.compile(r"""^\s*'([A-Za-z0-9_.-]+)'\s*=>\s*(?:'((?:[^'\\]|\\.)*)'|(\[))\s*,?\s*$""")
RE_CLOSE = re.compile(r"^\s*\],?\s*;?\s*$")
RE_PLACEHOLDER = re.compile(r"%%(\w+)%%")
RE_VALUE = re.compile(r"""^(\s*'[A-Za-z0-9_.-]+'\s*=>\s*)'(?:[^'\\]|\\.)*'(\s*,?\s*)$""")
# Line 3 of a translation names its language (a comment); en-US has "//" there.
LANGUAGE_LINE = 3

# Keys that stay English in every locale on purpose: product names and technical terms
# (docs/GLOSSARY.md, "Kept in English"). Other values identical to en-US are counted, and listed
# with --untranslated: some are correct (a word spelled the same way), others were never translated.
KEEP_ENGLISH = {
    "server:buttonAdminTitle", "server:buttonDomainTitle", "app:Overview.title", "app:Domain.title",
    "app:Overview.serverSystemd", "app:Overview.serverSelinux", "app:Domain.status.pid",
    "app:Operations.formats.slack", "app:Operations.formats.discord", "app:Operations.formats.telegram",
    "app:Operations.formats.teams", "app:Operations.formats.google_chat", "app:Operations.formats.ntfy",
    # The Runway version on the home's Server shortcut: the product name and the version number.
    "app:Home.server.version",
}

# Values that equal en-US on purpose in some locales only: the word is spelled the same way in that
# language. A key that is new against the base fails where a locale keeps the en-US value, unless
# the key is in KEEP_ENGLISH (every locale) or listed here for that locale.
SAME_AS_ENGLISH = {
    # "Errors: %%count%%": "errors" is the Catalan plural of "error".
    "app:Ui.errorCount": {"ca-ES"},
    # "Ports: %%count%%" (the size of the port range on the Server page): the same noun in German and Catalan.
    "app:Server.ports.count": {"de-DE", "ca-ES"},
    # The title of the server card "System": the same noun in these languages.
    "app:Server.system.title": {"da-DK", "de-DE", "nb-NO", "pl-PL", "sv-SE"},
    # The title of the card "Notifications": the French noun is spelled the same way.
    "app:Card.notifications.title": {"fr-FR"},
    # The links of Runway's navigation (WP2.1). "Applications" is the French plural as well;
    # "Toolchains" and "Server" keep the words of the old overview's links, which they took over: the
    # loanword and the noun are spelled the same way there.
    "app:Nav.applications": {"fr-FR"},
    "app:Nav.toolchains": {"de-DE", "nl-NL", "pt-BR"},
    "app:Nav.server": {"cs-CZ", "da-DK", "de-DE", "id-ID", "it-IT", "nb-NO", "nl-NL", "ro-RO", "sv-SE", "tl-PH"},
    # The two modes of the application page (WP2.2, "View options" of the home): "Simple" is French as
    # well; "Advanced" takes over the Filipino of the old form's "Advanced" section, the loanword.
    "app:App.mode.simple": {"fr-FR"},
    "app:App.mode.advanced": {"tl-PH"},
    # The name of the mode switch of the application page (WP3.1): "Mode" in Catalan, French,
    # Indonesian and the loanword of Filipino.
    "app:App.mode.label": {"ca-ES", "fr-FR", "id-ID", "tl-PH"},
    # The group heading "Administrator" of the application page (WP3.1): the same noun in these languages.
    "app:App.group.admin": {"da-DK", "de-DE", "id-ID", "nb-NO", "pl-PL", "ro-RO", "tl-PH"},
    # "Variables: %%count%%" of the card Environment variables (WP3.1): the Catalan and Spanish plural.
    "app:Card.env.count": {"ca-ES", "es-ES"},
    # The route title of the Server page (WP3.1): the words of Nav.server.
    "app:Server.title": {"cs-CZ", "da-DK", "de-DE", "id-ID", "it-IT", "nb-NO", "nl-NL", "ro-RO", "sv-SE", "tl-PH"},
    # The group "Deployments" of the notifications card's events (WP3.4): the Dutch strings use the loanword
    # ("Deployment geslaagd", Operations.events.deploy_succeeded).
    "app:Card.notifications.deployments": {"nl-NL"},
    # The process filter of the logs view (WP3.5): the Swedish noun is spelled the same way
    # (Domain.workers.process "Process %%number%%").
    "app:Task.logs.process": {"sv-SE"},
    # The columns "Type" and "Release" of the console's deployment history (WP5.3): the noun is spelled the
    # same way there; "Release" is the loanword these locales use for a release (docs/GLOSSARY.md).
    "app:Console.deploy.type": {"da-DK", "fr-FR", "nb-NO", "nl-NL"},
    "app:Console.deploy.release": {"de-DE", "it-IT", "nl-NL", "pt-BR", "tl-PH"},
    # The limit line of a chart (WP6.1): "Limit" is the noun of their "Resource limits" in these languages.
    "app:Chart.limit": {"cs-CZ", "de-DE", "pl-PL"},
    # The value text of a chart's cursor (WP6.1): a time and its values, a label and its value, joined by
    # the colon of the language (French puts a space before it, Chinese writes the full-width one): no words.
    "app:Chart.point": {"ar", "ca-ES", "cs-CZ", "da-DK", "de-DE", "el-GR", "es-ES", "fi-FI", "he-IL", "hu-HU", "id-ID", "it-IT", "ja-JP", "ko-KR", "ms-MY", "nb-NO", "nl-NL", "pl-PL", "pt-BR", "pt-PT", "ro-RO", "ru-RU", "sv-SE", "th-TH", "tl-PH", "tr-TR", "uk-UA", "vi-VN"},
    "app:Chart.pointValue": {"ar", "ca-ES", "cs-CZ", "da-DK", "de-DE", "el-GR", "es-ES", "fi-FI", "he-IL", "hu-HU", "id-ID", "it-IT", "ja-JP", "ko-KR", "ms-MY", "nb-NO", "nl-NL", "pl-PL", "pt-BR", "pt-PT", "ro-RO", "ru-RU", "sv-SE", "th-TH", "tl-PH", "tr-TR", "uk-UA", "vi-VN"},
    # The limit sentence of a chart's description (the repair of WP6.1): the word of Chart.limit and its value.
    "app:Chart.limitValue": {"cs-CZ", "de-DE", "pl-PL"},
}

# Without --base the checks against a base compare with the merge base of HEAD and the first of
# these that git knows (the main branch of the repository), else with HEAD itself.
DEFAULT_BASES = ("origin/develop", "develop")


def parse_lines(lines, nested, label):
    """Returns {dotted key: value} of the lines of a locale file that returns an array (one entry
    per line). `label` names the file in an error."""
    keys = {}
    stack = []
    for number, line in enumerate(lines, 1):
        stripped = line.strip()
        if not stripped or stripped.startswith("//"):
            continue
        match = RE_ENTRY.match(line)
        if match:
            key, value, opens = match.groups()
            if opens:
                if not nested:
                    raise SystemExit("%s:%d: nested section %s in a flat locale file" % (label, number, key))
                stack.append(key)
                continue
            keys[".".join(stack + [key])] = value
            continue
        if RE_CLOSE.match(line) and stack:
            stack.pop()
    return keys


def parse_file(path, nested):
    """Returns {dotted key: value} of a locale file that returns an array (one entry per line)."""
    with open(path, encoding="utf-8") as fh:
        return parse_lines(fh, nested, path)


def check_loader(path, name):
    """The loader must require server/<name> and app/<name>."""
    with open(path, encoding="utf-8") as fh:
        text = fh.read()
    problems = []
    for part in ("server", "app"):
        if not re.search(r"require\s+__DIR__\s*\.\s*'/%s/%s'" % (part, re.escape(name)), text):
            problems.append("%s: the loader does not require %s/%s" % (name, part, name))
    if "$messages['app']" not in text:
        problems.append("%s: the loader does not set $messages['app']" % name)
    return problems


def shape(line):
    """The line with its string value blanked: what has to match en-US line for line."""
    return RE_VALUE.sub(r"\1''\2", line)


def check_layout(label, path, reference_path, code):
    """A locale file mirrors its en-US counterpart line for line (the same comments, brackets and
    keys on the same lines; the locale code in place of en-US); only the string values and line
    LANGUAGE_LINE differ. Reports the first difference."""
    if not (os.path.isfile(path) and os.path.isfile(reference_path)):
        return []
    with open(path, encoding="utf-8", newline="") as fh:
        lines = fh.read().split("\n")
    with open(reference_path, encoding="utf-8", newline="") as fh:
        reference = fh.read().split("\n")
    for number, (line, ref) in enumerate(zip(lines, reference), 1):
        if number == LANGUAGE_LINE:
            if not line.startswith("//"):
                return ["%s:%d: line %d must be the comment that names the language" % (label, number, number)]
        elif shape(line) != shape(ref.replace("en-US", code)):
            return ["%s:%d: differs from line %d of %s (every locale mirrors it line for line; only the "
                    "string values and line %d may differ)" % (label, number, number, REFERENCE, LANGUAGE_LINE)]
    if len(lines) != len(reference):
        return ["%s: %d lines, %s has %d (every locale mirrors it line for line)"
                % (label, len(lines), REFERENCE, len(reference))]
    return []


def cli_keys():
    """One "cli.commands.<command>" key per <command>Command() method of the CLI hook."""
    if not os.path.isfile(CLI_HOOK):
        return set()
    with open(CLI_HOOK, encoding="utf-8") as fh:
        text = fh.read()
    keys = set()
    for method in re.findall(r"function\s+([a-z][A-Za-z0-9]*)Command\s*\(", text):
        keys.add("cli.commands." + re.sub(r"([A-Z])", lambda m: "-" + m.group(1).lower(), method))
    return keys


# A call of Plesk's message function; with parameters it belongs in library/Text.php only.
RE_PLESK_LMSG = re.compile(r"pm_Locale::lmsg\s*\(")
TEXT_HELPER = os.path.join(ROOT, "plib", "library", "Text.php")
LMSG_RULE = ("pm_Locale::lmsg() with parameters: use Modules_Runway_Text::lmsg(), which isolates them "
             "(docs/UI-REDESIGN.md section 11.2, rule 1)")


def has_second_argument(text, start):
    """Whether the call whose arguments start at text[start] (after its "(") has a second argument:
    a comma outside brackets and quoted strings before its closing parenthesis."""
    depth, quote, index = 0, None, start
    while index < len(text):
        char = text[index]
        if quote:
            if char == "\\":
                index += 1
            elif char == quote:
                quote = None
        elif char in "'\"":
            quote = char
        elif char in "([{":
            depth += 1
        elif char in ")]}":
            if not depth:
                return False
            depth -= 1
        elif char == "," and not depth:
            return True
        index += 1
    return False


def lmsg_parameter_problems(text, label):
    """The pm_Locale::lmsg() calls with parameters of a PHP file: a placeholder filled there is
    not isolated, and a path in it is drawn out of order in Arabic and Hebrew."""
    return ["%s:%d: %s" % (label, text.count("\n", 0, match.start()) + 1, LMSG_RULE)
            for match in RE_PLESK_LMSG.finditer(text) if has_second_argument(text, match.end())]


def php_message_problems():
    """lmsg_parameter_problems() of every PHP file of the extension but library/Text.php."""
    problems = []
    for dirpath, _dirs, files in os.walk(os.path.join(ROOT, "plib")):
        if os.path.abspath(dirpath).startswith(os.path.abspath(LOCALES)):
            continue
        for name in sorted(files):
            path = os.path.join(dirpath, name)
            if name.endswith((".php", ".phtml")) and os.path.abspath(path) != os.path.abspath(TEXT_HELPER):
                with open(path, encoding="utf-8") as fh:
                    problems.extend(lmsg_parameter_problems(fh.read(), os.path.relpath(path, ROOT)))
    return problems


def php_keys():
    required, mentioned = set(DYNAMIC) | cli_keys(), set(DYNAMIC) | cli_keys()
    literal = re.compile(r"lmsg\(\s*'([A-Za-z0-9_.-]+)'\s*[,)]")
    quoted = re.compile(r"'([A-Za-z][A-Za-z0-9_.-]*)'")
    for dirpath, _dirs, files in os.walk(os.path.join(ROOT, "plib")):
        if os.path.abspath(dirpath).startswith(os.path.abspath(LOCALES)):
            continue
        for name in files:
            if name.endswith((".php", ".phtml")):
                with open(os.path.join(dirpath, name), encoding="utf-8") as fh:
                    text = fh.read()
                required.update(literal.findall(text))
                mentioned.update(quoted.findall(text))
    return required, mentioned


# k('Some.key') of lib/keys.js marks a locale key that lives in data. Whatever hides a key from
# this checker is an error: a call with anything but one string literal, k under another name
# (an alias, a namespace import, a re-export, a dynamic import), k passed on as a value.
RE_K_IDENT = re.compile(r"""(?<![A-Za-z0-9_$.'"])k(?![A-Za-z0-9_$'"])""")
RE_K_CALL = re.compile(r"""k\s*\(\s*(?:(["'])([A-Za-z0-9_.-]+)\1\s*,?\s*\))?""")
# Every statement that names a module: "... from '<module>'", import('<module>'), require('<module>').
RE_FROM = re.compile(r"""\b(import|export)\b([^;'"`]*?)\bfrom\s*["']([^"']+)["']""")
RE_DYNAMIC = re.compile(r"""\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)""")
RE_K_ONLY = re.compile(r"""^\s*\{\s*k\s*,?\s*\}\s*$""")
K_IMPORT_RULE = "import k as \"import { k } from '.../keys'\": an alias, a namespace import, a re-export or a dynamic import hides the keys"
# A quoted string that looks like an app key ("Domain.status.title"): it counts as a use for the
# report of unused keys, like any quoted string does for the server keys.
RE_QUOTED_KEY = re.compile(r"""["'`]([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+)["'`]""")
# A template literal that builds a key: a key prefix ("Common.job.") and a placeholder.
RE_TEMPLATE_KEY = re.compile(r"""`([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*\.)\$\{""")
RE_LITERAL_PART = re.compile(r"""(["'])([A-Za-z0-9_-]+)\1""")
RE_KEY_SUFFIX = re.compile(r"""[A-Za-z0-9_.-]*""")


def template_keys(line):
    """The keys that template literals of one line of code build from a string literal inside
    their one placeholder: `Common.job.${known ? state : 'none'}` uses Common.job.none (and the key
    of every other literal in it). A key built only from a value ("Schedules.${summary.key}") is
    listed in an "// i18n-keys:" comment instead; a comparison belongs outside the template, since
    its literal would count as a key too. A template with more than one placeholder is not read."""
    keys = set()
    for match in RE_TEMPLATE_KEY.finditer(line):
        depth, index = 1, match.end()
        while index < len(line) and depth:
            if line[index] == "{":
                depth += 1
            elif line[index] == "}":
                depth -= 1
            index += 1
        if depth:
            continue
        suffix = RE_KEY_SUFFIX.match(line, index).group(0)
        if not line.startswith("`", index + len(suffix)):
            continue
        for _quote, part in RE_LITERAL_PART.findall(line[match.end():index - 1]):
            keys.add(match.group(1) + part + suffix)
    return keys


def code_part(line):
    """The line without a trailing // comment. Quotes are followed, so the // of a URL in a string
    stays, and only a // at the start of the line or after white space counts (not the one inside
    a regular expression). Nothing else is removed: a k('...') inside a string still counts as a
    use. That is the safe direction: a key too many is an error somebody reads, a key too few
    ships as "[Some.key]"."""
    quote = None
    index = 0
    while index < len(line):
        char = line[index]
        if quote:
            if char == "\\":
                index += 1
            elif char == quote:
                quote = None
        elif char in "'\"`":
            quote = char
        elif char == "/" and line.startswith("//", index) and (index == 0 or line[index - 1].isspace()):
            return line[:index]
        index += 1
    return line


def code_lines(text):
    """(number, code) of the lines that are not comments. Documentation is no use of a key
    (lib/keys.js explains k() with an example call): a line that starts with //, /* or *, every
    line of a block comment that opens at the start of a line (also the ones without a leading
    star), and the // comment that ends a line of code."""
    in_block = False
    for number, line in enumerate(text.split("\n"), 1):
        commented = False
        if in_block:
            end = line.find("*/")
            if end == -1:
                continue
            in_block, commented = False, True
            line = line[end + 2:]
        # A block comment at the start of what is left: what follows its end on the same line is
        # code again; without an end the comment runs on over the next lines.
        while line.lstrip().startswith("/*"):
            commented = True
            rest = line.lstrip()
            end = rest.find("*/", 2)
            if end == -1:
                in_block, line = True, ""
                break
            line = rest[end + 2:]
        stripped = line.lstrip()
        if (commented and not stripped) or stripped.startswith(("//", "*")):
            continue
        yield number, code_part(line)


def is_keys_module(module):
    """Whether a module specifier names lib/keys.js ("./keys", "../lib/keys.js")."""
    return module.replace("\\", "/").split("/")[-1] in ("keys", "keys.js")


def key_imports(text, label):
    """How a file gets k(): (imported, lines of the import statements, problems). The only form
    that keeps every key visible is `import { k } from '.../keys'`."""
    imported, lines, problems = False, set(), []
    for match in RE_FROM.finditer(text):
        if not is_keys_module(match.group(3)):
            continue
        first = text.count("\n", 0, match.start()) + 1
        lines.update(range(first, text.count("\n", 0, match.end()) + 2))
        if match.group(1) == "import" and RE_K_ONLY.match(match.group(2)):
            imported = True
        else:
            problems.append("%s:%d: %s" % (label, first, K_IMPORT_RULE))
    for match in RE_DYNAMIC.finditer(text):
        if is_keys_module(match.group(1)):
            problems.append("%s:%d: %s" % (label, text.count("\n", 0, match.start()) + 1, K_IMPORT_RULE))
    return imported, lines, problems


def marked_keys(text, label):
    """Keys marked with k('...') in the code of one file, and what hides a key: (keys, problems).
    In a file that imports k every use of the name has to be a call with one string literal; in
    any other file a k('...') call still counts (a key too many is the safe direction), and a
    function of its own that happens to be called k is left alone."""
    keys = set()
    imported, import_lines, problems = key_imports(text, label)
    for number, line in code_lines(text):
        if number in import_lines:
            continue
        for found in RE_K_IDENT.finditer(line):
            call = RE_K_CALL.match(line, found.start())
            if call and call.group(2):
                keys.add(call.group(2))
            elif not imported:
                continue
            elif call:
                problems.append("%s:%d: k() must be called with one string literal (a locale key)" % (label, number))
            else:
                problems.append("%s:%d: k must be called where it stands, with one string literal: "
                                "passed on or renamed, it hides its keys" % (label, number))
    return keys, problems


def frontend_keys(root=None):
    """(required, mentioned, problems) of the frontend sources below root (default: src/frontend):
    the keys the code uses, every quoted string that looks like a key, and misused k() calls."""
    root = FRONTEND if root is None else root
    required, problems = set(DYNAMIC_APP), []
    mentioned = set()
    patterns = [
        re.compile(r"""content=["']([A-Za-z0-9_.-]+)["']"""),
        re.compile(r"""content=\{\s*["']([A-Za-z0-9_.-]+)["']\s*\}"""),
        re.compile(r"""\b(?:translate|lmsg|t)\(\s*["']([A-Za-z0-9_.-]+)["']"""),
    ]
    listed = re.compile(r"//\s*i18n-keys:\s*([^\n]+)")
    if not os.path.isdir(root):
        return required, mentioned, problems
    for dirpath, _dirs, files in os.walk(root):
        for name in sorted(files):
            if name.endswith((".js", ".jsx")):
                path = os.path.join(dirpath, name)
                with open(path, encoding="utf-8") as fh:
                    text = fh.read()
                for pattern in patterns:
                    required.update(pattern.findall(text))
                for group in listed.findall(text):
                    required.update(re.findall(r"[A-Za-z0-9_.-]+", group))
                marked, misused = marked_keys(text, os.path.relpath(path, root).replace(os.sep, "/"))
                required.update(marked)
                for _number, line in code_lines(text):
                    required.update(template_keys(line))
                problems.extend(misused)
                mentioned.update(RE_QUOTED_KEY.findall(text))
    return required, mentioned | required, problems


def compare(kind, name, keys, reference, required, errors):
    for key in sorted((required | set(reference)) - set(keys)):
        errors.append("%s/%s: missing key %s" % (kind, name, key))
    if name == REFERENCE:
        return
    for key in sorted(set(keys) - set(reference)):
        errors.append("%s/%s: key %s is not in %s" % (kind, name, key, REFERENCE))
    for key, value in reference.items():
        if key in keys and sorted(set(RE_PLACEHOLDER.findall(value))) != sorted(set(RE_PLACEHOLDER.findall(keys[key]))):
            errors.append("%s/%s: placeholder mismatch in %s" % (kind, name, key))


def same_as_english_allowed(tag, code):
    """Whether the value of kind:key may equal en-US in the locale `code` (KEEP_ENGLISH, SAME_AS_ENGLISH)."""
    return tag in KEEP_ENGLISH or code in SAME_AS_ENGLISH.get(tag, ())


def untranslated(data):
    """(locale, kind:key, value) of values identical to en-US outside KEEP_ENGLISH and SAME_AS_ENGLISH."""
    reference = data.get(REFERENCE, {"server": {}, "app": {}})
    found = []
    for name, parts in sorted(data.items()):
        if name == REFERENCE:
            continue
        for kind in ("server", "app"):
            for key, value in parts[kind].items():
                tag = "%s:%s" % (kind, key)
                if value and value == reference[kind].get(key) and not same_as_english_allowed(tag, name[:-len(".php")]):
                    found.append((name, tag, value))
    return found


# Right-to-left locales (docs/UI-REDESIGN.md section 11.2, rule 1): a path, address, file name,
# option or version written inside a sentence of these locales is isolated, so that the
# bidirectional algorithm of the browser cannot move its first or last character to the other side
# ("/healthz" would show as "healthz/", ".env" as "env.", "https://" as "//:https"). Isolated means
# wrapped in U+2066 LEFT-TO-RIGHT ISOLATE (or U+2068 FIRST STRONG ISOLATE) and U+2069 POP
# DIRECTIONAL ISOLATE, the text form of CodeText's <bdi dir="ltr">, or given as a %%placeholder%%
# that the code fills with an isolated value (lib/format.js, isolate(); on the server every value,
# Modules_Runway_Text::lmsg(), see php_message_problems()).
RTL_LOCALES = ("ar", "he-IL")
# Keys printed to a terminal ("plesk ext runway --help"), where no bidirectional algorithm runs and
# the isolating characters would be printed as they are.
RTL_PLAIN_TEXT = ("server:cli.",)
LRI, RLI, FSI, PDI = "\u2066", "\u2067", "\u2068", "\u2069"
# Characters that are not used at all: right-to-left isolates and the embeddings and overrides that
# isolates replace (an embedding is not closed by the end of a value and leaks into the page).
FORBIDDEN_CONTROLS = {RLI: "U+2067", "\u202a": "U+202A", "\u202b": "U+202B", "\u202c": "U+202C", "\u202d": "U+202D", "\u202e": "U+202E"}
# The neutral stand-in of an isolated span and of a placeholder: an object character.
OBJECT = "￼"
# What surrounds a fragment without belonging to it: opening brackets and quotes before it, closing
# ones and sentence punctuation after it (also the Arabic comma, semicolon and question mark).
FRAGMENT_OPENERS = "([{«\"'“‘"
FRAGMENT_CLOSERS = ")]}»\"'”’.,;:!?،؛؟"
# The hyphen that joins a Hebrew prefix to the word after it ("ב-GitHub") and the maqaf.
PREFIX_JOINERS = "-־"
# The paired brackets of rule N0 (Bidi_Paired_Bracket of BidiBrackets.txt, the ones a text of this
# extension can hold): opening bracket to closing bracket. U+2329 and U+232A pair like their canonical
# equivalents U+3008 and U+3009. BD16 stops looking for pairs at an opening bracket beyond 63 open ones.
BRACKETS = {
    "(": ")", "[": "]", "{": "}", "\u2045": "\u2046", "\u207d": "\u207e", "\u208d": "\u208e",
    "\u3008": "\u3009", "\u300a": "\u300b", "\u300c": "\u300d", "\u300e": "\u300f", "\u3010": "\u3011",
    "\u3014": "\u3015", "\u3016": "\u3017", "\u3018": "\u3019", "\u301a": "\u301b",
    "\uff08": "\uff09", "\uff3b": "\uff3d", "\uff5b": "\uff5d", "\uff5f": "\uff60", "\uff62": "\uff63",
}
BRACKET_EQUIVALENTS = {"\u2329": "\u3008", "\u232a": "\u3009"}
BRACKET_DEPTH = 63
RE_LATIN = re.compile(r"[A-Za-z]")
RE_NUMBER_UNIT = re.compile(r"(\d[\d.,]*)([\s\u00a0\u202f]+)([A-Za-z]+)")
RE_PHP_ESCAPE = re.compile(r"\\([\\'])")


def php_text(value):
    """The text of a single-quoted PHP string literal's content: \\' and \\\\ unescaped."""
    return RE_PHP_ESCAPE.sub(r"\1", value)


def isolate_problems(text):
    """What is wrong with the directional controls of a text (any locale): an isolate that is not
    closed, a U+2069 without an isolate, an embedding, an override or a right-to-left isolate."""
    problems, depth = [], 0
    for char in text:
        if char in FORBIDDEN_CONTROLS:
            problems.append("%s is not used (isolate technical text with U+2066 ... U+2069)" % FORBIDDEN_CONTROLS[char])
        if char in (LRI, RLI, FSI):
            depth += 1
        elif char == PDI:
            if depth == 0:
                problems.append("U+2069 without an isolate to close")
            else:
                depth -= 1
    if depth:
        problems.append("an isolate (U+2066 or U+2068) is not closed with U+2069")
    return problems


def outside_isolates(text):
    """The text as the paragraph around it sees it: every isolated span and every placeholder
    becomes one neutral object character (the bidirectional algorithm treats an isolate as a
    neutral character; the code fills placeholders with isolated values)."""
    out, depth = [], 0
    for char in text:
        if char in (LRI, RLI, FSI):
            if depth == 0:
                out.append(OBJECT)
            depth += 1
        elif char == PDI and depth:
            depth -= 1
        elif depth == 0:
            out.append(char)
    return RE_PLACEHOLDER.sub(OBJECT, "".join(out))


def bidi_type(char):
    return "ON" if char == OBJECT else (unicodedata.bidirectional(char) or "ON")


def bracket_pairs(text, types):
    """[(opening index, closing index)] of the bracket pairs of the text (BD16 of UAX #9), sorted by
    the opening bracket: a closing bracket pairs with the nearest open bracket of its kind, which
    closes the brackets opened after it; a closing bracket without one is no pair. Only a bracket
    whose resolved type is still ON counts."""
    stack, pairs = [], []
    for index, char in enumerate(text):
        if types[index] != "ON":
            continue
        char = BRACKET_EQUIVALENTS.get(char, char)
        if char in BRACKETS:
            if len(stack) == BRACKET_DEPTH:
                break
            stack.append((BRACKETS[char], index))
        elif char in BRACKETS.values():
            for depth in range(len(stack) - 1, -1, -1):
                if stack[depth][0] == char:
                    pairs.append((stack[depth][1], index))
                    del stack[depth:]
                    break
    return sorted(pairs)


def rtl_levels(text):
    """The resolved embedding level of every character of the text as one paragraph of a
    right-to-left page (level 1) without explicit embeddings: the weak types (W1 to W7), the
    bracket pairs (N0), the other neutral types (N1, N2) and the implicit levels (I2) of the
    Unicode bidirectional algorithm (UAX #9). An even level is left to right."""
    types = [bidi_type(char) for char in text]
    original = list(types)
    count = len(types)
    previous = "R"
    for index, kind in enumerate(types):  # W1
        if kind == "NSM":
            types[index] = previous
        else:
            previous = kind
    strong = "R"
    for index, kind in enumerate(types):  # W2, W3
        if kind in ("L", "R", "AL"):
            strong = kind
        elif kind == "EN" and strong == "AL":
            types[index] = "AN"
    types = ["R" if kind == "AL" else kind for kind in types]
    for index in range(1, count - 1):  # W4
        before, after = types[index - 1], types[index + 1]
        if types[index] == "ES" and before == after == "EN":
            types[index] = "EN"
        elif types[index] == "CS" and before == after and before in ("EN", "AN"):
            types[index] = before
    index = 0
    while index < count:  # W5
        if types[index] != "ET":
            index += 1
            continue
        end = index
        while end < count and types[end] == "ET":
            end += 1
        if (index and types[index - 1] == "EN") or (end < count and types[end] == "EN"):
            types[index:end] = ["EN"] * (end - index)
        index = end
    types = ["ON" if kind in ("ES", "ET", "CS") else kind for kind in types]  # W6
    strong = "R"
    for index, kind in enumerate(types):  # W7
        if kind in ("L", "R"):
            strong = kind
        elif kind == "EN" and strong == "L":
            types[index] = "L"
    for opening, closing in bracket_pairs(text, types):  # N0
        # A pair takes the page's direction (R) when a strong type of it stands between the brackets
        # (numbers count as R), else the other direction (L) when that one stands between them and
        # before the opening bracket too; a pair without a strong type inside is left to N1 and N2.
        inside = {strong_direction(kind) for kind in types[opening + 1:closing] if kind in ("L", "R", "EN", "AN")}
        if not inside:
            continue
        direction = "R"
        if "R" not in inside:
            before = next((strong_direction(kind) for kind in reversed(types[:opening]) if kind in ("L", "R", "EN", "AN")), "R")
            direction = "L" if before == "L" else "R"
        for bracket in (opening, closing):
            types[bracket] = direction
            follower = bracket + 1
            while follower < count and original[follower] == "NSM":  # marks on a bracket take its direction
                types[follower] = direction
                follower += 1
    index = 0
    while index < count:  # N1, N2: a run of neutrals takes its neighbours' direction, else the page's
        if types[index] in ("L", "R", "EN", "AN"):
            index += 1
            continue
        end = index
        while end < count and types[end] not in ("L", "R", "EN", "AN"):
            end += 1
        before = strong_direction(types[index - 1]) if index else "R"
        after = strong_direction(types[end]) if end < count else "R"
        types[index:end] = [before if before == after else "R"] * (end - index)
        index = end
    return [2 if kind in ("L", "EN", "AN") else 1 for kind in types]  # I2


def strong_direction(kind):
    """The direction a resolved type gives the neutrals next to it: numbers count as right to left (N1)."""
    return "R" if kind in ("R", "EN", "AN") else kind


def visual(text, levels):
    """The text in the order a reader sees it from left to right (rule L2 of UAX #9)."""
    chars, levels = list(text), list(levels)
    for level in range(max(levels or [0]), 0, -1):
        index = 0
        while index < len(chars):
            if levels[index] < level:
                index += 1
                continue
            end = index
            while end < len(chars) and levels[end] >= level:
                end += 1
            chars[index:end] = chars[index:end][::-1]
            levels[index:end] = levels[index:end][::-1]
            index = end
    return "".join(chars)


def unisolated_fragments(value):
    """[(fragment, how it shows)] of the technical fragments of a right-to-left locale's value that
    are not isolated and that the bidirectional algorithm breaks: a run of Latin text (a path, an
    address, a file name, an option, a version) one of whose characters takes the direction of
    the sentence around it, typically a leading "/", "." or "-" or a trailing "/", "*", "+" or ">";
    and a number with the Latin unit after it whose space takes that direction ("1 GiB" drawn as
    "GiB 1"). Brackets, quotes and sentence punctuation around a fragment, and the hyphen of a
    Hebrew prefix ("ב-GitHub"), do not belong to it."""
    text = outside_isolates(php_text(value))
    levels = rtl_levels(text)
    found = []
    for token in re.finditer(r"[^\s%s]+" % OBJECT, text):
        pieces, start = [], token.start()
        for index in range(token.start(), token.end()):
            if bidi_type(text[index]) in ("R", "AL"):
                if start < index:
                    pieces.append((start, index))
                start = index + 1
        if start < token.end():
            pieces.append((start, token.end()))
        for begin, end in pieces:
            prefixed = begin > token.start()
            while begin < end and (text[begin] in FRAGMENT_OPENERS or (prefixed and text[begin] in PREFIX_JOINERS)):
                begin += 1
            while begin < end and text[end - 1] in FRAGMENT_CLOSERS:
                end -= 1
            fragment = text[begin:end]
            if RE_LATIN.search(fragment) and any(level % 2 for level in levels[begin:end]):
                found.append((fragment, visual(fragment, levels[begin:end])))
    # A number and the Latin unit after it ("1 GiB", rule 2 of 11.2): the space between them takes the sentence's
    # direction unless a Latin word before the number holds the run together ("Go 1.27.4" is drawn in order).
    for match in RE_NUMBER_UNIT.finditer(text):
        if any(levels[index] % 2 for index in range(match.start(2), match.end(2))):
            found.append((match.group(0), visual(match.group(0), levels[match.start():match.end()])))
    return found


def direction_errors(data):
    """Errors of the directional controls (every locale) and of the unisolated technical fragments
    of the right-to-left locales (RTL_LOCALES)."""
    errors = []
    for name, parts in sorted(data.items()):
        code = name[:-len(".php")]
        for kind in ("server", "app"):
            for key, value in sorted(parts[kind].items()):
                if not value:
                    continue
                errors.extend("%s/%s: %s: %s" % (kind, name, key, problem) for problem in isolate_problems(php_text(value)))
                if code not in RTL_LOCALES or ("%s:%s" % (kind, key)).startswith(RTL_PLAIN_TEXT):
                    continue
                for fragment, shown in unisolated_fragments(value):
                    errors.append("%s/%s: %s: %r is not isolated and shows as %r in right-to-left text: wrap it in "
                                  "U+2066 ... U+2069 (docs/GLOSSARY.md, \"Right-to-left locales\")" % (kind, name, key, fragment, shown))
    return errors


def git(args, cwd):
    """(ok, stdout) of a git command run in `cwd`; ok is False without git or outside a repository."""
    try:
        done = subprocess.run(["git"] + list(args), cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except OSError:
        return False, ""
    return done.returncode == 0, done.stdout.decode("utf-8", "replace")


def resolve_base(requested=None, cwd=None):
    """(commit, label, problem) of the revision the locale files are compared with: the merge base
    of HEAD and `requested`; without a request, of HEAD and the first of DEFAULT_BASES that git
    knows, else HEAD itself (the uncommitted changes). commit is None when there is nothing to
    compare with: then label says why (no repository, no git) and the checks are skipped, unless
    a base was requested, which makes it a problem (an error)."""
    cwd = cwd or LOCALES
    ok, head = git(["rev-parse", "--verify", "--quiet", "HEAD"], cwd)
    if not ok or not head.strip():
        if requested:
            return None, None, "--base %s: no git repository with a commit here" % requested
        return None, "no git repository here", None
    for candidate in [requested] if requested else DEFAULT_BASES:
        ok, commit = git(["merge-base", "HEAD", candidate], cwd)
        if ok and commit.strip():
            return commit.strip(), candidate, None
        if requested:
            return None, None, ("--base %s: no merge base with HEAD (unknown revision, or history that was not "
                                "fetched: a CI checkout needs fetch-depth: 0)" % requested)
    return head.strip(), "HEAD", None


def base_reference(commit, locales=None):
    """{"server": {...}, "app": {...}}: the en-US values at `commit` (a file it does not have is
    empty). `locales`: the locale folder of the working tree (default: the extension's)."""
    reference = {}
    for kind, nested in (("server", False), ("app", True)):
        ok, text = git(["show", "%s:./%s" % (commit, REFERENCE)], os.path.join(locales or LOCALES, kind))
        reference[kind] = parse_lines(text.split("\n"), nested, "%s:%s/%s" % (commit[:12], kind, REFERENCE)) if ok else {}
    return reference


def base_checks(data, base, label):
    """Errors of the checks against a base (`base`: base_reference()): a key that is new since the
    base keeps the en-US value in a locale (outside KEEP_ENGLISH and SAME_AS_ENGLISH), or the en-US
    value of a key that the base has changed (rule 7 of docs/UI-REDESIGN.md section 11.4)."""
    errors = []
    reference = data.get(REFERENCE, {"server": {}, "app": {}})
    for kind in ("server", "app"):
        old, now = base.get(kind, {}), reference[kind]
        for key in sorted(now):
            if key in old:
                if now[key] != old[key]:
                    errors.append("%s/%s: the value of %s changed since %s (%r, before %r): a text that changes its "
                                  "wording gets a new key, the old one keeps its translations"
                                  % (kind, REFERENCE, key, label, now[key], old[key]))
                continue
            if not now[key]:
                continue
            tag = "%s:%s" % (kind, key)
            for name, parts in sorted(data.items()):
                if name == REFERENCE:
                    continue
                if parts[kind].get(key) == now[key] and not same_as_english_allowed(tag, name[:-len(".php")]):
                    errors.append("%s/%s: %s is new since %s and has the en-US value %r: translate it (a word that "
                                  "this language spells the same way goes into SAME_AS_ENGLISH)" % (kind, name, key, label, now[key]))
    return errors


def new_keys(data, base):
    """{kind: number of keys of en-US that the base does not have}."""
    reference = data.get(REFERENCE, {"server": {}, "app": {}})
    return {kind: len(set(reference[kind]) - set(base.get(kind, {}))) for kind in ("server", "app")}


def parse_args(argv):
    """(list_untranslated, requested base or None); SystemExit on an unknown argument."""
    list_untranslated, base, rest = False, None, list(argv)
    while rest:
        arg = rest.pop(0)
        if arg == "--untranslated":
            list_untranslated = True
        elif arg == "--base" and rest:
            base = rest.pop(0)
        elif arg.startswith("--base="):
            base = arg[len("--base="):]
        else:
            raise SystemExit("usage: check_locales.py [--untranslated] [--base REVISION]")
    return list_untranslated, base or None


def main():
    list_untranslated, requested_base = parse_args(sys.argv[1:])
    php_required, php_mentioned = php_keys()
    app_required, app_mentioned, app_problems = frontend_keys()
    errors, warnings = [], []
    errors.extend("frontend/%s" % line for line in app_problems)
    errors.extend(php_message_problems())
    loaders = sorted(f for f in os.listdir(LOCALES) if f.endswith(".php"))
    if REFERENCE not in loaders:
        errors.append("%s is missing" % REFERENCE)
    data = {}
    for name in loaders:
        errors.extend(check_loader(os.path.join(LOCALES, name), name))
        parts = {}
        for kind, nested in (("server", False), ("app", True)):
            path = os.path.join(LOCALES, kind, name)
            if not os.path.isfile(path):
                errors.append("%s/%s is missing" % (kind, name))
                parts[kind] = {}
            else:
                parts[kind] = parse_file(path, nested)
        data[name] = parts
    for kind in ("server", "app"):
        directory = os.path.join(LOCALES, kind)
        for name in sorted(os.listdir(directory)) if os.path.isdir(directory) else []:
            if name.endswith(".php") and name not in data:
                errors.append("%s/%s has no loader %s" % (kind, name, name))
    reference = data.get(REFERENCE, {"server": {}, "app": {}})
    for name, parts in data.items():
        compare("server", name, parts["server"], reference["server"], php_required, errors)
        compare("app", name, parts["app"], reference["app"], app_required, errors)
        if name != REFERENCE:
            code = name[:-len(".php")]
            for part in ("", "server", "app"):
                label = "%s/%s" % (part, name) if part else name
                errors.extend(check_layout(label, os.path.join(LOCALES, part, name),
                                           os.path.join(LOCALES, part, REFERENCE), code))
    errors.extend(direction_errors(data))
    for key in sorted(set(reference["server"]) - php_mentioned):
        warnings.append("server/%s: unused key %s" % (REFERENCE, key))
    for key in sorted(set(reference["app"]) - app_mentioned):
        warnings.append("app/%s: unused key %s" % (REFERENCE, key))
    commit, base_label, problem = resolve_base(requested_base)
    if problem:
        errors.append(problem)
        base_note = "not checked against a base"
    elif commit:
        base = base_reference(commit)
        label = "%s (%s)" % (base_label, commit[:12])
        errors.extend(base_checks(data, base, label))
        counts = new_keys(data, base)
        base_note = "checked against %s: %d new app keys, %d new server keys" % (label, counts["app"], counts["server"])
    else:
        base_note = "not checked against a base (%s): new keys translated, en-US values unchanged" % base_label
    same = untranslated(data)
    if list_untranslated:
        for name, key, value in same:
            print("identical to en-US: %s %s %r" % (name, key, value))
    for line in warnings:
        print("warning: " + line)
    for line in errors:
        print("error: " + line)
    print(base_note)
    print("%d server keys used by PHP, %d app keys used by the frontend, %d locales, %d warnings, %d errors"
          % (len(php_required), len(app_required), len(data), len(warnings), len(errors)))
    if same and not list_untranslated:
        print("%d translated values are identical to en-US outside docs/GLOSSARY.md's English terms "
              "(review them with --untranslated)" % len(same))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
