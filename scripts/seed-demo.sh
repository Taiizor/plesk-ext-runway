#!/bin/bash
# Demo data of Runway for the local Plesk test container (docs/UI-REDESIGN.md section 13.2): fills
# every area of the panel with realistic content, for the UI smoke test (bun run test:ui), the
# screenshots (bun run screenshots), the fixtures of the frontend tests (bun run fixtures) and
# manual checks. Idempotent: every step looks at the current state first and only does what is
# missing, so it can run again at any time (a second run changes nothing).
#
#   bash scripts/seed-demo.sh            # record the state before seeding (once), then seed
#   bash scripts/seed-demo.sh verify     # read-only report of the demo data (exit code 1: incomplete)
#   bash scripts/seed-demo.sh record     # only record the state before seeding
#   bash scripts/unseed-demo.sh          # back to the recorded state, compared item by item
#
# The record ($DEMO_DIR/pre-seed.json, default .cache/demo/, git-ignored) is what unseed-demo.sh
# restores. It is taken once, before the first seed, and only from a container without demo data
# (FORCE=1 records again, for a container whose clean state changed on purpose). A record that
# belongs to another container (record_problem in demo-lib.sh: a container made again since) is
# moved aside and taken again when this container is clean; with demo data the seed stops.
#
# What it creates:
#   - $DOMAIN (site $SITE_ID, the Go application of "scripts/plesk-dev.sh prepare"): health check
#     path "/" with the health watch; the additional processes "queue" (on) and "mailer" (off);
#     optional operations with history, diagnostics, isolated releases and a signed webhook
#     (https://localhost/..., which the helper refuses to contact: nothing leaves the machine and
#     the panel shows a failed delivery); four successful deployments, one failed (a build command
#     with a wrong package path) and a successful one after it; three scheduled tasks (one
#     succeeding, one failing, one disabled), the first two run once.
#   - api.$DOMAIN: a prebuilt binary (a copy of the Go binary), started once and stopped.
#   - worker.$DOMAIN: a PHP worker whose start command fails (state "failed").
#   - fresh.$DOMAIN: a domain without an application (where the "Add application" wizard starts).
#   - Server settings: optional operations defaults with a few values on and the server-wide webhook.
#   - Customer $CUSTOMER: the Runway permission of $DOMAIN.
#
# Environment: CONTAINER (runway-plesk), PANEL (http://localhost:18880), SITE_ID (1), DOMAIN
# (gotest.local), CUSTOMER (cust1), DOCKER (docker; docker.exe from WSL works too), PYTHON, DEMO_DIR.
set -u
. "$(dirname "${BASH_SOURCE[0]}")/demo-lib.sh"

SITE_ID=${SITE_ID:-1}
DOMAIN=${DOMAIN:-gotest.local}
CUSTOMER=${CUSTOMER:-cust1}
# Demo value only (16-256 characters); the panel never returns it.
HOOK_SECRET=runway-demo-signing-secret
API_FQDN=api.$DOMAIN
WORKER_FQDN=worker.$DOMAIN
FRESH_FQDN=fresh.$DOMAIN
# Successful deployments wanted in the history before the failed one (1 from saving the
# settings + 3 x Build & restart).
WANT_SUCCEEDED=4
FAILING_BUILD='go build -o bin/app ./cmd/server'
TASK_NAMES='["Heartbeat log", "Inventory sync", "Nightly cleanup"]'
WORK=$(mktemp -d)
JAR=$WORK/cookies
# Set while the build command of $DOMAIN is the failing one: cleanup restores it.
BUILD_RESTORE=""
ORIG_BUILD=""

cleanup() {
    if [ -n "$BUILD_RESTORE" ] && [ -n "$ORIG_BUILD" ]; then
        post app/save "{\"site_id\": $SITE_ID, \"buildCmd\": $(jstr "$ORIG_BUILD")}" >/dev/null
        echo "cleanup: restored the build command of $DOMAIN"
    fi
    rm -rf "$WORK"
}
trap cleanup EXIT

# config_matches WANT_FILE: True when every field of WANT_FILE has that value in the
# configuration of the api/app answer on stdin.
config_matches() { "$PY" -c "
import json, sys
want = json.load(open(sys.argv[1], encoding='utf-8'))
config = json.load(sys.stdin)['data']['config']
print(all(config.get(key) == value for key, value in want.items() if key != 'site_id'))" "$1"; }
# schedules_match WANT_FILE: True when the stored tasks (without their ids) equal WANT_FILE.
schedules_match() { "$PY" -c "
import json, sys
want = json.load(open(sys.argv[1], encoding='utf-8'))
have = [{key: task.get(key) for key in ('name', 'command', 'schedule', 'timeout', 'enabled')}
        for task in json.load(sys.stdin)['data']['schedules']]
print(have == want)" "$1"; }
history_count() { get "app/operations?site_id=$SITE_ID" | jexpr "len([h for h in d['data']['history'] if h.get('state') == '$1'])"; }
# deploy_now: Build & restart of $DOMAIN, waits for the job and prints its final state.
deploy_now() {
    local before out
    before=$(deploy_epoch "$SITE_ID")
    out=$(post app/control "{\"site_id\": $SITE_ID, \"op\": \"deploy\"}")
    is_ok "$out" || { echo "error: $(echo "$out" | head -c 300)"; return; }
    wait_deploy "$SITE_ID" "$before"
}
# ensure_sub NAME: creates the subdomain NAME.$DOMAIN when it is missing; prints its Plesk id.
ensure_sub() {
    if ! sub_exists "$1"; then
        dock exec "$CONTAINER" plesk bin subdomain --create "$1" -domain "$DOMAIN" -www-root "/$1.$DOMAIN" >/dev/null 2>&1 || return 1
    fi
    site_id_of "$1.$DOMAIN"
}

# demo_present: prints what of the demo data the container holds (nothing: clean).
demo_present() {
    local sub found=""
    for sub in $DEMO_SUBS; do
        sub_exists "$sub" && found="$found $sub.$DOMAIN"
    done
    [ "$(get settings | jexpr "(d['data'].get('serverNotifications') or {}).get('options', {}).get('notification_url') == '$SERVER_HOOK_URL'")" = "True" ] \
        && found="$found server-wide-webhook"
    [ "$(get "app/operations?site_id=$SITE_ID" | jexpr "(d['data'].get('options') or {}).get('notification_url') == '$HOOK_URL'")" = "True" ] \
        && found="$found webhook-of-$DOMAIN"
    [ "$(get "app/schedules?site_id=$SITE_ID" | jexpr "any(t.get('name') in $TASK_NAMES for t in d['data'].get('schedules') or [])")" = "True" ] \
        && found="$found scheduled-tasks"
    echo "$found"
}

# record: the state before seeding, into $PRE (read-only for the container).
record() {
    local present problem stale
    if [ -s "$PRE" ] && [ "${FORCE:-0}" != "1" ]; then
        problem=$(record_problem)
        if [ "$("$PY" -c "import json,sys; p = json.load(open(sys.argv[1], encoding='utf-8')); print('%s %s' % (p.get('siteId'), p.get('domain')))" "$PRE")" != "$SITE_ID $DOMAIN" ]; then
            problem="${problem:+$problem; }it records another site than site $SITE_ID ($DOMAIN)"
        fi
        if [ -z "$problem" ]; then
            note "$PRE exists and belongs to this container (FORCE=1 records again)"
            return 0
        fi
        present=$(demo_present)
        [ -z "$present" ] || die "$PRE does not belong to this container ($problem), and the container holds demo data ($present): remove it by hand, or move the record aside and seed again"
        stale="$DEMO_DIR/pre-seed.stale-$(date -u +%Y%m%dT%H%M%SZ).json"
        mv "$PRE" "$stale" || die "could not move $PRE aside"
        note "$PRE did not belong to this container ($problem): moved to $stale, recording again"
    fi
    present=$(demo_present)
    [ -z "$present" ] || die "the container holds demo data already ($present): run scripts/unseed-demo.sh first, or keep the old record"
    mkdir -p "$DEMO_DIR"
    get "app?site_id=$SITE_ID" > "$WORK/app.json"
    get "app/operations?site_id=$SITE_ID" > "$WORK/operations.json"
    get "app/schedules?site_id=$SITE_ID" > "$WORK/schedules.json"
    get settings > "$WORK/settings.json"
    get overview > "$WORK/overview.json"
    dock exec "$CONTAINER" plesk bin subscription_settings --info "$DOMAIN" | tr -d '\r' \
        | awk -v p="$PERMISSION" '$1 == p {print $2}' > "$WORK/permission.txt"
    dock exec "$CONTAINER" bash -c "cat /etc/runway/operations/$SITE_ID.json 2>/dev/null || echo null" | tr -d '\r' > "$WORK/ops-file.json"
    # Everything in the helper's directories two levels deep (the contents of cache/ change all the time).
    dock exec "$CONTAINER" bash -c "find /etc/runway /var/lib/runway -mindepth 1 -maxdepth 2 -not -path '/var/lib/runway/cache/*' | sort" | tr -d '\r' > "$WORK/tree.txt"
    dock exec "$CONTAINER" bash -c "ls -A /var/www/vhosts/$DOMAIN /var/www/vhosts/$DOMAIN/.runway /var/www/vhosts/$DOMAIN/apps /var/www/vhosts/$DOMAIN/apps/$DOMAIN/tmp 2>&1" | tr -d '\r' > "$WORK/home.txt"
    dock exec "$CONTAINER" bash -c "plesk bin site --list; echo ---; systemctl list-unit-files 'runway*' --no-legend --no-pager | awk '{print \$1}'" | tr -d '\r' > "$WORK/sites-units.txt"
    "$PY" - "$WORK" "$PRE" "$SITE_ID" "$DOMAIN" "$PERMISSION" "$(container_id)" "$(container_created)" <<'PYEOF' || die "could not record the state before seeding"
import json, sys, datetime
work, out, site_id, domain, permission, container_id, container_created = sys.argv[1:8]
def load(name):
    with open("%s/%s" % (work, name), encoding="utf-8") as fh:
        return json.load(fh)
def text(name):
    with open("%s/%s" % (work, name), encoding="utf-8") as fh:
        return fh.read()
def data(name):
    doc = load(name)
    if doc.get("status") != "success":
        raise SystemExit("%s: %s" % (name, json.dumps(doc)[:400]))
    return doc["data"]
sites, units = text("sites-units.txt").split("---\n", 1)
app = data("app.json")
if not app.get("configured") or not (app.get("config") or {}).get("buildCmd"):
    raise SystemExit("site %s (%s) has no application with a build command: run scripts/plesk-dev.sh prepare first" % (site_id, domain))
record = {
    "recordedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    # The container the record belongs to (demo-lib.sh, record_problem).
    "containerId": container_id,
    "containerCreated": container_created,
    "siteId": int(site_id),
    "domain": domain,
    "app": app,
    "operations": data("operations.json"),
    "schedules": data("schedules.json"),
    "settings": data("settings.json"),
    "overviewApps": data("overview.json")["apps"],
    "permission": {"name": permission, "value": text("permission.txt").strip()},
    "sites": [line for line in sites.splitlines() if line.strip()],
    "runwayUnitFiles": [line for line in units.splitlines() if line.strip()],
    "rootOnly": {
        "operationsFile": load("ops-file.json"),
        "tree": [line for line in text("tree.txt").splitlines() if line.strip()],
        "treeNote": "find /etc/runway /var/lib/runway -mindepth 1 -maxdepth 2 (contents of cache/ left out), taken before seeding",
    },
    "home": text("home.txt").splitlines(),
}
with open(out, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(record, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print("   recorded %s (permission %s = %s, %d site(s))" % (out, permission, record["permission"]["value"], len(record["sites"])))
PYEOF
}

# verify: the read-only report of the demo data; writes $STATE. 1 when an item is missing.
verify() {
    local pass=0 fail=0 app st code ops sch ovw set_ perm cov index task_id out admin_jar orig_build
    ok()  { echo "PASS  $1"; pass=$((pass + 1)); }
    bad() { echo "FAIL  $1"; fail=$((fail + 1)); }
    check() { # check NAME EXPR JSON
        if [ "$(echo "$3" | jexpr "$2")" = "True" ]; then ok "$1"; else bad "$1: $(echo "$3" | head -c 300)"; fi
    }
    orig_build=$("$PY" -c "import json,sys; print(json.load(open(sys.argv[1], encoding='utf-8'))['app']['config']['buildCmd'])" "$PRE" 2>/dev/null)
    get "app?site_id=$SITE_ID" > "$WORK/app.json"
    get "app/operations?site_id=$SITE_ID" > "$WORK/operations.json"
    get "app/schedules?site_id=$SITE_ID" > "$WORK/schedules.json"
    get settings > "$WORK/settings.json"
    get overview > "$WORK/overview.json"

    app=$(cat "$WORK/app.json")
    check "$DOMAIN: health check path / with the health watch" "d['data']['config']['healthPath'] == '/' and d['data']['config']['healthWatch'] is True" "$app"
    check "$DOMAIN: additional processes queue (on) and mailer (off)" "[(w['name'], w['enabled']) for w in d['data']['config']['workers']] == [('queue', True), ('mailer', False)]" "$app"
    check "$DOMAIN: the recorded build command is in place" "d['data']['config']['buildCmd'] == $(jstr "$orig_build")" "$app"
    st=$(get "app/status?site_id=$SITE_ID")
    check "$DOMAIN: running, listening, healthy" "d['data']['service']['active_state'] == 'active' and d['data']['listener'] == 'ok' and d['data']['health'] == 'healthy'" "$st"
    code=$(https_code "$DOMAIN" /)
    [ "$code" = "200" ] && ok "$DOMAIN: HTTP 200 through nginx" || bad "$DOMAIN: nginx answered HTTP $code"

    ops=$(cat "$WORK/operations.json")
    check "operations: history, diagnostics, releases and notifications on" "all(d['data']['options'][k] is True for k in ('history', 'diagnostics', 'releases', 'notifications'))" "$ops"
    check "operations: webhook URL, signing secret and events" "d['data']['options']['notification_url'] == '$HOOK_URL' and d['data']['options']['has_notification_secret'] is True and len(d['data']['options']['notification_events']) >= 5" "$ops"
    check "operations: history has >= 4 successful and >= 1 failed deployment" "len([h for h in d['data']['history'] if h['state'] == 'succeeded']) >= 4 and len([h for h in d['data']['history'] if h['state'] == 'failed']) >= 1" "$ops"
    check "operations: audit events" "len(d['data']['events']) >= 8" "$ops"
    check "operations: releases, one of them active" "len(d['data']['releases']) >= 3 and len([r for r in d['data']['releases'] if r.get('active')]) == 1" "$ops"
    check "operations: the last webhook delivery failed (nothing left the machine)" "d['data']['notification'] is not None and d['data']['notification'].get('state') != 'delivered' and d['data']['notification'].get('status') is None" "$ops"

    sch=$(cat "$WORK/schedules.json")
    check "schedules: three tasks (on, on, off)" "[t['enabled'] for t in d['data']['schedules']] == [True, True, False]" "$sch"
    check "schedules: the first task ran successfully" "d['data']['runs'][0] is not None and d['data']['runs'][0]['ok'] is True" "$sch"
    check "schedules: the second task failed with exit code 3" "d['data']['runs'][1] is not None and d['data']['runs'][1]['ok'] is False and d['data']['runs'][1]['exit_code'] == 3" "$sch"
    check "schedules: the disabled task has no next run, the others have one" "d['data']['next'][2] is None and all(d['data']['next'][:2])" "$sch"
    for index in 0 1; do
        task_id=$(echo "$sch" | jexpr "d['data']['schedules'][$index]['id']")
        out=$(post app/schedules "{\"site_id\": $SITE_ID, \"action\": \"output\", \"index\": $index, \"id\": $task_id}")
        check "schedules: output of task #$index" "len(d['data']['output'].strip()) > 0" "$out"
    done

    ovw=$(cat "$WORK/overview.json")
    check "home: three applications" "len([a for a in d['data']['apps'] if a['configured']]) == 3" "$ovw"
    check "home: $DOMAIN running" "[a['state'] for a in d['data']['apps'] if a['domain'] == '$DOMAIN'] == ['running']" "$ovw"
    check "home: $API_FQDN stopped (prebuilt binary)" "[(a['state'], a['runtime']) for a in d['data']['apps'] if a['domain'] == '$API_FQDN'] == [('stopped', 'binary')]" "$ovw"
    check "home: $WORKER_FQDN failed (worker)" "[(a['state'], a['mode']) for a in d['data']['apps'] if a['domain'] == '$WORKER_FQDN'] == [('failed', 'worker')]" "$ovw"
    check "home: $FRESH_FQDN without an application (the only one)" "[a['domain'] for a in d['data']['apps'] if not a['configured']] == ['$FRESH_FQDN']" "$ovw"

    set_=$(cat "$WORK/settings.json")
    check "settings: optional operations defaults with values on" "all(d['data']['opsDefaults'][k] is True for k in ('history', 'diagnostics', 'releases', 'backup')) and d['data']['opsDefaults']['history_limit'] == 30" "$set_"
    check "settings: server-wide webhook on" "d['data']['serverNotifications']['options']['notifications'] is True and d['data']['serverNotifications']['options']['notification_url'] == '$SERVER_HOOK_URL' and len(d['data']['serverNotifications']['options']['notification_events']) >= 4" "$set_"

    perm=$(dock exec "$CONTAINER" plesk bin subscription_settings --info "$DOMAIN" | tr -d '\r' | awk -v p="$PERMISSION" '$1 == p {print $2}')
    [ "$perm" = "true" ] && ok "permission $PERMISSION of $DOMAIN is true" || bad "permission $PERMISSION: $perm"

    # The customer's view: a session of its own.
    admin_jar=$JAR
    JAR=$WORK/customer-cookies
    if panel_login "$CUSTOMER"; then
        cov=$(get overview)
        check "customer $CUSTOMER: the home lists the three applications" "len([a for a in d['data']['apps'] if a['configured']]) == 3 and d['data']['server'] is None" "$cov"
        check "customer $CUSTOMER: page of $DOMAIN" "d['status'] == 'success' and d['data']['isAdmin'] is False" "$(get "app?site_id=$SITE_ID")"
        check "customer $CUSTOMER: scheduled tasks are editable" "d['status'] == 'success' and d['data']['canEdit'] is True" "$(get "app/schedules?site_id=$SITE_ID")"
    else
        bad "customer $CUSTOMER: login failed"
    fi
    JAR=$admin_jar

    mkdir -p "$DEMO_DIR"
    "$PY" - "$WORK" "$STATE" "$DOMAIN" <<'PYEOF'
import json, sys, datetime
work, out, domain = sys.argv[1:4]
def data(name):
    with open("%s/%s" % (work, name), encoding="utf-8") as fh:
        return json.load(fh).get("data") or {}
overview, ops, sched, settings, app = (data(n) for n in ("overview.json", "operations.json", "schedules.json", "settings.json", "app.json"))
state = {
    "checkedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    "sites": [{"id": a["domainId"], "domain": a["domain"], "configured": a["configured"], "runtime": a["runtime"], "mode": a["mode"],
               "state": a["state"], "url": "/modules/runway/index.php/domain?site_id=%d" % a["domainId"]}
              for a in overview.get("apps") or []],
    "main": {
        "domain": domain,
        "workers": (app.get("config") or {}).get("workers"),
        "history": [{"id": h["id"], "state": h["state"], "mode": h.get("mode")} for h in ops.get("history") or []],
        "auditEvents": len(ops.get("events") or []),
        "releases": [{"id": r["id"], "active": r.get("active")} for r in ops.get("releases") or []],
        "lastDelivery": ops.get("notification"),
        "schedules": sched.get("schedules"),
        "runs": sched.get("runs"),
    },
    "serverWebhook": settings.get("serverNotifications"),
    "opsDefaults": settings.get("opsDefaults"),
}
with open(out, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(state, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
PYEOF
    echo "== $pass passed, $fail failed (report: $STATE)"
    [ "$fail" -eq 0 ]
}

seed() {
    local out state before count round index st task_id api_id worker_id fresh_id cfg home user php body

    say "pre-seed record"
    record
    [ -s "$PRE" ] || die "$PRE is missing"
    ORIG_BUILD=$("$PY" -c "import json,sys; print(json.load(open(sys.argv[1], encoding='utf-8'))['app']['config']['buildCmd'])" "$PRE")
    local app_root
    app_root=$("$PY" -c "import json,sys; print(json.load(open(sys.argv[1], encoding='utf-8'))['app']['config']['appRoot'])" "$PRE")
    [ -n "$ORIG_BUILD" ] || die "the pre-seed record has no build command for $DOMAIN"
    # It goes into a shell command inside the container (the copy of the Go binary below).
    safe_rel "$app_root" || die "unexpected application root in $PRE: $app_root"
    state=$(wait_deploy "$SITE_ID")
    note "last deploy job of $DOMAIN: $state"

    say "customer $CUSTOMER: Runway permission of $DOMAIN"
    if dock exec "$CONTAINER" plesk bin subscription_settings --update "$DOMAIN" -$PERMISSION true >/dev/null 2>&1; then
        note "$PERMISSION = $(dock exec "$CONTAINER" plesk bin subscription_settings --info "$DOMAIN" | tr -d '\r' | awk -v p="$PERMISSION" '$1 == p {print $2}')"
    else
        warn "could not set $PERMISSION"
    fi

    say "server settings: optional operations defaults and the server-wide webhook"
    out=$(postf settings <<JSON
{
  "opsDefaults": {
    "history": true, "history_limit": 30, "diagnostics": true, "preflight": false, "min_free_mb": 512,
    "releases": true, "release_limit": 5, "release_max_mb": 2048, "backup": true, "restore_start": false
  },
  "serverNotifications": {
    "notifications": true, "notification_format": "generic", "notification_url": "$SERVER_HOOK_URL",
    "notification_events": ["deploy_failed", "health_paused", "app_crashed", "schedule_failed", "disk_low"]
  }
}
JSON
)
    must "settings" "$out"
    note "opsDefaults on: $(echo "$out" | jexpr "sorted(k for k, v in d['data']['opsDefaults'].items() if v is True)")"

    say "$DOMAIN: optional operations"
    out=$(postf app/operations <<JSON
{"site_id": $SITE_ID, "action": "save", "options": {
  "history": true, "history_limit": 20, "diagnostics": true, "preflight": false,
  "releases": true, "release_limit": 5,
  "notifications": true, "notification_format": "generic", "notification_url": "$HOOK_URL",
  "notification_secret": "$HOOK_SECRET",
  "notification_events": ["deploy_started", "deploy_succeeded", "deploy_failed", "health_restart", "health_paused", "app_crashed", "schedule_failed"]
}}
JSON
)
    must "app/operations save" "$out"
    note "on: $(echo "$out" | jexpr "sorted(k for k, v in d['data']['options'].items() if v is True)")"

    say "$DOMAIN: health check, health watch and additional processes"
    cat > "$WORK/app.json" <<JSON
{"site_id": $SITE_ID, "healthPath": "/", "healthWatch": true, "buildCmd": $(jstr "$ORIG_BUILD"),
 "workers": [
   {"name": "queue", "command": "while true; do echo processed job; sleep 5; done", "enabled": true},
   {"name": "mailer", "command": "while true; do echo sending digest; sleep 60; done", "enabled": false}
 ]}
JSON
    if [ "$(get "app?site_id=$SITE_ID" | config_matches "$WORK/app.json")" = "True" ]; then
        note "already configured"
    else
        before=$(deploy_epoch "$SITE_ID")
        out=$(postf app/save < "$WORK/app.json")
        must "app/save" "$out"
        state=$(wait_deploy "$SITE_ID" "$before")
        [ "$state" = "succeeded" ] && note "saved, deployment $state" || warn "deployment after app/save: $state"
    fi

    say "$DOMAIN: deployments (history, audit events, releases)"
    count=$(history_count succeeded)
    round=0
    while [ "$count" -lt "$WANT_SUCCEEDED" ] && [ "$round" -lt 6 ]; do
        round=$((round + 1))
        state=$(deploy_now)
        [ "$state" = "succeeded" ] && note "Build & restart #$round: $state" || warn "Build & restart #$round: $state"
        count=$(history_count succeeded)
    done
    note "successful deployments in the history: $count"
    if [ "$(history_count failed)" -ge 1 ]; then
        note "the history has a failed deployment already"
    else
        BUILD_RESTORE=1
        before=$(deploy_epoch "$SITE_ID")
        out=$(post app/save "{\"site_id\": $SITE_ID, \"buildCmd\": $(jstr "$FAILING_BUILD")}")
        must "app/save with the failing build command" "$out"
        state=$(wait_deploy "$SITE_ID" "$before")
        [ "$state" = "failed" ] && note "deployment with \"$FAILING_BUILD\": $state (as intended)" || warn "the failing build ended as: $state"
        before=$(deploy_epoch "$SITE_ID")
        out=$(post app/save "{\"site_id\": $SITE_ID, \"buildCmd\": $(jstr "$ORIG_BUILD")}")
        must "app/save restoring the build command" "$out"
        BUILD_RESTORE=""
        state=$(wait_deploy "$SITE_ID" "$before")
        [ "$state" = "succeeded" ] && note "build command restored, deployment $state" || warn "deployment after restoring the build command: $state"
    fi
    wait_running "$SITE_ID" 60 || warn "$DOMAIN is not running"

    say "$DOMAIN: scheduled tasks"
    cat > "$WORK/schedules.json" <<'JSON'
[
  {"name": "Heartbeat log", "command": "mkdir -p tmp && date | tee -a tmp/demo-schedule.log", "schedule": "*:0/5", "timeout": 60, "enabled": true},
  {"name": "Inventory sync", "command": "echo \"sync: fetching 128 products\"; echo \"sync: upstream answered HTTP 503\" >&2; exit 3", "schedule": "hourly", "timeout": 300, "enabled": true},
  {"name": "Nightly cleanup", "command": "find tmp -name '*.cache' -mtime +7 -delete", "schedule": "*-*-* 03:30:00", "timeout": 900, "enabled": false}
]
JSON
    if [ "$(get "app/schedules?site_id=$SITE_ID" | schedules_match "$WORK/schedules.json")" = "True" ]; then
        note "the three tasks exist already"
    else
        out=$("$PY" -c "import json,sys; print(json.dumps({'site_id': int(sys.argv[2]), 'action': 'save', 'schedules': json.load(open(sys.argv[1], encoding='utf-8'))}))" "$WORK/schedules.json" "$SITE_ID" | postf app/schedules)
        must "app/schedules save" "$out"
        note "saved: $(echo "$out" | jexpr "[(t['id'], t['name'], t['schedule'], t['enabled']) for t in d['data']['schedules']]")"
    fi
    for index in 0 1; do
        st=$(get "app/schedules?site_id=$SITE_ID")
        if [ "$(echo "$st" | jexpr "d['data']['runs'][$index] is not None and not d['data']['runs'][$index].get('skipped')")" = "True" ]; then
            note "task #$index has a run record already"
            continue
        fi
        task_id=$(echo "$st" | jexpr "d['data']['schedules'][$index]['id']")
        out=$(post app/schedules "{\"site_id\": $SITE_ID, \"action\": \"run\", \"index\": $index, \"id\": $task_id}")
        soft "Run now of task #$index" "$out"
        for _ in $(seq 1 60); do
            st=$(get "app/schedules?site_id=$SITE_ID")
            [ "$(echo "$st" | jexpr "d['data']['running'][$index] is False and d['data']['runs'][$index] is not None and bool(d['data']['runs'][$index].get('finished_at'))")" = "True" ] && break
            sleep 1
        done
        note "task #$index: $(echo "$st" | jexpr "(lambda r: r and (r['name'], r['trigger'], 'exit %s' % r['exit_code'], 'ok' if r['ok'] else 'failed', r.get('skipped')))(d['data']['runs'][$index])")"
    done

    say "$API_FQDN: a stopped prebuilt binary"
    api_id=$(ensure_sub api)
    if [ -z "$api_id" ]; then
        warn "$API_FQDN could not be created (license limit?): skipped"
    else
        cfg=$(get "app?site_id=$api_id")
        if [ "$(echo "$cfg" | jexpr "d['data']['configured'] and d['data']['config']['runtime'] == 'binary' and d['data']['config']['enabled']")" = "True" ]; then
            note "site $api_id is configured already"
        else
            home=$(echo "$cfg" | jexpr "d['data']['domain']['home']")
            user=$(echo "$cfg" | jexpr "d['data']['domain']['sysuser']")
            # Both go into a shell command inside the container: only the shapes Plesk uses.
            safe_home "$home" || die "unexpected home directory of $API_FQDN: $home"
            echo "$user" | grep -Eq '^[a-z_][a-z0-9_.-]{0,31}$' || die "unexpected system user of $API_FQDN: $user"
            dock exec "$CONTAINER" runuser -u "$user" -- sh -c "umask 027; mkdir -p '$home/apps/$API_FQDN' && cp '$home/$app_root/bin/app' '$home/apps/$API_FQDN/app' && chmod 750 '$home/apps/$API_FQDN/app'" \
                || warn "could not copy the Go binary to apps/$API_FQDN/app"
            out=$(postf app/save <<JSON
{"site_id": $api_id, "enabled": true, "runtime": "binary", "appRoot": "apps/$API_FQDN", "listen": "tcp",
 "mode": "web", "startCmd": "./app", "healthPath": "/healthz"}
JSON
)
            must "app/save of $API_FQDN" "$out"
            wait_running "$api_id" 60 && note "site $api_id started once (HTTP $(https_code "$API_FQDN" /))" || warn "$API_FQDN did not start"
        fi
        if [ "$(get "app/status?site_id=$api_id" | jexpr "d['data']['stopped']")" != "True" ]; then
            soft "stop of $API_FQDN" "$(post app/control "{\"site_id\": $api_id, \"op\": \"stop\"}")"
        fi
        for _ in $(seq 1 20); do [ "$(ui_state_of "$api_id")" = "stopped" ] && break; sleep 1; done
        note "site $api_id: $(ui_state_of "$api_id")"
    fi

    say "$WORKER_FQDN: a worker whose start command fails"
    worker_id=$(ensure_sub worker)
    if [ -z "$worker_id" ]; then
        warn "$WORKER_FQDN could not be created (license limit?): skipped"
    else
        cfg=$(get "app?site_id=$worker_id")
        if [ "$(echo "$cfg" | jexpr "d['data']['configured'] and d['data']['config']['enabled']")" = "True" ]; then
            note "site $worker_id is configured already"
        else
            # A PHP worker when Plesk has a PHP (the start command fails: there is no artisan file);
            # else a prebuilt binary with "exit 1".
            php=$(echo "$cfg" | jexpr "(d['data']['toolchains'].get('php') or [{}])[0].get('id') or ''")
            if [ -n "$php" ] && [ "${php#ERROR}" = "$php" ]; then
                body="{\"site_id\": $worker_id, \"enabled\": true, \"runtime\": \"php\", \"toolchain\": $(jstr "$php"), \"appRoot\": \"apps/$WORKER_FQDN\", \"listen\": \"none\", \"buildCmd\": \"\", \"startCmd\": \"php artisan queue:work --tries=3\"}"
            else
                body="{\"site_id\": $worker_id, \"enabled\": true, \"runtime\": \"binary\", \"appRoot\": \"apps/$WORKER_FQDN\", \"listen\": \"none\", \"startCmd\": \"exit 1\"}"
            fi
            out=$(post app/save "$body")
            must "app/save of $WORKER_FQDN" "$out"
        fi
        # systemd gives up after 10 failed starts within two minutes (about 40 s).
        for _ in $(seq 1 90); do [ "$(ui_state_of "$worker_id")" = "failed" ] && break; sleep 2; done
        note "site $worker_id: $(ui_state_of "$worker_id")"
    fi

    say "$FRESH_FQDN: a domain without an application"
    fresh_id=$(ensure_sub fresh)
    if [ -z "$fresh_id" ]; then
        warn "$FRESH_FQDN could not be created (license limit?): skipped"
    elif [ "$(get "app?site_id=$fresh_id" | jexpr "d['data']['configured']")" = "True" ]; then
        warn "$FRESH_FQDN has an application (somebody set it up): the wizard needs a domain without one"
    else
        note "site $fresh_id: $(ui_state_of "$fresh_id")"
    fi

    say "result"
    verify || WARNINGS=$((WARNINGS + 1))
    echo "== done with $WARNINGS warning(s)"
    [ "$WARNINGS" -eq 0 ]
}

main() {
    local command=${1:-seed}
    case "$command" in seed|record|verify) ;; *) die "usage: seed-demo.sh [seed|record|verify]" ;; esac
    panel_ready || die "the container $CONTAINER does not run or the panel at $PANEL does not answer (docker start $CONTAINER)"
    say "login"
    panel_login || die "panel login failed"
    case "$command" in
        record) record ;;
        verify) [ -s "$PRE" ] || die "$PRE is missing: the demo data was not seeded by this script"; verify ;;
        seed) seed ;;
    esac
}

main "$@"
