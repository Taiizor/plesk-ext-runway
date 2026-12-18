// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';

// The updater of the Server page's `runway` card (server/UpdateNotice.js, docs/UI-REDESIGN.md
// sections 3.5, 8.4 and 8.8): it follows the self-update through the administrator's background job (lib/useAdminJob.js)
// instead of a poll of its own. Every state of the notice, rendered on its own: the texts are
// "key {params}", so that a test reads which version a sentence names.
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    Translate: ({ content, params }) => createElement('span', null, params ? `${content} ${JSON.stringify(params)}` : content),
}));
const { default: UpdateNotice } = await import('../../src/frontend/server/UpdateNotice');
const { ToastContext } = await import('../../src/frontend/lib/useNotify');

const original = { window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT };
let dom;
let root;
let toasts;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/modules/runway/index.php/overview' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
    toasts = [];
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
});

const settle = async () => {
    for (let round = 0; round < 3; round += 1) {
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    }
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await settle();
};

const INSTALLED = '1.6.0-1';
const UPDATE = { installed: INSTALLED, available: true, latest: { full: '1.7.0-1', htmlUrl: 'https://example.invalid/releases/v1.7.0' }, lastFailedVersion: null, updateSource: null, job: null };
const job = (state, extra = {}) => ({
    state, title_key: 'self_update', title_params: { version: '1.7.0-1' }, queued_at: '2026-12-15T10:00:00+00:00', message: null, ...extra,
});
const install = (state = 'running') => ({ state, title_key: 'install', title_params: { runtime: 'Go', version: '1.27.5' }, queued_at: '2026-12-15T09:00:00+00:00' });

/** Renders the notice; `post` answers api.post(path, body). Returns {page, calls}. */
const show = async (props = {}, post = () => Promise.resolve({ job: 'admin' })) => {
    const calls = { posts: [], started: [], opened: 0 };
    const api = {
        post: (path, body) => {
            calls.posts.push([path, body]);
            return post(path, body);
        },
    };
    const element = createElement(ToastContext.Provider, { value: { add: toast => { toasts.push(toast); return `t${toasts.length}`; }, remove: () => null } },
        createElement(UpdateNotice, {
            api,
            update: UPDATE,
            onStarted: value => calls.started.push(value),
            onOpenJob: () => {
                calls.opened += 1;
            },
            ...props,
        }));
    await act(async () => root.render(element));
    return { page: document.getElementById('root'), calls };
};
const alerts = page => Array.from(page.querySelectorAll('[role="alert"]')).map(node => node.textContent);
const updateNow = page => page.querySelector('[data-rw-action="self-update"]');
const viewJob = page => page.querySelector('[data-rw-action="view-job"]');

test('an available release: "Update now" asks first, and the started run goes to the job hook as its placeholder', async () => {
    const { page, calls } = await show();
    expect(alerts(page)).toHaveLength(1);
    expect(alerts(page)[0]).toContain('Overview.updateAvailable');
    expect(alerts(page)[0]).toContain('1.7.0-1');
    expect(page.querySelector('a[href="https://example.invalid/releases/v1.7.0"]').textContent).toBe('Overview.releaseNotes');
    expect(updateNow(page).disabled).toBe(false);
    await click(updateNow(page));
    const dialog = page.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('Overview.updateConfirmTitle');
    expect(calls.posts).toEqual([]);
    await click(dialog.querySelector('[data-rw-confirm="confirm"]'));
    expect(calls.posts).toEqual([['update/install', { version: '1.7.0-1' }]]);
    expect(calls.started).toEqual([{ state: 'queued', title_key: 'self_update', title_params: { version: '1.7.0-1' } }]);
    expect(page.querySelector('[role="dialog"]')).toBeNull();
    expect(toasts).toEqual([]);
});

test('a refused start is a toast; the dialog closes and nothing is handed to the job hook', async () => {
    const refusal = Object.assign(new Error('Another job is running.'), { code: 'job_busy' });
    const { page, calls } = await show({}, () => Promise.reject(refusal));
    await click(updateNow(page));
    await click(page.querySelector('[role="dialog"] [data-rw-confirm="confirm"]'));
    expect(calls.started).toEqual([]);
    expect(page.querySelector('[role="dialog"]')).toBeNull();
    expect(toasts.map(toast => toast.intent)).toEqual(['danger']);
});

test('while another run of the job slot goes, "Update now" says why it waits, also when only api/update knows the run', async () => {
    let { page } = await show({ job: install('running') });
    expect(updateNow(page).disabled).toBe(true);
    expect(page.textContent).toContain('Toolchains.jobBusy');
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    ({ page } = await show({ update: { ...UPDATE, job: { state: 'queued' } } }));
    expect(updateNow(page).disabled).toBe(true);
    expect(page.textContent).toContain('Toolchains.jobBusy');
});

test('a failed attempt that this page did not follow: the warning, with "View job" while the job slot still holds that run', async () => {
    let { page } = await show({ update: { ...UPDATE, lastFailedVersion: '1.7.0-1' } });
    expect(alerts(page)[0]).toContain('Home.server.updateFailed');
    expect(alerts(page)[0]).toContain('1.7.0-1');
    expect(viewJob(page)).toBeNull();
    // "Update now" tries again.
    expect(updateNow(page).disabled).toBe(false);
    const held = await show({ update: { ...UPDATE, lastFailedVersion: '1.7.0-1' }, job: job('failed') });
    page = held.page;
    const calls = held.calls;
    expect(viewJob(page).className).toContain('rw-target');
    await click(viewJob(page));
    expect(calls.opened).toBe(1);
});

test('a failed attempt that this page followed stays said when its toast has gone: the warning with its version and its log', async () => {
    const { page, calls } = await show({ job: job('failed', { message: 'download failed' }), jobSeen: true });
    expect(alerts(page)[0]).toContain('Home.server.updateFailed');
    expect(alerts(page)[0]).toContain('1.7.0-1');
    await click(viewJob(page));
    expect(calls.opened).toBe(1);
    expect(updateNow(page).disabled).toBe(false);
});

test('a followed run that goes hides "Update now"; one that succeeded asks to reload the page', async () => {
    let { page } = await show({ job: job('running'), jobSeen: true });
    expect(updateNow(page)).toBeNull();
    expect(alerts(page)).toEqual([]);
    // The placeholder of a run this page just started (no queued_at yet) counts as followed (lib/adminJob.js seenJob()).
    ({ page } = await show({ job: { state: 'queued', title_key: 'self_update', title_params: { version: '1.7.0-1' } }, jobSeen: true }));
    expect(updateNow(page)).toBeNull();
    expect(page.textContent).not.toContain('Toolchains.jobBusy');
    ({ page } = await show({ job: job('succeeded'), jobSeen: true }));
    expect(updateNow(page)).toBeNull();
    expect(alerts(page)).toHaveLength(1);
    expect(alerts(page)[0]).toContain('Overview.updateDone');
    expect(alerts(page)[0]).toContain('1.7.0-1');
    expect(page.querySelector('[data-rw-action="reload-page"]')).not.toBeNull();
    // An ended run that this page did not see is not taken for its own.
    ({ page } = await show({ job: job('succeeded'), jobSeen: false }));
    expect(updateNow(page)).not.toBeNull();
    expect(alerts(page).join(' ')).not.toContain('Overview.updateDone');
});

test('a test update source is said; nothing at all without an answer of api/update', async () => {
    let { page } = await show({ update: { ...UPDATE, available: false, updateSource: 'file:///tmp/releases.json' } });
    expect(alerts(page)).toHaveLength(1);
    expect(alerts(page)[0]).toContain('Overview.updateSourceTest');
    ({ page } = await show({ update: null }));
    expect(page.textContent).toBe('');
});

// Last: the installed version of the first answer is module state for the rest of the file.
test('an installed version that differs from the one the page was loaded with asks to reload the page', async () => {
    const { page } = await show({ update: { ...UPDATE, installed: '1.7.0-1', available: false } });
    expect(alerts(page)).toHaveLength(1);
    expect(alerts(page)[0]).toContain('Overview.updateDone');
    expect(alerts(page)[0]).toContain('1.7.0-1');
    expect(updateNow(page)).toBeNull();
});
