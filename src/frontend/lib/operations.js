// Copyright 2026 Taiizor. Licensed under the MIT License.

import { formatTime } from './format';
import { comparable } from './saveValues';

const PATH_FIELDS = ['shared_paths', 'exclude_paths'];
/** Never copied from server defaults: the stored secret belongs to the domain. */
const SECRET_FIELDS = ['notification_secret', 'clear_notification_secret', 'has_notification_secret'];

/**
 * The option keys of each card of api/app/operations (docs/UI-REDESIGN.md sections 3.3 and 7.8):
 * the fields of the card's form and the only keys its save sends (the helper merges them with the
 * stored options). `min_free_mb` belongs to the preflight card; the releases card shows it read only.
 */
export const OPERATION_CARDS = {
    history: ['history', 'history_limit'],
    preflight: ['diagnostics', 'preflight', 'min_free_mb'],
    releases: ['releases', 'shared_paths', 'exclude_paths', 'release_limit', 'release_max_mb'],
    notifications: ['notifications', 'notification_format', 'notification_url', 'notification_secret', 'clear_notification_secret', 'notification_events'],
    backup: ['backup', 'backup_secrets', 'restore_start'],
};

/**
 * The helper's own defaults of the options (helper/operations/config.py ops_defaults(); a test of
 * tests/test_operations.py keeps the two equal): what an option is when a restored recovery file
 * leaves it out, since the helper validates the file's options on top of them (ops_check_import()).
 */
export const OPERATION_DEFAULTS = Object.freeze({
    history: false,
    history_limit: 20,
    diagnostics: false,
    preflight: false,
    min_free_mb: 256,
    releases: false,
    release_limit: 3,
    release_max_mb: 2048,
    shared_paths: [],
    exclude_paths: ['.git', '.runway'],
    notifications: false,
    notification_format: 'generic',
    notification_url: '',
    notification_secret: '',
    notification_events: ['deploy_failed', 'health_restart', 'health_paused'],
    backup: false,
    backup_secrets: false,
    restore_start: false,
});

/** Webhook payload formats and selectable events (the PHP settings and the helper validate the same lists). */
export const NOTIFICATION_FORMATS = ['generic', 'slack', 'discord', 'telegram', 'teams', 'google_chat', 'ntfy'];
export const NOTIFICATION_EVENTS = ['deploy_started', 'deploy_succeeded', 'deploy_failed', 'health_restart', 'health_paused',
    'health_recovered', 'app_start', 'app_stop', 'app_crashed', 'app_tampered', 'recovery_restored', 'memory_high', 'cpu_high',
    'schedule_failed'];
/** The server-wide webhook also offers the server events, which have no domain. */
export const SERVER_NOTIFICATION_EVENTS = [...NOTIFICATION_EVENTS, 'disk_low'];

/**
 * The four groups of an application's events in the notifications card (section 3.3; their titles
 * are the consumer's keys): deployments, the health check, the application itself (its lifecycle,
 * a restore and its scheduled tasks), resource usage.
 */
export const EVENT_GROUPS = [
    { key: 'deployments', events: ['deploy_started', 'deploy_succeeded', 'deploy_failed'] },
    { key: 'health', events: ['health_restart', 'health_paused', 'health_recovered'] },
    { key: 'application', events: ['app_start', 'app_stop', 'app_crashed', 'app_tampered', 'recovery_restored', 'schedule_failed'] },
    { key: 'resources', events: ['memory_high', 'cpu_high'] },
];

/** "Failures only": the events that report something that went wrong. */
export const FAILURE_EVENTS = ['deploy_failed', 'health_restart', 'health_paused', 'app_crashed', 'app_tampered', 'memory_high', 'cpu_high', 'schedule_failed'];

const URL_PLACEHOLDERS = {
    slack: 'https://hooks.slack.com/services/<T>/<B>/<TOKEN>',
    discord: 'https://discord.com/api/webhooks/<ID>/<TOKEN>',
    telegram: 'https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<ID>',
    teams: 'https://<…>.environment.api.powerplatform.com/…/workflows/<ID>/triggers/manual/paths/invoke?…',
    google_chat: 'https://chat.googleapis.com/v1/spaces/<SPACE>/messages?key=<KEY>&token=<TOKEN>',
    ntfy: 'https://ntfy.sh/<topic>',
};

export const notificationPlaceholder = format => URL_PLACEHOLDERS[format] || 'https://example.com/runway';

/**
 * "Fill from server defaults" of one operations card (section 2.6; administrators, who get the
 * answer's `serverDefaults`): the card's fields whose server default differs from what the form
 * holds, compared as the save compares them (paths as lists, the events as a set), as
 * [{field, from, to}] in the order of `fields`; `to` is the default as the form holds it (paths
 * one per line). A field the defaults do not name, and the signing secret, never change.
 */
export const defaultsChanges = (values, defaults, fields) => {
    const current = values && typeof values === 'object' ? values : {};
    const source = defaults && typeof defaults === 'object' && !Array.isArray(defaults) ? defaults : {};
    return (Array.isArray(fields) ? fields : []).filter(field => !SECRET_FIELDS.includes(field)
        && Object.prototype.hasOwnProperty.call(source, field) && Object.prototype.hasOwnProperty.call(current, field))
        .map(field => {
            const value = source[field];
            let to;
            if (PATH_FIELDS.includes(field)) {
                to = Array.isArray(value) ? value.join('\n') : String(value || '');
            } else {
                to = Array.isArray(value) ? [...value] : value;
            }
            return { field, from: current[field], to };
        })
        .filter(change => comparable(change.field, change.from) !== comparable(change.field, change.to));
};

/**
 * What "Undo" after a fill puts back: the changes of the fill ([{field, from, to}]) whose field
 * still holds the filled value, as [{field, value}] with the value before the fill. A field the
 * user has edited since keeps the edit.
 */
export const undoDefaults = (values, changes) => {
    const current = values && typeof values === 'object' ? values : {};
    return (Array.isArray(changes) ? changes : [])
        .filter(change => comparable(change.field, current[change.field]) === comparable(change.field, change.to))
        .map(change => ({ field: change.field, value: Array.isArray(change.from) ? [...change.from] : change.from }));
};

/** The audit events this version names (an event of a newer helper shows as code): the webhook's events and a command's run. */
export const ACTIVITY_EVENTS = [...SERVER_NOTIFICATION_EVENTS, 'app_task'];

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const textOf = value => (value === null || value === undefined ? '' : String(value));
const timeValue = value => {
    const parsed = Date.parse(textOf(value));
    return Number.isNaN(parsed) ? null : parsed;
};

/**
 * Why a retained release cannot be rolled back to, besides the task's own reason: the helper
 * refuses a release built with another runtime or toolchain (and another start command, which
 * only it can compare). null when it can.
 */
export const releaseMismatch = (release, config) => {
    const current = isRecord(config) ? config : {};
    if (!isRecord(release) || !release.runtime) {
        return null;
    }
    return textOf(release.runtime) !== textOf(current.runtime) || textOf(release.toolchain) !== textOf(current.toolchain) ? 'otherRuntime' : null;
};

/**
 * What the history of the Deployments tab lists (docs/UI-REDESIGN.md section 6.2): "history" while
 * the deployment records are kept (with the releases joined to them), "releases" while only the
 * releases are kept (the table lists them), "off" while neither is.
 */
export const historyMode = answer => {
    const options = isRecord(answer) && isRecord(answer.options) ? answer.options : {};
    if (options.history) {
        return 'history';
    }
    return options.releases ? 'releases' : 'off';
};

/**
 * The rows of the history table of the Deployments tab (docs/UI-REDESIGN.md section 6.2), newest
 * first: one row per deployment record with the retained release it ran (`release` of the record:
 * the release a build or a download created, the one a rollback activated, the one a restart
 * restarted; null where that release is not retained any more, was never made, or the releases are
 * off), and one row of its own for every retained release that no record names (built before the
 * history was on, or older than the records kept), so that each retained release can be reached.
 * While only the releases are kept, the rows are the releases. A row: {key, kind ("deployment" or
 * "release"), id, entry (the record or null), release (the release or null), time}.
 */
export const historyRows = answer => {
    const data = isRecord(answer) ? answer : {};
    const mode = historyMode(data);
    const releases = mode !== 'off' && isRecord(data.options) && data.options.releases && Array.isArray(data.releases)
        ? data.releases.filter(release => isRecord(release) && release.id) : [];
    const records = mode === 'history' && Array.isArray(data.history) ? data.history.filter(entry => isRecord(entry) && entry.id) : [];
    const byId = {};
    releases.forEach(release => {
        byId[textOf(release.id)] = release;
    });
    const named = {};
    const rows = records.map(entry => {
        const own = typeof entry.release === 'string' && Object.prototype.hasOwnProperty.call(byId, entry.release) ? byId[entry.release] : null;
        if (own) {
            named[own.id] = true;
        }
        return { key: `deployment-${entry.id}`, kind: 'deployment', id: textOf(entry.id), entry, release: own, time: entry.started_at || entry.finished_at || null };
    });
    releases.filter(release => !named[release.id]).forEach(release => {
        rows.push({ key: `release-${release.id}`, kind: 'release', id: textOf(release.id), entry: null, release, time: release.created_at || null });
    });
    // Newest first; a row without a readable time keeps its place after the others (the sort is stable).
    return rows.map((row, index) => ({ row, index, at: timeValue(row.time) }))
        .sort((a, b) => {
            if (a.at === null || b.at === null) {
                return a.at === null && b.at === null ? a.index - b.index : (a.at === null ? 1 : -1);
            }
            return b.at - a.at || a.index - b.index;
        })
        .map(item => item.row);
};

/**
 * Whether a row of the history offers "Roll back" (docs/UI-REDESIGN.md sections 6.2 and 8.8):
 * {offer, reason}. offer "none": the row has no retained release (nothing to activate); "active":
 * its release runs now (the row says "Active"); "disabled": the button is there and says why
 * (reason "otherRuntime": the release was built with another runtime or toolchain; "task": the
 * task cannot run now, `taskReason` names why, e.g. a running deployment); "offered": it can be
 * used, and opens the question for that release. `available` and `taskReason` are taskState()
 * of the task "rollback".
 */
export const rollbackOffer = (row, { config = null, available = false, taskReason = null } = {}) => {
    const release = isRecord(row) && isRecord(row.release) ? row.release : null;
    if (!release) {
        return { offer: 'none', reason: null };
    }
    if (release.active) {
        return { offer: 'active', reason: null };
    }
    if (releaseMismatch(release, config)) {
        return { offer: 'disabled', reason: 'otherRuntime' };
    }
    return available ? { offer: 'offered', reason: null } : { offer: 'disabled', reason: 'task', taskReason: taskReason || 'loading' };
};

/** The event types the activity can be filtered by: those of the known events that occur, in the order of ACTIVITY_EVENTS, and the one asked for. */
export const activityTypes = (events, current = null) => {
    const seen = {};
    (Array.isArray(events) ? events : []).forEach(event => {
        if (isRecord(event)) {
            seen[textOf(event.event)] = true;
        }
    });
    return ACTIVITY_EVENTS.filter(type => seen[type] || type === current);
};

/** The audit events of one type (all of them for none), newest first as the helper keeps them. */
export const activityOf = (events, type = null) => (Array.isArray(events) ? events : [])
    .filter(event => isRecord(event) && event.id && (!type || textOf(event.event) === type));

/** The kinds of a deployment record (helper ops_begin()), and the titles of an application that was stopped. */
const HISTORY_MODES = ['build', 'restart', 'rollback', 'fetch'];
const HISTORY_STOPPED = { build: 'deploy_build_only', restart: 'deploy_restart_skipped', rollback: 'deploy_rollback_only', fetch: 'deploy_fetch_only' };

/**
 * The title of a deployment record, as its job is titled (`Common.jobTitle.*`): for an application
 * that was stopped, the build or fetch did not start it and a restart was skipped (`stopped` of
 * the record; older records have none). null for a kind this version does not know.
 */
export const deploymentTitleKey = entry => {
    if (!entry || HISTORY_MODES.indexOf(entry.mode) === -1) {
        return null;
    }
    return `Common.jobTitle.${entry.stopped === true ? HISTORY_STOPPED[entry.mode] : `deploy_${entry.mode}`}`;
};

/** The last delivery record of a webhook as {ok, status, reason, attempts, event}. */
export const notificationOutcome = record => {
    if (!record || typeof record !== 'object') {
        return null;
    }
    const ok = record.state === 'succeeded';
    const status = Number.isInteger(record.status) ? record.status : null;
    return {
        ok,
        status,
        reason: ok ? '' : (status ? `HTTP ${status}` : String(record.error || '')),
        attempts: Number.isInteger(record.attempts) ? record.attempts : 1,
        event: SERVER_NOTIFICATION_EVENTS.includes(record.event) ? record.event : null,
    };
};

/** "Delivered (HTTP 204)" or "Delivery failed: HTTP 404 (×3)" for a stored delivery record. */
export const deliveryText = (translate, record) => {
    const outcome = notificationOutcome(record);
    if (!outcome) {
        return '';
    }
    const text = outcome.ok
        ? translate('Operations.testNotificationOk', { status: String(outcome.status || 200) })
        : [translate('Operations.testNotificationFailed'), outcome.reason].filter(Boolean).join(': ');
    const parts = [formatTime(record.time), outcome.event ? translate(`Operations.events.${outcome.event}`) : null,
        outcome.attempts > 1 ? `${text} (×${outcome.attempts})` : text];
    return parts.filter(Boolean).join(' — ');
};

export const downloadJson = (name, data) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};
