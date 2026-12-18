# Runway documentation

## Current guides

| Document | Purpose |
|---|---|
| [Project README](../README.md) | Features, installation, configuration, CLI and local development |
| [Design and contracts](DESIGN.md) | Current architecture, API, helper protocol, runtime adapters and deployments |
| [Optional application operations](OPERATIONS.md) | History, diagnostics, releases/shared storage, notifications, recovery and plan policies |
| [UI redesign](UI-REDESIGN.md) | The specification of the interface (the guided task flow): the home, the wizard, Simple and Advanced mode, the card and task catalogue, the save model, the design system, the texts and the review record |
| [Application isolation](../README.md#application-isolation) | All-runtime confinement, writable folders, networking, prerequisites and remaining boundaries |
| [Helper sources](../helper/README.md) | Source sections, manifest order, standalone generation and validation |
| [Contributing](../CONTRIBUTING.md) | Tooling, code rules, tests and adding a runtime |
| [Releasing](RELEASING.md) | Version changes, generated helper, validation, packaging and publishing |

From the repository root:

```sh
bun run build             # frontend only: src/htdocs/index.php and src/htdocs/dist/
bun run build:helper      # regenerate src/sbin/runway-helper after editing helper/
bun run check:helper      # validate sources and their committed artifact without rewriting it
python build.py --check   # source structure, versions and leftover markers
bun run package           # helper + frontend build, root dist/ zip and verification
```

`bun run package` invokes `python build.py --strict` and requires Python 3.8+ as well as Bun.
Append build options after the script name, for example `bun run package --no-frontend` to
package an existing frontend build. The direct Python commands remain available.

Commit helper source changes and the regenerated standalone file together. Generated frontend
files and the `dist/` directory stay uncommitted. A full package build regenerates the helper
automatically; the check commands require it to be up to date already.

## Runtime notes

[Bun](runtimes/bun.md), [Java](runtimes/java.md), [.NET](runtimes/dotnet.md),
[Python](runtimes/python.md), [Ruby](runtimes/ruby.md) and [PHP](runtimes/php.md) record the
research and verification dates for each runtime. For the current implementation and defaults,
see [helper/runtimes/](../helper/runtimes/) and [DESIGN.md](DESIGN.md).

## Historical records

These describe the original 1.0 implementation and its test runs. Their file layouts, commands,
server state, version numbers and test counts are historical; use the current guides above for
development and release work.

| Document | Record |
|---|---|
| [Work plan](PLAN.md) | Original implementation phases and completion notes |
| [Foundation notes](FOUNDATION-NOTES.md) | Phase 2 SDK, Plesk and frontend investigation |
| [Integration report](INTEGRATION-REPORT.md) | Phase 4 package and Plesk integration checks |
| [Review report](REVIEW-REPORT.md) | Phase 5/6 findings, fixes and verification |
