// Copyright 2026 Taiizor. Licensed under the MIT License.

/** Numeric server settings (sent as numbers when they are whole numbers). */
const FIELDS = ['portMin', 'portMax', 'buildTimeout', 'memoryMb', 'cpuPercent', 'tasks',
    'buildMemoryMb', 'buildCpuPercent', 'buildTasks', 'maxAppsPerSubscription', 'zeroDowntimeMaxReady', 'zeroDowntimeMaxDrain'];
/** Switches (booleans): the built-in updater, zero-downtime deployments for customers. */
const SWITCHES = ['updateCheck', 'updateAuto', 'zeroDowntimeCustomers', 'planPolicies'];
/** Operations defaults for new applications, edited as flat "ops_<key>" form values. */
const OPS_BOOLS = ['history', 'diagnostics', 'preflight', 'releases', 'notifications', 'backup', 'restore_start'];
const OPS_NUMS = ['history_limit', 'min_free_mb', 'release_limit', 'release_max_mb'];
const ALL_OPS_KEYS = [...OPS_BOOLS, ...OPS_NUMS, 'notification_format', 'notification_url', 'notification_events'];
const OPS_DEFAULT_EVENTS = ['deploy_failed', 'health_restart', 'health_paused'];
/** Server-wide webhook (stored by the helper; the secret is write-only), edited as "srv_<key>" form values. */
const SRV_KEYS = ['notifications', 'notification_format', 'notification_url', 'notification_secret', 'clear_notification_secret', 'notification_events'];
const SRV_DEFAULT_EVENTS = ['deploy_failed', 'health_paused', 'app_crashed', 'app_tampered'];

/** Every form field of the settings page: field errors of other names are listed above the form. */
export const KNOWN_FIELDS = [...FIELDS, ...SWITCHES, ...ALL_OPS_KEYS.map(key => `ops_${key}`), ...SRV_KEYS.map(key => `srv_${key}`)];

const toNumber = value => {
    const text = String(value).trim();
    return /^-?\d+$/.test(text) ? parseInt(text, 10) : text;
};

/** The answer of api/settings as flat form values (operations defaults "ops_*", server webhook "srv_*"). */
export const toFormValues = data => {
    const ops = (data && data.opsDefaults) || {};
    const flat = { ...data };
    OPS_BOOLS.forEach(key => { flat[`ops_${key}`] = Boolean(ops[key]); });
    OPS_NUMS.forEach(key => { flat[`ops_${key}`] = ops[key] !== undefined ? String(ops[key]) : ''; });
    flat.ops_notification_format = ops.notification_format || 'generic';
    flat.ops_notification_url = ops.notification_url || '';
    flat.ops_notification_events = Array.isArray(ops.notification_events)
        ? ops.notification_events : OPS_DEFAULT_EVENTS;
    const srv = (data && data.serverNotifications && data.serverNotifications.options) || {};
    flat.srv_notifications = Boolean(srv.notifications);
    flat.srv_notification_format = srv.notification_format || 'generic';
    flat.srv_notification_url = srv.notification_url || '';
    flat.srv_notification_secret = '';
    flat.srv_clear_notification_secret = false;
    flat.srv_notification_events = Array.isArray(srv.notification_events) ? srv.notification_events : SRV_DEFAULT_EVENTS;
    return flat;
};

/** The server-wide webhook part of a settings body: a blank secret keeps the stored one. */
export const serverNotificationsBody = values => {
    const body = {
        notifications: Boolean(values.srv_notifications),
        notification_format: values.srv_notification_format || 'generic',
        notification_url: String(values.srv_notification_url || '').trim(),
        notification_events: Array.isArray(values.srv_notification_events) ? values.srv_notification_events : [],
    };
    if (values.srv_notification_secret) {
        body.notification_secret = values.srv_notification_secret;
    }
    if (values.srv_clear_notification_secret) {
        body.clear_notification_secret = true;
    }
    return body;
};

/** The options of api/settings/test-notification: the typed server webhook (a blank secret uses the stored one). */
export const serverTestOptions = values => {
    const body = serverNotificationsBody(values);
    return {
        notification_url: body.notification_url,
        notification_format: body.notification_format,
        notification_secret: body.notification_secret || '',
        clear_notification_secret: Boolean(body.clear_notification_secret),
    };
};

/** Numeric strings become numbers, switches booleans; anything else is sent as typed (the server validates). */
export const toBody = (values, withServerNotifications) => {
    const body = {};
    FIELDS.forEach(key => {
        if (values[key] === undefined) {
            return;
        }
        body[key] = toNumber(values[key]);
    });
    SWITCHES.forEach(key => {
        if (values[key] !== undefined) {
            body[key] = Boolean(values[key]);
        }
    });
    const ops = {};
    OPS_BOOLS.forEach(key => {
        if (values[`ops_${key}`] !== undefined) {
            ops[key] = Boolean(values[`ops_${key}`]);
        }
    });
    OPS_NUMS.forEach(key => {
        const raw = values[`ops_${key}`];
        if (raw !== undefined) {
            ops[key] = toNumber(raw);
        }
    });
    if (values.ops_notification_format !== undefined) {
        ops.notification_format = values.ops_notification_format;
    }
    if (values.ops_notification_url !== undefined) {
        ops.notification_url = values.ops_notification_url;
    }
    if (Array.isArray(values.ops_notification_events)) {
        ops.notification_events = values.ops_notification_events;
    }
    body.opsDefaults = ops;
    if (withServerNotifications) {
        body.serverNotifications = serverNotificationsBody(values);
    }
    return body;
};

/** The messages of field errors that belong to no field of the form (shown above it). */
export const unknownFieldErrors = error => (error && error.fieldErrors
    ? Object.keys(error.fieldErrors).filter(key => KNOWN_FIELDS.indexOf(key) === -1)
        .map(key => [].concat(error.fieldErrors[key]).join(' '))
    : []);

/** An event list with one event checked or unchecked (a missing list counts as empty). */
export const toggleEvent = (list, event, checked) => {
    const picked = Array.isArray(list) ? list : [];
    return checked ? [...picked, event] : picked.filter(item => item !== event);
};
