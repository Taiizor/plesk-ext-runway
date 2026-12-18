<img src="assets/logo-tile.svg" alt="" width="72" align="right">

# Runway for Plesk

[![CI](https://github.com/Taiizor/plesk-ext-runway/actions/workflows/ci.yml/badge.svg)](https://github.com/Taiizor/plesk-ext-runway/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Taiizor/plesk-ext-runway/actions/workflows/codeql.yml/badge.svg)](https://github.com/Taiizor/plesk-ext-runway/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/Taiizor/plesk-ext-runway)](https://github.com/Taiizor/plesk-ext-runway/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Runway is a Plesk Obsidian extension that runs compiled and long-running applications per domain
**without Docker**: Go, Rust, Bun, Java, .NET, Python, Ruby, PHP or any prebuilt Linux binary.

- The administrator installs toolchains from the panel (official sources, checksums verified).
- Per domain, the administrator or a permitted customer picks a runtime and version, an
  application directory, build and start commands and environment variables.
- The application is built **as the subscription's system user** and runs as a hardened
  **systemd service** on `127.0.0.1:<port>` or on a private Unix socket; nginx proxies the domain
  (or one path of it) to the application, including WebSockets.
- Deployments start from the panel, from the command line, or from Git by touching
  `tmp/deploy.txt` (build + restart) or `tmp/restart.txt` (restart) in the application directory.

Node.js is deliberately not a Runway runtime: Plesk ships its own Node.js support.

## Contents

[Screenshots](#screenshots) · [Features](#features) · [Requirements](#requirements) ·
[Installation](#installation) · [Updating](#updating) · [Quick start](#quick-start) · [Runtimes](#runtimes) ·
[Listen modes](#listen-modes) · [Static files and the document root](#static-files-and-the-document-root) ·
[Application isolation](#application-isolation) · [Zero-downtime deployments](#zero-downtime-deployments) · [Memory](#memory) ·
[When an application fails](#when-an-application-fails) ·
[Deploying with Git](#deploying-with-git) · [Scheduled tasks](#scheduled-tasks) · [Additional processes](#additional-processes) · [Command line](#command-line) · [Configuration reference](#configuration-reference) ·
[How it works](#how-it-works) · [Uninstalling](#uninstalling) · [Development](#development) ·
[License](#license)

## Screenshots

![The Runway home: shortcuts, the applications that need attention and the list](docs/screenshots/admin-home.png)
![An application in Simple mode: the status, its cause and the next step](docs/screenshots/admin-app-failed.png)
![Add application: the wizard's runtime step](docs/screenshots/admin-wizard-runtime.png)
![Advanced mode: the Settings tab with its save bar](docs/screenshots/admin-app-advanced-settings.png)

More in [docs/screenshots](docs/screenshots): the dark theme, a 390 px screen, the whole Simple page,
the card drawers (`admin-card-*`), the logs, the wizard's other steps, the console's Overview and
Deployments tabs, Toolchains, the Server page with all policies on one page, and the customer's
view. How they are made is described in [docs/RELEASING.md](docs/RELEASING.md#screenshots).

## Features

Runway's pages follow one idea: say what state an application is in, why, and what to do next, and
keep every setting one card away ([docs/UI-REDESIGN.md](docs/UI-REDESIGN.md)).

**Administrators**

- **Applications** (the Runway home): every application of the server with its state, the cause of
  a problem and its next step; shortcuts to add an application, see what needs attention, install a
  runtime and open the server; counted filters, a runtime filter and a search that also finds the
  toolchain, port and folder; bulk start, restart, build & restart and stop across pages, with
  progress and **Cancel the rest**; the CPU and memory of all applications together.
- **Server**: the health of the build tools, the isolation tools, Runway itself (updates), the system
  and the load, and the policies: default resource limits for applications and builds with profiles
  (Low-RAM VPS, Standard Server, High Performance), the port range, applications per subscription and
  service-plan policies, zero-downtime deployments for customers and their time limits, the defaults
  for new applications, a server-wide webhook and updates. Each policy has its own card and save, or
  **Edit all policies on one page**.
- **Toolchains**: one list of the runtimes with the installed versions, their location and how many
  applications use each (a link to those applications), an install drawer that preselects the newest
  stable release and checks any other version or channel you type, channel updates (Rust stable,
  Bun latest) from the runtime's row, and no removal of a version an application still uses.
- Per-application memory, CPU and task limits and an isolation sandbox that customers cannot change.

**Applications** (administrators, and customers with the permission)

- **Add application**: a wizard that asks where the code is (your own, a sample application, or a
  prebuilt binary or archive from an HTTPS URL with an optional SHA-256 check), which runtime runs it
  (and installs a missing one in place for administrators), how it starts and what the domain
  serves, shows what will happen and deploys it.
- **Two modes**, remembered per account. **Simple** (every account's start): one status with its
  health, the cause in plain words with the last log lines, the next step and the actions, then the
  tasks (Deploy a new version, View logs, Run a command, Roll back, Resource usage) and the settings
  as cards, each opening a drawer that says before saving what the save does (in effect at once, a
  restart, a rebuild) and can let a change wait for the next restart. **Advanced**: a console with
  the tabs Overview, Deployments, Logs, Tasks and Settings, where every setting is a section of one
  form with one save bar.
- Runtime, toolchain version, application directory, build and start commands with
  project-aware defaults (for example the Cargo package name or the Maven jar).
- Environment variables in a table with masked values and search, or as raw `.env` text (comments
  and order kept, a `.env` file can be imported), stored root-only on the server and never passed on
  a command line.
- Listen on a TCP port, on a Unix socket, or run a background worker without a proxy.
- Proxy the whole domain or only a path prefix (for example `/api`), let the web server serve
  static folders, choose the domain's document root (for example the application's `wwwroot`, a
  Plesk setting that Runway changes through Plesk), and check a health path (optionally also the
  content of its answer, for example `{"status":"ok"}`).
- Start, stop, restart, build and redeploy; live status (state, health, PID, the application's
  memory apart from the kernel's file cache, restarts, listener check), the application log (also of
  one process) and the build log with search and live follow. **Stop persists**: a stopped
  application stays stopped across reboots, deployments and trigger files until it is started again.
- **Resource usage**: CPU, memory, disk and network over 1 hour, 24 hours or 7 days, with the
  application's limit, a table view and 14 days of history (SQLite).
- Trigger files for Git and CI deployments.
- **Scheduled tasks**: up to 10 commands per application on a systemd timer (every few minutes,
  hourly, daily, weekly or a calendar expression) with the application's environment, toolchain
  and isolation, never overlapping, with **Run now**, the last run and its output.
- **Additional processes**: up to 5 long-running commands next to the application (a queue
  worker, a scheduler), each its own service with the application's environment, code, isolation
  and limits, started, stopped and restarted with it.
- Optional **zero-downtime deployments**: the new version starts next to the running one and
  takes over when it is ready; a version that does not become ready never gets traffic.
- Optional **health watch**: requests the health check path regularly and restarts an application
  that hangs without crashing (a crashed one is restarted by systemd anyway).
- Optional **deployment history, diagnostics, isolated releases and rollback, HTTPS notifications
  (also memory, CPU and disk space alerts), recovery backups and service-plan policies**. Each
  addition starts off; turn it on in its card of the application page (**Deployment history**,
  **Preflight checks**, **Releases and rollback**, **Notifications**, **Backup and recovery**) or on
  the administrator's Server page. Shared paths such as a large `wwwroot` stay in place. See
  [the operations guide](docs/OPERATIONS.md).
- Unsaved changes ask before they are lost, the open tab, card and filters are part of the address,
  and every page works with the keyboard, in the light and the dark theme and on a 390 px screen.

**Languages**: the interface follows the panel language, in all 32 languages of Plesk. English and
Turkish are written by hand; the other 30 were machine-translated and reviewed, and corrections
from native speakers are welcome (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## Requirements

- Plesk Obsidian **18.0.55** or newer on Linux with **systemd**: Ubuntu 22.04/24.04, Debian 12,
  AlmaLinux/RHEL 9. Developed and tested on Plesk 18.0.82 / Ubuntu 24.04.
- `python3` 3.8+ as `/usr/bin/python3` (present on every Plesk server: `plesk-core` depends on
  it; the installation checks the version) and `/bin/bash`.
- nginx (the Plesk default). Apache-only servers work through `mod_proxy`/`mod_proxy_http`;
  WebSockets through Apache alone need Apache 2.4.47 or newer (`ProxyPass ... upgrade=websocket`,
  emitted only for those versions).
- systemd 249 or newer for the per-port bind restriction (`SocketBindAllow=`); older versions
  work without it.
- Optional application isolation requires a root-owned, non-setuid executable from
  **bubblewrap 0.10+**, the system `libseccomp2` library, and working unprivileged Linux user
  namespaces on x86_64 or aarch64. Install it from the **Isolation tools** card of the
  **Server** page. Runway uses a compatible `/usr/bin/bwrap` or installs its verified fallback
  at `/opt/runway/bin/bwrap` when the distribution package is too old.
  AppArmor, SELinux, sysctl settings and a container host's security profile must permit it.
- Outbound HTTPS from the server to the toolchain sources (go.dev, static.rust-lang.org,
  github.com, api.adoptium.net, builds.dotnet.microsoft.com, ...) and, during builds, to the
  package registries your applications use.
- **SELinux** (AlmaLinux/RHEL in enforcing mode; not tested): nginx/Apache (`httpd_t`) may be
  denied the connection to the applications. TCP mode then needs
  `setsebool -P httpd_can_network_connect on`; Unix socket mode needs a policy that lets
  `httpd_t` connect to the sockets in `/run/runway` (for example a local module built with
  `audit2allow` from the denials in `ausearch -m AVC -c nginx`). The *System* card of the Server
  page shows the SELinux mode, and the home's *Server* shortcut warns when it is enforcing.

## Installation

Download `runway-<version>-<release>.zip` from the
[releases](https://github.com/Taiizor/plesk-ext-runway/releases) (or [build it](#building)). To try Runway
without a server, see [Try it in Docker](#try-it-in-docker).

**Command line** (as root on the Plesk server):

```sh
plesk bin extension --install /root/runway-1.0.0-1.zip
# later versions: install or upgrade in one step
plesk bin extension --upgrade /root/runway-1.0.0-1.zip
# or straight from the latest GitHub release (install or upgrade)
plesk bin extension --upgrade-url https://github.com/Taiizor/plesk-ext-runway/releases/latest/download/runway.zip
```

**Panel**: Plesk only offers *Upload Extension* when it is enabled in
`/usr/local/psa/admin/conf/panel.ini` (create the file from `panel.ini.sample` if it does not
exist):

```ini
[ext-catalog]
extensionUpload = true
```

Then use *Extensions > My Extensions > Upload Extension*.

After the installation **Runway** appears in the administrator's navigation (in the Service
Provider view under *Server Management*, in the Power User view as an entry of its own), in the
resellers' navigation (*Hosting Services*) and in every domain's *Dev Tools* (*Websites &
Domains*). Customers see it, in their navigation too, when
their service plan or subscription has the **Runway applications management** permission
(*Service Plans > Permissions*). In *Websites & Domains* a domain whose Runway application is
enabled shows Runway's mark among the icons of its row (a Node.js or .NET icon in a row comes from
Plesk's Node.js or .NET Toolkit extension, which is turned on or off separately for that domain).

## Updating

Plesk only offers updates for extensions from its catalog; Runway is distributed through the
[GitHub releases](https://github.com/Taiizor/plesk-ext-runway/releases), so it updates itself:

- **Built-in updater**: twice a day Runway asks GitHub for its latest release (one HTTPS request
  to `api.github.com`, no data about the server). When a newer version exists, the *Server*
  shortcut of the Runway home says so, and the *Runway* card of *Runway > Server* has a link to
  the release notes and an **Update now** button: Runway downloads the release, verifies its
  SHA-256 checksum and upgrades itself in a background job (applications keep running), then
  asks you to reload the page. The same card shows the installed version and the last check,
  with **Check now**.
- **Settings** (*Runway > Server*, card *Updates*): *Check for updates twice a day* (on by
  default) and *Install updates automatically* (off by default; installs a new release as soon as
  a check finds it).
- **Command line**:

  ```sh
  plesk ext runway --check-update     # installed and latest version
  plesk ext runway --update           # update to the latest release and wait for the job
  ```

- **One command without the updater** (also for the first installation): the newest release is
  always available as `runway.zip`:

  ```sh
  plesk bin extension --upgrade-url https://github.com/Taiizor/plesk-ext-runway/releases/latest/download/runway.zip
  ```

- **Manually**: download `runway-<version>-<release>.zip` and run
  `plesk bin extension --upgrade <zip>` or upload it under *Extensions > My Extensions > Upload
  Extension* (see [Installation](#installation)).

Updates never downgrade, run for administrators only and keep every application, toolchain and
setting. The trust model of the updater is described in [SECURITY.md](SECURITY.md#updates).

## Quick start

1. *Runway > Toolchains*: install a version of the runtime (for example Go 1.27). Runtimes that
   compile native code (Rust, Ruby gems with extensions, Python packages without wheels) also
   need the build tools once (*Runway > Server*, card *Build tools*, **Install missing**).
2. Upload the application into the subscription. The default application directory is
   `apps/<domain>`: outside the document root (`httpdocs`, or the folder of a subdomain), whose
   files the web server serves whenever it does not pass a request to the application
   (application disabled or removed, worker mode, paths outside the URL path of `path` mode,
   static paths; a stopped or failed application answers 502 instead). An application directory
   inside a document root works, but its sources, binaries and settings files with secrets
   (`appsettings.json`, `.env`) can then be downloaded; the application page and
   `plesk ext runway --status` warn about it, also when a symbolic link puts the directory there.
   Static files of the application (an ASP.NET `wwwroot`, a Bun `dist`, Laravel's `public`) can
   still be served by the web server: make that folder the domain's document root in the card
   *Web access* (see [Static files and the document root](#static-files-and-the-document-root)).
3. *Runway > Applications*: **Add application** (or **Set up** in the row of the domain, or the
   domain's **Runway** button). The wizard shows what Runway found in the folder, suggests the
   runtime and the build and start commands from the project files, and says what will happen;
   **Deploy application** builds it, starts the service and points the domain at it.

No application yet? Choose **A sample application** in the wizard's Code step, or upload one of the
[examples](examples).

## Runtimes

| Runtime | Toolchain | Detected from | Default build | Default start | Example |
|---|---|---|---|---|---|
| Go | managed: go.dev archives (SHA-256) | `go.mod` | `go build -o bin/app .` | `./bin/app` | [go-hello](examples/go-hello) |
| Rust | managed: rustup (`stable`, `beta`, `nightly`, `1.x.y`) | `Cargo.toml` | `cargo build --release` | `./target/release/<package>` | [rust-hello](examples/rust-hello) |
| Bun | managed: GitHub releases (SHA-256), `latest` channel | `package.json`, `bun.lock` | `bun install` (`--frozen-lockfile` with a lock file) | `bun run start` | [bun-hello](examples/bun-hello) |
| Java | managed: Eclipse Temurin JDK (Adoptium API, SHA-256) | `pom.xml`, `build.gradle(.kts)`, `*.jar`, a top-level `*.java` with `static void main` | Maven/Gradle wrapper, or `javac -d build <File>.java` | `java -jar <detected jar>` or `java -cp build <Class>` | [java-hello](examples/java-hello) |
| .NET | managed: .NET SDK (Microsoft release metadata, SHA-512) | `*.csproj`, `*.sln` | `dotnet publish -c Release -o publish` | `dotnet publish/<assembly>.dll` | [dotnet-hello](examples/dotnet-hello) |
| Python | managed: CPython through `uv` | `pyproject.toml`, `requirements.txt` | `uv venv .venv && uv pip install -r requirements.txt` (`uv sync --frozen` with `uv.lock`) | `.venv/bin/uvicorn`/`gunicorn ...` or `.venv/bin/python app.py` | [python-hello](examples/python-hello), [python-fastapi](examples/python-fastapi) |
| Ruby | detected: Plesk Ruby extension, system Ruby | `Gemfile`, `config.ru` | `bundle install` | `bundle exec puma ...` (`-C config/puma.rb` when present) | [ruby-hello](examples/ruby-hello) |
| PHP | detected: Plesk PHP handlers; managed: FrankenPHP | `composer.json`, `public/index.php`, Laravel Octane | `composer install --no-dev --optimize-autoloader` | `frankenphp php-server ...`, `php artisan octane:frankenphp --caddyfile=.runway/Caddyfile ...` or `php -S ...` | [php-hello](examples/php-hello) |
| Binary | none | executables in the app directory | none | `./app` | |

Notes:

- Toolchains live in `/opt/runway/<runtime>/` (root-owned, read-only for users). Caches
  (Go modules, Cargo registry, Bun, Maven/Gradle, NuGet, uv/pip, gems, Composer) live in
  `~/.runway/` inside the subscription, so they count against its disk quota and the customer
  can delete them.
- **Ruby** has no official prebuilt binaries: install the Plesk Ruby extension (or the
  distribution's `ruby`) and Runway detects it. Debian and Ubuntu ship Bundler of the system Ruby
  only as `bundle3.x`: Runway puts a `bundle` wrapper on the application's `PATH` (and, when no
  Bundler exists at all, the default build installs it into `~/.runway/gems` first). `GEM_HOME`
  is `~/.runway/gems`; the interpreter's bundled gems stay available.
- **PHP**: the PHP built-in server (`php -S`) is TCP only and handles one request at a time;
  install **FrankenPHP** on the toolchains page for Unix sockets, worker mode and Laravel Octane.
  For **Laravel Octane** Runway writes `.runway/Caddyfile` (from Octane's own Caddyfile, rewritten
  before every start) with the Caddy admin endpoint turned off and the site bound to
  `127.0.0.1:$PORT` or the Unix socket, so Octane neither binds every interface nor a second
  (admin) port; `php artisan octane:reload`/`octane:status` therefore do not work (Runway
  restarts the service instead).
- **Java**: give Spring Boot applications at least 384-512 MB of memory and a task limit of
  512 or more; the default start command uses `-XX:MaxRAMPercentage=75`.
- Per-runtime details (version discovery, environment, detection rules, listen options of the
  common frameworks) are in [docs/runtimes](docs/runtimes).

## Listen modes

Every application chooses how the web server reaches it:

| Mode | The application listens on | Variables |
|---|---|---|
| **TCP port** | `127.0.0.1:<port>`, port assigned from the server range | `PORT`, `HOST=127.0.0.1`, `LISTEN_ADDR=127.0.0.1:<port>` |
| **Unix socket** | `/run/runway/<domainId>/app.sock` | `RUNWAY_SOCKET` only: `PORT`, `HOST` and `LISTEN_ADDR` are not set, and the service may not bind any TCP port (`SocketBindDeny=any`) |
| **None (worker)** | nothing: queue consumers, bots, schedulers; no proxy and no listener check | `PORT`, `HOST`, `LISTEN_ADDR` (a port stays reserved) |

`RUNWAY_LISTEN` contains `tcp`, `unix` or `none`; `RUNWAY_APP_ROOT` the application directory.
Check `RUNWAY_SOCKET` first: an application that falls back to `PORT` only when no socket is set
works in both modes. A typical Go program:

```go
if sock := os.Getenv("RUNWAY_SOCKET"); sock != "" {
    ln, err := net.Listen("unix", sock)
    if err != nil {
        log.Fatal(err)
    }
    log.Fatal(http.Serve(ln, handler))
}
log.Fatal(http.ListenAndServe(os.Getenv("LISTEN_ADDR"), handler))
```

> **Security note for shared servers: prefer the Unix socket.** The socket directory belongs to
> the subscription's system user and the web server group (`psaserv`, mode `2750`), so only
> nginx/Apache can connect: other users of the server can neither take over the endpoint nor
> talk to the application directly. In TCP mode the application may only bind its own port
> (`SocketBindAllow=`, systemd 249+) and Runway checks the owner of the listening socket: if
> another user's process holds the port, deployments fail and the status shows it. But any
> local user can connect to `127.0.0.1:<port>`, and processes that Runway does not manage
> (cron jobs, PHP, SSH sessions) could try to grab a port while the application restarts.
> In socket mode Runway checks that `app.sock` is the application's own socket: a symbolic link
> (for example to another application's socket) or any other file is removed and the
> application is stopped until it is started again (state *Stopped: socket replaced*); see
> [SECURITY.md](SECURITY.md) for the remaining window between two checks.

The **proxy mode** decides what nginx forwards: the whole domain (`web`) or one path prefix
(`path`, for example `/api`, the rest stays on the document root). **Static paths** (up to 20
URL prefixes such as `/assets`) are always served by the web server itself from the **document
root**, not from the application directory: `/assets/app.css` is `assets/app.css` in the document
root, so the files must be there. Large files (videos, images, downloads) served this way do not
use the application's memory (see [Memory](#memory)). Let's Encrypt
(`/.well-known/acme-challenge/`) and the Plesk web statistics are never proxied.

## Static files and the document root

The web server serves static paths from the domain's **document root**, a Plesk hosting setting
(`httpdocs` for a new subscription, the folder of a subdomain). To keep the application's files
and its static files apart, point the document root at the folder that holds only the static
files: the field *Document root* of the card *Web access* (in Advanced mode its section of the
Settings tab), above the static paths. For
example, with the application directory `apps/example.com`, the document root
`apps/example.com/wwwroot` and the static path `/media`, the web server serves
`apps/example.com/wwwroot/media/...` itself and passes every other request to the application;
the sources and settings files in `apps/example.com` stay out of reach. The form suggests the
usual folder of the runtime when it exists in the application directory (`wwwroot` for .NET,
`dist` or `public` for Bun, `public` or `web` for PHP, `public` for Ruby and Python, else `public`,
`dist` or `wwwroot`). The folder's content must mirror the URL: the static path `/static` serves
`<document root>/static/...`, so a folder that a framework serves under its own name (Django's
`staticfiles` behind `/static/`, a Go `static` folder behind `/static/`) needs a parent folder as
the document root, for example `public` with `STATIC_ROOT` set to `public/static`.

- It is the same setting as in Plesk (*Websites & Domains > Hosting & DNS > Hosting*): Runway
  shows what Plesk has and changes it through Plesk (`plesk bin site --update <domain>
  -www-root`), which checks the path itself and regenerates the web server configuration. A
  change made in Plesk shows up on the application page. Runway keeps a copy only to know where to make
  the files of a build readable for the web server (see below).
- The change checkbox starts off. Leave it off for an API without static files: Plesk's current
  root stays in place and there is no need to create an empty `wwwroot`.
- The path is relative to the subscription's home directory: letters, digits and `. _ - @ + /`,
  no `.` or `..` segment, no folder name that starts with `-`, at most 255 characters, and inside
  the subscription also when symbolic links are followed. A missing folder is created by Plesk
  (with its missing parents, owned by the system user and the web server group `psaserv`, mode
  0750, and with Plesk's default `index.html`).
- The web server reads the files as a member of the group `psaserv`. When Runway changes the
  document root, it gives the directories on the way that the web server could not pass the
  search permission for others (`o+x`, never the read permission; Runway creates application
  directories with mode 0750).
- The files themselves must be readable too, but builds and downloads (*Fetch binary from URL*)
  create files that only the subscription can read (umask 027: files 0640, folders 0750, group
  `psacln`), which the web server answers with 403. When the document root lies **inside the
  application directory**, Runway therefore makes the files and folders there readable for the web
  server after every successful build or download (before the new version starts; the deploy log
  says how many it changed) and when the document root is changed on the application page (for the
  files that exist already). Enabled web applications also get a permission check 60 seconds
  after the previous check finishes, so later uploads (including files created by a running .NET
  application) become readable without rebuilding or restarting. This is periodic: a new upload
  can still return 403 until the next check; a running deployment defers it. The build command
  needs no `chmod -R o+rX` any more. The rules:
  - only a document root strictly inside the application directory, with symbolic links resolved:
    one equal to the application directory or above it (that would publish the sources and
    settings files) or anywhere else (`httpdocs`) is left alone;
  - symbolic links are never followed and never changed (a link to a file elsewhere keeps that
    file's mode);
  - names that start with `.` (`.env`, `.git`, `.htaccess`, `.well-known`, ...) are skipped,
    folders with everything in them;
  - only the subscription's own files and folders; files of other owners stay as they are;
  - only read permission is added: `o+r` for files, `o+rx` for folders; no write permission, no
    group change, nothing removed (files that the subscription itself cannot read stay as they are);
  - the folders between the application directory and the document root (`.output` of
    `.output/public`, `out` of `out/wwwroot`), which many builds remove and create anew, get the
    search permission for others (`o+x`, never the read permission) when the web server could not
    pass them, as when the document root changes; the application directory itself and the folders
    above it are left alone;
  - at most 200,000 entries and 60 seconds per run (the deploy log says when it stopped early);
    every run starts from the beginning, so in a document root with more entries the rest stays
    closed on every run: keep it smaller, or make the rest readable yourself;
  - not for workers, which serve nothing.

  Everything in the document root is public anyway, so keep secrets out of it. What is skipped
  stays as the build created it: a `.htaccess` that a build writes into the document root (Apache
  answers 403 for the whole folder when it cannot read one), files under `.well-known` and the
  targets of symbolic links that the web server should serve need `chmod o+r` by hand or at the end
  of the build command (for example `chmod o+r wwwroot/.htaccess`).
- The `o+x` stays when the document root moves elsewhere later or the application is removed.
  It only lets the web server pass these directories, never list them, but a file in the
  application directory that is readable for others (mode 0644, as FTP and the File Manager create
  files) can then be read by every member of `psaserv` that knows its name. Keep settings files such
  as `appsettings.json` or `.env` at mode 0640 or 0600, or remove the permission with
  `chmod o-x <folder>` once the document root is elsewhere.
- Runway opens the directories from the home directory down to the application directory, and the
  files that exist already, only when the document root is changed on the application page. After a
  change in Plesk's own hosting settings, a folder that Runway created on the way (mode 0750, such
  as the application directory) stops the web server (403 for the static paths): run `chmod o+x`
  on it, or change the document root on the application page instead. Runway learns such a change with
  its next reconcile (on Plesk's change event, at the latest within 10 minutes); from then on every
  build makes the files in the new document root readable and the folders between the application
  directory and it passable, as above.
- In **path mode** the document root also serves the rest of the site, everything outside the
  mount path. Workers have no static paths: the field is hidden for them.
- Administrators can always change it. Customers (and resellers, through the same checks) need,
  besides **Runway applications management**, Plesk's own permission **Hosting settings
  management** (`manage_phosting`) of the subscription; without it the field is read-only.
- The page sends the document root only when you opted in and changed the field, so a change made in Plesk
  meanwhile is never undone by saving other settings. When only the document root changed, the
  save changes it and leaves the application alone (no build, no restart). Otherwise the save
  changes the document root first and then applies the application settings (which restarts the
  application, as every save does); when Plesk refuses the path, nothing else is saved, and when
  applying the settings fails afterwards, the error says that the document root was changed. Removing the application never changes the document root: it is a setting of the
  domain, so set it back yourself (for example to `httpdocs`) when the folder goes away.

Configured static paths also deny dotfiles and common server-side script extensions (including
PHP, Python, Ruby, CGI, JSP and ASP variants), including path-info requests. Apache forces its
static handler, disables CGI, SSI, directory indexes and symlink traversal, and permits only
authentication/access `.htaccess` overrides (`AuthConfig Limit`). nginx keeps Plesk's existing
static locations and password protection; its symlink policy remains a Plesk setting. These
guards apply to configured static prefixes while Runway proxies the application. Other Plesk
sites and paths outside a path-mode mount need their own hosting policy.

## Application isolation

The card **Application isolation** of the application page lets an administrator confine each application
with the same Linux namespace boundary for **Go, Rust, Bun, Java, .NET, Python, Ruby, PHP and
prebuilt binaries**. It covers build commands, start commands, workers and deployment slots.
It starts disabled for compatibility. Customers can view the policy but cannot change it,
including by removing/recreating the application or importing recovery metadata.

First use **Install isolation dependencies** in the **Isolation tools** card of the **Server** page.
The card shows the compatible bubblewrap version and libseccomp status. The administrator's
background job installs missing system packages with apt/dnf. Compatible installed versions
are kept even when newer releases exist, including an older compatible managed bubblewrap.
Only an incompatible bubblewrap is replaced. The build dependencies card follows the same
missing-only policy and checks development packages as well as executables. A package plan
that needs newer versions of installed packages (for example `libc6` for `libc6-dev` on a
server whose security updates lag behind the archive) stops and lists them with their installed
and repository versions; the card then offers **Update these packages and retry**, which updates
exactly those packages and nothing else. Plans that would remove or downgrade a package always
fail with instructions to update the system separately; missing headers are never silently skipped. If the repository offers
an older bubblewrap, it downloads the pinned official source release, verifies its SHA-256,
installs the compiler prerequisites and builds a private copy in `/opt/runway/bin/bwrap`.
Fallback builds keep the distribution executable; installation preserves application policies. Kernel/LSM/container
permissions remain a separate prerequisite.

Enable isolation in the card **Application isolation** afterwards. Runway probes the namespace setup
as the subscription user before changing policy. A missing backend or rejected namespace fails
the operation; an enabled application never falls back to an unconfined start. A policy change
stops all old slots, rewrites their units and queues a build to populate the application's
private dependency home. It interrupts traffic. An explicitly stopped application stays stopped.

For a **development Plesk container**, Docker's default seccomp profile can reject bubblewrap's
`pivot_root`, and Docker's masked `/proc` paths make the kernel refuse the sandbox's own `/proc`.
Set `RUNWAY_E2E_ISOLATION=1` when creating it through `scripts/plesk-dev.sh up` or
`scripts/plesk-dev.ps1 up`; this opts only that test container into `seccomp=unconfined` (and,
through `plesk-dev.sh`, `systempaths=unconfined`; Docker Desktop, which `plesk-dev.ps1` uses,
does not need it). Existing
containers retain their original profile and need a preserved-data recreation to change it.
Install the dependencies from the Server page inside the test panel. These are nested-container test settings,
not a recommendation to disable production security profiles.

- Runtime source code is read-only. List the application-relative directories that may change
  at runtime, for example `uploads`, `storage`, or `wwwroot/media`; the initial list is `tmp`,
  `logs`, `storage`, `uploads`. Missing listed folders are created as the subscription user.
  Builds may write anywhere within their own source/release directory. Neither phase sees
  sibling applications, the subscription's real home contents, Plesk secrets or host sockets.
- Each application has a private persistent `HOME` and dependency caches below
  `<subscription home>/.runway/isolation/<domain id>/home`, and private temporary directories.
  Rebuild dependencies installed in the previous home. Filesystem components must be real
  directories; links in source roots, caches or writable paths are rejected. Release shared
  storage is mounted explicitly and is writable at runtime only when also declared writable.
- **Shared network** preserves normal IP connectivity, including localhost and internal
  services. **Offline** creates a separate network namespace for both builds and runtime; use
  Unix socket mode or a worker. Packages must already be available locally for offline builds.
  A database can be exposed with up to eight administrator-selected Unix socket files below
  `/run` or `/var/run`. Directory, regular-file and symlink grants are rejected. Never grant
  a container-engine or other privileged management socket.
- Where no explicit resource limit exists, isolated builds and services receive **1024 MiB
  memory, 100% CPU and 1024 tasks**. Existing administrator/plan limits take precedence. Each
  deployment slot has its own limits, so overlapping slots can consume twice those amounts.
- Processes keep the subscription UID for Plesk file ownership, but get separate mount, user,
  PID, IPC and UTS namespaces, no additional privileges, and no further user namespaces.
  A native-ABI seccomp filter denies namespace entry/creation and makes `clone3` return `ENOSYS`
  so ordinary thread/process creation can use `clone`. It needs no writable `/proc/sys`. The
  services of isolated applications run with `ProtectKernelTunables=no`, because the kernel
  only lets bubblewrap mount the sandbox's own `/proc` (which keeps `/proc/sys` read-only) when
  no read-only paths cover the service's `/proc`. Toolchains, system libraries and build headers are mounted
  read-only. Custom tools
  or certificates outside those locations must be placed in the application directory.

This confines **Runway-managed** commands. Plesk's separate PHP-FPM handlers, SSH sessions,
scheduled tasks and other independently launched processes do not enter it. Keep unrelated
interpreters disabled for a domain that should only serve a Runway application. The web server
also runs outside the boundary: keep secrets out of its document root and use static prefixes
only for public files. An application compromise can still read its own credentials and change
its writable data; shared networking retains access to reachable services. Linux namespaces
share the host kernel. Use separate VMs/hosts when that remaining trust is unacceptable.

## Zero-downtime deployments

By default a deployment restarts the application: the site answers *502 Bad Gateway* while the
new version starts, and a version that crashes on start leaves the site down. With
**Zero-downtime deployments** (the card of that name; for TCP and Unix socket applications,
not for workers) a deployment, a restart, a trigger file and saving the settings work like this
instead:

1. The new version starts in a second instance (a **slot**: `runway-app-<id>-a` or `-b`) next to
   the running one, on its own port or socket (`PORT`, `LISTEN_ADDR` or `RUNWAY_SOCKET` name it;
   `RUNWAY_SLOT` says which slot).
2. Runway waits until it listens and, when a health check path is set, until that path answers
   2xx or 3xx (with the expected response content, when one is set), at most for the **readiness
   timeout** (default 60 s).
3. The web server's traffic moves to the new version: in **Unix socket** mode by atomically
   re-pointing a root-owned symbolic link (`/run/runway/<id>.sock`, nothing is reloaded); in
   **TCP** mode by rewriting a root-owned include file (`/etc/runway/web/<id>.nginx.conf`) and a
   graceful reload of nginx (or Apache when nginx is off), confirmed by its new worker processes.
4. Requests in flight on the old version may finish for up to the **drain period** (default
   10 s); then the old version stops.

A new version that exits, does not listen or fails its health check in time is stopped; the old
version keeps serving and the deployment is reported as failed with the reason. With an expected
response content, a new version whose answer does not contain it never gets traffic. **Restart in
place** (an action of the application page, under *More*, `plesk ext runway --restart <domain> -plain`) restarts the
running version the classic way, for example to replace a running but broken instance or to run a
build whose switch failed.

Things to know before turning it on:

- **Both versions run for a short time.** Memory, CPU and task limits apply to each version, so
  the application's usage can double for up to the readiness timeout plus the drain period. Java
  applications should get a memory limit: two JVMs started with `-XX:MaxRAMPercentage=75` and no
  limit both size their heap against the server's memory.
- **The application must tolerate two instances briefly**: database migrations at startup,
  schedulers or cron jobs inside the application, SQLite databases and file locks. Applications
  with an embedded single-writer database or a lock file (bbolt, Badger, LevelDB, Prometheus TSDB,
  SQLite in exclusive mode, pid files) cannot start a second instance: keep the setting off.
- **[Additional processes](#additional-processes) are not switched.** A queue worker or scheduler
  that runs as an additional process (instead of inside the application) exists once: it is
  restarted in place after a successful switch, with a short gap, and keeps running when the
  switch fails.
- **Listen where Runway tells you.** The application must use `RUNWAY_SOCKET` or `PORT`, not a
  fixed path or port: a configuration that hardcodes `/run/runway/<id>/app.sock` (for example in
  `gunicorn.conf.py`, `config/puma.rb` or a Caddyfile) or a port makes the switch fail.
- **Builds happen in place by default**. Opt into [isolated releases](docs/OPERATIONS.md#isolated-releases-and-large-shared-directories)
  to build separate snapshots, with explicit shared paths for large/mutable data. Without release
  mode, the old version keeps serving while the build replaces
  files under it. Builds that replace files by renaming them are safe (`go build`, `cargo build`).
  Builds that overwrite files a running process uses can disturb the old version until it stops:
  publish .NET applications into a new directory and rename it
  (`dotnet publish -c Release -o publish.new && rm -rf publish.old && { [ ! -d publish ] || mv publish publish.old; } && mv publish.new publish`),
  copy a Java jar to a new name instead of rewriting the running one, and expect interpreted
  applications (Python, Ruby, Bun, PHP) that load modules lazily to see the new dependencies.
- **Long connections** (WebSockets, server-sent events) to the old version are closed when it
  stops; clients reconnect to the new one. In TCP mode an upload that is still running when the
  drain period ends can fail.
- **Unix socket mode is recommended**: its switch needs no web server reload. A TCP switch
  reloads the web server gracefully; if the web server configuration of the server is broken
  elsewhere, the reload fails and the deployment fails with the output of `nginx -t` (the running
  version keeps serving; *Restart in place* runs the new one).

Turning the setting **on** needs no restart of its own: saving switches from the classic
instance to slot `b` once Plesk has regenerated the domain's web server configuration. Turning it
**off** switches back to the classic instance (`runway-app-<id>.service`) the same way, without an
interruption (in TCP mode it may get a new port, which the panel takes over with the next
reconcile, within 10 minutes). Changing the listen mode or the subscription's system user of an
application that uses the setting (also while turning it off) restarts it once, in place, instead
of switching. The console's Overview lists the serving instance, the progress of a
running switch and both versions during it; the application log contains both slots' output (each line
names `runway-app-<id>-a` or `-b`).

Customers can turn it on only when the administrator allows it (*Server*, card *Zero-downtime
deployments*, *Zero-downtime deployments for customers*); the administrator also caps the readiness timeout (default 120 s)
and the drain period (default 30 s) of every application.

## Memory

The status (Technical details of the console's Overview) and the home show two figures for a
running application:

- **Memory**: the application's own memory: heap, stacks, shared memory, kernel and socket
  buffers, and the files it maps into memory (its program code and libraries, .NET assemblies,
  database files that SQLite or bbolt map).
- **File cache**: the kernel's cache of the other files the application read or wrote. Linux
  charges it to the application's service, so systemd's `MemoryCurrent` (`systemctl status`)
  includes it: an application that serves 1 GB of videos shows about 1 GB more there. The kernel
  frees this cache whenever memory is needed; a memory limit of the application limits the cache
  too, which only means that files are read from disk again, never that the application is
  killed.

An application that serves large static files (videos, images, downloads) can leave them to the
web server: keep them in the document root at their URL path and add the URL prefix to **Static
paths** (card *Web access*). The web server (nginx, or Apache) then serves them itself,
and their cache is charged to it instead of the application. The Technical details of the console's Overview suggest
this when the cache is large. In .NET serve files with `app.UseStaticFiles()` or return them as streams
(`PhysicalFile(...)`, `Results.File(path, ...)`, a `FileStream`), not as `byte[]` or
`MemoryStream`: those copy every file into the managed heap, which can grow by gigabytes under
load (up to the garbage collector's heap limit, by default 75 % of the application's memory limit
when it has one).

.NET reads the memory and CPU limits of the application (*Memory*, *CPU* of the card *Resource limits*) from
its cgroup and sizes its heap and the number of garbage collector heaps by them. On systemd 254
and later (Ubuntu 24.04, Debian 13, EL 10) the unit of an application with such a limit
therefore has `MemoryPressureWatch=off`: the memory pressure watch that systemd turns on by
default adds a second cgroup mount to the service, and .NET then took the whole server for its
own, grew past the limit and kept swapping. An application that ran above 75 % of its limit that
way can now get an `OutOfMemoryException` instead; raise the limit then. The line takes effect
when the application restarts next.

The figures come from the service's cgroup (`memory.stat`). To look at them on the server (with
zero-downtime deployments the unit is `runway-app-<id>-a` or `-b`):

```sh
grep -E '^(anon|file|file_mapped|active_file|inactive_file|shmem) ' \
    "/sys/fs/cgroup$(systemctl show -p ControlGroup --value runway-app-<id>)/memory.stat"
```

The file cache is `active_file + inactive_file - file_mapped`, the memory is `MemoryCurrent` minus
the file cache. With cgroup v1 (older distributions) the file is
`/sys/fs/cgroup/memory<ControlGroup>/memory.stat` and the fields are `total_active_file`,
`total_inactive_file`, `total_mapped_file`, `total_rss`, `total_cache` and `total_shmem`.

## When an application fails

- **It crashes or exits.** systemd starts it again after 3 seconds (`Restart=always`), whatever the
  reason, also after a clean exit; only a Stop of the panel or the command line keeps it stopped.
  The status counts these restarts (*Automatic restarts*). After 10 starts within 2 minutes (for example an
  application that crashes at once because its database is not up yet after a reboot) systemd
  gives up; the scheduled reconcile starts it again within 10 minutes.
- **The server reboots.** Every enabled application starts again, after the network and the local
  database servers (MariaDB, MySQL, PostgreSQL); the last build runs, nothing is rebuilt.
  Applications that were stopped, disabled or whose domain is suspended stay down.
- **It reaches its memory limit.** The kernel first drops the cache of the files it read (see
  [Memory](#memory)), then moves its memory to swap if the server has swap (it keeps running, much
  slower); without swap, or with full swap, the kernel kills it and systemd starts it again. .NET
  and Java keep their heap within the limit themselves (75 %): a request that needs more fails with
  an out-of-memory error, the process keeps running.
- **It reaches its CPU limit.** It is slowed down, never stopped: 150 % allows one and a half cores.
- **It reaches its task limit.** Creating a further thread or process fails; it is not stopped.
- **It hangs without crashing** (a deadlock, an endless loop, a full thread pool). systemd does not
  notice it. Turn on the **health watch** (card *Health check*; it needs a health check
  path): Runway then requests the path every 30 seconds (10 to 3600) and restarts the application
  in place after 3 failed checks in a row (1 to 20). A check fails when the path does not answer
  with 2xx or 3xx within 5 seconds, or nothing listens. With an **expected response content** (see
  [Domain settings](#domain-settings)) an answer without it fails too, for example an application
  that still answers 200 but no longer reports `{"status":"ok"}`. No checks in the first 60
  seconds after a start, while a deployment runs, or for stopped applications; a port held by
  another user is not counted. After 3 restarts within an hour it only reports the failures (the status, the application
  log) until the oldest of them is an hour ago, so a wrong health path cannot restart an
  application for ever. With zero-downtime deployments it restarts the running version in place
  too, like *Restart in place*. One timer (`runway-health.timer`, every 10 seconds) serves every
  application with the watch and exists only while one has it on.

## Deploying with Git

Runway watches two trigger files in the application directory (one systemd path unit per file,
`runway-deploy-<domainId>.path` and `runway-deploy-<domainId>-restart.path`, active while the
trigger option of the domain is on, which is the default; each file works on its own, the other
one does not have to exist):

| File | Effect |
|---|---|
| `tmp/deploy.txt` | build with the build command, then restart the application |
| `tmp/restart.txt` | restart the application without building |

Any tool that can touch a file deploys: SFTP, `rsync`, SSH from a CI pipeline, or the
**Plesk Git extension**:

1. In *Git*, set the deployment path of the repository to the application directory
   (for example `apps/example.com`).
2. Enable *Additional deployment actions* and enter:

   ```sh
   mkdir -p tmp && touch tmp/deploy.txt
   ```

Every push (automatic deployment) or *Pull updates* (manual) then builds and restarts the
application. The build runs in `runway-deploy-<domainId>.service` as the subscription's user;
its log is in **View logs** (the build log, and each deployment's own log in the history). When the build fails, the deployment stops before the restart.
A trigger file touched while a deployment runs (two quick pushes) starts another round as soon
as the current one has finished. An application that was stopped with **Stop** is built but
stays stopped.

## Scheduled tasks

The card **Scheduled tasks** of a configured application (the **Tasks** tab in Advanced mode) runs
commands on a timer, like cron, but with
what Plesk's own scheduled tasks do not get: the application's environment variables, its
toolchain on `PATH`, its `HOME` and, when the administrator enabled it, its isolation sandbox.
Customers who may manage the application can edit them, as they can edit its start and build
commands.

- Up to 10 tasks per application, each with a name, a command (one line, at most 1000
  characters, run with bash in the application directory as the subscription's user), a schedule,
  a timeout (10–21600 seconds, default 600) and an **Enabled** switch.
- Schedules: **Every 5 minutes**, **Hourly**, **Daily at midnight**, **Weekly on Monday at
  midnight** or a custom systemd calendar expression in the server's time zone
  (`*-*-* 03:30`, `Mon..Fri 08:00`, see `man systemd.time`). Runway checks it with
  `systemd-analyze` and refuses one that runs more often than once a minute.
- A run never overlaps the previous one. It runs in the live code of the application (the active
  release or zero-downtime slot) and is skipped, and shown as skipped, while the application is
  disabled, suspended or stopped, or while a deployment runs.
- **Run now** starts a task at once (also a disabled one); the list shows the last run (time, exit
  code, duration, who started it), the next run and **View output**: the last 64 KiB of the
  output, with the stored environment values replaced by `[REDACTED]`.
- As for **Run command**, a file a task writes may grow to 256 MiB; background processes a task
  starts end with its run.
- A failed run (exit code other than 0, timeout, a command that could not start) is the event
  `schedule_failed` of the deployment history and audit and of the webhooks
  ([operations guide](docs/OPERATIONS.md)).

Each task is a systemd timer and oneshot service, `runway-task-<domainId>-<n>.timer` and
`.service`, with the build limits of the application; removing the application or the
extension removes them. On the server: `systemctl list-timers 'runway-task-*'`.

## Additional processes

Next to its web process (or worker), an application can run up to 5 additional processes:
long-running commands such as a queue worker (`php artisan queue:work`), a scheduler
(`php artisan schedule:work`) or a mail sender. They are set in the card **Additional processes**
of the application page; customers who may edit the start command may edit them, and a
recovery backup carries them with the other settings.

- Each process has a name (a lowercase letter, then lowercase letters, digits and hyphens, at most
  30 characters), a command (the rules of the start command: one line, at most 1000 characters, run
  with `bash -c` in the application directory) and an **Enabled** switch.
- Every enabled process is a systemd service `runway-app-<id>-proc-<name>.service` with what the
  application's own service has: the subscription's user, the environment variables (also the
  listen variables of the application, `PORT` or `RUNWAY_SOCKET`, so a process can call it), the
  live code (the active release, the live [zero-downtime](#zero-downtime-deployments) slot), the
  same hardening and, when the administrator turned it on, the
  [isolation](#application-isolation) sandbox. `RUNWAY_PROCESS` holds the process's name.
- **The resource limits apply to each process**: every process gets the application's memory, CPU
  and task limits on its own, like each zero-downtime slot, so an application with two processes
  can use up to three times its limits.
- Processes have no listener: their services may not bind TCP or UDP ports (`SocketBindDeny=any`)
  and the web server only talks to the application itself. Like the start command, a command must
  keep running: systemd restarts it 3 seconds after it exits and gives up after 10 starts within
  120 seconds; the scheduled reconcile starts it again within 10 minutes.
- They start, stop and restart together with the application: **Start**, **Stop** (it persists for
  them too), **Restart**, **Build & restart**, deployments by trigger file or download, rollbacks,
  saving the settings, disabling, suspension and removal. After every deployment they are restarted,
  so they run the new version. With zero-downtime deployments the processes are not switched: once
  the new version serves, they are restarted in place, so each of them is briefly interrupted (and
  none of them runs twice). A switch that fails leaves them running.
- The processes table of the console's Overview lists them with their state, PID, memory and
  automatic restarts. Their output is
  part of the application log (the lines carry `runway-app-<id>-proc-<name>`), and the resource
  charts, Project Load and the `app_crashed` notification include them. The health watch and the
  listener checks only look at the application itself.
- A process that is turned off or removed is stopped and its service deleted when the settings are
  saved.

On the server: `systemctl list-units 'runway-app-*-proc-*'`, `journalctl -u runway-app-<id>-proc-<name>`.

## Command line

Runway extends the Plesk CLI (`pm_Hook_ApiCli`, administrators only):

```sh
plesk ext runway --list                              # applications and their state
plesk ext runway --status example.com                # also shows the document root
plesk ext runway --start example.com                 # --stop keeps it stopped
plesk ext runway --restart example.com               # zero-downtime: waits for the switch; -plain restarts in place
plesk ext runway --deploy example.com                # build + restart (a stopped app is only built)
plesk ext runway --enable example.com                # also --disable
plesk ext runway --toolchains                        # installed toolchains per runtime
plesk ext runway --install-toolchain go 1.27.4
plesk ext runway --reconcile                         # converge services with Plesk now
plesk ext runway --check-update                      # ask GitHub for the latest Runway release
plesk ext runway --update                            # update Runway to it (see Updating)
```

## Configuration reference

### Domain settings

| Field | Meaning | Default |
|---|---|---|
| Enabled | build, run and proxy the application | off |
| Runtime | `go`, `rust`, `bun`, `java`, `dotnet`, `python`, `ruby`, `php`, `binary` | |
| Toolchain | installed version of the runtime | |
| Application directory | relative to the subscription's home directory; keep it outside the document roots (the application page warns) | `apps/<domain>` |
| Listen | `tcp`, `unix`, `none` | per runtime (`tcp` for most) |
| Proxy mode | `web` (whole domain), `path` (one prefix), `worker` (= listen `none`) | `web` |
| Mount path | URL prefix for `path` mode, for example `/api` | |
| Document root | Plesk's document root of the domain (not stored by Runway): the folder the web server serves the static paths from (and in `path` mode the rest of the site), relative to the home directory; see [Static files and the document root](#static-files-and-the-document-root) | `httpdocs` (Plesk) |
| Static paths | up to 20 URL prefixes the web server serves from the document root (the files must be there) | |
| Health check path | `GET` with a 2 s timeout, shown as healthy/unhealthy: healthy is a 2xx or 3xx answer (that also contains the expected response content, when one is set) | |
| Expected response content | optional, needs a health check path. A JSON object such as `{"status":"ok"}`: the answer must be JSON that contains these keys with equal values (spacing, key order and further keys do not matter; nested objects are compared the same way, everything else exactly and with its JSON type: `"1"` is not `1`, `true` is not `1`). Any other text such as `Healthy`: it must appear in the answer (case-sensitive). The first 64 KiB of the answer are read. The status, the health watch and zero-downtime deployments use it (a new version whose answer does not match never gets traffic) | |
| Health watch | restart the application in place when the health check path fails several times in a row (needs a health check path; see [When an application fails](#when-an-application-fails)) | off |
| Check interval, failed checks | how often the health watch checks (10-3600 s) and after how many failed checks in a row it restarts (1-20) | 30 s, 3 |
| Build command | runs with `bash -c` in the application directory as the system user | per runtime |
| Start command | runs with `bash -c` in the application directory as the system user | per runtime |
| Additional processes | up to 5 long-running commands next to the application, each with a name and an **Enabled** switch (see [Additional processes](#additional-processes)) | none |
| Trigger files | watch `tmp/deploy.txt` and `tmp/restart.txt` | on |
| Environment variables | `KEY=value` lines; `PORT`, `HOST`, `LISTEN_ADDR`, `HOME`, `USER`, `LOGNAME` and the `RUNWAY_*` variables set by Runway are reserved (except `RUNWAY_SLOT` and `RUNWAY_PROCESS`, which only the units of [zero-downtime](#zero-downtime-deployments) slots and of [additional processes](#additional-processes) get: there Runway's value replaces a variable of that name); the loader variables `LD_PRELOAD`, `LD_AUDIT`, `GCONV_PATH` and `GLIBC_TUNABLES` cannot be set here (put them in the start command, e.g. `LD_PRELOAD=... ./app`) | |
| Memory, CPU, tasks | `MemoryMax`, `CPUQuota`, `TasksMax` of the service; administrators only. Untouched, the application follows the server settings; a value changed on the application page stays for that application | server settings |
| Zero-downtime deployments | start the new version next to the running one and switch when it is ready (TCP and Unix socket only, see [Zero-downtime deployments](#zero-downtime-deployments)); customers only when the server setting allows it | off |
| Readiness timeout | seconds the new version may take to listen and pass the health check (5 up to the server's maximum) | 60 |
| Drain period | seconds requests in flight may finish on the old version after a switch (0 up to the server's maximum) | 10 |

### Server settings (*Runway > Server*)

| Setting | Meaning | Default |
|---|---|---|
| Port range | ports assigned to TCP applications | 20000-29999 |
| Build timeout | seconds before a build is stopped | 3600 |
| Memory / CPU / tasks | limits of application services without their own limits (0 = unlimited) | 0 / 0 / 0 |
| Build memory / CPU / tasks | limits of build jobs (the task limit always applies) | 0 / 0 / 4096 |
| Applications per subscription | maximum number of **enabled** applications per subscription, checked when an application is enabled (0 = unlimited) | 0 |
| Check for updates twice a day | ask GitHub for the latest Runway release (see [Updating](#updating)) | on |
| Install updates automatically | install a newer release as soon as a check finds it (requires the check) | off |
| Zero-downtime deployments for customers | customers may turn zero-downtime deployments on (administrators always may) | off |
| Maximum readiness timeout / drain period | upper limits of the two timeouts of every application | 120 / 30 |

### Files on the server

| Item | Location |
|---|---|
| Root helper | `/usr/local/psa/admin/sbin/modules/runway/runway-helper`, stable copy `/opt/runway/bin/runway-helper` used by the units |
| Toolchains | `/opt/runway/<runtime>/...` (`/opt/runway/go/1.27.4`, `/opt/runway/rust/{rustup,cargo}`, `/opt/runway/dotnet`, `/opt/runway/uv/uv`, ...) |
| State, job logs, caches | `/var/lib/runway/{apps,jobs,locks,cache,health,schedules}` (root, 0700); the updater's last check in `/var/lib/runway/cache/update.json`; the health watch's failures and restarts in `/var/lib/runway/health/<id>.json`; the last run and output of a scheduled task in `/var/lib/runway/schedules/<id>/<n>.json` and `.log` |
| Environment files | `/etc/runway/env/<domainId>.env` (root, 0600); additional processes `<domainId>-proc-<name>.env` |
| Scheduled tasks | `/etc/runway/schedules/<domainId>.json` (root, 0600) |
| Units | `runway-app-<id>.service`, `runway-deploy-<id>.service`, the trigger watchers `runway-deploy-<id>.path` and `runway-deploy-<id>-restart.path`, `runway-job-admin.service`; with zero-downtime deployments the slots `runway-app-<id>-a.service` and `-b.service` (environment files `<id>-a.env`, `<id>-b.env`) and `runway-converge.service` (repairs an interrupted switch at boot); while an application has the health watch on, `runway-health.timer` and `runway-health.service`; per scheduled task `runway-task-<id>-<n>.service` and, while it is enabled, `runway-task-<id>-<n>.timer`; per enabled additional process `runway-app-<id>-proc-<name>.service` |
| Unix sockets | `/run/runway/<id>/app.sock`; the directory is recreated at boot from `/etc/tmpfiles.d/runway-<id>.conf`. Zero-downtime: `a.sock`, `b.sock` and the root-owned link `/run/runway/<id>.sock` the web server uses |
| Zero-downtime include files (TCP) | `/etc/runway/web/<id>.nginx.conf` and `<id>.apache.conf` (the live port) |
| Per-user caches | `~/.runway/` in the subscription |
| Logs | `/var/log/plesk/panel.log` (PHP), `journalctl -u runway-app-<id>` (applications; with zero-downtime deployments also `-u runway-app-<id>-a -u runway-app-<id>-b`, additional processes `-u runway-app-<id>-proc-<name>`; also the restarts of the health watch), `journalctl -u runway-health` (every check that failed), `/var/lib/runway/jobs/*.log` (builds and toolchain jobs) |

## How it works

```
browser ── Plesk panel (React UI) ── JSON API (PHP, psaadm)
                                          │  JSON on stdin
                                          ▼
                              runway-helper (python3, root)
              ┌──────────────┬────────────┴───────────┬────────────────────┐
              ▼              ▼                        ▼                    ▼
       toolchain jobs   build jobs as the user   app services        nginx/Apache config
       /opt/runway      runway-deploy-<id>       runway-app-<id>     (pm_Hook_WebServer)
```

- **PHP** (running as `psaadm`) validates input, keeps the per-domain configuration in the
  domain settings and calls the root helper with `pm_ApiCli::callSbin`, sending the request as
  JSON on **stdin**: command lines are visible to every user through `ps`.
- **The helper** (python3, standard library only) re-validates every field, renders the units
  and the environment file, drives systemd, installs toolchains in a background job and runs
  builds in `runway-deploy-<id>.service` as the system user with a deadline and limits.
- **nginx** gets one regex `location` per domain from the `pm_Hook_WebServer` hook (the
  technique of Plesk's Docker proxy rules), with exceptions for ACME challenges, web
  statistics and static paths; Apache gets the equivalent `ProxyPass` rules.
- **Reconcile**: Plesk events (domain deletion, rename, system user change, suspension and
  activation, also of whole customer and reseller accounts) and a scheduled task every
  10 minutes converge the services with Plesk.

### Security model

- PHP never runs anything as root directly; the helper trusts nothing it receives.
- Everything that touches customer files (inspecting the project, writing samples, creating
  directories, building) runs in a child process that dropped to the subscription's system
  user, with a deadline and without inherited descriptors, so symlink tricks cannot make root
  read or write foreign files and a customer cannot hang the helper.
- Unit files contain no customer text: the start command reaches `bash -c` through the
  root-only environment file (`ExecStart=/bin/bash -c ${RUNWAY_START_CMD}`), and environment
  values are quoted so they arrive literally. No line of an application unit runs as root, so
  the customer's environment never reaches a root process; loader variables such as
  `LD_PRELOAD` are refused in the environment variables.
- The child processes that inspect customer files have memory, file size and CPU limits, and
  directory listings are capped, so a crafted application directory cannot exhaust the server.
- Services run as the system user with `NoNewPrivileges`, `ProtectSystem=full`, `PrivateTmp`,
  `PrivateDevices`, `ProtectKernelTunables` (isolated applications: inside the sandbox instead),
  `ProtectKernelModules`, `ProtectControlGroups`,
  `RestrictSUIDSGID`, `RestrictRealtime`, `LockPersonality`, the per-port bind restriction and
  the configured `MemoryMax`/`CPUQuota`/`TasksMax` (with a memory or CPU limit on systemd 254 and
  later also `MemoryPressureWatch=off`, see *Memory*). Builds always have a task limit.
- Administrator-controlled [application isolation](#application-isolation) adds a filesystem
  allowlist, private processes/caches and optional offline networking to builds and services.
  It is separate from ordinary systemd hardening and defaults off.
- Suspending a domain, subscription, customer or reseller stops its applications and any
  running build; a deployment re-checks the state before it restarts anything.
- Toolchains are downloaded over HTTPS from the official sources only and verified against the
  checksums those sources publish; archives are extracted without absolute paths, `..` or
  device files.
- Customers need the **Runway applications management** permission. Resource limits can only be
  changed by the administrator and survive the customer removing and re-creating the
  application. Revoking the permission removes access to the page; disable existing
  applications yourself if they must stop.
- The document root is changed through Plesk's own command line with Plesk's checks, and for
  customers only with Plesk's **Hosting settings management** permission as well; the helper
  first resolves the symbolic links of the path as the system user, so it cannot lead outside
  the subscription.
- Making the files of a document root inside the application directory readable for the web
  server runs as the system user as well, through directory descriptors that never follow a
  symbolic link; it only adds read permission to the subscription's own files (never to names
  that start with `.`) and the search permission to the folders between the application directory
  and the document root, and never when the document root is the application directory itself or
  lies above or outside it.

See [SECURITY.md](SECURITY.md) for the threat model and how to report a vulnerability.

## Uninstalling

Removing the extension (*Extensions > My Extensions*, or
`plesk bin extension --uninstall runway`) stops and deletes all application services and units,
the proxy configuration, the toolchains in `/opt/runway`, `/etc/runway` and all state in
`/var/lib/runway`. **Application files and `~/.runway` caches in the subscriptions are kept.**
Plesk drops an extension's permissions when it is uninstalled: after a reinstall (as opposed to
`plesk bin extension --upgrade`) the **Runway applications management** permission is off for every
plan and subscription, and customers have no access until it is granted again.

## Development

Requirements: [Bun](https://bun.sh) (the only JavaScript runtime needed, no Node.js),
Python 3.8+ and, for the test server, Docker.

### Try it in Docker

The official `plesk/plesk` image runs real systemd, so everything Runway does (services, builds,
nginx) works inside a container. `scripts/plesk-dev.sh` (Linux, macOS, Git Bash on Windows) and
`scripts/plesk-dev.ps1` (PowerShell 7) drive it with the same commands CI uses:

```sh
scripts/plesk-dev.sh up          # start the container and wait for the panel (first run: image download, then a few minutes)
scripts/plesk-dev.sh install     # build dist/runway-<version>-<release>.zip and install or upgrade it (--no-frontend: skip the frontend build)
scripts/plesk-dev.sh login       # one-time administrator login link for http://localhost:18880
scripts/plesk-dev.sh prepare     # subscription gotest.local, customer cust1, Go toolchain, Go sample app
scripts/plesk-dev.sh test        # the CI suites: helper-smoke, api-smoke, customer-smoke, Go part of runtime-e2e
scripts/plesk-dev.sh logs        # panel log and the journal of the Runway units (-f follows the journal)
scripts/plesk-dev.sh shell       # root shell inside the container
scripts/plesk-dev.sh status      # container, extension, Runway units
scripts/plesk-dev.sh down        # remove the container (toolchains and test data are lost)
```

PowerShell: `./scripts/plesk-dev.ps1 up`, `./scripts/plesk-dev.ps1 install -NoFrontend`,
`./scripts/plesk-dev.ps1 logs -Follow` and so on (`prepare` and `test` run the bash test scripts,
on Windows through Git for Windows). The panel answers on http://localhost:18880 (HTTPS on
18443) and the hosted sites on http://localhost:18080 (add `127.0.0.1 gotest.local` to the hosts
file to open the test domain). Environment variables: `CONTAINER` (`runway-plesk`),
`PLESK_IMAGE` (`plesk/plesk:latest`), `PANEL_PORT`, `PANEL_SSL_PORT`, `HTTP_PORT`,
`E2E_RUNTIMES` (`go`), `WAIT_MINUTES` (`25`). The image comes with a trial license (one
subscription, one customer account) and without Ruby.

Behind the scripts is a plain `docker run` with the flags systemd needs:

```sh
docker run -d --name runway-plesk --hostname plesk.runway.test \
  --tmpfs /tmp --tmpfs /run --tmpfs /run/lock \
  -v /sys/fs/cgroup:/sys/fs/cgroup --cgroupns=host \
  --cap-add SYS_ADMIN --security-opt apparmor=unconfined \
  -p 18880:8880 -p 18443:8443 -p 18080:80 plesk/plesk:latest
docker exec runway-plesk plesk bin admin --get-login-link -relative-url   # open on http://localhost:18880
```

On Windows with Git Bash prefix `docker` commands with `MSYS_NO_PATHCONV=1`. In WSL with Docker
Desktop, start the container with `docker.exe run …` (the scripts do this automatically): the
Linux CLI maps `/sys/fs/cgroup` to the WSL distribution, and systemd in the container exits at once.

The CI helper job runs `python3 scripts/cache_toolchain_releases.py --container runway-plesk`
before its smoke tests. It uses the runner's authenticated `gh` CLI to fetch public Bun, uv
and FrankenPHP release metadata and seeds the installed helper's normal cache. This keeps
forced refreshes usable when GitHub's shared anonymous quota is exhausted; downloads and
checksum verification still run normally. The workflow token stays on the runner. The same
command works locally with an authenticated `gh` CLI and a disposable Plesk container.

### Building

```sh
bun install                     # once: @plesk/plesk-ext-sdk (React 18, Plesk UI Library, webpack)
bun run build                   # frontend only -> src/htdocs/index.php + src/htdocs/dist/
bun run dev                     # frontend watch mode
bun run assets                  # after editing assets/logo*.svg: icons, nav logo, row icon, docs/social-preview.png
bun run build:helper            # after editing helper/: regenerate the standalone root helper
bun run package                 # helper + frontend build + verified dist/runway-<version>-<release>.zip
python build.py --no-frontend   # regenerate the helper and package the existing frontend build
python build.py --check         # validate the source tree (fails on leftover placeholders)
bun run package --version 1.2.0 # package as another version without editing src/meta.xml
```

`bun run build` generates only the frontend files under `src/htdocs/`. `bun run package`
invokes `python build.py --strict`: it assembles the helper, builds the frontend, creates the
installable zip in the root `dist/` directory and verifies it. Python 3.8+ is still required.
The build and development scripts explicitly run the installed SDK with Bun; Node.js is not required.
The Python entry point remains available for advanced options and environments without Bun
that package an already built frontend (`--no-frontend`).

Repository layout:

| Path | Content |
|---|---|
| `src/meta.xml`, `src/DESCRIPTION.md`, `src/CHANGES.md`, `src/_meta/` | package metadata, catalog description, changelog, icons and screenshots |
| `src/frontend/` | React sources (plain JavaScript); not packaged |
| `src/htdocs/` | `index.php` and `dist/` are generated by the SDK build (git-ignored) |
| `src/plib/` | PHP: `controllers/ApiController.php` (JSON API), `hooks/`, `library/` (`Modules_Runway_*`), `resources/locales/`, `scripts/` |
| `helper/` | root helper source sections: runtime adapters, system operations, deployments and traffic switching; see [helper/README.md](helper/README.md) |
| `src/sbin/runway-helper` | generated standalone root helper (python3, standard library only, 3.8+); committed with its sources |
| `tests/` | helper assembly and Linux contract tests, frontend regression tests, Plesk smoke/E2E suites and locale checks |
| `scripts/` | helper assembly (`bun run build:helper`, `bun run check:helper`) and CodeQL report mapping; `plesk-dev.sh` / `plesk-dev.ps1`: the local Plesk server; `render-assets.ts` (`bun run assets`): icons and social preview |
| `assets/` | `logo.svg` (the mark) and `logo-tile.svg` (the mark on its tile), the masters of every rendered icon |
| `examples/` | a minimal application per runtime |
| `docs/` | [Documentation index](docs/README.md): current design, runtime notes, release instructions and historical reports |
| `.github/` | CI, CodeQL and release workflows, `scripts/plesk-e2e.sh` (the container driver), Dependabot, issue and pull request templates |

### Tests

```sh
python tests/check_locales.py      # every locale mirrors en-US line for line (keys, placeholders); paths isolated in ar and he-IL
bun run check:helper              # helper sources match the committed standalone artifact
python -m unittest discover -s tests -p 'test_*.py' -v  # assembly; Linux contracts skip on Windows
bun run test:frontend              # API timeouts, status freshness and polling recovery
scripts/plesk-dev.sh test          # everything CI runs, against the local container
bash tests/api-smoke.sh            # JSON API through the panel (RUNWAY_SMOKE_DEPLOY=1 also deploys)
bash tests/runtime-e2e.sh          # sample app of every runtime, tcp + unix, through nginx; path
                                   # mode, static paths, triggers, worker, suspension, CLI
bash tests/customer-smoke.sh       # customer access with and without the permission (needs the
                                   # customer "cust1" owning gotest.local)
RUNWAY_E2E_RUNTIMES=go bash tests/runtime-e2e.sh   # only the Go part of the matrix (as in CI)
# root helper regression tests (validation, deploy, triggers, hijack detection, socket mode):
docker cp tests/helper-smoke.sh runway-plesk:/root/ && docker exec runway-plesk bash /root/helper-smoke.sh
```

The smoke tests expect a subscription `gotest.local` (system user `gotestuser`) and Go 1.27.4
installed through Runway: `scripts/plesk-dev.sh prepare` (or `.github/scripts/plesk-e2e.sh
prepare`) sets exactly that up. CI runs helper-smoke, api-smoke, customer-smoke and the Go part
of runtime-e2e on every push that changes code and on every pull request (see
[CONTRIBUTING.md](CONTRIBUTING.md)). `helper-smoke.sh` uses the fake domain id 999 and creates
the root-only flag `/var/lib/runway/pause-reconcile` while it runs, so the scheduled reconcile
does not remove its test applications (the flag is honoured for at most one hour). Never edit a
test script while it runs: bash reads scripts incrementally.

## License

[MIT](LICENSE) © 2026 Taiizor
