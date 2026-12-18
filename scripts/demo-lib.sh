#!/bin/bash
# Shared helpers of the demo data scripts (sourced by scripts/seed-demo.sh and
# scripts/unseed-demo.sh). The same login and CSRF handling as tests/api-smoke.sh: a one-time login
# link, the session in a cookie jar, the forgery protection token from a panel page.
#
# Environment: CONTAINER (runway-plesk), PANEL (http://localhost:18880), DOCKER (docker), PYTHON,
# DEMO_DIR (.cache/demo: the pre-seed record and the report of the demo data; git-ignored).
CONTAINER=${CONTAINER:-runway-plesk}
PANEL=${PANEL:-http://localhost:${PANEL_PORT:-18880}}
API=$PANEL/modules/runway/index.php/api
DOCKER=${DOCKER:-docker}
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
DEMO_DIR=${DEMO_DIR:-$REPO/.cache/demo}
PRE=$DEMO_DIR/pre-seed.json
STATE=$DEMO_DIR/seed-state.json
PERMISSION=ext_permission_runway_manage_runway_apps
# The demo subdomains of $DOMAIN: a stopped prebuilt binary, a failed worker, a domain without an
# application (the start of the "Add application" wizard).
DEMO_SUBS="api worker fresh"
# The webhook URLs of the demo: https://localhost, which the helper refuses to contact.
HOOK_URL=https://localhost/runway-demo-hook
SERVER_HOOK_URL=https://localhost/runway-demo-server-hook
PY=${PYTHON:-}
if [ -z "$PY" ]; then
    for candidate in python3 python; do
        if "$candidate" -c 'import json' >/dev/null 2>&1; then PY=$candidate; break; fi
    done
fi
[ -n "$PY" ] || { echo "python3 is required"; exit 1; }
JAR=${JAR:-}
TOKEN=${TOKEN:-}
WARNINGS=0

# Git Bash on Windows: no path conversion for docker arguments.
dock() { MSYS_NO_PATHCONV=1 "$DOCKER" "$@"; }
say()  { echo "== $*"; }
note() { echo "   $*"; }
warn() { echo "!! $*"; WARNINGS=$((WARNINGS + 1)); }
die()  { echo "FATAL: $*" >&2; exit 1; }
# jexpr EXPR: evaluates a Python expression with d = the decoded JSON on stdin.
jexpr() { "$PY" -c "import json,sys
try:
    d = json.load(sys.stdin)
    print($1)
except Exception as exc:
    print('ERROR', exc)"; }
get()   { curl -s -b "$JAR" -H 'X-Requested-With: XMLHttpRequest' "$API/$1"; }
# post ENDPOINT JSON
post()  { curl -s -b "$JAR" -H 'X-Requested-With: XMLHttpRequest' -H "X-Forgery-Protection-Token: $TOKEN" \
               -H 'Content-Type: application/json' -d "$2" "$API/$1"; }
# postf ENDPOINT: the JSON body comes from stdin (here-documents).
postf() { curl -s -b "$JAR" -H 'X-Requested-With: XMLHttpRequest' -H "X-Forgery-Protection-Token: $TOKEN" \
               -H 'Content-Type: application/json' --data-binary @- "$API/$1"; }
# is_ok JSON: 0 when the API answered with status success.
is_ok() { [ "$(echo "$1" | jexpr "d['status']")" = "success" ]; }
# must NAME JSON: stops the script when an API call failed.
must() { is_ok "$2" || die "$1: $(echo "$2" | head -c 600)"; }
# soft NAME JSON: reports a failed API call and goes on.
soft() { is_ok "$2" || warn "$1: $(echo "$2" | head -c 600)"; }
# jstr TEXT: TEXT as a JSON string.
jstr() { "$PY" -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$1"; }

# panel_ready: 0 when the container runs and the panel answers with its login page (the machine
# may have slept). -f: a 502 or 503 of a panel that is still starting is no answer.
panel_ready() {
    [ "$(dock inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null | tr -d '\r')" = "true" ] || return 1
    curl -sf -o /dev/null --max-time 10 "$PANEL/login_up.php"
}

# safe_home PATH: 0 for a home directory of the shape Plesk uses (below /var/www/vhosts, no "..",
# nothing a shell could read as syntax). safe_rel PATH: the same for a path relative to it.
# Values from the API or from the record go into commands inside the container only after these.
safe_home() { case "$1" in /var/www/vhosts/*[!a-zA-Z0-9._/-]*|*..*) return 1 ;; /var/www/vhosts/?*) return 0 ;; *) return 1 ;; esac; }
safe_rel()  { case "$1" in ''|/*|*..*|*[!a-zA-Z0-9._/-]*) return 1 ;; *) return 0 ;; esac; }

# container_id / container_created: the id and the creation time (UTC) of the container.
container_id()      { dock inspect -f '{{.Id}}' "$CONTAINER" 2>/dev/null | tr -d '\r'; }
container_created() { dock inspect -f '{{.Created}}' "$CONTAINER" 2>/dev/null | tr -d '\r'; }

# record_problem: why the pre-seed record ($PRE) does not belong to this container, '' when it
# does. A container made again (scripts/plesk-dev.sh down and up) starts clean, and a record of the
# old one would make unseed restore stale settings. Checked: the container the record names (since
# the review of WP1.6; older records have none), a container created after the record was taken,
# the site id of the recorded domain, and the sites of the panel (the demo subdomains aside).
# Needs panel_login.
record_problem() {
    local domain live_site
    domain=$("$PY" -c "import json,sys; print(json.load(open(sys.argv[1], encoding='utf-8')).get('domain', ''))" "$PRE")
    live_site=$(site_id_of "$domain")
    "$PY" - "$PRE" "$(container_id)" "$(container_created)" "$live_site" "$DEMO_SUBS" \
        "$(dock exec "$CONTAINER" plesk bin site --list 2>/dev/null | tr -d '\r')" <<'PYEOF'
import json, sys
path, live_id, created, live_site, subs, live_sites = sys.argv[1:7]
p = json.load(open(path, encoding="utf-8"))
problems = []
recorded_id = p.get("containerId") or ""
if recorded_id and live_id and recorded_id != live_id:
    problems.append("it was taken from another container (%s; this one is %s)" % (recorded_id[:12], live_id[:12]))
# Both are UTC: compare the seconds as text ("2026-12-15T06:36:02").
if created[:19] and str(p.get("recordedAt", ""))[:19] and created[:19] > str(p.get("recordedAt"))[:19]:
    problems.append("the container was created at %s, after the record (%s)" % (created[:19], str(p.get("recordedAt"))[:19]))
if str(p.get("siteId")) != live_site:
    problems.append("%s is site %s in the panel, the record says %s" % (p.get("domain"), live_site or "(none)", p.get("siteId")))
live = set(line.strip() for line in live_sites.splitlines() if line.strip())
if live:
    recorded = set(p.get("sites") or [])
    demo = set("%s.%s" % (sub, p.get("domain")) for sub in subs.split())
    missing, extra = sorted(recorded - live), sorted(live - recorded - demo)
    if missing or extra:
        problems.append("the sites differ (recorded, not in the panel: %s; in the panel, not recorded: %s)"
                        % (", ".join(missing) or "none", ", ".join(extra) or "none"))
print("; ".join(problems))
PYEOF
}

# panel_login [CUSTOMER]: logs in (administrator, or -user CUSTOMER) and reads the CSRF token.
panel_login() {
    local link page
    if [ -n "${1:-}" ]; then
        link=$(dock exec "$CONTAINER" plesk bin admin --get-login-link -user "$1" -relative-url | tr -d '\r')
    else
        link=$(dock exec "$CONTAINER" plesk bin admin --get-login-link -relative-url | tr -d '\r')
    fi
    curl -s -c "$JAR" -b "$JAR" -L "$PANEL$link" -o /dev/null
    page=$(curl -s -c "$JAR" -b "$JAR" "$PANEL/modules/runway/index.php/overview")
    TOKEN=$(echo "$page" | grep -o 'id="forgery_protection_token" content="[^"]*"' | sed 's/.*content="//;s/"$//')
    [ -n "$TOKEN" ]
}

# deploy_epoch ID: the queue time of the last deploy job of a domain ("None" without one).
deploy_epoch() { get "app/status?site_id=$1" | jexpr "(d['data'].get('deploy') or {}).get('queued_epoch')"; }
# wait_deploy ID [EPOCH_BEFORE]: waits for the deploy job of a domain and prints its final state.
# With EPOCH_BEFORE (deploy_epoch before the request) it first waits until a newer job shows up
# (up to 30 s), so the state of the previous job is never mistaken for the new one; "none" when
# no new job appeared.
wait_deploy() {
    local id=$1 before=${2:-} state="" epoch="" _i
    if [ -n "$before" ]; then
        for _i in $(seq 1 30); do
            epoch=$(deploy_epoch "$id")
            [ "$epoch" != "$before" ] && [ "$epoch" != "None" ] && break
            sleep 1
        done
        if [ "$epoch" = "$before" ] || [ "$epoch" = "None" ]; then echo none; return; fi
    fi
    for _i in $(seq 1 240); do
        state=$(get "app/status?site_id=$id" | jexpr "(d['data'].get('deploy') or {}).get('state')")
        case "$state" in queued|running) sleep 2 ;; *) break ;; esac
    done
    echo "$state"
}
# wait_running ID [SECONDS]: 0 as soon as the service is active (and, for web applications, listening).
wait_running() {
    local id=$1 limit=${2:-60} _i out
    for _i in $(seq 1 "$limit"); do
        out=$(get "app/status?site_id=$id" | jexpr "d['data']['service']['active_state'] == 'active' and (d['data'].get('listen_mode') == 'none' or d['data'].get('listener') == 'ok')")
        [ "$out" = "True" ] && return 0
        sleep 1
    done
    return 1
}
# site_id_of DOMAIN: the Plesk id of a domain from api/overview ('' when the panel does not list it).
site_id_of() {
    local id
    id=$(get overview | "$PY" -c "import json,sys
try:
    print([a['domainId'] for a in json.load(sys.stdin)['data']['apps'] if a['domain'] == sys.argv[1]][0])
except Exception:
    print('')" "$1")
    case "$id" in ''|*[!0-9]*) echo "" ;; *) echo "$id" ;; esac
}
# ui_state_of ID: the state the home shows for a domain.
ui_state_of() { get overview | jexpr "[a['state'] for a in d['data']['apps'] if a['domainId'] == $1][0]"; }
# https_code DOMAIN PATH: HTTP status through nginx inside the container (Host = DOMAIN).
https_code() {
    local ip
    ip=$(dock exec "$CONTAINER" hostname -I | awk '{print $1}')
    dock exec "$CONTAINER" curl -s -k -o /dev/null -w '%{http_code}' --resolve "$1:443:$ip" "https://$1$2"
}
# sub_exists NAME: 0 when the subdomain NAME.$DOMAIN exists.
sub_exists() { dock exec "$CONTAINER" plesk bin subdomain --info "$1" -domain "$DOMAIN" >/dev/null 2>&1; }
