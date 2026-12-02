# Copyright 2026 Taiizor. Licensed under the MIT License.

class _OpsNoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _ops_notification_payload(options, event):
    fmt = options.get("notification_format") or "generic"
    name = str(event.get("event") or "event")
    domain = str(event.get("domain") or event.get("domain_id") or "")
    when = str(event.get("time") or "")
    detail = str(event.get("message") or event.get("detail") or "")
    summary = "[Runway] %s on %s" % (name, domain) if domain else "[Runway] %s" % name
    if fmt == "slack":
        lines = ["*Runway*: `%s`" % name]
        if domain:
            lines.append("Domain: *%s*" % domain)
        if when:
            lines.append("Time: %s" % when)
        if detail:
            lines.append(detail)
        return {"text": summary, "blocks": [{"type": "section", "text": {"type": "mrkdwn", "text": "\n".join(lines)}}]}
    if fmt == "discord":
        color = 0xEF4444 if ("fail" in name or "paused" in name) else (0xF59E0B if "restart" in name else 0x10B981)
        fields = [{"name": "Event", "value": name, "inline": True}]
        if domain:
            fields.append({"name": "Domain", "value": domain, "inline": True})
        if when:
            fields.append({"name": "Time", "value": when, "inline": False})
        embed = {"title": summary, "color": color, "fields": fields}
        if detail:
            embed["description"] = detail
        return {"embeds": [embed]}
    if fmt == "telegram":
        parts = ["<b>Runway</b>: <code>%s</code>" % html.escape(name)]
        if domain:
            parts.append("Domain: <b>%s</b>" % html.escape(domain))
        if when:
            parts.append("Time: %s" % html.escape(when))
        if detail:
            parts.append(html.escape(detail))
        return {"text": "\n".join(parts), "parse_mode": "HTML", "disable_web_page_preview": True}
    return event


def _user_send_notification(options, event):
    url = options["notification_url"]
    check_fetch_url(url, False, resolve=False)
    payload = _ops_notification_payload(options, event)
    body = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    if len(body) > 8192:
        raise HelperError("Notification payload is too large")
    headers = {"Content-Type": "application/json", "User-Agent": USER_AGENT, "X-Runway-Event": event["event"]}
    if options["notification_secret"]:
        headers["X-Runway-Signature"] = "sha256=" + hmac.new(options["notification_secret"].encode("utf-8"), body,
                                                           hashlib.sha256).hexdigest()
    # No ambient proxies, redirects or repeat DNS lookup after public-address validation.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _PinnedHTTPSHandler(False), _OpsNoRedirect())
    request = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with opener.open(request, timeout=5) as response:
        code = response.getcode()
        if not 200 <= code < 300:
            raise HelperError("Notification endpoint rejected the event")
    return {"state": "succeeded", "status": code}


def ops_notify(state, options, event):
    # A repeated paused-health event sends at most once every ten minutes.
    path = ops_dir(state["domain_id"]) + "/notification.json"
    previous = read_json(path, {}) or {}
    if event["event"] == "health_paused" and previous.get("event") == "health_paused" \
            and time.time() - float(previous.get("epoch") or 0) < 600:
        return
    try:
        pw = v_sysuser(state["sysuser"])
        result = call_as_user(pw, _user_send_notification, options, event, timeout=10)
    except Exception as exc:
        # HTTP exceptions include credential-bearing URLs; retain only the exception class.
        result = {"state": "failed", "error": type(exc).__name__}
    ensure_dir(ops_dir(state["domain_id"]), 0o700)
    write_json(path, dict(result, event=event["event"], time=now_iso(), epoch=time.time()))
