// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { demo } from './fixtures';
import { sdkMock } from './sdk-mock';
import { BASENAME, historyStep, navigate, withRouter } from './testRouter';

// The administrator's background job (docs/UI-REDESIGN.md sections 2.2, 2.3, 8.1 and 9.5): the
// rules of lib/adminJob.js, the job watcher with a memory that outlives the page, and the three
// pages of RunwayNav on a stand-in of the SDK's router: the indicator follows the job from page to
// page, the drawer is ?job=1 and stays open when the run ends, and the end is one toast.
const toasts = [];
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    withRouter,
    RouterLink: ({ to, children, ...rest }) => createElement('a', {
        ...rest,
        href: BASENAME + to,
        onClick: event => {
            event.preventDefault();
            navigate(to);
        },
    }, children),
    withStatusMessages: Component => props => createElement(Component, {
        statusMessages: { add: toast => { toasts.push(toast); return `toast-${toasts.length}`; }, remove: () => null },
        ...props,
    }),
}));
const {
    adminJobMemory, adminJobPhase, adminRole, createJobMemory, expectJob, hasEnded, jobIndicator, jobKey, rememberJob, resetJobMemory, seenJob,
} = await import('../../src/frontend/lib/adminJob');
const { useJobWatcher } = await import('../../src/frontend/lib/useJobWatcher');
const { useAdminJob } = await import('../../src/frontend/lib/useAdminJob');
const { URL_PARAMS } = await import('../../src/frontend/lib/useUrlState');
const { withPage } = await import('../../src/frontend/ui/PageShell');
const { createApi } = await import('../../src/frontend/lib/api');
const { default: Overview } = await import('../../src/frontend/Overview');
const { default: Settings } = await import('../../src/frontend/Server');
const { default: Toolchains } = await import('../../src/frontend/Toolchains');

const BASE_URL = '/modules/runway/index.php';
const original = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT };
let dom;
let root;
let requests;

const open = path => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: `http://localhost${BASENAME}${path}` });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    root = createRoot(document.getElementById('root'));
};

beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    resetJobMemory();
    toasts.length = 0;
    requests = [];
    open('/toolchains');
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
});

const success = data => ({ status: 'success', data });
/**
 * Stubs fetch() for the API client: `gets` {path: () => data}, the data or a promise of it (a
 * request that is still on its way); every request is recorded as "path?query".
 */
const serve = gets => {
    globalThis.fetch = (url, init) => {
        const path = url.slice(url.indexOf('/api/') + 5);
        requests.push(`${init.method} ${path}`);
        const name = path.replace(/\?.*$/, '');
        const reply = json => ({ status: 200, text: () => Promise.resolve(JSON.stringify(json)) });
        if (init.method === 'POST') {
            const post = gets[`POST ${name}`];
            return Promise.resolve(post ? post(JSON.parse(init.body)) : null).then(data => reply(success(data)));
        }
        return Promise.resolve(gets[name] ? gets[name]() : null).then(data => reply(success(data)));
    };
};
const render = async (component, props = {}) => {
    await act(async () => root.render(createElement(component, { baseUrl: BASE_URL, ...props })));
    return document.getElementById('root');
};
const settle = async () => {
    for (let round = 0; round < 4; round += 1) {
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    }
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await settle();
};
/** Unmounts the page and opens another one in a new document of the same page session (module memory stays). */
const leaveTo = async path => {
    await act(async () => root.unmount());
    dom.window.close();
    open(path);
};
const jobRequests = () => requests.filter(request => request.indexOf('GET job?') === 0);
const indicator = page => page.querySelector('[data-rw-job]');
/** The job drawer (a card drawer of the Server page can be open under it). */
const drawer = page => Array.from(page.querySelectorAll('aside')).filter(node => node.querySelector('.rw-progress'))[0] || null;
const search = () => Object.fromEntries(new URLSearchParams(window.location.search));
/** The keys of the toasts (the stand-in of translate() writes "key {params}"). */
const toastTexts = () => toasts.map(toast => (typeof toast.message === 'string' ? toast.message.split(' ')[0] : ''));

const admin = demo.admin;
const Q1 = '2026-12-15T10:00:00+00:00';
const job = (state, extra = {}) => ({
    state, title: 'Install Go 1.27.5', title_key: 'install', title_params: { runtime: 'Go', version: '1.27.5' }, queued_at: Q1,
    started_at: '2026-12-15T10:00:01+00:00', finished_at: state === 'running' || state === 'queued' ? null : '2026-12-15T10:01:00+00:00',
    message: null, log: `log of a ${state} job`, ...extra,
});

// --- the pure rules -----------------------------------------------------------------------------

test('the phases of a job, its key and the indicator: a running run always, an ended one only when this session saw it', () => {
    expect([null, {}, { state: 'none' }, { state: 'queued' }, { state: 'running' }, { state: 'succeeded' }, { state: 'failed' }, { state: 'paused' }]
        .map(adminJobPhase)).toEqual(['none', 'none', 'none', 'queued', 'running', 'succeeded', 'failed', 'unknown']);
    expect([jobKey(null), jobKey({ state: 'queued' }), jobKey(job('running')), jobKey({ state: 'running', started_at: 'S' })]).toEqual([null, null, Q1, 'S']);
    expect(jobIndicator(null)).toBeNull();
    expect(jobIndicator({ state: 'none' }, true)).toBeNull();
    expect(jobIndicator(job('queued'))).toEqual({ phase: 'queued', intent: 'info', progress: true, stateKey: 'Common.job.queued' });
    expect(jobIndicator(job('running'))).toEqual({ phase: 'running', intent: 'info', progress: true, stateKey: 'Common.job.running' });
    expect(jobIndicator(job('succeeded'))).toBeNull();
    expect(jobIndicator(job('succeeded'), true)).toEqual({ phase: 'succeeded', intent: 'success', progress: false, stateKey: 'Common.job.succeeded' });
    expect(jobIndicator(job('failed'), true)).toEqual({ phase: 'failed', intent: 'danger', progress: false, stateKey: 'Common.job.failed' });
    expect(jobIndicator({ state: 'paused' }, true)).toBeNull();
    expect([null, job('running'), job('succeeded'), job('failed'), { state: 'paused' }].map(hasEnded)).toEqual([false, false, true, true, true]);
});

test('the memory sees a run while it is queued or running, and the first run after one this session started', () => {
    const memory = createJobMemory();
    rememberJob(memory, job('succeeded'), 'old log');
    expect([memory.job.state, memory.log, memory.loaded, seenJob(memory, memory.job)]).toEqual(['succeeded', 'old log', true, false]);
    rememberJob(memory, job('running', { queued_at: 'Q2' }), 'new log');
    expect(seenJob(memory, memory.job)).toBe(true);
    // A poll without a log keeps the last one.
    rememberJob(memory, job('succeeded', { queued_at: 'Q2' }));
    expect([memory.log, seenJob(memory, memory.job)]).toEqual(['new log', true]);
    // A run this session started: the placeholder until the first poll counts as seen (the page
    // follows its own run from the first moment), and so does the run the first poll brings, even
    // when it has ended already. Another job without a key is not the placeholder.
    expectJob(memory);
    expect([memory.job, memory.log, seenJob(memory, memory.job), seenJob(memory, { state: 'queued' })]).toEqual([{ state: 'queued' }, '', true, false]);
    rememberJob(memory, job('failed', { queued_at: 'Q3' }), 'fast');
    expect([seenJob(memory, memory.job), memory.expect]).toEqual([true, false]);
    // The next old run that is polled is not taken for a new one.
    rememberJob(memory, job('succeeded', { queued_at: 'Q4' }), '');
    expect(seenJob(memory, memory.job)).toBe(false);
    // Junk is no job.
    rememberJob(memory, 'admin');
    expect(memory.job).toBeNull();
});

// --- useJobWatcher with a memory that outlives the page ------------------------------------------

test('useJobWatcher with a shared memory reports the end of a run once, whichever page is open when it ends', async () => {
    const memory = { subject: null, state: null };
    const finished = [];
    const started = [];
    let setJob = null;
    const Watcher = ({ initial }) => {
        const [current, set] = useState(initial);
        setJob = set;
        useJobWatcher(current, { subject: 'admin', memory, onFinish: value => finished.push(value.state), onStart: value => started.push(value.state) });
        return null;
    };
    const mount = async initial => {
        await act(async () => root.render(createElement(Watcher, { key: Math.random(), initial })));
    };
    // The first page sees the run start.
    await mount({ state: 'succeeded' });
    await act(async () => setJob({ state: 'running' }));
    expect([started, finished]).toEqual([['running'], []]);
    // Another page (a new watcher) with the same run: nothing new.
    await mount({ state: 'running' });
    expect([started, finished]).toEqual([['running'], []]);
    // The run ends while the administrator moves to a third page: that page reports it, once.
    await mount({ state: 'succeeded' });
    expect(finished).toEqual(['succeeded']);
    await mount({ state: 'succeeded' });
    await act(async () => setJob({ state: 'succeeded' }));
    expect(finished).toEqual(['succeeded']);
    // Without a shared memory every watcher starts over: the same run would not be reported (the old behaviour).
    const alone = [];
    const Own = ({ value }) => {
        useJobWatcher(value, { onFinish: () => alone.push('finished') });
        return null;
    };
    await act(async () => root.render(createElement(Own, { key: 'a', value: { state: 'running' } })));
    await act(async () => root.render(createElement(Own, { key: 'b', value: { state: 'succeeded' } })));
    expect(alone).toEqual([]);
});

// --- the hook and the pages ----------------------------------------------------------------------

test('a started run opens the drawer at once, the first poll brings it, and its end is one toast', async () => {
    let answer = job('succeeded', { queued_at: 'OLD' });
    serve({ job: () => answer });
    let hook = null;
    const Harness = withPage(({ baseUrl }) => {
        const [api] = useState(() => createApi(baseUrl, key => key));
        hook = useAdminJob(api, { params: URL_PARAMS.toolchains });
        return null;
    });
    await render(Harness);
    await settle();
    expect([hook.job.state, hook.indicator, hook.open]).toEqual(['succeeded', null, false]);
    expect(jobRequests().pop()).toBe('GET job?job=admin&lines=10');
    // The page started a run: a placeholder, the drawer opens (one entry), the long log is asked for.
    answer = job('running', { queued_at: 'NEW' });
    await act(async () => hook.started());
    await settle();
    expect(window.location.search).toBe('?job=1');
    expect(hook.open).toBe(true);
    expect([hook.job.state, hook.seen, hook.indicator.phase]).toEqual(['running', true, 'running']);
    expect(jobRequests().pop()).toBe('GET job?job=admin&lines=400');
    expect(hook.log).toBe('log of a running job');
    answer = job('succeeded', { queued_at: 'NEW' });
    await act(async () => hook.refresh());
    await settle();
    expect(toastTexts()).toEqual(['Toolchains.jobDone']);
    expect([hook.open, hook.indicator.phase]).toEqual([true, 'succeeded']);
    // Closing goes back the one entry the drawer pushed.
    const back = historyStep();
    await act(async () => hook.closeDrawer());
    await act(async () => back);
    await settle();
    expect(window.location.search).toBe('');
    await act(async () => hook.refresh());
    await settle();
    expect(toasts).toHaveLength(1);
});

test('the indicator follows a run on the three pages, the drawer stays open when it ends, and the end is one toast', async () => {
    let answer = job('running');
    let toolchainLoads = 0;
    serve({
        context: () => admin.context,
        toolchains: () => { toolchainLoads += 1; return admin.toolchains; },
        job: () => answer,
        settings: () => admin.settings,
        overview: () => admin.overview,
        update: () => null,
        metrics: () => null,
    });
    let page = await render(Toolchains);
    await settle();
    expect(indicator(page).getAttribute('data-rw-job')).toBe('running');
    // While the navigation shows the run, the toolbar has no second way to it; the install panel
    // says why it waits and links to the job.
    const views = Array.from(page.querySelectorAll('[data-rw-action="view-job"]'));
    expect(views.map(view => Boolean(view.closest('.rw-cluster')) && view.closest('.rw-cluster').textContent.indexOf('Toolchains.jobBusy') !== -1)).toEqual([true]);
    expect(drawer(page)).toBeNull();
    await click(indicator(page));
    expect(window.location.search).toBe('?job=1');
    expect(drawer(page).textContent).toContain('Nav.jobTitle');
    expect(drawer(page).textContent).toContain('log of a running job');
    expect(jobRequests().pop()).toBe('GET job?job=admin&lines=400');

    // The run ends: one toast, the installed lists are loaded again, the drawer stays open on the result.
    answer = job('succeeded');
    const loads = toolchainLoads;
    await click(page.querySelector('[data-rw-action="refresh"]'));
    expect(toastTexts()).toEqual(['Toolchains.jobDone']);
    expect(toolchainLoads).toBeGreaterThan(loads);
    expect(drawer(page).textContent).toContain('log of a succeeded job');
    expect(indicator(page).getAttribute('data-rw-job')).toBe('succeeded');
    await click(page.querySelector('[data-rw-action="refresh"]'));
    expect(toasts).toHaveLength(1);

    // Another page of the same session: the result is still in the navigation, and nothing is reported again.
    await leaveTo('/settings');
    page = await render(Settings);
    await settle();
    expect(indicator(page).getAttribute('data-rw-job')).toBe('succeeded');
    expect(page.querySelector('nav [aria-current="page"]').getAttribute('data-rw-nav')).toBe('settings');
    expect(toasts).toHaveLength(1);
});

test('a run that ends while the administrator moves to another page is reported by that page, once', async () => {
    let answer = job('running');
    serve({ context: () => admin.context, toolchains: () => admin.toolchains, job: () => answer, overview: () => admin.overview, update: () => null, metrics: () => null });
    let page = await render(Toolchains);
    await settle();
    expect(indicator(page).getAttribute('data-rw-job')).toBe('running');
    answer = job('failed', { message: 'go: download failed' });
    await leaveTo('/overview');
    page = await render(Overview);
    await settle();
    expect(toasts.map(toast => [toast.intent, toast.message.split(' ')[0]])).toEqual([['danger', 'Toolchains.jobFailed']]);
    expect(toasts[0].message).toContain('go: download failed');
    expect(indicator(page).getAttribute('data-rw-job')).toBe('failed');
    expect(page.querySelector('nav [aria-current="page"]').getAttribute('data-rw-nav')).toBe('overview');
    // The drawer of the home (?job=1 on /overview as well) says that the job failed and shows its message.
    await click(indicator(page));
    expect(window.location.search).toBe('?job=1');
    expect(drawer(page).textContent).toContain('Nav.jobFailed');
    expect(drawer(page).textContent).toContain('go: download failed');
});

test('a run that ended before this session is reached through "View job" on Toolchains and ?job=1; without any run the drawer says so', async () => {
    let answer = job('succeeded');
    serve({ context: () => admin.context, toolchains: () => admin.toolchains, job: () => answer, settings: () => admin.settings });
    let page = await render(Toolchains);
    await settle();
    expect(indicator(page)).toBeNull();
    expect(toasts).toHaveLength(0);
    const view = page.querySelector('[data-rw-action="view-job"]');
    expect(view.textContent).toBe('Nav.jobOpen');
    await click(view);
    expect(window.location.search).toBe('?job=1');
    expect(drawer(page).textContent).toContain('log of a succeeded job');

    // A deep link to the drawer of the Server page on a server where no run ever happened.
    answer = { state: 'none', log: '' };
    resetJobMemory();
    await leaveTo('/settings?job=1');
    page = await render(Settings);
    await settle();
    expect(indicator(page)).toBeNull();
    expect(drawer(page).textContent).toContain('Nav.noJob');
});

test('a customer has no navigation and asks for no job', async () => {
    serve({ context: () => admin.context && { ...demo.customer.context, isAdmin: false }, overview: () => demo.customer.overview, job: () => job('running') });
    open('/overview');
    const page = await render(Overview);
    await settle();
    expect(page.querySelector('nav')).toBeNull();
    expect(page.querySelector('[data-rw-nav]')).toBeNull();
    expect(jobRequests()).toEqual([]);
    expect(adminJobMemory.job).toBeNull();
});

// --- the focus when the drawer closes (docs/UI-REDESIGN.md section 11.1) ------------------------

/** What the library does when its drawer opens (the stand-in of the SDK does not): the focus goes into it. */
const focusInto = async page => {
    await act(async () => drawer(page).querySelector('[data-rw-close]').focus());
};
/** Closes the drawer with its own button, from inside it, and waits for the focus to settle (returnFocus() of ui/focus.js runs on a timer). */
const closeDrawer = async page => {
    await focusInto(page);
    await click(drawer(page).querySelector('[data-rw-close]'));
    await settle();
};
const anchorOf = page => page.querySelector('[data-rw-focus-anchor]');
const BUILD_DEPS = { title: 'Install build dependencies', title_key: 'build_deps', title_params: {} };

test('a run started from the build tools card opens the job drawer without a second message; closing it puts the focus on the indicator, not on the waiting button', async () => {
    let answer = job('succeeded', { ...BUILD_DEPS, queued_at: 'OLD' });
    serve({
        context: () => admin.context,
        settings: () => admin.settings,
        overview: () => admin.serverOnly,
        update: () => admin.update,
        toolchains: () => ({ ...admin.toolchains, buildDeps: { ...admin.toolchains.buildDeps, cmake: false } }),
        job: () => answer,
        'POST build-deps': () => ({ job: 'admin', message: 'The job was started.' }),
    });
    await leaveTo('/settings?card=build-tools');
    const page = await render(Settings);
    await settle();
    const start = page.querySelector('[data-rw-action="build-deps"]');
    expect(start.disabled).toBe(false);
    start.focus();
    await click(start);
    // The question lists what is missing.
    expect(Array.from(page.querySelectorAll('[role="dialog"] [data-rw-names] li')).map(node => node.textContent)).toEqual(['cmake']);
    answer = job('running', { ...BUILD_DEPS, queued_at: 'NEW' });
    await click(page.querySelector('[role="dialog"] [data-rw-confirm="confirm"]'));
    expect(requests).toContain('POST build-deps');
    // The job drawer opens over the card's drawer, which stays.
    expect(search()).toEqual({ card: 'build-tools', job: '1' });
    expect(drawer(page).textContent).toContain('log of a running job');
    // The drawer is the answer: no toast says "The job was started." as well.
    expect(toasts).toEqual([]);
    // The button that started the run waits for it: the library cannot give the focus back to it.
    expect(page.querySelector('[data-rw-action="build-deps"]').disabled).toBe(true);
    await closeDrawer(page);
    expect(drawer(page)).toBeNull();
    expect(search()).toEqual({ card: 'build-tools' });
    expect(indicator(page).getAttribute('data-rw-job')).toBe('running');
    expect(document.activeElement).toBe(indicator(page));
});

test('a drawer opened by its address on an older run says when it ran; closing it puts the focus on the page\'s content area', async () => {
    serve({ context: () => admin.context, toolchains: () => admin.toolchains, job: () => job('succeeded') });
    await leaveTo('/toolchains?job=1');
    const page = await render(Toolchains);
    await settle();
    expect(indicator(page)).toBeNull();
    expect(drawer(page).textContent).toContain('log of a succeeded job');
    const times = drawer(page).querySelector('[data-rw-job-times]');
    expect(Array.from(times.querySelectorAll('[data-item-title]')).map(node => node.textContent)).toEqual(['Common.jobStarted', 'Common.jobFinished']);
    expect(Array.from(times.querySelectorAll('time')).map(node => node.getAttribute('datetime'))).toEqual(['2026-12-15T10:00:01.000Z', '2026-12-15T10:01:00.000Z']);
    // "View job" of the toolbar is a touch target (44 px below 768 px).
    expect(page.querySelector('[data-rw-action="view-job"]').className).toContain('rw-target');
    await closeDrawer(page);
    expect(drawer(page)).toBeNull();
    expect(document.activeElement).toBe(anchorOf(page));
});

test('"View job" of the install panel goes with the run\'s end while the drawer is open: closing it puts the focus on the indicator', async () => {
    let answer = job('running');
    serve({ context: () => admin.context, toolchains: () => admin.toolchains, job: () => answer });
    const page = await render(Toolchains);
    await settle();
    const view = Array.from(page.querySelectorAll('[data-rw-action="view-job"]')).filter(node => node.closest('.rw-cluster'))[0];
    expect(view.className).toContain('rw-target');
    view.focus();
    await click(view);
    expect(drawer(page)).not.toBeNull();
    // No times while the run goes: the elapsed time says it.
    expect(drawer(page).querySelector('[data-rw-job-times]')).toBeNull();
    answer = job('succeeded');
    await click(page.querySelector('[data-rw-action="refresh"]'));
    expect(view.isConnected).toBe(false);
    expect(drawer(page).querySelector('[data-rw-job-times]')).not.toBeNull();
    await closeDrawer(page);
    expect(indicator(page).getAttribute('data-rw-job')).toBe('succeeded');
    expect(document.activeElement).toBe(indicator(page));
});

test('a focus that moved elsewhere after the drawer closed is left alone', async () => {
    serve({ context: () => admin.context, toolchains: () => admin.toolchains, job: () => job('running') });
    const page = await render(Toolchains);
    await settle();
    await click(indicator(page));
    await focusInto(page);
    const refresh = page.querySelector('[data-rw-action="refresh"]');
    await click(drawer(page).querySelector('[data-rw-close]'));
    // The user moves on before the watch looks (a click, a Tab).
    await act(async () => refresh.focus());
    await settle();
    expect(document.activeElement).toBe(refresh);
});

// --- the updater of the Server page (server/UpdateNotice.js) -----------------------------------

const UPDATE = { installed: '1.6.0-1', available: true, latest: { full: '1.7.0-1', htmlUrl: null }, lastFailedVersion: null, updateSource: null, job: null };
const selfUpdate = (state, extra = {}) => job(state, { title: 'Update Runway to 1.7.0-1', title_key: 'self_update', title_params: { version: '1.7.0-1' }, ...extra });

test('"Update now" follows its own run from the first moment, the drawer opens on it, and closing it puts the focus on the indicator', async () => {
    let answer = job('succeeded', { queued_at: 'OLD' });
    const posts = [];
    serve({
        context: () => admin.context,
        settings: () => admin.settings,
        overview: () => admin.serverOnly,
        toolchains: () => admin.toolchains,
        metrics: () => null,
        update: () => UPDATE,
        job: () => answer,
        'POST update/install': body => {
            posts.push(body);
            return { job: 'admin', message: 'started' };
        },
    });
    // The updater is the drawer of the Server page's `runway` card (WP2.3); the home shows its state only.
    await leaveTo('/settings?card=runway');
    const page = await render(Settings);
    await settle();
    const updateNow = page.querySelector('[data-rw-action="self-update"]');
    expect(updateNow.disabled).toBe(false);
    expect(page.textContent).not.toContain('Toolchains.jobBusy');
    updateNow.focus();
    await click(updateNow);
    // The first poll after the start is still on its way: the page holds its placeholder.
    let release = null;
    answer = new Promise(resolve => {
        release = resolve;
    });
    await click(page.querySelector('[role="dialog"] [data-rw-confirm="confirm"]'));
    expect(posts).toEqual([{ version: '1.7.0-1' }]);
    expect(search()).toEqual({ card: 'runway', job: '1' });
    // Not "Update now" again, disabled because "Another job is running": that run is this one.
    expect(page.querySelector('[data-rw-action="self-update"]')).toBeNull();
    expect(page.textContent).not.toContain('Toolchains.jobBusy');
    expect(indicator(page).getAttribute('data-rw-job')).toBe('queued');
    await act(async () => release(selfUpdate('running', { queued_at: 'NEW' })));
    await settle();
    expect(indicator(page).getAttribute('data-rw-job')).toBe('running');
    expect(page.querySelector('[data-rw-action="self-update"]')).toBeNull();
    answer = selfUpdate('running', { queued_at: 'NEW' });
    await closeDrawer(page);
    expect(document.activeElement).toBe(indicator(page));

    // The run fails while the administrator is elsewhere; back on the card the failure stays said
    // (the toast goes after a while), with its log, and "Update now" tries again.
    answer = selfUpdate('failed', { queued_at: 'NEW', message: 'download failed' });
    await leaveTo('/settings?card=runway');
    const again = await render(Settings);
    await settle();
    expect(toastTexts()).toEqual(['Toolchains.jobFailed']);
    const failure = Array.from(again.querySelectorAll('[role="alert"]')).filter(node => node.textContent.indexOf('Home.server.updateFailed') !== -1)[0];
    await click(failure.querySelector('[data-rw-action="view-job"]'));
    expect(search()).toEqual({ card: 'runway', job: '1' });
    expect(drawer(again).textContent).toContain('Nav.jobFailed');
    expect(again.querySelector('[data-rw-action="self-update"]')).not.toBeNull();
    // The home has no updater of its own any more: the Server shortcut says it (lib/serverCards.js serverShortcut()).
    await leaveTo('/overview');
    const home = await render(Overview);
    await settle();
    expect(home.querySelector('[data-rw-action="self-update"]')).toBeNull();
});

// --- the role of the page session -----------------------------------------------------------------

test('the second page of a session has its navigation from the first frame, before its context answers; a customer is never taken for an administrator', async () => {
    const memory = createJobMemory();
    expect([adminRole(undefined, memory), adminRole(null, memory)]).toEqual([false, false]);
    expect([adminRole({ isAdmin: true }, memory), adminRole(null, memory)]).toEqual([true, true]);
    expect([adminRole({ isAdmin: false }, memory), adminRole(null, memory)]).toEqual([false, false]);

    serve({ context: () => admin.context, toolchains: () => admin.toolchains, job: () => job('running'), settings: () => admin.settings });
    let page = await render(Toolchains);
    await settle();
    expect(page.querySelector('[data-rw-runway-nav]')).not.toBeNull();
    // The next page: its context is still on its way, its settings are there.
    let release = null;
    const slow = new Promise(resolve => {
        release = resolve;
    });
    serve({ context: () => slow, job: () => job('running'), settings: () => admin.settings });
    await leaveTo('/settings');
    page = await render(Settings);
    await settle();
    expect(page.querySelector('[data-rw-runway-nav] [aria-current="page"]').getAttribute('data-rw-nav')).toBe('settings');
    expect(indicator(page).getAttribute('data-rw-job')).toBe('running');
    // The form waits for the context: nothing above it can move it once it is shown.
    expect(page.querySelector('[data-rw-state]').getAttribute('data-rw-state')).toBe('loading');
    await act(async () => release(admin.context));
    await settle();
    expect(page.querySelector('[data-rw-state="loading"]')).toBeNull();
    expect(page.querySelector('[data-rw-runway-nav]')).not.toBeNull();
});
