# Copyright 2026 Taiizor. Licensed under the MIT License.

# Webhook notifications. ops_event (history.py) stores an event in a root-only outbox and starts a
# transient unit (runway-notify-<event id>) that delivers it with bounded retries, so a slow or
# failing endpoint never delays application control, deployments or the health watch.

OPS_NOTIFY_SCHEMA = 1
OPS_NOTIFY_BODY_LIMIT = 8192
OPS_NOTIFY_HTTP_TIMEOUT = 5
OPS_NOTIFY_CHILD_TIMEOUT = 10
# Seconds to wait before the second and the third (last) attempt; Retry-After may extend a wait.
OPS_NOTIFY_RETRY_DELAYS = (5, 30)
OPS_NOTIFY_MAX_RETRY_AFTER = 120
OPS_NOTIFY_RETRY_STATUS = (408, 425, 429, 500, 502, 503, 504)
# A repeated event of these kinds is sent at most once per OPS_NOTIFY_THROTTLE seconds.
OPS_NOTIFY_THROTTLE = 600
OPS_NOTIFY_THROTTLED = ("health_paused", "app_crashed:restarted", "schedule_failed")
OPS_NOTIFY_OUTBOX_MAX_AGE = 3600
# Server-wide notifications run as this unprivileged account: the administrator's endpoint and
# secret never reach a customer's process, and no request is sent as root.
OPS_NOTIFY_ACCOUNT = "nobody"
UNIT_NOTIFY = "runway-notify-%s.service"
OPS_SERVER_KEYS = ("notifications", "notification_format", "notification_url", "notification_secret",
                   "notification_events")

OPS_EVENT_TITLES = {
    "test": "Webhook test",
    "deploy_started": "Deployment started",
    "deploy_succeeded": "Deployment succeeded",
    "deploy_failed": "Deployment failed",
    "rollback_started": "Rollback started",
    "rollback_succeeded": "Rollback succeeded",
    "rollback_failed": "Rollback failed",
    "health_restart": "Health watch restarted the application",
    "health_paused": "Health watch paused restarts",
    "health_recovered": "Application is healthy again",
    "app_start": "Application started",
    "app_restart": "Application restarted",
    "app_stop": "Application stopped",
    "app_crashed": "Application crashed and was restarted",
    "app_failed": "Application crashed and systemd stopped restarting it",
    "app_tampered": "Application stopped: its socket path was tampered with",
    "recovery_restored": "Recovery settings restored",
    "app_task": "One-off command executed",
    "memory_high": "Memory use is close to the limit",
    "cpu_high": "CPU use is at the limit",
    "disk_low": "Server disk space is low",
    "schedule_failed": "Scheduled task failed",
}
OPS_EVENT_SEVERITY = {
    "deploy_failed": "danger", "rollback_failed": "danger", "health_paused": "danger", "app_crashed": "danger",
    "app_failed": "danger", "app_tampered": "danger", "disk_low": "danger", "schedule_failed": "danger", "health_restart": "warning",
    "memory_high": "warning", "cpu_high": "warning", "deploy_succeeded": "success", "rollback_succeeded": "success",
    "health_recovered": "success", "app_start": "success", "app_restart": "success",
}
OPS_DETAIL_LABELS = {
    "message": "Message", "deployment": "Deployment", "mode": "Mode", "actor": "By",
    "duration_seconds": "Duration", "restarts_last_hour": "Restarts in the last hour", "restarts": "Restarts",
    "result": "Result", "state": "State", "action": "Action", "reason": "Reason", "exit_code": "Exit code",
    "timed_out": "Timed out", "environment_restored": "Environment restored", "used_mb": "Memory used",
    "limit_mb": "Memory limit", "percent": "Share of the limit", "cpu_percent": "CPU use",
    "limit_percent": "CPU limit", "path": "Filesystem", "free_mb": "Free space", "total_mb": "Size",
    "free_percent": "Free", "task": "Task",
}
_OPS_SEVERITY_COLORS = {"danger": 0xEF4444, "warning": 0xF59E0B, "success": 0x10B981, "info": 0x3B82F6}
_OPS_SEVERITY_TEAMS = {"danger": "Attention", "warning": "Warning", "success": "Good", "info": "Accent"}
_OPS_SEVERITY_EMOJI = {"danger": ":red_circle:", "warning": ":large_orange_circle:", "success": ":large_green_circle:",
                       "info": ":large_blue_circle:"}
_OPS_SEVERITY_NTFY = {"danger": ("high", "rotating_light"), "warning": ("default", "warning"),
                      "success": ("default", "white_check_mark"), "info": ("default", "information_source")}


class _OpsNoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def ops_server_name():
    try:
        return RE_CTRL_ANY.sub("", socket.gethostname())[:253]
    except OSError:
        return ""


def _ops_title_key(name, detail):
    if name.startswith("deploy_") and detail.get("mode") == "rollback":
        return "rollback_" + name[len("deploy_"):]
    if name == "app_start" and detail.get("action") == "restart":
        return "app_restart"
    if name == "app_crashed" and detail.get("state") == "failed":
        return "app_failed"
    return name


def _ops_detail_lines(detail):
    lines = []
    for key, value in detail.items():
        if value is None or value == "" or value == [] or value == {}:
            continue
        if isinstance(value, bool):
            text = "yes" if value else "no"
        elif key == "duration_seconds" and isinstance(value, (int, float)):
            text = "%s s" % round(value, 1)
        elif str(key).endswith("_mb") and isinstance(value, (int, float)):
            text = "%s MiB" % value
        elif str(key).endswith("percent") and isinstance(value, (int, float)):
            text = "%s %%" % value
        elif isinstance(value, (dict, list)):
            text = json.dumps(value, ensure_ascii=False, sort_keys=True)
        else:
            text = str(value)
        label = OPS_DETAIL_LABELS.get(key) or str(key).replace("_", " ").capitalize()
        lines.append((RE_CTRL_ANY.sub(" ", label)[:60], RE_CTRL_ANY.sub(" ", text)[:300]))
        if len(lines) >= 12:
            break
    return lines


def ops_notification_view(event):
    """English title, severity, context and detail lines of an event, shared by every format."""
    name = str(event.get("event") or "event")
    detail = event.get("detail") if isinstance(event.get("detail"), dict) else {}
    key = _ops_title_key(name, detail)
    context = [(label, str(event.get(field) or "")) for label, field in
               (("Domain", "domain"), ("Server", "server"), ("Time", "time")) if event.get(field)]
    return {"name": name, "title": OPS_EVENT_TITLES.get(key) or name.replace("_", " ").capitalize(),
            "severity": OPS_EVENT_SEVERITY.get(key, "info"), "detail": detail,
            "context": [(label, RE_CTRL_ANY.sub(" ", value)[:253]) for label, value in context],
            "lines": _ops_detail_lines(detail)}


def _ops_slack_text(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _ops_discord_text(text):
    return re.sub(r"([\\*_~`|>\[\]])", r"\\\1", text)


def _ops_chat_text(text):
    # Google Chat reads <...> as links and mentions.
    return text.replace("<", "\u2039").replace(">", "\u203a")


def _ops_notification_request(options, event):
    """(body, content type, extra headers) of an event in the selected payload format."""
    fmt = options.get("notification_format") or "generic"
    view = ops_notification_view(event)
    title, severity, lines, context = view["title"], view["severity"], view["lines"], view["context"]
    domain = str(event.get("domain") or "")
    summary = "[Runway] %s: %s" % (domain, title) if domain else "[Runway] %s" % title
    if fmt == "slack":
        head = "%s *%s*" % (_OPS_SEVERITY_EMOJI[severity], _ops_slack_text(title))
        if domain:
            head += "\n%s" % _ops_slack_text(domain)
        blocks = [{"type": "section", "text": {"type": "mrkdwn", "text": head}}]
        if lines:
            blocks.append({"type": "section", "fields": [
                {"type": "mrkdwn", "text": "*%s*\n%s" % (_ops_slack_text(label), _ops_slack_text(value))}
                for label, value in lines[:10]]})
        footer = " · ".join(_ops_slack_text(value) for label, value in context if label != "Domain")
        if footer:
            blocks.append({"type": "context", "elements": [{"type": "mrkdwn", "text": "Runway · " + footer}]})
        payload = {"text": summary, "blocks": blocks}
    elif fmt == "discord":
        embed = {"title": title[:256], "color": _OPS_SEVERITY_COLORS[severity],
                 "fields": [{"name": label, "value": _ops_discord_text(value) or "-", "inline": len(value) <= 40}
                            for label, value in lines[:20]],
                 "footer": {"text": " · ".join(["Runway"] + [value for label, value in context if label == "Server"])}}
        if domain:
            embed["description"] = "**%s**" % _ops_discord_text(domain)
        if event.get("time"):
            embed["timestamp"] = str(event["time"])
        # Never ping anybody, whatever the values contain.
        payload = {"embeds": [embed], "allowed_mentions": {"parse": []}}
    elif fmt == "telegram":
        parts = ["<b>%s</b>" % html.escape(title)]
        parts += ["%s: <b>%s</b>" % (html.escape(label), html.escape(value)) if label == "Domain"
                  else "%s: %s" % (html.escape(label), html.escape(value)) for label, value in context]
        if lines:
            parts.append("")
            parts += ["%s: <code>%s</code>" % (html.escape(label), html.escape(value)) for label, value in lines]
        payload = {"text": "\n".join(parts), "parse_mode": "HTML", "disable_web_page_preview": True}
    elif fmt == "teams":
        body = [{"type": "TextBlock", "text": title, "weight": "Bolder", "size": "Medium", "wrap": True,
                 "color": _OPS_SEVERITY_TEAMS[severity]}]
        facts = [{"title": label, "value": value} for label, value in context + lines]
        if facts:
            body.append({"type": "FactSet", "facts": facts})
        payload = {"type": "message", "attachments": [{
            "contentType": "application/vnd.microsoft.card.adaptive", "contentUrl": None,
            "content": {"$schema": "http://adaptivecards.io/schemas/adaptive-card.json", "type": "AdaptiveCard",
                        "version": "1.4", "body": body}}]}
    elif fmt == "google_chat":
        parts = ["*%s*" % _ops_chat_text(title)]
        parts += ["%s: %s" % (label, _ops_chat_text(value)) for label, value in context + lines]
        payload = {"text": "\n".join(parts)}
    elif fmt == "ntfy":
        # ntfy publishes the plain body to the topic of the URL; the title and the priority are headers.
        priority, tag = _OPS_SEVERITY_NTFY[severity]
        text = "\n".join("%s: %s" % (label, value) for label, value in context + lines) or title
        return text.encode("utf-8"), "text/plain; charset=utf-8", {
            "Title": "Runway: " + title, "Priority": priority, "Tags": tag}
    else:
        payload = {key: value for key, value in (
            ("schema", OPS_NOTIFY_SCHEMA), ("id", event.get("id")), ("event", view["name"]), ("title", title),
            ("severity", severity), ("time", event.get("time")), ("domain", event.get("domain")),
            ("server", event.get("server")), ("detail", view["detail"])) if value is not None}
    body = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return body, "application/json", {}


def _ops_retry_after(headers):
    value = (headers.get("Retry-After") if headers is not None else None) or ""
    value = value.strip()
    if re.fullmatch(r"[0-9]{1,6}(\.[0-9]+)?", value):
        return min(float(value), float(OPS_NOTIFY_MAX_RETRY_AFTER))
    return None


def _ops_safe_reason(exc, url):
    """A short failure reason without any part of the (credential-bearing) URL."""
    text = str(getattr(exc, "reason", None) or exc)
    parts = urllib.parse.urlsplit(url)
    for secret in (url, parts.netloc + parts.path, parts.path, parts.query):
        if secret and secret != "/":
            text = text.replace(secret, "[redacted]")
    return RE_CTRL_ANY.sub(" ", "%s: %s" % (type(exc).__name__, text))[:200]


def _user_send_notification(options, event):
    """One delivery attempt (runs as the sending account). Returns the outcome instead of raising,
    so the caller can decide about a retry: state, HTTP status, error class and Retry-After."""
    url = options["notification_url"]
    try:
        check_fetch_url(url, False, resolve=False)
        body, content_type, extra = _ops_notification_request(options, event)
        if len(body) > OPS_NOTIFY_BODY_LIMIT:
            raise HelperError("Notification payload is too large")
        headers = {"Content-Type": content_type, "User-Agent": USER_AGENT,
                   "X-Runway-Event": str(event.get("event") or "event")}
        if event.get("id"):
            headers["X-Runway-Delivery"] = str(event["id"])
        headers.update(extra)
        if options.get("notification_secret"):
            headers["X-Runway-Signature"] = "sha256=" + hmac.new(options["notification_secret"].encode("utf-8"), body,
                                                               hashlib.sha256).hexdigest()
        # No ambient proxies, redirects or repeat DNS lookup after public-address validation.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _PinnedHTTPSHandler(False), _OpsNoRedirect())
        request = urllib.request.Request(url, data=body, headers=headers, method="POST")
        with opener.open(request, timeout=OPS_NOTIFY_HTTP_TIMEOUT) as response:
            code = response.getcode()
    except urllib.error.HTTPError as exc:
        result = {"state": "failed", "status": exc.code, "error": "HTTPError", "retry_after": _ops_retry_after(exc.headers)}
        try:
            exc.close()
        except Exception:  # noqa: BLE001 - the response body is not needed
            pass
        return result
    except HelperError as exc:
        # Invalid settings, a non-public address or an oversized payload: a retry cannot help.
        return {"state": "failed", "status": None, "error": "HelperError", "reason": str(exc)[:200], "final": True}
    except Exception as exc:  # noqa: BLE001 - network failures are reported, never raised
        return {"state": "failed", "status": None, "error": type(exc).__name__, "reason": _ops_safe_reason(exc, url)}
    if 200 <= code < 300:
        return {"state": "succeeded", "status": code}
    return {"state": "failed", "status": code, "error": "HTTPStatus"}


def _ops_retryable(result):
    if result.get("state") == "succeeded" or result.get("final"):
        return False
    status = result.get("status")
    return status is None or status in OPS_NOTIFY_RETRY_STATUS


def ops_test_result(result):
    """Panel test: a single attempt; a failure becomes an error the panel shows."""
    if not isinstance(result, dict):
        raise HelperError("Delivery failed")
    if result.get("state") != "succeeded":
        if result.get("status"):
            raise HelperError("HTTP %d" % result["status"])
        raise HelperError(result.get("reason") or result.get("error") or "Delivery failed")
    return {"ok": True, "result": {"state": "succeeded", "status": result.get("status")}}


# --- queue and delivery --------------------------------------------------------------------------

def ops_outbox_dir():
    return OPS_DATA_DIR + "/outbox"


def ops_notify_account():
    return pwd.getpwnam(OPS_NOTIFY_ACCOUNT)


def ops_notify_throttled(domain_id, event, detail):
    """True when the same kind of event was already sent within OPS_NOTIFY_THROTTLE seconds."""
    state = detail.get("state") if isinstance(detail, dict) else None
    key = event + (":" + state if isinstance(state, str) and state else "")
    if key not in OPS_NOTIFY_THROTTLED:
        return False
    path = ops_dir(domain_id) + "/throttle.json"
    ensure_dir(ops_dir(domain_id), 0o700)
    with FileLock("notify-%d" % domain_id):
        data = read_json(path, {}) or {}
        now = time.time()
        try:
            last = float(data.get(key) or 0)
        except (TypeError, ValueError):
            last = 0.0
        if 0 <= now - last < OPS_NOTIFY_THROTTLE:
            return True
        data[key] = now
        write_json(path, data)
    return False


def _ops_prune_outbox(directory):
    """Removes events whose delivery unit was killed or never started."""
    now = time.time()
    for name in _listdir(directory):
        path = os.path.join(directory, name)
        try:
            if now - os.lstat(path).st_mtime > OPS_NOTIFY_OUTBOX_MAX_AGE:
                remove_quietly(path)
        except OSError:
            pass


def _ops_start_delivery(event_id):
    try:
        ensure_helper_copy()
        proc = run(["systemd-run", "--unit=" + UNIT_NOTIFY[:-len(".service")] % event_id, "--collect", "--quiet",
                    "--description=Runway: webhook notification", "--property=RuntimeMaxSec=900",
                    "--property=Nice=5", HELPER_COPY, "_notify", event_id], timeout=30)
        return proc.returncode == 0
    except Exception:  # noqa: BLE001 - no systemd (tests, containers): deliver inline instead
        return False


def ops_queue_notification(state, data, targets):
    """Root: stores the event for its delivery unit; without one, a single inline attempt. A server
    event (state None) has no domain and no subscription user: it can only go to the server target."""
    if state is None and list(targets) != ["server"]:
        raise HelperError("A server event can only be sent to the server-wide webhook")
    directory = ops_outbox_dir()
    ensure_dir(OPS_DATA_DIR, 0o700)
    ensure_dir(directory, 0o700)
    _ops_prune_outbox(directory)
    event_id = ops_valid_release(data["id"])
    job = {"id": event_id, "event": dict(data, server=ops_server_name()), "targets": list(targets),
           "queued_epoch": time.time()}
    if state is not None:
        job.update(domain_id=state["domain_id"], sysuser=state["sysuser"])
    write_json(os.path.join(directory, event_id + ".json"), job)
    if not _ops_start_delivery(event_id):
        ops_deliver(event_id, retries=False)


def _ops_target(job, target):
    """(options, account, record path) of a delivery target, or None when it is off by now."""
    if target == "domain":
        domain_id = v_domain_id(job.get("domain_id"))
        options = ops_options(domain_id)
        path = ops_dir(domain_id) + "/notification.json"
    elif target == "server":
        options = ops_server_options()
        path = OPS_DATA_DIR + "/server-notification.json"
    else:
        return None
    if not options["notifications"] or not options["notification_url"]:
        return None
    return options, path


def _ops_deliver_target(job, target, retries):
    selected = _ops_target(job, target)
    if selected is None:
        return None
    options, path = selected
    event = job["event"]
    delays = OPS_NOTIFY_RETRY_DELAYS if retries else ()
    attempt = 0
    while True:
        attempt += 1
        try:
            account = v_sysuser(job.get("sysuser")) if target == "domain" else ops_notify_account()
            result = call_as_user(account, _user_send_notification, options, event, timeout=OPS_NOTIFY_CHILD_TIMEOUT)
            if not isinstance(result, dict):
                result = {"state": "failed", "status": None, "error": "InvalidResult"}
        except Exception as exc:  # noqa: BLE001 - errors can contain credential-bearing URLs: class only
            result = {"state": "failed", "status": None, "error": type(exc).__name__}
        if attempt > len(delays) or not _ops_retryable(result):
            break
        delay = float(delays[attempt - 1])
        if result.get("retry_after"):
            delay = max(delay, min(float(result["retry_after"]), float(OPS_NOTIFY_MAX_RETRY_AFTER)))
        time.sleep(delay)
    record = {"state": result.get("state"), "status": result.get("status"), "error": result.get("error"),
              "attempts": attempt, "event": event.get("event"), "time": now_iso(), "epoch": time.time()}
    if target == "server":
        record["domain"] = event.get("domain")
    ensure_dir(os.path.dirname(path), 0o700)
    write_json(path, record)
    return record


def ops_deliver(event_id, retries=True):
    """runway-notify-<id> (`_notify <id>`): delivers a queued event to each of its targets."""
    path = os.path.join(ops_outbox_dir(), ops_valid_release(event_id) + ".json")
    job = read_json(path, None)
    try:
        if isinstance(job, dict) and isinstance(job.get("event"), dict):
            for target in job.get("targets") or []:
                try:
                    _ops_deliver_target(job, target, retries)
                except Exception:  # noqa: BLE001 - one target must not stop the other
                    pass
    finally:
        remove_quietly(path)


# --- crash detection (metrics timer) --------------------------------------------------------------

def ops_wants_events(domain_id):
    options = ops_options(domain_id)
    return bool(options["history"] or options["notifications"] or ops_server_options()["notifications"])


def ops_watch_crash(state, shown):
    """Called every minute by the metrics timer with the unit properties it read: reports automatic
    restarts after a crash (NRestarts grew) and a unit that systemd gave up restarting (failed)."""
    domain_id = int(state["domain_id"])
    if not ops_wants_events(domain_id):
        return
    infos = [shown.get(unit) or {} for unit in metric_app_units(domain_id, state)]
    restarts = sum(int(info.get("NRestarts")) for info in infos if (info.get("NRestarts") or "").isdigit())
    failed = any(info.get("ActiveState") == "failed" for info in infos)
    result = next((info.get("Result") for info in infos if info.get("Result") not in (None, "", "success")), "")
    path = ops_dir(domain_id) + "/crash.json"
    previous = read_json(path, {}) or {}
    current = {"restarts": restarts, "failed": failed}
    expected_down = state.get("stopped") or not state.get("enabled") or state.get("suspended") or state.get("tampered")
    if not expected_down and isinstance(previous.get("restarts"), int):
        if failed and not previous.get("failed"):
            ops_event(state, "app_crashed", {"state": "failed", "result": result,
                                             "restarts": max(0, restarts - previous["restarts"])})
        elif restarts > previous["restarts"]:
            ops_event(state, "app_crashed", {"state": "restarted", "result": result,
                                             "restarts": restarts - previous["restarts"]})
    if current != {key: previous.get(key) for key in current}:
        ensure_dir(ops_dir(domain_id), 0o700)
        write_json(path, current)


# --- resource alerts (metrics timer) --------------------------------------------------------------

# memory_high / cpu_high: sent once when an application with a limit stays at or above its threshold
# (percent of the limit) for OPS_ALERT_SAMPLES consecutive samples (one a minute); a sample below
# OPS_ALERT_REARM percent re-arms it.
OPS_ALERT_SAMPLES = 5
OPS_ALERT_THRESHOLDS = {"memory_high": 90.0, "cpu_high": 95.0}
OPS_ALERT_REARM = 80.0
# disk_low (server-wide webhook only): less than 10 % or 2 GiB free on the subscriptions'
# filesystem; repeated at most every six hours while low, re-armed above 15 % and 3 GiB.
OPS_DISK_PATH = "/var/www/vhosts"
OPS_DISK_LOW = (10.0, 2 * 1024 ** 3)
OPS_DISK_OK = (15.0, 3 * 1024 ** 3)
OPS_DISK_REPEAT = 6 * 3600


def _ops_alert_step(entry, percent, threshold):
    """(entry, fire) after one sample: counts consecutive samples at or above the threshold, fires
    once at OPS_ALERT_SAMPLES and stays quiet until a sample below OPS_ALERT_REARM re-arms it."""
    entry = entry if isinstance(entry, dict) else {}
    count = entry.get("count") if isinstance(entry.get("count"), int) else 0
    fired = entry.get("fired") is True
    if percent >= threshold:
        count = min(count + 1, OPS_ALERT_SAMPLES)
        fire = count >= OPS_ALERT_SAMPLES and not fired
        return {"count": count, "fired": fired or fire}, fire
    return {"count": 0, "fired": fired and percent >= OPS_ALERT_REARM}, False


def ops_watch_resources(state, shown, sample):
    """Called every minute by the metrics timer with the unit properties it read and the sample it
    recorded (memory_used_bytes: MemoryCurrent minus reclaimable file cache, cpu_percent: one CPU =
    100; both summed over the running units): memory_high and cpu_high of an application with an
    effective MemoryMax / CPUQuota (isolation_limits: the values its unit files get). The limit
    counts once per running unit (both zero-downtime slots during a switch). Pending counters are
    kept in ops_dir/alerts.json, which is removed when nothing is pending."""
    domain_id = int(state["domain_id"])
    if not isinstance(sample, dict) or not ops_wants_events(domain_id):
        return
    path = ops_dir(domain_id) + "/alerts.json"
    previous = read_json(path, None)
    previous = previous if isinstance(previous, dict) else {}
    timestamp = sample.get("timestamp")
    if isinstance(timestamp, int) and isinstance(previous.get("timestamp"), int) and timestamp <= previous["timestamp"]:
        return  # a reused measurement (two runs within METRICS_MIN_INTERVAL) counts once
    running = sum(1 for unit in metric_app_units(domain_id, state)
                  if (shown.get(unit) or {}).get("ActiveState") == "active")
    expected_down = state.get("stopped") or not state.get("enabled") or state.get("suspended") or state.get("tampered")
    current = {}
    events = []
    if running and not expected_down:
        limits = isolation_limits(state)
        memory_mb = int(limits.get("memory_mb") or 0) * running
        cpu_limit = int(limits.get("cpu_percent") or 0) * running
        if memory_mb > 0:
            used = sample.get("memory_used_bytes") or 0
            percent = used * 100.0 / (memory_mb * 1048576)
            current["memory_high"], fire = _ops_alert_step(previous.get("memory_high"), percent,
                                                           OPS_ALERT_THRESHOLDS["memory_high"])
            if fire:
                events.append(("memory_high", {"used_mb": int(round(used / 1048576.0)), "limit_mb": memory_mb,
                                               "percent": round(percent, 1)}))
        if cpu_limit > 0:
            cpu = sample.get("cpu_percent") or 0
            percent = cpu * 100.0 / cpu_limit
            current["cpu_high"], fire = _ops_alert_step(previous.get("cpu_high"), percent, OPS_ALERT_THRESHOLDS["cpu_high"])
            if fire:
                events.append(("cpu_high", {"cpu_percent": round(cpu, 1), "limit_percent": cpu_limit}))
    pending = {key: value for key, value in current.items() if value["count"] or value["fired"]}
    if pending != {key: previous[key] for key in OPS_ALERT_THRESHOLDS if key in previous}:
        if pending:
            ensure_dir(ops_dir(domain_id), 0o700)
            write_json(path, dict(pending, timestamp=timestamp))
        else:
            remove_quietly(path)
    for event, detail in events:
        ops_event(state, event, detail)


def ops_server_event(event, detail=None):
    """A server event without a domain (OPS_SERVER_EVENTS), queued for the server-wide webhook only
    and only when it selects the event; no domain history records it. True when it was queued."""
    try:
        options = ops_server_options()
        if event not in OPS_SERVER_EVENTS or not options["notifications"] or not options["notification_url"] \
                or event not in options["notification_events"]:
            return False
        data = {"id": ops_new_id(), "event": event, "time": now_iso(), "domain": "", "detail": detail or {}}
        ops_queue_notification(None, data, ["server"])
        return True
    except Exception:  # noqa: BLE001 - optional notifications never affect the metrics timer
        return False


def ops_disk_usage():
    """(path, bytes available to unprivileged users, size) of the filesystem of the subscriptions."""
    path = OPS_DISK_PATH if os.path.isdir(OPS_DISK_PATH) else STATE_DIR
    stat = os.statvfs(path)
    return path, stat.f_bavail * stat.f_frsize, stat.f_blocks * stat.f_frsize


def ops_watch_disk():
    """Called every minute by the metrics timer: disk_low for the server-wide webhook (nothing is
    read or written unless it selects the event). State: OPS_DATA_DIR/server-alerts.json."""
    options = ops_server_options()
    if not options["notifications"] or not options["notification_url"] \
            or "disk_low" not in options["notification_events"]:
        return
    try:
        path, free, total = ops_disk_usage()
    except OSError:
        return
    if total <= 0:
        return
    percent = free * 100.0 / total
    state_path = OPS_DATA_DIR + "/server-alerts.json"
    stored = read_json(state_path, None)
    stored = stored if isinstance(stored, dict) else {}
    entry = stored.get("disk_low") if isinstance(stored.get("disk_low"), dict) else None
    if percent < OPS_DISK_LOW[0] or free < OPS_DISK_LOW[1]:
        now = time.time()
        last = entry.get("sent_epoch") if entry is not None else None
        if isinstance(last, (int, float)) and 0 <= now - last < OPS_DISK_REPEAT:
            return
        detail = {"path": path, "free_mb": free // 1048576, "total_mb": total // 1048576,
                  "free_percent": round(percent, 1)}
        if ops_server_event("disk_low", detail):
            ensure_dir(OPS_DATA_DIR, 0o700)
            write_json(state_path, dict(stored, disk_low={"sent_epoch": now, "free_percent": round(percent, 1)}))
    elif entry is not None and percent > OPS_DISK_OK[0] and free > OPS_DISK_OK[1]:
        stored.pop("disk_low")
        if stored:
            write_json(state_path, stored)
        else:
            remove_quietly(state_path)


# --- server-wide notifications (administrator) ----------------------------------------------------

def ops_server_config_path():
    return OPS_CONFIG_DIR + "/server.json"


def ops_server_defaults():
    return {"notifications": False, "notification_format": "generic", "notification_url": "", "notification_secret": "",
            "notification_events": ["deploy_failed", "health_paused", "app_crashed", "app_tampered"]}


def ops_server_options():
    result = ops_server_defaults()
    stored = read_json(ops_server_config_path(), {})
    if isinstance(stored, dict):
        result.update({key: value for key, value in stored.items() if key in result})
    return result


def ops_server_validate(values, previous=None):
    if not isinstance(values, dict):
        raise HelperError("Invalid notification settings")
    unknown = set(values) - set(OPS_SERVER_KEYS) - {"clear_notification_secret"}
    if unknown:
        raise HelperError("Unknown notification setting: %s" % sorted(unknown)[0])
    validated = ops_validate(values, dict(ops_defaults(), **(previous or ops_server_defaults())),
                             events=OPS_EVENTS + OPS_SERVER_EVENTS)
    return {key: validated[key] for key in OPS_SERVER_KEYS}


def ops_server_public(options):
    result = dict(options)
    result["notification_secret"] = ""
    result["has_notification_secret"] = bool(options.get("notification_secret"))
    return result


def cmd_server_notifications(payload):
    """Administrator-wide webhook (the panel allows administrators only): the selected events of
    every application, next to each domain's own webhook. Its secret is never returned."""
    payload = payload or {}
    action = payload.get("action", "status")
    options = ops_server_options()
    if action == "status":
        return {"options": ops_server_public(options),
                "last": read_json(OPS_DATA_DIR + "/server-notification.json", None)}
    if action == "save":
        options = ops_server_validate(payload.get("options"), options)
        ensure_dir(OPS_CONFIG_DIR, 0o700)
        write_json(ops_server_config_path(), options)
        return cmd_server_notifications({"action": "status"})
    if action == "test":
        override = payload.get("options")
        if isinstance(override, dict):
            options = ops_server_validate({key: override[key] for key in (
                "notification_url", "notification_format", "notification_secret", "clear_notification_secret"
            ) if key in override}, options)
        if not options.get("notification_url"):
            raise HelperError("Notification URL is not configured")
        event = {"id": ops_new_id(), "event": "test", "time": now_iso(), "domain": "", "server": ops_server_name(),
                 "detail": {"message": "Runway server-wide notification webhook test"}}
        return ops_test_result(call_as_user(ops_notify_account(), _user_send_notification, options, event,
                                            timeout=OPS_NOTIFY_CHILD_TIMEOUT))
    raise HelperError("Unknown notification action")
