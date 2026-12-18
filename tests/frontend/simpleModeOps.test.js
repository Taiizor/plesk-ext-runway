// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';
import { BASENAME, withRouter } from './testRouter';

// The operations cards of WP3.4 on the application page (docs/UI-REDESIGN.md sections 3.2, 3.3, 7.8
// and 8.6): deployment history, preflight checks, releases and rollback, notifications, backup and
// recovery, and the drawers of the tasks "Roll back", "Run diagnostics" and "Restore recovery
// settings", opened by their address on the real library's Drawer, Form, fields and buttons, with the
// page's own data and requests. The file sorts after simpleModeCards.test.js on purpose (a route
// component keeps the withStatusMessages of the first test file that imports it).
const library = await loadLibrary();
const real = {};
['Alert', 'Button', 'Checkbox', 'Dialog', 'Drawer', 'Form', 'FormField', 'FormFieldCheckbox', 'FormFieldPassword', 'FormFieldSelect', 'FormFieldText', 'Heading', 'Icon',
    'Input', 'Paragraph', 'Section', 'SegmentedControl', 'Select', 'SelectOption', 'Status', 'Text', 'TextArea', 'Tooltip'].forEach(name => {
    real[name] = library[name];
});
real.Translate = ({ content, params }) => createElement('span', null, params && Object.keys(params).length ? `${content} ${JSON.stringify(params)}` : content);
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ ...real, withRouter }));
const { default: Domain } = await import('../../src/frontend/Domain');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { resetSessionPrefs } = await import('../../src/frontend/lib/usePrefs');
const { clearDrafts } = await import('../../src/frontend/lib/draftStore');
const { answers, clone, demo, STATUS, variant } = await import('./fixtures/index.js');
const { exactTime } = await import('../../src/frontend/lib/fmt');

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
const actions = () => Array.from(footer().querySelectorAll('button')).map(node => node.getAttribute('data-rw-action'));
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
const field = name => drawer().querySelector(`[name="${name}"]`);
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
const checkbox = name => drawer().querySelector(`input[type="checkbox"][name="${name}"]`);
/** The open confirmation (ConfirmAction) whose text holds `text`; the drawer is a dialog too, but has no confirm buttons. */
const dialog = text => Array.from(document.querySelectorAll('[role="dialog"]'))
    .filter(node => node.querySelector('[data-rw-confirm]')).find(node => node.textContent.includes(text)) || null;
const card = id => document.querySelector(`[data-rw-card-id="${id}"]`);
const descriptionOf = element => (element.getAttribute('aria-describedby') || '').split(' ').filter(Boolean)
    .map(id => (document.getElementById(id) ? document.getElementById(id).textContent : '')).join(' ');


const optionsPost = server => server.posts.filter(item => item.path === 'app/operations');
const taskDrawer = name => document.querySelector(`[data-rw-drawer="task-${name}"]`);
const checked = root => Array.from(root.querySelectorAll('input[type="checkbox"]')).filter(node => node.checked);

// Deployment history ----------------------------------------------------------------------------

test('Deployment history: the records with their kind, result and time, the save sends its keys only', async () => {
    const { server, base } = await page({ card: 'history' });
    const history = base.operations.history;
    expect(drawer().getAttribute('data-rw-drawer')).toBe('history');
    const rows = () => Array.from(drawer().querySelectorAll('[data-rw-deployment]'));
    expect(rows().map(row => row.getAttribute('data-rw-result'))).toEqual(history.map(entry => entry.state));
    expect(rows()[0].querySelector('.rw-ops-row__title').textContent).toBe('Common.jobTitle.deploy_build');
    expect(rows()[1].querySelector('.pul-status').textContent).toBe('Common.job.failed');
    // A readable time (relative, the exact time for screen readers), the duration and who started it.
    expect(rows()[0].querySelector('time').getAttribute('datetime')).toBe(new Date(history[0].finished_at).toISOString());
    expect(rows()[0].querySelector('.rw-ops-row__facts').textContent).toContain('Card.history.duration');
    expect(rows()[0].querySelector('.rw-ops-row__facts').textContent).toContain('Card.history.by');
    expect(drawer().querySelectorAll('[data-rw-event]').length).toBe(Math.min(20, base.operations.events.length));
    // Turning it off restarts nothing; the save sends that key only.
    await click(checkbox('history'));
    expect(effect()).toMatchObject({ level: 'none', text: 'Save.effect.none' });
    expect(field('history_limit')).toBe(null);
    await click(button('save'));
    expect(optionsPost(server).pop().body).toEqual({ site_id: '1', action: 'save', options: { history: false } });
});

test('Deployment history: "View log" opens the record\'s stored log in the log viewer, in place of the card\'s drawer (WP3.5)', async () => {
    const { server, base } = await page({ card: 'history' });
    const history = base.operations.history;
    const view = () => drawer().querySelectorAll('[data-rw-deployment]')[1].querySelector('[data-rw-action="view-log"]');
    // Named with the record (its kind and time); it opens a drawer, so it is no toggle.
    expect([view().getAttribute('aria-labelledby').split(' ').length, view().hasAttribute('aria-expanded')]).toEqual([3, false]);
    await click(view());
    await settle();
    expect([here().get('card'), here().get('task'), here().get('source'), here().get('deployment')]).toEqual([null, 'logs', 'deployment', String(history[1].id)]);
    expect(optionsPost(server).map(post => post.body)).toEqual([{ site_id: '1', action: 'history', id: history[1].id }]);
    await answer(server, 'app/operations', { ...history[1], log: 'go: building\nexit status 1' });
    const logs = taskDrawer('logs');
    expect(logs.querySelector('[data-rw-log]').textContent).toContain('exit status 1');
    // A record does not change: no "Live", no length; its source is named in the list of sources.
    expect([logs.querySelector('[data-rw-logs="live"]'), logs.querySelector('[data-rw-logs="lines"]')]).toEqual([null, null]);
    expect(logs.querySelector('[data-rw-view="logs"]').getAttribute('data-rw-log-source')).toBe('deployment');
});

test('Deployment history: the number of records says its range, and one outside it says so under the field', async () => {
    const { server } = await page({ card: 'history' });
    expect(descriptionOf(field('history_limit'))).toContain('Ui.rangeBetween');
    expect(drawer().textContent).not.toContain('Ui.rangeError');
    await type(field('history_limit'), '0');
    // The error is a sentence that says what to do, not the hint under the field once more.
    expect(drawer().textContent).toContain('Ui.rangeError');
    await click(button('save'));
    expect(optionsPost(server).filter(post => post.body.action === 'save')).toEqual([]);
    await type(field('history_limit'), '25');
    await click(button('save'));
    expect(optionsPost(server).pop().body).toEqual({ site_id: '1', action: 'save', options: { history_limit: 25 } });
});

test('"Fill from server defaults": a preview of the card\'s changes, "Use these values" fills them in, "Undo" takes them back; not for customers', async () => {
    await page({ card: 'history' });
    await click(drawer().querySelector('[data-rw-action="fill-defaults"]'));
    const preview = () => drawer().querySelector('[data-rw-preview]');
    expect(Array.from(preview().querySelectorAll('[data-rw-change]')).map(node => node.getAttribute('data-rw-change'))).toEqual(['history_limit']);
    expect([preview().querySelector('del').textContent, preview().querySelector('ins').textContent]).toEqual(['20', '30']);
    // Nothing changed yet.
    expect(field('history_limit').value).toBe('20');
    await click(preview().querySelector('[data-rw-action="use-defaults"]'));
    await settle();
    expect([field('history_limit').value, document.activeElement.getAttribute('data-rw-action')]).toEqual(['30', 'undo-defaults']);
    await click(drawer().querySelector('[data-rw-action="undo-defaults"]'));
    await settle();
    expect([field('history_limit').value, document.activeElement.getAttribute('data-rw-action')]).toEqual(['20', 'fill-defaults']);
    // A field edited after the fill keeps the edit: "Undo" puts back only what still holds the filled value, here nothing.
    await click(drawer().querySelector('[data-rw-action="fill-defaults"]'));
    await click(preview().querySelector('[data-rw-action="use-defaults"]'));
    await settle();
    await type(field('history_limit'), '25');
    expect([field('history_limit').value, drawer().querySelector('[data-rw-action="undo-defaults"]')]).toEqual(['25', null]);
    // Releases: the demo has the defaults already.
    await act(async () => root.unmount());
    opened.close();
    await page({ card: 'releases' });
    await click(drawer().querySelector('[data-rw-action="fill-defaults"]'));
    expect(drawer().querySelector('[data-rw-preview="same"]').textContent).toBe('Card.defaults.inUse');
    // A customer gets no server defaults.
    await act(async () => root.unmount());
    opened.close();
    await page({ card: 'history', role: 'customer' });
    expect([drawer().getAttribute('data-rw-drawer'), drawer().querySelector('[data-rw-action="fill-defaults"]')]).toEqual(['history', null]);
});

test('An operations save restarts nothing: Save and Cancel only, Ctrl+S without a question; a refusal stays at the top of the drawer', async () => {
    const { server } = await page({ card: 'history' });
    expect(card('history').textContent).toContain('Card.history.count {"count":"20"}');
    await type(field('history_limit'), '25');
    expect(actions()).toEqual(['save', 'cancel']);
    await key(field('history_limit'), { key: 's', ctrlKey: true });
    await settle();
    expect(dialog('Confirm.restart.title')).toBe(null);
    expect(optionsPost(server).pop().body).toEqual({ site_id: '1', action: 'save', options: { history_limit: 25 } });
    // The helper's validation is a general error: its English message is folded under "Technical details".
    await fail(server, 'app/operations', { message: 'Invalid history_limit' });
    expect([here().get('card'), drawer().querySelector('[data-rw-error]').textContent.includes('Invalid history_limit')]).toEqual(['history', true]);
    expect(field('history_limit').value).toBe('25');
});

// Preflight checks and diagnostics -------------------------------------------------------------

test('Preflight checks: its save sends its keys; "Run diagnostics" opens the task in its place, which lists the checks', async () => {
    const { server } = await page({ card: 'preflight' });
    await click(checkbox('preflight'));
    expect(effect()).toMatchObject({ level: 'none' });
    await click(button('save'));
    expect(optionsPost(server).pop().body).toEqual({ site_id: '1', action: 'save', options: { preflight: true } });
    await answer(server, 'app/operations', { options: {} });
    await act(async () => root.unmount());
    opened.close();
    const next = await page({ card: 'preflight' });
    await click(drawer().querySelector('[data-rw-action="open-diagnostics"]'));
    await settle();
    expect([here().get('card'), here().get('task')]).toEqual([null, 'diagnostics']);
    expect(optionsPost(next.server).map(post => post.body)).toEqual([{ site_id: '1', action: 'diagnostics' }]);
    await answer(next.server, 'app/operations', {
        schema: 1, checked_at: '2026-12-16T10:00:00+00:00', ready: false,
        checks: [{ key: 'source', ok: true }, { key: 'writable', ok: true }, { key: 'toolchain', ok: true },
            { key: 'disk', ok: false, free_mb: 100, required_mb: 256 }, { key: 'release_size', ok: null, limit_mb: 2048, shared_paths: [] }],
    });
    const view = taskDrawer('diagnostics');
    expect(Array.from(view.querySelectorAll('[data-rw-check]')).map(node => [node.getAttribute('data-rw-check'), node.getAttribute('data-rw-check-result')]))
        .toEqual([['source', 'passed'], ['writable', 'passed'], ['toolchain', 'passed'], ['disk', 'failed'], ['release_size', 'atDeploy']]);
    expect(view.querySelector('[data-rw-report]').getAttribute('data-rw-report')).toBe('failed');
    // The two sizes reach the sentence isolated, so that a right-to-left page keeps each number with its unit.
    expect(view.querySelector('[data-rw-check="disk"]').textContent).toContain('Task.diagnostics.disk {"free":"\u2068100 MiB\u2069","required":"\u2068256 MiB\u2069"}');
    expect(view.textContent).toContain('Task.diagnostics.time');
    expect(view.querySelector('[data-rw-action="export-report"]')).not.toBe(null);
});

// Releases and rollback ------------------------------------------------------------------------

test('Roll back: the releases, the question with the active and the selected release, then the progress', async () => {
    const { server, base } = await page({ task: 'rollback' });
    const releases = base.operations.releases;
    const rows = () => Array.from(taskDrawer('rollback').querySelectorAll('[data-rw-release]'));
    expect(rows().map(row => row.getAttribute('data-rw-active'))).toEqual(releases.map(release => String(release.active)));
    // The size of a release is one Quantity: its number and unit stay together in a right-to-left page (rule 2 of 11.2).
    const sized = releases.findIndex(release => typeof release.size_bytes === 'number');
    expect(sized).toBeGreaterThan(-1);
    expect(rows()[sized].querySelector('.rw-ops-row__size bdi.rw-quantity[dir="ltr"]')).not.toBe(null);
    // The active release has no "Roll back"; the others are named with their release.
    expect(rows()[0].querySelector('[data-rw-action="rollback"]')).toBe(null);
    expect(rows()[1].querySelector('[data-rw-action="rollback"]').getAttribute('aria-labelledby').split(' ').length).toBe(2);
    await click(rows()[2].querySelector('[data-rw-action="rollback"]'));
    await settle();
    expect(here().get('release')).toBe(releases[2].id);
    const ask = dialog('Confirm.rollback.title');
    const items = Array.from(ask.querySelectorAll('time')).map(node => node.getAttribute('datetime'));
    expect(items).toEqual([new Date(releases[0].created_at).toISOString(), new Date(releases[2].created_at).toISOString()]);
    expect(['Confirm.rollback.active', 'Confirm.rollback.target', 'Confirm.rollback.body'].every(text => ask.textContent.includes(text))).toBe(true);
    // A running application restarts with it.
    expect(ask.textContent).not.toContain('Confirm.rollback.bodyStopped');
    await click(ask.querySelector('[data-rw-confirm="confirm"]'));
    expect(optionsPost(server).pop().body).toEqual({ site_id: '1', action: 'rollback', id: releases[2].id });
    await answer(server, 'app/operations', { job: 'deploy-1' });
    expect([here().get('task'), here().get('release')]).toEqual(['progress', null]);
});

test('Releases and rollback: its save sends its keys, "Roll back" leads to the question, "Clear retained releases" says why it waits', async () => {
    const { server, base } = await page({ card: 'releases' });
    expect(drawer().querySelector('[data-rw-releases-fields]').textContent).toContain('Operations.min_free_mb');
    const clear = drawer().querySelector('[data-rw-action="clear-releases"]');
    expect(clear.getAttribute('aria-disabled')).toBe('true');
    expect(drawer().querySelector('[data-rw-clear-releases]').textContent).toContain('Card.releases.turnOffFirst');
    await type(field('release_limit'), '4');
    await click(button('save'));
    expect(optionsPost(server).pop().body).toEqual({ site_id: '1', action: 'save', options: { release_limit: 4 } });
    await answer(server, 'app/operations', { options: {} });
    await act(async () => root.unmount());
    opened.close();
    await page({ card: 'releases' });
    await click(drawer().querySelectorAll('[data-rw-release]')[1].querySelector('[data-rw-action="rollback"]'));
    await settle();
    expect([here().get('card'), here().get('task'), here().get('release')]).toEqual([null, 'rollback', base.operations.releases[1].id]);
    expect(dialog('Confirm.rollback.title')).not.toBe(null);
    // Off and stopped (the prebuilt binary of the demo): clearing asks first.
    await act(async () => root.unmount());
    opened.close();
    const stopped = await page({ card: 'releases', key: 'stopped' });
    await click(drawer().querySelector('[data-rw-action="clear-releases"]'));
    const ask = dialog('Confirm.clearReleases.title');
    expect(ask.textContent).toContain('Operations.clearHint');
    await click(ask.querySelector('[data-rw-confirm="confirm"]'));
    expect(optionsPost(stopped.server).pop().body).toEqual({ site_id: '1', action: 'clear-releases' });
    await answer(stopped.server, 'app/operations', stopped.base.operations);
    expect(drawer().querySelector('[data-rw-clear-releases]').textContent).toContain('Card.releases.cleared');
});

test('During a deployment: the history saves when it ends, and no release can be rolled back to', async () => {
    await page({ card: 'history', status: STATUS.deploying });
    await click(checkbox('history'));
    expect(footer().textContent).toContain('Ui.saveAfterDeploy');
    await act(async () => root.unmount());
    opened.close();
    const { base } = await page({ card: 'releases', status: STATUS.deploying });
    const go = drawer().querySelectorAll('[data-rw-release]')[1].querySelector('[data-rw-action="rollback"]');
    expect(go.getAttribute('aria-disabled')).toBe('true');
    // The reason is visible text (section 8.8: no hover on a touch screen), once above the list as it holds
    // for every release; the buttons also have it as their description (the tooltip on keyboard focus).
    expect(drawer().querySelector('[data-rw-list="releases"] [data-rw-rollback-reason]').textContent).toBe('Ui.deployRunning');
    expect(drawer().querySelectorAll('[data-rw-release] .rw-reason').length).toBe(0);
    await act(async () => go.focus());
    await wait(700);
    expect(descriptionOf(go)).toContain('Ui.deployRunning');
    // The task by its address with a release: nothing is asked (the page does not open a task that cannot start).
    await act(async () => root.unmount());
    opened.close();
    await page({ task: 'rollback', status: STATUS.deploying, query: `release=${base.operations.releases[1].id}` });
    expect([dialog('Confirm.rollback.title'), here().get('task')]).toEqual([null, null]);
});

test('Roll back: a release of another runtime says why in its row and is never asked about; a stopped application stays stopped', async () => {
    const operations = answers('running').operations;
    const other = operations.releases[2];
    other.runtime = 'node';
    other.toolchain = '22';
    await page({ task: 'rollback', query: `release=${other.id}`, extra: { 'app/operations': () => success(operations) } });
    const row = id => taskDrawer('rollback').querySelector(`[data-rw-release="${id}"]`);
    // The address named it: no question (the helper would refuse the job), and the address forgets it.
    expect([dialog('Confirm.rollback.title'), here().get('release')]).toEqual([null, null]);
    expect(row(other.id).querySelector('[data-rw-action="rollback"]').getAttribute('aria-disabled')).toBe('true');
    expect(row(other.id).querySelector('.rw-reason').textContent).toBe('Task.rollback.otherRuntime');
    // The others can be rolled back to; no reason above the list.
    expect([row(operations.releases[1].id).querySelector('.rw-reason'), taskDrawer('rollback').querySelector('[data-rw-rollback-reason]')]).toEqual([null, null]);
    expect(row(operations.releases[1].id).querySelector('[data-rw-action="rollback"]').getAttribute('aria-disabled')).not.toBe('true');
    // Stopped by the user: the helper only selects the release, so the question says it stays stopped;
    // the times are exact to the second (two builds of the same minute differ).
    await act(async () => root.unmount());
    opened.close();
    const { base } = await page({ task: 'rollback', status: STATUS.stoppedByUser, query: `release=${operations.releases[1].id}` });
    const ask = dialog('Confirm.rollback.title');
    expect(ask.textContent).toContain('Confirm.rollback.bodyStopped');
    expect(ask.textContent.split('Confirm.rollback.bodyStopped').join('')).not.toContain('Confirm.rollback.body');
    expect(Array.from(ask.querySelectorAll('time')).map(node => node.textContent))
        .toEqual([exactTime(base.operations.releases[0].created_at), exactTime(base.operations.releases[1].created_at)]);
});

// Notifications ----------------------------------------------------------------------------------

test('Notifications: four groups with "Failures only", "Test webhook" reports inline, the save sends the webhook\'s keys only', async () => {
    const { server } = await page({ card: 'notifications' });
    expect(Array.from(drawer().querySelectorAll('.rw-events__group-title')).map(node => node.textContent))
        .toEqual(['Card.notifications.deployments', 'Domain.status.health', 'Domain.log_app', 'Task.usage.title']);
    expect(drawer().textContent).toContain('Operations.lastNotification');
    await click(drawer().querySelector('[data-rw-action="test-notification"]'));
    expect(optionsPost(server).pop().body).toEqual({
        site_id: '1', action: 'test-notification',
        options: { notification_url: 'https://localhost/runway-demo-hook', notification_format: 'generic', notification_secret: '', clear_notification_secret: false },
    });
    await answer(server, 'app/operations', { result: { status: 204 } });
    const result = () => drawer().querySelector('.rw-webhook__test .pul-status');
    expect(result().textContent).toBe('Operations.testNotificationOk {"status":"204"}');
    await type(field('notification_url'), 'https://example.com/hook');
    expect(result()).toBe(null);
    await click(drawer().querySelector('[data-rw-action="events-failures"]'));
    expect(checked(drawer().querySelector('.rw-events')).length).toBe(8);
    await click(button('save'));
    expect(optionsPost(server).pop().body).toEqual({
        site_id: '1', action: 'save',
        options: { notification_url: 'https://example.com/hook', notification_events: ['deploy_failed', 'health_restart', 'health_paused', 'app_crashed', 'app_tampered', 'memory_high', 'cpu_high', 'schedule_failed'] },
    });
});

// Backup and recovery ----------------------------------------------------------------------------

test('Backup and recovery: export asks first when the file has secrets; restore waits for a stopped application and offers "Stop"', async () => {
    const downloads = [];
    const { server } = await page({ card: 'backup', options: { backup: true, backup_secrets: true } });
    window.URL.createObjectURL = () => 'blob:recovery';
    window.URL.revokeObjectURL = () => null;
    globalThis.URL.createObjectURL = window.URL.createObjectURL;
    globalThis.URL.revokeObjectURL = window.URL.revokeObjectURL;
    window.HTMLAnchorElement.prototype.click = function recordDownload() {
        downloads.push(this.download);
    };
    await click(drawer().querySelector('[data-rw-action="export-backup"]'));
    const ask = dialog('Confirm.export.title');
    expect(ask.textContent).toContain('Task.export.secrets');
    expect(optionsPost(server)).toEqual([]);
    await click(ask.querySelector('[data-rw-confirm="confirm"]'));
    expect(optionsPost(server).pop().body).toEqual({ site_id: '1', action: 'export' });
    await answer(server, 'app/operations', { bundle: { schema: 1, operations: {}, application: {} } });
    expect(downloads.length).toBe(1);
    expect(downloads[0]).toMatch(/^runway-.+-recovery\.json$/);
    const restore = drawer().querySelector('[data-rw-action="import-backup"]');
    expect(restore.getAttribute('aria-disabled')).toBe('true');
    expect(drawer().querySelector('[data-rw-restore]').textContent).toContain('Task.import.stopFirst');
    await click(drawer().querySelector('[data-rw-restore] [data-rw-action="stop"]'));
    expect(dialog('Domain.confirm.stopTitle')).not.toBe(null);
    // Without secrets the file is downloaded at once.
    await act(async () => root.unmount());
    opened.close();
    const plain = await page({ card: 'backup', options: { backup: true, backup_secrets: false } });
    await click(drawer().querySelector('[data-rw-action="export-backup"]'));
    expect(optionsPost(plain.server).pop().body).toEqual({ site_id: '1', action: 'export' });
});

test('Restore recovery settings: an oversized or malformed file is refused before any request; the summary, the question, the restore', async () => {
    const { server, base } = await page({ task: 'import', key: 'stopped', options: { backup: true } });
    const view = () => taskDrawer('import').querySelector('[data-rw-task="import"]');
    expect(view().getAttribute('data-rw-step')).toBe('file');
    const check = () => view().querySelector('[data-rw-action="import-check"]');
    expect(check().getAttribute('aria-disabled')).toBe('true');
    // The primary button says why it waits as visible text (section 8.8), not only as its tooltip.
    expect(view().querySelector('.rw-reason').textContent).toBe('Task.import.needsFile');
    const area = () => view().querySelector('textarea');
    await type(area(), '{"schema": 1,');
    expect(view().querySelector('.rw-reason')).toBe(null);
    await click(check());
    expect(view().textContent).toContain('Operations.invalidBackup');
    const input = view().querySelector('[data-rw-import-file]');
    const big = new window.File(['x'.repeat(512 * 1024 + 1)], 'big.json', { type: 'application/json' });
    Object.defineProperty(input, 'files', { value: [big], configurable: true });
    await act(async () => input.dispatchEvent(new window.Event('change', { bubbles: true })));
    await settle();
    expect([view().getAttribute('data-rw-step'), view().textContent.includes('Operations.invalidBackup')]).toEqual(['file', true]);
    expect(server.posts).toEqual([]);
    // A file of the application with another start command and its secrets.
    const file = {
        schema: 1, operations: { ...base.operations.options, notification_secret: '' }, environment_included: true, environment: { A: '1' },
        application: { ...base.app.config, startCmd: './bin/other' },
    };
    await type(area(), JSON.stringify(file));
    await click(check());
    await settle();
    expect([view().getAttribute('data-rw-step'), document.activeElement.getAttribute('data-rw-step-title')]).toEqual(['summary', 'summary']);
    expect(Array.from(view().querySelectorAll('[data-rw-change]')).map(node => node.getAttribute('data-rw-change'))).toEqual(['startCmd']);
    expect(view().querySelector('[data-rw-import-secrets]').textContent).toContain('Task.export.secrets');
    await click(view().querySelector('[data-rw-import-secrets] input[type="checkbox"]'));
    expect(Array.from(view().querySelectorAll('[data-rw-change]')).map(node => node.getAttribute('data-rw-change'))).toEqual(['startCmd', 'env']);
    // Back returns to the first step with the focus on "Check what changes".
    await click(view().querySelector('[data-rw-action="import-back"]'));
    await settle();
    expect([view().getAttribute('data-rw-step'), document.activeElement.getAttribute('data-rw-action')]).toEqual(['file', 'import-check']);
    // The tick belonged to the file checked before: another file without secrets is restored without them.
    const plain = { ...file, environment_included: false };
    delete plain.environment;
    await type(area(), JSON.stringify(plain));
    await click(check());
    await settle();
    expect(view().querySelector('[data-rw-import-secrets]')).toBe(null);
    await click(view().querySelector('[data-rw-action="import-restore"]'));
    await click(dialog('Confirm.import.title').querySelector('[data-rw-confirm="confirm"]'));
    expect(optionsPost(server).pop().body).toEqual({ site_id: '1', action: 'import', backup: plain, restore_secrets: false });
    await fail(server, 'app/operations', { message: 'Stop the application and wait for deployments to finish before restoring settings' });
    // Each file that is checked starts unticked: the first one again asks for the tick.
    await click(view().querySelector('[data-rw-action="import-back"]'));
    await settle();
    await type(area(), JSON.stringify(file));
    await click(check());
    await settle();
    expect(view().querySelector('[data-rw-import-secrets] input[type="checkbox"]').checked).toBe(false);
    await click(view().querySelector('[data-rw-import-secrets] input[type="checkbox"]'));
    await click(view().querySelector('[data-rw-action="import-restore"]'));
    const ask = dialog('Confirm.import.title');
    expect(ask.textContent).toContain('Task.import.changeCount');
    expect(optionsPost(server).length).toBe(1);
    await click(ask.querySelector('[data-rw-confirm="confirm"]'));
    expect(optionsPost(server).pop().body).toEqual({ site_id: '1', action: 'import', backup: file, restore_secrets: true });
    await answer(server, 'app/operations', { restored: true, environment_restored: true, requiresStart: true });
    expect(here().get('task')).toBe(null);
});
