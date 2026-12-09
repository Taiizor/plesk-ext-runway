# Copyright 2026 Taiizor. Licensed under the MIT License.

# ---------------------------------------------------------------------------
# Scheduled tasks (per application, docs/DESIGN.md section 7, "Scheduled tasks")
# ---------------------------------------------------------------------------
#
# Up to SCHEDULE_MAX commands per application run on a systemd calendar expression. Each task has
# a oneshot service runway-task-<id>-<n>.service (runs "_schedule <id> <n>": a run never overlaps
# the previous one) and, while it is enabled, a timer runway-task-<id>-<n>.timer. The service
# executes the command like app-task: as the subscription user, in the live execution directory,
# with the application's environment, toolchain PATH and isolation. The configuration is
# root-only (/etc/runway/schedules/<id>.json); the last run record and the redacted tail of its
# output live in /var/lib/runway/schedules/<id>/<n>.json and <n>.log.

SCHEDULES_CONFIG_DIR = CONF_DIR + "/schedules"
SCHEDULES_STATE_DIR = STATE_DIR + "/schedules"
UNIT_TASK = "runway-task-%d-%d.service"
UNIT_TASK_TIMER = "runway-task-%d-%d.timer"
RE_TASK_UNIT = re.compile(r"^runway-task-(\d+)-(\d+)\.(?:service|timer)$")
SCHEDULE_MAX = 10
SCHEDULE_ID_MAX = 99
SCHEDULE_NAME_MAX = 60
SCHEDULE_COMMAND_MAX = 1000
SCHEDULE_EXPRESSION_MAX = 128
SCHEDULE_TIMEOUT_DEFAULT = 600
SCHEDULE_TIMEOUT_MIN = 10
SCHEDULE_TIMEOUT_MAX = 21600
# Shortest interval between the first two elapses of a calendar expression.
SCHEDULE_MIN_INTERVAL = 60
# Output kept per task: the last SCHEDULE_OUTPUT_CAP bytes after redaction (a little more is read,
# so a secret cut at the start of the tail is still recognised).
SCHEDULE_OUTPUT_CAP = 64 * 1024
SCHEDULE_OUTPUT_MARGIN = 8 * 1024
# Allowance of the service beyond the task timeout (TimeoutStartSec only catches a hung helper).
SCHEDULE_UNIT_EXTRA = 120
# A "Run now" request older than this is ignored (the start of its run failed).
SCHEDULE_REQUEST_MAX_AGE = 600
# Calendar expressions: letters (weekdays, keywords, time zones), digits and the separators of
# systemd.time(7); never "%" (unit specifiers), "\\", quotes or control characters.
RE_SCHEDULE_EXPRESSION = re.compile(r"^[A-Za-z0-9*:,./~+_ -]+$")
RE_SCHEDULE_ELAPSE = re.compile(r"^\s*(?:Next elapse|Iter(?:\.|ation) #\d+):\s+(?:\w{3} )?(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) UTC\s*$")
SCHEDULE_SKIP_REASONS = ("disabled", "suspended", "stopped", "deployment")


def schedule_config_path(domain_id):
    return "%s/%d.json" % (SCHEDULES_CONFIG_DIR, v_domain_id(domain_id))


def schedule_state_dir(domain_id):
    return "%s/%d" % (SCHEDULES_STATE_DIR, v_domain_id(domain_id))


def schedule_units(domain_id, task_id):
    return UNIT_TASK % (domain_id, task_id), UNIT_TASK_TIMER % (domain_id, task_id)


def schedule_unit_files(domain_id):
    """Names of the task units of an application that have a file in UNIT_DIR."""
    return sorted(name for name in _listdir(UNIT_DIR)
                  if RE_TASK_UNIT.match(name) and RE_TASK_UNIT.match(name).group(1) == str(domain_id))


def schedule_name(value):
    if not isinstance(value, str):
        raise HelperError("Invalid task name", code="schedule_name")
    value = value.strip()
    if not 1 <= len(value) <= SCHEDULE_NAME_MAX or RE_CTRL_UNICODE.search(value):
        raise HelperError("The task name must contain 1 to %d characters without control characters" % SCHEDULE_NAME_MAX,
                          code="schedule_name")
    return value


def schedule_command(value):
    """The rules of the start command (and app-task): one line, no control characters."""
    command = v_command(value, "command", allow_empty=False, allow_newlines=False)
    if len(command) > SCHEDULE_COMMAND_MAX:
        raise HelperError("The command is too long")
    return command


def schedule_timeout(value):
    if value is None or value == "":
        return SCHEDULE_TIMEOUT_DEFAULT
    if isinstance(value, bool) or not isinstance(value, (int, str)) or not re.fullmatch(r"[0-9]{1,6}", str(value).strip()):
        raise HelperError("Invalid timeout", code="schedule_timeout")
    return v_int(str(value).strip(), SCHEDULE_TIMEOUT_MIN, SCHEDULE_TIMEOUT_MAX, "timeout")


def schedule_expression(value):
    """A calendar expression in the allowed character set (whitespace collapsed); not yet checked
    by systemd."""
    if not isinstance(value, str):
        raise HelperError("Invalid schedule", code="schedule_invalid")
    value = " ".join(value.split())
    if not value or len(value) > SCHEDULE_EXPRESSION_MAX or value.startswith("-") \
            or not RE_SCHEDULE_EXPRESSION.fullmatch(value):
        raise HelperError("Invalid schedule: use a systemd calendar expression such as hourly or *-*-* 03:30",
                          code="schedule_invalid")
    return value


def schedule_check(value):
    """Validates a calendar expression with systemd-analyze (no shell, bounded) and refuses one
    whose first two elapses are less than SCHEDULE_MIN_INTERVAL seconds apart. Returns
    (expression, next elapse as ISO 8601 UTC)."""
    expression = schedule_expression(value)
    if cached_systemd_version() < 242:
        raise HelperError("Scheduled tasks need systemd 242 or newer")
    proc = run(["systemd-analyze", "calendar", "--iterations=2", "--", expression], timeout=15,
               env=root_env({"TZ": "UTC"}))
    if proc.returncode != 0:
        raise HelperError("Invalid schedule: %s" % expression, code="schedule_invalid")
    elapses = []
    for line in proc.stdout.splitlines():
        match = RE_SCHEDULE_ELAPSE.match(line)
        if match:
            elapses.append(datetime.datetime.strptime("%s %s" % match.groups(), "%Y-%m-%d %H:%M:%S")
                           .replace(tzinfo=datetime.timezone.utc))
    if not elapses:
        raise HelperError("The schedule %s never elapses" % expression, code="schedule_invalid")
    if len(elapses) > 1 and (elapses[1] - elapses[0]).total_seconds() < SCHEDULE_MIN_INTERVAL:
        raise HelperError("The schedule %s runs more often than once a minute" % expression,
                          code="schedule_too_frequent")
    return expression, elapses[0].isoformat()


def _schedule_stored_task(raw):
    """A task of the root-only configuration, re-validated (None for anything unexpected)."""
    if not isinstance(raw, dict):
        return None
    task_id = raw.get("id")
    if not isinstance(task_id, int) or isinstance(task_id, bool) or not 1 <= task_id <= SCHEDULE_ID_MAX \
            or not isinstance(raw.get("enabled"), bool):
        return None
    try:
        return {"id": task_id, "name": schedule_name(raw.get("name")), "command": schedule_command(raw.get("command")),
                "schedule": schedule_expression(raw.get("schedule")), "timeout": schedule_timeout(raw.get("timeout")),
                "enabled": raw["enabled"]}
    except HelperError:
        return None


def schedule_tasks(domain_id):
    stored = read_json(schedule_config_path(domain_id), {})
    tasks = stored.get("tasks") if isinstance(stored, dict) else None
    result = []
    for raw in (tasks if isinstance(tasks, list) else [])[:SCHEDULE_MAX]:
        task = _schedule_stored_task(raw)
        if task is not None and all(task["id"] != other["id"] for other in result):
            result.append(task)
    return result


def schedule_validate(values, previous):
    """The tasks of a save: every field validated (the calendar expression by systemd). A task keeps
    the id of a stored task it names; a new one gets the lowest id that neither another task nor a
    task of the previous configuration uses (the units and the run record of a removed task are
    never inherited by a new one within the same save)."""
    if not isinstance(values, list) or len(values) > SCHEDULE_MAX:
        raise HelperError("At most %d scheduled tasks are allowed" % SCHEDULE_MAX, code="schedule_count")
    previous_ids = {task["id"] for task in previous}
    tasks = []
    for index, raw in enumerate(values):
        if not isinstance(raw, dict) or set(raw) - {"id", "name", "command", "schedule", "timeout", "enabled"}:
            raise HelperError("Invalid scheduled task #%d" % (index + 1))
        enabled = raw.get("enabled", True)
        if not isinstance(enabled, bool):
            raise HelperError("Invalid scheduled task #%d" % (index + 1))
        try:
            task = {"name": schedule_name(raw.get("name")), "command": schedule_command(raw.get("command")),
                    "schedule": schedule_check(raw.get("schedule"))[0], "timeout": schedule_timeout(raw.get("timeout")),
                    "enabled": enabled}
        except HelperError as exc:
            raise HelperError("Task #%d: %s" % (index + 1, exc), code=exc.code)
        task_id = raw.get("id")
        if isinstance(task_id, int) and not isinstance(task_id, bool) and task_id in previous_ids \
                and all(task_id != other.get("id") for other in tasks):
            task["id"] = task_id
        else:
            task["id"] = None
        tasks.append(task)
    used = {task["id"] for task in tasks if task["id"]} | previous_ids
    for task in tasks:
        if not task["id"]:
            task["id"] = next(number for number in range(1, SCHEDULE_ID_MAX + 1) if number not in used)
            used.add(task["id"])
    return [{key: task[key] for key in ("id", "name", "command", "schedule", "timeout", "enabled")} for task in tasks]


def render_schedule_service(state, task):
    domain_id = state["domain_id"]
    lines = [
        "# Managed by the Plesk Runway extension. Manual changes will be overwritten.",
        "[Unit]",
        "Description=Runway: scheduled task %d of application #%d (%s)" % (task["id"], domain_id, sanitize_description(state["domain"])),
        "",
        "[Service]",
        "Type=oneshot",
        "ExecStart=%s _schedule %d %d" % (HELPER_COPY, domain_id, task["id"]),
        "TimeoutStartSec=%d" % (task["timeout"] + SCHEDULE_UNIT_EXTRA),
        "Nice=10",
        "IOSchedulingClass=best-effort",
        "IOSchedulingPriority=7",
    ]
    # Tasks run customer code like builds: the build limits of the application apply.
    return "\n".join(lines + build_limit_lines(state) + [""])


def render_schedule_timer(state, task):
    domain_id = state["domain_id"]
    return "\n".join([
        "# Managed by the Plesk Runway extension. Manual changes will be overwritten.",
        "[Unit]",
        "Description=Runway: timer of scheduled task %d of application #%d" % (task["id"], domain_id),
        "",
        "[Timer]",
        "OnCalendar=%s" % schedule_expression(task["schedule"]),
        "AccuracySec=1s",
        "Persistent=false",
        "Unit=%s" % (UNIT_TASK % (domain_id, task["id"])),
        "",
        "[Install]",
        "WantedBy=timers.target",
        "",
    ])


def schedule_write_units(state, tasks=None):
    """Renders the service of every task and the timer of every enabled task (content only: no
    daemon-reload, enable or removal). Returns (wanted unit names, names whose file changed).
    write_units() calls it, so a re-render (app-apply, reapply-all, isolation, deployments) keeps
    the limits of the task services current."""
    domain_id = state["domain_id"]
    tasks = schedule_tasks(domain_id) if tasks is None else tasks
    wanted, changed = [], []
    for task in tasks:
        service, timer = schedule_units(domain_id, task["id"])
        texts = [(service, render_schedule_service(state, task))]
        if task["enabled"]:
            texts.append((timer, render_schedule_timer(state, task)))
        for name, text in texts:
            wanted.append(name)
            if write_unit_file(os.path.join(UNIT_DIR, name), text):
                changed.append(name)
    return wanted, changed


def schedule_sync_units(state, tasks=None):
    """Brings the task units of an application in line with its configuration: renders them,
    stops and deletes the units of removed tasks and the timers of disabled ones, reloads systemd
    and enables + (re)starts every timer that is new, changed or not active."""
    domain_id = state["domain_id"]
    tasks = schedule_tasks(domain_id) if tasks is None else tasks
    wanted, changed = schedule_write_units(state, tasks)
    stale = [name for name in schedule_unit_files(domain_id) if name not in wanted]
    stale_timers = [name for name in stale if name.endswith(".timer")]
    stale_services = [name for name in stale if name.endswith(".service")]
    if stale_timers:
        systemctl("disable", "--now", *stale_timers, timeout=60)
    if stale_services:
        systemctl("stop", *stale_services, timeout=120)
    for name in stale:
        remove_quietly(os.path.join(UNIT_DIR, name))
    timers = [schedule_units(domain_id, task["id"])[1] for task in tasks if task["enabled"]]
    pending = [timer for timer in timers if timer in changed or not unit_enabled(timer) or not unit_is_active(timer)]
    if changed or stale or pending:
        systemctl("daemon-reload", check=True)
    for timer in pending:
        systemctl("enable", timer, check=True)
        # A restart re-reads OnCalendar of a timer that was already active.
        systemctl("restart", timer, check=True)
    if stale:
        systemctl("reset-failed", *stale)


def schedule_store(domain_id, tasks):
    if tasks:
        ensure_dir(SCHEDULES_CONFIG_DIR, 0o700)
        write_json(schedule_config_path(domain_id), {"tasks": tasks})
    else:
        remove_quietly(schedule_config_path(domain_id))


def schedule_prune_state(domain_id, tasks):
    """Removes the run records, outputs and requests of tasks that no longer exist."""
    path = schedule_state_dir(domain_id)
    if not tasks:
        if os.path.isdir(path) and not os.path.islink(path):
            shutil.rmtree(path, ignore_errors=True)
        return
    keep = {str(task["id"]) for task in tasks}
    for name in _listdir(path):
        if name.split(".", 1)[0] not in keep:
            remove_quietly(os.path.join(path, name))


def schedule_remove_metadata(domain_id):
    """App removal: the root-only configuration and run state (unit files go with the app units)."""
    remove_quietly(schedule_config_path(domain_id))
    path = schedule_state_dir(domain_id)
    if os.path.isdir(path) and not os.path.islink(path):
        shutil.rmtree(path, ignore_errors=True)


def schedule_remove_orphans():
    """reapply-all: the task units and configuration of applications without a state (a failed
    removal, a state deleted by hand). Returns the domain ids that were cleaned up."""
    ids = set()
    for name in _listdir(UNIT_DIR):
        match = RE_TASK_UNIT.match(name)
        if match:
            ids.add(int(match.group(1)))
    for name in _listdir(SCHEDULES_CONFIG_DIR):
        if re.match(r"^\d+\.json$", name):
            ids.add(int(name[:-5]))
    removed = []
    for domain_id in sorted(ids):
        if domain_id < 1 or os.path.exists(app_state_path(domain_id)):
            continue
        units = schedule_unit_files(domain_id)
        if units:
            systemctl("disable", "--now", *units, timeout=120)
            for name in units:
                remove_quietly(os.path.join(UNIT_DIR, name))
            systemctl("daemon-reload")
            systemctl("reset-failed", *units)
        schedule_remove_metadata(domain_id)
        removed.append(domain_id)
    return removed


def schedule_record(domain_id, task_id):
    record = read_json("%s/%d.json" % (schedule_state_dir(domain_id), task_id))
    return record if isinstance(record, dict) else None


def schedule_summary(domain_id, tasks=None):
    tasks = schedule_tasks(domain_id) if tasks is None else tasks
    services = [schedule_units(domain_id, task["id"])[0] for task in tasks]
    timers = [schedule_units(domain_id, task["id"])[1] for task in tasks]
    info = unit_show(services + timers, ["ActiveState", "NextElapseUSecRealtime"]) if tasks else {}
    return {
        "schedules": tasks,
        "runs": [schedule_record(domain_id, task["id"]) for task in tasks],
        "running": [(info.get(service) or {}).get("ActiveState") in ("activating", "active", "deactivating") for service in services],
        "next": [systemd_time_iso((info.get(timer) or {}).get("NextElapseUSecRealtime")) if task["enabled"] else None
                 for task, timer in zip(tasks, timers)],
        "limit": SCHEDULE_MAX,
    }


def _schedule_task_at(domain_id, payload):
    """The stored task a run or output request names: its position, and its id when the panel
    sends it (a list that changed meanwhile must not run another task)."""
    tasks = schedule_tasks(domain_id)
    if not tasks:
        raise HelperError("This application has no scheduled tasks")
    index = v_int(payload.get("index"), 0, len(tasks) - 1, "index")
    task = tasks[index]
    if payload.get("id") is not None and payload.get("id") != task["id"]:
        raise HelperError("The scheduled tasks were changed meanwhile. Reload the page and try again.")
    return task


def cmd_schedules(payload):
    payload = payload or {}
    domain_id = v_domain_id(payload.get("domain_id"))
    action = payload.get("action", "status")
    if action == "check":
        # The panel's pre-check of a save: one result per expression, nothing is stored.
        values = payload.get("schedules")
        if not isinstance(values, list) or len(values) > SCHEDULE_MAX:
            raise HelperError("At most %d scheduled tasks are allowed" % SCHEDULE_MAX, code="schedule_count")
        results = []
        for value in values:
            try:
                results.append({"ok": True, "next": schedule_check(value)[1]})
            except HelperError as exc:
                results.append({"ok": False, "code": exc.code or "schedule_invalid", "error": str(exc)})
        return {"results": results}
    state, _pw = load_app_state(domain_id)
    if action == "status":
        return schedule_summary(domain_id)
    if action == "save":
        lock = deploy_lock(domain_id, "A deployment is running for this application. Wait until it finishes, then save again.")
        try:
            state, _pw = load_app_state(domain_id)
            tasks = schedule_validate(payload.get("schedules"), schedule_tasks(domain_id))
            schedule_store(domain_id, tasks)
            schedule_sync_units(state, tasks)
            schedule_prune_state(domain_id, tasks)
        finally:
            lock.release()
        return schedule_summary(domain_id, tasks)
    if action == "run":
        task = _schedule_task_at(domain_id, payload)
        service = schedule_units(domain_id, task["id"])[0]
        if not os.path.exists(os.path.join(UNIT_DIR, service)):
            raise HelperError("The task has no service yet. Save the scheduled tasks again.")
        if unit_is_active(service):
            raise HelperError("This task is already running", code="schedule_running")
        path = schedule_state_dir(domain_id)
        ensure_dir(SCHEDULES_STATE_DIR, 0o700)
        ensure_dir(path, 0o700)
        request = "%s/%d.request" % (path, task["id"])
        write_json(request, {"actor": ops_actor(payload.get("actor")), "requested_epoch": time.time()})
        systemctl("reset-failed", service)
        proc = systemctl("start", "--no-block", service)
        if proc.returncode != 0:
            remove_quietly(request)
            raise HelperError("Could not start the task: %s" % (proc.stderr or proc.stdout).strip()[-500:])
        return dict(schedule_summary(domain_id), started=task["id"])
    if action == "output":
        task = _schedule_task_at(domain_id, payload)
        try:
            with open("%s/%d.log" % (schedule_state_dir(domain_id), task["id"]), "rb") as fh:
                output = fh.read(SCHEDULE_OUTPUT_CAP + SCHEDULE_OUTPUT_MARGIN).decode("utf-8", "replace")
        except OSError:
            output = ""
        return {"id": task["id"], "output": output, "run": schedule_record(domain_id, task["id"])}
    raise HelperError("Unknown scheduled task action")


def schedule_skip_reason(state, domain_id):
    if not state.get("enabled"):
        return "disabled"
    if state.get("suspended"):
        return "suspended"
    if state.get("stopped") or state.get("tampered"):
        return "stopped"
    if unit_is_active(UNIT_DEPLOY % domain_id):
        return "deployment"
    return None


def schedule_execute(state, pw, task):
    """Runs a task like app-task, in the live instance's execution directory (a release, the
    live zero-downtime slot): (exit code, redacted output tail, timed out, truncated, duration)."""
    exec_state = ops_execution_state(live_view(state))
    argv, env = task_command(state, pw, exec_state, task["command"])
    exit_code, raw, timed_out, truncated, duration = _run_bounded_task(
        argv, env, task["timeout"], exec_state["app_dir"], pw,
        cap=SCHEDULE_OUTPUT_CAP + SCHEDULE_OUTPUT_MARGIN, keep_tail=True)
    output = _redact_task_secrets(raw, dict(state.get("env") or {}))
    encoded = output.encode("utf-8")
    if len(encoded) > SCHEDULE_OUTPUT_CAP:
        output = encoded[-SCHEDULE_OUTPUT_CAP:].decode("utf-8", "ignore")
        truncated = True
    return exit_code, output, timed_out, truncated, duration


def _schedule_take_request(domain_id, task_id):
    """The actor of a pending "Run now" request (consumed), or None for a timer run."""
    path = "%s/%d.request" % (schedule_state_dir(domain_id), task_id)
    request = read_json(path)
    remove_quietly(path)
    if not isinstance(request, dict):
        return None
    try:
        age = time.time() - float(request.get("requested_epoch") or 0)
    except (TypeError, ValueError):
        return None
    if not 0 <= age <= SCHEDULE_REQUEST_MAX_AGE:
        return None
    return ops_actor(request.get("actor"))


def internal_schedule(domain_id, task_id):
    """runway-task-<id>-<n>.service: one run of a scheduled task. A run of a disabled, suspended
    or stopped application (or during a deployment) is recorded as skipped; a failed one (exit
    code other than 0, timeout, a command that could not start) sends schedule_failed."""
    lock = FileLock("schedule-%d-%d" % (domain_id, task_id))
    if not lock.acquire(blocking=False):
        return
    try:
        actor = _schedule_take_request(domain_id, task_id)
        task = next((item for item in schedule_tasks(domain_id) if item["id"] == task_id), None)
        if task is None:
            return
        try:
            state, pw = load_app_state(domain_id)
        except HelperError:
            return  # removed meanwhile: app removal deletes the units
        started = time.time()
        record = {"id": task_id, "name": task["name"], "trigger": "manual" if actor else "timer", "actor": actor,
                  "started_at": now_iso(), "finished_at": None, "duration_seconds": 0, "exit_code": None,
                  "timed_out": False, "truncated": False, "skipped": None, "error": None, "ok": False}
        output = None
        reason = schedule_skip_reason(state, domain_id)
        if reason:
            record.update(skipped=reason, finished_at=now_iso())
        else:
            try:
                exit_code, output, timed_out, truncated, duration = schedule_execute(state, pw, task)
                record.update(exit_code=exit_code, timed_out=timed_out, truncated=truncated, duration_seconds=duration,
                              ok=exit_code == 0 and not timed_out)
            except HelperError as exc:
                record.update(exit_code=-1, error=_redact_task_secrets(str(exc), dict(state.get("env") or {}))[:1000],
                              duration_seconds=round(time.time() - started, 2))
                output = ""
            record["finished_at"] = now_iso()
        path = schedule_state_dir(domain_id)
        ensure_dir(SCHEDULES_STATE_DIR, 0o700)
        ensure_dir(path, 0o700)
        if output is not None:
            write_file_atomic("%s/%d.log" % (path, task_id), output, 0o600)
        write_json("%s/%d.json" % (path, task_id), record)
        if record["skipped"]:
            print("runway: scheduled task %d of #%d skipped (%s)" % (task_id, domain_id, record["skipped"]))
            return
        print("runway: scheduled task %d of #%d finished: exit code %s after %s s%s" % (
            task_id, domain_id, record["exit_code"], record["duration_seconds"], " (timed out)" if record["timed_out"] else ""))
        if not record["ok"]:
            ops_event(state, "schedule_failed", {"task": task["name"], "exit_code": record["exit_code"],
                                                 "timed_out": record["timed_out"],
                                                 "duration_seconds": record["duration_seconds"]})
    finally:
        lock.release()
