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
| build dependencies | compilers and headers from the system package manager | `Toolchains.buildDeps` | derleme bağımlılıkları |
| isolation | the administrator's bubblewrap sandbox of an application | `Toolchains.isolationDeps` | izolasyon |
| release / rollback | retained code version / switching back to one | `Operations.releasesTitle`, `Operations.rollback` | sürüm / geri alma |
| webhook | an HTTPS endpoint that receives events | `Operations.notificationsTitle` | webhook (not translated) |
| scheduled task | a command that runs on a timer | `Schedules.title` | zamanlanmış görev |
| process | an additional long-running command of an application (worker) | `Domain.workers.title` | süreç |

## Style

- Short labels (buttons, badges, column titles) start with a capital letter where the script has
  case; sentence case, no final period.
- Hints and descriptions are full sentences with a final period.
- Address the administrator or customer directly and politely (German *Sie*, French *vous*,
  Turkish *-in/-ın* imperative), as the existing strings do.
- Keep every `%%placeholder%%` exactly; `check_locales.py` fails on a mismatch.
- Add a new key on the same line in every locale (see CONTRIBUTING.md, "Locales").
