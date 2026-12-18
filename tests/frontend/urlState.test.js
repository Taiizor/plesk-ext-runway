// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';
import { BASENAME, historyStep, withRouter } from './testRouter';
import { STAGE, taskTarget } from '../../src/frontend/lib/targets';
import {
    LIST_SORTS, LIST_STATES, URL_PARAMS, parseParam, planUrlChange, pushedOverlays, readUrlState, scopedChanges,
} from '../../src/frontend/lib/urlState';

// The parameters of Runway's addresses (docs/UI-REDESIGN.md section 2.2): how they are read, and
// what a change does to the browser history. The hook runs on a stand-in of the SDK's router
// over jsdom's history.
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ withRouter }));
const {
    basenameOf, documentPath, hrefOf, overlaysPush, resolveTo, searchOf, useRouter, withRunwayRouter,
} = await import('../../src/frontend/lib/router');
const { useUrlState } = await import('../../src/frontend/lib/useUrlState');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');

const original = { window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT };
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: `http://localhost${BASENAME}/domain?site_id=1` });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    leaveGuard.reset();
    dom.window.close();
    Object.assign(globalThis, original);
});

const here = () => window.location.pathname.slice(BASENAME.length) + window.location.search;
const loc = (search, state = null) => ({ pathname: '/domain', search, hash: '', state });
const plan = (page, search, changes, state = null, options) => planUrlChange(URL_PARAMS[page], loc(search, state), changes, options);

test('every parameter has its default, and an unknown value falls back to it', () => {
    expect(readUrlState(URL_PARAMS.overview, '')).toEqual({
        state: 'all', q: '', runtime: null, toolchain: null, pending: false, owner: null, sort: 'attention', dir: 'asc', page: 1, per: null, job: false,
    });
    expect(readUrlState(URL_PARAMS.overview, '?state=attention&q=shop&runtime=go&toolchain=1.27.4&pending=1&sort=memory&dir=desc&page=3&per=50&job=1')).toEqual({
        state: 'attention', q: 'shop', runtime: 'go', toolchain: '1.27.4', pending: true, owner: null, sort: 'memory', dir: 'desc', page: 3, per: 50, job: true,
    });
    expect(readUrlState(URL_PARAMS.overview, '?state=broken&sort=size&dir=up&page=0&per=30&pending=yes&runtime=a%20b&job=yes')).toEqual({
        state: 'all', q: '', runtime: null, toolchain: null, pending: false, owner: null, sort: 'attention', dir: 'asc', page: 1, per: null, job: false,
    });
    expect(readUrlState(URL_PARAMS.domain, '?site_id=1')).toEqual({
        view: null, step: null, card: null, task: null, tab: 'overview', section: null, source: 'app', process: null, lines: 300, q: '',
        deployment: null, list: 'history', type: null, release: null, item: null, range: '1h', job: false,
    });
    expect(readUrlState(URL_PARAMS.domain, '?view=expert&source=system&lines=99999&range=1y&list=all&card=../etc').view).toBeNull();
    expect(readUrlState(URL_PARAMS.domain, '?view=expert&source=system&lines=99999&range=1y&list=all&card=../etc')).toMatchObject({
        source: 'app', lines: 300, range: '1h', list: 'history', card: null,
    });
    expect(readUrlState(URL_PARAMS.domain, '?view=advanced&source=deploy&lines=5000&range=7d&card=env&task=logs&release=r-12&item=nightly')).toMatchObject({
        view: 'advanced', source: 'deploy', lines: 5000, range: '7d', card: 'env', task: 'logs', release: 'r-12', item: 'nightly',
    });
    expect(readUrlState(URL_PARAMS.toolchains, '?runtime=rust&task=install&job=1')).toEqual({ runtime: 'rust', task: 'install', job: true });
    expect(readUrlState(URL_PARAMS.toolchains, '?task=remove&job=true')).toEqual({ runtime: null, task: null, job: false });
    // "Used by" of a Java build on Toolchains leads to the home filtered by a toolchain with a "+" (WP2.4).
    expect(readUrlState(URL_PARAMS.overview, '?runtime=java&toolchain=21.0.5%2B11')).toMatchObject({ runtime: 'java', toolchain: '21.0.5+11' });
    expect(readUrlState(URL_PARAMS.overview, '?toolchain=%2B11').toolchain).toBeNull();
    expect(readUrlState(URL_PARAMS.settings, '?card=limits&view=advanced')).toEqual({ card: 'limits', view: 'advanced', job: false });
    expect(readUrlState(URL_PARAMS.add, '?step=runtime').step).toBe('runtime');
    expect(readUrlState(URL_PARAMS.add, '?step=finish').step).toBeNull();
    expect(readUrlState(URL_PARAMS.add, '?step=code&job=1')).toEqual({ step: 'code', job: true });
    // A search text is cut, never refused; numbers are whole and in range.
    expect(parseParam(URL_PARAMS.overview.q, 'x'.repeat(500))).toHaveLength(200);
    expect(['12', '1.5', '-1', '1e3', ''].map(value => parseParam(URL_PARAMS.overview.page, value))).toEqual([12, 1, 1, 1, 1]);
    expect(LIST_STATES).toEqual(['all', 'running', 'stopped', 'attention', 'notsetup']);
    expect(LIST_SORTS).toContain('restarts');
});

test('the tab accepts the names of the new console and maps the ids of the old page', () => {
    // From the console on (WP5.1, section 12.7) the new tabs answer and the old ids are mapped.
    expect(STAGE).toBe('console');
    const tab = value => readUrlState(URL_PARAMS.domain, `?tab=${value}`).tab;
    expect(['overview', 'deployments', 'logs', 'tasks', 'settings'].map(tab)).toEqual(['overview', 'deployments', 'logs', 'tasks', 'settings']);
    // "help" is the Overview tab (the page opens the help drawer: resolveTab() says so).
    expect(['status', 'project', 'operations', 'schedules', 'help'].map(tab)).toEqual(['overview', 'deployments', 'deployments', 'tasks', 'overview']);
    // Anything else is the default tab, as the address without a tab.
    expect(['', 'nope', 'Logs', '__proto__'].map(tab)).toEqual(['overview', 'overview', 'overview', 'overview']);
    expect(URL_PARAMS.domain.tab.fallback).toBe('overview');
    // The tab that is open by default is never written into the address: choosing it on the bare
    // address is no navigation (no entry that changes nothing), and from another tab it is the bare address.
    expect(plan('domain', '?site_id=1', { tab: 'overview' }).action).toBe('none');
    expect(plan('domain', '?site_id=1', { tab: 'status' }).action).toBe('none');
    expect(plan('domain', '?site_id=1&tab=logs', { tab: 'overview' })).toEqual({ action: 'push', search: '?site_id=1', state: null, delta: 0 });
    // An old spelling of the default leaves the address without a new entry.
    expect(plan('domain', '?site_id=1&tab=status', { tab: 'overview' })).toMatchObject({ action: 'replace', search: '?site_id=1' });
    expect(plan('domain', '?site_id=1&tab=schedules', { tab: 'tasks' })).toMatchObject({ action: 'replace', search: '?site_id=1&tab=tasks' });
});
test('a mode, a tab and a list page push an entry; sections, filters, sort and log options replace it', () => {
    const kinds = page => Object.keys(URL_PARAMS[page]).reduce((all, name) => ({ ...all, [name]: URL_PARAMS[page][name].history }), {});
    expect(kinds('overview')).toEqual({
        state: 'replace', q: 'replace', runtime: 'replace', toolchain: 'replace', pending: 'replace', owner: 'replace', sort: 'replace', dir: 'replace',
        page: 'push', per: 'replace', job: 'overlay',
    });
    expect(kinds('domain')).toEqual({
        view: 'push', step: 'replace', card: 'overlay', task: 'overlay', tab: 'push', section: 'replace', source: 'replace', process: 'replace',
        lines: 'replace', q: 'replace', deployment: 'replace', list: 'replace', type: 'replace', release: 'overlay', item: 'replace', range: 'replace',
        job: 'overlay',
    });
    expect(kinds('toolchains')).toEqual({ runtime: 'replace', task: 'overlay', job: 'overlay' });
    expect(kinds('settings')).toEqual({ card: 'overlay', view: 'push', job: 'overlay' });
    // The wizard's step replaces the entry; the drawer of an installation started from its Runtime step is an overlay (WP4.1).
    expect(kinds('add')).toEqual({ step: 'replace', job: 'overlay' });

    expect(plan('domain', '?site_id=1', { tab: 'logs' })).toEqual({ action: 'push', search: '?site_id=1&tab=logs', state: null, delta: 0 });
    expect(plan('domain', '?site_id=1&tab=logs', { view: 'simple' }).action).toBe('push');
    expect(plan('overview', '', { page: 2 })).toMatchObject({ action: 'push', search: '?page=2' });
    expect(plan('domain', '?site_id=1&tab=logs', { source: 'deploy', lines: 1000 })).toEqual({
        action: 'replace', search: '?site_id=1&tab=logs&source=deploy&lines=1000', state: null, delta: 0,
    });
    expect(plan('overview', '?state=running', { q: 'api', sort: 'name' })).toMatchObject({ action: 'replace', search: '?state=running&q=api&sort=name' });
    // One call that changes a pushing parameter pushes once, whatever else it changes.
    expect(plan('domain', '?site_id=1', { tab: 'logs', source: 'deploy' })).toMatchObject({ action: 'push', search: '?site_id=1&tab=logs&source=deploy' });
    // A value that has its default leaves the address; nothing changed is no navigation.
    expect(plan('overview', '?state=running&page=2', { state: 'all', page: 1 })).toMatchObject({ action: 'push', search: '' });
    expect(plan('overview', '?state=running', { state: 'running' }).action).toBe('none');
    expect(plan('overview', '?q=a%20b', { q: 'a b' }).action).toBe('none');
    expect(plan('domain', '?site_id=1', { tab: null, source: 'app', unknown: 'x' }).action).toBe('none');
    // An invalid value is the default, and the parameters of other owners stay as they are.
    expect(plan('domain', '?dom_id=7&site_id=1&context=x&tab=logs', { tab: 'nope' })).toMatchObject({ action: 'push', search: '?dom_id=7&site_id=1&context=x' });
    // A page that corrects its own address on load does not add an entry.
    expect(plan('domain', '?site_id=1', { tab: 'logs' }, null, { history: 'replace' }).action).toBe('replace');
    expect(plan('overview', '', { q: 'x' }, null, { history: 'push' }).action).toBe('push');
});

test('the log options belong to the Logs tab: a change of tab drops them unless it names them (the review of WP5.3)', () => {
    // Which parameters are the Logs tab's own.
    expect(Object.keys(URL_PARAMS.domain).filter(name => URL_PARAMS.domain[name].scope === 'logs')).toEqual(['source', 'process', 'lines', 'q', 'deployment']);
    const record = '?site_id=1&tab=logs&source=deployment&deployment=20261217T163712-abc&lines=1000&q=error';
    // "View log", then another tab: no other tab carries the record (a strip tab, "Configure", a task's tab).
    expect(plan('domain', record, { tab: 'deployments', card: null, section: null })).toMatchObject({ action: 'push', search: '?site_id=1&tab=deployments' });
    expect(plan('domain', record, { tab: null })).toMatchObject({ action: 'push', search: '?site_id=1' });
    // The Logs tab opened from another tab without options: the application's log (an old address that carries them included).
    expect(plan('domain', '?site_id=1&tab=deployments&source=deployment&deployment=x&process=web', { tab: 'logs' }))
        .toMatchObject({ action: 'push', search: '?site_id=1&tab=logs' });
    // ... and with its options: they are taken ("View log" of the history, "Logs" of a process).
    expect(plan('domain', '?site_id=1&tab=deployments', { tab: 'logs', source: 'deployment', deployment: 'x' }))
        .toMatchObject({ action: 'push', search: '?site_id=1&tab=logs&source=deployment&deployment=x' });
    expect(plan('domain', '?site_id=1', { tab: 'logs', source: null, deployment: null, process: 'web' })).toMatchObject({ search: '?site_id=1&tab=logs&process=web' });
    // Inside the Logs tab the options stay: changing one, or naming the tab again, keeps the others.
    expect(plan('domain', record, { source: 'deploy' })).toMatchObject({ action: 'replace', search: record.replace('source=deployment', 'source=deploy') });
    expect(plan('domain', record, { tab: 'logs' }).action).toBe('none');
    // A change without the tab never touches them, nor the parameters of the other tabs (the range of the metrics).
    expect(plan('domain', '?site_id=1&tab=logs&source=deploy&range=24h', { view: 'advanced' })).toMatchObject({ search: '?site_id=1&tab=logs&source=deploy&range=24h&view=advanced' });
    expect(plan('domain', '?site_id=1&tab=logs&source=deploy&range=24h', { tab: 'overview' })).toMatchObject({ search: '?site_id=1&range=24h' });
    // The rule alone: what it adds, and that pages without a tab are left alone.
    expect(scopedChanges(URL_PARAMS.domain, { tab: 'logs' }, { tab: 'tasks' })).toEqual({ source: null, process: null, lines: null, q: null, deployment: null, tab: 'tasks' });
    expect(scopedChanges(URL_PARAMS.domain, { tab: 'logs' }, { tab: 'logs', q: 'x' })).toEqual({ tab: 'logs', q: 'x' });
    expect(scopedChanges(URL_PARAMS.domain, { tab: 'logs' }, { q: 'x' })).toEqual({ q: 'x' });
    expect(scopedChanges(URL_PARAMS.overview, {}, { q: 'x' })).toEqual({ q: 'x' });
    expect(scopedChanges(URL_PARAMS.domain, {}, null)).toEqual({});
});

test('"View logs" of the console after "View log" of a record shows the application\'s log (the review of WP5.3)', () => {
    // The changes a target of the page makes (targetChanges() of app/useHeroActions.js: the query without the page's identity).
    const changes = target => Object.keys(target.query).filter(name => name !== 'site_id').reduce((all, name) => ({ ...all, [name]: target.query[name] }), {});
    const record = '?site_id=1&view=advanced&tab=logs&source=deployment&deployment=20261217T163712-abc';
    // Straight from the Logs tab that shows the record (the header's "View logs", the failure block's).
    expect(plan('domain', record, changes(taskTarget('logs', 'advanced', { siteId: 1 })))).toMatchObject({ action: 'replace', search: '?site_id=1&view=advanced&tab=logs' });
    // From another tab whose address still carries the record (an address of before the fix).
    const stale = '?site_id=1&view=advanced&tab=deployments&source=deployment&deployment=20261217T163712-abc&process=web';
    expect(plan('domain', stale, changes(taskTarget('logs', 'advanced', { siteId: 1 })))).toMatchObject({ action: 'push', search: '?site_id=1&view=advanced&tab=logs' });
    // A link that names a log keeps it: the build log after a failed deployment, one process.
    expect(plan('domain', record, changes(taskTarget('logs', 'advanced', { siteId: 1, params: { source: 'deploy' } }))))
        .toMatchObject({ search: '?site_id=1&view=advanced&tab=logs&source=deploy' });
    expect(plan('domain', stale, changes(taskTarget('logs', 'advanced', { siteId: 1, params: { process: 'queue' } }))))
        .toMatchObject({ search: '?site_id=1&view=advanced&tab=logs&process=queue' });
});

test('opening a drawer pushes exactly one entry, and closing it goes back when Runway pushed it', () => {
    const opened = plan('domain', '?site_id=1', { card: 'env' });
    expect(opened).toEqual({ action: 'push', search: '?site_id=1&card=env', state: { rw: { overlays: ['card'] } }, delta: 0 });
    expect(pushedOverlays(opened.state)).toEqual(['card']);
    // Inside the drawer a replacing parameter keeps the entry and what it knows.
    const inside = plan('domain', opened.search, { item: 'nightly' }, opened.state);
    expect(inside).toEqual({ action: 'replace', search: '?site_id=1&card=env&item=nightly', state: { rw: { overlays: ['card'] } }, delta: 0 });
    // The close button, Cancel and a successful save: one entry back.
    expect(plan('domain', inside.search, { card: null, item: null }, inside.state)).toMatchObject({ action: 'back', delta: -1, search: '?site_id=1' });
    // A deep link opened on load has nothing underneath: the entry is replaced.
    expect(plan('domain', '?site_id=1&card=env', { card: null })).toEqual({ action: 'replace', search: '?site_id=1', state: null, delta: 0 });
    // Another card in the same drawer is not another entry.
    expect(plan('domain', opened.search, { card: 'health' }, opened.state)).toMatchObject({ action: 'replace', search: '?site_id=1&card=health', state: { rw: { overlays: ['card'] } } });

    // A dialog on top of a drawer: each is one entry; closing both goes back two.
    const dialog = plan('domain', '?site_id=1&task=rollback', { release: 'r-3' }, { rw: { overlays: ['task'] } });
    expect(dialog).toMatchObject({ action: 'push', search: '?site_id=1&task=rollback&release=r-3', state: { rw: { overlays: ['task', 'release'] } } });
    expect(plan('domain', dialog.search, { release: null }, dialog.state)).toMatchObject({ action: 'back', delta: -1 });
    expect(plan('domain', dialog.search, { release: null, task: null }, dialog.state)).toMatchObject({ action: 'back', delta: -2 });
    // Closing the outer one alone cannot be a step back: the entry is replaced and forgets it.
    expect(plan('domain', dialog.search, { task: null }, dialog.state)).toMatchObject({ action: 'replace', search: '?site_id=1&release=r-3', state: { rw: { overlays: ['release'] } } });
    // A tab change with a drawer open starts a new entry that knows no pushed drawer.
    expect(plan('domain', opened.search, { tab: 'logs', card: null }, opened.state)).toMatchObject({ action: 'push', search: '?site_id=1&tab=logs', state: null });
    expect(plan('toolchains', '', { task: 'install', runtime: 'go' })).toMatchObject({ action: 'push', search: '?task=install&runtime=go', state: { rw: { overlays: ['task'] } } });
    expect(plan('settings', '', { job: true })).toMatchObject({ action: 'push', search: '?job=1' });
    // Where a step back would reload the document (a page reached through a Runway link), a drawer
    // opens in place and is closed in place; a pushing parameter still pushes, without it.
    const inPlace = plan('settings', '', { job: true }, null, { overlays: 'replace' });
    expect(inPlace).toEqual({ action: 'replace', search: '?job=1', state: null, delta: 0 });
    expect(plan('settings', inPlace.search, { job: null }, inPlace.state)).toEqual({ action: 'replace', search: '', state: null, delta: 0 });
    expect(plan('domain', '?site_id=1', { tab: 'logs', card: 'env' }, null, { overlays: 'replace' })).toEqual({ action: 'push', search: '?site_id=1&tab=logs&card=env', state: null, delta: 0 });
    // A drawer that was pushed before is still closed with the step back.
    expect(plan('domain', opened.search, { card: null }, opened.state, { overlays: 'replace' })).toMatchObject({ action: 'back', delta: -1 });
    // State of the entry that is not Runway's stays on a replace.
    expect(plan('overview', '', { q: 'a' }, { other: 1 }).state).toEqual({ other: 1 });
    expect(pushedOverlays({ rw: { overlays: 'card' } })).toEqual([]);
});

test('the pieces of an address: base URL, place and link', () => {
    expect(basenameOf(`${BASENAME}/domain`, '/domain')).toBe(BASENAME);
    expect(basenameOf(`${BASENAME}/`, '/')).toBe(BASENAME);
    expect(basenameOf('/domain', '/domain')).toBe('');
    expect(basenameOf('/elsewhere', '/domain')).toBe('');
    const at = { pathname: '/domain', search: '?site_id=1&tab=logs', hash: '' };
    expect(resolveTo('/overview', at)).toEqual({ pathname: '/overview', search: '', hash: '' });
    expect(resolveTo('/domain?site_id=2#top', at)).toEqual({ pathname: '/domain', search: '?site_id=2', hash: '#top' });
    expect(resolveTo('?tab=settings', at)).toEqual({ pathname: '/domain', search: '?tab=settings', hash: '' });
    expect(resolveTo({ search: 'site_id=1' }, at)).toEqual({ pathname: '/domain', search: '?site_id=1', hash: '' });
    expect(resolveTo({ pathname: '/settings' }, at)).toEqual({ pathname: '/settings', search: '', hash: '' });
    expect(resolveTo({ pathname: '/domain' }, at)).toEqual({ pathname: '/domain', search: '?site_id=1&tab=logs', hash: '' });
    expect(hrefOf(resolveTo('/domain?site_id=2', at), BASENAME)).toBe(`${BASENAME}/domain?site_id=2`);
    expect([searchOf('a=1'), searchOf('?a=1'), searchOf(''), searchOf('?'), searchOf(null)]).toEqual(['?a=1', '?a=1', '', '', '']);
});

const PARAMS = URL_PARAMS.domain;
let latest;
const Probe = () => {
    const [url, setUrl] = useUrlState(PARAMS);
    const router = useRouter();
    latest = { url, setUrl, router };
    return createElement('output', null, `${url.tab || 'overview'}/${url.card || '-'}/${url.source}`);
};
const Page = withRunwayRouter(Probe);
const set = async (changes, options) => {
    await act(async () => {
        latest.setUrl(changes, options);
    });
};
const back = async () => {
    const step = historyStep();
    await act(async () => {
        window.history.back();
        await step;
    });
};

test('useUrlState reads the address and writes it through the router: a tab is an entry, Back returns to the tab before', async () => {
    await act(async () => root.render(createElement(Page)));
    const shown = () => document.querySelector('output').textContent;
    expect(shown()).toBe('overview/-/app');
    expect(latest.router.basename).toBe(BASENAME);
    expect(latest.router.location.pathname).toBe('/domain');
    expect(latest.router.href('/overview')).toBe(`${BASENAME}/overview`);
    const start = window.history.length;

    await set({ tab: 'settings' });
    expect([here(), shown(), window.history.length - start]).toEqual(['/domain?site_id=1&tab=settings', 'settings/-/app', 1]);
    await set({ tab: 'logs', source: 'deploy' });
    expect([here(), shown(), window.history.length - start]).toEqual(['/domain?site_id=1&tab=logs&source=deploy', 'logs/-/deploy', 2]);
    // A log option rewrites the entry.
    await set({ lines: 1000 });
    expect([here(), window.history.length - start]).toEqual(['/domain?site_id=1&tab=logs&source=deploy&lines=1000', 2]);
    await set({ lines: 1000 });
    expect(window.history.length - start).toBe(2);
    await back();
    expect([here(), shown()]).toEqual(['/domain?site_id=1&tab=settings', 'settings/-/app']);
    await back();
    expect([here(), shown()]).toEqual(['/domain?site_id=1', 'overview/-/app']);
});

test('closing a pushed drawer goes back one entry; a deep-linked drawer is closed in place', async () => {
    await act(async () => root.render(createElement(Page)));
    const shown = () => document.querySelector('output').textContent;
    const start = window.history.length;
    await set({ card: 'env' });
    expect([here(), shown(), window.history.length - start]).toEqual(['/domain?site_id=1&card=env', 'overview/env/app', 1]);
    expect(window.history.state.usr).toEqual({ rw: { overlays: ['card'] } });
    // Close: the entry underneath is the page without the drawer.
    const step = historyStep();
    await act(async () => {
        latest.setUrl({ card: null });
        await step;
    });
    expect([here(), shown()]).toEqual(['/domain?site_id=1', 'overview/-/app']);
    expect(window.history.state.idx).toBe(0);

    // Opened by its address (no entry of Runway underneath): closing replaces, Back would leave the page.
    await act(async () => {
        window.history.replaceState({ idx: 0 }, '', `${BASENAME}/domain?site_id=1&card=health`);
        window.dispatchEvent(new window.Event('popstate'));
    });
    expect(shown()).toBe('overview/health/app');
    const length = window.history.length;
    await set({ card: null });
    expect([here(), shown(), window.history.length]).toEqual(['/domain?site_id=1', 'overview/-/app', length]);
    expect(window.history.state.idx).toBe(0);
});

test('on a page reached through a Runway link a drawer opens and closes in place: a step back would reload the document', async () => {
    await act(async () => root.render(createElement(Page)));
    const shown = () => document.querySelector('output').textContent;
    // The document was loaded with the domain page: the panel's router knows that path.
    expect([documentPath(window), overlaysPush(window)]).toEqual([`${BASENAME}/domain`, true]);
    // A Runway link to another page (the SDK router's pushState, which the panel's router never hears).
    await act(async () => {
        latest.router.go('/settings');
    });
    expect([here(), overlaysPush(window)]).toEqual(['/settings', false]);
    const start = window.history.length;
    await set({ card: 'limits' });
    expect([here(), shown(), window.history.length - start]).toEqual(['/settings?card=limits', 'overview/limits/app', 0]);
    expect(window.history.state.usr).toBeNull();
    // Closed in place: no step through the history that the panel's router would hear.
    let stepped = false;
    const heard = () => {
        stepped = true;
    };
    window.addEventListener('popstate', heard);
    await set({ card: null });
    window.removeEventListener('popstate', heard);
    expect([here(), shown(), window.history.length - start, stepped]).toEqual(['/settings', 'overview/-/app', 0, false]);
    // Back on the page the document was loaded with: drawers push again.
    await back();
    expect([here(), overlaysPush(window)]).toEqual(['/domain?site_id=1', true]);
    await set({ card: 'env' });
    expect(window.history.state.usr).toEqual({ rw: { overlays: ['card'] } });
});

/**
 * A browser with the Navigation API, as far as the leave guard uses it: every step through the
 * history first fires a cancellable "navigate" event of type "traverse" (also history.go() of a
 * script), and a cancelled step does not happen.
 */
const withNavigation = () => {
    const listeners = [];
    window.navigation = {
        addEventListener: (type, listener) => listeners.push(listener),
        removeEventListener: (type, listener) => listeners.splice(listeners.indexOf(listener), 1),
        traverseTo: () => ({ committed: Promise.resolve(), finished: Promise.resolve() }),
    };
    const go = window.history.go.bind(window.history);
    const prevented = [];
    window.history.go = delta => {
        const event = {
            navigationType: 'traverse', cancelable: true, prevented: false,
            destination: { url: `http://localhost${BASENAME}/domain?site_id=1`, key: 'k0', sameDocument: true },
            preventDefault() {
                this.prevented = true;
            },
        };
        listeners.forEach(listener => listener(event));
        prevented.push(event.prevented);
        if (!event.prevented) {
            go(delta);
        }
    };
    return prevented;
};

for (const navigation of [false, true]) {
    test(`a forced change passes the leave guard, also when it closes a drawer with a step back (${navigation ? 'Navigation API' : 'popstate'})`, async () => {
        const prevented = navigation ? withNavigation() : null;
        await act(async () => root.render(createElement(Page)));
        const shown = () => document.querySelector('output').textContent;
        const uninstall = leaveGuard.install(window);
        try {
            await set({ card: 'env' });
            // The drawer holds unsaved changes: closing it the ordinary way asks, and "Cancel" keeps it open.
            const drawer = leaveGuard.register({ dirty: true, params: ['card'] });
            let result = null;
            await act(async () => {
                result = latest.setUrl({ card: null });
            });
            expect([result, leaveGuard.asking(), here()]).toEqual([false, true, '/domain?site_id=1&card=env']);
            leaveGuard.answer(false);
            // Saved (or discarded) by its own button: the drawer closes with force, one entry back, and nothing asks or takes the step back.
            const step = historyStep();
            await act(async () => {
                result = latest.setUrl({ card: null }, { force: true });
                await step;
            });
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 20));
            });
            expect([result, leaveGuard.asking(), here(), shown(), window.history.state.idx]).toEqual([true, false, '/domain?site_id=1', 'overview/-/app', 0]);
            if (prevented) {
                expect(prevented).toEqual([false]);
            }
            // The guards stood down only until the page had moved.
            expect(leaveGuard.passing()).toBe(false);
            drawer.remove();
        } finally {
            uninstall();
            if (navigation) {
                delete window.navigation;
            }
        }
    });
}

test('a change that the page makes by itself is left out where it would ask, and never asks', async () => {
    await act(async () => root.render(createElement(Page)));
    const uninstall = leaveGuard.install(window);
    try {
        await set({ tab: 'settings' });
        const form = leaveGuard.register({ dirty: true, params: ['tab'] });
        const start = window.history.length;
        let result = null;
        await act(async () => {
            result = latest.setUrl({ tab: 'logs', source: 'deploy' }, { optional: true });
        });
        expect([result, leaveGuard.asking(), here(), window.history.length - start]).toEqual([false, false, '/domain?site_id=1&tab=settings', 0]);
        // What loses nothing is taken as always.
        await act(async () => {
            result = latest.setUrl({ range: '24h' }, { optional: true });
        });
        expect([result, here()]).toEqual([true, '/domain?site_id=1&tab=settings&range=24h']);
        // Clean: the step is taken.
        form.update({ dirty: false });
        await act(async () => {
            result = latest.setUrl({ tab: 'logs', source: 'deploy' }, { optional: true });
        });
        expect([result, leaveGuard.asking(), here()]).toEqual([true, false, '/domain?site_id=1&tab=logs&range=24h&source=deploy']);
        form.remove();
    } finally {
        uninstall();
    }
});
