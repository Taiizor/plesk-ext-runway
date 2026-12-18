// Copyright 2026 Taiizor. Licensed under the MIT License.

import { resolveTab } from './targets';

/**
 * The parameters of Runway's addresses (docs/UI-REDESIGN.md section 2.2) as data, and the pure
 * rules of useUrlState: how a parameter is read (an unknown value falls back to its default) and
 * what a change does to the browser history, so that Back always means one thing:
 *
 * - "push": the mode, a tab, a list page. A change is a new entry; Back returns to the previous one.
 * - "overlay": a drawer or dialog (card, task, release, job). Opening pushes exactly one entry.
 *   Closing goes back one entry when Runway pushed it (the entry says so in its state), and
 *   replaces the entry otherwise (a deep link opened on load): Back closes the drawer and
 *   nothing else.
 * - "replace": sections, filters, sort, search, ranges, log options, the wizard step. The entry is
 *   rewritten; Back leaves the page.
 *
 * A parameter is {type, history, fallback} plus, by type: "enum" `values` (and `parse` for old
 * names), "int" `min`, `max` or `values`, "flag" (present as "1"), "text" (free text), "id" (a
 * name of the API: a card, a runtime key, a release). A parameter that has its fallback is left
 * out of the address. `scope` names the tab a parameter belongs to (the log options of the Logs
 * tab): see scopedChanges().
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// "+" for the build of a toolchain (Java "21.0.5+11", the target of "Used by" on Toolchains).
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,119}$/;
const MAX_TEXT = 200;

const param = (type, history, extra = {}) => ({ type, history, fallback: null, ...extra });
const choice = (values, fallback, history = 'replace', extra = {}) => param('enum', history, { values, fallback, ...extra });

export const LIST_STATES = ['all', 'running', 'stopped', 'attention', 'notsetup'];
export const LIST_SORTS = ['attention', 'name', 'state', 'runtime', 'memory', 'restarts'];
export const WIZARD_STEPS = ['domain', 'code', 'runtime', 'run', 'review'];
export const LOG_SOURCES = ['app', 'deploy', 'deployment'];
export const RANGES = ['1h', '24h', '7d'];

/**
 * The `tab` of the application page. resolveTab() knows the stage: while the page is the old one
 * its tab ids answer and the names of the new console are mapped onto them; from the console on
 * the new names answer and the old ids are mapped (the old "help" is the Overview tab with the
 * help drawer: the page reads that from resolveTab() itself). The default is "overview", and like
 * every default it is not written into the address: the tab the page opens with is the same
 * entry as the address without a tab.
 */
const tabParam = param('enum', 'push', { parse: value => resolveTab(value).tab, fallback: 'overview' });

/** The optional query parameters of every route. The identity of a page (site_id, dom_id, domain) is not state and is never touched. */
export const URL_PARAMS = {
    overview: {
        state: choice(LIST_STATES, 'all'),
        q: param('text', 'replace', { fallback: '' }),
        runtime: param('id', 'replace'),
        toolchain: param('id', 'replace'),
        pending: param('flag', 'replace', { fallback: false }),
        owner: param('id', 'replace'),
        sort: choice(LIST_SORTS, 'attention'),
        dir: choice(['asc', 'desc'], 'asc'),
        page: param('int', 'push', { min: 1, max: 100000, fallback: 1 }),
        // Without the parameter the account's preference decides (25 when there is none).
        per: param('int', 'replace', { values: [25, 50, 100] }),
        // The drawer of the administrator's background job (the job indicator of RunwayNav).
        job: param('flag', 'overlay', { fallback: false }),
    },
    add: {
        step: choice(WIZARD_STEPS, null),
        // The drawer of the administrator's background job: an installation started from the
        // wizard's Runtime step (WP4.1).
        job: param('flag', 'overlay', { fallback: false }),
    },
    domain: {
        view: choice(['simple', 'advanced'], null, 'push'),
        step: choice(WIZARD_STEPS, null),
        card: param('id', 'overlay'),
        task: param('id', 'overlay'),
        tab: tabParam,
        section: param('id', 'replace'),
        // The options of the Logs tab (and of the drawer "View logs", which drops them when it closes).
        source: choice(LOG_SOURCES, 'app', 'replace', { scope: 'logs' }),
        process: param('id', 'replace', { scope: 'logs' }),
        lines: param('int', 'replace', { min: 100, max: 5000, fallback: 300, scope: 'logs' }),
        q: param('text', 'replace', { fallback: '', scope: 'logs' }),
        deployment: param('id', 'replace', { scope: 'logs' }),
        list: choice(['history', 'activity'], 'history'),
        type: param('id', 'replace'),
        release: param('id', 'overlay'),
        item: param('id', 'replace'),
        range: choice(RANGES, '1h'),
        // The job drawer of an installation started from the wizard of a domain without an application (WP4.1).
        job: param('flag', 'overlay', { fallback: false }),
    },
    toolchains: {
        runtime: param('id', 'replace'),
        task: choice(['install'], null, 'overlay'),
        job: param('flag', 'overlay', { fallback: false }),
    },
    settings: {
        card: param('id', 'overlay'),
        view: choice(['advanced'], null, 'push'),
        job: param('flag', 'overlay', { fallback: false }),
    },
};

/** The value of one parameter from its raw text (null: not in the address). */
export const parseParam = (spec, raw) => {
    if (raw === null || raw === undefined) {
        return spec.fallback;
    }
    const value = String(raw);
    switch (spec.type) {
        case 'enum': {
            if (typeof spec.parse === 'function') {
                const parsed = spec.parse(value);
                return parsed === null || parsed === undefined ? spec.fallback : parsed;
            }
            return spec.values.indexOf(value) !== -1 ? value : spec.fallback;
        }
        case 'flag':
            return value === '1' ? true : spec.fallback;
        case 'int': {
            if (!/^\d{1,9}$/.test(value)) {
                return spec.fallback;
            }
            const number = parseInt(value, 10);
            if (Array.isArray(spec.values)) {
                return spec.values.indexOf(number) !== -1 ? number : spec.fallback;
            }
            return number >= spec.min && number <= spec.max ? number : spec.fallback;
        }
        case 'id':
            return ID.test(value) ? value : spec.fallback;
        default:
            return value.slice(0, MAX_TEXT);
    }
};

/** A value given to set() as the parameter holds it: an invalid one becomes the fallback. */
const normalize = (spec, value) => {
    if (value === null || value === undefined || value === '') {
        return spec.fallback;
    }
    if (spec.type === 'flag') {
        return value === true || value === '1' || value === 1 ? true : spec.fallback;
    }
    return parseParam(spec, String(value));
};

const serialize = (spec, value) => (spec.type === 'flag' ? '1' : String(value));

/**
 * The parameters that belong to one tab (`scope`) go with it: a change that names `tab` and opens
 * another tab, or opens theirs from another one, sets them to their fallback unless it names them
 * itself. So no other tab carries the options of the Logs tab (`tab=deployments&source=deployment`),
 * and a later visit of the Logs tab shows the application's log, not the deployment record or the
 * process of an earlier one (the review of WP5.3). Returns the changes with those additions.
 */
export const scopedChanges = (params, current, changes) => {
    if (!isObject(changes) || !own(params, 'tab') || !own(changes, 'tab')) {
        return isObject(changes) ? changes : {};
    }
    const next = normalize(params.tab, changes.tab);
    const scoped = {};
    Object.keys(params).forEach(name => {
        const scope = params[name].scope;
        if (scope && !own(changes, name) && !(next === scope && current.tab === scope)) {
            scoped[name] = null;
        }
    });
    return { ...scoped, ...changes };
};

/** The state of a page from the query string: every parameter of `params` with a valid value or its fallback. */
export const readUrlState = (params, search) => {
    const query = new URLSearchParams(typeof search === 'string' ? search : '');
    const state = {};
    Object.keys(params).forEach(name => {
        state[name] = parseParam(params[name], query.get(name));
    });
    return state;
};

/** The overlays that Runway pushed onto the history to reach this entry, innermost last (from the entry's state). */
export const pushedOverlays = historyState => (isObject(historyState) && isObject(historyState.rw) && Array.isArray(historyState.rw.overlays)
    ? historyState.rw.overlays.filter(name => typeof name === 'string') : []);

const withOverlays = (historyState, overlays) => {
    const base = isObject(historyState) ? historyState : {};
    const rw = { ...(isObject(base.rw) ? base.rw : {}) };
    if (overlays.length) {
        rw.overlays = overlays;
    } else {
        delete rw.overlays;
    }
    const next = { ...base };
    if (Object.keys(rw).length) {
        next.rw = rw;
    } else {
        delete next.rw;
    }
    return Object.keys(next).length ? next : null;
};

/**
 * What a change of parameters does: {action, search, state, delta}.
 *
 * - action "none": nothing differs from the address.
 * - action "back": the change only closes overlays that Runway pushed, the innermost ones:
 *   go `delta` entries back (the entry underneath is the page without them). Replacing
 *   parameters that the same call clears were set inside the overlay and go with its entry.
 * - action "push" or "replace": navigate to `search` with `state` (the entry's state: the
 *   overlays pushed so far travel with it, so that a later close still knows).
 *
 * `location`: {search, state} of the router. `changes`: {name: value}; null, undefined, '' or
 * an invalid value mean the fallback; a change of the tab also clears the parameters of the tab it
 * leaves (scopedChanges()). `history`: "push" or "replace" forces the kind of entry
 * (a page that corrects its own address on load replaces). `overlays`: "push" (the default) or
 * "replace", what opening a drawer does where a step back from it would reload the document
 * (overlaysPush() of lib/router.js): a drawer opened in place is closed in place as well.
 */
export const planUrlChange = (params, location, changes, { history = null, overlays: overlayHistory = 'push' } = {}) => {
    const search = isObject(location) && typeof location.search === 'string' ? location.search : '';
    const historyState = isObject(location) ? location.state : null;
    const query = new URLSearchParams(search);
    // Compared in the form URLSearchParams writes, so that another spelling of the same query is no change.
    const before = query.toString();
    const current = readUrlState(params, search);
    const pushed = pushedOverlays(historyState);
    const opened = [];
    const closed = [];
    let push = false;
    let other = false;
    const all = scopedChanges(params, current, changes);
    Object.keys(all).forEach(name => {
        if (!own(params, name)) {
            return;
        }
        const spec = params[name];
        const value = normalize(spec, all[name]);
        // Also when the value is the one in force: an invalid or spelled-out value leaves the address.
        if (value === spec.fallback) {
            query.delete(name);
        } else {
            query.set(name, serialize(spec, value));
        }
        if (value === current[name]) {
            return;
        }
        if (spec.history === 'push') {
            push = true;
        } else if (spec.history === 'overlay' && current[name] === spec.fallback) {
            opened.push(name);
        } else if (spec.history === 'overlay' && value === spec.fallback) {
            closed.push(name);
        } else if (value !== spec.fallback) {
            // A replacing parameter that is merely cleared belonged to what is being closed.
            other = true;
        }
    });
    const text = query.toString();
    const nextSearch = text ? `?${text}` : '';
    if (text === before) {
        return { action: 'none', search: nextSearch, state: historyState === undefined ? null : historyState, delta: 0 };
    }
    const innermost = pushed.slice(pushed.length - closed.length);
    const closesPushed = closed.length > 0 && closed.length === innermost.length && closed.every(name => innermost.indexOf(name) !== -1);
    if (history === null && closesPushed && !push && !opened.length && !other) {
        return { action: 'back', search: nextSearch, state: null, delta: -closed.length };
    }
    const overlays = pushed.filter(name => closed.indexOf(name) === -1 && own(params, name) && query.has(name));
    const opensPushed = opened.length > 0 && overlayHistory !== 'replace';
    const pushes = history ? history === 'push' : (push || opensPushed);
    if (pushes) {
        return { action: 'push', search: nextSearch, state: withOverlays(null, overlays.concat(overlayHistory === 'replace' ? [] : opened)), delta: 0 };
    }
    return { action: 'replace', search: nextSearch, state: withOverlays(historyState, overlays), delta: 0 };
};
