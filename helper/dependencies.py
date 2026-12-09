# Copyright 2026 Taiizor. Licensed under the MIT License.

# ---------------------------------------------------------------------------
# System dependencies: local checks and missing-package installation
# ---------------------------------------------------------------------------

BUILD_PACKAGES = {
    "apt-get": ("build-essential", "pkg-config", "libssl-dev", "cmake", "git", "unzip",
                "zlib1g-dev", "libgmp-dev", "libyaml-dev", "libffi-dev"),
    "dnf": ("gcc", "gcc-c++", "make", "pkgconf-pkg-config", "openssl-devel", "cmake", "git", "unzip",
            "zlib-devel", "gmp-devel", "libyaml-devel", "libffi-devel"),
}


def dependency_manager(required=True):
    for manager in ("apt-get", "dnf"):
        if shutil.which(manager, path=ROOT_PATH):
            return manager
    if required:
        raise HelperError("No supported package manager (apt-get or dnf) found")
    return None


def dependency_versions(manager):
    """Read the local package database; never refresh or contact a repository here."""
    command = (["dpkg-query", "-W", "-f=${binary:Package}\t${Status}\t${Version}\\n"] if manager == "apt-get"
               else ["rpm", "-qa", "--qf", "%{NAME}\t%{EPOCHNUM}:%{VERSION}-%{RELEASE}\\n"])
    result = run(command, check=True, timeout=60)
    installed = {}
    for line in result.stdout.splitlines():
        parts = line.split("\t")
        if manager == "apt-get":
            if len(parts) != 3 or not parts[1].endswith(" ok installed"):
                continue
            name, version = parts[0], parts[2]
        elif len(parts) == 2:
            name, version = parts
        else:
            continue
        if name and version:
            installed[name] = version
    return installed


def dependency_version(installed, package):
    # Foreign-architecture headers alone do not satisfy native builds.
    return installed.get(package) or installed.get(package + ":" + host_arch()[0])


def dependency_refresh(manager, log):
    if manager == "apt-get":
        if stream_process([manager, "update"], log, 900, root_env({"DEBIAN_FRONTEND": "noninteractive"})):
            raise HelperError("apt-get update failed")


DEPENDENCY_UPGRADE_LIMIT = 64
RE_DEPENDENCY_PACKAGE = re.compile(r"^[a-z0-9][a-z0-9+.-]{0,127}$")


class DependencyUpgradeRequired(HelperError):
    """Missing packages need newer versions of installed ones. The administrator can approve
    exactly these updates (`upgrades`: name, installed and repository version) and retry."""

    def __init__(self, upgrades):
        HelperError.__init__(self, "Installing dependencies needs newer versions of installed system packages (%s). "
                             "Allow these updates in the panel, or update system packages separately, then retry."
                             % ", ".join("%s %s -> %s" % (item["name"], item["from"], item["to"]) for item in upgrades),
                             code="dependency_upgrade_required")
        self.upgrades = upgrades


def v_dependency_upgrades(value):
    """Package names the administrator approved for an update (`approve_upgrades`)."""
    if value is None:
        return ()
    if not isinstance(value, list) or len(value) > DEPENDENCY_UPGRADE_LIMIT \
            or any(not isinstance(name, str) or not RE_DEPENDENCY_PACKAGE.match(name) for name in value):
        raise HelperError("Invalid list of approved package updates")
    return tuple(dict.fromkeys(value))


def dependency_apt_guard(upgrade):
    # APT runs this protocol-2 hook under its package locks, before unpacking anything.
    # The earlier simulation gives a readable error; this also catches changes since that plan.
    # An allowed (requested or approved) package may only move to a newer version.
    return """#!/usr/bin/python3 -I
# Copyright 2026 Taiizor. Licensed under the MIT License.
import sys
allowed = %s
if sys.stdin.readline().strip() != 'VERSION 2':
    sys.exit('Unsupported APT dependency transaction protocol')
for line in sys.stdin:
    if not line.strip():
        break
for line in sys.stdin:
    fields = line.split()
    if len(fields) != 5:
        sys.exit('Invalid APT dependency transaction')
    name, old, direction, new, action = fields
    if action == '**REMOVE**':
        sys.exit('Keeping installed package ' + name + '; update system packages separately, then retry')
    if old != '-' and action != '**CONFIGURE**' and (name.split(':', 1)[0] not in allowed or direction != '<'):
        sys.exit('Keeping installed package ' + name + '; update system packages separately, then retry')
""" % json.dumps(list(upgrade))


RE_APT_VERSION = re.compile(r"^[A-Za-z0-9.+:~-]+$")


def _apt_plan_conflict(stdout, installed, upgrade):
    for line in (stdout or "").splitlines():
        parts = line.split()
        if len(parts) < 2:
            continue
        operation, name = parts[:2]
        if operation == "Remv" or (operation == "Inst" and dependency_version(installed, name)
                                    and name.split(":", 1)[0] not in upgrade):
            return operation, name
    return None


def _apt_newer(new, old):
    proc = run(["dpkg", "--compare-versions", new, "gt", old], timeout=30)
    return getattr(proc, "returncode", 1) == 0


def _apt_plan_upgrades(stdout, installed, upgrade):
    """Installed packages that the plan moves to a newer repository version, or None when it
    also removes, downgrades or reinstalls something (which can never be approved)."""
    changes = []
    for line in (stdout or "").splitlines():
        parts = line.split()
        if len(parts) < 2:
            continue
        operation, name = parts[:2]
        base = name.split(":", 1)[0]
        if operation == "Remv":
            return None
        if operation != "Inst" or not dependency_version(installed, name) or base in upgrade:
            continue
        if len(parts) < 4 or not parts[2].startswith("[") or not parts[3].startswith("("):
            return None
        old, new = parts[2].strip("[]"), parts[3].lstrip("(")
        if not RE_DEPENDENCY_PACKAGE.match(base) or not RE_APT_VERSION.match(old) \
                or not RE_APT_VERSION.match(new) or not _apt_newer(new, old):
            return None
        if not any(item["name"] == base for item in changes):
            changes.append({"name": base, "from": old, "to": new})
    return changes[:DEPENDENCY_UPGRADE_LIMIT] or None


def _apt_plan_version(stdout, package):
    for line in (stdout or "").splitlines():
        parts = line.split()
        if len(parts) >= 3 and parts[0] == "Inst" and parts[1].split(":", 1)[0] == package:
            token = parts[2].lstrip("([").rstrip("])")
            if token and not parts[2].startswith("["):
                return token
            if len(parts) >= 4 and parts[3].startswith("("):
                return parts[3].lstrip("(").rstrip(")")
    return None


def _apt_available_versions(packages, env):
    if not packages:
        return {}
    proc = run(["apt-cache", "madison", "--"] + list(packages), timeout=60, env=env)
    if getattr(proc, "returncode", 0) != 0:
        return {}
    versions = {}
    allowed = set(packages)
    for line in (proc.stdout or "").splitlines():
        parts = [part.strip() for part in line.split("|")]
        if len(parts) < 2:
            continue
        pkg = parts[0].split(":", 1)[0]
        version = parts[1]
        if pkg not in allowed or not version or version.startswith("-") or not RE_APT_VERSION.match(version):
            continue
        bucket = versions.setdefault(pkg, [])
        if version not in bucket:
            bucket.append(version)
    return versions


def _apt_resolve_compatible_targets(command, wanted, installed, upgrade, conflict, env, log):
    """Find repository versions of missing APT packages that do not alter installed packages."""
    if conflict[0] != "Inst":
        return None
    available = _apt_available_versions(wanted, env)
    multi = [pkg for pkg in wanted if len(available.get(pkg, [])) >= 2]
    if not multi:
        return None
    conflict_version = dependency_version(installed, conflict[1])
    pinned = {}
    notes = []
    for pkg in multi:
        single = run(command + ["--simulate", pkg], timeout=60, env=env)
        single_ok = getattr(single, "returncode", 0) == 0
        single_conflict = _apt_plan_conflict(single.stdout, installed, upgrade) if single_ok else None
        if single_ok and not single_conflict:
            continue
        if single_conflict and single_conflict[0] != "Inst":
            return None
        failed_ver = _apt_plan_version(single.stdout, pkg) or available[pkg][0]
        candidates = [v for v in available[pkg] if v != failed_ver][:5]
        target_ver = (dependency_version(installed, single_conflict[1]) if single_conflict else None) or conflict_version
        if target_ver and target_ver in candidates:
            candidates = [target_ver] + [v for v in candidates if v != target_ver]
        chosen = None
        for ver in candidates:
            trial = run(command + ["--simulate", "%s=%s" % (pkg, ver)], timeout=60, env=env)
            if getattr(trial, "returncode", 0) == 0 and _apt_plan_conflict(trial.stdout, installed, upgrade) is None:
                chosen = ver
                break
        if not chosen:
            return None
        pinned[pkg] = "%s=%s" % (pkg, chosen)
        notes.append((pkg, chosen, single_conflict[1] if single_conflict else conflict[1]))
    if not pinned:
        return None
    resolved = [pinned.get(pkg, pkg) for pkg in wanted]
    combined = run(command + ["--simulate"] + resolved, timeout=120, env=env)
    if getattr(combined, "returncode", 0) != 0 or _apt_plan_conflict(combined.stdout, installed, upgrade) is not None:
        return None
    for pkg, ver, kept in notes:
        log.line("Matching %s %s so installed %s stays unchanged" % (pkg, ver, kept))
    return resolved


def dependency_install(manager, packages, log, upgrade=(), approved=()):
    """Keep compatible installed packages, including transitive dependencies. `approved`: installed
    packages the administrator allowed to move to a newer repository version for this install."""
    allowed = tuple(dict.fromkeys(tuple(upgrade) + tuple(approved)))
    installed = dependency_versions(manager)
    wanted = []
    for package in packages:
        version = dependency_version(installed, package)
        if version and package not in upgrade:
            log.line("%s %s is already installed; keeping the installed version" % (package, version))
        else:
            wanted.append(package)
            log.line(("Updating incompatible %s %s" % (package, version)) if version
                     else "Installing missing package %s" % package)
    if not wanted:
        log.line("All requested packages are already installed; no package operation is needed")
        return
    env = root_env({"DEBIAN_FRONTEND": "noninteractive", "LC_ALL": "C"})
    if manager == "apt-get":
        command = [manager, "install", "-y", "--no-install-recommends", "--no-remove"]
        if not upgrade:
            command.append("--no-upgrade")
        targets = list(wanted)
        plan = run(command + ["--simulate"] + targets, check=True, timeout=120, env=env)
        conflict = _apt_plan_conflict(plan.stdout, installed, allowed)
        if conflict:
            resolved = _apt_resolve_compatible_targets(command, wanted, installed, allowed, conflict, env, log)
            if not resolved:
                required = _apt_plan_upgrades(plan.stdout, installed, upgrade)
                if required:
                    raise DependencyUpgradeRequired(required)
                raise HelperError("Installing dependencies would change installed package %s. "
                                  "Update system packages separately, then retry." % conflict[1])
            targets = resolved
        elif approved:
            for item in _apt_plan_upgrades(plan.stdout, installed, upgrade) or []:
                log.line("Updating installed %s %s to %s (approved by the administrator)"
                         % (item["name"], item["from"], item["to"]))
        # Use the toolchain directory: hosting servers commonly mount /tmp with noexec.
        ensure_dir(BIN_DIR, 0o755)
        with tempfile.TemporaryDirectory(prefix=".dependencies-", dir=BIN_DIR) as directory:
            guard = directory + "/check-transaction"
            with open(guard, "x", encoding="utf-8") as output:
                output.write(dependency_apt_guard(allowed))
            os.chmod(guard, 0o700)
            command += ["-o", "DPkg::Pre-Install-Pkgs::=" + guard,
                        "-o", "DPkg::Tools::Options::%s::Version=2" % guard,
                        "-o", "DPkg::Tools::Options::%s::InfoFD=0" % guard]
            code = stream_process(command + targets, log, 1800, env)
    else:
        command = [manager, "install", "-y", "--setopt=install_weak_deps=False", "--setopt=obsoletes=False"]
        # Exclusions filter available packages, so installed dependencies still satisfy requirements.
        # Do not use strict=0: missing development headers must fail, rather than report success.
        command += ["--exclude=" + name for name in sorted(installed) if name not in allowed]
        code = stream_process(command + wanted, log, 1800, env)
    if code:
        raise HelperError("Dependency installation failed (exit %d). "
                          "Resolve repository/dependency conflicts separately, then retry." % code)
    after = dependency_versions(manager)
    missing = [name for name in packages if not dependency_version(after, name)]
    if missing:
        raise HelperError("Packages are still missing after installation: " + ", ".join(missing))
    for name in wanted:
        log.line("Installed %s %s" % (name, dependency_version(after, name)))

