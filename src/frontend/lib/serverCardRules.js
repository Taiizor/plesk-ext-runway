// Copyright 2026 Taiizor. Licensed under the MIT License.

import { buildTools, runtimesReady } from './serverCardRegistry';
import { FACTORY_LIMITS, matchingProfile, PROFILE_FIELDS, sameLimits } from './serverProfiles';

/**
 * The rules every card of the Server page shares (docs/UI-REDESIGN.md sections 3.4 and 3.5): its
 * state with loading and a failed answer, its summary, the body of a policy card's save, the
 * first-run "Server setup" list and the two administrator shortcuts of the home. Part of
 * lib/serverCards.js, which exports it with the registry and the resource profiles.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

/** The settings that are whole numbers (Modules_Runway_Settings), and the ones inside "opsDefaults". */
const NUMBER_FIELDS = [...PROFILE_FIELDS, 'portMin', 'portMax', 'maxAppsPerSubscription', 'zeroDowntimeMaxReady', 'zeroDowntimeMaxDrain'];
const NUMBER_OPTIONS = ['history_limit', 'min_free_mb', 'release_limit', 'release_max_mb'];

/**
 * A number field as the API holds it: a whole number typed into a form ("0", " 512 ") is that
 * number. Anything else stays as typed, so that the server says what is wrong with it. Only the
 * fields named above are read this way: a signing secret made of digits is a text.
 */
const numberValue = (key, value, numbers) => (
    numbers.indexOf(key) !== -1 && typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? parseInt(value, 10) : value
);

const gap = (ctx, name) => {
    if (ctx.errors[name]) {
        return { state: 'error', reason: 'loadFailed' };
    }
    return isObject(ctx[name]) ? null : { state: 'loading' };
};

/** The state of a server card: {state, reason, params} ("loading" and "error"/"loadFailed" like lib/cards.js). */
export const serverCardState = (card, ctx) => {
    const done = (state, reason = null, params = {}) => ({ state, reason, params });
    if (!card) {
        return done('error', 'unknown');
    }
    const missing = card.needs ? gap(ctx, card.needs) : null;
    if (missing) {
        return done(missing.state, missing.reason || null);
    }
    const own = card.state(ctx);
    return typeof own === 'string' ? done(own) : done(own.state, own.reason || null, own.params || {});
};

/** The facts of a collapsed server card, [] while its data is missing. */
export const serverCardSummary = (card, ctx) => (!card || (card.needs && gap(ctx, card.needs)) ? [] : card.summary(ctx));

/**
 * The body of a policy card's save: only the keys of the card that changed ("opsDefaults" and
 * "serverNotifications" as partial objects with their changed keys). null when nothing changed.
 * A number field is compared and sent as a number, whether the form holds it as a number or as
 * the text of an input: a stored 0 and a typed "0" are the same value, and a typed "512" is
 * sent as 512. Saving a server card never restarts an application within the request.
 */
export const serverCardBody = (card, before, after) => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const body = {};
    (card && card.endpoint === 'settings' ? card.fields : []).forEach(field => {
        const prev = numberValue(field, isObject(before) ? before[field] : undefined, NUMBER_FIELDS);
        const next = numberValue(field, isObject(after) ? after[field] : undefined, NUMBER_FIELDS);
        if (next === undefined || same(prev, next)) {
            return;
        }
        if (isObject(next)) {
            const part = {};
            Object.keys(next).forEach(key => {
                const value = numberValue(key, next[key], NUMBER_OPTIONS);
                if (!isObject(prev) || !same(numberValue(key, prev[key], NUMBER_OPTIONS), value)) {
                    part[key] = value;
                }
            });
            if (Object.keys(part).length) {
                body[field] = part;
            }
        } else {
            body[field] = next;
        }
    });
    return Object.keys(body).length ? body : null;
};

/**
 * The first-run "Server setup" list: {items, done, total, complete, show}. Items 1 and 2 are
 * derived from data (build tools found, a runtime installed); item 3 is done once the limits
 * are one of the profiles or no longer the factory values; item 4 ("Let customers use Runway")
 * is ticked by "Got it", which dismisses the list (the account preference `serverSetup`). The
 * list shows while it is neither complete nor dismissed; "View options" brings it back.
 * `done` of an item is null while its data is not there.
 */
export const serverSetup = ctx => {
    const dismissed = ctx.prefs.serverSetup === 'dismissed';
    const tools = buildTools(ctx);
    const ready = runtimesReady(ctx.toolchains);
    const settings = isObject(ctx.settings) ? ctx.settings : null;
    const items = [
        { id: 'buildTools', done: tools ? tools.missing.length === 0 : null },
        { id: 'runtime', done: ready === null ? null : ready > 0 },
        { id: 'profile', done: dismissed ? true : (settings ? (matchingProfile(settings) !== 'custom' || !sameLimits(settings, FACTORY_LIMITS)) : null) },
        { id: 'customers', done: dismissed },
    ];
    const complete = items.every(item => item.done === true);
    return {
        items,
        done: items.filter(item => item.done === true).length,
        total: items.length,
        complete,
        show: !dismissed && !complete,
    };
};

/**
 * The "Server" shortcut of the home: {state, issue, params, intent, setup}.
 * state "loading" until the server facts are there, and while the first-run list is open and
 * the parts that decide its items are still on their way; "issue" with the first open one of:
 * missing build tools, an available update, SELinux enforcing, a failed update; "setup" while
 * the first-run list is open and none of them is ("Server setup: 2 of 4"; a part that failed to
 * load leaves the list out); otherwise "ok" (with the Runway version).
 *
 * The open list does not hide an issue (the review of WP2.3: every administrator starts with it
 * open, so an available or failed update, or SELinux, would show nowhere on the home): the issue
 * is the state and `setup` still has the count ({done, total}) for a line of its own. Only the
 * missing build tools give way to the list, whose first item they are.
 */
export const serverShortcut = ctx => {
    const result = (state, intent, issue = null, params = {}, setup = null) => ({ state, intent, issue, params, setup });
    if (!isObject(ctx.server) && !isObject(ctx.update)) {
        return result('loading', 'inactive');
    }
    const version = isObject(ctx.update) ? text(ctx.update.installed) : '';
    const setup = serverSetup(ctx);
    const unknown = setup.items.some(item => item.done === null);
    if (setup.show && unknown && !Object.keys(ctx.errors).some(name => ctx.errors[name])) {
        return result('loading', 'inactive');
    }
    const open = setup.show && !unknown;
    const count = open ? { done: setup.done, total: setup.total } : null;
    const tools = buildTools(ctx);
    if (!open && tools && tools.missing.length) {
        return result('issue', 'warning', 'buildToolsMissing', { names: tools.missing, version });
    }
    if (isObject(ctx.update) && ctx.update.available) {
        const latest = isObject(ctx.update.latest) ? ctx.update.latest : {};
        return result('issue', 'info', 'updateAvailable', { version: text(latest.full || latest.version) }, count);
    }
    if (isObject(ctx.server) && ctx.server.selinux === 'enforcing') {
        return result('issue', 'warning', 'selinux', { version }, count);
    }
    if (isObject(ctx.update) && ctx.update.lastFailedVersion) {
        return result('issue', 'danger', 'updateFailed', { version: text(ctx.update.lastFailedVersion) }, count);
    }
    if (open) {
        return result('setup', 'info', null, { version }, count);
    }
    return result('ok', 'success', null, { version });
};

/** The "Install a runtime" shortcut: {ready, intent}; a warning while no toolchain is installed. */
export const runtimeShortcut = ctx => {
    const ready = runtimesReady(ctx.toolchains);
    return { ready, intent: ready === null ? 'inactive' : (ready > 0 ? 'success' : 'warning') };
};
