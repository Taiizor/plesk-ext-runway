// Copyright 2026 Taiizor. Licensed under the MIT License.

import { asksBeforeRestart } from './appActions';
import { attentionOf, describeRow } from './appStatus';
import { storageKey } from './usePrefs';

/**
 * The rules of the Runway home (docs/UI-REDESIGN.md section 2.3) that are not the list itself
 * (lib/overview.js): which state the page is in, the task shortcuts and their states, the first-run
 * steps, the remembered list query, the selection over pages, the columns a width leaves, the row
 * menu and the actions of the attention queue. Pure functions that return ids; the texts are
 * attached by home/texts.js.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const rowsOf = apps => (Array.isArray(apps) ? apps.filter(isObject) : []);

// ---------------------------------------------------------------------------------------------
// The state of the page
// ---------------------------------------------------------------------------------------------

/**
 * What the home shows once its data is there: "noDomains" (nothing with web hosting that the user
 * may manage), "firstRun" (domains, but no application yet: the step cards) or "list".
 */
export const homeState = apps => {
    const rows = rowsOf(apps);
    if (!rows.length) {
        return 'noDomains';
    }
    return rows.some(row => row.configured) ? 'list' : 'firstRun';
};

/**
 * A customer with a single manageable domain gets no shortcut row and no filter bar: the page is
 * that one row with its state and next step (section 10).
 */
export const singleDomain = (apps, isAdmin) => !isAdmin && rowsOf(apps).length === 1;

// ---------------------------------------------------------------------------------------------
// Task shortcuts (section 3.4)
// ---------------------------------------------------------------------------------------------

/**
 * The "Add an application" shortcut: {hidden, limit}. Hidden when no domain without an
 * application is left. `limit` is the application limit (A11, the "appLimit" of a row of
 * api/overview) when every domain without an application belongs to a subscription that has
 * reached it: the button is disabled then and says so; null otherwise.
 */
export const addShortcut = apps => {
    const open = rowsOf(apps).filter(row => !row.configured);
    if (!open.length) {
        return { hidden: true, limit: null };
    }
    const full = row => isObject(row.appLimit) && Number.isInteger(row.appLimit.max) && Number.isInteger(row.appLimit.used)
        && row.appLimit.used >= row.appLimit.max;
    if (!open.every(full)) {
        return { hidden: false, limit: null };
    }
    return { hidden: false, limit: Math.min(...open.map(row => row.appLimit.max)) };
};

/**
 * The "Needs attention" shortcut: {count, single}; `single` is the one application when there is
 * exactly one, which "Show" then opens instead of filtering the list.
 */
export const attentionShortcut = apps => {
    const rows = rowsOf(apps).filter(row => row.configured && attentionOf(describeRow(row)));
    return { count: rows.length, single: rows.length === 1 ? rows[0] : null };
};

/**
 * The shortcuts of the row, in their order: "add" (unless hidden), "attention", and for
 * administrators "runtime" and "server". `narrow`: below 768 px only "add" and "attention"
 * show, the rest behind "More shortcuts" (`more`).
 */
export const shortcutIds = ({ isAdmin = false, apps = [], narrow = false, expanded = false } = {}) => {
    const all = [];
    if (!addShortcut(apps).hidden) {
        all.push('add');
    }
    all.push('attention');
    if (isAdmin) {
        all.push('runtime', 'server');
    }
    const first = all.filter(id => id === 'add' || id === 'attention');
    const rest = all.filter(id => first.indexOf(id) === -1);
    if (!narrow || expanded || !rest.length) {
        return { shown: all, more: false };
    }
    return { shown: first, more: true };
};

/**
 * The context of lib/serverCards.js serverShortcut() as the home has it: the server facts and
 * api/update, and for the first-run "Server setup" list of the Server page (whose "Got it" ends
 * it: the account preference `serverSetup`) the installed toolchains and api/settings, which the
 * home reads only while the list is open. `errors` names the parts that failed to load.
 */
export const serverShortcutCtx = ({ server, update, toolchains = null, settings = null, prefs = null, errors = null }) => ({
    server: isObject(server) ? server : undefined,
    update: isObject(update) ? update : undefined,
    toolchains: isObject(toolchains) ? toolchains : undefined,
    settings: isObject(settings) ? settings : undefined,
    metrics: undefined,
    prefs: isObject(prefs) ? prefs : {},
    errors: isObject(errors) ? errors : {},
});

// ---------------------------------------------------------------------------------------------
// First run
// ---------------------------------------------------------------------------------------------

/**
 * The step cards of a server without any application: {id, done} in their order. Administrators:
 * install a runtime (done once one is ready; null while unknown), add an application, open the
 * site. Customers: add an application, upload the code, open the site.
 */
export const firstRunSteps = ({ isAdmin = false, ready = null } = {}) => (isAdmin
    ? [{ id: 'runtime', done: ready === null ? null : ready > 0 }, { id: 'add', done: false }, { id: 'open', done: false }]
    : [{ id: 'add', done: false }, { id: 'upload', done: false }, { id: 'open', done: false }]);

// ---------------------------------------------------------------------------------------------
// The remembered list query (section 2.2, "Returning to the list")
// ---------------------------------------------------------------------------------------------

/** The list parameters the home remembers for the page session; a bare /overview restores them. */
export const REMEMBERED_PARAMS = ['state', 'q', 'runtime', 'toolchain', 'pending', 'sort', 'dir', 'page'];
/** The parameters whose change selects other rows: the selection is cleared when one changes. */
export const FILTER_PARAMS = ['state', 'q', 'runtime', 'toolchain', 'owner', 'pending'];
/** The value of each remembered parameter that is not written down (the defaults of the URL table). */
const DEFAULTS = { state: 'all', q: '', runtime: null, toolchain: null, pending: false, sort: 'attention', dir: 'asc', page: 1 };

const sameValue = (a, b) => (a === null || a === undefined || a === '' ? (b === null || b === undefined || b === '' || b === false) : a === b);

/** Whether an address names a list parameter (then it is not a bare /overview). */
export const hasListParams = search => {
    const query = new URLSearchParams(typeof search === 'string' ? search : '');
    return REMEMBERED_PARAMS.concat(['per', 'owner']).some(name => query.has(name));
};

/** The part of the URL state that differs from the defaults, as `setUrl()` takes it. */
export const rememberedQuery = url => {
    const out = {};
    REMEMBERED_PARAMS.forEach(name => {
        const value = isObject(url) ? url[name] : undefined;
        if (value !== undefined && !sameValue(DEFAULTS[name], value) && !sameValue(value, DEFAULTS[name])) {
            out[name] = value;
        }
    });
    return out;
};

/**
 * The remembered query of the account (`sessionStorage` under runway.<userKey>.list), or null.
 * Only the remembered parameters with plain values are taken.
 */
export const readListMemory = (storage, userKey) => {
    const key = storageKey(userKey, 'list');
    if (!storage || !key) {
        return null;
    }
    try {
        const stored = JSON.parse(storage.getItem(key) || 'null');
        if (!isObject(stored)) {
            return null;
        }
        const out = {};
        REMEMBERED_PARAMS.forEach(name => {
            const value = stored[name];
            if (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) {
                out[name] = value;
            }
        });
        return Object.keys(out).length ? out : null;
    } catch (_error) {
        return null;
    }
};

/** Keeps the query of the list (only what differs from the defaults); forgets it when nothing does. */
export const writeListMemory = (storage, userKey, url) => {
    const key = storageKey(userKey, 'list');
    if (!storage || !key) {
        return false;
    }
    const query = rememberedQuery(url);
    try {
        if (Object.keys(query).length) {
            storage.setItem(key, JSON.stringify(query));
        } else {
            storage.removeItem(key);
        }
        return true;
    } catch (_error) {
        return false;
    }
};

/** "Clear filters": the memory goes too. */
export const forgetListMemory = (storage, userKey) => {
    const key = storageKey(userKey, 'list');
    if (!storage || !key) {
        return;
    }
    try {
        storage.removeItem(key);
    } catch (_error) {
        // A storage that cannot be written has nothing to forget.
    }
};

/** The changes of "Clear filters": every remembered parameter back to its default, and the owner filter. */
export const clearedQuery = () => ({ state: null, q: null, runtime: null, toolchain: null, owner: null, pending: null, sort: null, dir: null, page: null });

/** One text for the filters of a URL state: when it changes, the selection is cleared. */
export const filterKey = url => FILTER_PARAMS.map(name => `${name}=${isObject(url) && url[name] !== null && url[name] !== undefined ? url[name] : ''}`).join('&');

// ---------------------------------------------------------------------------------------------
// Selection over pages, columns
// ---------------------------------------------------------------------------------------------

/** The selected ids that the current page shows (what the library's list gets as `selection`). */
export const pageSelection = (selected, pageIds) => (Array.isArray(selected) ? selected : []).filter(id => pageIds.indexOf(id) !== -1);

/**
 * The selection after the library's list reported the selection of the current page (`next`):
 * the rows of other pages stay selected, the page's own are replaced (a page change keeps the
 * selection; the library itself only knows the rows it shows).
 */
export const mergeSelection = (selected, pageIds, next) => {
    const kept = (Array.isArray(selected) ? selected : []).filter(id => pageIds.indexOf(id) === -1);
    const own = (Array.isArray(next) ? next : []).filter(id => pageIds.indexOf(id) !== -1 && kept.indexOf(id) === -1);
    return kept.concat(own.filter((id, index) => own.indexOf(id) === index));
};

/** The selection in the order of the list, without ids the list does not have (any more). */
export const orderedSelection = (selected, rows) => {
    const ids = Array.isArray(selected) ? selected : [];
    return rowsOf(rows).filter(row => row.configured && ids.indexOf(row.domainId) !== -1);
};

/**
 * Widths of the list below which a column goes (section 2.3): Memory, then Runtime; cards below
 * 768 px; below 560 px the footer has no room for the choice of rows per page.
 */
export const LIST_WIDTHS = { memory: 1100, runtime: 900, cards: 768, narrow: 560 };

/** The optional columns a list of this width shows (an unknown width shows them all), and whether it is narrow. */
export const columnsFor = width => {
    const known = typeof width === 'number' && width > 0;
    return {
        memory: !known || width >= LIST_WIDTHS.memory,
        runtime: !known || width >= LIST_WIDTHS.runtime,
        narrow: known && width < LIST_WIDTHS.narrow,
    };
};

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

/**
 * Whether Restart and "Build & restart" of a row ask first: the account's choice, else the mode
 * the account remembered (the home has no mode of its own; section 8.6). A row never knows
 * whether zero-downtime can switch, so it asks whenever the account is asked.
 */
export const rowRestartAsks = prefs => asksBeforeRestart(prefs, isObject(prefs) ? prefs.view : 'simple');

/**
 * The row menu of an application, in its order (section 2.3): Open application, Open site (not
 * for a background worker or without a site address), View logs, Build & restart (not for a
 * disabled application or on a suspended domain), Restart (while it runs), Stop (while it runs,
 * starts or failed). A domain without an application has the open entry only.
 */
export const rowMenu = (row, describe = null) => {
    if (!isObject(row) || !row.configured) {
        return ['open'];
    }
    const d = describe || describeRow(row);
    const ids = ['open'];
    if (row.appUrl && !d.worker) {
        ids.push('open-site');
    }
    ids.push('logs');
    if (d.state !== 'disabled' && d.state !== 'suspended') {
        ids.push('deploy');
    }
    if (d.state === 'running') {
        ids.push('restart');
    }
    if (d.state === 'running' || d.state === 'starting' || d.state === 'failed') {
        ids.push('stop');
    }
    return ids;
};

/**
 * The fixing actions of a line of the attention queue: its next step (View logs, with the log
 * source or the process it names) and "Start again" for an application that failed or was
 * stopped for safety. A cause only an administrator can fix gives a customer no action at all
 * (the line says so instead); an administrator gets "Open application" for it.
 */
export const attentionActions = (describe, isAdmin = false) => {
    const d = isObject(describe) ? describe : {};
    const out = [];
    if (d.nextStep && d.nextStep.task === 'logs') {
        out.push({ id: 'logs', params: d.nextStep.params || null });
    }
    if (d.state === 'failed' || d.state === 'tampered') {
        out.push({ id: 'start', params: null });
    }
    if (!out.length && d.adminOnly && isAdmin) {
        out.push({ id: 'open', params: null });
    }
    return out;
};

/** The causes a row can say under its badge, in the order describeRow() gives them. */
export const ROW_CAUSES = ['exitCode', 'signal', 'crash', 'timeout', 'oom', 'failed', 'restartAttempts', 'processes', 'disabled'];

/** The cause line under a row's badge: the first cause the list can word ({id, params}), or null. */
export const rowCause = describe => {
    const causes = isObject(describe) && Array.isArray(describe.causes) ? describe.causes : [];
    return causes.filter(cause => ROW_CAUSES.indexOf(cause.id) !== -1)[0] || null;
};

/**
 * The aggregate of the footer: CPU and memory of every application (administrators, from
 * api/metrics?summary_only=1 "project_summary"); null fields where the answer has none.
 */
export const footerFigures = metrics => {
    const summary = isObject(metrics) && isObject(metrics.project_summary) ? metrics.project_summary : null;
    if (!summary) {
        return null;
    }
    return {
        cpu: typeof summary.cpu_percent === 'number' ? summary.cpu_percent : null,
        memory: typeof summary.memory_used_bytes === 'number' ? summary.memory_used_bytes : null,
    };
};
