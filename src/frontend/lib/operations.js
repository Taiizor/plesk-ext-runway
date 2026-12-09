// Copyright 2026 Taiizor. Licensed under the MIT License.

import { formatTime } from './format';

const PATH_FIELDS = ['shared_paths', 'exclude_paths'];
const NUMBER_FIELDS = ['history_limit', 'min_free_mb', 'release_limit', 'release_max_mb'];
/** Never copied from server defaults: the stored secret belongs to the domain. */
const SECRET_FIELDS = ['notification_secret', 'clear_notification_secret', 'has_notification_secret'];

/** Webhook payload formats and selectable events (the PHP settings and the helper validate the same lists). */
export const NOTIFICATION_FORMATS = ['generic', 'slack', 'discord', 'telegram', 'teams', 'google_chat', 'ntfy'];
export const NOTIFICATION_EVENTS = ['deploy_started', 'deploy_succeeded', 'deploy_failed', 'health_restart', 'health_paused',
    'health_recovered', 'app_start', 'app_stop', 'app_crashed', 'app_tampered', 'recovery_restored', 'memory_high', 'cpu_high',
    'schedule_failed'];
/** The server-wide webhook also offers the server events, which have no domain. */
export const SERVER_NOTIFICATION_EVENTS = [...NOTIFICATION_EVENTS, 'disk_low'];

const URL_PLACEHOLDERS = {
    slack: 'https://hooks.slack.com/services/<T>/<B>/<TOKEN>',
    discord: 'https://discord.com/api/webhooks/<ID>/<TOKEN>',
    telegram: 'https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<ID>',
    teams: 'https://<…>.environment.api.powerplatform.com/…/workflows/<ID>/triggers/manual/paths/invoke?…',
    google_chat: 'https://chat.googleapis.com/v1/spaces/<SPACE>/messages?key=<KEY>&token=<TOKEN>',
    ntfy: 'https://ntfy.sh/<topic>',
};

export const notificationPlaceholder = format => URL_PLACEHOLDERS[format] || 'https://example.com/runway';

/** Public helper settings become editable values; an existing signing secret is never returned. */
export const operationsValues = options => ({
    ...options,
    shared_paths: (options.shared_paths || []).join('\n'),
    exclude_paths: (options.exclude_paths || []).join('\n'),
    notification_format: options.notification_format || 'generic',
    notification_secret: '',
    clear_notification_secret: false,
});

/**
 * Server defaults loaded into the edited form. The form already holds editable values (paths as
 * text), so only the fields the defaults contain change, converted the same way; secrets never.
 */
export const applyOperationDefaults = (values, defaults) => {
    const result = { ...values };
    Object.keys(defaults || {}).forEach(key => {
        if (!(key in values) || SECRET_FIELDS.includes(key)) {
            return;
        }
        const value = defaults[key];
        if (PATH_FIELDS.includes(key)) {
            result[key] = Array.isArray(value) ? value.join('\n') : String(value || '');
        } else {
            result[key] = Array.isArray(value) ? [...value] : value;
        }
    });
    return result;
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

export const operationsBody = values => {
    const result = { ...values };
    delete result.has_notification_secret;
    PATH_FIELDS.forEach(key => {
        result[key] = String(values[key] || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    });
    NUMBER_FIELDS.forEach(key => {
        const value = String(values[key]).trim();
        result[key] = /^\d+$/.test(value) ? Number(value) : value;
    });
    return result;
};

/** Recovery is configuration only; reject oversized input before parsing it in the panel. */
export const recoveryBundle = text => {
    if (typeof text !== 'string' || new TextEncoder().encode(text).length > 512 * 1024) {
        throw new Error('Invalid recovery data');
    }
    const bundle = JSON.parse(text);
    if (!bundle || bundle.schema !== 1 || !bundle.application || !bundle.operations) {
        throw new Error('Invalid recovery data');
    }
    return bundle;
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
