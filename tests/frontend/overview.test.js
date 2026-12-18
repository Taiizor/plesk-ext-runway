// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { rowActions } from '../../src/frontend/lib/appStatus';
import {
    ATTENTION_LINES, DEFAULT_QUERY, PAGE_SIZES, POLL_MS, POLL_SLOW_MS, POLL_SLOW_ROWS, SORTS, STATE_FILTERS, attentionQueue, bucketOf, filterApps, listQuery,
    listView, matchesSearch, pageIds, pollInterval, pollView, selectableIds, selectedRows,
} from '../../src/frontend/lib/overview';
import { demo, overviewRows } from './fixtures';

const apps = [
    { domainId: 1, domain: 'gotest.local', configured: true, state: 'running', runtime: 'go' },
    { domainId: 4, domain: 'api.gotest.local', displayName: 'API.gotest.local', configured: true, state: 'stopped', runtime: 'binary' },
    { domainId: 5, domain: 'worker.gotest.local', configured: true, state: 'failed', runtime: 'php' },
    { domainId: 6, domain: 'degraded.example', configured: true, state: 'degraded', runtime: 'go' },
    { domainId: 7, domain: 'plain.example', configured: false, state: 'notConfigured' },
];
const ids = rows => rows.map(row => row.domainId);

test('the status filter and the search narrow the list together', () => {
    expect(ids(filterApps(apps, '', 'all'))).toEqual([1, 4, 5, 6, 7]);
    expect(ids(filterApps(apps, '', 'configured'))).toEqual([1, 4, 5, 6]);
    expect(ids(filterApps(apps, '', 'running'))).toEqual([1]);
    expect(ids(filterApps(apps, '', 'attention'))).toEqual([5, 6]);
    // By domain (the display name wins), case-insensitive and trimmed, or by runtime.
    expect(ids(filterApps(apps, '  API ', 'all'))).toEqual([4]);
    expect(ids(filterApps(apps, 'gotest', 'all'))).toEqual([1, 4, 5]);
    expect(ids(filterApps(apps, 'go', 'attention'))).toEqual([5, 6]);
    expect(ids(filterApps(apps, 'php', 'all'))).toEqual([5]);
    expect(filterApps(apps, 'nothing-matches', 'all')).toEqual([]);
    expect(filterApps([], 'x', 'running')).toEqual([]);
});

test('a bulk action only gets the selected applications the list shows', () => {
    const everything = [1, 4, 5, 6, 7];
    expect(ids(selectedRows(apps, everything))).toEqual([1, 4, 5, 6]);
    // "Select all", then a search that leaves one row: the two hidden applications are not affected.
    expect(ids(selectedRows(filterApps(apps, 'api', 'all'), [1, 4, 5]))).toEqual([4]);
    // The same with the status filter.
    expect(ids(selectedRows(filterApps(apps, '', 'running'), [1, 4, 5]))).toEqual([1]);
    expect(ids(selectedRows(filterApps(apps, '', 'attention'), [1, 4]))).toEqual([]);
    // A domain without an application is never part of a bulk action, even with its id selected.
    expect(selectedRows(filterApps(apps, 'plain', 'all'), [7])).toEqual([]);
    // Rows keep the order of the list, not the order of the clicks.
    expect(ids(selectedRows(apps, [5, 1]))).toEqual([1, 5]);
    expect(selectedRows(apps, [])).toEqual([]);
});

// ---------------------------------------------------------------------------------------------
// The home list (docs/UI-REDESIGN.md section 2.3), with 500 rows
// ---------------------------------------------------------------------------------------------

const many = overviewRows(500);
const runtimes = demo.admin.context.runtimes;

test('500 rows: the three buckets partition the applications, the counts add up to "All"', () => {
    const view = listView(many, {});
    // Every fifth domain has no application.
    expect(view.counts.notsetup).toBe(100);
    expect(view.counts.all).toBe(400);
    expect(view.counts.running + view.counts.stopped + view.counts.attention).toBe(view.counts.all);
    // 33 full rounds of the twelve state templates and four more rows: per round five are running
    // (three plain, one with pending changes, one starting), three stopped (by the user, without a
    // reason, disabled) and four need attention (failed, a process down, suspended, stopped for safety).
    expect(view.counts).toEqual({ all: 400, running: 168, stopped: 100, attention: 132, notsetup: 100 });
    // Each filter shows exactly its count, and no row is in two buckets.
    const seen = new Set();
    ['running', 'stopped', 'attention'].forEach(state => {
        const part = listView(many, { state, per: 100 });
        expect([state, part.total]).toEqual([state, view.counts[state]]);
        part.rows.forEach(row => {
            expect(seen.has(row.domainId)).toBe(false);
            seen.add(row.domainId);
            expect(bucketOf(row)).toBe(state);
        });
    });
    expect(seen.size).toBe(400);
    // "All" is the applications; domains without one are in their own filter and not part of it.
    expect(view.total).toBe(400);
    expect(view.rows.every(row => row.configured)).toBe(true);
    const unset = listView(many, { state: 'notsetup' });
    expect(unset.total).toBe(100);
    expect(unset.rows.every(row => !row.configured)).toBe(true);
});

test('the buckets by state', () => {
    const base = many.filter(row => row.configured && row.state === 'running' && !row.pending && row.processesFailed.count === 0)[0];
    const bucket = edit => bucketOf({ ...base, ...edit });
    expect(bucket({})).toBe('running');
    expect(['starting', 'stopping'].map(state => bucket({ state }))).toEqual(['running', 'running']);
    expect(bucket({ switching: true })).toBe('running');
    // Stopped by the user, not running without a reason, or disabled.
    expect([bucket({ state: 'stopped', stopped: true }), bucket({ state: 'stopped' }), bucket({ state: 'disabled', enabled: false })]).toEqual(['stopped', 'stopped', 'stopped']);
    // Needs attention: failed, stopped for safety, suspended, an additional process down, unhealthy (where the API says so).
    expect(['failed', 'tampered', 'suspended'].map(state => bucket({ state }))).toEqual(['attention', 'attention', 'attention']);
    expect(bucket({ processesFailed: { count: 1, names: ['queue'] } })).toBe('attention');
    expect(bucket({ health: 'unhealthy' })).toBe('attention');
    // Pending changes are a hint, not a reason for attention.
    expect(bucket({ pending: 'restart' })).toBe('running');
    expect(bucket({ configured: false })).toBe('notsetup');
    expect(bucketOf(null)).toBe('notsetup');
});

test('the counts follow the search and the other filters, before the state filter', () => {
    // The search: 111 domains carry "site-1", "site-01" ...; here one exact page of names.
    const searched = listView(many, { q: 'site-10' });
    expect(searched.counts.all + searched.counts.notsetup).toBe(10);
    expect(searched.counts.running + searched.counts.stopped + searched.counts.attention).toBe(searched.counts.all);
    // The same counts whichever bucket is shown.
    expect(listView(many, { q: 'site-10', state: 'attention' }).counts).toEqual(searched.counts);
    expect(listView(many, { q: 'site-10', state: 'attention' }).total).toBe(searched.counts.attention);
    // The runtime filter: only applications have a runtime, so "Not set up" is empty then.
    const go = listView(many, { runtime: 'go' });
    expect(go.counts).toMatchObject({ all: 80, notsetup: 0 });
    expect(go.counts.running + go.counts.stopped + go.counts.attention).toBe(80);
    expect(go.rows.every(row => row.runtime === 'go')).toBe(true);
    // The runtimes that occur, with counts, for the filter (it replaces the "Runtime" KPI card).
    expect(listView(many, {}).runtimes).toEqual([{ key: 'binary', count: 80 }, { key: 'bun', count: 80 }, { key: 'go', count: 80 }, { key: 'php', count: 80 }, { key: 'python', count: 80 }]);
    // The counts of the runtime filter itself follow the search, not the chosen runtime.
    expect(go.runtimes.length).toBe(5);
    // The toolchain filter (the target of "Used by" on Toolchains).
    const toolchain = listView(many, { runtime: 'php', toolchain: 'plesk-8.4' });
    expect(toolchain.total).toBe(80);
    expect(listView(many, { toolchain: 'nope' }).counts.all).toBe(0);
    // The owner filter (only with the optional API field).
    const owned = many.map((row, index) => ({ ...row, owner: index % 2 ? 'alice' : 'bob' }));
    expect(listView(owned, { owner: 'alice' }).counts.all + listView(owned, { owner: 'bob' }).counts.all).toBe(400);
});

test('"Not applied yet": a count while something waits, and a filter', () => {
    const view = listView(many, {});
    // One state template in twelve carries a pending marker.
    expect(view.pendingCount).toBe(33);
    const pending = listView(many, { pending: '1' });
    expect(pending.total).toBe(33);
    expect(pending.rows.every(row => row.pending === 'restart')).toBe(true);
    // The buckets still add up, and the toggle keeps its count while it is on.
    expect(pending.counts.running + pending.counts.stopped + pending.counts.attention).toBe(pending.counts.all);
    expect(pending.counts.all).toBe(33);
    expect(pending.pendingCount).toBe(33);
    expect(listView(many.map(row => ({ ...row, pending: null })), {}).pendingCount).toBe(0);
});

test('the search matches the domain, the runtime and its label, the toolchain, the port and the application root', () => {
    const [stopped, running, failed] = ['api.gotest.local', 'gotest.local', 'worker.gotest.local'].map(name => demo.admin.overview.apps.filter(row => row.domain === name)[0]);
    const found = text => listView(demo.admin.overview.apps, { q: text, state: 'all' }, { runtimes }).rows.map(row => row.domain);
    expect(found('GOTEST').sort()).toEqual(['api.gotest.local', 'gotest.local', 'worker.gotest.local']);
    expect(found('  worker ')).toEqual(['worker.gotest.local']);
    // The runtime key and its label ("Prebuilt binary" is the label of "binary").
    expect(found('php')).toEqual(['worker.gotest.local']);
    expect(found('prebuilt')).toEqual(['api.gotest.local']);
    // The toolchain and the port.
    expect(found(running.toolchain)).toEqual(['gotest.local']);
    expect(found(String(stopped.port))).toContain('api.gotest.local');
    // Every word has to match somewhere.
    expect(found('gotest php')).toEqual(['worker.gotest.local']);
    expect(found('gotest rust')).toEqual([]);
    // The application root, where a row carries it.
    expect(matchesSearch({ ...failed, appRoot: 'apps/queue-worker' }, 'queue-worker')).toBe(true);
    expect(matchesSearch(failed, 'queue-worker')).toBe(false);
    expect(matchesSearch(failed, '')).toBe(true);
    expect(matchesSearch({ domain: 'x', port: null }, 'null')).toBe(false);
});

test('sorting: attention first by default, and by name, state, runtime and memory', () => {
    const names = view => view.rows.map(row => row.displayName);
    // The default: needs attention, then the rest, each by name.
    const byAttention = listView(many, {});
    expect(byAttention.query).toMatchObject({ sort: 'attention', dir: 'asc' });
    expect(byAttention.rows.slice(0, 132).every(row => bucketOf(row) === 'attention')).toBe(true);
    expect(byAttention.rows.slice(132).every(row => bucketOf(row) !== 'attention')).toBe(true);
    expect(names(byAttention).slice(0, 132)).toEqual([...names(byAttention).slice(0, 132)].sort());
    expect(names(byAttention).slice(132)).toEqual([...names(byAttention).slice(132)].sort());
    // By name, both ways; numbers in names sort as numbers.
    const byName = listView(many, { sort: 'name' });
    expect(names(byName)).toEqual([...names(byName)].sort());
    expect(names(listView(many, { sort: 'name', dir: 'desc' }))).toEqual([...names(byName)].reverse());
    const mixed = ['app10.example', 'app2.example', 'App1.example'].map((domain, index) => ({ ...many[0], domainId: index + 1, domain, displayName: domain }));
    expect(names(listView(mixed, { sort: 'name' }))).toEqual(['App1.example', 'app2.example', 'app10.example']);
    // By state: one block per state, names within.
    const states = listView(many, { sort: 'state' }).rows.map(row => row.state);
    expect(states.filter((state, index) => index === 0 || states[index - 1] !== state).length).toBeLessThanOrEqual(8);
    expect(states[0]).toBe('failed');
    expect(states[states.length - 1]).toBe('disabled');
    // By runtime: the label, then the version.
    const byRuntime = listView(many, { sort: 'runtime' }, { runtimes }).rows.map(row => row.runtime);
    expect(byRuntime.filter((key, index) => index === 0 || byRuntime[index - 1] !== key)).toEqual(['bun', 'go', 'php', 'binary', 'python']);
    // By memory: a missing figure sorts last in both directions.
    const up = listView(many, { sort: 'memory' }).rows.map(row => row.memoryUsedBytes);
    const known = up.filter(value => value !== null);
    expect(known).toEqual([...known].sort((a, b) => a - b));
    expect(up.slice(known.length).every(value => value === null)).toBe(true);
    const down = listView(many, { sort: 'memory', dir: 'desc' }).rows.map(row => row.memoryUsedBytes);
    expect(down.slice(0, known.length)).toEqual([...known].reverse());
    expect(down.slice(known.length).every(value => value === null)).toBe(true);
    // An unknown sort or direction falls back to the default.
    expect(listView(many, { sort: 'nonsense', dir: 'sideways' }).query).toMatchObject({ sort: 'attention', dir: 'asc' });
});

test('paging: 25, 50 or 100 per page, the page clamped to what exists', () => {
    const first = listView(many, {});
    expect(first).toMatchObject({ total: 400, page: 1, pages: 16, per: 25 });
    expect(first.pageRows).toEqual(first.rows.slice(0, 25));
    const third = listView(many, { page: '3', per: '50' });
    expect(third).toMatchObject({ page: 3, pages: 8, per: 50 });
    expect(third.pageRows).toEqual(third.rows.slice(100, 150));
    // The pages cover the list once.
    const all = [];
    for (let page = 1; page <= 4; page++) {
        all.push(...listView(many, { page, per: 100 }).pageRows.map(row => row.domainId));
    }
    expect(all).toEqual(listView(many, { per: 100 }).order);
    // A page that no longer exists (a filter shrank the list) becomes the last one.
    expect(listView(many, { page: 99, state: 'attention', per: 25 })).toMatchObject({ page: 6, pages: 6 });
    expect(listView(many, { page: 99, state: 'attention', per: 25 }).pageRows.length).toBe(7);
    // An unknown page size falls back to the account's preference, then to 25.
    expect(listView(many, { per: 33 }, { pageSize: 100 }).per).toBe(100);
    expect(listView(many, { per: 33 }, { pageSize: 7 }).per).toBe(25);
    expect(listView([], {})).toMatchObject({ total: 0, page: 1, pages: 1, pageRows: [] });
    expect(PAGE_SIZES).toEqual([25, 50, 100]);
});

test('a poll updates the cells and never reorders the rows under the cursor', () => {
    const query = { sort: 'memory', dir: 'desc', per: 50 };
    const before = listView(many, query);
    // New data: the memory of two rows changes so that they would swap places; nothing else.
    const fresh = many.map(row => ({ ...row }));
    const [top, second] = before.rows;
    fresh.filter(row => row.domainId === top.domainId)[0].memoryUsedBytes = 1;
    fresh.filter(row => row.domainId === second.domainId)[0].memoryUsedBytes = 999999999999;
    const polled = pollView(before.order, fresh, query);
    // Same rows in the same order and on the same pages, with the new figures in their cells.
    expect(polled.order).toEqual(before.order);
    expect(polled.pageRows.map(row => row.domainId)).toEqual(before.pageRows.map(row => row.domainId));
    expect(polled.rows[0].memoryUsedBytes).toBe(1);
    // A fresh sort would differ: "The list has changed." with "Refresh".
    expect(polled.changed).toBe(true);
    expect(listView(fresh, query).order).not.toEqual(before.order);
    // Nothing that matters changed: no notice.
    expect(pollView(before.order, many.map(row => ({ ...row, memoryCacheBytes: 1 })), query).changed).toBe(false);
});

test('a poll: rows that leave the filter stay until the refresh, new ones wait, gone ones go', () => {
    const query = { state: 'running', sort: 'name', per: 100 };
    const before = listView(many, query);
    const victim = before.rows[3];
    const fresh = many.map(row => (row.domainId === victim.domainId ? { ...row, state: 'failed', result: 'exit-code' } : { ...row }));
    // A domain was removed, and another application started running.
    const removed = before.rows[10].domainId;
    const starter = many.filter(row => row.configured && row.state === 'stopped')[0].domainId;
    const next = fresh.filter(row => row.domainId !== removed).map(row => (row.domainId === starter ? { ...row, state: 'running', stopped: false } : row));
    const polled = pollView(before.order, next, query);
    // The failed row stays in its place, showing its new state.
    expect(polled.rows[3]).toMatchObject({ domainId: victim.domainId, state: 'failed' });
    // The removed domain is gone; the newly running one is not inserted under the cursor.
    expect(polled.order).toEqual(before.order.filter(id => id !== removed));
    expect(polled.order.indexOf(starter)).toBe(-1);
    expect(polled.changed).toBe(true);
    // The counts are those of the new data: one failed, one was removed, one started.
    expect(polled.counts.running).toBe(before.counts.running - 1);
    expect(polled.counts.attention).toBe(before.counts.attention + 1);
    expect(polled.counts.stopped).toBe(before.counts.stopped - 1);
    // After "Refresh" the list is the fresh one.
    const refreshed = listView(next, query);
    expect(refreshed.order.indexOf(victim.domainId)).toBe(-1);
    expect(refreshed.order.indexOf(starter)).not.toBe(-1);
    expect(pollView(refreshed.order, next, query).changed).toBe(false);
    expect(pollView(null, next, query).rows).toEqual([]);
});

test('selection: the page, or every application the filters select', () => {
    const view = listView(many, { state: 'attention', per: 50, page: 2 });
    expect(pageIds(view)).toEqual(view.pageRows.map(row => row.domainId));
    expect(pageIds(view).length).toBe(50);
    // "Select all N" covers every page of the filtered set, and nothing outside it.
    expect(selectableIds(view).length).toBe(132);
    expect(selectableIds(view)).toEqual(view.order);
    // Domains without an application are never part of a selection.
    expect(selectableIds(listView(many, { state: 'notsetup' }))).toEqual([]);
    expect(selectableIds(null)).toEqual([]);
    // "Show failed (N)" narrows the list to the rows of a bulk action that failed.
    const failed = view.order.slice(0, 7);
    const only = listView(many, {}, { only: failed });
    expect(only.order.slice().sort()).toEqual(failed.slice().sort());
    expect(only.filtered).toBe(true);
    expect(listView(many, {}).filtered).toBe(false);
    expect(listView(many, { q: ' ' }).filtered).toBe(false);
    expect(['q', 'runtime', 'toolchain', 'owner'].map(key => listView(many, { [key]: 'x' }).filtered)).toEqual([true, true, true, true]);
    expect(listView(many, { pending: '1' }).filtered).toBe(true);
    expect(listView(many, { state: 'running' }).filtered).toBe(true);
});

test('the attention queue: three lines, then "Show all (N)"', () => {
    const queue = attentionQueue(many);
    expect(queue.total).toBe(132);
    expect(queue.items.length).toBe(ATTENTION_LINES);
    // Each line has its cause and one fixing action from the same model as the page.
    expect(queue.items.map(item => item.row.displayName)).toEqual([...queue.items.map(item => item.row.displayName)].sort());
    queue.items.forEach(item => {
        expect(item.describe.cause).not.toBe(null);
        expect(rowActions(item.row)).toEqual(item.describe.state === 'suspended' ? [] : ['logs']);
    });
    // The demo data: the failed worker.
    const demoQueue = attentionQueue(demo.admin.overview.apps, 3, { isAdmin: true });
    expect(demoQueue.total).toBe(1);
    expect(demoQueue.items[0].row.domain).toBe('worker.gotest.local');
    expect(demoQueue.items[0].describe).toMatchObject({ state: 'failed', cause: 'exitCode', isAdmin: true });
    expect(attentionQueue(null)).toEqual({ total: 0, items: [] });
});

test('the query of the list: unknown values fall back to the defaults', () => {
    expect(listQuery()).toEqual(DEFAULT_QUERY);
    expect(listQuery({ state: 'attention', q: 'shop', runtime: 'go', toolchain: '1.27.4', owner: 'alice', pending: '1', sort: 'memory', dir: 'desc', page: '4', per: '100' }))
        .toEqual({ state: 'attention', q: 'shop', runtime: 'go', toolchain: '1.27.4', owner: 'alice', pending: true, sort: 'memory', dir: 'desc', page: 4, per: 100 });
    expect(listQuery({ state: 'configured', sort: 'port', dir: 'up', page: '-2', per: '10', pending: '0', q: 5 })).toEqual(DEFAULT_QUERY);
    expect(listQuery({}, 50).per).toBe(50);
    expect(listQuery(null)).toEqual(DEFAULT_QUERY);
    expect(STATE_FILTERS).toEqual(['all', 'running', 'stopped', 'attention', 'notsetup']);
    expect(SORTS).toEqual(['attention', 'name', 'state', 'runtime', 'memory', 'restarts']);
});

test('the poll slows down above 200 rows', () => {
    expect([1, 200, 201, 500].map(pollInterval)).toEqual([POLL_MS, POLL_MS, POLL_SLOW_MS, POLL_SLOW_MS]);
    expect([POLL_MS, POLL_SLOW_MS, POLL_SLOW_ROWS]).toEqual([15000, 30000, 200]);
});
