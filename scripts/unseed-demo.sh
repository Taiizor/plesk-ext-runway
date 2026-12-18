#!/bin/bash
# Removes the demo data of scripts/seed-demo.sh and returns the local Plesk test container to the
# state recorded before seeding ($DEMO_DIR/pre-seed.json, default .cache/demo/). Re-runnable: every
# step tolerates a state that is restored already.
#
#   bash scripts/unseed-demo.sh            # restore, then compare with the record
#   bash scripts/unseed-demo.sh compare    # only the comparison (read-only; differences are
#                                          # expected while the demo data exists)
#
# Order (each step only uses the panel API, plesk bin and, for root-only leftovers, docker exec):
#   1. Server settings: Operations defaults and the server-wide webhook as recorded (from here on no
#      application queues a notification for the server-wide webhook).
#   2. api.$DOMAIN, worker.$DOMAIN and fresh.$DOMAIN: their Runway applications, the subdomains,
#      their files. A subdomain whose application could not be removed is left alone.
#   3. $DOMAIN: scheduled tasks as recorded (none), Optional operations as recorded (off), then the
#      recorded application settings (health check, additional processes, build command). Saving
#      them builds in the original application directory again, which unselects the isolated release.
#   4. $DOMAIN: stop, Clear retained releases, start.
#   5. Root-only leftovers: /var/lib/runway/operations, /etc/runway/operations and the schedules and
#      health directories as after a clean install (everything the record does not list), the
#      release store of the subscription, the log of the demo task.
#   6. The Runway permission of $DOMAIN as recorded.
#   7. One final restart of $DOMAIN (resets the restart counter of its service).
#   8. A comparison of the result with the record (PASS/FAIL lines; exit code 1 on a difference).
#
# Environment: CONTAINER (runway-plesk), PANEL (http://localhost:18880), DOCKER, PYTHON, DEMO_DIR;
# FORCE=1 uses a record that does not belong to this container (record_problem in demo-lib.sh).
# The site id, the domain and the permission come from the record.
set -u
# BASH_SOURCE instead of $0: the file can also be sourced (see the last lines).
. "$(dirname "${BASH_SOURCE[0]}")/demo-lib.sh"

WORK=$(mktemp -d)
JAR=$WORK/cookies
trap 'rm -rf "$WORK"' EXIT

# pre EXPR: a Python expression over p = the pre-seed record.
pre() { "$PY" -c "import json,sys
p = json.load(open(sys.argv[1], encoding='utf-8'))
print($1)" "$PRE"; }
# pre_has PATH: 0 when the record lists PATH in the helper's directories (rootOnly.tree).
pre_has() { "$PY" -c "import json,sys
tree = json.load(open(sys.argv[1], encoding='utf-8'))['rootOnly']['tree']
sys.exit(0 if sys.argv[2] in tree else 1)" "$PRE" "$1"; }
# Request bodies built from the record.
settings_payload() { "$PY" -c "import json,sys
p = json.load(open(sys.argv[1], encoding='utf-8'))
server = dict(p['settings']['serverNotifications']['options'])
had_secret = server.pop('has_notification_secret', False)
server.pop('notification_secret', None)
if not had_secret:
    server['clear_notification_secret'] = True
print(json.dumps({'opsDefaults': p['settings']['opsDefaults'], 'serverNotifications': server}))" "$PRE"; }
operations_payload() { "$PY" -c "import json,sys
p = json.load(open(sys.argv[1], encoding='utf-8'))
options = dict(p['operations']['options'])
had_secret = options.pop('has_notification_secret', False)
options.pop('notification_secret', None)
if not had_secret:
    options['clear_notification_secret'] = True
print(json.dumps({'site_id': p['siteId'], 'action': 'save', 'options': options}))" "$PRE"; }
schedules_payload() { "$PY" -c "import json,sys
p = json.load(open(sys.argv[1], encoding='utf-8'))
tasks = [{key: task[key] for key in ('name', 'command', 'schedule', 'timeout', 'enabled')} for task in p['schedules']['schedules']]
print(json.dumps({'site_id': p['siteId'], 'action': 'save', 'schedules': tasks}))" "$PRE"; }
# The application settings the seed changes (nothing else is touched).
APP_FIELDS="healthPath healthMatch healthWatch healthWatchInterval healthWatchFailures buildCmd workers"
app_payload() { "$PY" -c "import json,sys
p = json.load(open(sys.argv[1], encoding='utf-8'))
body = {'site_id': p['siteId']}
body.update({key: p['app']['config'][key] for key in sys.argv[2].split()})
print(json.dumps(body))" "$PRE" "$APP_FIELDS"; }
# app_matches: True when the configuration of the api/app answer on stdin has the recorded values of APP_FIELDS.
app_matches() { "$PY" -c "import json,sys
p = json.load(open(sys.argv[1], encoding='utf-8'))
config = json.load(sys.stdin)['data']['config']
print(all(config.get(key) == p['app']['config'][key] for key in sys.argv[2].split()))" "$PRE" "$APP_FIELDS"; }
# schedules_match: True when the stored tasks (without their ids) equal the recorded ones.
schedules_match() { "$PY" -c "import json,sys
p = json.load(open(sys.argv[1], encoding='utf-8'))
keys = ('name', 'command', 'schedule', 'timeout', 'enabled')
strip = lambda tasks: [{key: task.get(key) for key in keys} for task in tasks]
print(strip(json.load(sys.stdin)['data']['schedules']) == strip(p['schedules']['schedules']))" "$PRE"; }
root_exists() { dock exec "$CONTAINER" test -e "$1"; }
# root_rm PATH...: removes root-only leftovers that the record does not list.
root_rm() {
    local path
    for path in "$@"; do
        case "$path" in /etc/runway/?*|/var/lib/runway/?*) ;; *) warn "refusing to remove $path"; continue ;; esac
        if pre_has "$path"; then continue; fi
        if root_exists "$path"; then
            dock exec "$CONTAINER" rm -rf -- "$path" && note "removed $path" || warn "could not remove $path"
        fi
    done
}
# root_rmdir DIR...: removes directories the record does not list, when they are empty.
root_rmdir() {
    local path
    for path in "$@"; do
        if pre_has "$path" || ! root_exists "$path"; then continue; fi
        dock exec "$CONTAINER" rmdir -- "$path" 2>/dev/null && note "removed $path" \
            || warn "$path is not empty: $(dock exec "$CONTAINER" ls -A "$path" | tr '\n' ' ')"
    done
}

# load_record: the values of the record that every step needs.
load_record() {
    [ -s "$PRE" ] || die "$PRE is missing: nothing to restore from (it is written by scripts/seed-demo.sh)"
    [ "$(pre "isinstance(p.get('rootOnly', {}).get('tree'), list) and len(p['rootOnly']['tree']) > 0")" = "True" ] \
        || die "$PRE has no rootOnly.tree"
    SITE_ID=$(pre "p['siteId']")
    DOMAIN=$(pre "p['domain']")
    HOME_DIR=$(pre "p['app']['domain']['home']")
    APP_ROOT=$(pre "p['app']['config']['appRoot']")
    PERMISSION=$(pre "p['permission']['name']")
    PERMISSION_VALUE=$(pre "p['permission']['value']")
    case "$SITE_ID" in ''|*[!0-9]*) die "invalid site id in $PRE: $SITE_ID" ;; esac
    safe_home "$HOME_DIR" || die "unexpected home directory in $PRE: $HOME_DIR"
    [ -n "$DOMAIN" ] && [ -n "$APP_ROOT" ] || die "$PRE names no domain or application root"
    safe_rel "$APP_ROOT" || die "unexpected application root in $PRE: $APP_ROOT"
    note "recorded $(pre "p['recordedAt']"): site $SITE_ID ($DOMAIN), $PERMISSION = $PERMISSION_VALUE"
}

main() {
    local out state before id sub fqdn count _i removed problem
    case "${1:-unseed}" in unseed|compare) ;; *) die "usage: unseed-demo.sh [unseed|compare]" ;; esac

    say "pre-seed record"
    load_record
    panel_ready || die "the container $CONTAINER does not run or the panel at $PANEL does not answer (docker start $CONTAINER)"
    say "login"
    panel_login || die "panel login failed"
    # A record of another container (made again since) would restore stale settings.
    problem=$(record_problem)
    if [ -n "$problem" ]; then
        [ "${FORCE:-0}" = "1" ] || die "$PRE does not belong to this container: $problem (FORCE=1 uses it anyway)"
        warn "$PRE does not belong to this container: $problem (FORCE=1)"
    fi
    if [ "${1:-unseed}" = "compare" ]; then
        say "comparison with the record"
        compare_with_record
        return
    fi
    state=$(wait_deploy "$SITE_ID")
    note "administrator session ready (last deploy job of $DOMAIN: $state)"

    say "1. server settings as recorded"
    out=$(settings_payload | postf settings)
    must "settings" "$out"
    note "server-wide webhook on: $(echo "$out" | jexpr "d['data']['serverNotifications']['options']['notifications']"), opsDefaults on: $(echo "$out" | jexpr "sorted(k for k, v in d['data']['opsDefaults'].items() if v is True)")"

    say "2. demo subdomains"
    for sub in $DEMO_SUBS; do
        fqdn=$sub.$DOMAIN
        id=$(site_id_of "$fqdn")
        removed=1
        if [ -n "$id" ] && [ "$id" != "$SITE_ID" ]; then
            if [ "$(get "app?site_id=$id" | jexpr "d['data']['configured']")" = "True" ]; then
                wait_deploy "$id" >/dev/null
                out=$(post app/remove "{\"site_id\": $id}")
                if is_ok "$out"; then
                    note "removed the Runway application of $fqdn (site $id)"
                else
                    warn "app/remove of $fqdn: $(echo "$out" | head -c 600)"
                    removed=0
                fi
            fi
        else
            id=""
        fi
        if sub_exists "$sub"; then
            if [ "$removed" = "0" ]; then
                # Its units and files would stay behind without the application's own removal.
                warn "$fqdn: the Runway application could not be removed, so the subdomain is left alone"
                continue
            fi
            if [ -z "$id" ]; then
                # Never remove a subdomain whose Runway application could not be removed first.
                warn "$fqdn exists but the panel does not list it: left alone"
                continue
            fi
            if dock exec "$CONTAINER" plesk bin subdomain --remove "$sub" -domain "$DOMAIN" >/dev/null 2>&1; then
                note "removed the subdomain $fqdn"
            else
                warn "could not remove the subdomain $fqdn: its files were left alone"
                continue
            fi
        else
            note "$fqdn does not exist"
        fi
        # The application files and the document root the subdomain had (Plesk keeps them).
        dock exec "$CONTAINER" rm -rf -- "$HOME_DIR/apps/$fqdn" "$HOME_DIR/$fqdn"
        if [ -n "$id" ]; then
            # What app/remove leaves behind of a removed application (its state, units and environment
            # file are the helper's business: a leftover of those shows up in the comparison below).
            root_rm "/etc/runway/operations/$id.json" "/etc/runway/schedules/$id.json" \
                "/var/lib/runway/operations/$id" "/var/lib/runway/schedules/$id" "/var/lib/runway/health/$id.json" \
                "/var/lib/runway/jobs/deploy-$id.log" "/var/lib/runway/jobs/deploy-$id.status.json" \
                "/var/lib/runway/locks/deploy-$id.lock" "/var/lib/runway/locks/events-$id.lock" \
                "/var/lib/runway/locks/notify-$id.lock" "/var/lib/runway/locks/public-files-$id.lock"
        fi
    done

    say "3. $DOMAIN: scheduled tasks, Optional operations and application settings as recorded"
    if [ "$(get "app/schedules?site_id=$SITE_ID" | schedules_match)" = "True" ]; then
        note "scheduled tasks are as recorded"
    else
        out=$(schedules_payload | postf app/schedules)
        must "app/schedules save" "$out"
        note "scheduled tasks now: $(echo "$out" | jexpr "len(d['data']['schedules'])")"
    fi
    out=$(operations_payload | postf app/operations)
    must "app/operations save" "$out"
    note "Optional operations on: $(echo "$out" | jexpr "sorted(k for k, v in d['data']['options'].items() if v is True)")"
    if [ "$(get "app?site_id=$SITE_ID" | app_matches)" = "True" ]; then
        note "application settings are as recorded"
        if root_exists "/var/lib/runway/operations/$SITE_ID/releases.json"; then
            # An isolated release is still selected: a build in the original directory unselects it.
            before=$(deploy_epoch "$SITE_ID")
            soft "Build & restart" "$(post app/control "{\"site_id\": $SITE_ID, \"op\": \"deploy\"}")"
            state=$(wait_deploy "$SITE_ID" "$before")
            [ "$state" = "succeeded" ] && note "Build & restart in the original directory: $state" || warn "Build & restart: $state"
        fi
    else
        before=$(deploy_epoch "$SITE_ID")
        out=$(app_payload | postf app/save)
        must "app/save" "$out"
        state=$(wait_deploy "$SITE_ID" "$before")
        if [ "$state" = "none" ]; then
            # No build was started by the save (no build command): deploy explicitly.
            before=$(deploy_epoch "$SITE_ID")
            soft "Build & restart" "$(post app/control "{\"site_id\": $SITE_ID, \"op\": \"deploy\"}")"
            state=$(wait_deploy "$SITE_ID" "$before")
        fi
        [ "$state" = "succeeded" ] && note "application settings saved, deployment in the original directory: $state" \
            || warn "deployment after app/save: $state"
    fi
    wait_running "$SITE_ID" 60 || warn "$DOMAIN is not running after the deployment"

    say "4. $DOMAIN: clear the retained releases"
    if root_exists "/var/lib/runway/operations/$SITE_ID/releases.json"; then
        soft "stop" "$(post app/control "{\"site_id\": $SITE_ID, \"op\": \"stop\"}")"
        for _i in $(seq 1 30); do
            [ "$(get "app/status?site_id=$SITE_ID" | jexpr "d['data']['stopped'] is True and d['data']['service']['active_state'] not in ('active', 'activating', 'deactivating')")" = "True" ] && break
            sleep 1
        done
        out=""
        for _i in 1 2 3 4 5; do
            out=$(post app/operations "{\"site_id\": $SITE_ID, \"action\": \"clear-releases\"}")
            is_ok "$out" && break
            sleep 3
        done
        soft "clear-releases" "$out"
        is_ok "$out" && note "retained releases cleared"
        soft "start" "$(post app/control "{\"site_id\": $SITE_ID, \"op\": \"start\"}")"
        wait_running "$SITE_ID" 60 && note "$DOMAIN runs from its application directory again" || warn "$DOMAIN did not start"
    else
        note "no release records"
        if [ "$(get "app/status?site_id=$SITE_ID" | jexpr "d['data']['stopped']")" = "True" ]; then
            # An earlier run stopped here: start it again.
            soft "start" "$(post app/control "{\"site_id\": $SITE_ID, \"op\": \"start\"}")"
            wait_running "$SITE_ID" 60 || warn "$DOMAIN did not start"
        fi
    fi

    say "5. root-only leftovers"
    # Deliveries that are still retrying write their record when they end: wait for them.
    for _i in $(seq 1 60); do
        count=$(dock exec "$CONTAINER" sh -c "systemctl list-units --all --no-legend --no-pager 'runway-notify-*' | wc -l" | tr -d '\r ')
        [ "${count:-0}" = "0" ] && break
        sleep 2
    done
    [ "${count:-0}" = "0" ] || warn "$count notification unit(s) still listed"
    root_rm "/var/lib/runway/operations/$SITE_ID" /var/lib/runway/operations/outbox \
        /var/lib/runway/operations/server-notification.json /var/lib/runway/operations/server-alerts.json \
        /etc/runway/operations/server.json "/etc/runway/schedules/$SITE_ID.json" "/var/lib/runway/schedules/$SITE_ID" \
        "/var/lib/runway/health/$SITE_ID.json"
    root_rmdir /etc/runway/schedules /var/lib/runway/schedules /var/lib/runway/health
    # Subscription files of the demo: the (now empty) release store and the log of the demo task.
    if [ "$(pre "'releases' in p['home']")" != "True" ]; then
        dock exec "$CONTAINER" rm -rf -- "$HOME_DIR/.runway/releases"
    fi
    dock exec "$CONTAINER" rm -f -- "$HOME_DIR/$APP_ROOT/tmp/demo-schedule.log"

    say "6. permission $PERMISSION of $DOMAIN"
    case "$PERMISSION_VALUE" in
        true|false)
            dock exec "$CONTAINER" plesk bin subscription_settings --update "$DOMAIN" "-$PERMISSION" "$PERMISSION_VALUE" >/dev/null 2>&1 \
                && note "$PERMISSION = $PERMISSION_VALUE" || warn "could not set $PERMISSION to $PERMISSION_VALUE" ;;
        *) warn "the record has no value for $PERMISSION: left as it is" ;;
    esac

    say "7. final restart of $DOMAIN"
    wait_deploy "$SITE_ID" >/dev/null
    soft "restart" "$(post app/control "{\"site_id\": $SITE_ID, \"op\": \"restart\", \"plain\": true}")"
    wait_running "$SITE_ID" 60 || warn "$DOMAIN is not running after the restart"
    note "service: $(get "app/status?site_id=$SITE_ID" | jexpr "(d['data']['service']['active_state'], 'restarts %s' % d['data']['service'].get('restarts'), d['data']['listener'])")"

    say "8. comparison with the record"
    compare_with_record || WARNINGS=$((WARNINGS + 1))
    echo "== done with $WARNINGS warning(s)"
    [ "$WARNINGS" -eq 0 ]
}

# compare_with_record: PASS/FAIL per item; 1 when something differs from the pre-seed record.
compare_with_record() {
    local code
    get "app?site_id=$SITE_ID" > "$WORK/app.json"
    get "app/operations?site_id=$SITE_ID" > "$WORK/operations.json"
    get "app/schedules?site_id=$SITE_ID" > "$WORK/schedules.json"
    get settings > "$WORK/settings.json"
    get overview > "$WORK/overview.json"
    dock exec "$CONTAINER" plesk bin subscription_settings --info "$DOMAIN" | tr -d '\r' \
        | awk -v p="$PERMISSION" '$1 == p {print $2}' > "$WORK/permission.txt"
    dock exec "$CONTAINER" bash -c "find /etc/runway /var/lib/runway -mindepth 1 -maxdepth 2 -not -path '/var/lib/runway/cache/*' | sort" | tr -d '\r' > "$WORK/tree.txt"
    dock exec "$CONTAINER" bash -c "ls -A /var/www/vhosts/$DOMAIN /var/www/vhosts/$DOMAIN/.runway /var/www/vhosts/$DOMAIN/apps /var/www/vhosts/$DOMAIN/apps/$DOMAIN/tmp 2>&1" | tr -d '\r' > "$WORK/home.txt"
    dock exec "$CONTAINER" bash -c "plesk bin site --list; echo ---; systemctl list-unit-files 'runway*' --no-legend --no-pager | awk '{print \$1}'" | tr -d '\r' > "$WORK/sites-units.txt"
    code=$(https_code "$DOMAIN" /)
    "$PY" - "$PRE" "$WORK" "$code" <<'PYEOF'
import json, sys
pre_path, work, http_code = sys.argv[1:4]
with open(pre_path, encoding="utf-8") as fh:
    p = json.load(fh)
def data(name):
    with open("%s/%s" % (work, name), encoding="utf-8") as fh:
        return json.load(fh).get("data") or {}
def text(name):
    with open("%s/%s" % (work, name), encoding="utf-8") as fh:
        return fh.read()
failed = 0
def check(name, ok, detail=""):
    global failed
    print("%s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok or not detail else ": %s" % (detail,)))
    failed += 0 if ok else 1
def diff(have, want):
    if isinstance(have, dict) and isinstance(want, dict):
        return {key: (have.get(key), want.get(key)) for key in sorted(set(have) | set(want)) if have.get(key) != want.get(key)}
    return (have, want)
app, ops, sched, settings, overview = (data(n) for n in ("app.json", "operations.json", "schedules.json", "settings.json", "overview.json"))
check("application settings", app.get("config") == p["app"]["config"], diff(app.get("config"), p["app"]["config"]))
check("environment variables and limits", (app.get("env"), app.get("limits")) == (p["app"]["env"], p["app"]["limits"]))
status = app.get("status") or {}
service = status.get("service") or {}
check("the application runs and listens", service.get("active_state") == "active" and status.get("listener") == "ok", (service.get("active_state"), status.get("listener")))
check("restart counter 0", service.get("restarts") == 0, service.get("restarts"))
check("no additional process, no stopped flag", not status.get("processes") and status.get("stopped") is False, (status.get("processes"), status.get("stopped")))
check("HTTP 200 through nginx", http_code == "200", http_code)
check("Optional operations: options", ops.get("options") == p["operations"]["options"], diff(ops.get("options"), p["operations"]["options"]))
check("Optional operations: history, events, releases, last delivery",
      [ops.get(key) for key in ("history", "events", "releases", "notification")] == [p["operations"][key] for key in ("history", "events", "releases", "notification")])
check("scheduled tasks", [sched.get(key) for key in ("schedules", "runs", "running", "next")] == [p["schedules"][key] for key in ("schedules", "runs", "running", "next")], sched.get("schedules"))
check("server settings (with Operations defaults and the server-wide webhook)", settings == p["settings"], diff(settings, p["settings"]))
have_apps = sorted((a["domainId"], a["domain"], a["configured"], a["state"]) for a in overview.get("apps") or [])
want_apps = sorted((a["domainId"], a["domain"], a["configured"], a["state"]) for a in p["overviewApps"])
check("overview: the recorded sites and states", have_apps == want_apps, have_apps)
check("permission %s" % p["permission"]["name"], text("permission.txt").strip() == p["permission"]["value"], text("permission.txt").strip())
sites, units = text("sites-units.txt").split("---\n", 1)
check("Plesk sites", sorted(l for l in sites.splitlines() if l.strip()) == sorted(p["sites"]), sites.split())
have_units, want_units = sorted(l for l in units.splitlines() if l.strip()), sorted(p["runwayUnitFiles"])
check("Runway unit files", have_units == want_units, {"extra": sorted(set(have_units) - set(want_units)), "missing": sorted(set(want_units) - set(have_units))})
have_tree, want_tree = [l for l in text("tree.txt").splitlines() if l.strip()], p["rootOnly"]["tree"]
check("root-only directories (/etc/runway, /var/lib/runway)", have_tree == want_tree,
      {"extra": sorted(set(have_tree) - set(want_tree)), "missing": sorted(set(want_tree) - set(have_tree))})
check("subscription files", text("home.txt").splitlines() == p["home"], text("home.txt").splitlines())
print("== %d difference(s) from the pre-seed record" % failed)
sys.exit(1 if failed else 0)
PYEOF
}

# Sourcing the file (to review or test its functions) runs nothing.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
    main "$@"
fi
