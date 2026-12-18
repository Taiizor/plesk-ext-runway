// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import {
    addShortcut, attentionActions, attentionShortcut, clearedQuery, columnsFor, filterKey, firstRunSteps, footerFigures, forgetListMemory,
    hasListParams, homeState, mergeSelection, orderedSelection, pageSelection, readListMemory, rememberedQuery, rowCause, rowMenu,
    rowRestartAsks, serverShortcutCtx, shortcutIds, singleDomain, writeListMemory,
} from '../../src/frontend/lib/home';
import { describeRow } from '../../src/frontend/lib/appStatus';
import { serverShortcut } from '../../src/frontend/lib/serverCards';
import { overviewRows } from './fixtures';

// The rules of the Runway home besides the list itself (docs/UI-REDESIGN.md sections 2.3 and 3.4).

const running = { domainId: 1, domain: 'gotest.local', configured: true, state: 'running', runtime: 'go', appUrl: 'https://gotest.local/' };
const stopped = { domainId: 4, domain: 'api.gotest.local', configured: true, state: 'stopped', runtime: 'binary', stopped: true };
const failed = { domainId: 5, domain: 'worker.gotest.local', configured: true, state: 'failed', runtime: 'php', mode: 'worker', listen: 'none', result: 'exit-code' };
const unset = { domainId: 7, domain: 'plain.example', configured: false, state: 'notConfigured' };

test('the state of the home: no domain, the first run, the list', () => {
    expect(homeState([])).toBe('noDomains');
    expect(homeState(null)).toBe('noDomains');
    expect(homeState([unset])).toBe('firstRun');
    expect(homeState([unset, running])).toBe('list');
    // A customer with one domain gets the reduced home; an administrator never does.
    expect(singleDomain([running], false)).toBe(true);
    expect(singleDomain([running], true)).toBe(false);
    expect(singleDomain([running, unset], false)).toBe(false);
});

test('"Add an application": hidden without a free domain, disabled at the application limit of every free one', () => {
    expect(addShortcut([running])).toEqual({ hidden: true, limit: null });
    expect(addShortcut([running, unset])).toEqual({ hidden: false, limit: null });
    const full = { ...unset, appLimit: { max: 2, used: 2 } };
    expect(addShortcut([running, full])).toEqual({ hidden: false, limit: 2 });
    // A plan that allows none.
    expect(addShortcut([{ ...unset, appLimit: { max: 0, used: 0 } }])).toEqual({ hidden: false, limit: 0 });
    // One free domain under its limit is enough to add one.
    expect(addShortcut([full, { ...unset, domainId: 8, appLimit: { max: 3, used: 1 } }])).toEqual({ hidden: false, limit: null });
    expect(addShortcut([full, { ...unset, domainId: 8, appLimit: null }])).toEqual({ hidden: false, limit: null });
});

test('"Needs attention" counts like the bucket and opens the one application there is', () => {
    expect(attentionShortcut([running, stopped])).toEqual({ count: 0, single: null });
    expect(attentionShortcut([running, failed])).toEqual({ count: 1, single: failed });
    const processes = { ...running, domainId: 9, processesFailed: { count: 1, names: ['queue'] } };
    expect(attentionShortcut([running, failed, processes]).count).toBe(2);
    expect(attentionShortcut([running, failed, processes]).single).toBeNull();
});

test('the shortcuts in their order; below 768 px the last two are behind "More shortcuts"', () => {
    expect(shortcutIds({ isAdmin: true, apps: [running, unset] })).toEqual({ shown: ['add', 'attention', 'runtime', 'server'], more: false });
    expect(shortcutIds({ isAdmin: true, apps: [running] }).shown).toEqual(['attention', 'runtime', 'server']);
    expect(shortcutIds({ isAdmin: false, apps: [running, unset] })).toEqual({ shown: ['add', 'attention'], more: false });
    expect(shortcutIds({ isAdmin: true, apps: [running, unset], narrow: true })).toEqual({ shown: ['add', 'attention'], more: true });
    expect(shortcutIds({ isAdmin: true, apps: [running, unset], narrow: true, expanded: true }).shown).toHaveLength(4);
    // A customer has nothing behind "More shortcuts".
    expect(shortcutIds({ isAdmin: false, apps: [running, unset], narrow: true }).more).toBe(false);
});

test('the Server shortcut counts the first-run list of the Server page until its "Got it", and shows the server otherwise', () => {
    const server = { os: 'Ubuntu', build_deps: { gcc: true }, selinux: null };
    const update = { installed: '1.6.0-1', available: false, latest: { full: '1.6.0-1' } };
    const dismissed = { serverSetup: 'dismissed' };
    expect(serverShortcut(serverShortcutCtx({ server, update, prefs: dismissed }))).toMatchObject({ state: 'ok', params: { version: '1.6.0-1' } });
    expect(serverShortcut(serverShortcutCtx({ server: null, update: null })).state).toBe('loading');
    expect(serverShortcut(serverShortcutCtx({ server, update: { ...update, available: true, latest: { full: '1.7.0-1' } }, prefs: dismissed })))
        .toMatchObject({ state: 'issue', issue: 'updateAvailable', params: { version: '1.7.0-1' } });
    expect(serverShortcut(serverShortcutCtx({ server: { ...server, build_deps: { gcc: false } }, update, prefs: dismissed }))).toMatchObject({ issue: 'buildToolsMissing' });
    // The list is open: it waits for the parts that decide its items, then counts them.
    expect(serverShortcut(serverShortcutCtx({ server, update, prefs: {} })).state).toBe('loading');
    const toolchains = { runtimes: { go: { toolchainKind: 'managed', installed: [{ id: '1.27.5' }] } } };
    const settings = { memoryMb: 512, cpuPercent: 100, tasks: 512, buildTimeout: 3600, buildMemoryMb: 2048, buildCpuPercent: 100, buildTasks: 2048 };
    expect(serverShortcut(serverShortcutCtx({ server, update, toolchains, settings, prefs: {} })))
        .toMatchObject({ state: 'setup', intent: 'info', setup: { done: 3, total: 4 } });
    expect(serverShortcut(serverShortcutCtx({ server, update, toolchains, settings: { ...settings, memoryMb: 0, cpuPercent: 0, tasks: 0, buildMemoryMb: 0, buildCpuPercent: 0, buildTasks: 4096 }, prefs: {} })))
        .toMatchObject({ state: 'setup', setup: { done: 2, total: 4 } });
    // A part that failed leaves the list out: the server's own state.
    expect(serverShortcut(serverShortcutCtx({ server, update, toolchains, prefs: {}, errors: { settings: true } }))).toMatchObject({ state: 'ok' });
    // The list is open and an update is available, or the last one failed: the update is the state, the count stays (review of WP2.3).
    const factory = { ...settings, memoryMb: 0, cpuPercent: 0, tasks: 0, buildMemoryMb: 0, buildCpuPercent: 0, buildTasks: 4096 };
    expect(serverShortcut(serverShortcutCtx({ server, update: { ...update, available: true, latest: { full: '1.7.0-1' } }, toolchains, settings: factory, prefs: {} })))
        .toEqual({ state: 'issue', intent: 'info', issue: 'updateAvailable', params: { version: '1.7.0-1' }, setup: { done: 2, total: 4 } });
    expect(serverShortcut(serverShortcutCtx({ server, update: { ...update, lastFailedVersion: '1.7.0-1' }, toolchains, settings: factory, prefs: {} })))
        .toMatchObject({ state: 'issue', issue: 'updateFailed', params: { version: '1.7.0-1' }, setup: { done: 2, total: 4 } });
});

test('the first-run steps of both roles', () => {
    expect(firstRunSteps({ isAdmin: true, ready: null })).toEqual([{ id: 'runtime', done: null }, { id: 'add', done: false }, { id: 'open', done: false }]);
    expect(firstRunSteps({ isAdmin: true, ready: 2 })[0]).toEqual({ id: 'runtime', done: true });
    expect(firstRunSteps({ isAdmin: true, ready: 0 })[0]).toEqual({ id: 'runtime', done: false });
    expect(firstRunSteps({ isAdmin: false }).map(step => step.id)).toEqual(['add', 'upload', 'open']);
});

test('the remembered query: only what differs from the defaults, under the account, restored on a bare address', () => {
    const store = new Map();
    const storage = { getItem: key => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) };
    const url = { state: 'attention', q: 'shop', runtime: null, toolchain: null, pending: false, sort: 'attention', dir: 'asc', page: 2, per: 50, owner: null, job: false };
    expect(rememberedQuery(url)).toEqual({ state: 'attention', q: 'shop', page: 2 });
    expect(writeListMemory(storage, 'abc123', url)).toBe(true);
    expect(JSON.parse(store.get('runway.abc123.list'))).toEqual({ state: 'attention', q: 'shop', page: 2 });
    expect(readListMemory(storage, 'abc123')).toEqual({ state: 'attention', q: 'shop', page: 2 });
    // Another account of the same browser has its own.
    expect(readListMemory(storage, 'other')).toBeNull();
    // Nothing but defaults: nothing is kept.
    writeListMemory(storage, 'abc123', { ...url, state: 'all', q: '', page: 1 });
    expect(store.has('runway.abc123.list')).toBe(false);
    // Without an account key nothing is stored.
    expect(writeListMemory(storage, null, url)).toBe(false);
    // Unknown and broken entries are left out.
    store.set('runway.abc123.list', JSON.stringify({ state: 'running', evil: '<script>', page: { x: 1 } }));
    expect(readListMemory(storage, 'abc123')).toEqual({ state: 'running' });
    store.set('runway.abc123.list', '{not json');
    expect(readListMemory(storage, 'abc123')).toBeNull();
    forgetListMemory(storage, 'abc123');
    expect(store.has('runway.abc123.list')).toBe(false);
    expect(hasListParams('')).toBe(false);
    expect(hasListParams('?job=1')).toBe(false);
    expect(hasListParams('?state=running')).toBe(true);
    expect(hasListParams('?per=50')).toBe(true);
    expect(Object.values(clearedQuery()).every(value => value === null)).toBe(true);
    // The selection goes with a new filter or search, not with a new page or sort.
    expect(filterKey(url)).toBe(filterKey({ ...url, page: 3, sort: 'name', dir: 'desc' }));
    expect(filterKey(url)).not.toBe(filterKey({ ...url, q: 'sho' }));
});

test('the selection over pages: the library reports its page, the other pages stay selected', () => {
    expect(pageSelection([1, 2, 30, 31], [1, 2, 3])).toEqual([1, 2]);
    // A row of the page unticked: the other pages keep theirs.
    expect(mergeSelection([1, 2, 30, 31], [1, 2, 3], [2])).toEqual([30, 31, 2]);
    // The page selected through the header checkbox.
    expect(mergeSelection([30], [1, 2, 3], [1, 2, 3])).toEqual([30, 1, 2, 3]);
    // Nothing of another page can come in through the page's report.
    expect(mergeSelection([], [1, 2], [1, 99])).toEqual([1]);
    const rows = [unset, failed, stopped, running];
    expect(orderedSelection([1, 5, 7, 42], rows).map(row => row.domainId)).toEqual([5, 1]);
});

test('the columns a width leaves: Memory below 1100 px, Runtime below 900 px', () => {
    expect(columnsFor(null)).toEqual({ memory: true, runtime: true, narrow: false });
    expect(columnsFor(1200)).toEqual({ memory: true, runtime: true, narrow: false });
    expect(columnsFor(1000)).toEqual({ memory: false, runtime: true, narrow: false });
    expect(columnsFor(800)).toEqual({ memory: false, runtime: false, narrow: false });
    // Below 560 px the footer keeps the pages and leaves out the rows per page.
    expect(columnsFor(358)).toEqual({ memory: false, runtime: false, narrow: true });
});

test('the row menu and the restart question of the home', () => {
    expect(rowMenu(running)).toEqual(['open', 'open-site', 'logs', 'deploy', 'restart', 'stop']);
    expect(rowMenu(stopped)).toEqual(['open', 'logs', 'deploy']);
    // A background worker has no site; a failed one can be stopped (it stops trying).
    expect(rowMenu(failed)).toEqual(['open', 'logs', 'deploy', 'stop']);
    expect(rowMenu({ ...running, state: 'disabled' })).toEqual(['open', 'open-site', 'logs']);
    expect(rowMenu({ ...running, state: 'tampered' })).toEqual(['open', 'open-site', 'logs', 'deploy']);
    expect(rowMenu(unset)).toEqual(['open']);
    // The home has no mode of its own: the account's remembered one decides while it never chose.
    expect(rowRestartAsks({ view: 'simple', confirmRestart: null })).toBe(true);
    expect(rowRestartAsks({ view: 'advanced', confirmRestart: null })).toBe(false);
    expect(rowRestartAsks({ view: 'advanced', confirmRestart: true })).toBe(true);
    expect(rowRestartAsks({ view: 'simple', confirmRestart: false })).toBe(false);
    expect(rowRestartAsks(null)).toBe(true);
});

test('the attention queue: the cause of a line and the action that fixes it', () => {
    expect(rowCause(describeRow(failed))).toMatchObject({ id: 'exitCode' });
    expect(attentionActions(describeRow(failed))).toEqual([{ id: 'logs', params: null }, { id: 'start', params: null }]);
    // A failed additional process: its log, with the process named.
    const processes = { ...running, processesFailed: { count: 1, names: ['queue'] } };
    expect(rowCause(describeRow(processes))).toMatchObject({ id: 'processes', params: { names: ['queue'] } });
    expect(attentionActions(describeRow(processes))).toEqual([{ id: 'logs', params: { process: 'queue' } }]);
    // A suspension only an administrator lifts: nothing for a customer, the page for an administrator.
    const suspended = { ...running, state: 'suspended' };
    expect(attentionActions(describeRow(suspended), false)).toEqual([]);
    expect(attentionActions(describeRow(suspended), true)).toEqual([{ id: 'open', params: null }]);
    // Restart attempts come second; the list words the first cause it knows.
    expect(rowCause(describeRow({ ...failed, result: 'oom-kill', startLimitHit: true, restarts: 3 }))).toMatchObject({ id: 'oom' });
    expect(rowCause(describeRow(running))).toBeNull();
    expect(rowCause(describeRow({ ...running, state: 'disabled' }))).toMatchObject({ id: 'disabled' });
});

test('the footer figures of an administrator', () => {
    expect(footerFigures(null)).toBeNull();
    expect(footerFigures({ project_summary: { cpu_percent: 0.04, memory_used_bytes: 5976883 } })).toEqual({ cpu: 0.04, memory: 5976883 });
    expect(footerFigures({ project_summary: {} })).toEqual({ cpu: null, memory: null });
});

test('500 rows: every one of the demo states lands where the shortcuts and the queue count it', () => {
    const rows = overviewRows(500);
    const attention = attentionShortcut(rows);
    expect(attention.count).toBe(rows.filter(row => row.configured && ['failed', 'tampered', 'suspended'].includes(describeRow(row).state)
        || (row.configured && describeRow(row).state === 'running' && describeRow(row).problem)).length);
    expect(homeState(rows)).toBe('list');
    expect(addShortcut(rows).hidden).toBe(false);
});
