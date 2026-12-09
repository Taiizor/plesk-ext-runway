# 1.6.0-1 (9 December 2026)

* [+] New webhook events: deployment started, application healthy again after a health-watch restart or pause, application crashed (systemd restarted it or gave up, with its result such as oom-kill), socket tampering and recovery settings restored.
* [+] Microsoft Teams (Workflows), Google Chat and ntfy webhook formats; the generic JSON payload adds schema, title, severity and server, and every request carries an X-Runway-Delivery id.
* [+] Server-wide webhook for administrators in Settings > Operations defaults: the selected events of every application, sent from an unprivileged account with a write-only signing secret, with its own Test webhook.
* [+] Resource alerts as webhook events: memory use close to the limit and CPU use at the limit of an application with limits (after five minutes, once until usage drops below 80 %), and low server disk space for the server-wide webhook (at most every six hours).
* [+] Scheduled tasks per application (new Scheduled tasks tab): up to 10 commands on a systemd timer (every 5 minutes, hourly, daily, weekly or a calendar expression) with the application's environment, toolchain and isolation, never overlapping, skipped while the application is stopped, with Run now, the last run, its output and a new "Scheduled task failed" webhook event.
* [+] Additional processes per application (new section in the domain settings): up to 5 long-running commands such as a queue worker or a scheduler, each its own service with the application's environment, code, isolation and resource limits, started, stopped and restarted together with the application (restarted in place after a zero-downtime switch) and shown on the status card and in the application log.
* [+] Build and isolation dependency installation can update the installed system packages it needs (such as libc6 behind on security updates) after the administrator approves the listed packages and versions; nothing else changes, and removals or downgrades are still refused.
* [*] Webhook notifications are queued and delivered in the background with up to three attempts (Retry-After honoured), so a slow endpoint no longer delays start/stop, deployments or the health watch; repeated pauses and crash restarts are sent at most every ten minutes.
* [*] Slack, Discord and Telegram messages show a readable title and labelled details; the last delivery shows the event, HTTP status or error and the number of attempts.
* [-] Fixed "Fill from server defaults" in Optional operations, which did nothing, and webhook messages that showed event details as a raw dictionary.

# 1.5.0-1 (2 December 2026)

* [+] Per-domain reverse proxy tuning under Advanced: proxyTimeout (10–3600 seconds) and proxyBuffering (off for SSE/streaming).
* [+] Bounded one-off command runner (Run command drawer on Project, `POST api/app/task`, and `--task <domain> -cmd=<command>` CLI) with runtime quick-command presets and redacted stored secret values.
* [+] Server-wide Optional operations template defaults in Settings with admin one-click "Fill from server defaults" per domain, Telegram/Slack/Discord webhook format presets, dry-run Test webhook, and release timestamps and sizes.
* [+] Overview multi-select bulk actions (Start, Restart, Stop), status filter chips, auto-detected database Unix sockets on Isolation, curated Framework Presets, and an "Enable and start after creation" sample option.
* [+] Enhanced Logs tab (300/1000/2000 lines, full `.log` download, filter counts) and extended CLI (`--logs`, `--releases`, `--rollback`, `--task`, `-json`).
* [*] Phased/held APT library version matching during dependency installation; overview metrics polling optimization (`summary_only=1`) and locked Reconcile synchronization; complete localization across all 32 panel locales.
* [-] Fixed Toolchains runtime usage counts, Operations panel Test webhook errors and checkbox spacing, `.env` quote/backslash round-trips, health test button rendering, Log download button label/output, and admin authorization on `api/metrics`.

# 1.4.0-1 (24 November 2026)

* [+] Optional application isolation for every runtime, set by the administrator: bubblewrap confines builds and services to the application's own files, with source code read-only while the application runs, declared writable folders, private caches, granted Unix sockets and optional offline networking.
* [+] The Toolchains page installs the isolation dependencies (bubblewrap, libseccomp) and builds a verified bubblewrap release when the distribution's version is too old.
* [*] Deployments, saves, Start, Restart, Recover and policy changes of an application no longer overlap: a running deployment refuses them at once, short operations are waited for, and the refusals are shown in the panel language.
* [*] Upgrades and toolchain changes re-render an application that is busy once it is free instead of skipping it; uninstalling removes every application unit and reports what it could not remove.
* [*] Environment variables named RUNWAY_ISOLATION_* are reserved for Runway; stored ones are removed on upgrade and reported.
* [*] Optional operations, service-plan policies, document root options and isolation are translated into all 32 panel languages; the frontend bundle is smaller (201 KiB).
* [-] Files uploaded into a document root after a build get periodic permission checks; static paths refuse hidden files and server-side script extensions.
* [-] Dependency installation keeps compatible installed versions and never upgrades unrelated system packages.
* [-] Zero-downtime switching works for the server's default domain (nginx_ip_default.conf).

# 1.3.0-1 (17 November 2026)

* [+] Continuous application and server resource monitoring, with a background collector, 1-hour/24-hour/7-day charts and 14-day history retained while the panel is closed.
* [+] Separate disk read/write and network download/upload rates in the load cards and charts, with current values, averages, peaks and interactive tooltips.
* [+] Optional deployment history, diagnostics, blocking preflight, isolated releases and rollback, signed HTTPS webhook events, recovery metadata import/export and service-plan runtime/resource policies; each feature defaults off.
* [+] Visual environment variable editor, live health endpoint checks, webhook test action, and searchable/downloadable application logs.
* [*] Redesigned application management tabs, overview load cards, toolchain navigation and categorized settings with server presets, including responsive layouts and refreshed screenshots.
* [*] Preserve Plesk's document root unless its change is explicitly enabled; make public files in a document root inside the application readable by the web server after successful builds and downloads.
* [-] Collect metrics independently of panel visits, preserve existing history on upgrades, reset restarted-service counters and distinguish missing measurements from zero usage.
* [-] Plot real timestamps and leave gaps in unmeasured history; align chart headers, axes and tooltips across screen sizes and both themes, with consistent translations in all 32 panel languages.
* [-] Recover polling after API timeouts and show the last successful status update when a refresh fails.
* [-] Retry transient HTTP 500/502/503/504 download failures with bounded backoff while retaining redirect validation, size limits and checksum verification.

# 1.2.0-1 (13 November 2026)

* [+] Runway in the navigation of the Power User view, of resellers and of the customer panel, and Runway's mark among the icons of a domain row for domains with an enabled application.
* [+] Document root on the Runway page (Advanced, above the static paths, every runtime): the domain's document root in Plesk, so static files can be served from a folder inside the application root (e.g. wwwroot) while the application's files stay out of reach; the form suggests the runtime's usual folder.
* [+] Health watch (opt-in): restarts an application in place when its health check path keeps failing; at most 3 restarts an hour.
* [+] Expected response content of the health check (opt-in): a JSON object such as {"status":"ok"} or a text the answer must contain; used by the status card, the health watch and zero-downtime deployments.
* [+] The application's memory without the file cache, with the file cache shown apart; a warning while the application root lies in a document root.
* [*] Behaviour change on systemd 254 and later: applications with a memory or CPU limit get MemoryPressureWatch=off, so .NET sees its limits (an application that ran above 75 % of its memory limit may need a higher limit).
* [-] "Restart in place" no longer looks transparent next to the other buttons of the status card.

# 1.1.0-1 (13 November 2026)

* [+] Zero-downtime deployments (opt-in per application, TCP and Unix socket mode): the new version starts next to the running one and gets the traffic only once it listens and its health check answers; a version that does not become ready never replaces the running one.
* [+] "Restart in place" for applications with zero-downtime deployments (domain page, `plesk ext runway --restart <domain> -plain`); the domain page shows the live slot and the progress of a switch.
* [+] Server settings: zero-downtime deployments for customers (off by default), maximum readiness timeout and drain period.
* [*] The root helper connects to an application's Unix socket through a descriptor of the checked file; saving an application keeps the port its service uses.
* [-] The installation checks that /usr/bin/python3 is 3.8 or newer and names the version it found.
* [-] "Use the default commands of this runtime" confirms that the commands were filled in, or says why it kept them.

# 1.0.0-1 (12 November 2026)

* [+] First public release.
* [+] Runtimes: Go, Rust, Bun, Java (Eclipse Temurin), .NET, Python (uv-managed CPython), Ruby (Plesk Ruby or system Ruby), PHP (Plesk PHP handlers and FrankenPHP) and prebuilt binaries.
* [+] Toolchain management for administrators: install, update and remove versions from official sources with checksum verification, build dependencies installer, live job log.
* [+] Per-domain applications built as the subscription's system user and run as hardened systemd services behind nginx (Apache through mod_proxy).
* [+] Listen modes: TCP port on 127.0.0.1, private Unix socket, or background worker without a proxy.
* [+] Proxy the whole domain or only a path prefix; static folders served by the web server; optional health check path.
* [+] Deployments from the panel, from the command line (`plesk ext runway`) and from Git through `tmp/deploy.txt` / `tmp/restart.txt` trigger files.
* [+] Sample application for every runtime and "fetch a prebuilt binary from a URL" deployments.
* [+] Server-wide port range, build timeout and resource limits; per-application memory, CPU and task limits set by the administrator.
* [+] Customer access through the "Runway applications management" permission of service plans and subscriptions.
* [+] User interface in every Plesk language (32 locales).
* [+] Built-in updater: checks the latest GitHub release twice a day, "Update now" on the overview (SHA-256 verified, never a downgrade), optional automatic installation, `plesk ext runway --check-update` / `--update`; every release also ships `runway.zip` for `plesk bin extension --upgrade-url`.
* [*] Security hardening from the pre-release review: no unit line runs as root (socket directories are created by the helper and systemd-tmpfiles), LD_PRELOAD-style loader variables are refused, a replaced Unix socket path is detected and contained, and the helper's customer-file inspection runs with resource limits.
* [*] Unix socket mode exports only RUNWAY_SOCKET; Stop persists until the application is started again.
* [*] Laravel Octane runs with Runway's Caddyfile (admin endpoint off, bound to 127.0.0.1 or the socket).
* [-] Toolchain channel removal, system Ruby Bundler, Java/Rust detection, Apache WebSockets, trigger files during deployments, start limit recovery and many smaller fixes.
