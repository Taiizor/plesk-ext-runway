# Copyright 2026 Taiizor. Licensed under the MIT License.

# ---------------------------------------------------------------------------
# Additional processes (per application, docs/DESIGN.md section 7, "Additional processes")
# ---------------------------------------------------------------------------
#
# Next to its web process (or worker), an application may run up to PROCESS_MAX long-running
# commands such as a queue worker or a scheduler ("workers" of app-apply). Every enabled process
# is a service runway-app-<id>-proc-<name> with the application's user, environment, execution
# directory (the live instance's: releases and zero-downtime slots), hardening, isolation and
# resource limits (each process gets the application's limits), without a listener. The command
# reaches the unit only through its root-only environment file /etc/runway/env/<id>-proc-<name>.env,
# like the start command. The processes start, stop and restart together with the application;
# after a zero-downtime switch they are restarted in place. Units of removed or disabled
# processes are stopped and deleted by the next re-render (write_units). The health watch and
# the listener checks only look at the web process.

UNIT_PROCESS = "runway-app-%d-proc-%s.service"
PROCESS_MAX = 5
PROCESS_COMMAND_MAX = 1000
RE_PROCESS_NAME = re.compile(r"[a-z][a-z0-9-]{0,29}")
RE_PROCESS_UNIT = re.compile(r"runway-app-(\d+)-proc-([a-z][a-z0-9-]{0,29})\.service")
RE_PROCESS_ENV = re.compile(r"(\d+)-proc-([a-z][a-z0-9-]{0,29})\.env")


def v_processes(value):
    """The additional processes of app-apply: a list of at most PROCESS_MAX {name, command,
    enabled}. name: a lowercase letter, then lowercase letters, digits and hyphens (at most 30
    characters), unique; command: the rules of the start command (one line, no control
    characters, at most PROCESS_COMMAND_MAX characters); enabled: a boolean (default true)."""
    if value is None or value == "" or value == []:
        return []
    if not isinstance(value, list) or len(value) > PROCESS_MAX:
        raise HelperError("An application can have at most %d additional processes" % PROCESS_MAX)
    result = []
    for index, raw in enumerate(value):
        if not isinstance(raw, dict) or set(raw) - {"name", "command", "enabled"}:
            raise HelperError("Invalid additional process #%d" % (index + 1))
        name = raw.get("name")
        if not isinstance(name, str) or not RE_PROCESS_NAME.fullmatch(name):
            raise HelperError("Invalid name of additional process #%d: use a lowercase letter, then lowercase letters, "
                              "digits and hyphens (at most 30 characters)" % (index + 1))
        if any(item["name"] == name for item in result):
            raise HelperError("Two additional processes are named %s" % name)
        command = v_command(raw.get("command"), "command of process %s" % name, False, False)
        if len(command) > PROCESS_COMMAND_MAX:
            raise HelperError("The command of process %s is too long" % name)
        enabled = raw.get("enabled", True)
        if not isinstance(enabled, bool):
            raise HelperError("Invalid additional process #%d" % (index + 1))
        result.append({"name": name, "command": command, "enabled": enabled})
    return result


def stored_processes(state):
    """The additional processes of a (stored, possibly unvalidated) state; [] when it has none or
    they are not valid."""
    try:
        return v_processes(state.get("workers") if isinstance(state, dict) else None)
    except HelperError:
        return []


def enabled_processes(state):
    return [proc for proc in stored_processes(state) if proc["enabled"]]


def process_unit(domain_id, name):
    return UNIT_PROCESS % (int(domain_id), name)


def process_env_path(domain_id, name):
    return os.path.join(ENV_DIR, "%d-proc-%s.env" % (int(domain_id), name))


def process_units(state, enabled_only=True):
    """Unit names of the application's (enabled) additional processes."""
    procs = enabled_processes(state) if enabled_only else stored_processes(state)
    return [process_unit(state["domain_id"], proc["name"]) for proc in procs]


def process_unit_files(domain_id):
    """Units of additional processes of an application that have a file in UNIT_DIR (also those
    of removed or disabled processes)."""
    result = []
    for name in _listdir(UNIT_DIR):
        match = RE_PROCESS_UNIT.fullmatch(name)
        if match and match.group(1) == str(int(domain_id)):
            result.append(name)
    return sorted(result)


def process_view(state, proc):
    """The state as an additional process sees it: the live instance (its execution directory,
    endpoint variables and release), the process's command as start command and its name
    (RUNWAY_PROCESS, forced_env)."""
    view = live_view(state)
    view.update({"_process": proc["name"], "start_cmd": proc["command"]})
    return view


def render_process_unit(view, pw):
    """The unit of an additional process (a process_view()): the user, group, environment,
    working directory, hardening, isolation and resource limits of the application unit; no
    listener (every TCP/UDP bind is denied), no root-privileged Exec line, no customer text."""
    state = ops_execution_state(view)
    domain_id = state["domain_id"]
    name = state["_process"]
    if not RE_PROCESS_NAME.fullmatch(name):
        raise HelperError("Invalid additional process name")
    group = grp.getgrgid(pw.pw_gid).gr_name
    isolated = isolation_options(domain_id)["enabled"]
    lines = [
        "# Managed by the Plesk Runway extension. Manual changes will be overwritten.",
        "[Unit]",
        "Description=Runway app #%d process %s (%s, %s)" % (domain_id, name, sanitize_description(state["domain"]), state["runtime"]),
        "After=network-online.target mariadb.service mysql.service postgresql.service",
        "Wants=network-online.target",
        "StartLimitIntervalSec=120",
        "StartLimitBurst=%d" % APP_START_LIMIT_BURST,
        "",
        "[Service]",
        "Type=simple",
        "User=%s" % pw.pw_name,
        "Group=%s" % group,
        "WorkingDirectory=%s" % state["app_dir"],
        "EnvironmentFile=%s" % process_env_path(domain_id, name),
        # The environment file sets it too: an isolated process only gets the environment of its
        # private payload.
        "Environment=RUNWAY_PROCESS=%s" % name,
        # The command comes from the root-only environment file (or the isolation payload in it).
        ("ExecStart=" + " ".join(isolation_command(state, pw, ["/bin/bash", "-c", state["start_cmd"]])))
        if isolated else "ExecStart=/bin/bash -c ${RUNWAY_START_CMD}",
        "Restart=always",
        "RestartSec=3",
        "TimeoutStopSec=30",
        "SyslogIdentifier=runway-app-%d-proc-%s" % (domain_id, name),
        "UMask=0027",
    ] + unit_hardening_lines(domain_id)
    if cached_systemd_version() >= 249:
        # No listener: a process can bind neither the application's port nor any other.
        lines.append("SocketBindDeny=any")
    lines += unit_limit_lines(state)
    lines += ["", "[Install]", "WantedBy=multi-user.target", ""]
    return "\n".join(lines)


def write_process_units(state, pw):
    """Renders the unit and environment file of every enabled additional process (for the live
    instance) and stops and deletes the units and environment files of removed or disabled
    processes. Returns the units whose unit or environment file changed or that were removed (empty
    when nothing changed; the caller reloads systemd, this function reloads it itself after
    removing units)."""
    domain_id = state["domain_id"]
    wanted = []
    changed = []
    for proc in enabled_processes(state):
        view = process_view(state, proc)
        unit = process_unit(domain_id, proc["name"])
        wanted.append(unit)
        env_changed = write_unit_file(process_env_path(domain_id, proc["name"]), render_env_file(view, pw), 0o600)
        if write_unit_file(os.path.join(UNIT_DIR, unit), render_process_unit(view, pw)) or env_changed:
            changed.append(unit)
    stale = [unit for unit in process_unit_files(domain_id) if unit not in wanted]
    if stale:
        systemctl("disable", "--now", *stale, timeout=120)
        for unit in stale:
            remove_quietly(os.path.join(UNIT_DIR, unit))
        systemctl("daemon-reload")
        systemctl("reset-failed", *stale)
        changed += stale
    remove_process_env_files(domain_id, keep=[proc["name"] for proc in enabled_processes(state)])
    return changed


def remove_process_env_files(domain_id, keep=()):
    for name in _listdir(ENV_DIR):
        match = RE_PROCESS_ENV.fullmatch(name)
        if match and match.group(1) == str(int(domain_id)) and match.group(2) not in keep:
            remove_quietly(os.path.join(ENV_DIR, name))


def processes_stop(domain_id, disable=True, check=False):
    """Stops (and disables) every additional process of an application: Stop, disabling,
    suspension, tamper containment, isolation changes. Returns the units."""
    units = process_unit_files(domain_id)
    if units:
        args = ["disable", "--now"] if disable else ["stop"]
        systemctl(*(args + units), check=check, timeout=120)
    return units


def processes_start(state, pw, restart=False, start=True):
    """Brings the enabled additional processes of an application up together with its web
    process: renders their units for the live instance, then enables and starts them (restart:
    restarts the running ones; start=False: only enables them, a deployment starts them).
    Nothing starts while the application is disabled, suspended, stopped or tampered. Returns the
    units that were started or restarted."""
    domain_id = state["domain_id"]
    changed = write_process_units(state, pw)
    if changed:
        systemctl("daemon-reload")
    units = process_units(state)
    if not units or not state.get("enabled") or state.get("suspended") or state.get("stopped") or state.get("tampered"):
        return []
    if not start:
        # Nothing starts (a live save, a build that follows): only the units that are not enabled
        # yet are enabled; "systemctl enable" reloads systemd, which costs a live save its budget (H10).
        shown = unit_show(units, ["UnitFileState"])
        units = [unit for unit in units if unit in changed or shown.get(unit, {}).get("UnitFileState") != "enabled"]
        if units:
            systemctl("enable", *units, check=True)
        return []
    systemctl("enable", *units, check=True)
    # What prepare_start does for the web process that an isolated process needs as well: the
    # private isolation directories and, in unix mode, the socket directory that the sandbox mounts.
    if isolation_options(domain_id)["enabled"]:
        isolation_prepare(live_view(state), pw)
        if state.get("listen") == "unix":
            ensure_socket_dir(domain_id, pw)
    systemctl("reset-failed", *units)
    systemctl("restart" if restart else "start", "--no-block", *units, check=True)
    return units


def deploy_restart_processes(domain_id, log):
    """Deploy job, after the web process was restarted (or the traffic switched): restarts the
    additional processes so they run the new version too. The state is read again: a Stop, a
    containment or a suspension during the restart wins. Never fails the deployment: returns a
    warning for the job message, or None."""
    try:
        state, pw = load_app_state(domain_id)
        units = processes_start(state, pw, restart=True)
    except DeployTerminated:
        raise
    except Exception as exc:  # noqa: BLE001 - the new version of the web process serves
        log.line("WARNING: the additional processes could not be restarted: %s" % exc)
        return "the additional processes could not be restarted: %s" % exc
    if units:
        log.line("Restarted the additional processes: %s" % ", ".join(
            RE_PROCESS_UNIT.fullmatch(unit).group(2) for unit in units))
    return None


def processes_info(state, shown, units=None):
    """[{name, enabled, unit, active_state, sub_state, pid, memory_bytes, memory_used_bytes,
    memory_cache_bytes, restarts, started_iso, start_limit_hit}] of the configured processes from
    unit_show() properties (app-status, apps-list)."""
    result = []
    for proc in stored_processes(state):
        unit = process_unit(state["domain_id"], proc["name"])
        info = shown.get(unit) or {}
        memory = unit_memory(info)
        restarts = int(info.get("NRestarts")) if (info.get("NRestarts") or "").isdigit() else 0
        pid = info.get("MainPID") or ""
        result.append({
            "name": proc["name"], "enabled": proc["enabled"], "unit": unit,
            "active_state": info.get("ActiveState"), "sub_state": info.get("SubState"),
            "pid": int(pid) if pid.isdigit() else 0,
            "memory_bytes": memory["memory_bytes"], "memory_used_bytes": memory["memory_used_bytes"],
            "memory_cache_bytes": memory["memory_cache_bytes"],
            "restarts": restarts,
            "started_iso": systemd_time_iso(info.get("ExecMainStartTimestamp")),
            "start_limit_hit": proc["enabled"] and info.get("ActiveState") == "failed"
            and (info.get("Result") == "start-limit-hit" or restarts >= APP_START_LIMIT_BURST),
        })
    return result
