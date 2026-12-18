// Copyright 2026 Taiizor. Licensed under the MIT License.

import { attentionOf, describeRow } from './appStatus';
import { HOME_POLL_MS, HOME_POLL_SLOW_MS, HOME_SLOW_ROWS } from './intervals';

/**
 * The application list of the Runway home (docs/UI-REDESIGN.md section 2.3) as pure functions
 * over the rows of api/overview: the three buckets that partition the applications, the counted
 * filters, the search, sorting and paging, and the rule that a poll never reorders the rows
 * under the cursor. filterApps() and selectedRows() are the functions of the list that exists
 * today (the quick fixes); they stay until the home is rebuilt on listView().
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const lower = value => (value === null || value === undefined ? '' : String(value)).toLowerCase();

/**
 * Rows of the Overview list that match the search text (domain name or runtime) and the status
 * filter: 'all', 'configured', 'running' or 'attention' (failed or degraded).
 */
export const filterApps = (apps, search, statusFilter) => {
    const query = (search || '').trim().toLowerCase();
    return apps.filter(row => {
        if (statusFilter === 'configured' && !row.configured) {
            return false;
        }
        if (statusFilter === 'running' && (!row.configured || row.state !== 'running')) {
            return false;
        }
        if (statusFilter === 'attention' && (!row.configured || (row.state !== 'failed' && row.state !== 'degraded'))) {
            return false;
        }
        if (!query) {
            return true;
        }
        const name = (row.displayName || row.domain || '').toLowerCase();
        const runtime = (row.runtime || '').toLowerCase();
        return name.includes(query) || runtime.includes(query);
    });
};

/**
 * The selected applications among `rows`, the rows the list shows right now. Bulk actions work
 * on this list only: a row hidden by the search or the status filter is never affected, and
 * neither is a domain without an application.
 */
export const selectedRows = (rows, selectedIds) => rows.filter(row => row.configured && selectedIds.includes(row.domainId));

// ---------------------------------------------------------------------------------------------
// The home list
// ---------------------------------------------------------------------------------------------

/** The values of the `state` parameter: "all" and the three buckets are applications, "notsetup" are domains. */
export const STATE_FILTERS = ['all', 'running', 'stopped', 'attention', 'notsetup'];
export const SORTS = ['attention', 'name', 'state', 'runtime', 'memory', 'restarts'];
export const PAGE_SIZES = [25, 50, 100];
/** The list is polled every 15 s, above this many rows every 30 s (the values: lib/intervals.js). */
export const POLL_MS = HOME_POLL_MS;
export const POLL_SLOW_MS = HOME_POLL_SLOW_MS;
export const POLL_SLOW_ROWS = HOME_SLOW_ROWS;
/** The attention queue shows this many lines, then "Show all (N)". */
export const ATTENTION_LINES = 3;

export const DEFAULT_QUERY = {
    state: 'all', q: '', runtime: '', toolchain: '', owner: '', pending: false, sort: 'attention', dir: 'asc', page: 1, per: 25,
};

const pick = (value, allowed, fallback) => (allowed.indexOf(value) !== -1 ? value : fallback);

/**
 * A list query with every unknown value replaced by its default: the parameters of section 2.2
 * as they arrive from the URL (strings) or from the remembered query. per: the account's
 * preference (`pageSize`) when the query has none.
 */
export const listQuery = (raw = {}, pageSize = DEFAULT_QUERY.per) => {
    const input = isObject(raw) ? raw : {};
    const page = parseInt(String(input.page), 10);
    const per = parseInt(String(input.per), 10);
    return {
        state: pick(input.state, STATE_FILTERS, DEFAULT_QUERY.state),
        q: typeof input.q === 'string' ? input.q : '',
        runtime: typeof input.runtime === 'string' ? input.runtime : '',
        toolchain: typeof input.toolchain === 'string' ? input.toolchain : '',
        owner: typeof input.owner === 'string' ? input.owner : '',
        pending: input.pending === true || input.pending === '1' || input.pending === 1,
        sort: pick(input.sort, SORTS, DEFAULT_QUERY.sort),
        dir: pick(input.dir, ['asc', 'desc'], DEFAULT_QUERY.dir),
        page: Number.isInteger(page) && page > 0 ? page : 1,
        per: pick(per, PAGE_SIZES, pick(pageSize, PAGE_SIZES, DEFAULT_QUERY.per)),
    };
};

/**
 * The bucket of a row. The three buckets of applications partition them, so their counts always
 * add up to "All": "attention" (failed, stopped for safety, suspended, running while an enabled
 * additional process is down, running but unhealthy where the API says so), "running" (active,
 * starting, stopping or switching with no reason for attention) and "stopped" (stopped or
 * disabled). "notsetup" is a domain without an application and stands apart.
 */
export const bucketOf = (row, describe = null) => {
    if (!isObject(row) || !row.configured) {
        return 'notsetup';
    }
    const d = describe || describeRow(row);
    if (attentionOf(d)) {
        return 'attention';
    }
    return d.state === 'running' || d.state === 'starting' || d.state === 'stopping' ? 'running' : 'stopped';
};

/** A row's description and bucket, computed once per row and list (500 rows are sorted with it). */
const rowInfo = () => {
    const memo = new Map();
    return row => {
        let info = memo.get(row);
        if (!info) {
            const describe = describeRow(row);
            info = { describe, bucket: bucketOf(row, describe) };
            memo.set(row, info);
        }
        return info;
    };
};

const runtimeLabel = (row, runtimes) => {
    const meta = (Array.isArray(runtimes) ? runtimes : []).filter(item => isObject(item) && item.key === row.runtime)[0] || null;
    return meta && typeof meta.label === 'string' ? meta.label : (row.runtime || '');
};

/**
 * Whether a row matches the search text: the domain name (as shown and as stored), the runtime
 * (its key and its label), the toolchain, the port and, where the row carries it, the
 * application root. Case-insensitive; every word of the text has to match somewhere.
 */
export const matchesSearch = (row, text, runtimes = []) => {
    const words = lower(text).split(/\s+/).filter(Boolean);
    if (!words.length) {
        return true;
    }
    const fields = [row.displayName, row.domain, row.runtime, runtimeLabel(row, runtimes), row.toolchain,
        row.port === null || row.port === undefined ? '' : String(row.port), row.appRoot].map(lower);
    return words.every(word => fields.some(field => field.includes(word)));
};

const STATE_RANK = ['failed', 'tampered', 'suspended', 'starting', 'stopping', 'running', 'stopped', 'disabled', 'notConfigured'];

const comparators = (query, options, info) => {
    const collator = new Intl.Collator(options.locale || 'en', { numeric: true, sensitivity: 'base' });
    const name = row => row.displayName || row.domain || '';
    const byName = (a, b) => collator.compare(name(a), name(b)) || (a.domainId - b.domainId);
    // A missing figure sorts last in both directions: it is not the smallest value.
    const number = (key, a, b, dir) => {
        const x = typeof a[key] === 'number' ? a[key] : null;
        const y = typeof b[key] === 'number' ? b[key] : null;
        if (x === null || y === null) {
            return x === y ? 0 : (x === null ? 1 : -1);
        }
        return dir * (x - y);
    };
    const dir = query.dir === 'desc' ? -1 : 1;
    switch (query.sort) {
        case 'name':
            return (a, b) => dir * byName(a, b);
        case 'state':
            return (a, b) => {
                const rank = row => {
                    const d = info(row).describe;
                    // A running application with a problem stands with the ones that need attention.
                    return d.state === 'running' && d.problem ? 2.5 : STATE_RANK.indexOf(d.state);
                };
                return dir * (rank(a) - rank(b)) || byName(a, b);
            };
        case 'runtime':
            return (a, b) => {
                const x = runtimeLabel(a, options.runtimes);
                const y = runtimeLabel(b, options.runtimes);
                if (!x || !y) {
                    return (x === y ? 0 : (x ? -1 : 1)) || byName(a, b);
                }
                return dir * (collator.compare(x, y) || collator.compare(a.toolchain || '', b.toolchain || '')) || byName(a, b);
            };
        case 'memory':
            return (a, b) => number('memoryUsedBytes', a, b, dir) || byName(a, b);
        case 'restarts':
            return (a, b) => number('restarts', a, b, dir) || byName(a, b);
        default:
            // Needs attention first, then the rest, each by name.
            return (a, b) => dir * ((info(a).bucket === 'attention' ? 0 : 1) - (info(b).bucket === 'attention' ? 0 : 1)) || byName(a, b);
    }
};

/**
 * The list for a query: {rows, pageRows, order, total, page, pages, per, counts, pendingCount,
 * runtimes, filtered}.
 *
 * - counts: {all, running, stopped, attention, notsetup}, computed after the search, the
 *   runtime, toolchain and owner filters and the "Not applied yet" toggle, and before `state`;
 *   all = running + stopped + attention, always.
 * - pendingCount: the applications with saved changes that are not applied yet, before the
 *   toggle (the toggle shows only while it is above zero).
 * - runtimes: [{key, count}] of the runtimes that occur among the applications the search
 *   leaves, for the runtime filter.
 * - rows: every row the query selects, sorted; pageRows: the rows of the page; order: the ids of
 *   `rows`, to freeze the order while the list is polled (pollView()).
 * - filtered: a filter or the search is active ("Clear filters").
 *
 * options: runtimes (api/context: labels for the search and the runtime sort), locale (the
 * panel's, for the order of names), only (a list of domain ids: "Show failed (N)").
 */
export const listView = (apps, rawQuery = {}, options = {}) => {
    const query = listQuery(rawQuery, options.pageSize);
    const all = (Array.isArray(apps) ? apps : []).filter(isObject);
    const only = Array.isArray(options.only) ? options.only : null;
    const searched = all.filter(row => matchesSearch(row, query.q, options.runtimes) && (!only || only.indexOf(row.domainId) !== -1));
    const runtimeCounts = {};
    searched.filter(row => row.configured && row.runtime).forEach(row => {
        runtimeCounts[row.runtime] = (runtimeCounts[row.runtime] || 0) + 1;
    });
    const narrowed = searched.filter(row => (!query.runtime || row.runtime === query.runtime)
        && (!query.toolchain || row.toolchain === query.toolchain)
        && (!query.owner || row.owner === query.owner));
    const pendingCount = narrowed.filter(row => row.configured && (row.pending === 'restart' || row.pending === 'build')).length;
    const base = query.pending ? narrowed.filter(row => row.configured && (row.pending === 'restart' || row.pending === 'build')) : narrowed;
    const counts = { all: 0, running: 0, stopped: 0, attention: 0, notsetup: 0 };
    const info = rowInfo();
    base.forEach(row => {
        const bucket = info(row).bucket;
        counts[bucket] += 1;
        if (bucket !== 'notsetup') {
            counts.all += 1;
        }
    });
    const selected = base.filter(row => {
        const bucket = info(row).bucket;
        return query.state === 'all' ? bucket !== 'notsetup' : bucket === query.state;
    });
    const rows = selected.slice().sort(comparators(query, options, info));
    const pages = Math.max(1, Math.ceil(rows.length / query.per));
    const page = Math.min(query.page, pages);
    return {
        query: { ...query, page },
        rows,
        pageRows: rows.slice((page - 1) * query.per, page * query.per),
        order: rows.map(row => row.domainId),
        total: rows.length,
        page,
        pages,
        per: query.per,
        counts,
        pendingCount,
        runtimes: Object.keys(runtimeCounts).sort().map(key => ({ key, count: runtimeCounts[key] })),
        filtered: Boolean(query.q.trim() || query.runtime || query.toolchain || query.owner || query.pending || query.state !== 'all' || only),
    };
};

/**
 * The list after a poll: the rows keep the order and the page they had (`order`: the ids of
 * the view the user is looking at), their cells show the new data, and `changed` says that a
 * fresh sort or filter would give another list ("The list has changed." with "Refresh"). A row
 * that no longer matches the filter stays where it is until then; a domain that is gone is
 * dropped; a new one waits for the refresh. The counts are those of the new data.
 */
export const pollView = (order, apps, rawQuery = {}, options = {}) => {
    const fresh = listView(apps, rawQuery, options);
    const byId = new Map();
    (Array.isArray(apps) ? apps : []).filter(isObject).forEach(row => byId.set(row.domainId, row));
    const kept = (Array.isArray(order) ? order : []).filter(id => byId.has(id));
    const rows = kept.map(id => byId.get(id));
    const pages = Math.max(1, Math.ceil(rows.length / fresh.per));
    const page = Math.min(fresh.query.page, pages);
    const changed = kept.length !== fresh.order.length || kept.some((id, index) => id !== fresh.order[index]);
    return {
        ...fresh,
        rows,
        pageRows: rows.slice((page - 1) * fresh.per, page * fresh.per),
        order: kept,
        total: rows.length,
        page,
        pages,
        changed,
    };
};

/** The ids a "select all" covers: every application the current filters select, on all pages. */
export const selectableIds = view => (view && Array.isArray(view.rows) ? view.rows : []).filter(row => row.configured).map(row => row.domainId);

/** The ids of the applications on the current page (the header checkbox). */
export const pageIds = view => (view && Array.isArray(view.pageRows) ? view.pageRows : []).filter(row => row.configured).map(row => row.domainId);

/**
 * The attention queue: the applications that need attention with their description
 * (lib/appStatus.js: cause and next step), by name, the first `limit` of them, and how many
 * there are in all ("Show all (N)").
 */
export const attentionQueue = (apps, limit = ATTENTION_LINES, options = {}) => {
    const collator = new Intl.Collator(options.locale || 'en', { numeric: true, sensitivity: 'base' });
    const rows = (Array.isArray(apps) ? apps : []).filter(row => isObject(row) && row.configured && attentionOf(describeRow(row)))
        .sort((a, b) => collator.compare(a.displayName || a.domain || '', b.displayName || b.domain || '') || (a.domainId - b.domainId));
    return {
        total: rows.length,
        items: rows.slice(0, limit).map(row => ({ row, describe: describeRow(row, Boolean(options.isAdmin)) })),
    };
};

/** How often the list is polled for this many rows. */
export const pollInterval = count => (count > POLL_SLOW_ROWS ? POLL_SLOW_MS : POLL_MS);
