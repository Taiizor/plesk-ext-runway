// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';
import { BASENAME, withRouter } from './testRouter';

// The tasks of WP3.5 on the application page (docs/UI-REDESIGN.md sections 3.2, 3.3, 6.2, 8.6 and 9.4):
// "View logs" (the logs view and the complete log viewer), "Run a command", "Resource usage", "Download a
// binary", "Create a sample application", "How deployment works" and the card "Scheduled tasks", opened by
// their address on the real library's Drawer, Form, fields and buttons, with the page's own data and
// requests. The file sorts after simpleModeCards.test.js on purpose (a route component keeps the
// withStatusMessages of the first test file that imports it).
const library = await loadLibrary();
const real = {};
['Alert', 'Button', 'Checkbox', 'ConsoleOutput', 'Dialog', 'Drawer', 'Form', 'FormField', 'FormFieldCheckbox', 'FormFieldPassword', 'FormFieldSelect', 'FormFieldText',
    'Heading', 'Icon', 'Input', 'Paragraph', 'Section', 'SegmentedControl', 'Select', 'SelectOption', 'Status', 'Switch', 'Text', 'TextArea', 'Tooltip'].forEach(name => {
    real[name] = library[name];
});
real.Translate = ({ content, params }) => createElement('span', null, params && Object.keys(params).length ? `${content} ${JSON.stringify(params)}` : content);
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ ...real, withRouter }));
const { default: Domain } = await import('../../src/frontend/Domain');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { resetSessionPrefs } = await import('../../src/frontend/lib/usePrefs');
const { clearDrafts } = await import('../../src/frontend/lib/draftStore');
const { clone, demo, STATUS, variant } = await import('./fixtures/index.js');
const { default: LogViewer } = await import('../../src/frontend/ui/LogViewer');
const { default: ScheduleBuilder } = await import('../../src/frontend/ui/ScheduleBuilder');
const { default: ScheduleList } = await import('../../src/frontend/app/views/ScheduleList');
const { scheduleRows } = await import('../../src/frontend/lib/schedules');

/** Go with a start command per listen mode (section 5.6), and PHP without a Unix socket. */
const DEFAULTS = {
    go: {
        build_cmd: 'go build -o bin/app .', start_cmd: './bin/app --port $PORT', listen: 'tcp', unix_supported: true,
        variants: {
            'tcp|': { build_cmd: 'go build -o bin/app .', start_cmd: './bin/app --port $PORT', unix_supported: true },
            'unix|': { build_cmd: 'go build -o bin/app .', start_cmd: './bin/app --socket $RUNWAY_SOCKET', unix_supported: true },
        },
    },
    php: {
        build_cmd: 'composer install', start_cmd: 'php -S 127.0.0.1:$PORT -t public', listen: 'tcp', unix_supported: false,
        variants: { 'tcp|': { build_cmd: 'composer install', start_cmd: 'php -S 127.0.0.1:$PORT -t public', unix_supported: false } },
    },
};

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
const original = { fetch: globalThis.fetch };
let opened;
let root;

// The library scrolls a field with an error into view: compute-scroll-into-view reads these globals.
const SCROLL_GLOBALS = ['ShadowRoot', 'innerWidth', 'innerHeight', 'scrollX', 'scrollY', 'pageXOffset', 'pageYOffset', 'visualViewport'];
const scrollBefore = SCROLL_GLOBALS.map(name => globalThis[name]);
const open = path => {
    opened = openPage('<div id="root"></div>', { url: `http://localhost${BASENAME}${path}` });
    SCROLL_GLOBALS.forEach(name => {
        globalThis[name] = opened.dom.window[name];
    });
    opened.dom.window.HTMLElement.prototype.attachEvent = () => null;
    opened.dom.window.HTMLElement.prototype.detachEvent = () => null;
    root = createRoot(document.getElementById('root'));
};

beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    resetSessionPrefs();
});

afterEach(async () => {
    await act(async () => root.unmount());
    await new Promise(resolve => setTimeout(resolve, 20));
    leaveGuard.reset();
    clearDrafts();
    opened.close();
    SCROLL_GLOBALS.forEach((name, index) => {
        globalThis[name] = scrollBefore[index];
    });
    globalThis.fetch = original.fetch;
    globalThis.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
});

const success = data => ({ status: 'success', data });
/** Stubs fetch() for the API client: GET answers by path; a POST waits until the test answers it. */
const serve = gets => {
    const posts = [];
    const asked = [];
    const reply = json => ({ status: 200, text: () => Promise.resolve(JSON.stringify(json)) });
    globalThis.fetch = (address, init) => {
        const path = address.slice(address.indexOf('/api/') + 5).replace(/\?.*$/, '');
        if (init.method === 'POST') {
            return new Promise(resolve => {
                posts.push({ path, body: JSON.parse(init.body), answer: json => resolve(reply(json)) });
            });
        }
        asked.push(address.slice(address.indexOf('/api/') + 5));
        return Promise.resolve(gets[path] ? gets[path](address) : success(null)).then(reply);
    };
    return { posts, asked };
};
const wait = ms => act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
});
const settle = async () => {
    for (let round = 0; round < 6; round += 1) {
        await wait(5);
    }
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));
};
const key = async (element, init) => {
    await act(async () => element.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
};
/** Types into a field: React heard text fields through the polyfill of old browsers here (focus, the value, a key). */
const type = async (element, value) => {
    await act(async () => {
        element.focus();
        const proto = element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
        element.dispatchEvent(new window.Event('input', { bubbles: true }));
        element.dispatchEvent(new window.KeyboardEvent('keyup', { bubbles: true }));
    });
    await settle();
};

/** The ranges of api/context (A13) as the server gives them for the demo (fieldLimits). */
const FIELD_LIMITS = {
    app: {
        healthWatchInterval: { min: 10, max: 3600 },
        healthWatchFailures: { min: 1, max: 20 },
        proxyTimeout: { min: 10, max: 3600, zero: true },
        readyTimeout: { min: 5, max: 120 },
        drainSeconds: { min: 0, max: 30 },
        memoryMb: { min: 0, max: 1048576 },
        cpuPercent: { min: 0, max: 25600 },
        tasks: { min: 0, max: 1000000 },
    },
    operations: {
        history_limit: { min: 1, max: 200 },
        min_free_mb: { min: 0, max: 1048576 },
        release_limit: { min: 2, max: 20 },
        release_max_mb: { min: 1, max: 1048576 },
    },
};

/** A demo application ("running", "failed", ...) of a role with a card's drawer (or a task) open by its address. */
const page = async ({
    card = null, task = null, key = 'running', role = 'admin', status = null, app = null, isolation = null, statusOf = null, appOf = null, extra = {}, context = {},
    options = null, query = '',
} = {}) => {
    const params = [card ? `card=${card}` : null, task ? `task=${task}` : null, query || null].filter(Boolean).join('&');
    open(`/domain?site_id=1${params ? `&${params}` : ''}`);
    const base = variant(key, { status, app, role });
    if (options) {
        base.operations = { ...base.operations, options: { ...base.operations.options, ...options } };
    }
    base.app.defaults = clone(DEFAULTS);
    if (isolation) {
        base.isolation = { ...base.isolation, ...isolation };
    }
    const ctx = { ...clone(demo[role].context), fieldLimits: FIELD_LIMITS, ...context };
    const server = serve({
        context: () => success(ctx),
        app: () => success(appOf ? appOf(base.app) : base.app),
        'app/status': () => success(statusOf ? statusOf(base.status) : base.status),
        'app/operations': () => success(base.operations),
        'app/schedules': () => success(base.schedules),
        'app/isolation': () => success(base.isolation),
        'app/logs': () => success({ log: '' }),
        'app/metrics': () => success({ latest: null }),
        ...extra,
    });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASENAME })));
    await settle();
    await wait(60);
    return { server, base };
};
const drawer = () => document.querySelector('.rw-card-drawer');
const footer = () => drawer().querySelector('.pul-drawer__footer');
const button = action => footer().querySelector(`[data-rw-action="${action}"]`);
const effect = () => {
    const line = drawer().querySelector('.rw-card-drawer__effect [data-rw-effect]');
    return line ? {
        level: line.getAttribute('data-rw-effect'),
        text: line.querySelector('.rw-effect__line').textContent,
        intent: (line.querySelector('.pul-status').className.match(/pul-status--(\w+)/) || [])[1],
        notes: Array.from(line.querySelectorAll('.rw-effect__note')).map(node => node.textContent),
    } : null;
};
const answer = async (server, path, json) => {
    const post = server.posts.filter(item => item.path === path).pop();
    await act(async () => {
        post.answer(success(json));
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    return post;
};
const here = () => new URLSearchParams(window.location.search);

const fail = async (server, path, json) => {
    const post = server.posts.filter(item => item.path === path).pop();
    await act(async () => {
        post.answer({ status: 'error', ...json });
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    return post;
};

/** The open confirmation (ConfirmAction) whose text holds `text`; the drawer is a dialog too, but has no confirm buttons. */
const dialog = text => Array.from(document.querySelectorAll('[role="dialog"]'))
    .filter(node => node.querySelector('[data-rw-confirm]')).find(node => node.textContent.includes(text)) || null;
const taskDrawer = name => document.querySelector(`[data-rw-drawer="task-${name}"]`);
const typeInto = async (element, value) => type(element, value);
/**
 * Types one key at a time, as a person does: each key adds to what the field shows at that moment
 * (`field` finds the field again after every key), so a field that rewrites its value while it is
 * typed (a space dropped at its end) shows it.
 */
const typeKeys = async (field, keys) => {
    for (const character of keys) {
        const element = field();
        await act(async () => {
            element.focus();
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, element.value + character);
            element.dispatchEvent(new window.Event('input', { bubbles: true }));
            element.dispatchEvent(new window.KeyboardEvent('keyup', { bubbles: true, key: character }));
        });
    }
    await settle();
};
/** Picks an option of the library's Select by keyboard: the arrow opens it, a click takes the option with this text. */
const pick = async (control, label) => {
    await act(async () => control.focus());
    await key(control, { key: 'ArrowDown' });
    await settle();
    const target = Array.from(document.querySelectorAll('[role="option"]')).find(option => option.textContent.replace(/[\u2068\u2069]/g, '').trim() === label);
    if (!target) {
        return false;
    }
    await click(target);
    await settle();
    return true;
};
/** The combobox of the library's Select that carries a data attribute (on the control or around it). */
const comboOf = element => {
    if (!element) {
        return null;
    }
    if (element.getAttribute('role') === 'combobox') {
        return element;
    }
    const inner = element.querySelector('[role="combobox"]');
    if (inner) {
        return inner;
    }
    const select = element.closest('.pul-select');
    return select ? select.querySelector('[role="combobox"]') : null;
};
/** Makes the log output measurable (jsdom lays nothing out): 1000 px of text in a 100 px box; returns the scroll position. */
const measure = output => {
    const state = { top: 0 };
    Object.defineProperty(output, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(output, 'clientHeight', { configurable: true, get: () => 100 });
    Object.defineProperty(output, 'scrollTop', { configurable: true, get: () => state.top, set: value => { state.top = value; } });
    return state;
};
const scrollTo = async (output, state, top) => {
    state.top = top;
    await act(async () => output.dispatchEvent(new window.Event('scroll')));
};
const viewerState = scope => scope.querySelector('[data-rw-log-viewer]').getAttribute('data-rw-log-viewer');
/** The library's SegmentedControl button of a value (a button with the data attribute). */
const segment = (root, attribute, value) => root.querySelector(`[${attribute}="${value}"]`);
const asked = (server, prefix) => server.asked.filter(path => path.startsWith(prefix));
const METRICS = {
    start_time: 1000, end_time: 1180, step: 60,
    metrics: [
        { time: 1000, cpu: 2, memory_used: 1048576, disk_read_rate: 10, disk_write_rate: 30, net_rx_rate: 100, net_tx_rate: 50 },
        { time: 1060, cpu: 4, memory_used: 3145728, disk_read_rate: 0, disk_write_rate: 0, net_rx_rate: 0, net_tx_rate: 0 },
    ],
    latest: { cpu_percent: 3.5, memory_used_bytes: 5242880 },
};

// View logs ------------------------------------------------------------------------------------

test('View logs: no log request while no log view is open; the drawer reads the log of the process of its address', async () => {
    const { server } = await page();
    // The page itself never reads a log of a running application (section 8.8): only a log view does.
    expect(asked(server, 'app/logs')).toEqual([]);
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    const second = await page({ task: 'logs', query: 'process=queue&lines=1000' });
    expect(asked(second.server, 'app/logs')).toEqual(['app/logs?site_id=1&kind=app&lines=1000&process=queue']);
    const logs = taskDrawer('logs');
    expect(logs.querySelector('[data-rw-view="logs"]').getAttribute('data-rw-log-process')).toBe('queue');
    // The process filter offers every process of the application: all, the main one, the additional ones.
    expect(Array.from(logs.querySelectorAll('[data-rw-logs]')).map(node => node.getAttribute('data-rw-logs'))).toEqual(['source', 'process', 'lines', 'live']);
    expect(logs.querySelector('[data-rw-log-viewer]').getAttribute('data-rw-log-viewer')).toBe('live');
    // The full log's download takes the same process.
    expect(logs.querySelector('[data-rw-action="download-log"]')).not.toBe(null);
    // The drawer is modal for assistive technology: it holds the page's live region ("New lines: N", "Copied").
    expect(logs.querySelector('[data-rw-live]')).not.toBe(null);
});

test('View logs: an unknown process of an old link is no filter, and the deploy log has none', async () => {
    const { server } = await page({ task: 'logs', query: 'process=gone' });
    expect(asked(server, 'app/logs')).toEqual(['app/logs?site_id=1&kind=app&lines=300']);
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    const second = await page({ task: 'logs', query: 'source=deploy&process=queue' });
    expect(asked(second.server, 'app/logs')).toEqual(['app/logs?site_id=1&kind=deploy&lines=300']);
    expect(taskDrawer('logs').querySelector('[data-rw-logs="process"]')).toBe(null);
});

test('View logs: the search marks every match, Enter steps through them, the search is in the address', async () => {
    const log = ['2026-12-16T22:50:46+00:00 runway-app-1[3]: listening', '2026-12-16T22:50:47+00:00 runway-app-1[3]: error: one', 'error: two'].join('\n');
    await page({ task: 'logs', extra: { 'app/logs': () => success({ log }) } });
    const logs = taskDrawer('logs');
    const input = logs.querySelector('[data-rw-action="log-search"]');
    await typeInto(input, 'ERROR');
    expect(logs.querySelectorAll('mark.rw-log__match').length).toBe(2);
    expect(logs.querySelector('[data-rw-search-status]').textContent).toBe('Task.logs.matchCount {"count":"2"}');
    // The address gets the search after a pause in typing.
    await wait(300);
    expect(here().get('q')).toBe('ERROR');
    await key(input, { key: 'Enter' });
    expect(logs.querySelector('[data-rw-search-status]').textContent).toBe('Task.logs.matchOf {"current":"1","total":"2"}');
    await key(input, { key: 'Enter', shiftKey: true });
    expect(logs.querySelector('[data-rw-match="current"]').textContent).toBe('error');
    expect(logs.querySelector('[data-rw-search-status]').textContent).toBe('Task.logs.matchOf {"current":"2","total":"2"}');
    // The journal's times can be read in the reader's zone.
    expect(logs.querySelector('[data-rw-zone="local"]')).not.toBe(null);
    await typeInto(input, 'nothing');
    expect(logs.querySelector('[data-rw-search-status]').textContent).toBe('Task.logs.noMatch');
});

test('the log viewer pauses when the reader scrolls up, counts the new lines and goes back to the end', async () => {
    open('/');
    const lines = count => Array.from({ length: count }, (_item, index) => `line ${index + 1}`).join('\n');
    await act(async () => root.render(createElement(LogViewer, { text: lines(5), live: true })));
    const output = document.querySelector('pre');
    let top = 0;
    Object.defineProperty(output, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(output, 'clientHeight', { configurable: true, get: () => 100 });
    Object.defineProperty(output, 'scrollTop', { configurable: true, get: () => top, set: value => { top = value; } });
    // Away from the end: paused, what is shown stays.
    top = 200;
    await act(async () => output.dispatchEvent(new window.Event('scroll')));
    expect(document.querySelector('[data-rw-log-viewer]').getAttribute('data-rw-log-viewer')).toBe('paused');
    await act(async () => root.render(createElement(LogViewer, { text: lines(8), live: true })));
    expect(output.textContent).not.toContain('line 8');
    const resume = document.querySelector('[data-rw-action="new-lines"]');
    expect([document.querySelector('[data-rw-paused]').textContent.includes('Task.logs.paused'), resume.textContent]).toEqual([true, 'Task.logs.newLines {"count":"3"}']);
    // "New lines: 3" goes back to the end with the new lines.
    await click(resume);
    expect([output.textContent.includes('line 8'), top, document.querySelector('[data-rw-paused]')]).toEqual([true, 1000, null]);
    // A log that is not live never pauses.
    await act(async () => root.render(createElement(LogViewer, { text: lines(8), live: false })));
    top = 0;
    await act(async () => output.dispatchEvent(new window.Event('scroll')));
    expect(document.querySelector('[data-rw-log-viewer]').getAttribute('data-rw-log-viewer')).toBe('static');
});

test('a paused log viewer shows another log at once: another source, process or length ends the pause and shows its end', async () => {
    open('/');
    const lines = (prefix, count) => Array.from({ length: count }, (_item, index) => `${prefix} ${index + 1}`).join('\n');
    const show = (text, resetKey) => act(async () => root.render(createElement(LogViewer, { text, live: true, resetKey })));
    await show(lines('all', 5), 'app||300|');
    const output = document.querySelector('pre');
    const scroll = measure(output);
    await scrollTo(output, scroll, 200);
    await show(lines('all', 8), 'app||300|');
    expect([viewerState(document), output.textContent.includes('all 8')]).toEqual(['paused', false]);
    // Another process: its log loads (nothing to show yet), then arrives; the old text never stands for it.
    await show('', 'app|web|300|');
    expect([viewerState(document), output.textContent.includes('all 1'), document.querySelector('[data-rw-paused]')]).toEqual(['live', false, null]);
    await show(lines('web', 3), 'app|web|300|');
    expect([output.textContent.includes('web 3'), output.textContent.includes('all'), scroll.top]).toEqual([true, false, 1000]);
    // Back to the first log: its old pause does not come back with it.
    await show(lines('all', 9), 'app||300|');
    expect([viewerState(document), output.textContent.includes('all 9')]).toEqual(['live', true]);
    // Without another log, a pause still holds what was shown.
    await scrollTo(output, scroll, 0);
    await show(lines('all', 12), 'app||300|');
    expect([viewerState(document), output.textContent.includes('all 12')]).toEqual(['paused', false]);
});

test('View logs: a paused log shows the log of another process or source at once, the time switch only for the journal', async () => {
    const journal = Array.from({ length: 36 }, (_item, index) => `2026-12-16T22:50:${String(index).padStart(2, '0')}+00:00 runway-app-1-proc-queue[9]: processed job ${index + 1}`).join('\n');
    const web = '2026-12-16T22:51:00+00:00 runway-app-1[3]: listening on :8080';
    const deploy = '[22:50:33] Deployment started\n[22:50:40] Build finished';
    const answerOf = address => {
        if (/kind=deploy/.test(address)) {
            return deploy;
        }
        return /process=web/.test(address) ? web : journal;
    };
    const { server } = await page({ task: 'logs', query: 'lines=100', extra: { 'app/logs': address => success({ log: answerOf(address) }) } });
    const logs = taskDrawer('logs');
    const output = logs.querySelector('pre');
    const scroll = measure(output);
    await scrollTo(output, scroll, 0);
    expect([viewerState(logs), output.textContent.includes('processed job 36')]).toEqual(['paused', true]);
    expect(await pick(comboOf(logs.querySelector('[data-rw-logs="process"]')), 'Task.logs.mainProcess')).toBe(true);
    await settle();
    expect(here().get('process')).toBe('web');
    expect(asked(server, 'app/logs').pop()).toBe('app/logs?site_id=1&kind=app&lines=100&process=web');
    expect([viewerState(logs), output.textContent.includes('listening on :8080'), output.textContent.includes('processed job')]).toEqual(['live', true, false]);
    // Paused again, then the build and deploy log: its text, and no "Server time | Your time" (its lines have no zone).
    await scrollTo(output, scroll, 0);
    expect(viewerState(logs)).toBe('paused');
    expect(await pick(comboOf(logs.querySelector('[data-rw-logs="source"]')), 'Domain.log_deploy')).toBe(true);
    await settle();
    expect(here().get('source')).toBe('deploy');
    expect([viewerState(logs), output.textContent.includes('Deployment started'), output.textContent.includes('listening'), logs.querySelector('[data-rw-zone]')])
        .toEqual(['live', true, false, null]);
});

test('View logs: Esc in a search clears the search and leaves the drawer open; the next Esc closes it', async () => {
    await page({ task: 'logs', extra: { 'app/logs': () => success({ log: 'processed job 1\nprocessed job 2\nlistening' }) } });
    const logs = taskDrawer('logs');
    const input = logs.querySelector('[data-rw-action="log-search"]');
    await typeInto(input, 'processed');
    expect(logs.querySelectorAll('mark.rw-log__match').length).toBe(2);
    // Each step is said through the drawer's live region ("2 of 2"), not only shown beside the field.
    await key(input, { key: 'Enter' });
    await key(input, { key: 'Enter' });
    expect(logs.querySelector('[data-rw-live]').textContent).toContain('Task.logs.matchOf {"current":"2","total":"2"}');
    const escape = async () => {
        await key(input, { key: 'Escape' });
        await act(async () => input.dispatchEvent(new window.KeyboardEvent('keyup', { key: 'Escape', bubbles: true, cancelable: true })));
        await settle();
    };
    await escape();
    expect([input.value, logs.querySelectorAll('mark.rw-log__match').length, here().get('task')]).toEqual(['', 0, 'logs']);
    await wait(300);
    expect(here().get('q')).toBe(null);
    await escape();
    expect(here().get('task')).toBe(null);
});

// Run a command ------------------------------------------------------------------------------------

test('Run a command: a quick command, Run with its time limit, then the result, its exit code, duration and output', async () => {
    const { server } = await page({ task: 'command' });
    const command = taskDrawer('command');
    const run = () => command.querySelector('[data-rw-action="run-command"]');
    // Without a command "Run" says why, as visible text.
    expect([run().getAttribute('aria-disabled'), command.textContent.includes('Task.command.enterCommand')]).toEqual(['true', true]);
    await click(command.querySelector('[data-rw-action="quick-command"]'));
    expect(command.querySelector('[data-rw-field="command"]').value).toBe('go version');
    await click(run());
    const post = server.posts.filter(item => item.path === 'app/task').pop();
    expect(post.body).toEqual({ site_id: '1', command: 'go version', timeout: 60 });
    await answer(server, 'app/task', { exit_code: 2, duration_seconds: 1.5, output: 'go: boom', timed_out: false, truncated: false });
    const result = command.querySelector('[data-rw-command-result]');
    expect(result.getAttribute('data-rw-command-result')).toBe('failed');
    expect([result.textContent.includes('Common.job.failed'), result.textContent.includes('Task.command.exitCode'), result.textContent.includes('Card.history.duration'),
        result.querySelector('[data-rw-log]').textContent.includes('go: boom')]).toEqual([true, true, true, true]);
});

test('Run a command waits with its reason while a deployment runs', async () => {
    await page({ task: 'command', status: STATUS.deploying });
    // A link to the task during a deployment does not open it (taskState()).
    expect(here().get('task')).toBe(null);
});

// Resource usage ----------------------------------------------------------------------------------

test('Resource usage: four tiles of the range, its charts, and one range picker in the address', async () => {
    const { server } = await page({ task: 'usage', extra: { 'app/metrics': () => success(METRICS) } });
    const usage = taskDrawer('usage');
    expect(asked(server, 'app/metrics?site_id=1&range=1h').length).toBeGreaterThan(0);
    expect(Array.from(usage.querySelectorAll('[data-rw-stat]')).map(node => node.getAttribute('data-rw-stat'))).toEqual(['metric-cpu', 'metric-memory', 'metric-disk', 'metric-network']);
    expect(usage.querySelector('[data-rw-stat="metric-cpu"] .rw-stat__value').textContent).toBe('3.5%');
    expect(usage.querySelectorAll('[data-rw-charts] [data-rw-chart]').length).toBe(4);
    // The charts say their values as the tiles do ("3.5%", "5.0 MiB": the panel's language), not "3.5 %".
    const charts = usage.querySelector('[data-rw-charts]').textContent;
    expect([charts.includes('3.5%'), charts.includes('3.5 %'), charts.includes('5.0 MiB')]).toEqual([true, false, true]);
    await click(segment(usage, 'data-rw-range', '24h'));
    await settle();
    expect(here().get('range')).toBe('24h');
    expect(asked(server, 'app/metrics?site_id=1&range=24h').length).toBe(1);
});

// Download a binary, sample -----------------------------------------------------------------------

test('Download a binary: "Download" waits for the URL, sends the fields, and the progress takes the drawer\'s place', async () => {
    const { server } = await page({ task: 'fetch' });
    const fetchDrawer = taskDrawer('fetch');
    const go = () => fetchDrawer.querySelector('[data-rw-action="fetch"]');
    expect([go().getAttribute('aria-disabled'), fetchDrawer.textContent.includes('Task.fetch.enterUrl')]).toEqual(['true', true]);
    await typeInto(fetchDrawer.querySelector('[name="url"]'), ' https://example.com/app.tar.gz ');
    await typeInto(fetchDrawer.querySelector('[name="sha256"]'), 'AB12');
    // Enter does not start a download.
    await key(fetchDrawer.querySelector('[name="url"]'), { key: 'Enter' });
    expect(server.posts.filter(item => item.path === 'app/fetch')).toEqual([]);
    await click(go());
    expect(server.posts.filter(item => item.path === 'app/fetch').pop().body).toEqual({ site_id: '1', url: 'https://example.com/app.tar.gz', sha256: 'ab12', extract: false });
    await answer(server, 'app/fetch', { job: 'deploy-12', message: 'The download was started.' });
    expect(here().get('task')).toBe('progress');
});

test('Create a sample application: what the folder holds is listed before "Overwrite existing files", which "Create" waits for', async () => {
    const { server } = await page({ task: 'sample' });
    const sample = taskDrawer('sample');
    const listed = Array.from(sample.querySelectorAll('[data-rw-existing] .rw-chip')).map(node => node.textContent);
    expect(listed).toEqual(['README.md', 'bin', 'go.mod', 'main.go']);
    const create = () => sample.querySelector('[data-rw-action="create-sample"]');
    expect([create().getAttribute('aria-disabled'), sample.textContent.includes('Domain.project.sampleForceHint')]).toEqual(['true', true]);
    await click(sample.querySelector('input[type="checkbox"][name="force"]'));
    await click(create());
    expect(server.posts.filter(item => item.path === 'app/sample').pop().body).toEqual({ site_id: '1', runtime: 'go', listen: 'tcp', force: true, enable: true });
});

// How deployment works ----------------------------------------------------------------------------

test('How deployment works: the trigger commands, the variables, and "Open" of a feature opens its card in place', async () => {
    await page({ task: 'help' });
    const help = taskDrawer('help');
    expect(Array.from(help.querySelectorAll('[data-rw-trigger]')).map(node => node.textContent.includes('touch tmp/')).every(Boolean)).toBe(true);
    expect(help.querySelectorAll('[data-rw-env-reference] .rw-reach__row').length).toBe(6);
    // "What moved": a section of its own with its heading, the note and the release notes in a new tab.
    const moved = help.querySelector('[data-rw-help="moved"]');
    expect(moved.querySelector('h3').textContent).toBe('Task.help.moved');
    expect(moved.textContent).toContain('Task.help.movedText');
    const notes = moved.querySelector('a[data-rw-action="release-notes"]');
    expect([notes.getAttribute('href'), notes.getAttribute('target'), notes.getAttribute('rel'), notes.textContent])
        .toEqual(['https://github.com/Taiizor/plesk-ext-runway/releases/tag/v1.6.0', '_blank', 'noopener noreferrer', 'Overview.releaseNotes']);
    await click(help.querySelector('[data-rw-card-target="schedules"]'));
    await settle();
    expect([here().get('task'), here().get('card')]).toEqual([null, 'schedules']);
});

// Scheduled tasks ---------------------------------------------------------------------------------

const rowsOf = () => Array.from(drawer().querySelectorAll('[data-rw-row]'));
const rowAction = (index, action) => rowsOf()[index].querySelector(`[data-rw-action="${action}"]`);
const schedulesPost = server => server.posts.filter(item => item.path === 'app/schedules');

test('Scheduled tasks: rows with the schedule as cells, the last and next run; Run now acts at once', async () => {
    const { server, base } = await page({ card: 'schedules' });
    expect(drawer().getAttribute('data-rw-drawer')).toBe('schedules');
    expect(rowsOf().map(row => row.querySelector('[data-rw-schedule]').getAttribute('data-rw-schedule'))).toEqual(['interval', 'hourly', 'daily']);
    expect(drawer().querySelector('[data-rw-zone-note]').textContent).toBe('Card.schedules.zoneNote');
    // The time of a daily task is the server's; the next run is the reader's own.
    expect(rowsOf()[2].querySelector('[data-rw-schedule]').textContent).toContain('Ui.serverTime');
    expect(rowsOf()[0].textContent).toContain('Ui.yourTime');
    expect(rowsOf()[1].querySelector('[data-rw-last-run]').getAttribute('data-rw-last-run')).toBe('danger');
    // Nothing changed: the save cannot be used.
    expect(button('save').getAttribute('aria-disabled')).toBe('true');
    await click(rowAction(1, 'run-task'));
    expect(schedulesPost(server).pop().body).toEqual({ site_id: '1', action: 'run', index: 1, id: base.schedules.schedules[1].id });
});

test('Scheduled tasks: three tasks edited in their rows are saved with one request', async () => {
    const { server, base } = await page({ card: 'schedules' });
    await click(rowAction(0, 'edit-task'));
    await typeInto(drawer().querySelector('[name="schedules[0][name]"]'), 'Heartbeat');
    await click(rowAction(2, 'edit-task'));
    const time = rowsOf()[2].querySelector('[data-rw-builder="time"]');
    await typeInto(time, '04:15');
    // The on/off switch of a row is a change of the list too.
    await click(rowAction(1, 'toggle-task').querySelector('input'));
    expect(effect()).toMatchObject({ level: 'none', text: 'Save.effect.none' });
    await click(button('save'));
    const sent = schedulesPost(server).filter(post => post.body.action === 'save');
    expect(sent.length).toBe(1);
    const tasks = base.schedules.schedules;
    expect(sent[0].body.schedules).toEqual([
        { id: tasks[0].id, name: 'Heartbeat', command: tasks[0].command, schedule: '*:0/5', timeout: 60, enabled: true },
        { id: tasks[1].id, name: tasks[1].name, command: tasks[1].command, schedule: 'hourly', timeout: 300, enabled: false },
        { id: tasks[2].id, name: tasks[2].name, command: tasks[2].command, schedule: '*-*-* 04:15', timeout: 900, enabled: false },
    ]);
});

test('Scheduled tasks: a removed row is marked until the save, "Undo" restores it, and the save asks with the consequence', async () => {
    const { server, base } = await page({ card: 'schedules' });
    await click(rowAction(0, 'remove-task'));
    expect([rowsOf()[0].getAttribute('data-rw-removed'), rowsOf()[0].textContent.includes('Card.schedules.deleted')]).toEqual(['true', true]);
    // The focus stays on the row: its "Undo".
    expect(document.activeElement).toBe(rowAction(0, 'undo-remove'));
    await click(rowAction(0, 'undo-remove'));
    expect([rowsOf()[0].getAttribute('data-rw-removed'), button('save').getAttribute('aria-disabled')]).toEqual([null, 'true']);
    await click(rowAction(0, 'remove-task'));
    await click(button('save'));
    // The question names the task and says what goes with it; nothing is sent before the answer.
    const question = dialog('Confirm.tasksDelete.title');
    expect([question.textContent.includes(base.schedules.schedules[0].name), question.textContent.includes('Confirm.tasksDelete.body')]).toEqual([true, true]);
    expect(schedulesPost(server).filter(post => post.body.action === 'save')).toEqual([]);
    await click(question.querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    const sent = schedulesPost(server).filter(post => post.body.action === 'save');
    expect(sent.map(post => post.body.schedules.map(task => task.id))).toEqual([[base.schedules.schedules[1].id, base.schedules.schedules[2].id]]);
    // The server counts the tasks it was sent: its error of the first one stands under the second row.
    await fail(server, 'app/schedules', { errors: { 'tasks[0][name]': ['The task name must contain 1 to 60 characters.'] } });
    expect(rowsOf()[1].querySelector('[data-rw-task-form]').textContent).toContain('The task name must contain 1 to 60 characters.');
});

test('Scheduled tasks: a new row opens with its name focused, and the client checks wait until it was touched', async () => {
    await page({ card: 'schedules' });
    await click(drawer().querySelector('[data-rw-action="add-task"]'));
    expect(rowsOf().length).toBe(4);
    expect(document.activeElement.getAttribute('name')).toBe('schedules[3][name]');
    expect(drawer().textContent).not.toContain('Card.schedules.nameInvalid');
    expect(rowsOf()[3].querySelector('[data-rw-schedule]').getAttribute('data-rw-schedule')).toBe('daily');
    // A new row that was never saved goes at once.
    await click(rowAction(3, 'remove-task'));
    expect(rowsOf().length).toBe(3);
});

test('Scheduled tasks: a custom expression is typed key by key, spaces included, and saved as it was typed', async () => {
    const { server } = await page({ card: 'schedules' });
    await click(rowAction(0, 'edit-task'));
    const form = () => rowsOf()[0].querySelector('[data-rw-task-form]');
    expect(await pick(comboOf(form().querySelector('[data-rw-builder="frequency"]')), 'Schedules.presets.custom')).toBe(true);
    const field = () => form().querySelector('[data-rw-builder="expression"]');
    // Custom keeps the expression of the frequency before it for editing.
    expect(field().value).toBe('*:0/5');
    await typeInto(field(), '');
    await typeKeys(field, '*-*-* 04:00:00');
    expect(field().value).toBe('*-*-* 04:00:00');
    await typeInto(field(), '');
    await typeKeys(field, 'Mon..Fri 09:00');
    expect(field().value).toBe('Mon..Fri 09:00');
    // A stored expression can be extended at its end (a space, then the zone).
    await typeKeys(field, ' Europe/Berlin');
    expect(field().value).toBe('Mon..Fri 09:00 Europe/Berlin');
    await click(button('save'));
    const sent = schedulesPost(server).filter(post => post.body.action === 'save');
    expect(sent.map(post => post.body.schedules[0].schedule)).toEqual(['Mon..Fri 09:00 Europe/Berlin']);
});

test('the schedule builder shows a custom expression as typed and reads it with its whitespace collapsed', async () => {
    open('/');
    const seen = [];
    const Host = () => {
        const [row, setRow] = useState({ schedule: 'Mon..Fri   08:00', frequency: 'custom' });
        return createElement(ScheduleBuilder, {
            expression: row.schedule,
            frequency: row.frequency,
            onChange: next => {
                seen.push(next);
                setRow({ schedule: next.expression, frequency: next.frequency });
            },
        });
    };
    await act(async () => root.render(createElement(Host)));
    const field = () => document.querySelector('[data-rw-builder="expression"]');
    // A stored expression shows as it is stored; a space typed at its end stays until the next key.
    expect(field().value).toBe('Mon..Fri   08:00');
    await typeKeys(field, ' ');
    expect(field().value).toBe('Mon..Fri   08:00 ');
    await typeKeys(field, 'UTC');
    expect([field().value, seen.pop()]).toEqual(['Mon..Fri   08:00 UTC', { expression: 'Mon..Fri   08:00 UTC', frequency: 'custom' }]);
    expect(document.querySelector('[data-rw-builder]').getAttribute('data-rw-builder')).toBe('custom');
});

test('Scheduled tasks: "Run now" of a row with unsaved changes waits and says why; the stored task runs only as it is saved', async () => {
    const { server, base } = await page({ card: 'schedules' });
    expect(rowAction(0, 'run-task').getAttribute('aria-disabled')).not.toBe('true');
    await click(rowAction(0, 'edit-task'));
    await typeInto(drawer().querySelector('[name="schedules[0][name]"]'), 'Heartbeat edited');
    const run = rowAction(0, 'run-task');
    expect(run.getAttribute('aria-disabled')).toBe('true');
    await act(async () => run.focus());
    await settle();
    expect(document.body.textContent).toContain('Card.schedules.runSaved');
    await click(run);
    expect(schedulesPost(server).filter(post => post.body.action === 'run')).toEqual([]);
    // The other rows are not changed: their "Run now" acts at once.
    expect(rowAction(1, 'run-task').getAttribute('aria-disabled')).not.toBe('true');
    // As saved again: "Run now" can be used.
    await typeInto(drawer().querySelector('[name="schedules[0][name]"]'), base.schedules.schedules[0].name);
    expect(rowAction(0, 'run-task').getAttribute('aria-disabled')).not.toBe('true');
});

test('Scheduled tasks read only: what runs when and the last run, without a button that needs the right to change them', async () => {
    open('/');
    const answer = variant('running', { role: 'admin' }).schedules;
    await act(async () => root.render(createElement(ScheduleList, { rows: scheduleRows(answer.schedules), onChange: () => null, answer, readOnly: true })));
    const rows = Array.from(document.querySelectorAll('[data-rw-row]'));
    expect(rows.length).toBe(3);
    expect(rows[0].querySelector('[data-rw-last-run]')).not.toBe(null);
    // "View output" asks the server as one who may change the tasks: not offered here (no api either).
    ['run-task', 'task-output', 'edit-task', 'remove-task', 'add-task'].forEach(action => {
        expect([action, document.querySelector(`[data-rw-action="${action}"]`)]).toEqual([action, null]);
    });
});
