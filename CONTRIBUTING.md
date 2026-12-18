# Contributing to Runway

Thanks for helping! Bug reports, runtime notes, fixes and new runtime adapters are welcome.

## Before you start

- Read [docs/DESIGN.md](docs/DESIGN.md): it holds the decisions, the HTTP API and the helper
  contract. Changes that break a contract update that document in the same pull request.
- Security problems: do **not** open an issue, follow [SECURITY.md](SECURITY.md).
- For larger changes (a new runtime, a new listen or proxy mode) open an issue first so the
  design can be agreed on.

## Tooling

- **Bun** is the only JavaScript runtime and package manager (`bun install`, `bun run`,
  `bunx`); the frontend builds without Node.js.
- **Python 3.8+** for `build.py` and the tests; `pyflakes` for linting.
- **Docker** for the local Plesk test server: `scripts/plesk-dev.sh` (Linux, macOS, Git Bash)
  or `scripts/plesk-dev.ps1` (PowerShell 7), see README, "Try it in Docker".

```sh
bun install
bun run build              # frontend
bun run build:helper       # regenerate the standalone helper after editing helper/
bun run package            # strict helper + frontend build + verified dist/runway-<version>-<release>.zip
```

## Code rules

| Area | Rules |
|---|---|
| `helper/` → `src/sbin/runway-helper` | Edit the source sections and explicit manifest in `helper/` ([assembly contract](helper/README.md)), then run `bun run build:helper` and commit the generated standalone script too. `bun run check:helper` checks that they match. Python **3.8+ standard library only**; lint the assembled script with pyflakes. Every privileged action re-validates its input; customer files go through the drop-privileges child (`call_as_user`). Keep the security invariants in DESIGN section 4. |
| `src/plib/` | PHP **7.4 and 8.x** compatible, no Composer dependencies, class prefix `Modules_Runway_`. Files start with `<?php`, have no closing `?>` and no BOM. User-visible strings come from the locale files. |
| `src/frontend/` | React with plain JavaScript (no TypeScript), components from `@plesk/plesk-ext-sdk` (Plesk UI Library). Files with JSX import `createElement` from `react`. Never `window.confirm`: use `ui/ConfirmAction` (the ui-library `Dialog`). Arabic and Hebrew panels are right-to-left: show code (paths, commands, variables, logs) through `ui/CodeText`, `ui/CodeField` (`dir="ltr"` inputs) or `ui/LogViewer`, and runtime names, versions and other mixed-direction values through `isolate()` / `runtimeName()` of `lib/format.js`; use logical CSS properties (`margin-inline-start`) instead of left/right. New code follows [the rules of the UI redesign](#frontend-rules-of-the-ui-redesign) below. |
| Locales | `en-US` is the reference; every Plesk locale (32 locales with three files each: `<locale>.php` loader, `server/<locale>.php`, `app/<locale>.php`) mirrors its en-US file line for line: the same keys and placeholders on the same line numbers, only the string values and line 3 (a comment naming the language) differ. Add a new key at the same line in every file with `python scripts/add-locale-keys.py KEYS.json` (its header describes the file; it writes all 32 locales at once and refuses a missing translation, a value left in English and placeholders that differ); `python tests/check_locales.py` checks all of it, and against the merge base of your branch (`--base REV`; by default `origin/develop`) it also fails on a new key that a locale keeps in English (a word that a language spells the same way goes into its `SAME_AS_ENGLISH`) and on a changed `en-US` value: a text that changes gets a new key. In `ar` and `he-IL` it fails on a path, address, file name or option inside a sentence that the browser would draw out of order: wrap it in U+2066 ... U+2069 ([docs/GLOSSARY.md](docs/GLOSSARY.md), "Right-to-left locales"). The translations other than English and Turkish were produced by machine translation with a review pass; corrections from native speakers are welcome (label `locales`). See [the text rules](#texts-and-translations) below. |
| Everything | English comments and documentation, LF line endings, MIT license header where files have one. No leftover `TODO`/`FIXME` markers or template placeholders in shipped files: `python build.py --check` fails on them. |

### Frontend rules of the UI redesign

The interface is being rebuilt as a guided task flow ([docs/UI-REDESIGN.md](docs/UI-REDESIGN.md);
chapter 9 is the design system, section 9.7 lists these guard rails). Code in the folders of the
redesign (`src/frontend/ui`, `home`, `wizard`, `app`, `server`) follows them, and `bun run
lint:frontend` and `bun run test:frontend` enforce most of them:

- **Shared components first.** A page is a `ui/PageShell` with a `ui/PageState` (skeleton, error
  with Retry, no access, not found), and its route component is exported through `withPage()`: a
  page derives what it shows in its own render, outside the boundary of the shell it returns, and
  without the outer boundary an answer it does not expect leaves the page blank. A state is a
  `ui/StatusBadge`, a time a `ui/Time`, a number with its unit a `ui/Quantity`, a technical string
  a `ui/CodeText`, a confirmation a `ui/ConfirmAction`, a blocked button a `ui/DisabledReason`.
  The progress of a long job is a `ui/ProgressDrawer` (never the library's `Drawer progress`), a
  log a `ui/LogViewer`, a choice between cards a `ui/ChoiceCards` (native radio buttons, never
  `ItemList selectable`), a number a `ui/NumberField`, a command, path or URL a `ui/CodeField`,
  a feature that is on or off a `ui/SwitchRow`, a webhook `ui/WebhookFields` with
  `ui/EventPicker`. An overlay of Runway carries the class `rw-overlay`: the library renders it
  outside the page, and the reduced-motion rule of `ui/styles.js` reaches it through that class.
  Each component is one file with PropTypes and a render test; a test that depends on the real
  library's behaviour gets the real component (`tests/frontend/realLibrary.js`), every other test
  the stand-ins of `tests/frontend/sdk-mock.js`.
- **No inline style, no literal colour.** Elements use the `rw-` classes of `ui/styles.js`. Colours
  come from `ui/tokens.js` (a Plesk variable and exactly one fallback per token, because the panel
  provides the UI library and an older panel does not define the variables); the only other file
  with literal colours is `lib/chartColors.js`. Distances come from the space scale (4, 8, 12, 16,
  24, 32 px). `ui/styles.js` has logical properties only, never physical left or right. Inside a
  notice (`Alert`, `StatusMessage`) text is primary text: `rw-small`, never `rw-secondary` or the
  link colour, and a button with a label is not a ghost button (the coloured background leaves
  them under 4.5:1). A button that is an action of a state gets `rw-target` (44 px below 768 px),
  an icon button `rw-target-icon` (32 px).
- **One formatter.** Times, durations, sizes, rates, percentages and lists are formatted by
  `lib/fmt.js` in the panel's language with Latin digits; `toLocaleString()` and `toFixed()` are
  not used anywhere else.
- **Icons by role.** `icon('remove')` of `ui/icons.js`, not a sprite name in a component: a name
  that is not in the panel's sprite renders as an empty box. Arrows are roles too (`back`,
  `forward`): they follow the direction of the page.
- **Nothing newer than the library floor.** `tests/frontend/librarySince.test.js` reads the
  `@since` tags of the library and fails on a component or prop newer than 3.28.0. No
  `SplitButton`, no import of `react-router-dom` (`RouterLink` and `withRouter` of the SDK instead)
  and no import of `@plesk/ui-library` in the frontend.
- **Cards and tasks are data.** From the card registry on (`lib/cards.js`, `lib/serverCards.js`), a
  card or a task is an entry of the registry with its state and summary functions, not a component
  placed by hand; a locale key that lives in such data is written `k('Card.health.title')`
  (`lib/keys.js`) so that the locale check finds it. `k()` takes one string literal, never a
  variable: the check refuses anything else. Every card and task carries its name there (`title`,
  and `benefit` for an application card), and the words all cards share (badges, buttons, the
  reasons of the shared rules) are `lib/catalogue.js`; a card is drawn by `ui/TaskCard.js` in a
  `ui/CardGrid.js` and opens in `ui/CardDrawer.js` (UI-REDESIGN.md sections 3.1, 5.6 and 9.4).
- **Decisions are pure functions.** What a page shows is decided in `src/frontend/lib`, in
  modules without React that return ids and never texts: the state, cause and next step of an
  application (`appStatus.js`), its actions and tasks, what blocks them and where a task opens
  (`actions.js`, the import path of `appActions.js`, `tasks.js` and `targets.js`), what a save
  changes, does and sends (`saveModel.js`, the import path of `saveValues.js`, `saveEffect.js`
  and `saveRequests.js`; `saveQueue.js`, `follow.js`), the
  card registries, the wizard (`wizard.js`), the home list (`overview.js`) and its bulk actions
  (`bulk.js`). A component asks them and maps the ids to locale keys; it does not decide again.
  Each table of the specification has its test, row by row.
- **Fixtures are captured, variants are edited copies.** `tests/frontend/fixtures/demo-admin.json`
  and `demo-customer.json` are the API answers of the demo data; `bun run fixtures`
  (`scripts/refresh-fixtures.ts`, GET requests only, against the test container with the demo
  data of `scripts/seed-demo.sh`) refreshes them, and nobody edits them by hand. The tests also
  need one domain without an application (the seed's `fresh.gotest.local`): the script captures
  it when the panel lists one, otherwise it carries the last capture over together with its row of the list, and
  when it cannot (no earlier capture, or the API has changed the fields since) it stops with
  exit code 1, writes nothing and prints the two commands that create and remove a subdomain
  for the refresh. It checks the result before it writes, so a refresh never leaves fixtures
  that fail the tests. States the demo data does not have are edits made in
  `tests/frontend/fixtures/index.js`. A test never asserts a value that a refresh changes (a
  time, a PID, a memory figure, a domain id); `fixtures.test.js` lists what a capture has to
  keep, and `refreshFixtures.test.js` tests the script's own rules without a panel.
  `stateRows.json` is shared with `tests/php/saveapply.php`.
- **One live region.** Only `PageShell` announces (`useAnnounce()` of `ui/announcer.js`); a badge
  carries no `role`, and nothing that ticks is inside a badge. `announce()` returns a function
  that takes the text back: use it for what stops being true ("Loading...").
- **Shared behaviour through the hooks of `src/frontend/lib`.** A resource that is polled is a
  `usePolledResource` (the first load shows a skeleton, a poll moves nothing, only a click on
  Refresh spins), with its interval from `lib/intervals.js`. State in the address goes through
  `useUrlState(URL_PARAMS.<page>)` and the router that `withPage()` provides (`useRouter().go()`):
  never `history.pushState` or `replaceState`, which would leave the SDK's router behind, and never
  an import of the router. A form registers its unsaved work with `useLeaveGuard(dirty, {params,
  draft})` (`params`: the URL parameters whose change takes it off the screen, such as `tab`;
  `draft`: what to keep in memory when it goes away unnoticed, shown again with
  `ui/DraftNotice`), calls `settle()` of that hook as soon as a save went through (it is clean
  at once and the draft kept from before is gone) and compares values as the save would send them
  (`useDirtyForm`, or the request body). The result of an action is
  `useNotify()` (a toast that the page's live region says once; `notify.error(error)` for a
  failure), never an alert of its own at the top of the page; a job that starts or ends is
  `useJobWatcher`. The leave guard and the router are tested on jsdom with the stand-in router of
  `tests/frontend/testRouter.js`.
- **The focus is never dropped.** A control that removes itself hands the focus on with
  `keepFocus()` of `ui/focus.js`; code that focuses a helper element puts the focus back.

### Texts and translations

The rules of docs/UI-REDESIGN.md section 11.4, in short:

- Every string that good UX needs is added, with a real translation in all 32 locales in the same
  change (Turkish with its own characters: ç, ğ, ı, İ, ö, ş, ü). The key inventory of the
  specification (appendix B) is a forecast, not a cap; a new key is listed there.
- An existing key is reused only when the meaning is identical: the same label on the same thing,
  not merely the same English words. A text that changes its meaning gets a new key; the `en-US`
  value of an existing key does not change.
- Plural-safe wording: a count is a label with the number inside the translation ("Errors:
  %%count%%"), never a sentence that needs plural forms.
- No sentence is assembled from translated parts and no label is glued to a value in code;
  separators, units, lists and numbers come from `lib/fmt.js`. Technical values reach a text only as
  isolated placeholders: `isolate()` or `CodeText` on the frontend, `Modules_Runway_Text::lmsg()` on
  the server (the check fails on `pm_Locale::lmsg()` with parameters). Where a translation of Arabic
  or Hebrew holds a path or address inline, it isolates it (U+2066 ... U+2069; the check fails
  otherwise).
- Follow [docs/GLOSSARY.md](docs/GLOSSARY.md) for the terms.

## Tests

Run what your change touches. CI runs the lint and packaging checks, `helper-smoke.sh`,
`api-smoke.sh`, `customer-smoke.sh` and the Go part of `runtime-e2e.sh` on every pull request
and on every push that changes code (pushes that only change `docs/`, root-level `*.md` files or
`LICENSE` skip CI); the full runtime matrix of `runtime-e2e.sh` needs every toolchain and runs
locally:

```sh
bun run check:helper
python -m unittest discover -s tests -p 'test_*.py' -v
python -m pyflakes src/sbin/runway-helper scripts/build_helper.py build.py tests/check_locales.py
python build.py --check
python tests/check_locales.py                  # --base REV: the revision new keys are counted from
bun run lint:frontend                         # includes the guard rails of the UI redesign
bun run test:frontend                         # pure modules, component render tests, real ui-library tests
scripts/plesk-dev.sh test                     # everything CI runs, against the local container
bash tests/api-smoke.sh                       # against the local Plesk container
bash tests/runtime-e2e.sh                     # every runtime's sample app through nginx (local only)
RUNWAY_E2E_ISOLATION=1 bash tests/runtime-e2e.sh # opt-in isolated builds/starts; needs bubblewrap 0.10+
python tests/isolation-e2e.py                 # confinement, offline Unix service grants, rejected-policy continuity
bash tests/customer-smoke.sh                  # customer permission checks
docker cp tests/helper-smoke.sh runway-plesk:/root/ && docker exec runway-plesk bash /root/helper-smoke.sh
```

CI (`.github/workflows/ci.yml`):

1. **Lint**: helper assembly check, source/build and Linux contract tests (also on Python 3.8 in
   Docker, without Plesk), pyflakes, Python 3.8 grammar check of the helper, `bash -n`, locale keys, the
   frontend regression tests and build, `build.py --check`, `php -l` and optional-operation PHP
   contracts (`php tests/php/operations.php`, `php tests/php/isolation.php`), the save/apply
   contracts of the API (`php tests/php/saveapply.php`) and its later additions (preferences,
   folder inspection, limit overrides, ranges, domain names: `php tests/php/apiadditions.php`)
   with PHP 7.4 and 8.2.
2. **Package**: `bun run package` (`python build.py --strict`), uploads the zip as the `runway-package` artifact.
3. **End-to-end**: four parallel jobs, each starting `plesk/plesk` with systemd, installing
   the zip, creating the subscription `gotest.local` and (when the license allows customer
   accounts) its owner `cust1` and installing Go through Runway; then *helper* runs
   `tests/helper-smoke.sh` with `RUNWAY_SMOKE_SELF_UPDATE=1` (its self-update section then also
   upgrades the installed extension to a repackaged release+1 through the built-in updater; that
   cannot be undone, so leave it off locally unless the container is thrown away afterwards:
   `plesk-e2e.sh start` recreates it; its zero-downtime section also checks that applications
   without the setting get the same files as from the 1.0.0 helper, which `plesk-e2e.sh smoke`
   takes from the `v1.0.0` tag), *panel* runs `tests/api-smoke.sh` (with a real deployment) and
   `tests/customer-smoke.sh` (skipped without the customer), *runtime* runs
   `tests/runtime-e2e.sh` for Go (`RUNWAY_E2E_RUNTIMES=go`), *isolation* updates the system
   packages they need, installs the isolation dependencies and Python through Runway and runs `tests/runtime-e2e.sh` for Go with
   `RUNWAY_E2E_ISOLATION=1`, then `tests/isolation-e2e.py`. `.github/scripts/plesk-e2e.sh` does
   the same on your machine: `start`, `install dist/<zip>`, `prepare`, `smoke`, `stop`
   (`SMOKE_SUITES=helper,api,customer,runtime` picks the suites; `SMOKE_SUITES=isolation` with
   `RUNWAY_E2E_ISOLATION=1` from `start` on runs the isolation job; `scripts/plesk-dev.sh` wraps
   it: `up`, `install`, `prepare`, `test`, `down`).

CodeQL (`.github/workflows/codeql.yml`) analyses the helper, the frontend and the workflows on
every push and pull request that changes code; its findings are under *Security > Code
scanning*. Dependabot
keeps the GitHub Actions and the frontend dependencies current (`.github/dependabot.yml`).

When you change behaviour, extend `tests/helper-smoke.sh` (helper), `tests/api-smoke.sh` (API)
or `tests/runtime-e2e.sh` (runtimes, web server) and, for UI changes, run the UI smoke test on the
demo data:

```sh
bash scripts/seed-demo.sh        # the demo data (records the state before it first, once)
bun run test:ui                  # scripts/ui-smoke.ts against the local container
bun run test:a11y                # the contrast and keyboard gates (scripts/a11y-*.ts)
bash scripts/unseed-demo.sh      # back to the recorded state, compared item by item
```

- **Demo data.** `scripts/seed-demo.sh` fills the test container (`scripts/plesk-dev.sh prepare`
  first) with the applications the interface needs: `gotest.local` running with a health check,
  additional processes, optional operations, a deployment history with a failure and three
  scheduled tasks; `api.gotest.local` (a prebuilt binary, stopped), `worker.gotest.local` (a
  worker that fails), `fresh.gotest.local` (a domain without an application), the server-wide
  webhook and the customer's permission. It is idempotent; `verify` only reports. Before the first
  seed it records the clean state in `.cache/demo/pre-seed.json` (and refuses to record a
  container that holds demo data); a record of another container (one made again since) is moved
  aside and taken again while the container is clean, and refused by the unseed. `scripts/unseed-demo.sh` restores that state and ends with a
  comparison (`compare` runs only the comparison). Webhooks point to `https://localhost`: nothing
  leaves the machine.
- **UI smoke test.** `bun run test:ui` opens every page and tab as the administrator and as the
  customer, light and dark, at 390 and 1440 px, then the same pages in `fi-FI`, `de-DE`, `ru-RU`,
  Arabic and Hebrew (right to left) at 390, 1024 and 1440 px, the home with 500 domains, and the loading
  and error states of the four pages. It fails on a console error, horizontal overflow (a page
  wider than the window at any width; code, paths and logs count unless a box of Runway's own
  scrolls them), a cut button label, a tab or section name that is cut, or hidden (neither in its
  strip nor listed by its "more" menu), a control laid over another or over text, a mirrored chart
  axis, in Arabic and Hebrew a path, address or file name that the page draws out of order (read
  from the boxes of its characters: `/healthz` drawn as "healthz/"), a text left in English or a key shown as `[Some.key]`, on any write to the API and when
  the demo customer is missing. It selects by the
  `data-rw-*` attributes of the interface (`data-rw-tab`, `data-rw-action`, `data-rw-nav`,
  `data-rw-runtime`, `data-rw-state`), never by English text: give a new tab or button its
  attribute (`tests/frontend/uiSmoke.test.js` fails on a button, tab or form button without one). Requests to other hosts are aborted. The test container's license runs the panel in
  English only, so the languages are emulated in the browser: Runway's page gets the strings of
  the language, `lang` and `dir`, and for Arabic and Hebrew the panel's RTL stylesheets. `UI_SMOKE_ONLY`
  (`pages,locales,home500,states,selftest`) and `UI_SMOKE_LOCALES` pick parts; `UI_SMOKE_PLANT=overflow`,
  `code-overflow` or `untranslated` plants a fault, and the run must fail; `UI_SMOKE_SHOTS=<folder>` saves a
  screenshot of every view. From WSL run it with the Chrome of Windows (`bun.exe scripts/ui-smoke.ts`;
  the variables reach it only through `WSLENV`). `bun run screenshots` uses the same selectors
  and guard (`SCREENSHOTS_ROOT=<folder>` writes a trial set elsewhere).
- **Accessibility gates.** `bun run test:a11y` runs `scripts/a11y-contrast.ts` and `scripts/a11y-keyboard.ts` (the
  measurements are `scripts/a11y-checks.ts`), read only like the smoke test, in about three minutes; CI runs them in the
  panel job. The contrast gate measures every visible text of Runway (4.5:1, 3:1 from 24 px) and its marks that carry
  meaning (3:1) on the background they really stand on, in the panel's light theme, the library's base theme and the
  dark theme (Plesk's filter over the page, computed as the browser paints it); texts in the library's own colours
  are reported, not failed (`A11Y_STRICT=1` fails them too). The keyboard gate presses real keys: Tab through the
  pages (a focus indicator on every stop, a 2 px outline on Runway's own controls, nothing under a sticky bar), a
  card drawer (opens on its first field, holds the live region, Enter does not save, Tab stays inside, Escape returns
  the focus), a confirmation, the wizard up to its Review step, the console's tab strip, charts and log, a window of
  640x360, Arabic and the customer. Both also plant a fault and must find it. `A11Y_REPORT=<folder>` keeps every
  measured row, `A11Y_SHOTS=<folder>` a screenshot of each part; `SITE_ID`, `FRESH_SITE_ID` and `CUSTOMER` pick
  the demo objects.

For security fixtures, use `python3 scripts/test_isolation.py` on Linux. The runner keeps
sources and tools read-only, supplies an explicit environment, disables networking and bounds
CPU, memory, processes, descriptors, file size, scratch space and wall time. It requires locally
installed bubblewrap 0.10+, `libseccomp2`, `prlimit` and permitted unprivileged user namespaces; it never
installs tools or contacts Plesk. Windows contributors can invoke it through WSL with the
checkout's `/mnt/...` path. Real namespace fixtures in `tests/test_isolation.py` run only through
this runner; policy/rendering tests run in the regular Linux suite too.

Plesk isolation E2E runs in CI (the *isolation* job, Go only) and is opt-in locally. Run it only
on a disposable test subscription with the needed toolchains installed. It interrupts applications, changes their policy, builds
samples and restores the previous settings. Validate backend/kernel support in that environment
before using it for customer workloads. Apache/nginx configuration and the panel require live
Plesk verification even when offline namespace fixtures pass.

## Adding a runtime

1. Write `docs/runtimes/<key>.md` (version discovery, download and checksums, install layout,
   per-user environment, detection, defaults, listen modes, minimal sample) following the
   existing files.
2. Add the adapter in `helper/runtimes/<key>.py`, list it in `helper/manifest.json` and register it
   in `helper/runtimes/registry.py` (interface in DESIGN 5.1); regenerate the helper. PHP and the UI
   pick up the metadata from the `runtimes` command.
3. Add `examples/<key>-hello`, a row to the README runtime table and helper smoke tests.
4. Add its read-only installation paths to `ISOLATION_RUNTIME_PATHS` in `helper/isolation.py`
   and check isolated builds/starts. Keep dependency caches under the supplied per-app home.

## Pull requests

- One topic per pull request, with a description of what changed and how it was tested
  (container, Plesk version, OS); the pull request template asks for both.
- Add an entry under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), or label the pull
  request `skip-changelog` when nothing user-visible changes.
- Commit `src/sbin/runway-helper` with changes to its `helper/` sources after running
  `bun run build:helper`. Generated frontend files and build/dependency directories
  (`src/htdocs/index.php`, `src/htdocs/dist/`, `dist/`, `node_modules/`) stay uncommitted.
- Pull requests are squash-merged into `develop` once the Lint, Package and End-to-end checks
  are green, so the title should be a good one-line summary: it becomes the commit subject.

## Labels

Area labels (`helper`, `php`, `frontend`, `locales`, `packaging`, `tests`, `examples`,
`documentation`, `ci`) are added to pull requests automatically from the files they change
(`.github/labeler.yml`; labels are never removed automatically). The maintainer sets the type
label, which also decides the category of the change in the generated release notes
(`.github/release.yml`): `breaking change`, `security`, `enhancement`, `bug`, `runtime`,
`documentation`, `dependencies` (Dependabot). Bug reports, feature requests and runtime
proposals get `needs triage` from their issue template.

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
