// Copyright 2026 Taiizor. Licensed under the MIT License.

import { NOTIFICATION_EVENTS, SERVER_NOTIFICATION_EVENTS } from './operations';
import { serverCardBody, serverCardById } from './serverCards';
import { PROFILE_FIELDS } from './serverProfiles';

/**
 * The forms of the Server page's policy cards (docs/UI-REDESIGN.md section 3.5): which fields a
 * card's drawer edits, its values from api/settings and the body of its save, which carries only
 * that card's keys (api/settings accepts partial bodies: a key that is missing keeps its value).
 *
 * The fields are flat, with the names of the server's field errors, so that an error stands
 * under its field: the defaults for new applications are "ops_<key>" (the "opsDefaults" object of
 * the API), the server-wide webhook "srv_<key>" (the "serverNotifications" object). A number is
 * held as the text of its input and sent as a number when it is a whole number (the server says
 * what is wrong with anything else).
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/** The operations groups that new applications start with: switches, their numbers and the webhook template. */
const OPS_SWITCHES = ['history', 'diagnostics', 'preflight', 'releases', 'notifications', 'backup', 'restore_start'];
const OPS_NUMBERS = ['history_limit', 'min_free_mb', 'release_limit', 'release_max_mb'];
const OPS_KEYS = [...OPS_SWITCHES, ...OPS_NUMBERS, 'notification_format', 'notification_url', 'notification_events'];
const OPS_DEFAULT_EVENTS = ['deploy_failed', 'health_restart', 'health_paused'];
/** The server-wide webhook (stored by the helper; the secret is write-only). */
const SRV_KEYS = ['notifications', 'notification_format', 'notification_url', 'notification_secret', 'clear_notification_secret', 'notification_events'];
const SRV_DEFAULT_EVENTS = ['deploy_failed', 'health_paused', 'app_crashed', 'app_tampered'];
/** The switches among the plain settings. */
const SWITCHES = ['planPolicies', 'zeroDowntimeCustomers', 'updateCheck', 'updateAuto'];

/** The form fields of each policy card, in the order of its form. */
export const CARD_FIELDS = {
    limits: PROFILE_FIELDS,
    ports: ['portMin', 'portMax'],
    plans: ['planPolicies', 'maxAppsPerSubscription'],
    zerodowntime: ['zeroDowntimeCustomers', 'zeroDowntimeMaxReady', 'zeroDowntimeMaxDrain'],
    defaults: OPS_KEYS.map(key => `ops_${key}`),
    webhook: SRV_KEYS.map(key => `srv_${key}`),
    updates: ['updateCheck', 'updateAuto'],
};

/** The form fields of a card ([] for a card without a form). */
export const cardFields = id => (typeof id === 'string' && has(CARD_FIELDS, id) ? CARD_FIELDS[id] : []);

const asText = value => (value === null || value === undefined ? '' : String(value));
/** An event list in the order the pickers show, without duplicates: ticking and unticking does not reorder it. */
const ordered = (list, order) => {
    const picked = Array.isArray(list) ? list.filter(item => typeof item === 'string') : [];
    const known = order.filter(event => picked.indexOf(event) !== -1);
    return known.concat(picked.filter((event, index) => order.indexOf(event) === -1 && picked.indexOf(event) === index));
};

/**
 * The values of a card's form from the answer of api/settings: numbers as the text of their
 * inputs, switches as booleans, the webhook's secret empty (it is write-only: empty keeps it).
 */
export const cardFormValues = (id, settings) => {
    const data = isObject(settings) ? settings : {};
    const values = {};
    if (id === 'defaults') {
        const ops = isObject(data.opsDefaults) ? data.opsDefaults : {};
        OPS_SWITCHES.forEach(key => { values[`ops_${key}`] = Boolean(ops[key]); });
        OPS_NUMBERS.forEach(key => { values[`ops_${key}`] = asText(ops[key]); });
        values.ops_notification_format = ops.notification_format || 'generic';
        values.ops_notification_url = asText(ops.notification_url);
        values.ops_notification_events = Array.isArray(ops.notification_events) ? ops.notification_events : OPS_DEFAULT_EVENTS;
        return values;
    }
    if (id === 'webhook') {
        const block = isObject(data.serverNotifications) ? data.serverNotifications : {};
        const srv = isObject(block.options) ? block.options : {};
        values.srv_notifications = Boolean(srv.notifications);
        values.srv_notification_format = srv.notification_format || 'generic';
        values.srv_notification_url = asText(srv.notification_url);
        values.srv_notification_secret = '';
        values.srv_clear_notification_secret = false;
        values.srv_notification_events = Array.isArray(srv.notification_events) ? srv.notification_events : SRV_DEFAULT_EVENTS;
        return values;
    }
    cardFields(id).forEach(field => {
        values[field] = SWITCHES.indexOf(field) !== -1 ? Boolean(data[field]) : asText(data[field]);
    });
    return values;
};

/** A card's form values in the shape of the API (lib/serverCards.js compares and sends that shape). */
const apiShape = (id, values) => {
    const form = isObject(values) ? values : {};
    if (id === 'defaults') {
        const ops = {};
        OPS_KEYS.forEach(key => {
            const value = form[`ops_${key}`];
            if (value === undefined) {
                return;
            }
            if (key === 'notification_events') {
                ops[key] = ordered(value, NOTIFICATION_EVENTS);
            } else if (key === 'notification_url') {
                ops[key] = asText(value).trim();
            } else {
                ops[key] = OPS_SWITCHES.indexOf(key) !== -1 ? Boolean(value) : value;
            }
        });
        return { opsDefaults: ops };
    }
    if (id === 'webhook') {
        const srv = {
            notifications: Boolean(form.srv_notifications),
            notification_format: form.srv_notification_format || 'generic',
            notification_url: asText(form.srv_notification_url).trim(),
            notification_events: ordered(form.srv_notification_events, SERVER_NOTIFICATION_EVENTS),
            // Write-only: an empty field keeps the stored secret, a typed one replaces it.
            notification_secret: asText(form.srv_notification_secret),
            clear_notification_secret: Boolean(form.srv_clear_notification_secret),
        };
        return { serverNotifications: srv };
    }
    const plain = {};
    cardFields(id).forEach(field => {
        if (form[field] !== undefined) {
            plain[field] = SWITCHES.indexOf(field) !== -1 ? Boolean(form[field]) : form[field];
        }
    });
    return plain;
};

/**
 * The body of a card's save (POST api/settings): only the keys of that card that changed between
 * the stored values (`before`) and the form (`after`), "opsDefaults" and "serverNotifications"
 * as partial objects; null when nothing changed. Saving a server card never restarts an
 * application within the request.
 */
export const cardBody = (id, before, after) => serverCardBody(serverCardById(id), apiShape(id, before), apiShape(id, after));

/** The form fields of a card that a save would change (the `changed` of its drawer's form). */
export const cardChanges = id => (before, after) => {
    const body = cardBody(id, before, after);
    if (!body) {
        return [];
    }
    const names = [];
    Object.keys(body).forEach(key => {
        if (key === 'opsDefaults' || key === 'serverNotifications') {
            const prefix = key === 'opsDefaults' ? 'ops_' : 'srv_';
            Object.keys(body[key]).forEach(inner => names.push(`${prefix}${inner}`));
        } else {
            names.push(key);
        }
    });
    return names;
};

/** The options of api/settings/test-notification: the typed server webhook (a blank secret uses the stored one). */
export const serverTestOptions = values => {
    const srv = apiShape('webhook', values).serverNotifications;
    return {
        notification_url: srv.notification_url,
        notification_format: srv.notification_format,
        notification_secret: srv.notification_secret,
        clear_notification_secret: srv.clear_notification_secret,
    };
};
