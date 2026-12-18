// Copyright 2026 Taiizor. Licensed under the MIT License.

import { cardFace } from '../lib/catalogue';
import { number } from '../lib/fmt';
import { k } from '../lib/keys';
import { serverCardState, serverCardSummary } from '../lib/serverCards';
import { cardFormValues, cardFields } from '../lib/settings';
import { featureNames, formatText, LIMIT_LABELS, PROFILE_TEXT, SERVER_REASON_TEXT } from './texts';

/**
 * What each card of the Server page shows (docs/UI-REDESIGN.md section 3.5), as data: the rules
 * of lib/serverCards.js give the state and the facts, this module turns them into the badge, at
 * most two lines and the one button of ui/TaskCard.js, and, for "Show all values", every value of
 * a policy card. Texts are locale keys with their parameters; a line is one of
 *
 *   {key, params}            a sentence ("Ports: 1,000"),
 *   {key, list: {name: keys}} a sentence whose parameter is a list of other texts (the features),
 *   {text}                   a value of the system, left to right (an operating system),
 *   {label, time}            a label with a moment ("Last update check" and when),
 *   {label, delivery}        a label with the last delivery of a webhook.
 *
 * The health cards name their state with their main fact ("Found: 13 of 13", "Up to date"); the
 * policy cards with the badges of the catalogue ("On", "Not set up") and their facts as lines.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fact = (facts, id) => facts.filter(item => item.id === id)[0] || null;

/** The badge intent of a reason: an update is news, a failure or a missing tool needs attention. */
const REASON_INTENT = { updateAvailable: 'info' };

const healthBadge = (card, result, ctx) => {
    if (result.state === 'error' && result.reason === 'loadFailed') {
        return { intent: 'danger', key: k('State.loadFailed'), params: {} };
    }
    const facts = serverCardSummary(card, ctx);
    if (result.reason && SERVER_REASON_TEXT[result.reason]) {
        const intent = REASON_INTENT[result.reason] || (result.state === 'notSetUp' ? 'inactive' : (result.state === 'error' ? 'danger' : 'warning'));
        return { intent, key: SERVER_REASON_TEXT[result.reason], params: result.params || {} };
    }
    if (card.id === 'build-tools') {
        const found = fact(facts, 'found');
        return found ? { intent: 'success', key: k('Server.found'), params: { found: number(found.found), total: number(found.total) } } : null;
    }
    if (card.id === 'isolation-tools') {
        const tools = facts.filter(item => item.id === 'bubblewrap' || item.id === 'libseccomp');
        const missing = tools.filter(item => !item.value).map(item => item.id);
        if (missing.length) {
            return { intent: 'inactive', key: SERVER_REASON_TEXT.missing, params: { names: missing } };
        }
        return { intent: 'success', key: k('Server.found'), params: { found: number(tools.length), total: number(tools.length) } };
    }
    if (card.id === 'runway') {
        return isObject(ctx.update) && isObject(ctx.update.latest) ? { intent: 'success', key: k('Overview.updateCurrent'), params: {} } : null;
    }
    // System and load: plain facts, no badge while all is well.
    return null;
};

const healthLines = (card, ctx) => {
    const facts = serverCardSummary(card, ctx);
    if (card.id === 'build-tools') {
        const missing = fact(facts, 'missing');
        const found = fact(facts, 'found');
        return missing && found ? [{ key: k('Server.found'), params: { found: number(found.found), total: number(found.total) } }] : [];
    }
    if (card.id === 'isolation-tools') {
        const deps = isObject(ctx.toolchains) && isObject(ctx.toolchains.isolationDeps) ? ctx.toolchains.isolationDeps
            : (isObject(ctx.server) && isObject(ctx.server.isolationDeps) ? ctx.server.isolationDeps : {});
        return deps.bubblewrap && deps.version ? [{ text: `bubblewrap ${deps.version}` }] : [];
    }
    if (card.id === 'runway') {
        const version = fact(facts, 'version');
        const info = isObject(ctx.update) ? ctx.update : {};
        return [
            version && version.value ? { key: k('Home.server.version'), params: { version: version.value } } : null,
            { label: k('Overview.serverUpdateCheck'), time: info.checkedAt || null },
        ].filter(Boolean);
    }
    if (card.id === 'system') {
        const os = fact(facts, 'os');
        const systemd = fact(facts, 'systemd');
        return [
            os && os.value ? { text: [os.value, os.arch].filter(Boolean).join(', ') } : null,
            systemd && systemd.value ? { text: `systemd ${systemd.value}` } : null,
        ].filter(Boolean);
    }
    if (card.id === 'load') {
        const server = fact(facts, 'serverCpu');
        const apps = fact(facts, 'appsCpu');
        return [
            server && server.value !== null ? { key: k('Server.load.server'), percent: { value: server.value } } : null,
            apps && apps.value !== null ? { key: k('Server.load.apps'), percent: { value: apps.value } } : null,
        ].filter(Boolean);
    }
    return [];
};

/** The button of a health card: "Install missing" or "Install" where something is missing, else "View". */
const healthAction = (card, result) => {
    if (result.state === 'loading') {
        return null;
    }
    if (result.state === 'error' && result.reason === 'loadFailed') {
        return { id: 'retry', label: k('Common.retry') };
    }
    if (card.id === 'build-tools' && result.state === 'attention') {
        return { id: 'install-missing', label: k('Server.installMissing'), primary: true };
    }
    if (card.id === 'isolation-tools' && result.state === 'notSetUp') {
        return { id: 'install', label: k('Toolchains.installBuildDepsConfirm') };
    }
    return { id: 'view', label: k('Ui.view') };
};

const policyLines = (card, ctx) => {
    const facts = serverCardSummary(card, ctx);
    switch (card.id) {
        case 'limits': {
            const profile = fact(facts, 'profile');
            return profile ? [{ key: PROFILE_TEXT[profile.value] || PROFILE_TEXT.custom, params: {} }] : [];
        }
        case 'ports': {
            const range = fact(facts, 'range');
            const ports = fact(facts, 'ports');
            // Port numbers are names, not amounts: no grouping.
            return [
                range ? { key: k('Ui.rangeBetween'), params: { min: String(range.min), max: String(range.max) } } : null,
                ports ? { key: k('Server.ports.count'), params: { count: number(ports.count) } } : null,
            ].filter(Boolean);
        }
        case 'plans': {
            const policies = fact(facts, 'planPolicies');
            const max = fact(facts, 'maxApps');
            return [
                policies ? { key: policies.value ? k('Server.plans.on') : k('Server.plans.off'), params: {} } : null,
                max && max.value > 0 ? { key: k('Server.plans.maxApps'), params: { count: number(max.value) } } : null,
            ].filter(Boolean);
        }
        case 'zerodowntime': {
            const customers = fact(facts, 'customers');
            return customers ? [{ key: customers.value ? k('Server.zeroDowntime.customers') : k('Server.zeroDowntime.adminsOnly'), params: {} }] : [];
        }
        case 'defaults': {
            const features = fact(facts, 'features');
            return features ? [{ key: k('Server.defaults.on'), list: { names: featureNames(features.names) } }] : [{ key: k('Server.defaults.none'), params: {} }];
        }
        case 'webhook': {
            const format = fact(facts, 'format');
            const block = isObject(ctx.settings) && isObject(ctx.settings.serverNotifications) ? ctx.settings.serverNotifications : {};
            return [
                format ? { key: formatText(format.value), params: {} } : null,
                format && isObject(block.last) ? { label: k('Operations.lastNotification'), delivery: block.last } : null,
            ].filter(Boolean);
        }
        case 'updates': {
            const auto = fact(facts, 'auto');
            return fact(facts, 'checks') ? [
                { key: k('Server.updates.checks'), params: {} },
                auto && auto.value ? { key: k('Server.updates.auto'), params: {} } : null,
            ].filter(Boolean) : [];
        }
        default:
            return [];
    }
};

/** The server-wide webhook could not be read (the helper did not answer): its card cannot be edited. */
const webhookUnavailable = (card, ctx) => card.id === 'webhook' && isObject(ctx.settings) && ctx.settings.serverNotifications === null;

/** The state of a card as its face shows it: a webhook that could not be read failed to load. */
const faceState = (card, ctx) => (webhookUnavailable(card, ctx) ? { state: 'error', reason: 'loadFailed', params: {} } : serverCardState(card, ctx));

/**
 * Whether what a card shows could not be loaded (its request failed, or the helper did not answer
 * for the server-wide webhook): the card is an error with "Retry", and its drawer, also when it
 * is opened by its address, says so instead of offering a form without the stored values.
 */
export const cardLoadFailed = (card, ctx) => {
    const result = card ? faceState(card, ctx) : null;
    return Boolean(result) && result.state === 'error' && result.reason === 'loadFailed';
};

/**
 * The face of a server card: {state, loading, badge: {intent, key, params} | null, lines,
 * action: {id, label, primary} | null}.
 */
export const serverFace = (card, ctx) => {
    const result = faceState(card, ctx);
    if (card.group === 'health') {
        return {
            state: result.state,
            loading: result.state === 'loading',
            badge: result.state === 'loading' ? null : healthBadge(card, result, ctx),
            lines: result.state === 'loading' || (result.state === 'error' && result.reason === 'loadFailed') ? [] : healthLines(card, ctx),
            action: healthAction(card, result),
        };
    }
    let button = result.state === 'notSetUp' ? 'setUp' : 'manage';
    if (result.state === 'error' && result.reason === 'loadFailed') {
        button = 'retry';
    }
    const face = cardFace(result, button, card.title);
    const badge = face.badge ? {
        intent: face.badge.intent,
        key: face.badge.text || (result.reason && SERVER_REASON_TEXT[result.reason]) || null,
        params: face.badge.text ? face.badge.params : (result.params || {}),
    } : null;
    return {
        state: face.state,
        loading: face.loading,
        badge: badge && badge.key ? badge : null,
        lines: face.loading || result.state === 'error' ? [] : policyLines(card, ctx),
        action: face.action ? { id: face.action.action, label: face.action.label, primary: false } : null,
    };
};

const SWITCH_VALUE = value => ({ key: value ? k('State.on') : k('State.off'), params: {} });

/** The labels of the plain fields, for "Show all values" and the review of "Edit all policies on one page". */
export const FIELD_LABELS = {
    ...LIMIT_LABELS,
    portMin: k('Settings.portMin'),
    portMax: k('Settings.portMax'),
    planPolicies: k('Settings.planPolicies'),
    maxAppsPerSubscription: k('Settings.maxAppsPerSubscription'),
    zeroDowntimeCustomers: k('Settings.zeroDowntimeCustomers'),
    zeroDowntimeMaxReady: k('Settings.zeroDowntimeMaxReady'),
    zeroDowntimeMaxDrain: k('Settings.zeroDowntimeMaxDrain'),
    updateCheck: k('Settings.updateCheck'),
    updateAuto: k('Settings.updateAuto'),
    ops_history: k('Operations.history'),
    ops_history_limit: k('Operations.history_limit'),
    ops_diagnostics: k('Operations.diagnostics'),
    ops_preflight: k('Operations.preflight'),
    ops_min_free_mb: k('Operations.min_free_mb'),
    ops_releases: k('Operations.releases'),
    ops_release_limit: k('Operations.release_limit'),
    ops_release_max_mb: k('Operations.release_max_mb'),
    ops_notifications: k('Operations.notifications'),
    ops_notification_format: k('Operations.notification_format'),
    ops_notification_url: k('Operations.notification_url'),
    ops_notification_events: k('Ui.webhook.events'),
    ops_backup: k('Operations.backup'),
    ops_restore_start: k('Operations.restore_start'),
    srv_notifications: k('Settings.serverNotifications'),
    srv_notification_format: k('Operations.notification_format'),
    srv_notification_url: k('Operations.notification_url'),
    srv_notification_events: k('Ui.webhook.events'),
};
/** Numbers that are names (ports): shown as they are, without grouping. */
export const RAW_NUMBERS = ['portMin', 'portMax'];

/**
 * "Show all values": every value of a policy card as [{key, label, value}], the value one of
 * {key, params} (a switch, a format), {text} (a number, an address) or {events: [ids]}. The
 * write-only secret and the switch that removes it are no values; empty fields show as "not
 * available" (ui/KeyValueList.js).
 */
export const cardValueItems = (id, settings) => {
    const values = { ...cardFormValues(id, settings) };
    // The automatic installation needs the checks: "Off" while they are off, as its switch in the drawer.
    if (Object.prototype.hasOwnProperty.call(values, 'updateAuto')) {
        values.updateAuto = Boolean(values.updateAuto) && Boolean(values.updateCheck);
    }
    return cardFields(id).filter(field => Object.prototype.hasOwnProperty.call(FIELD_LABELS, field)).map(field => {
        const value = values[field];
        let shown = null;
        if (typeof value === 'boolean') {
            shown = SWITCH_VALUE(value);
        } else if (Array.isArray(value)) {
            shown = { events: value };
        } else if (/_format$/.test(field)) {
            shown = { key: formatText(value), params: {} };
        } else if (value !== '' && value !== null && value !== undefined) {
            shown = { text: RAW_NUMBERS.indexOf(field) === -1 && /^\d+$/.test(String(value)) ? number(Number(value)) : String(value) };
        }
        return { key: field, label: FIELD_LABELS[field], value: shown };
    });
};
