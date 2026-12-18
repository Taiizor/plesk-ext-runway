// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';
import { BASENAME, navigate, withRouter } from './testRouter';

// The Runway home (docs/UI-REDESIGN.md section 2.3) as a whole page, with the real API client on a
// stubbed fetch() and a stand-in of the SDK's router: what a click sends, what the list shows
// after a filter, a poll, a bulk action; the names of the row controls.
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ withRouter }));
const { default: Overview } = await import('../../src/frontend/Overview');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { resetJobMemory } = await import('../../src/frontend/lib/adminJob');
const { resetSessionPrefs } = await import('../../src/frontend/lib/usePrefs');
const { HOME_HOLD_CHECK_MS, SEARCH_DELAY_MS } = await import('../../src/frontend/lib/intervals');
const { manyApps } = await import('./fixtures/manyApps.js');
const { demo } = await import('./fixtures/index.js');

const BASE_URL = '/modules/runway/index.php';
const original = {
    window: globalThis.window,
    document: globalThis.document,
    fetch: globalThis.fetch,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};
const consoleError = console.error;
let dom;
let root;

const open = path => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: `http://localhost${BASENAME}${path}` });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    root = createRoot(document.getElementById('root'));
};

beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    open('/overview');
    // Every test is a page session of its own: no role, no job and no choice known from the one before.
    resetJobMemory();
    resetSessionPrefs();
    leaveGuard.reset();
});

afterEach(async () => {
    await act(async () => root.unmount());
    leaveGuard.reset();
    dom.window.close();
    Object.assign(globalThis, original);
    console.error = consoleError;
});

const success = data => ({ status: 'success', data });
const failure = (message, code) => (code ? { status: 'error', errors: [message], code } : { status: 'error', errors: [message] });
/** Stubs fetch(): GETs answer from `gets` ({path: () => answer}); a POST stays open until the test answers it. */
const serve = gets => {
    const posts = [];
    const requests = [];
    const reply = json => ({ status: 200, text: () => Promise.resolve(JSON.stringify(json)) });
    globalThis.fetch = (url, init) => {
        const path = url.slice(url.indexOf('/api/') + 5).replace(/\?.*$/, '');
        requests.push(url.slice(url.indexOf('/api/') + 5));
        if (init.method === 'POST') {
            return new Promise(resolve => {
                posts.push({ path, body: JSON.parse(init.body), answer: json => resolve(reply(json)) });
            });
        }
        return Promise.resolve(gets[path] ? gets[path]() : success(null)).then(reply);
    };
    return { gets, posts, requests };
};

const render = async (component, props) => {
    await act(async () => root.render(createElement(component, props)));
    return document.getElementById('root');
};
const settle = async () => {
    for (let round = 0; round < 3; round += 1) {
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    }
};
const wait = ms => act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
});
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};
const change = async (element, value) => {
    const prototype = element.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
    await act(async () => {
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
        element.dispatchEvent(new window.Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
};
/** Types into the search field: it reaches the address SEARCH_DELAY_MS after the last key. */
const search = async (page, value) => {
    await change(page.querySelector('input[placeholder="Home.search.placeholder"]'), value);
    await wait(SEARCH_DELAY_MS + 50);
};
const answer = async (post, json) => {
    await act(async () => {
        post.answer(json);
        await new Promise(resolve => setTimeout(resolve, 0));
    });
};
const dialog = page => page.querySelector('[role="dialog"]');
const live = page => page.querySelector('[data-rw-live]');
const rowIds = page => Array.from(page.querySelectorAll('tbody tr')).map(row => Number(row.getAttribute('data-row')));
const checkedIds = page => Array.from(page.querySelectorAll('tbody tr')).filter(row => row.querySelector('input[type="checkbox"]:checked'))
    .map(row => Number(row.getAttribute('data-row')));
const filterCount = (page, filter) => Number(page.querySelector(`[data-rw-filter="${filter}"] .rw-home-filter__count`).textContent);

const apps = [
    { domainId: 1, domain: 'gotest.local', configured: true, state: 'running', runtime: 'go', toolchain: '1.27.4', port: 3001, appUrl: 'https://gotest.local/', appRoot: 'apps/gotest.local' },
    { domainId: 4, domain: 'api.gotest.local', configured: true, state: 'stopped', runtime: 'binary', stopped: true },
    { domainId: 5, domain: 'worker.gotest.local', configured: true, state: 'failed', runtime: 'php', mode: 'worker', listen: 'none', result: 'exit-code' },
    { domainId: 6, domain: 'shop.example', configured: true, state: 'running', runtime: 'go', toolchain: '1.27.4', port: 3002, appUrl: 'https://shop.example/' },
    { domainId: 7, domain: 'plain.example', configured: false, state: 'notConfigured' },
];
const adminContext = { isAdmin: true, locale: 'en-US', runtimes: [{ key: 'go', label: 'Go' }, { key: 'php', label: 'PHP' }, { key: 'binary', label: 'Prebuilt binary' }] };
/** The panel's toaster as the SDK hands it to a page (statusMessages): what was shown, what was taken away. */
const toaster = () => {
    const shown = [];
    const removed = [];
    return {
        shown,
        removed,
        add: props => {
            const key = `toast-${shown.length + 1}`;
            shown.push({ key, ...props });
            return key;
        },
        remove: key => removed.push(key),
    };
};
const toastText = toast => (typeof toast.message === 'string' ? toast.message
    : [toast.message.props.title, toast.message.props.details].filter(Boolean).join(' | '));
const overviewPage = async (gets = {}, context = adminContext) => {
    const server = serve({ context: () => success(context), overview: () => success({ apps, server: null, errors: [] }), ...gets });
    const toasts = toaster();
    const page = await render(Overview, { baseUrl: BASE_URL, statusMessages: toasts });
    await settle();
    return { page, server, toasts };
};
const bulkDone = body => success({ op: body.op, succeeded: body.site_ids.length, failed: 0,
    results: body.site_ids.map(id => ({ site_id: id, domain: `#${id}`, ok: true })) });

// The home (docs/UI-REDESIGN.md section 2.3): the list shows the applications, needs-attention first,
// then by name; the domain without an application is in the filter "Not set up".
const rowBox = (page, id) => page.querySelector(`#rw-row-${id}-select`);
const bulkButton = (page, op) => page.querySelector(`[data-rw-action="bulk-${op}"]`);
const confirmButton = page => dialog(page).querySelector('[data-rw-confirm="confirm"]');

test('bulk Restart asks first with the names, Cancel sends nothing and a repeated confirmation starts one batch', async () => {
    const { page, server, toasts } = await overviewPage();
    expect(rowIds(page)).toEqual([5, 4, 1, 6]);
    // Every application has its checkbox, named with its domain ("Select %%domain%%").
    expect(page.querySelectorAll('tbody input[type="checkbox"]')).toHaveLength(4);
    expect(rowBox(page, 1).getAttribute('aria-label')).toBe('Overview.selectRow {"domain":"\u2068gotest.local\u2069"}');
    expect(page.querySelector('#rw-row-1-name').textContent).toBe('gotest.local');
    // Nothing selected: the operations say why they cannot be used (DisabledReason: disabled with the reason).
    expect(bulkButton(page, 'restart').disabled).toBe(true);
    expect(page.querySelector('[data-rw-bulk] .rw-reason').textContent).toBe('Home.bulk.noSelection');
    await click(bulkButton(page, 'restart'));
    expect(dialog(page)).toBeNull();
    await click(rowBox(page, 1));
    await click(rowBox(page, 4));
    expect(page.querySelector('[data-rw-selected]').getAttribute('data-rw-selected')).toBe('2');
    expect(live(page).textContent).toBe('Overview.selectedCount {"count":"2"}');

    await click(bulkButton(page, 'restart'));
    expect(dialog(page).textContent).toContain('Overview.confirmRestartTitle');
    // In the order of the list.
    expect(Array.from(dialog(page).querySelectorAll('li')).map(item => item.textContent)).toEqual(['api.gotest.local', 'gotest.local']);
    await click(dialog(page).querySelector('[data-rw-confirm="cancel"]'));
    expect(dialog(page)).toBeNull();
    expect(server.posts).toHaveLength(0);
    expect(checkedIds(page)).toEqual([4, 1]);

    await click(bulkButton(page, 'restart'));
    const confirm = confirmButton(page);
    await click(confirm);
    await click(confirm);
    await settle();
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['bulk-control', { site_ids: [4, 1], op: 'restart' }]]);
    // While it runs: "Done: 0 of 2", "Cancel the rest", and the rows it works on are loading.
    expect(page.querySelector('[data-rw-progress]')).not.toBeNull();
    expect(page.querySelector('[data-rw-action="bulk-cancel"]')).not.toBeNull();
    expect(page.querySelectorAll('tbody [data-spinner]')).toHaveLength(2);
    await answer(server.posts[0], bulkDone(server.posts[0].body));
    await settle();
    expect(server.posts).toHaveLength(1);
    expect(toasts.shown.map(toast => [toast.intent, toastText(toast), toast.autoClosable])).toEqual([['success', 'Ui.doneOf {"done":"2","total":"2"}', undefined]]);
    expect(page.querySelector('[role="alert"]')).toBeNull();
    // Done: the selection goes.
    expect(checkedIds(page)).toEqual([]);

    // Stop asks too; an answer that fails as a whole fails every row of the chunk, with its error.
    await click(rowBox(page, 6));
    await click(bulkButton(page, 'stop'));
    expect(dialog(page).textContent).toContain('Overview.confirmStopTitle');
    await click(confirmButton(page));
    await settle();
    expect(server.posts.slice(1).map(post => post.body)).toEqual([{ site_ids: [6], op: 'stop' }]);
    await answer(server.posts[1], failure('The helper did not answer.'));
    await settle();
    expect(toasts.shown.slice(1).map(toast => [toast.intent, toast.autoClosable])).toEqual([['danger', false]]);
    const error = page.querySelector('tr[data-row="6"] [data-rw-row-error]');
    expect(error.textContent).toBe('Ui.helperErrorThe helper did not answer.');
    expect(error.querySelector('[lang="en"]').textContent).toBe('The helper did not answer.');
    // The failed one stays selected for another try.
    expect(checkedIds(page)).toEqual([6]);
    // Start asks as well (the number and the names); its row loses the old error once it runs.
    await click(bulkButton(page, 'start'));
    expect(dialog(page).textContent).toContain('Confirm.bulkStart.title');
    await click(confirmButton(page));
    await settle();
    expect(server.posts[2].body).toEqual({ site_ids: [6], op: 'start' });
    expect(page.querySelector('tr[data-row="6"] [data-rw-row-error]')).toBeNull();
});

test('"Select all (N)" takes every application the filters select; a new filter or search clears the selection', async () => {
    const { page, server } = await overviewPage();
    await click(page.querySelector('[data-rw-action="select-all"]'));
    expect(page.querySelector('[data-rw-selected]').getAttribute('data-rw-selected')).toBe('4');
    expect(checkedIds(page)).toEqual([5, 4, 1, 6]);
    expect(page.querySelector('[data-rw-action="select-all"]')).toBeNull();
    await search(page, 'gotest');
    expect(rowIds(page)).toEqual([5, 4, 1]);
    expect(page.querySelector('[data-rw-selected]')).toBeNull();
    expect(checkedIds(page)).toEqual([]);
    // The bucket "Running": two applications; select all and stop them.
    await search(page, '');
    await click(page.querySelector('[data-rw-filter="running"]'));
    expect(rowIds(page)).toEqual([1, 6]);
    await click(page.querySelector('[data-rw-action="select-all"]'));
    await click(bulkButton(page, 'stop'));
    expect(Array.from(dialog(page).querySelectorAll('li')).map(item => item.textContent)).toEqual(['gotest.local', 'shop.example']);
    await click(confirmButton(page));
    await settle();
    expect(server.posts.map(post => post.body)).toEqual([{ site_ids: [1, 6], op: 'stop' }]);
});

test('the Restart of a row asks by default and not after "Do not ask again"; the result is a toast', async () => {
    const { page, server, toasts } = await overviewPage();
    // Only running applications have the button, named with the domain.
    const restarts = Array.from(page.querySelectorAll('tbody button[data-rw-action="restart"]'));
    expect(restarts.map(button => Number(button.closest('tr').getAttribute('data-row')))).toEqual([1, 6]);
    expect(restarts[0].getAttribute('aria-labelledby')).toBe('rw-row-1-restart rw-row-1-name');
    await click(restarts[1]);
    expect(dialog(page).textContent).toContain('Confirm.restart.title');
    expect(dialog(page).textContent).toContain('Confirm.restart.body');
    await click(dialog(page).querySelector('[data-rw-confirm="cancel"]'));
    expect(server.posts).toHaveLength(0);

    await click(restarts[1]);
    // "Do not ask again", then Restart: one request.
    await click(Array.from(dialog(page).querySelectorAll('label')).find(label => label.textContent === 'Ui.dontAskAgain').querySelector('input'));
    await click(confirmButton(page));
    await click(confirmButton(page));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/control', { site_id: 6, op: 'restart' }]]);
    await answer(server.posts[0], success({ message: 'Restarted.' }));
    await settle();
    expect(dialog(page)).toBeNull();
    expect(toasts.shown.map(toast => [toast.intent, toastText(toast)])).toEqual([['success', 'Restarted.']]);
    expect(live(page).textContent).toBe('Restarted.');

    // The account chose: the next Restart goes at once. A refusal with a code is its own sentence,
    // and it stays on the row until the row's next action.
    await click(page.querySelector('tr[data-row="1"] button[data-rw-action="restart"]'));
    expect(dialog(page)).toBeNull();
    await answer(server.posts[1], failure('A deployment is running.', 'deployment_running'));
    await settle();
    expect(toasts.shown.slice(1).map(toast => [toast.intent, toastText(toast)])).toEqual([['danger', 'A deployment is running.']]);
    expect(page.querySelector('tr[data-row="1"] [data-rw-row-error]').textContent).toBe('A deployment is running.');
});

test('a bulk action that fails on some applications: the rows keep their error, "Show failed (N)" shows them, the toast stays until the next one', async () => {
    const { page, server, toasts } = await overviewPage();
    await click(rowBox(page, 1));
    await click(rowBox(page, 5));
    await click(bulkButton(page, 'start'));
    await click(confirmButton(page));
    await settle();
    expect(server.posts.map(post => post.body)).toEqual([{ site_ids: [5, 1], op: 'start' }]);
    await answer(server.posts[0], success({
        op: 'start', succeeded: 1, failed: 1,
        results: [{ site_id: 1, domain: 'gotest.local', ok: true }, { site_id: 5, domain: 'worker.gotest.local', ok: false, error: 'The unit failed.', code: 'unit_failed' }],
    }));
    await settle();
    // One toast with the count and "Show failed (1)", which does not close by itself.
    expect(toasts.shown.map(toast => [toast.intent, toast.autoClosable])).toEqual([['warning', false]]);
    expect(page.querySelector('tr[data-row="5"] [data-rw-row-error]').textContent).toBe('The unit failed.');
    expect(checkedIds(page)).toEqual([5]);
    await click(page.querySelector('[data-rw-bulk] [data-rw-action="show-failed"]'));
    expect(rowIds(page)).toEqual([5]);
    // The list shows the failed rows: the toast that offered them has done its work.
    expect(toasts.removed).toEqual(['toast-1']);
    // The next bulk action would take an old toast away too.
    await click(bulkButton(page, 'start'));
    await click(confirmButton(page));
    expect(toasts.removed).toEqual(['toast-1']);
    await settle();
    await answer(server.posts[1], success({ op: 'start', succeeded: 0, failed: 1, results: [{ site_id: 5, domain: 'worker.gotest.local', ok: false, error: 'y', code: 'x' }] }));
    await settle();
    // Nothing worked: danger.
    expect([toasts.shown[1].intent, toasts.shown[1].autoClosable]).toEqual(['danger', false]);
    // "Clear filters" brings the whole list back.
    await search(page, 'nothing-matches');
    await click(page.querySelector('[data-rw-action="clear-filters"]'));
    expect(rowIds(page)).toEqual([5, 4, 1, 6]);
    // The list goes away (any way out of the page): its "Show failed" would lead nowhere, so the toast goes with it.
    await act(async () => root.unmount());
    expect(toasts.removed).toEqual(['toast-1', 'toast-2']);
    root = createRoot(document.getElementById('root'));
});

test('a bulk action that runs is unsaved work: leaving the page asks what is lost until it ends', async () => {
    const { page, server } = await overviewPage();
    expect(leaveGuard.isDirty()).toBe(false);
    await click(rowBox(page, 1));
    await click(bulkButton(page, 'start'));
    await click(confirmButton(page));
    await settle();
    expect(server.posts.map(post => post.path)).toEqual(['bulk-control']);
    expect(leaveGuard.isDirty()).toBe(true);
    // A link of the list (any way out) asks the one question, with what leaving loses; Cancel stays.
    const row = page.querySelector('#rw-row-4-name');
    await click(row);
    // Nothing is unsaved: the question is not "Leave without saving?" but asks about the batch.
    expect(dialog(page).textContent).toContain('Home.bulk.leaveTitle');
    expect(dialog(page).textContent).not.toContain('Confirm.leave.title');
    expect(dialog(page).textContent).toContain('Home.bulk.leave');
    await click(dialog(page).querySelector('[data-rw-confirm="cancel"]'));
    expect(dialog(page) === null).toBe(true);
    await answer(server.posts[0], bulkDone(server.posts[0].body));
    await settle();
    expect(leaveGuard.isDirty()).toBe(false);
});

/** Running applications enough for three chunks of a bulk Restart (10 per chunk). */
const manyRunning = count => Array.from({ length: count }, (_, index) => ({
    domainId: 100 + index, domain: `app-${String(index + 1).padStart(2, '0')}.example`, configured: true, state: 'running', runtime: 'go', port: 30000 + index,
}));
const nesting = messages => messages.filter(text => /cannot (appear as|be) a (descendant|child) of/.test(text));

test('"Leave" during a batch stops it before the next chunk: the question says so, and it holds', async () => {
    const rows = manyRunning(23);
    const { page, server, toasts } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    const warnings = [];
    console.error = (...args) => warnings.push(args.map(String).join(' '));
    await click(page.querySelector('[data-rw-action="select-all"]'));
    await click(bulkButton(page, 'restart'));
    // The question: the number, the text, ten names and "and 13 more", as block content of its
    // own (no list or paragraph inside a paragraph).
    const question = dialog(page);
    expect(question.querySelectorAll('li')).toHaveLength(10);
    expect(Array.from(question.querySelectorAll('p')).map(node => node.textContent)).toEqual(['Home.count.applications', 'Overview.confirmRestart', 'Home.bulk.more']);
    expect(question.querySelectorAll('p p, p div, p ul')).toHaveLength(0);
    expect(nesting(warnings)).toEqual([]);
    await click(confirmButton(page));
    await settle();
    expect(server.posts.map(post => post.body.site_ids.length)).toEqual([10]);
    // A row's link while the first chunk is in flight: the question names what is lost; "Leave".
    await click(page.querySelector('#rw-row-105-name'));
    expect(dialog(page).textContent).toContain('Home.bulk.leave');
    // The stand-in of the SDK's link is a plain link: jsdom does not load another document.
    window.addEventListener('click', event => event.preventDefault());
    await click(dialog(page).querySelector('[data-rw-confirm="confirm"]'));
    await answer(server.posts[0], bulkDone(server.posts[0].body));
    await settle();
    // No second chunk: the remaining 13 applications are not processed, and the end says so.
    expect(server.posts).toHaveLength(1);
    expect(toasts.shown.map(toast => [toast.intent, toastText(toast)])).toEqual([['info', 'Home.bulk.cancelled {"done":"10","total":"23"}']]);
    expect(leaveGuard.isDirty()).toBe(false);
});

test('a batch stops when the list goes away by a way the leave guard does not see; the end is said without the list', async () => {
    const rows = manyRunning(23);
    const { page, server, toasts } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    await click(page.querySelector('[data-rw-action="select-all"]'));
    await click(bulkButton(page, 'restart'));
    await click(confirmButton(page));
    await settle();
    expect(server.posts).toHaveLength(1);
    // The panel's own navigation, or anything else that unmounts the page.
    await act(async () => root.unmount());
    await answer(server.posts[0], bulkDone(server.posts[0].body));
    await settle();
    await wait(50);
    expect(server.posts).toHaveLength(1);
    // The page's live region went with the page: the toast speaks for itself (no role taken away).
    const ending = toasts.shown[toasts.shown.length - 1];
    expect([ending.intent, toastText(ending), 'role' in ending]).toEqual(['info', 'Home.bulk.cancelled {"done":"10","total":"23"}', false]);
    root = createRoot(document.getElementById('root'));
});

test('Build & restart of a row asks with its own verb; the header checkbox is Runway\'s', async () => {
    const { page, server } = await overviewPage({ overview: () => success({ apps, server: { os: 'Ubuntu', build_deps: { gcc: true, 'libssl-dev': false } }, errors: [] }) });
    await click(page.querySelector('tr[data-row="1"] [role="menuitem"][data-rw-action="deploy"]'));
    expect(dialog(page).textContent).toContain('Confirm.deploy.title');
    expect(dialog(page).textContent).not.toContain('Confirm.restart.title');
    expect(dialog(page).textContent).toContain('Confirm.restart.body');
    expect(confirmButton(page).textContent).toBe('Domain.actions.deploy');
    await click(confirmButton(page));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/control', { site_id: 1, op: 'deploy' }]]);
    // The header checkbox selects the rows the page shows: "Select all on this page" (not the library's English
    // "Select all rows", and not the name of the toolbar's "Select all (N)", which selects every page).
    expect(page.querySelector('thead input[type="checkbox"]').getAttribute('aria-label')).toBe('Home.bulk.selectPage');
    // The server facts are cards of the Server page since WP2.3: the home names no package (tests/frontend/serverPage.test.js).
    expect(page.querySelector('[data-rw-server-facts]')).toBeNull();
});


// --- the focus contract of the home (docs/UI-REDESIGN.md section 11.1) --------------------------

/** The focus as a keyboard puts it (a click of the stand-ins does not move it). */
const focusOn = async element => {
    await act(async () => element.focus());
};
/** The texts of a toast's content (React elements: strings, and a Translate as the stand-in renders it with its params). */
const elementTexts = node => {
    if (node === null || node === undefined || typeof node === 'boolean') {
        return [];
    }
    if (typeof node === 'string' || typeof node === 'number') {
        return [String(node)];
    }
    if (Array.isArray(node)) {
        return node.flatMap(elementTexts);
    }
    if (node.props && typeof node.props.content === 'string') {
        return [node.props.params ? `${node.props.content} ${JSON.stringify(node.props.params)}` : node.props.content];
    }
    return node.props ? elementTexts(node.props.children) : [];
};

test('focus: a row\'s Start stays while it runs and keeps the focus; when the answer takes it away, the row\'s name has it', async () => {
    let rows = apps;
    const { page, server } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    const start = page.querySelector('#rw-row-4-start');
    await focusOn(start);
    await click(start);
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/control', { site_id: 4, op: 'start' }]]);
    // While it runs: the same button, with a spinner and aria-disabled, and the focus; pressed again it sends nothing.
    expect(page.querySelector('#rw-row-4-start')).toBe(start);
    expect(start.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(start);
    await click(start);
    expect(server.posts).toHaveLength(1);
    // The row's menu says why its operations cannot be used now; choosing one does nothing.
    const blocked = page.querySelector('tr[data-row="4"] [role="menuitem"][data-rw-action="deploy"]');
    expect(blocked.textContent).toContain('Home.row.busy');
    await click(blocked);
    expect(server.posts).toHaveLength(1);
    // The answer: the application runs, its row has Restart instead of Start, and the focus is on its name.
    rows = apps.map(row => (row.domainId === 4 ? { ...row, state: 'running', stopped: false } : row));
    await answer(server.posts[0], success({ message: 'Started.' }));
    await settle();
    expect(page.querySelector('#rw-row-4-start')).toBeNull();
    expect(document.activeElement).toBe(page.querySelector('#rw-row-4-name'));
});

test('focus: the question of a row\'s Restart gives the focus back to the button, or to the row\'s name when the answer took the button away', async () => {
    let rows = apps;
    const { page, server } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    const restart = page.querySelector('#rw-row-6-restart');
    await focusOn(restart);
    await click(restart);
    // The library puts the focus into the dialog; Cancel closes it and the focus is back on the button.
    await focusOn(dialog(page).querySelector('[data-rw-confirm="cancel"]'));
    await click(dialog(page).querySelector('[data-rw-confirm="cancel"]'));
    await settle();
    expect(dialog(page)).toBeNull();
    expect(document.activeElement).toBe(restart);
    // Restart: the application is starting again, which has no next step; its name takes the focus.
    await click(restart);
    await focusOn(confirmButton(page));
    await click(confirmButton(page));
    rows = apps.map(row => (row.domainId === 6 ? { ...row, state: 'starting' } : row));
    await answer(server.posts[0], success({ message: 'Restarted.' }));
    await settle();
    expect(dialog(page)).toBeNull();
    expect(page.querySelector('#rw-row-6-restart')).toBeNull();
    expect(document.activeElement).toBe(page.querySelector('#rw-row-6-name'));
});

test('focus: a confirmed bulk action puts it on "Cancel the rest", which keeps it when pressed; after the batch the bulk operations have it', async () => {
    const rows = manyRunning(23);
    const { page, server } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    await click(page.querySelector('[data-rw-action="select-all"]'));
    await focusOn(bulkButton(page, 'restart'));
    await click(bulkButton(page, 'restart'));
    await focusOn(confirmButton(page));
    await click(confirmButton(page));
    await settle();
    // The question and the button that opened it are gone (the toolbar shows the progress).
    const cancel = page.querySelector('[data-rw-action="bulk-cancel"]');
    expect(bulkButton(page, 'restart')).toBeNull();
    expect(document.activeElement).toBe(cancel);
    // Pressed, it stays where it is (a spinner, aria-disabled) and keeps the focus.
    await click(cancel);
    expect(page.querySelector('[data-rw-action="bulk-cancel"]')).toBe(cancel);
    expect(cancel.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(cancel);
    await answer(server.posts[0], bulkDone(server.posts[0].body));
    await settle();
    // Stopped after the first chunk: the 13 it did not reach stay selected, and the first bulk operation has the focus.
    expect(server.posts).toHaveLength(1);
    expect(page.querySelector('[data-rw-selected]').getAttribute('data-rw-selected')).toBe('13');
    expect(document.activeElement).toBe(bulkButton(page, 'start'));
    // Go on with them: everything done, nothing stays selected, and "Select all (N)" has the focus.
    await click(bulkButton(page, 'start'));
    await focusOn(confirmButton(page));
    await click(confirmButton(page));
    await settle();
    expect(server.posts[1].body.site_ids).toEqual(rows.slice(10, 20).map(row => row.domainId));
    expect(document.activeElement).toBe(page.querySelector('[data-rw-action="bulk-cancel"]'));
    await answer(server.posts[1], bulkDone(server.posts[1].body));
    await settle();
    await answer(server.posts[2], bulkDone(server.posts[2].body));
    await settle();
    expect(page.querySelector('[data-rw-selected]')).toBeNull();
    expect(document.activeElement).toBe(page.querySelector('[data-rw-action="select-all"]'));
});

test('focus: "Hide shortcuts" hands it to the toolbar\'s "Add application", else to the content area', async () => {
    const { page } = await overviewPage();
    const hide = page.querySelector('[data-rw-action="hide-shortcuts"]');
    await focusOn(hide);
    await click(hide);
    await settle();
    expect(page.querySelector('[data-rw-shortcuts]')).toBeNull();
    expect(document.activeElement).toBe(page.querySelector('[data-rw-toolbar] [data-rw-action="add-application"]'));
});

test('focus: controls that go with their own action hand it on: "Start again" to the row\'s name, "Select all (N)" to the bulk operations, the Refresh of "The list has changed." to the toolbar\'s', async () => {
    let rows = apps;
    const { page, server } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    // "Start again" of the attention queue: the line goes once the worker runs again.
    const again = page.querySelector('[data-rw-attention-row="5"] [data-rw-action="start"]');
    await focusOn(again);
    await click(again);
    rows = apps.map(row => (row.domainId === 5 ? { ...row, state: 'running', result: null } : row));
    await answer(server.posts[0], success({ message: 'Started.' }));
    await settle();
    expect(page.querySelector('[data-rw-attention-row="5"]')).toBeNull();
    expect(document.activeElement).toBe(page.querySelector('#rw-row-5-name'));
    // "Select all (N)" is not offered once everything is selected.
    const all = page.querySelector('[data-rw-action="select-all"]');
    await focusOn(all);
    await click(all);
    expect(page.querySelector('[data-rw-action="select-all"]')).toBeNull();
    expect(document.activeElement).toBe(bulkButton(page, 'start'));
    await click(page.querySelector('[data-rw-action="clear-selection"]'));
    // "The list has changed." goes with its Refresh.
    expect(page.querySelector('[data-rw-changed]')).not.toBeNull();
    const changed = page.querySelector('[data-rw-action="refresh-changed"]');
    await focusOn(changed);
    await click(changed);
    await settle();
    expect(page.querySelector('[data-rw-changed]')).toBeNull();
    expect(document.activeElement).toBe(page.querySelector('[data-rw-toolbar] [data-rw-action="refresh"]'));
});

test('"Cancel the rest" after a failure: the end says it was cancelled and what failed of what was processed; what it did not reach stays selected', async () => {
    const rows = manyRunning(1005);
    const { page, server, toasts } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    await click(page.querySelector('[data-rw-action="select-all"]'));
    await click(bulkButton(page, 'restart'));
    // The numbers are the panel language's (lib/fmt.js), in the question as in the toasts.
    expect(dialog(page).textContent).toContain('Home.bulk.more');
    await click(confirmButton(page));
    await settle();
    const ids = server.posts[0].body.site_ids;
    expect(ids).toHaveLength(10);
    await click(page.querySelector('[data-rw-action="bulk-cancel"]'));
    await answer(server.posts[0], success({
        op: 'restart', succeeded: 9, failed: 1,
        results: ids.map((id, index) => (index === 0 ? { site_id: id, ok: false, error: 'The unit failed.', code: 'unit_failed' } : { site_id: id, ok: true })),
    }));
    await settle();
    expect(server.posts).toHaveLength(1);
    // One toast: cancelled first, then the failures of the 10 that were processed, with "Show failed (1)"; it stays.
    expect(toasts.shown).toHaveLength(1);
    const ending = toasts.shown[0];
    expect([ending.intent, ending.autoClosable]).toEqual(['warning', false]);
    expect(elementTexts(ending.message)).toEqual([
        'Home.bulk.cancelled {"done":"10","total":"1,005"}',
        'Home.bulk.partial {"failed":"1","total":"10"}',
        'Home.bulk.failed {"count":"1"}',
    ]);
    // The failed row keeps its error; it and the 995 the batch did not reach stay selected, so "Restart" goes on with them.
    expect(page.querySelector(`tr[data-row="${ids[0]}"] [data-rw-row-error]`).textContent).toBe('The unit failed.');
    expect(page.querySelector('[data-rw-selected]').getAttribute('data-rw-selected')).toBe('996');
});

test('while a batch runs: the progress is said, the checkboxes are locked with the reason, and the rows of the chunk in flight cannot be acted on', async () => {
    const rows = manyRunning(23);
    const { page, server, toasts } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    await click(page.querySelector('[data-rw-action="select-all"]'));
    await click(bulkButton(page, 'restart'));
    await click(confirmButton(page));
    await settle();
    await answer(server.posts[0], bulkDone(server.posts[0].body));
    await settle();
    // "Done: 10 of 23" is in the toolbar and said by the live region.
    expect(page.querySelector('[data-rw-progress]').textContent).toBe('Ui.doneOf');
    expect(live(page).textContent).toBe('Ui.doneOf {"done":"10","total":"23"}');
    // The second chunk is in flight: its rows' Restart has a spinner and does nothing, their menu says why.
    expect(server.posts[1].body.site_ids).toEqual(rows.slice(10, 20).map(row => row.domainId));
    const busyRestart = page.querySelector('#rw-row-110-restart');
    expect(busyRestart.getAttribute('aria-disabled')).toBe('true');
    await click(busyRestart);
    expect(dialog(page)).toBeNull();
    const item = page.querySelector('tr[data-row="110"] [role="menuitem"][data-rw-action="restart"]');
    expect(item.textContent).toContain('Home.row.busy');
    await click(item);
    expect(dialog(page)).toBeNull();
    expect(server.posts).toHaveLength(2);
    // A row that is not in flight keeps its checkbox, locked: marked, described by the reason that the toolbar shows; a click leaves it.
    const reason = page.querySelector('[data-rw-bulk] [data-rw-locked]');
    expect(reason.textContent).toBe('Home.bulk.locked');
    const box = rowBox(page, 100);
    expect([box.getAttribute('aria-disabled'), box.getAttribute('aria-describedby'), box.disabled]).toEqual(['true', reason.id, false]);
    expect(page.querySelector('thead input[type="checkbox"]').getAttribute('aria-disabled')).toBe('true');
    await click(box);
    expect(box.checked).toBe(true);
    await answer(server.posts[1], bulkDone(server.posts[1].body));
    await settle();
    await answer(server.posts[2], bulkDone(server.posts[2].body));
    await settle();
    // The end is its toast; the checkboxes are free again.
    expect(toasts.shown.map(toast => [toast.intent, toastText(toast)])).toEqual([['success', 'Ui.doneOf {"done":"23","total":"23"}']]);
    expect(rowBox(page, 100).getAttribute('aria-disabled')).toBeNull();
});

test('View options close with Esc, the focus back on their button, and with a click outside', async () => {
    const { page } = await overviewPage();
    const button = page.querySelector('[data-rw-action="view-options"]');
    await click(button);
    const radio = page.querySelector('[data-rw-option="view-simple"]');
    await focusOn(radio);
    await act(async () => radio.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(page.querySelector('[data-rw-options]')).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
    await click(button);
    expect(page.querySelector('[data-rw-options]')).not.toBeNull();
    // A click inside keeps it open; one outside closes it.
    await act(async () => page.querySelector('[data-rw-options]').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })));
    expect(page.querySelector('[data-rw-options]')).not.toBeNull();
    await act(async () => page.querySelector('tbody').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })));
    expect(page.querySelector('[data-rw-options]')).toBeNull();
});

test('the list area is a section with a heading; a refresh that fails keeps the rows and says in the footer that the list may be out of date', async () => {
    let overview = () => success({ apps, server: null, errors: [] });
    const { page } = await overviewPage({ overview: () => overview() });
    const area = page.querySelector('[data-rw-list]').closest('section');
    expect(area.querySelector('h2').textContent).toBe('Nav.applications');
    expect(page.querySelector('[data-rw-stale]')).toBeNull();
    overview = () => failure('The helper did not answer.');
    await click(page.querySelector('[data-rw-action="refresh"]'));
    await settle();
    expect(rowIds(page)).toEqual([5, 4, 1, 6]);
    expect(page.querySelector('[data-rw-stale]').textContent).toBe('Home.stale');
});

test('an administrator\'s "Add application" at the limit names neither one subscription nor a number', async () => {
    const full = { ...apps[4], appLimit: { max: 1, used: 1 } };
    const { page } = await overviewPage({ overview: () => success({ apps: [apps[0], apps[1], full], server: null, errors: [] }) });
    const add = page.querySelector('[data-rw-shortcut="add"]');
    expect(add.querySelector('[data-rw-action="add-application"]').disabled).toBe(true);
    expect(add.textContent).toContain('Home.add.limitAll');
});


// --- the parts of the home ----------------------------------------------------------------------

test('500 rows: the filters count the three buckets and they add up to "All"; one page of 25 rows is rendered', async () => {
    const { page } = await overviewPage({ overview: () => success(manyApps(500)) });
    // Two domains of every twenty have no application (tests/frontend/fixtures/manyApps.js).
    const all = filterCount(page, 'all');
    expect(all).toBe(450);
    expect(filterCount(page, 'running') + filterCount(page, 'stopped') + filterCount(page, 'attention')).toBe(all);
    expect(filterCount(page, 'notsetup')).toBe(50);
    expect(rowIds(page)).toHaveLength(25);
    // "Applications: N" of the footer counts the rows of the list over every page.
    expect(page.querySelector('[data-rw-footer] [data-rw-count]').getAttribute('data-rw-count')).toBe('450');
    // Each bucket shows as many rows as its count says (the first page holds 25 of them), and the
    // footer counts the bucket, not every application.
    await click(page.querySelector('[data-rw-action="view-options"]'));
    for (const bucket of ['running', 'stopped', 'attention']) {
        await click(page.querySelector(`[data-rw-filter="${bucket}"]`));
        expect(window.location.search).toBe(`?state=${bucket}`);
        expect(page.querySelector('[data-rw-footer]').textContent).toContain('Home.count.applications');
        expect(page.querySelector('[data-rw-footer] [data-rw-count]').getAttribute('data-rw-count')).toBe(String(filterCount(page, bucket)));
        expect(rowIds(page).length).toBe(Math.min(25, filterCount(page, bucket)));
    }
    // The domains without an application are no applications: their filter counts them, the footer does not.
    await click(page.querySelector('[data-rw-filter="notsetup"]'));
    expect(page.querySelector('[data-rw-footer] [data-rw-count]')).toBeNull();
    // A page change is an entry of the history; the per-page choice is the account's.
    await click(page.querySelector('[data-rw-filter="all"]'));
    expect(page.querySelector('[data-pagination]')).not.toBeNull();
});

test('a poll changes the cells and not the order; "The list has changed." until Refresh sorts again', async () => {
    let rows = apps;
    const { page, server } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    expect(rowIds(page)).toEqual([5, 4, 1, 6]);
    expect(page.querySelector('[data-rw-changed]')).toBeNull();
    // shop.example fails; gotest.local runs again: a fresh sort would move both.
    rows = apps.map(row => (row.domainId === 6 ? { ...row, state: 'failed', result: 'oom-kill' } : (row.domainId === 4 ? { ...row, state: 'running', stopped: false } : row)));
    // The answer of a row's action reads the list again the way a poll does (no sort).
    await click(page.querySelector('tr[data-row="4"] [data-rw-action="start"]'));
    await answer(server.posts[0], success({ message: 'Started.' }));
    await settle();
    expect(rowIds(page)).toEqual([5, 4, 1, 6]);
    // The cells follow: shop.example's badge says failed, with its cause.
    expect(page.querySelector('tr[data-row="6"]').textContent).toContain('Overview.state.failed');
    expect(page.querySelector('tr[data-row="6"]').textContent).toContain('State.cause.oom');
    expect(page.querySelector('[data-rw-changed]')).not.toBeNull();
    await click(page.querySelector('[data-rw-action="refresh-changed"]'));
    await settle();
    expect(rowIds(page)).toEqual([6, 5, 4, 1]);
    expect(page.querySelector('[data-rw-changed]')).toBeNull();
});

test('an application whose additional process is down needs attention, with its reason and the log of that process', async () => {
    const rows = [...apps.slice(0, 4), { ...apps[3], domainId: 8, domain: 'queue.example', processesFailed: { count: 1, names: ['queue'] } }];
    const { page } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    expect(filterCount(page, 'attention')).toBe(2);
    expect(page.querySelector('tr[data-row="8"]').textContent).toContain('State.cause.processes');
    // The attention queue names it with its cause and opens the log of the process.
    const line = page.querySelector('[data-rw-attention-row="8"]');
    expect(line.textContent).toContain('State.cause.processes');
    // Simple mode (the account's default) opens the log in its drawer on the application page (stage "simple").
    expect(line.querySelector('[data-rw-action="logs"]').getAttribute('href')).toBe('/domain?site_id=8&task=logs&process=queue');
    // The failed worker: its log and "Start again".
    const worker = page.querySelector('[data-rw-attention-row="5"]');
    expect(worker.textContent).toContain('State.cause.exitCode');
    expect(worker.querySelector('[data-rw-action="start"]').textContent).toBe('App.action.startAgain');
    await click(page.querySelector('[data-rw-filter="attention"]'));
    expect(rowIds(page)).toEqual([8, 5]);
});

test('row checkboxes, buttons and menus are named with their domain', async () => {
    const { page } = await overviewPage();
    for (const id of [1, 4, 5, 6]) {
        const name = page.querySelector(`#rw-row-${id}-name`);
        expect(name.closest('tr').getAttribute('data-row')).toBe(String(id));
        expect(page.querySelector(`#rw-row-${id}-select`).getAttribute('aria-label')).toBe(`Overview.selectRow {"domain":"\u2068${name.textContent}\u2069"}`);
        const menu = page.querySelector(`#rw-row-${id}-menu`);
        expect([menu.getAttribute('aria-label'), menu.getAttribute('aria-labelledby')]).toEqual(['Ui.more', `rw-row-${id}-menu rw-row-${id}-name`]);
    }
    expect(page.querySelector('#rw-row-1-logs').getAttribute('aria-labelledby')).toBe('rw-row-1-logs rw-row-1-name');
    expect(page.querySelector('#rw-row-4-start').getAttribute('aria-labelledby')).toBe('rw-row-4-start rw-row-4-name');
    // The menu of a running application, in its order.
    const items = Array.from(page.querySelector('tr[data-row="1"]').querySelectorAll('[role="menuitem"]')).map(item => item.getAttribute('data-rw-action'));
    expect(items).toEqual(['open', 'open-site', 'logs', 'deploy', 'restart', 'stop']);
});

test('the list holds its rows while a row menu is open and follows the latest answer when it closes', async () => {
    let rows = apps;
    const { page, server } = await overviewPage({ overview: () => success({ apps: rows, server: null, errors: [] }) });
    const menu = page.querySelector('#rw-row-6-menu');
    // The library marks the button of an open menu.
    menu.setAttribute('aria-expanded', 'true');
    rows = apps.map(row => (row.domainId === 6 ? { ...row, state: 'stopped', stopped: true } : row));
    await click(page.querySelector('tr[data-row="4"] [data-rw-action="start"]'));
    await answer(server.posts[0], success({ message: 'Started.' }));
    await settle();
    expect(page.querySelector('tr[data-row="6"]').textContent).toContain('Overview.state.running');
    menu.setAttribute('aria-expanded', 'false');
    await wait(HOME_HOLD_CHECK_MS + 100);
    expect(page.querySelector('tr[data-row="6"]').textContent).toContain('Overview.state.stopped');
});

test('the query is in the address and a bare /overview of the same page session restores it', async () => {
    const context = { ...adminContext, userKey: 'k1' };
    const { page } = await overviewPage({}, context);
    await search(page, 'shop');
    expect(window.location.search).toBe('?q=shop');
    expect(rowIds(page)).toEqual([6]);
    expect(JSON.parse(window.sessionStorage.getItem('runway.k1.list'))).toEqual({ q: 'shop' });
    await act(async () => root.unmount());
    // The breadcrumb leads to a bare /overview: the query comes back.
    window.history.replaceState(null, '', `${BASENAME}/overview`);
    root = createRoot(document.getElementById('root'));
    const again = await render(Overview, { baseUrl: BASE_URL, statusMessages: toaster() });
    await settle();
    expect(window.location.search).toBe('?q=shop');
    expect(rowIds(again)).toEqual([6]);
    // "Clear filters" forgets it.
    await search(again, 'nothing-matches');
    await click(again.querySelector('[data-rw-action="clear-filters"]'));
    expect(window.location.search).toBe('');
    expect(window.sessionStorage.getItem('runway.k1.list')).toBeNull();
});

/** The home of an administrator whose first-run list is open (the factory limits), with this answer of api/update. */
const setupOpenHome = update => overviewPage({
    update: () => success({ installed: '1.6.0-1', checkedAt: '2026-12-01T10:00:00Z', ...update }),
    toolchains: () => success(demo.admin.toolchains),
    settings: () => success(demo.admin.settings),
    overview: () => success({ apps, server: { os: 'Ubuntu', build_deps: { gcc: true } }, errors: [] }),
});
const unmarked = node => node.textContent.replace(/[\u2068\u2069]/g, '');
const serverLines = page => Array.from(page.querySelectorAll('[data-rw-shortcut="server"] .rw-task-card__lines > *')).map(unmarked);

test('the Server shortcut with the first-run list open: an available update is its badge, the count its last line (review of WP2.3)', async () => {
    const { page } = await setupOpenHome({ available: true, latest: { full: '1.7.0-1' } });
    expect(unmarked(page.querySelector('[data-rw-shortcut="server"]'))).toContain('Overview.updateFound');
    expect(serverLines(page)).toEqual(['Home.server.setup']);
});

test('the Server shortcut with the first-run list open: a failed update is its badge, the count its last line (review of WP2.3)', async () => {
    const { page } = await setupOpenHome({ available: false, latest: { full: '1.7.0-1' }, lastFailedVersion: '1.7.0-1' });
    expect(unmarked(page.querySelector('[data-rw-shortcut="server"]'))).toContain('Home.server.updateFailed');
    expect(serverLines(page)).toEqual(['Home.server.setup']);
});

test('the shortcuts: "Add application" opens the wizard, a row\'s "Set up" with its domain; hidden, the toolbar has it', async () => {
    const { page } = await overviewPage({ update: () => success({ installed: '1.6.0-1', available: false, latest: { full: '1.6.0-1' }, checkedAt: '2026-12-01T10:00:00Z' }),
        toolchains: () => success(demo.admin.toolchains), settings: () => success(demo.admin.settings),
        overview: () => success({ apps, server: { os: 'Ubuntu', build_deps: { gcc: true } }, errors: [] }) });
    const shortcuts = Array.from(page.querySelectorAll('[data-rw-shortcut]')).map(node => node.getAttribute('data-rw-shortcut'));
    expect(shortcuts).toEqual(['add', 'attention', 'runtime', 'server']);
    // "More shortcuts" (below 768 px) says what it reveals and stays where it is when it is pressed.
    const more = page.querySelector('[data-rw-action="more-shortcuts"]');
    expect(more.getAttribute('aria-controls')).toBe('rw-shortcut-runtime rw-shortcut-server');
    expect(more.getAttribute('aria-controls').split(' ').map(id => page.querySelector(`#${id}`).getAttribute('data-rw-shortcut'))).toEqual(['runtime', 'server']);
    // Below 768 px the stylesheet hides the extra ones by a class of their list items, until a class of the row
    // says it is expanded (no :has(), which older browsers lack).
    expect(Array.from(page.querySelectorAll('.rw-card-grid__item--extra [data-rw-shortcut]')).map(node => node.getAttribute('data-rw-shortcut'))).toEqual(['runtime', 'server']);
    expect(page.querySelector('[data-rw-shortcuts]').classList.contains('rw-home-shortcuts--expanded')).toBe(false);
    await click(more);
    expect(page.querySelector('[data-rw-action="more-shortcuts"]')).toBe(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(page.querySelector('[data-rw-shortcuts]').classList.contains('rw-home-shortcuts--expanded')).toBe(true);
    await click(more);
    expect(more.getAttribute('aria-expanded')).toBe('false');
    // One application needs attention: "Open" leads to it.
    expect(page.querySelector('[data-rw-shortcut="attention"] [data-rw-action="open-attention"]')).not.toBeNull();
    // The first-run list of the Server page is open (the factory limits: no profile chosen yet), so the
    // Server shortcut counts it; the server's own state comes back once the account ends the list.
    expect(page.querySelector('[data-rw-shortcut="server"]').textContent).toContain('Home.server.setup');
    expect(page.querySelector('[data-rw-shortcut="runtime"]').textContent).toContain('Home.runtime.ready');
    await click(page.querySelector('[data-rw-shortcut="add"] [data-rw-action="add-application"]'));
    // WP4.1: the wizard (until then the shortcut filtered the list to the domains without an application).
    expect(`${window.location.pathname}${window.location.search}`).toBe(`${BASENAME}/add`);
    await act(async () => navigate('/overview?state=notsetup'));
    await settle();
    expect(rowIds(page)).toEqual([7]);
    // A row's "Set up" opens the wizard with its domain, not the page's "Not set up" first.
    expect(page.querySelector('tr[data-row="7"] [data-rw-action="set-up"]').getAttribute('href')).toBe('/add?site_id=7');
    // Domains without an application are no bulk target.
    expect(page.querySelector('[data-rw-bulk]')).toBeNull();
    await click(page.querySelector('[data-rw-action="hide-shortcuts"]'));
    expect(page.querySelector('[data-rw-shortcuts]')).toBeNull();
    expect(page.querySelector('[data-rw-toolbar] [data-rw-action="add-application"]')).not.toBeNull();
    // View options bring them back.
    await click(page.querySelector('[data-rw-action="view-options"]'));
    await click(Array.from(page.querySelectorAll('[data-rw-options] label')).find(label => label.textContent === 'Ui.options.shortcuts').querySelector('input'));
    expect(page.querySelector('[data-rw-shortcuts]')).not.toBeNull();
    // "Show the server setup" (administrators): unticked, the list is ended for the account and the
    // shortcut shows the server's state; ticked again, the list counts again.
    const setupOption = () => Array.from(page.querySelectorAll('[data-rw-options] label')).find(label => label.textContent === 'Ui.options.serverSetup').querySelector('input');
    expect(setupOption().checked).toBe(true);
    await click(setupOption());
    await settle();
    expect(page.querySelector('[data-rw-shortcut="server"]').textContent).toContain('Home.server.ok');
    await click(setupOption());
    await settle();
    expect(page.querySelector('[data-rw-shortcut="server"]').textContent).toContain('Home.server.setup');
});

test('a customer with one domain sees that row with its next step: no shortcuts, no filters, no bulk actions', async () => {
    const one = [apps[0]];
    const { page, server } = await overviewPage({ overview: () => success({ apps: one, server: null, errors: [] }) }, { ...adminContext, isAdmin: false });
    expect(rowIds(page)).toEqual([1]);
    expect(page.querySelector('[data-rw-shortcuts]')).toBeNull();
    expect(page.querySelector('[data-rw-toolbar]')).toBeNull();
    expect(page.querySelector('tbody input[type="checkbox"]')).toBeNull();
    expect(page.querySelector('[data-rw-runway-nav]')).toBeNull();
    // The one row is the page: no heading over it.
    expect(page.querySelector('h2')).toBeNull();
    // A customer never asks for administrator data.
    expect(server.requests.filter(path => /^(toolchains|metrics|update|job)/.test(path))).toEqual([]);
    expect(server.requests.filter(path => path.indexOf('server_only') !== -1)).toEqual([]);
});

test('a server without applications shows the first-run steps of the role', async () => {
    const { page } = await overviewPage({ overview: () => success({ apps: [apps[4]], server: null, errors: [] }), toolchains: () => success(demo.admin.toolchains) });
    expect(Array.from(page.querySelectorAll('[data-rw-step]')).map(node => node.getAttribute('data-rw-step'))).toEqual(['runtime', 'add', 'open']);
    // A runtime is ready: the first step is done.
    expect(page.querySelector('[data-rw-step="runtime"]').textContent).toContain('Ui.completed');
    expect(page.querySelector('tbody')).toBeNull();
    await click(page.querySelector('[data-rw-step="add"] [data-rw-action="add-application"]'));
    // The first-run card "Add an application" opens the wizard (WP4.1).
    expect(`${window.location.pathname}${window.location.search}`).toBe(`${BASENAME}/add`);
    await act(async () => root.unmount());
    open('/overview');
    resetJobMemory();
    const customer = await overviewPage({ overview: () => success({ apps: [apps[4]], server: null, errors: [] }) }, { ...adminContext, isAdmin: false });
    expect(Array.from(customer.page.querySelectorAll('[data-rw-step]')).map(node => node.getAttribute('data-rw-step'))).toEqual(['add', 'upload', 'open']);
    expect(customer.page.textContent).toContain('Overview.emptyStep1Customer');
});

test('the application limit of the subscription disables "Add application" with the reason as text', async () => {
    const full = { ...apps[4], appLimit: { max: 1, used: 1 } };
    const { page } = await overviewPage({ overview: () => success({ apps: [apps[0], full], server: null, errors: [] }) }, { ...adminContext, isAdmin: false });
    const add = page.querySelector('[data-rw-shortcut="add"] [data-rw-action="add-application"]');
    expect(add.disabled).toBe(true);
    expect(page.querySelector('[data-rw-shortcut="add"]').textContent).toContain('Home.add.limit');
    // Without the shortcuts the toolbar has "Add application": disabled with the same reason, as text.
    // "Hide shortcuts" went with them: a disabled button cannot take the focus, the content area does.
    await focusOn(page.querySelector('[data-rw-action="hide-shortcuts"]'));
    await click(page.querySelector('[data-rw-action="hide-shortcuts"]'));
    await settle();
    expect(document.activeElement).toBe(page.querySelector('[data-rw-focus-anchor]'));
    const toolbarAdd = page.querySelector('[data-rw-toolbar] [data-rw-action="add-application"]');
    expect(toolbarAdd.disabled).toBe(true);
    expect(toolbarAdd.parentElement.querySelector('.rw-reason').textContent).toBe('Home.add.limit');
    await click(toolbarAdd);
    expect(window.location.search).toBe('');
});

test('the polls of the home: the list without the server facts, the facts on their own and not for a customer', async () => {
    const { server } = await overviewPage();
    expect(server.requests.filter(path => path.indexOf('overview') === 0)).toEqual(['overview?server=0', 'overview?server_only=1']);
    expect(server.requests).toContain('toolchains?available=0');
});
