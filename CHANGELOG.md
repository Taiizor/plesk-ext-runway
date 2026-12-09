# Changelog

All notable changes to Runway are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). The Plesk package release number (`-1`, `-2`, ...)
is incremented for packaging-only changes of the same version.

The extension catalog shows `src/CHANGES.md`; keep both files in sync when releasing (see
[docs/RELEASING.md](docs/RELEASING.md)).

## [Unreleased]

## [1.6.0] - 2026-12-09

### Added

- Webhook events `deploy_started`, `health_recovered` (first healthy check after a health-watch
  restart or pause), `app_crashed` (systemd restarted the application after it exited, or gave up
  after the start limit, with systemd's `Result` such as `oom-kill`; detected by the metrics timer),
  `app_tampered` and `recovery_restored`.
- Webhook payload formats `teams` (Adaptive Card for Microsoft Teams Workflows), `google_chat` and
  `ntfy`; the `generic` payload adds `schema`, `title`, `severity` and `server`, and every request
  carries `X-Runway-Delivery` (the event id, stable across retries).
- **Update these packages and retry** on the build and isolation dependency cards: when missing
  packages need newer versions of installed system packages (such as `libc6` for `libc6-dev` on a
  server behind on security updates), the failed job lists them with installed and repository
  versions (`code: dependency_upgrade_required`, `upgrades`) and the administrator can approve
  exactly those updates (`approveUpgrades` of `api/build-deps` / `api/isolation-deps`). The APT
  transaction guard still refuses every other change, removals and downgrades.
- Server-wide webhook for administrators (**Settings > Operations defaults > Server-wide webhook**,
  `serverNotifications` in `api/settings`, `POST api/settings/test-notification`, helper command
  `server-notifications`): the selected events of every application, sent as the unprivileged
  `nobody` account with a write-only signing secret.
- Resource alerts as webhook events, evaluated by the metrics timer: `memory_high` (memory use at
  90 % or more of the application's memory limit) and `cpu_high` (CPU use at 95 % or more of its
  CPU limit), each sent once after five consecutive one-minute samples and re-armed below 80 %, for
  applications with a limit; `disk_low` for the server-wide webhook only (less than 10 % or 2 GiB
  free on the filesystem of `/var/www/vhosts`, at most every six hours while low, re-armed above
  15 % and 3 GiB). Domain webhooks and the per-domain template cannot select `disk_low`.
- **Scheduled tasks** per application (new domain tab, `api/app/schedules`, helper command
  `schedules`, internal entry point `_schedule`): up to 10 commands on a systemd calendar
  expression (presets every 5 minutes, hourly, daily, weekly, or a custom expression checked with
  `systemd-analyze`, at most once a minute), each a `runway-task-<id>-<n>` timer and oneshot service
  that runs the command like **Run command** (subscription user, live release or slot, environment,
  toolchain `PATH`, isolation) with its own timeout (10–21600 s) and never overlaps itself. Runs
  are skipped while the application is disabled, suspended or stopped or a deployment runs; the tab
  shows the last run, the next run and the last 64 KiB of output (stored secrets redacted), and has
  **Run now**. Customers with the Runway permission can edit them. A failed run is the new webhook
  and audit event `schedule_failed` (`task`, `exit_code`, `timed_out`, `duration_seconds`; webhooks at
  most every ten minutes per domain). App removal, uninstallation and `reapply-all` remove or
  re-sync the units.
- **Additional processes** per application (new **Additional processes** section of the domain
  settings, config field `workers`, also for workers): up to 5 long-running commands such as a queue
  worker or a scheduler, each with a name (`[a-z][a-z0-9-]{0,29}`), a command (the rules of the start
  command) and an **Enabled** switch. Every enabled process is a `runway-app-<id>-proc-<name>`
  service with the application's user, environment (plus `RUNWAY_PROCESS`), live execution directory
  (release, zero-downtime slot), hardening, isolation and resource limits (per process), without a
  listener (`SocketBindDeny=any`). The processes start, stop and restart with the application (Start,
  Stop, Restart, Recover, Build & restart, trigger files, fetches, rollbacks, saves, disabling,
  suspension, tamper containment, isolation changes, removal and uninstallation); after a
  zero-downtime switch they restart in place. `app-status` and `apps-list` report `processes`, the
  status card lists them, the application log, resource metrics, Project Load and `app_crashed`
  include them, and Reconcile restarts one that hit the start limit. Recovery backups carry them.
  Applications without processes keep byte-identical units.

### Changed

- Development: `scripts/plesk-dev.sh` / `.github/scripts/plesk-e2e.sh start` start the test
  container with `docker.exe run` in WSL (the Linux CLI maps `/sys/fs/cgroup` to the WSL
  distribution and systemd exits); `bun run screenshots` uses the `runway-plesk` container and
  grants the customer's Runway permission only for the capture; `python tests/check_locales.py`
  counts values identical to en-US outside the English terms of the new `docs/GLOSSARY.md`
  (`--untranslated` lists them); `python build.py --check` fails when the release dates of
  `CHANGELOG.md` and `src/CHANGES.md` differ.
- Webhook notifications are queued and delivered by a transient `runway-notify-<id>` unit instead of
  inside start/stop requests, deployments and the health watch, so a slow endpoint no longer delays
  them. Network errors, timeouts and HTTP 408/425/429/5xx are retried up to three attempts (5 s and
  30 s apart, `Retry-After` honoured up to 120 s); repeated pauses and crash restarts are sent at
  most once every ten minutes.
- Slack, Discord and Telegram messages show a readable title ("Deployment failed", "Rollback
  succeeded", …) and the event details as labelled lines.
- The last notification attempt shows the event, the HTTP status or error class and the number of
  attempts; the **Test webhook** event has the same shape as real events.

### Fixed

- **Fill from server defaults** in Optional operations did nothing (a `TypeError` on the already
  converted excluded paths); it now loads the defaults into the form without touching paths or the
  stored signing secret.
- Slack, Discord and Telegram notifications showed the event details as a Python dictionary
  (`{'deployment': …}`).

## [1.5.0] - 2026-12-02

### Added

- Per-domain reverse proxy tuning under **Advanced**: `proxyTimeout` (10–3600 seconds) and
  `proxyBuffering` (off for SSE / LLM token streaming), emitted into nginx and Apache snippets.
- Bounded one-off task runner (`POST api/app/task`, **Run command** drawer on the Project tab)
  executing as the subscription user under active isolation, redacting stored secrets, and logging
  `app_task` audit events.
- Native webhook payload format presets (`generic`, `slack`, `discord`, `telegram`) with dry-run
  unsaved credential testing in Optional Operations.
- Auto-detected database/cache Unix socket quick-add chips (`detected_sockets`) on the Isolation
  panel and curated per-runtime Framework Presets quick-fill in domain settings.
- Overview status filter (`all` / `configured` / `running` / `attention`), multi-select bulk actions (`POST api/bulk-control` for Start / Restart / Stop), and enhanced Log viewer
  with line-count selection (`300`/`1000`/`2000`), server-backed full `.log` downloads
  (`api/app/log-download`), filter match counts, and subtle log-level highlighting.
- Extended Plesk CLI (`--logs <domain> [-deploy] [-lines=N] [-json]`, `--releases <domain> [-json]`,
  `--rollback <domain> <release> [-no-wait]`, `--task <domain> -cmd=<command> [-timeout=N] [-json]`, plus `-json` output on `--list`, `--status`, `--toolchains`).
- Server-wide Optional operations template defaults in Settings (`Settings::opsDefaults()`, admin-only one-click **Fill from server defaults** on domains), release timestamps and sizes in the Releases panel, runtime command presets in **Run command**, an opt-in **Enable and start after creation** toggle in the sample drawer, Telegram webhook URL guidance, and Puppeteer-based UI smoke verification (`bun run test:ui`).
- Phased/held APT library matching in `dependency_install()` so missing build/isolation `-dev` packages pin the compatible installed repository version (`apt-cache madison`) instead of failing when Ubuntu phased updates hold shared runtime libraries such as `libssl3t64`.
- ESLint configuration (`bun run lint:frontend`), pure PHP core unit tests (`tests/php/core.php`),
  and unified dark/light theme tokens (`src/frontend/lib/theme.js`).

### Changed

- Overview polling now passes `summary_only=1` to `api/metrics` to skip unused 1-hour SQLite
  bucket aggregation queries.
- `Reconcile::run()` now serializes rapid Plesk event bursts via an advisory `flock` lock.
- Translated all new UI/CLI strings and completed all remaining `systemd` service active/sub-state labels (`Domain.status.serviceActive` / `serviceSub`) across all 32 panel locales.

### Fixed

- Fixed a missing `Status` import crash (`ReferenceError`), untranslated strings, and unsaved
  option handling when clicking **Test webhook** in `OperationsPanel`.
- Fixed `.env` double-quote and backslash unescaping round-trips in `EnvEditor`, `App::parseEnv()`,
  and `App::formatEnv()`, and added password-manager ignore attributes on `.env` inputs.
- Fixed health-endpoint test button status code rendering and translations in `SettingsForm`, and
  validated custom `health_path`/`health_match` inputs in helper `cmd_health_ping`.
- Replaced the mismatched download button label key in `LogsPanel` with dedicated `Domain.logs.download`.
- The runtime cards of the Toolchains page show how many applications use the runtime; they
  always said "No apps using", because they read a field that `api/toolchains` does not send.

### Security

- Enforced `Access::requireAdmin()` on `ApiController::metricsAction()` so server-wide host metrics
  can no longer be queried by customer accounts.

## [1.4.0] - 2026-11-24

### Added

- Toolchains can install application isolation dependencies in the existing administrator job
  and log UI. The card reports compatible bubblewrap and libseccomp status. It prefers supported
  distribution packages and builds the pinned, SHA-256-verified bubblewrap 0.13.1 release into
  `/opt/runway/bin/bwrap` when needed, preserving the system binary and application policies.
- Administrator-owned optional application isolation for every runtime: Go, Rust, Bun, Java,
  .NET, Python, Ruby, PHP and prebuilt binaries, including builds, workers and deployment slots.
  bubblewrap 0.10+ confines filesystem/process access, keeps runtime source read-only, exposes
  explicit writable folders and Unix sockets, gives each application private caches and supports
  offline networking. Unset isolated resource limits default to 1024 MiB, 100% CPU, 1024 tasks.
  Policy changes stop old slots and rebuild; customers cannot disable policy through application
  removal or recovery. A native-ABI libseccomp filter prevents namespace creation and entry
  without writing `/proc/sys`, so Docker's and systemd's read-only kernel settings stay in place;
  the services of isolated applications run without `ProtectKernelTunables` (its read-only
  `/proc` paths would make the kernel refuse bubblewrap's own `/proc`, which keeps `/proc/sys`
  read-only inside the sandbox). Native build headers are available read-only for cgo and other
  compiled dependencies. The isolation strings are translated into every panel language.
- Offline Linux namespace regression runner and an opt-in isolated runtime E2E matrix
  (`RUNWAY_E2E_ISOLATION=1`). CI runs isolation end to end in its own Plesk container: the Go
  sample isolated through the panel, then the namespace, file, network and web server checks of
  `tests/isolation-e2e.py`.
- The optional operations, the service-plan policy settings and the document root options are
  translated into every panel language (they were English outside English and Turkish).

### Changed

- Build & restart, the optional operations (settings, rollback, clearing releases, recovery
  import) and isolation policy saves wait up to 30 seconds for a short holder of the deployment
  lock instead of failing at once or after a minute, and a running deployment refuses them at
  once. The lock refusals are shown in the panel language. A tampered Unix socket found by the
  status page or the Reconcile waits briefly for a Start in progress, so the Start cannot run the
  application again right after the containment.
- Saves, Start, Restart and Recover of every application take the deployment lock and wait up to
  30 seconds for a short holder (the health watch, the convergence, another save); 1.3.0 refused
  zero-downtime saves and Restart in that case and did not lock the others. A save that keeps the
  stored environment variables reads them after the wait. While a deployment runs, Start,
  Restart, Recover and saves are refused at once with the 1.0 messages (1.3.0 refused only saves
  of zero-downtime applications or with a build, and Restart of zero-downtime applications); a
  save that disables the application or a domain suspension still stops the deployment first and
  waits up to 60 seconds.
  Stop waits up to 10 seconds for a short holder, never for a deployment, and a Start that waited
  while a Stop ran is refused.
- Upgrades and toolchain changes re-render an application whose deployment lock is busy a
  minute later instead of skipping it (Reconcile schedules a lost re-render again, e.g. after a
  reboot); upgrades also strip root-privileged Exec lines from its old units meanwhile.
  Uninstalling removes an application even when its lock stays busy, deletes any leftover
  application units and reports what it could not remove.
- Environment variables named `RUNWAY_ISOLATION_*` are reserved for Runway: saves that set them
  are refused, and the upgrade removes stored ones and reports them.
- The frontend bundle shrinks from 246 KiB to 201 KiB: the SDK's query-string helper uses a small
  equivalent of `qs.stringify` instead of the full `qs` package, below webpack's size limit.

### Fixed

- Dependency installation now checks development packages as well as build executables, skips
  complete installations without refreshing repositories, and keeps compatible installed versions
  even when newer releases exist. Only an incompatible bubblewrap can be updated. APT transaction
  checks and DNF exclusions prevent unrelated installed packages from being upgraded as dependencies;
  unavailable development packages are reported instead of silently skipped.
- Files and folders uploaded into an application's document root after a build now get periodic
  permission checks, including uploads created by running .NET applications in `wwwroot`.
  Enabled web applications check again 60 seconds after the previous check completes, without
  rebuilding or restarting; existing ownership, symlink, hidden-file and scan limits still apply.
- Configured static paths reject hidden files and common server interpreter extensions.
  Apache forces static handling, disables CGI/SSI and symlink following, and keeps authentication
  overrides. nginx retains Plesk's existing static access controls.
- Zero-downtime marker checks follow Plesk's `nginx_ip_default.conf` when the domain is the
  default site and `nginx.conf` is a placeholder. Runtime integration tests restore the full
  application configuration/environment and wait for scheduled path-routing reloads.

## [1.3.0] - 2026-11-17

Continuous resource monitoring, redesigned management pages and optional deployment operations.
Deployment history, diagnostics, preflight, isolated releases, rollback, signed webhooks and
recovery features remain independently opt-in and default off.

Application network charts measure the application's IP traffic. Static files served directly
by nginx/Apache and HTTP traffic over Unix sockets are outside these application counters;
the charts do not represent total website bandwidth.

### Added

- Separate download/upload rates in Project Load, Server Load and the application's Network
  Usage chart, including per-direction averages, peaks and hover values. Application accounting
  now preserves each direction in SQLite; existing combined history is retained with unknown
  directional values until fresh samples arrive. Download/upload labels are translated in all
  32 languages, and load card CPU labels now use translations.
- Read/write throughput beside disk capacity in Project Load and Server Load, with a dual-series
  Disk I/O chart in the application's four-chart grid. Rates are stored in SQLite, with systemd
  and cgroup accounting for applications and leaf block-device statistics for the host. Unknown
  and initial counter values remain gaps; existing history is preserved during schema upgrades.
  Read/write labels are translated in all 32 panel languages.
- Performance metrics and time-series monitoring system: pure SVG live area and line charts for
  CPU (%), Memory (MiB), Disk I/O (read/write B/s), and Network Usage (download/upload B/s) in the application management tab
  with 1h, 24h, and 7d range toggles, interactive crosshair tooltips, time-stepped downsampling,
  rolling 14-day data retention in SQLite (`/var/lib/runway/metrics.sqlite`), and Avg/Peak
  summary statistics.
- Service network accounting through `IPAccounting=yes` on systemd application units to capture
  BPF `IPIngressBytes` and `IPEgressBytes`, and fast cached directory disk size calculation
  (`du -sk`) with a persistent 2-minute cache.
- Overview dashboard KPI metric cards: a uniform 4-card grid featuring Service status, Runtime
  breakdown, Project Load (aggregate CPU %, RAM, Disk, and Network I/O rate of all Runway
  applications combined), and Server Load (host VPS metrics: CPU via `/proc/stat`, RAM via
  `/proc/meminfo`, Disk via `statvfs('/')`, and Network RX/TX rate via `/proc/net/dev`).
- Cloud-console management view redesign: modern Hero Header with domain title, live site link,
  runtime and toolchain badges, endpoint listener, and instant control buttons (Start, Stop, Restart,
  Build & restart), organized into clean tabs (Status & Metrics, Settings, Project & Files,
  Optional operations, Logs, Help & Danger zone).
- Interactive visual environment variables editor (`EnvEditor.js`) supporting a key-value table
  with secret masking/unmasking eye toggles, row insertion/deletion, and a synchronized raw `.env`
  editor with syntax validation.
- Live health endpoint ping tool in application settings that sends HTTP GET requests from the
  privileged helper and reports real-time latency in milliseconds and response status code.
- Interactive webhook notification test action in the operations panel and real-time log search
  filtering with a direct `.log` download button.
- Toolchains Hub visual grid with version badges, build tool availability, and manual update checks.
- Toolchains Hub card-based tab navigation: replaced redundant duplicate horizontal text tabs with
  interactive runtime cards that act as primary navigation and show installed version count and active
  application usage.
- Settings page categorized into tabs with 1-click Preset Profiles (Low-RAM VPS, Standard Server,
  High Performance).
- Automated screenshot capture script (`scripts/capture-screenshots.ts`, `bun run screenshots`)
  using `puppeteer-core` with headless Chrome to capture and refresh all documentation and catalog
  screenshots across light and dark themes with trial license and cookie banners hidden, dynamic
  height viewport scaling for full content coverage without inner scroll clipping, and complete
  tab/drawer coverage (Status, Settings with expanded Advanced controls and visual EnvEditor,
  Project with sample and binary drawers, Operations, Logs, Help, all Toolchain runtimes, and
  Customer views).
- `bun run package` builds and verifies the installable zip in the root `dist/` directory
  through `python build.py --strict`, with matching build and release instructions.
- Independently opt-in deployment history/audit with bounded logs, diagnostics and blocking
  preflight, isolated releases/rollback with explicit shared directories, signed HTTPS webhook
  events, Plesk recovery metadata/JSON import/export and service-plan runtime/resource policies.
  All additions default off; shared directories are skipped before release scans and copies,
  including .NET publish attachment after building. See `docs/OPERATIONS.md`.
- Regression tests for release failures, stopped deployments, shared storage, recovery secrets,
  webhook signing, plan enforcement and explicit document-root changes.
- `bun run build:helper` and `bun run check:helper` package scripts for regenerating and
  validating the standalone helper, with matching contributor and release instructions.
- Static files from a document root inside the application root work without `chmod -R o+rX` in
  the build command: builds and downloads create files that only the subscription can read (umask
  027), so after every successful build or fetch (before the new version starts) and when the
  document root is changed on the Runway page, Runway makes the files and folders there readable
  for the web server (`o+r` for files, `o+rx` for folders), and lets the web server pass the
  folders between the application root and the document root that a build may create anew
  (`.output` of `.output/public`; `o+x` only). Only for a document root strictly inside the
  application root (with symbolic links resolved; never the application root itself, a folder
  above it or one elsewhere), as the system user, without following symbolic links, skipping
  names that start with `.` (a `.htaccess` the build writes there still needs `chmod o+r`), only
  the subscription's own files, read permission only, at most 200,000 entries and 60 seconds per
  run; the deploy log reports what it changed. The helper keeps a copy of the domain's document
  root in the application's state (`document_root` of `app-apply`, the new command `app-docroot`,
  `apps-list`; Reconcile keeps it in line with Plesk); unit and environment files do not change.
  The form's note under *Document root* says so instead of naming a command. README section
  *Static files and the document root*.

### Changed

- Reorganized Overview KPI cards into the sequence: Service, Runtime, Project Load, and Server Load,
  with uniform dimensions and responsive layout across desktop and mobile screens.
- Redesigned the domain management page from a monolithic vertical panel stack into modular tabs.
- The domain form keeps Plesk's document root unless the user enables its change checkbox.
  API projects do not need an artificial `wwwroot` directory.
- Maintain the privileged helper in source sections under `helper/` (one adapter per runtime,
  separate validation, customer file access, systemd, health, deployment and traffic switching),
  assembled deterministically by `scripts/build_helper.py` into the committed standalone
  `src/sbin/runway-helper`. Package builds regenerate it; source checks and CI reject stale or
  invalid output. The installed file, isolated interpreter, atomic replacement and runtime
  behavior stay the same. Source assembly and Linux contract tests run without Plesk, including
  on Python 3.8; contributor/release instructions and CodeQL follow the source layout.

### Fixed

- Retry HTTP 500/502/503/504 responses up to three attempts, with 1- and 2-second backoff,
  when retrieving download metadata or opening archives. Transient Go release API failures no
  longer abort installation immediately; redirect validation, byte limits and checksum checks
  stay in effect, and permanent HTTP errors or checksum failures are not retried.
- Warm the helper E2E job's GitHub toolchain release caches through authenticated runner
  requests before smoke tests. Bun, uv/Python and FrankenPHP installs retain real download
  and checksum checks while surviving an exhausted shared anonymous API quota; only public
  release metadata enters the disposable Plesk container.
- Use concise localized resource names in Project Load and Server Load, with explicit usage
  headings on all four charts, in all 32 languages. Restore Turkish memory labels to "Bellek"
  and clarify download/upload terms where the previous translation was ambiguous.
- Give metric titles, range controls and statistics separate header areas, and use a shared CSS
  grid so disk/network plot baselines stay aligned with translated labels and nonzero rates.
- Round fractional byte rates to two decimal places, keep chart cards and plot baselines aligned,
  and constrain hover tooltips to their chart bounds using Plesk surface/text colors in both themes.
  Peak statistics use raw sample maxima rather than maxima of bucket averages, and include the
  latest measurement so a displayed peak cannot be lower than the current value.
- Update the 1.0.0 service-rendering regression check for explicit CPU, memory and disk I/O
  accounting, requiring each documented directive exactly once while preserving byte-for-byte
  comparison of all remaining service content.
- Metric chart headers wrap as complete value/unit groups on narrow screens, and time-range
  buttons have 44-pixel touch targets so read/write statistics stay readable on mobile.
- Keep disk I/O translations beside the other metric keys. Localize memory, disk and network
  labels in both load cards, and group capacity with read/write rates on one disk line.
- Collect server and configured application metrics every minute through `runway-metrics.timer`,
  independently of panel visits. Install/upgrade enables the timer and uninstall removes it.
  Project Load refreshes all configured applications, excludes removed applications, preserves
  stopped applications' disk usage, and displays zero disk usage correctly. CPU and memory
  accounting are explicitly enabled; concurrent samples share a lock and restarted services
  reset their counter baselines. Disk size caching persists across helper processes.
- Resource graphs use timestamp spacing over the selected time window, leave missing intervals
  blank, and display a single measurement as a point. Remove fabricated historical samples;
  show the latest measurement separately from bucket averages and use application memory
  without reclaimable cache consistently with the overview. Prune retention on every collection
  pass instead of relying on a particular timestamp modulo.
- Pass the `configured` flag to `appState()` in `HeroHeader.js` so that configured and running
  applications display the correct green `RUNNING` status label instead of erroneously showing
  `NOT CONFIGURED`.
- Use explicit `Fragment` imports in `HeroHeader.js` instead of shorthand fragment syntax (`<> ... </>`)
  to ensure robust compilation across build tooling without global `React` references.
- Action button tooltips and accessibility: provide translated `tooltip` and `aria-label` attributes
  on restart buttons and remove duplicate browser tooltips.
- Localize service active and sub-state descriptions across all 32 supported panel languages in the
  status panel.
- Run the installed Plesk SDK explicitly with Bun for frontend builds and development,
  including when packaging invokes the build from Python on a system without Node.js.
- Replace function-component `defaultProps` with JavaScript default parameters throughout the
  frontend, preserving default values and removing React deprecation warnings.
- The domain status card reports failed refreshes and the time of its last successful update,
  keeping the last known status until a successful poll or page reload clears the warning.
- Frontend API requests have a deadline covering both the response headers and body: 30 seconds
  for status, logs, job and update polls, 120 seconds for other reads, and 300 seconds for writes
  that may wait for services or Plesk. A timeout aborts the request and releases polling and panel
  request bookkeeping; writes are never retried automatically, since the server may still finish
  the operation. Timeout and status freshness messages are translated in all 32 panel languages.

## [1.2.0] - 2026-11-13

Feedback from a production server: Runway in every panel view, the application's real memory,
an opt-in health watch with an optional expected response content, and the domain's document root
on the Runway page, so static files can be served from a folder inside the application. One
behaviour change: on systemd 254 and later, applications with a memory or CPU limit get
`MemoryPressureWatch=off` (see *Changed*).

### Added

- **Runway** in the navigation of the administrator's Power User view, of resellers (*Hosting
  Services*) and of the customer panel (customers with the *Runway applications management*
  permission); the Service Provider view keeps its entry under *Server Management*, and the page
  of a subscription gets no Runway tab.
- Runway's mark among the icons of a domain row in *Websites & Domains* (and the administrator's
  domain list) for domains whose Runway application is enabled, like the Node.js and .NET Toolkit
  icons (Plesk 18.0.41 and later). The mark is mid grey, so it stays visible in the dark theme.
- The application's memory without the file cache: `app-status` (`service` and every zero-downtime
  slot) and `apps-list` report `memory_used_bytes` and `memory_cache_bytes` next to
  `memory_bytes` (unchanged: systemd's `MemoryCurrent`), read from the service's cgroup
  (`memory.stat`, cgroup v2 and v1: the file pages no process maps; mapped files such as program
  code and database files stay with the application's memory); `api/overview` adds
  `memoryUsedBytes` and `memoryCacheBytes`, `plesk ext runway --status` shows both. The status
  card and the overview show the application's memory with the file cache below it, and the status
  card suggests static paths when a web application's file cache is large. README section
  *Memory*.
- Health watch (opt-in per application, *Advanced*, off by default): requests the health check
  path every 30 seconds (10-3600) and restarts the application in place after 3 failed checks in a
  row (1-20), for an application that hangs without crashing (systemd restarts a crashed one by
  itself). A check fails without a 2xx or 3xx answer within 5 seconds. No checks in the first 60
  seconds after a start, during a deployment or for stopped applications; at most 3 restarts within
  an hour, then it only reports. The status card shows the failed checks, the last restart and its
  reason, the application log notes every restart, and `plesk ext runway --status` shows the
  watch. One timer, `runway-health.timer`, serves every application with the watch and exists only
  while one has it on. README section *When an application fails* explains what happens on
  crashes, reboots, limits and hangs.
- Expected response content of the health check (opt-in per application, *Advanced*, right below
  the health check path; needs one, never for workers): besides a 2xx or 3xx status, the answer
  must then contain it. A JSON object such as `{"status":"ok"}` must be contained in a JSON answer
  (its keys with equal values and JSON types, nested objects as subsets, spacing and key order do
  not matter); any other text such as `Healthy` must appear in the answer (case-sensitive). At most
  200 characters. The status card, the health watch and the zero-downtime readiness check use it,
  so a new version whose answer does not match never gets traffic. The helper reads at most 64 KiB
  of the answer within the check's timeout (also when it is sent slowly), decodes a chunked answer
  and never puts the answer into a status text; new health codes `http_match`, `body_mismatch`
  and `body_not_json`. Without the setting the check reads the status line only, as before.
  `api/app` config field `healthMatch`, helper state `health_match`, `plesk ext runway --status`
  shows it on the *Health* line.
- The domain page warns, without blocking the save, while the application root is a document root
  of the subscription (`httpdocs`, the folder of a subdomain) or lies inside one; `api/app` adds
  `domain.documentRoot`, `documentRoots`, `appRootDocumentRoot` and `defaultAppRoot`. The stored
  application root also
  counts when a symbolic link puts it into a document root (`app-inspect` and `app-page` take
  `document_roots` and answer `document_root`, resolved as the system user).
  `plesk ext runway --status` prints the same warning.
- The domain's document root on the Runway page (*Advanced*, right above the static paths, for
  every runtime, hidden for workers): the folder the web server serves the static paths from (and
  in path mode the rest of the site), so the application root can stay outside it, e.g. the
  application root `apps/example.com`, the document root `apps/example.com/wwwroot` and the
  static path `/media`. It is Plesk's setting, never stored by Runway: the form shows Plesk's
  current value and a change goes through `plesk bin site --update <domain> -www-root` (Plesk's own
  checks; Plesk creates a missing folder and regenerates the web server configuration). Runway
  validates the path first (relative, no `.`/`..` segment or segment starting with `-`, at most 255
  characters, inside the home directory with symbolic links resolved by the helper as the system
  user: new helper command `docroot-check`) and afterwards lets the web server pass the directories
  on the way (`o+x` where needed, as the system user: `docroot-access`). Customers need Plesk's
  *Hosting settings management* permission in addition to Runway's; without it the field is
  read-only. The form suggests the usual folder of the runtime (`wwwroot`, `dist`, `public`, ...)
  when it exists (inspection field `public_dirs`) and warns in path mode and when the application
  root lies in the chosen document root. `api/app` adds `documentRootAllowed` and
  `documentRootSuggestions`, `api/app/save` accepts `documentRoot` (changed before the settings are
  saved; a request with only `documentRoot` does not restart the application). The page sends the
  document root only when the field was changed (a change made in Plesk meanwhile is never undone)
  and, when nothing else changed, only it: no build, no restart. A full path inside the home
  directory is taken relative to it; folders on the way that the web server cannot pass are named
  in the save message, and `plesk ext runway --status` prints a *Document root* line. Removing an
  application never changes the document root. README section *Static files and the document
  root*.

### Changed

- **Behaviour change** on systemd 254 and later (Ubuntu 24.04, Debian 13, EL 10): the unit of an
  application with a memory or CPU limit gets `MemoryPressureWatch=off`. systemd's default memory
  pressure watch adds a second cgroup mount to the service, and .NET then did not see the limits:
  it sized its heap and its garbage collector heaps for the whole server, grew past the memory
  limit and kept swapping (4 to 13 times slower in a test with a 1 GiB limit). It now keeps its
  heap within 75 % of the limit, so an application that ran above that can get an
  `OutOfMemoryException` instead; raise its limit then. Takes effect when the application restarts
  next; units without memory or CPU limit and older systemd versions are unchanged.
- The hints of *Application root* and *Static paths* say why the application belongs outside the
  document root (the web server can serve its files there, whenever it does not pass a request to
  the application, so sources and settings files with secrets could be downloaded) and that static
  paths are served from the document root, where their files must be.
- The *Memory* fact of the status card, the memory column of the overview and the zero-downtime
  *Versions* row show the application's own memory instead of systemd's `MemoryCurrent`, which
  includes the page cache of every file the application read (an application serving 1 GB of
  media showed 1 GB more).

### Fixed

- Runway had no entry in the navigation of the Power User view (only the Service Provider view's
  `PLACE_ADMIN_NAVIGATION` was used).
- "Restart in place" looked transparent next to the other buttons of the status card.

## [1.1.0] - 2026-11-13

Opt-in zero-downtime deployments and restarts, and two fixes. Applications that do not turn the
new setting on keep the files and the behaviour of 1.0.0.

### Added

- Zero-downtime deployments (opt-in per application, TCP and Unix socket mode): a deployment, a
  restart, a trigger file or a save starts the new version in a second slot
  (`runway-app-<id>-a`/`-b`) next to the running one, waits until it listens and its health check
  path answers (readiness timeout), switches the web server's traffic to it (Unix socket: a
  root-owned link `/run/runway/<id>.sock` is re-pointed atomically; TCP: a root-owned include file
  and a confirmed graceful reload of nginx or Apache), lets requests on the old version finish
  (drain period) and stops it. A new version that does not become ready never gets traffic: it is
  stopped, the old one keeps serving and the deployment fails with the reason. Interrupted switches
  (job stopped, crash, reboot) are completed or rolled back from where the traffic points, by the
  scheduled reconcile and by `runway-converge.service` at boot. Applications without the setting
  keep the files and the behaviour of 1.0.0.
- "Restart in place" (domain page, `api/app/control {op: restart, plain: true}`,
  `plesk ext runway --restart <domain> -plain`) for applications with zero-downtime deployments;
  `--restart` waits for the switch and `--status` shows the slots and a running switch.
- Server settings: *Zero-downtime deployments for customers* (off by default: customers cannot
  turn the setting on until the administrator allows it) and the maximum readiness timeout and
  drain period (120 and 30 seconds by default).
- The domain page shows whether zero-downtime deployments are on, the progress of a running switch
  and both versions during it; the application log merges the journals of both slots.

### Changed

- The root helper connects to a Unix socket in the customer's socket directory (listener and health
  checks) through an `O_PATH` descriptor of the checked file, so a symbolic link swapped in after
  the check can never make it talk to another socket.
- Saving or re-applying an application keeps the port its service uses; the panel's stored copy
  only counts for a new application. The scheduled reconcile stores the helper's port when the two
  differ, so the web server configuration follows the running service.

### Fixed

- The installation checks that `/usr/bin/python3` is 3.8 or newer, the version the root helper
  needs (an older python3 passed the check before). The message names the version found; a
  python3 that fails, prints no version or does not answer within 10 seconds also stops the
  installation. The hint for a missing python3 fits the distribution: `apt-get` on
  Debian/Ubuntu, `dnf` on AlmaLinux/Rocky/RHEL 9 and newer, the requirements on releases whose
  python3 is older than 3.8 (EL 7 and 8, Debian 10, Ubuntu 18.04), otherwise the package manager
  of the distribution.
- Domain page: "Use the default commands of this runtime" seemed to do nothing when the commands
  already were the defaults (for example the stored commands of a sample application, or right
  after a change of runtime or listen mode, which follows the defaults by itself). A confirmation
  next to the button now shows that the default commands were filled in. When no default start
  command is known (.NET with a solution, several projects or no project yet), the button keeps
  the commands and says so instead of clearing them.

## [1.0.0] - 2026-11-12

First public release. Runway evolves from the private "Go & Rust Toolkit" extension; everything
was renamed to Runway (extension id `runway`, units `runway-*`, paths under `/opt/runway`,
`/var/lib/runway`, `/etc/runway`, variables `RUNWAY_*`).

### Added

- Runtime adapters for Go, Rust, Bun, Java (Eclipse Temurin), .NET, Python (uv-managed
  CPython), Ruby (detected: Plesk Ruby extension and system Ruby), PHP (detected Plesk PHP
  handlers plus managed FrankenPHP) and prebuilt binaries.
- Toolchain management: install, update and remove versions from the official sources with
  checksum verification, cached release lists, a build dependencies installer and a live job log.
- Per-domain applications: runtime, toolchain, application directory, build and start commands,
  environment variables (root-only), hardened `runway-app-<id>.service` units.
- Listen modes `tcp` (127.0.0.1 and a port from the server range), `unix`
  (`/run/runway/<id>/app.sock`, reachable only by the web server group) and `none` (workers).
- Proxy modes `web` (whole domain) and `path` (one URL prefix), static paths served by the web
  server, optional health check path.
- Deployments from the panel, the CLI (`plesk ext runway --deploy <domain>`) and Git through the
  trigger files `tmp/deploy.txt` (build + restart) and `tmp/restart.txt` (restart).
- Sample application for every runtime; deployment of a prebuilt binary or archive from an
  HTTPS URL with optional SHA-256 verification.
- React user interface (Plesk UI Library through `@plesk/plesk-ext-sdk`, built with Bun) with
  overview, toolchains, settings and domain pages; JSON API for the frontend.
- Server settings: port range, build timeout, application and build resource limits, maximum
  number of applications per subscription.
- `manage_runway_apps` permission for service plans and subscriptions.
- Built-in updater: Runway checks the latest GitHub release twice a day (setting, on by
  default), shows a newer version on the overview with a link to its release notes and "Update now", and
  upgrades itself in the administrator's background job after verifying the SHA-256 checksum of
  the release (never a downgrade); optional automatic installation (off by default), "Check now"
  on the overview, `plesk ext runway --check-update` and `--update`, API `api/update`. Every
  release also carries the package as `runway.zip`, so
  `plesk bin extension --upgrade-url https://github.com/Taiizor/plesk-ext-runway/releases/latest/download/runway.zip`
  installs or updates in one command.
- Reconciliation with Plesk on domain deletion, rename, system user change and suspension
  (also of customer and reseller accounts), plus a scheduled reconcile every 10 minutes.
- User interface in every Plesk language (32 locales): English and Turkish by hand, the other
  30 machine-translated with a review pass. In the right-to-left languages (Arabic, Hebrew)
  commands, paths, variables and logs stay left-to-right.
- Examples for every runtime in `examples/`, CI (lint, package, end-to-end tests in the official
  Plesk container), CodeQL analysis, Dependabot and tag-based GitHub releases whose notes are
  generated from this file and the merged pull requests.
- `scripts/plesk-dev.sh` and `scripts/plesk-dev.ps1`: a local Plesk test server in Docker
  (start, build and install, prepare the test subscription, run the CI suites).

### Security

Hardening from the pre-release security review (no released version was affected):

- No line of an application unit runs as root any more: the Unix socket directory is created by
  the root helper and, at boot, by `systemd-tmpfiles` (`/etc/tmpfiles.d/runway-<id>.conf`).
  Before, a customer's environment variables (e.g. `LD_PRELOAD`) reached a root
  `ExecStartPre=+` step in socket mode. The loader variables `LD_PRELOAD`, `LD_AUDIT`,
  `GCONV_PATH` and `GLIBC_TUNABLES` are refused in the environment variables (set them in the
  start command); upgrades re-render every unit and strip such lines from units that cannot be
  re-rendered.
- Socket mode: a socket path replaced by a symbolic link (e.g. to another application's socket)
  or another file is detected on every status request, by the scheduled reconcile and after
  deployments; Runway removes it, stops the application and shows "Stopped: socket replaced"
  until it is started again (see SECURITY.md for the remaining window).
- The child processes that inspect customer files run with memory, file size and CPU limits, and
  directory listings are capped (at most 10 000 entries counted), so a directory with millions of
  files cannot exhaust the server.
- Laravel Octane runs with a Runway Caddyfile: Caddy's admin endpoint is off and the site is bound
  to 127.0.0.1 or the socket (Octane's own default listened on every interface and crash-looped
  under the unit's bind restriction).

### Changed

- Socket mode exports only `RUNWAY_SOCKET` (no `PORT`, `HOST`, `LISTEN_ADDR`; the unit denies
  TCP binds there). The port stays reserved for a switch back to TCP.
- **Stop persists**: a stopped application stays stopped across reboots, deployments, trigger
  files and reconciles until Start, Restart, Build & restart or saving the settings. Deployments
  from the CLI, fetches and trigger files build a stopped application without starting it.
- Admin limits are sent only when changed on the domain page: untouched applications keep
  following the server defaults ("Applies to applications without their own limit").
- Texts produced by the helper (runtime hints, job titles, listener and health details) and the
  API client's errors are translated; Turkish terminology unified ("araç zinciri", "Süreç").
- Overview links the application URL (with the mount path, `https://` when the domain has
  SSL/TLS support), shows a customer-specific first step and, on SELinux servers, the SELinux mode;
  Start/Restart are disabled while a build runs; the fetch button needs saved settings; the
  project card shows inspection errors; deployments of a stopped application are titled
  "Build (application stopped)" (or "Fetch …", "Restart skipped …").

### Fixed

- Toolchain channels (Java "21", Python "3.13", .NET "10.0"): builds a channel may use cannot be
  removed, and installs/updates re-render the apps of the runtime.
- System Ruby on Debian/Ubuntu: `bundle` wrapper for the versioned Bundler; no `GEM_PATH`, so the
  bundled gems stay visible; Rails assets through `bundle exec`; `rackup` is TCP only;
  `config/puma.rb` decides the bind.
- Java: any top-level `.java` file with a main method is detected (also `examples/java-hello`);
  Temurin ids sort by version parts (`27.0.1+8` above `27+37`).
- Rust: the `[[bin]]` of `src/main.rs` names the binary.
- Apache-only servers: WebSockets through `upgrade=websocket` (Apache 2.4.47+).
- A trigger file touched during a deployment starts another round; the deploy unit timeout covers
  fetch plus build, and a killed deployment says why.
- Configurations too long for Plesk's domain setting (5000 characters) are refused instead of
  being truncated; a prebuilt-binary app never keeps a hidden build command; a non-text `env`
  value is an error instead of deleting the variables.
- App units start after local databases, and the scheduled reconcile restarts applications that
  systemd gave up on.
- Post-install registers the scheduled task independently of the other steps and reports apps
  that could not be re-rendered.
- `build.py` checks that `package.json` and the helper's `VERSION` match the package; the
  release workflow fails when the tag and `src/meta.xml` differ. CI runs customer-smoke and the
  Go runtime matrix and fails on every shell syntax error.

[Unreleased]: https://github.com/Taiizor/plesk-ext-runway/compare/v1.6.0...HEAD
[1.6.0]: https://github.com/Taiizor/plesk-ext-runway/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/Taiizor/plesk-ext-runway/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/Taiizor/plesk-ext-runway/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Taiizor/plesk-ext-runway/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Taiizor/plesk-ext-runway/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/Taiizor/plesk-ext-runway/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Taiizor/plesk-ext-runway/releases/tag/v1.0.0
