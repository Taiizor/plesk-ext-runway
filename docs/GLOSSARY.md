# Translation glossary

Runway's panel ships in 32 locales (`src/plib/resources/locales`). `en-US` is the reference;
English and Turkish are written by hand, the others were machine translated with a review pass.
This glossary keeps new strings consistent with the existing ones.

## Kept in English

These stay English in every locale; `tests/check_locales.py` (`KEEP_ENGLISH`) does not report
them as untranslated:

- Product and project names: **Runway**, **Plesk**, **systemd**, **SELinux**, **nginx**, **Apache**,
  **bubblewrap**, **libseccomp**, runtime names (**Go**, **Rust**, **Bun**, **Java**, **.NET**,
  **Python**, **Ruby**, **PHP**).
- Service names of the webhook formats: **Slack Incoming Webhook**, **Discord Webhook**,
  **Telegram Bot API (sendMessage)**, **Microsoft Teams (Workflows)**, **Google Chat**, **ntfy**.
- Abbreviations and code: **PID**, **HTTPS**, **HMAC**, **SHA-256**, **JSON**, **TCP**, environment
  variables (`PORT`, `RUNWAY_SOCKET`), paths, commands and `%%placeholders%%`.

`python tests/check_locales.py` prints how many other values are identical to `en-US`;
`--untranslated` lists them. Some are correct (German *Status*, Dutch *Server*); fix the others.

## Terms

Use the wording that the existing strings of the locale already use for these terms. The key in
parentheses is the reference translation to copy (`app/<locale>.php`):

| Term | Meaning | Reference key | Turkish |
|---|---|---|---|
| application | the program Runway runs for a domain | `Operations.events.app_stop` | uygulama |
| deployment | build and (re)start of a new version | `Operations.events.deploy_succeeded` | dağıtım |
| health watch | the opt-in periodic health check that restarts an application | `Operations.events.health_restart` | sağlık izlemesi |
| toolchain | an installed runtime version | `Toolchains.title` | araç zinciri |
| channel | a toolchain that follows a moving release and is updated in place (Rust stable, beta, nightly; Bun latest); never preselected for an installation | `Toolchains.otherVersion` | kanal |
| stable version | a release that is neither a channel nor a pre-release (beta, nightly, release candidate, preview): the version the install drawer preselects | `Task.install.stableDefault` | kararlı sürüm |
| background job | the administrator's one job slot: toolchain installations and updates, build and isolation dependencies, the update of Runway (the job indicator and drawer of the navigation) | `Nav.jobTitle` | arka plan işi |
| build dependencies / build tools | compilers and headers from the system package manager / their card on the Server page | `Toolchains.installBuildDeps`, `Overview.serverBuildDeps` | derleme bağımlılıkları / derleme araçları |
| isolation | the administrator's bubblewrap sandbox of an application | `Isolation.title` | izolasyon |
| sandbox | the confined environment that isolation runs an application and its builds in (not the feature's name, which is "isolation") | `Card.isolation.benefit` | yalıtılmış ortam |
| release / rollback | retained code version / switching back to one | `Console.deploy.release`, `Operations.rollback` | sürüm / geri alma |
| webhook | an HTTPS endpoint that receives events | `Operations.testNotification` | webhook (not translated) |
| scheduled task | a command that runs on a timer | `Schedules.title` | zamanlanmış görev |
| process | an additional long-running command of an application (worker) | `Domain.workers.title` | süreç |
| main process | the application's own process (its start command), as opposed to its additional processes: the `web` of the log filter, also for a background worker | `Task.logs.mainProcess` | ana süreç |
| server time / your time | the clock of a time: the server's (schedules, the journal as written) or the browser's (the next run, a log read in the reader's zone) | `Ui.serverTime`, `Ui.yourTime` | sunucu saati / sizin saatiniz |
| restart | stopping and starting an application (as a question: `Confirm.restart.title`) | `Domain.actions.restart` | yeniden başlatma |
| start again | starting an application that failed or was stopped for safety (not "restart": it does not run); a word that cannot be read as "restart" | `App.action.startAgain` | tekrar çalıştırmak (not *tekrar başlatmak*, which reads as *yeniden başlatmak*) |
| rebuild | building the application again from its code, as the effect of a save (effect lines, "Save and rebuild") | `Save.action.rebuild` | yeniden derlemek |
| next step | the one thing to do next (a label above a complete sentence; also "recommended next steps") | `Ui.nextStep` | sonraki adım |
| unsaved changes | edits of a form that are not saved yet | `Ui.unsaved` | kaydedilmemiş değişiklikler |
| discard / undo | giving up unsaved changes / taking one change back (two different buttons; not "cancel") | `Ui.discard`, `Ui.undo` | değişiklikleri at / geri al |
| technical details | the folded, untranslated part of an error (helper output, codes) | `Ui.technicalDetails` | teknik ayrıntılar |
| administrator (seen by a customer) | "your administrator": the person who runs the server | `Ui.askAdmin` | yöneticiniz |
| set up / not set up | turning a feature of an application on with its settings (the button of a card) / the state of a feature that is off or has no data (its badge): the same verb in both | `Overview.setUp`, `State.notSetUp` | kur / kurulmadı |
| not applied yet | saved settings that are not in effect yet: they wait for a restart or a deployment (the badge of a card) | `Save.notApplied` | henüz geçerli değil |
| deploy (verb) | building and starting a new version of an application, the task behind "Build & restart" | `Task.deploy.title` | dağıtmak (yeni bir sürüm dağıt) |
| take effect / in effect | when saved settings start to count: at once, at the next restart, with the next deployment (not "apply", which many languages share with "application") | `messageSavedLive`, `messageSavedPendingRestart` (server file) | yürürlükte / geçerli olur |
| Simple / Advanced | the two modes of the application page (`App.mode.simple`, `App.mode.advanced`): names of a mode, not "advanced settings", also inside a sentence ("Open in Advanced": `App.openAdvanced`) | `App.mode.simple`, `App.mode.advanced` | Basit / Gelişmiş |
| shortcut | a card at the top of the Runway home that starts a task (add an application, install a runtime); the same word as the "Show shortcuts" of View options | `Home.shortcuts.hide`, `Ui.options.shortcuts` | kısayol |
| needs attention | an application that failed, was stopped for safety, is suspended or runs with a problem (a filter, a shortcut, a queue on the home) | `Overview.filterAttention` | dikkat gerektirir |
| resource profile | one of the three sets of default limits for applications and builds on the Server page (Low-RAM VPS, Standard Server, High Performance), or "Custom" | `Server.profile.title` | kaynak profili |
| server setup | the first-run list of the Server page and its count in the home's Server shortcut | `Server.setup.title`, `Home.server.setup` | sunucu kurulumu |
| policies | the server settings that the administrator decides for every application (limits, ports, subscriptions, zero-downtime, defaults, webhook, updates; the second group of the Server page) | `Server.policies.title` | ilkeler |
| server health | the first group of the Server page: build tools, isolation tools, Runway, the system and the load | `Server.health.title` | sunucu sağlığı |

## Style

- Short labels (buttons, badges, column titles) start with a capital letter where the script has
  case; sentence case, no final period.
- Hints and descriptions are full sentences with a final period.
- Address the administrator or customer directly and politely (German *Sie*, French *vous*,
  Dutch *u*, Turkish *-in/-ın* imperative), as the existing strings do. Hebrew uses the masculine
  singular imperative and *שלך* ("your") like its existing strings; the plural forms appear only in
  texts of the UI library that Runway takes over unchanged.
- Keep every `%%placeholder%%` exactly; `check_locales.py` fails on a mismatch.
- Add a new key on the same line in every locale with `scripts/add-locale-keys.py` (see
  CONTRIBUTING.md, "Locales").
- A count is a label with the number inside ("Errors: %%count%%"); the colon and its spacing are
  the translator's (French " :", Chinese "："). No sentence that would need plural forms.
- "Undo" and "Discard" are not "Cancel": where a language uses one word for them (French
  *Annuler*, Italian *Annulla*, Romanian *Anulare*), the translation names its object
  (*Annuler la modification*).

## Right-to-left locales

Arabic (`ar`) and Hebrew (`he-IL`) pages run right to left. A path, address, file name, option
or version written inside such a sentence is drawn out of order when it starts or ends with a
character that has no direction of its own: `/healthz` shows as "healthz/", `.env` as "env.",
`https://` as "//:https", `RUNWAY_*` as "*_RUNWAY"; a number and the Latin unit after it
are drawn apart (`1 GiB` as "GiB 1"). Prefer a `%%placeholder%%` that the code fills with an
isolated value (`CodeText`, `isolate()` of `lib/format.js`; on the server
`Modules_Runway_Text::lmsg()` isolates every value, and the terminal prints messages without the
isolates). Where the English text writes the fragment inline, the translation wraps it in the
invisible characters U+2066 LEFT-TO-RIGHT ISOLATE and U+2069 POP DIRECTIONAL ISOLATE (Python:
`"\u2066/healthz\u2069"`), around the whole run of Latin text (`.NET SDK`, `.tar.gz / .zip`,
`%%key%%=... ./app`), not around the brackets, quotes and punctuation of the sentence. A Hebrew
prefix keeps its hyphen outside (`ב-` before the isolated `.venv`).

`python tests/check_locales.py` resolves the direction of every character of the two locales
the way the browser does (the rules of the Unicode bidirectional algorithm for one paragraph:
the weak types, bracket pairs, the neutral types and the implicit levels) and fails on a fragment
that would be drawn out of order, naming how it would show. Brackets count: in
`أدخل عنوان https:// (2048 حرفًا)` the Arabic inside the brackets turns them right to left, and
the `://` between `https` and the opening bracket with them. It also fails on an isolate
without its U+2069 in any locale, and on the embedding and override characters (U+202A to
U+202E) and U+2067, which isolates replace. The help texts of the command line
(`cli.commands.*`) are printed to a terminal and are not read. The UI smoke test reads the same
from the rendered page in its Arabic and Hebrew runs, also for texts that the code puts together.
