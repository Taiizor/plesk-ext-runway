// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';
import { dateTime } from '../../src/frontend/lib/fmt';
import { isolate } from '../../src/frontend/lib/format';

// The console of the Advanced mode (WP5.1, docs/UI-REDESIGN.md sections 6.2 and 6.6): the rows of the
// processes table for the classic, the zero-downtime and the worker application, the status summary
// with its technical details for both roles, "How your app is reached", the failure block, the
// header and the Overview tab. The tab strip with the real library is in tabs.test.js; the page (the
// address, the tabs, the tasks in Advanced) in simpleMode.test.js.
// A Translate that shows the time it is given (the header's last successful update).
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ Translate: ({ content, params }) => createElement('span', null, content, params && params.time) }));
const { processTable, WEB_PROCESS } = await import('../../src/frontend/lib/workers');
const { describeApp } = await import('../../src/frontend/lib/appStatus');
const { appActions } = await import('../../src/frontend/lib/actions');
const { buildCtx } = await import('../../src/frontend/lib/cards');
const { reachRows } = await import('../../src/frontend/app/cards/Reach');
const { default: ProcessesTable } = await import('../../src/frontend/app/console/ProcessesTable');
const { default: StatusSummary, consoleTechnicalItems, jobSeconds, unitsOf } = await import('../../src/frontend/app/console/StatusSummary');
const { default: FailureBanner, failureActions, failureShown } = await import('../../src/frontend/app/console/FailureBanner');
const { default: KeyValueList } = await import('../../src/frontend/ui/KeyValueList');
const { default: ConsoleTabsView } = await import('../../src/frontend/app/console/ConsoleTabs');
const { default: AdvancedView } = await import('../../src/frontend/app/AdvancedView');
const { default: OverviewTab } = await import('../../src/frontend/app/console/OverviewTab');
const { CONSOLE_TABS, consoleTabs } = await import('../../src/frontend/app/console/ConsoleTabs');
const { default: AppHeader } = await import('../../src/frontend/app/AppHeader');
const { STATUS, answers, clone, demo, variant } = await import('./fixtures/index.js');

const original = { window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT };
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
});

const render = async element => {
    await act(async () => root.render(element));
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    return document.getElementById('root');
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));
};
const runtimes = demo.admin.context.runtimes;
const describeOf = (set, isAdmin = true) => describeApp(set.app, set.status, null, isAdmin, { runtimes });
const ctxOf = (set, role = 'admin') => buildCtx({ context: demo[role].context, app: set.app, status: set.status, operations: set.operations, schedules: set.schedules, isolation: set.isolation });
/** The status of the running demo application with zero-downtime instances, during a switch from slot a to slot b. */
const switching = () => {
    const base = variant('running', { status: { ...STATUS.switchable } });
    base.status.slots = {
        '': { unit: 'runway-app-1.service', active_state: 'inactive', sub_state: 'dead', main_pid: 0, memory_used_bytes: null, live: false },
        a: { unit: 'runway-app-1-a.service', active_state: 'active', sub_state: 'running', main_pid: 4101, memory_used_bytes: 2097152, live: true },
        b: { unit: 'runway-app-1-b.service', active_state: 'activating', sub_state: 'start', main_pid: 4202, memory_used_bytes: 1048576, live: false },
    };
    return base;
};

test('the processes table: the main process first, then the additional processes, for a classic application', () => {
    const rows = processTable(answers('running').status);
    expect(rows.map(row => [row.key, row.process, row.main, row.slot, row.state, row.enabled])).toEqual([
        ['web', WEB_PROCESS, true, null, 'running', true],
        ['process-queue', 'queue', false, null, 'running', true],
        ['process-mailer', 'mailer', false, null, 'disabled', false],
    ]);
    const [web, queue, mailer] = rows;
    expect([web.memory, web.restarts, web.pid > 0, web.serving]).toEqual([answers('running').status.service.memory_used_bytes, 0, true, false]);
    expect([queue.pid > 0, queue.memory > 0, queue.unit]).toEqual([true, true, 'runway-app-1-proc-queue.service']);
    // A process that is turned off has no memory and no PID.
    expect([mailer.memory, mailer.pid, mailer.restarts]).toEqual([null, null, 0]);
    // Nothing to show without the application's process.
    expect([processTable(null), processTable({}), processTable({ service: {} })]).toEqual([[], [], []]);
});

test('the processes table: one row per zero-downtime instance that runs, the serving one marked', () => {
    const rows = processTable(switching().status);
    expect(rows.filter(row => row.main).map(row => [row.key, row.slot, row.serving, row.state, row.pid, row.unit])).toEqual([
        ['web-a', 'a', true, 'running', 4101, 'runway-app-1-a.service'],
        ['web-b', 'b', false, 'starting', 4202, 'runway-app-1-b.service'],
    ]);
    // The automatic restarts are the serving unit's; the other instance has none to tell.
    expect(rows.filter(row => row.main).map(row => row.restarts)).toEqual([0, null]);
    expect(rows.filter(row => !row.main).map(row => row.process)).toEqual(['queue', 'mailer']);
    // The serving instance is listed even while it is down.
    const down = switching().status;
    down.slots.a.active_state = 'failed';
    down.slots.b.active_state = 'inactive';
    expect(processTable(down).filter(row => row.main).map(row => [row.slot, row.state])).toEqual([['a', 'failed']]);
});

test('the processes table: a background worker that failed', () => {
    const rows = processTable(answers('failed').status);
    expect(rows.map(row => [row.process, row.state, row.memory, row.pid, row.restarts])).toEqual([[WEB_PROCESS, 'failed', null, null, 10]]);
});

test('the processes table renders the state, the PID for administrators, and buttons named with their row', async () => {
    const onLogs = mock();
    const onSettings = mock();
    let page = await render(createElement(ProcessesTable, { status: answers('running').status, isAdmin: true, onLogs, onSettings }));
    const heads = Array.from(page.querySelectorAll('th')).map(cell => cell.textContent);
    expect(heads).toEqual(['Domain.workers.name', 'Overview.columnStatus', 'Domain.status.memory', 'Domain.status.restarts', 'Domain.status.pid', '']);
    expect(Array.from(page.querySelectorAll('[data-rw-process-state]')).map(node => node.getAttribute('data-rw-process-state'))).toEqual(['running', 'running', 'disabled']);
    expect(page.querySelector('[data-rw-process="web"]').textContent).toBe('Task.logs.mainProcess');
    const logs = page.querySelectorAll('[data-rw-action="process-logs"]');
    expect(logs).toHaveLength(2);
    logs.forEach(button => {
        const [own, name] = button.getAttribute('aria-labelledby').split(' ');
        expect([own, document.getElementById(name) !== null]).toEqual([button.id, true]);
    });
    await click(logs[1]);
    expect(onLogs).toHaveBeenCalledWith('queue');
    await click(page.querySelector('[data-rw-action="process-settings"]'));
    expect(onSettings).toHaveBeenCalledTimes(1);
    // A customer: no PID; the unit names are never in the table.
    page = await render(createElement(ProcessesTable, { status: switching().status, isAdmin: false, onLogs, onSettings }));
    expect(Array.from(page.querySelectorAll('th')).map(cell => cell.textContent)).not.toContain('Domain.status.pid');
    expect(page.textContent).not.toContain('.service');
    expect(page.querySelectorAll('[data-rw-serving]')).toHaveLength(1);
    expect(page.querySelector('[data-row="web-a"] [data-rw-serving]').textContent).toBe('Console.processes.serving');
});

test('the status summary: health check, watch, last deployment, restarts, zero-downtime and trigger files', async () => {
    const set = answers('running');
    const page = await render(createElement(StatusSummary, { describe: describeOf(set), status: set.status, data: set.app }));
    const text = page.textContent;
    ['Domain.status.health', 'Domain.status.healthHealthy', 'Domain.status.healthWatch', 'Domain.status.healthWatchOn', 'App.hero.lastDeploy', 'Common.job.succeeded',
        'Domain.status.restarts', 'Domain.status.zeroDowntime', 'State.off', 'Domain.status.triggers', 'Domain.status.triggersOn'].forEach(word => expect([word, text.includes(word)]).toEqual([word, true]));
    // Relative times only; the exact one is hidden text, never a tab stop.
    expect(page.querySelector('[data-rw-status-summary] time')).not.toBeNull();
    expect(page.querySelectorAll('time[tabindex]')).toHaveLength(0);
    expect(jobSeconds(set.status.deploy)).toBe(1);
    expect(jobSeconds({ started_at: 'x' })).toBeNull();
    // A background worker has no health check, watch or zero-downtime.
    const worker = answers('failed');
    const workerPage = await render(createElement(StatusSummary, { describe: describeOf(worker), status: worker.status, data: worker.app }));
    expect(['Domain.status.health', 'Domain.status.healthWatch', 'Domain.status.zeroDowntime'].map(word => workerPage.textContent.includes(`${word}`) && !workerPage.textContent.includes(`${word}On`)))
        .toEqual([false, false, false]);
});

test('technical details: the units and the socket path for administrators only, the memory with its file cache for both', async () => {
    const translate = key => key;
    const set = switching();
    set.status.socket = '/run/runway/1/app.sock';
    const keys = items => items.map(item => item.key);
    const admin = consoleTechnicalItems(translate, describeOf(set, true), set.status, set.app);
    const customer = consoleTechnicalItems(translate, describeOf(set, false), set.status, set.app);
    expect(keys(admin)).toContain('units');
    expect(keys(customer)).not.toContain('units');
    expect(keys(customer)).toContain('memory');
    expect([keys(admin).includes('pid'), keys(customer).includes('pid')]).toEqual([true, false]);
    // Each fact once: the automatic restarts and the health check's last result are rows of "Status" above.
    set.status.health = 'unhealthy';
    set.status.health_detail = 'HTTP 503';
    const repeated = consoleTechnicalItems(translate, describeOf(set, true), set.status, set.app);
    expect([keys(repeated).includes('restarts'), keys(repeated).includes('health')]).toEqual([false, false]);
    expect(keys(repeated)).toEqual(expect.arrayContaining(['service', 'endpoint', 'units']));
    // The socket path is the endpoint's, for administrators; a customer reads "Unix socket" (section 10).
    const shown = async items => (await render(createElement(KeyValueList, { items }))).textContent;
    expect(await shown(admin)).toContain('/run/runway/1/app.sock');
    const customerText = await shown(customer);
    expect([customerText.includes('/run/runway/'), customerText.includes('Domain.status.endpointSocket')]).toEqual([false, true]);
    // The units have their own label, with the instance slots and the serving one marked.
    const units = admin.filter(item => item.key === 'units')[0];
    expect(units.label.props.content).toBe('Console.details.units');
    const unitsPage = await render(createElement(KeyValueList, { items: [units] }));
    expect(Array.from(unitsPage.querySelectorAll('[data-rw-unit]')).map(node => node.getAttribute('data-rw-unit'))).toEqual([
        'runway-app-1.service', 'runway-app-1-a.service', 'runway-app-1-b.service', 'runway-app-1-proc-queue.service', 'runway-app-1-proc-mailer.service',
    ]);
    expect(unitsPage.querySelector('[data-rw-unit="runway-app-1-a.service"]').textContent).toContain('Console.processes.serving');
    expect(unitsPage.querySelector('[data-rw-unit="runway-app-1.service"]').textContent).toContain('Domain.status.slotClassic');
});

test('technical details: the last deployment in a state this version does not know shows the raw state, never a key built from it (review of WP6.3)', async () => {
    const translate = key => key;
    const set = answers('running');
    const deployItem = state => {
        set.status.deploy = { job: 'deploy', state, title: 'Build and restart', finished_at: null, message: '' };
        return consoleTechnicalItems(translate, describeOf(set, true), set.status, set.app).filter(item => item.key === 'deploy')[0] || null;
    };
    const shown = async item => (await render(createElement(KeyValueList, { items: [item] }))).textContent;
    expect(await shown(deployItem('succeeded'))).toContain('Common.job.succeeded');
    const unknown = await shown(deployItem('paused'));
    expect([unknown.includes('paused'), unknown.includes('Common.job.')]).toEqual([true, false]);
    // A property of every object is no state either.
    expect(await shown(deployItem('constructor'))).not.toContain('Common.job.');
    // Without a deployment there is no row.
    expect([deployItem('none'), deployItem('')]).toEqual([null, null]);
});

test('technical details: the unit of a classic application (repair of WP5.1), and the hint of a large file cache', () => {
    const set = answers('running');
    set.status.service.unit = 'runway-app-1.service';
    expect(unitsOf(set.status).map(entry => [entry.unit, entry.slot, entry.serving])).toEqual([
        ['runway-app-1.service', null, false], ['runway-app-1-proc-queue.service', null, false], ['runway-app-1-proc-mailer.service', null, false],
    ]);
    // Under zero-downtime deployments the instances name their units; the service's own is not listed twice.
    const zd = switching().status;
    zd.service.unit = 'runway-app-1-a.service';
    expect(unitsOf(zd).filter(entry => entry.unit === 'runway-app-1-a.service')).toHaveLength(1);
    expect([unitsOf(null), unitsOf({})]).toEqual([[], []]);
    // A file cache of 256 MiB or more that is at least the application's own memory: the hint, with the document root.
    const translate = key => key;
    const hint = (cache, used) => {
        const current = answers('running');
        current.status.service.memory_used_bytes = used;
        current.status.service.memory_cache_bytes = cache;
        const memory = consoleTechnicalItems(translate, describeOf(current), current.status, current.app).filter(item => item.key === 'memory')[0];
        const found = memory.value.props.children[1];
        return found ? [found.props['data-rw-cache-hint'], found.props.children.props.content, found.props.children.props.params.path] : null;
    };
    expect(hint(512 * 1024 * 1024, 64 * 1024 * 1024)).toEqual(['', 'Domain.status.memoryCacheHint', isolate(answers('running').app.domain.documentRoot)]);
    expect(hint(128 * 1024 * 1024, 64 * 1024 * 1024)).toBeNull();
    expect(hint(300 * 1024 * 1024, 600 * 1024 * 1024)).toBeNull();
});

test('"How your app is reached" in the console: the proxy target, the values of the port or the socket, the health check path', () => {
    const value = rows => rows.reduce((all, row) => ({ ...all, [row.key]: row.value }), {});
    const tcp = value(reachRows(ctxOf(answers('running')), { console: true }));
    expect(tcp).toEqual({ address: 'https://gotest.local/', target: '127.0.0.1:20002', PORT: '20002', HOST: '127.0.0.1', LISTEN_ADDR: '127.0.0.1:20002', healthPath: '/' });
    // The drawer of the card keeps where the application listens, without the health check path.
    expect(value(reachRows(ctxOf(answers('running'))))).toEqual({ address: 'https://gotest.local/', endpoint: '127.0.0.1:20002', PORT: '20002', HOST: '127.0.0.1', LISTEN_ADDR: '127.0.0.1:20002' });
    // A Unix socket: RUNWAY_SOCKET and no port; the proxy goes through the link of the zero-downtime instances.
    const unixSet = variant('running', { status: { listen_mode: 'unix', socket: '/run/runway/1/a.sock', proxy_socket: '/run/runway/1/app.sock', listener_params: { endpoint: '/run/runway/1/a.sock' } } });
    const unix = value(reachRows(ctxOf(unixSet), { console: true }));
    expect([unix.target, unix.RUNWAY_SOCKET, 'PORT' in unix, 'LISTEN_ADDR' in unix]).toEqual(['/run/runway/1/app.sock', '/run/runway/1/a.sock', false, false]);
    // A background worker is not reached.
    expect(reachRows(ctxOf(answers('failed')), { console: true })).toEqual([]);
});

test('the failure block: failed, stopped for safety, unhealthy or not reachable', async () => {
    const shown = (status, key = 'running') => failureShown(describeOf(status ? variant(key, { status }) : answers(key)));
    expect([shown(null), shown(null, 'failed'), shown(STATUS.tampered), shown(STATUS.unhealthy), shown(STATUS.notReachable), shown(null, 'stopped'), shown(STATUS.deploying)])
        .toEqual([false, true, true, true, true, false, false]);
    const set = answers('failed');
    const describe = describeOf(set);
    const actions = appActions(describe, { view: 'advanced' });
    const onAction = mock();
    const page = await render(createElement(FailureBanner, { describe, data: set.app, actions, logTail: { text: 'Could not open input file: artisan' }, runtimes, onAction }));
    expect(page.querySelector('[data-rw-failure="failed"] h3').textContent).toBe('Overview.state.failed');
    expect(page.querySelector('[data-rw-causes]')).not.toBeNull();
    expect(page.querySelector('[data-rw-log-tail]').textContent).toContain('Could not open input file: artisan');
    // The actions of the failure (the header's primary and secondary ones), no "More".
    expect(Array.from(page.querySelectorAll('[data-rw-hero-actions] button')).map(button => button.getAttribute('data-rw-action'))).toEqual(['logs', 'start', 'edit-start']);
    await click(page.querySelector('[data-rw-action="logs"]'));
    expect(onAction.mock.calls[0][0].id).toBe('logs');
});

test('the header: the stale warning with the last update, "How deployment works", and the causes only where the failure block has none', async () => {
    const set = answers('failed');
    const describe = describeOf(set);
    const hero = {
        describe, actions: appActions(describe, { view: 'advanced' }), data: set.app, status: set.status, runtimes,
        statusError: 'Server unavailable', statusUpdatedAt: '2026-11-15T10:11:12Z', onAction: mock(),
    };
    const onHelp = mock();
    let page = await render(createElement(AppHeader, { hero, onHelp }));
    expect(page.querySelector('[data-rw-hero="compact"]')).not.toBeNull();
    expect(page.textContent).toContain('Domain.status.refreshFailed');
    expect(page.textContent).toContain(dateTime('2026-11-15T10:11:12Z', { seconds: true }));
    expect(page.querySelector('[data-rw-causes]')).not.toBeNull();
    await click(page.querySelector('[data-rw-action="help"]'));
    expect(onHelp).toHaveBeenCalledTimes(1);
    expect(page.querySelector('[data-rw-action="help"]').getAttribute('aria-label')).toBe('Task.help.title');
    page = await render(createElement(AppHeader, { hero: { ...hero, statusError: null }, onHelp, showCauses: false, showActions: false }));
    expect([page.querySelector('[data-rw-causes]'), page.querySelector('[data-rw-hero-actions]'), page.textContent.includes('Domain.status.refreshFailed')]).toEqual([null, null, false]);
});

test('the tabs of the console: the five, or the two of a domain without an application', () => {
    expect(CONSOLE_TABS.map(tab => tab.id)).toEqual(['overview', 'deployments', 'logs', 'tasks', 'settings']);
    expect(consoleTabs(true, null)).toEqual({ tabs: CONSOLE_TABS, active: 'overview' });
    expect(consoleTabs(true, 'logs').active).toBe('logs');
    expect(consoleTabs(true, 'nope').active).toBe('overview');
    const unset = consoleTabs(false, 'logs');
    expect([unset.tabs.map(tab => tab.id), unset.active]).toEqual([['deployments', 'settings'], 'settings']);
    expect(consoleTabs(false, 'deployments').active).toBe('deployments');
});

/** The data of the page for the Overview tab (what app/useAppData.js gives the console). */
const appOf = (set, api) => ({
    api, siteId: '1', data: set.app, status: set.status, describe: describeOf(set), ctx: ctxOf(set), runtimes, logTail: null, configured: true,
});

test('the Overview tab: status, reach, processes and metrics; a process\'s logs; the range in the address', async () => {
    const set = answers('running');
    const api = { get: mock(() => Promise.resolve(clone(demo.admin.metrics || {}))) };
    const setUrl = mock(() => true);
    const describe = describeOf(set);
    const page = await render(createElement(OverviewTab, {
        app: appOf(set, api), actions: appActions(describe, { view: 'advanced' }), url: { range: '24h' }, setUrl, onAction: mock(), onProcessSettings: mock(),
    }));
    expect(page.querySelector('[data-rw-failure]')).toBeNull();
    expect(page.querySelector('[data-rw-status-summary]')).not.toBeNull();
    expect(page.querySelector('[data-rw-reach="console"]')).not.toBeNull();
    expect(page.querySelector('[data-rw-console-part="processes"] h3').textContent).toBe('Console.processes.title');
    expect(page.querySelector('[data-rw-console-part="metrics"] h3').textContent).toBe('Console.metrics.title');
    // The metrics are open, with the range of the address, and their charts behind "Show charts".
    expect(api.get).toHaveBeenCalledWith('app/metrics', { site_id: '1', range: '24h' });
    expect(page.querySelector('[data-rw-view="metrics"]').getAttribute('data-rw-range')).toBe('24h');
    await click(page.querySelector('[data-rw-action="process-logs"]'));
    expect(setUrl).toHaveBeenCalledWith({ tab: 'logs', source: null, deployment: null, process: 'web' });
});

test('the Overview tab of a failed application: the failure block first, the metrics folded until asked for', async () => {
    const set = answers('failed');
    const api = { get: mock(() => Promise.resolve({})) };
    const describe = describeOf(set);
    const props = { app: appOf(set, api), actions: appActions(describe, { view: 'advanced' }), url: {}, setUrl: mock(), onAction: mock(), onProcessSettings: mock() };
    let page = await render(createElement(OverviewTab, props));
    expect(page.querySelector('[data-rw-failure="failed"]')).not.toBeNull();
    expect(page.querySelector('[data-rw-view="metrics"]')).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
    const toggle = page.querySelector('[data-rw-action="toggle-metrics"]');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await click(toggle);
    expect(page.querySelector('[data-rw-view="metrics"]')).not.toBeNull();
    expect(page.querySelector('[data-rw-action="toggle-metrics"]').getAttribute('aria-expanded')).toBe('true');
    // An application that recovers has its metrics again (the heading is no button any more).
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    page = await render(createElement(OverviewTab, props));
    expect(page.querySelector('[data-rw-view="metrics"]')).toBeNull();
    const running = answers('running');
    page = await render(createElement(OverviewTab, { ...props, app: appOf(running, api), actions: appActions(describeOf(running), { view: 'advanced' }) }));
    expect([page.querySelector('[data-rw-failure]'), page.querySelector('[data-rw-action="toggle-metrics"]'), Boolean(page.querySelector('[data-rw-view="metrics"]'))]).toEqual([null, null, true]);
    // `?task=usage` in Advanced: the metrics open and their heading takes the focus, once.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    const onFocused = mock();
    page = await render(createElement(OverviewTab, { ...props, focus: 'metrics', onFocused }));
    expect(page.querySelector('[data-rw-view="metrics"]')).not.toBeNull();
    expect(document.activeElement).toBe(page.querySelector('[data-rw-console-part="metrics"] h3'));
    expect(onFocused).toHaveBeenCalledTimes(1);
});

// The repair after the review of WP5.1 ---------------------------------------------------------

test('the failure block shares the actions: its own three, and "More" with the rest for the header; each action once', () => {
    const set = answers('failed');
    const actions = appActions(describeOf(set), { view: 'advanced' });
    const { own, rest } = failureActions(actions);
    const ids = list => list.map(action => action.id);
    expect([own.primary.id, ids(own.secondary), own.more]).toEqual(['logs', ['start', 'edit-start'], []]);
    expect([rest.primary, rest.secondary, ids(rest.more)]).toEqual([null, [], ids(actions.more)]);
    // Without a primary action the block takes three secondary ones; a fourth stays in the header's "More".
    const many = { primary: null, secondary: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], more: [{ id: 'e' }] };
    const shared = failureActions(many);
    expect([ids(shared.own.secondary), ids(shared.rest.more)]).toEqual([['a', 'b', 'c'], ['d', 'e']]);
});

test('"How your app is reached" for a customer: no web server path of a Unix socket; RUNWAY_SOCKET stays (the application\'s own environment)', () => {
    const value = rows => rows.reduce((all, row) => ({ ...all, [row.key]: row.value }), {});
    const unixSet = role => variant('running', { role, status: { listen_mode: 'unix', socket: '/run/runway/1/a.sock', proxy_socket: '/run/runway/1/app.sock', listener_params: { endpoint: '/run/runway/1/a.sock' } } });
    const customer = value(reachRows(ctxOf(unixSet('customer'), 'customer'), { console: true }));
    expect(['target' in customer, customer.RUNWAY_SOCKET]).toEqual([false, '/run/runway/1/a.sock']);
    const admin = value(reachRows(ctxOf(unixSet('admin')), { console: true }));
    expect(admin.target).toBe('/run/runway/1/app.sock');
    // A TCP port is no path: the customer keeps the proxy target.
    expect(value(reachRows(ctxOf(answers('running', 'customer'), 'customer'), { console: true })).target).toBe('127.0.0.1:20002');
});

test('the tab menu below 560 px gives the focus back to its button after a choice', async () => {
    const onActivate = mock();
    const tabs = CONSOLE_TABS.map(tab => ({ id: tab.id, title: tab.title, render: () => createElement('p', null, tab.id) }));
    const page = await render(createElement(ConsoleTabsView, { tabs, active: 'overview', onActivate }));
    await click(page.querySelector('[data-rw-tab-menu] [data-rw-tab="logs"]'));
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(onActivate).toHaveBeenCalledWith('logs');
    expect(document.activeElement).toBe(page.querySelector('[data-rw-action="tab-menu"]'));
    // The key that chose presses the button too once it has the focus back: that press is not passed on
    // (it would open the menu again); a press of the mouse is.
    const button = page.querySelector('[data-rw-action="tab-menu"]');
    const pressed = mock();
    button.addEventListener('click', pressed);
    button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
    expect(pressed).not.toHaveBeenCalled();
    button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(pressed).toHaveBeenCalledTimes(1);
});

test('the console says a page answer that could not be read again above every tab, the Overview too', async () => {
    const set = answers('running');
    const api = { get: mock(() => Promise.resolve({})) };
    const describe = describeOf(set);
    const app = {
        ...appOf(set, api), isAdmin: true, page: { error: new Error('Server unavailable'), reload: mock(), setData: mock() }, setStatus: mock(), refreshStatus: mock(), poke: mock(),
    };
    // The page-level forms of the Settings tab (WP5.2) and of the Tasks tab (WP5.3), clean.
    const consoleForm = { dirty: false, barDirty: false, draft: { offered: false, restore: mock(), discard: mock() } };
    const tasksForm = { open: true, dirty: false };
    const props = {
        app, consoleForm, tasksForm, url: {}, setUrl: mock(), baseUrl: '/modules/runway/index.php', onTab: mock(), actions: appActions(describe, { view: 'advanced' }), onAction: mock(), onHelp: mock(), onCard: mock(), onTask: mock(),
        hero: { describe, actions: appActions(describe, { view: 'advanced' }), data: set.app, status: set.status, runtimes, onAction: mock() },
    };
    let page = await render(createElement(AdvancedView, props));
    expect(page.querySelector('[data-rw-console-tab="overview"]')).not.toBeNull();
    expect(page.querySelector('[data-rw-page-error]').textContent).toContain('Server unavailable');
    page = await render(createElement(AdvancedView, { ...props, app: { ...app, page: { ...app.page, error: null } } }));
    expect(page.querySelector('[data-rw-page-error]')).toBeNull();
});
