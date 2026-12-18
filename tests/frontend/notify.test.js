// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';

// The hooks every page shares (docs/UI-REDESIGN.md section 9.5): the feedback of an action
// (useNotify), the state changes of a job (useJobWatcher), the page title (usePageTitle) and the
// preferences of an account (usePrefs).
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    // The props a component sets on the library's Text, readable in the markup.
    Text: ({ children, component = 'span', className, dir, lang, translate }) => createElement(component, { className, dir, lang, translate }, children),
}));
const {
    MAX_TOASTS, ToastContext, addToast, errorText, removeToast, useNotify,
} = await import('../../src/frontend/lib/useNotify');
const { jobTransition, useJobWatcher } = await import('../../src/frontend/lib/useJobWatcher');
const { applyPageTitle, usePageTitle } = await import('../../src/frontend/lib/usePageTitle');
const {
    PREFS, PREF_DEFAULTS, cleanPrefs, confirmedKeys, mergePrefs, prefsBody, readStoredPrefs, resetSessionPrefs, resolvePrefs, storageKey, usePrefs, validPref,
    writeStoredPrefs,
} = await import('../../src/frontend/lib/usePrefs');
const { asksBeforeRestart } = await import('../../src/frontend/lib/appActions');
const { ApiError } = await import('../../src/frontend/lib/api');
const { createAnnouncer, AnnounceContext } = await import('../../src/frontend/ui/announcer');
const { default: ConfirmAction } = await import('../../src/frontend/ui/ConfirmAction');
const { default: LiveRegion } = await import('../../src/frontend/ui/LiveRegion');
const { default: PageShell, withPage } = await import('../../src/frontend/ui/PageShell');

const original = { window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT };
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><html><head><title>Runway - Plesk Obsidian 18.0.83</title></head><body>'
        + '<h1><span class="page-content-header__title" aria-live="polite">Runway</span></h1><div id="root"></div></body></html>',
    { pretendToBeVisual: true, url: 'http://localhost/modules/runway/index.php/domain?site_id=1' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
    resetSessionPrefs();
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
});

const render = async element => {
    await act(async () => root.render(element));
    return document.getElementById('root');
};
/** The panel's toaster as the SDK hands it to a page: add() returns a key, remove() takes one away. */
const toaster = () => {
    const shown = [];
    const removed = [];
    let count = 0;
    return {
        shown,
        removed,
        add: props => {
            count += 1;
            const key = `toast-${count}`;
            shown.push({ key, ...props });
            return key;
        },
        remove: key => {
            removed.push(key);
            const at = shown.findIndex(toast => toast.key === key);
            if (at !== -1) {
                shown.splice(at, 1);
            }
        },
    };
};
const regions = scope => Array.from(scope.querySelectorAll('[data-rw-live]')).map(region => region.textContent);

// ---------------------------------------------------------------------------------------------
// useNotify
// ---------------------------------------------------------------------------------------------

test('what a failed action says: a sentence with a code as it is, anything else behind the generic sentence', () => {
    const generic = 'Runway could not complete the request.';
    expect(errorText(new ApiError(['A deployment is running.'], null, 200, 'deployment_running'), generic)).toEqual({ title: 'A deployment is running.', details: null });
    expect(errorText(new ApiError(['HelperError: port 3000 is already in use'], null, 200), generic))
        .toEqual({ title: generic, details: 'HelperError: port 3000 is already in use' });
    expect(errorText(new Error('x is undefined'), generic)).toEqual({ title: generic, details: 'x is undefined' });
    expect(errorText(null, generic)).toEqual({ title: generic, details: null });
    expect(errorText(new Error(''), generic)).toEqual({ title: generic, details: null });
    expect(errorText(new Error(generic), generic)).toEqual({ title: generic, details: null });
});

test('toasts never stack higher than three: the oldest one goes', () => {
    expect(MAX_TOASTS).toBe(3);
    const panel = toaster();
    const keys = ['one', 'two', 'three'].map(message => addToast(panel, { intent: 'success', message }));
    expect([keys, panel.removed]).toEqual([['toast-1', 'toast-2', 'toast-3'], []]);
    addToast(panel, { intent: 'info', message: 'four' });
    expect([panel.removed, panel.shown.map(toast => toast.message)]).toEqual([['toast-1'], ['two', 'three', 'four']]);
    // A toast that closed by itself (or was closed) no longer counts.
    panel.shown[0].onClose();
    addToast(panel, { intent: 'info', message: 'five' });
    expect(panel.removed).toEqual(['toast-1']);
    addToast(panel, { intent: 'info', message: 'six' });
    expect(panel.removed).toEqual(['toast-1', 'toast-3']);
    // Another toaster has its own stack; no toaster is no toast.
    const other = toaster();
    addToast(other, { intent: 'danger', message: 'elsewhere' });
    expect(other.removed).toEqual([]);
    expect([addToast(null, { intent: 'info', message: 'x' }), addToast({}, { intent: 'info', message: 'x' })]).toEqual([false, false]);
    // A toaster without remove() (an older panel) still shows the toast.
    expect(addToast({ add: () => 'k' }, { intent: 'info', message: 'x' })).toBe('k');
});

let notify;
const Speaker = () => {
    notify = useNotify();
    return null;
};
const page = (panel, children) => createElement(ToastContext.Provider, { value: panel },
    createElement(PageShell, null, createElement(Speaker), children));

test('the result of an action is a toast, said once by the live region of the page', async () => {
    const panel = toaster();
    const view = await render(page(panel));
    const first = notify;
    await act(async () => notify('success', 'Saved.'));
    expect(panel.shown.map(toast => [toast.intent, toast.message])).toEqual([['success', 'Saved.']]);
    // The library's toast is a status of its own: with the page speaking, the toast must not.
    expect(Object.keys(panel.shown[0])).toContain('role');
    expect(panel.shown[0].role).toBeUndefined();
    expect(regions(view)).toEqual(['Saved.']);
    await act(async () => notify.warning('Built, but the application is stopped.'));
    await act(async () => notify.info('Started'));
    await act(async () => notify.danger('Fix the errors.'));
    expect(panel.shown.map(toast => toast.intent)).toEqual(['warning', 'info', 'danger']);
    expect(regions(view)).toEqual(['Fix the errors.']);
    await act(async () => notify('nonsense', 'An unknown kind is information.'));
    expect(panel.shown[panel.shown.length - 1].intent).toBe('info');
    // Said only: no toast.
    const count = panel.shown.length;
    await act(async () => {
        notify.announce('Selected: 3');
    });
    expect([panel.shown.length, regions(view)]).toEqual([count, ['Selected: 3']]);
    // The same function on every render: it can be passed on and used in effects.
    await render(page(panel));
    expect(notify).toBe(first);
});

test('a toast that holds what the user still needs stays until it is closed or the page takes it away', async () => {
    const panel = toaster();
    await render(page(panel));
    let key;
    await act(async () => {
        key = notify.warning('Applied to 1, failed on 1: worker.gotest.local: The unit failed.', { sticky: true });
    });
    expect(panel.shown.map(toast => [toast.key, toast.intent, toast.autoClosable])).toEqual([['toast-1', 'warning', false]]);
    // An ordinary toast closes by itself (the library's default).
    await act(async () => notify('success', 'Saved.'));
    expect(Object.prototype.hasOwnProperty.call(panel.shown[1], 'autoClosable')).toBe(false);
    await act(async () => notify.error(new ApiError(['A deployment is running.'], null, 200, 'deployment_running'), { sticky: true }));
    expect(panel.shown[2].autoClosable).toBe(false);
    // Taken away, it no longer counts against the stack; an unknown or missing key does nothing.
    await act(async () => notify.dismiss(key));
    await act(async () => notify.dismiss(null));
    await act(async () => notify.dismiss('toast-99'));
    expect(panel.removed).toEqual(['toast-1', 'toast-99']);
    await act(async () => notify.info('One more.'));
    expect(panel.removed).toEqual(['toast-1', 'toast-99']);
    expect(removeToast(null, 'x')).toBeUndefined();
});

test('a failed action: the plain sentence, and the technical text of an error without a code under it', async () => {
    const panel = toaster();
    const view = await render(page(panel));
    await act(async () => notify.error(new ApiError(['A deployment is running.'], null, 200, 'deployment_running')));
    expect([panel.shown[0].intent, panel.shown[0].message]).toEqual(['danger', 'A deployment is running.']);
    expect(regions(view)).toEqual(['A deployment is running.']);
    await act(async () => notify.error(new ApiError(['HelperError: port 3000 is already in use'], null, 200)));
    const toast = panel.shown[1];
    expect(toast.intent).toBe('danger');
    // Rendered as the toaster would: the generic sentence, then the text as it came, isolated.
    const box = document.createElement('div');
    document.body.appendChild(box);
    const toastRoot = createRoot(box);
    await act(async () => toastRoot.render(toast.message));
    expect(box.textContent).toBe('Ui.helperErrorHelperError: port 3000 is already in use');
    expect(box.querySelector('pre').getAttribute('dir')).toBe('auto');
    expect(box.querySelector('pre').getAttribute('lang')).toBeNull();
    await act(async () => toastRoot.unmount());
    expect(regions(view)).toEqual(['Ui.helperError HelperError: port 3000 is already in use']);
});

test('while a dialog is open the result is said inside of it', async () => {
    const panel = toaster();
    const Screen = () => {
        const [open, setOpen] = useState(false);
        return createElement('div', null,
            createElement('button', { id: 'open', onClick: () => setOpen(true) }, 'open'),
            createElement(ConfirmAction, { isOpen: open, title: 'Restart example.com?', confirmLabel: 'Restart', onConfirm: () => null, onClose: () => setOpen(false) }));
    };
    const view = await render(page(panel, createElement(Screen)));
    await act(async () => notify.success('Before the dialog.'));
    expect(regions(view)).toEqual(['Before the dialog.']);
    await act(async () => view.querySelector('#open').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    const dialog = view.querySelector('[role="dialog"]');
    expect(dialog.querySelectorAll('[data-rw-live]')).toHaveLength(1);
    await act(async () => notify.danger('The helper did not answer.'));
    // The dialog is modal for assistive technology: its region speaks, the page's keeps what it had.
    expect(dialog.querySelector('[data-rw-live]').textContent).toBe('The helper did not answer.');
    expect(view.querySelector('[data-rw-page] > [data-rw-live]').textContent).toBe('Before the dialog.');
    await act(async () => view.querySelector('[data-cancel]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await act(async () => notify.success('After the dialog.'));
    expect(view.querySelector('[data-rw-page] > [data-rw-live]').textContent).toBe('After the dialog.');
});

test('the announcer: the innermost region speaks, a text can be taken back, and nothing said early is lost', async () => {
    const announcer = createAnnouncer();
    // Said before any region exists (a component that speaks while the page mounts).
    announcer.announce('Loading...');
    const view = await render(createElement(AnnounceContext.Provider, { value: announcer }, createElement(LiveRegion)));
    expect(regions(view)).toEqual(['Loading...']);
    let takeBack;
    await act(async () => {
        takeBack = announcer.announce('Copied');
    });
    const said = view.querySelector('[data-rw-live] span');
    await act(async () => {
        announcer.announce('Copied');
    });
    // The same text twice is a new node: it is said twice.
    expect(view.querySelector('[data-rw-live] span')).not.toBe(said);
    // Taking back the first does not silence the second.
    await act(async () => takeBack());
    expect(regions(view)).toEqual(['Copied']);
    // Without an announcer there is nobody to speak; a toast then keeps its own voice.
    const panel = toaster();
    await render(createElement(ToastContext.Provider, { value: panel }, createElement(Speaker)));
    await act(async () => notify.success('Saved.'));
    expect(Object.keys(panel.shown[0])).not.toContain('role');
    expect(notify.announce('nobody hears this')()).toBeNull();
});

test('withPage gives the route component the toasts and the announcer, and nothing of the router as props', async () => {
    let received;
    const Route = props => {
        received = props;
        notify = useNotify();
        return createElement(PageShell, null, createElement('p', null, 'content'));
    };
    const panel = toaster();
    const Page = withPage(Route);
    const view = await render(createElement(Page, { baseUrl: '/modules/runway/index.php', statusMessages: panel }));
    expect(Object.keys(received)).toEqual(['baseUrl']);
    // The component itself can speak, although the region is rendered by the shell it returns.
    await act(async () => notify.success('Saved.'));
    expect([panel.shown.map(toast => toast.message), regions(view)]).toEqual([['Saved.'], ['Saved.']]);
});

// ---------------------------------------------------------------------------------------------
// useJobWatcher
// ---------------------------------------------------------------------------------------------

test('the transitions of a job: started, finished, or nothing', () => {
    expect(jobTransition(null, 'queued')).toBe('started');
    expect(jobTransition('none', 'running')).toBe('started');
    expect(jobTransition('succeeded', 'queued')).toBe('started');
    expect(jobTransition('queued', 'running')).toBeNull();
    expect(jobTransition('running', 'succeeded')).toBe('finished');
    expect(jobTransition('queued', 'failed')).toBe('finished');
    expect(jobTransition('running', 'none')).toBe('finished');
    // First seen finished: it ended before anybody watched.
    expect(jobTransition(null, 'succeeded')).toBeNull();
    expect(jobTransition(null, 'failed')).toBeNull();
    expect(jobTransition('succeeded', 'succeeded')).toBeNull();
    // An answer without a state is not an end.
    expect(jobTransition('running', null)).toBeNull();
    expect(jobTransition('running', '')).toBeNull();
});

test('useJobWatcher reports each transition once and starts over for another subject', async () => {
    const events = [];
    let busy;
    const Watcher = ({ job, subject }) => {
        busy = useJobWatcher(job, {
            subject,
            onStart: started => events.push(['started', started.state]),
            onFinish: finished => events.push(['finished', finished.state, finished.message || null]),
        });
        return null;
    };
    const show = (job, subject = '1') => render(createElement(Watcher, { job, subject }));
    // A page that opens on an old job says nothing about it.
    await show({ state: 'failed', message: 'old' });
    expect([busy, events]).toEqual([false, []]);
    await show({ state: 'queued' });
    await show({ state: 'running' });
    await show({ state: 'running' });
    expect([busy, events]).toEqual([true, [['started', 'queued']]]);
    await show({ state: 'succeeded' });
    await show({ state: 'succeeded' });
    expect([busy, events]).toEqual([false, [['started', 'queued'], ['finished', 'succeeded', null]]]);
    await show({ state: 'running' });
    await show({ state: 'failed', message: 'exit status 1' });
    expect(events.slice(2)).toEqual([['started', 'running'], ['finished', 'failed', 'exit status 1']]);
    // Another application: its finished job is not the end of the one that was watched before.
    events.length = 0;
    await show({ state: 'running' }, '1');
    await show({ state: 'succeeded' }, '2');
    expect(events).toEqual([['started', 'running']]);
    await show(null, '2');
    expect(busy).toBe(false);
});

// ---------------------------------------------------------------------------------------------
// usePageTitle
// ---------------------------------------------------------------------------------------------

test('the page title is written the way the SDK does: the header of the panel and the document title with the panel\'s own part', async () => {
    expect(applyPageTitle(document, 'gotest.local')).toBe(true);
    expect(document.title).toBe('gotest.local - Plesk Obsidian 18.0.83');
    expect(document.querySelector('.page-content-header__title').textContent).toBe('gotest.local');
    // A title with the separator in it keeps the panel's part, which is the last one.
    applyPageTitle(document, 'Add an application - Runtime');
    expect(document.title).toBe('Add an application - Runtime - Plesk Obsidian 18.0.83');
    expect([applyPageTitle(document, ''), applyPageTitle(document, null), applyPageTitle(null, 'x')]).toEqual([false, false, false]);
    expect(document.title).toBe('Add an application - Runtime - Plesk Obsidian 18.0.83');

    const Titled = ({ title }) => {
        usePageTitle(title);
        return null;
    };
    await render(createElement(Titled, { title: null }));
    expect(document.querySelector('.page-content-header__title').textContent).toBe('Add an application - Runtime');
    await render(createElement(Titled, { title: 'shop.example' }));
    expect(document.querySelector('.page-content-header__title').textContent).toBe('shop.example');
    // The shell passes its title on; a page without one keeps the route's title.
    await render(createElement(PageShell, { title: 'api.gotest.local' }));
    expect(document.title).toBe('api.gotest.local - Plesk Obsidian 18.0.83');
    // Never a second heading.
    expect(document.querySelectorAll('h1')).toHaveLength(1);
});

// ---------------------------------------------------------------------------------------------
// usePrefs
// ---------------------------------------------------------------------------------------------

const memoryStorage = () => {
    const items = new Map();
    return { items, getItem: key => (items.has(key) ? items.get(key) : null), setItem: (key, value) => items.set(key, String(value)) };
};

test('preferences: allowed values, the defaults of an account that never chose, and the copy under the account', () => {
    expect(Object.keys(PREFS)).toEqual(['view', 'confirmRestart', 'homeShortcuts', 'checklist', 'pageSize', 'serverSetup']);
    expect([validPref('view', 'advanced'), validPref('view', 'expert'), validPref('pageSize', 50), validPref('pageSize', '50'), validPref('theme', 'dark')])
        .toEqual([true, false, true, false, false]);
    expect(cleanPrefs({ view: 'advanced', pageSize: 500, confirmRestart: false, theme: 'dark', checklist: null })).toEqual({ view: 'advanced', confirmRestart: false });
    expect(cleanPrefs('nonsense')).toEqual({});
    // Decision D4: everybody starts in Simple mode, and the restart question follows the mode.
    expect(PREF_DEFAULTS).toEqual({ view: 'simple', confirmRestart: null, homeShortcuts: 'shown', checklist: 'shown', pageSize: 25, serverSetup: 'open' });
    expect(resolvePrefs({})).toEqual(PREF_DEFAULTS);
    expect(resolvePrefs(null).view).toBe('simple');
    expect([asksBeforeRestart(resolvePrefs({}), 'simple'), asksBeforeRestart(resolvePrefs({}), 'advanced')]).toEqual([true, false]);
    expect([asksBeforeRestart(resolvePrefs({ confirmRestart: false }), 'simple'), asksBeforeRestart(resolvePrefs({ confirmRestart: true }), 'advanced')]).toEqual([false, true]);
    expect(resolvePrefs({ view: 'advanced', pageSize: 100 })).toMatchObject({ view: 'advanced', pageSize: 100, checklist: 'shown' });

    // Browser storage belongs to the panel's origin: every name carries the account.
    expect(storageKey('a1b2c3', 'prefs')).toBe('runway.a1b2c3.prefs');
    expect(storageKey('a1b2c3', 'checklist.7')).toBe('runway.a1b2c3.checklist.7');
    expect([storageKey('', 'prefs'), storageKey(null, 'prefs'), storageKey('../x', 'prefs'), storageKey('a1', '')]).toEqual([null, null, null, null]);
    const storage = memoryStorage();
    expect(readStoredPrefs(storage, 'u1')).toEqual({ chosen: {}, unsynced: [] });
    expect(writeStoredPrefs(storage, 'u1', { view: 'advanced', theme: 'dark' }, ['view', 'theme', 'view'])).toBe(true);
    expect(Array.from(storage.items.entries())).toEqual([['runway.u1.prefs', '{"prefs":{"view":"advanced"},"unsynced":["view"]}']]);
    expect(readStoredPrefs(storage, 'u1')).toEqual({ chosen: { view: 'advanced' }, unsynced: ['view'] });
    // Another account of the same browser reads nothing of it.
    expect(readStoredPrefs(storage, 'u2')).toEqual({ chosen: {}, unsynced: [] });
    // Without an account key nothing is stored; a broken copy and a failing storage are no error.
    expect([writeStoredPrefs(storage, null, { view: 'advanced' }), storage.items.size]).toEqual([false, 1]);
    storage.items.set('runway.u3.prefs', '{broken');
    expect(readStoredPrefs(storage, 'u3')).toEqual({ chosen: {}, unsynced: [] });
    storage.items.set('runway.u4.prefs', '{"view":"advanced","pageSize":7}');
    expect(readStoredPrefs(storage, 'u4')).toEqual({ chosen: { view: 'advanced' }, unsynced: [] });
    const full = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); } };
    expect([readStoredPrefs(full, 'u1'), writeStoredPrefs(full, 'u1', { view: 'simple' }), readStoredPrefs(null, 'u1')])
        .toEqual([{ chosen: {}, unsynced: [] }, false, { chosen: {}, unsynced: [] }]);
    // On load the server's values win, null ("never chosen") included; only a key the server never
    // confirmed keeps the copy's value (also a "never chosen" that did not reach it).
    const copy = { chosen: { view: 'advanced', pageSize: 50, checklist: 'hidden' }, unsynced: ['pageSize', 'confirmRestart'] };
    expect(mergePrefs(copy, { view: 'simple', pageSize: 100, confirmRestart: false, checklist: null, homeShortcuts: 'hidden' }))
        .toEqual({ view: 'simple', pageSize: 50, homeShortcuts: 'hidden' });
    // Without the server's answer the copy counts.
    expect(mergePrefs(copy, null)).toEqual({ view: 'advanced', pageSize: 50, checklist: 'hidden' });
    expect(prefsBody({ view: 'advanced' }, ['view', 'confirmRestart', 'theme'])).toEqual({ view: 'advanced', confirmRestart: null });
});

let prefs;
const Account = ({ context, api }) => {
    prefs = usePrefs(context, api);
    return null;
};
const account = (context, api = null) => render(createElement(Account, { context, api }));
const NEVER_CHOSEN = { view: null, homeShortcuts: null, pageSize: null, confirmRestart: null, serverSetup: null, checklist: null };
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
/**
 * A stand-in of lib/api.js in front of api/prefs that records every request and keeps the
 * account's choices the way the server's code does without its lock: it reads the stored object
 * when a request arrives and stores it with the request's keys when it answers, so two requests
 * at once drop each other's key. `hold`: the answers wait for release(), which answers them in
 * the order of arrival or in reverse. `answer` (or the argument) answers instead, as told.
 */
const prefsApi = (answer = null) => {
    const client = {
        sent: [],
        answer: null,
        stored: {},
        hold: false,
        held: [],
        post: (path, body) => {
            client.sent.push([path, body]);
            if (client.answer || answer) {
                return (client.answer || answer)(path, body);
            }
            const read = { ...client.stored };
            const write = () => {
                const next = { ...read };
                Object.keys(body).forEach(key => {
                    if (body[key] === null) {
                        delete next[key];
                    } else {
                        next[key] = body[key];
                    }
                });
                client.stored = next;
                return { ...NEVER_CHOSEN, ...next };
            };
            return client.hold ? new Promise(resolve => client.held.push(() => resolve(write()))) : Promise.resolve(write());
        },
        release: async (order = 'arrival') => {
            const held = client.held.splice(0);
            (order === 'reverse' ? held.reverse() : held).forEach(respond => respond());
            await settle();
        },
    };
    return client;
};
const copyOf = key => JSON.parse(window.localStorage.getItem(`runway.${key}.prefs`));

test('usePrefs: nothing is known before the context, a choice is remembered, and an invalid one is ignored', async () => {
    await account(null);
    expect([prefs.ready, prefs.values, prefs.chosen]).toEqual([false, PREF_DEFAULTS, {}]);
    expect(prefs.set('view', 'advanced')).toBe(false);
    // An API without an account key: the choice lives as long as the page session, and nothing is stored.
    const api = prefsApi();
    await account({ isAdmin: true }, api);
    expect([prefs.ready, prefs.values.view]).toEqual([true, 'simple']);
    let accepted;
    await act(async () => {
        accepted = prefs.set('view', 'advanced');
    });
    expect([accepted, prefs.values.view, prefs.chosen, window.localStorage.length]).toEqual([true, 'advanced', { view: 'advanced' }, 0]);
    await act(async () => {
        accepted = [prefs.set('view', 'expert'), prefs.set('theme', 'dark'), prefs.set('pageSize', '50')];
    });
    expect([accepted, prefs.chosen]).toEqual([[false, false, false], { view: 'advanced' }]);
    await settle();
    expect(api.sent).toEqual([]);
    // Another page of the same session starts with it.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    await account({ isAdmin: true });
    expect(prefs.values.view).toBe('advanced');
    // "Never chosen" again: null takes the choice away.
    await act(async () => {
        prefs.set('view', null);
    });
    expect([prefs.values.view, prefs.chosen]).toEqual(['simple', {}]);
});

test('usePrefs with an account key: the server\'s values win on load, a change is sent and kept until it is confirmed', async () => {
    // An old copy of this browser; the server knows better (also "never chosen" for pageSize).
    window.localStorage.setItem('runway.u1.prefs', JSON.stringify({ prefs: { view: 'advanced', pageSize: 50 }, unsynced: [] }));
    const api = prefsApi();
    await account({ userKey: 'u1', prefs: { view: 'simple', pageSize: null, confirmRestart: false }, prefsReadOnly: false }, api);
    expect([prefs.chosen, prefs.readOnly]).toEqual([{ view: 'simple', confirmRestart: false }, false]);
    expect(copyOf('u1')).toEqual({ prefs: { view: 'simple', confirmRestart: false }, unsynced: [] });
    await settle();
    expect(api.sent).toEqual([]);
    // A change: at once on the page, in the copy as unconfirmed while the request runs, sent alone.
    let answer;
    api.answer = () => new Promise(resolve => {
        answer = resolve;
    });
    await act(async () => {
        prefs.set('checklist', 'hidden');
    });
    expect(prefs.values.checklist).toBe('hidden');
    expect(copyOf('u1')).toEqual({ prefs: { view: 'simple', confirmRestart: false, checklist: 'hidden' }, unsynced: ['checklist'] });
    expect(api.sent).toEqual([['prefs', { checklist: 'hidden' }]]);
    // The answer is the account's preferences after the request: it holds the value sent.
    await act(async () => answer({ ...NEVER_CHOSEN, view: 'simple', confirmRestart: false, checklist: 'hidden' }));
    await settle();
    expect(copyOf('u1').unsynced).toEqual([]);
    api.stored = { view: 'simple', confirmRestart: false, checklist: 'hidden' };
    api.answer = null;
    await act(async () => {
        prefs.set('confirmRestart', null);
    });
    await settle();
    expect(api.sent[1]).toEqual(['prefs', { confirmRestart: null }]);
    expect(copyOf('u1')).toEqual({ prefs: { view: 'simple', checklist: 'hidden' }, unsynced: [] });
    // Another account in the same browser has its own choices.
    await account({ userKey: 'u2', prefs: {} }, api);
    expect([prefs.chosen, prefs.values.view]).toEqual([{}, 'simple']);
    expect(copyOf('u2')).toEqual({ prefs: {}, unsynced: [] });
});

test('usePrefs: a failed save is no error, its key is sent again with the next load and wins until then', async () => {
    const failing = prefsApi(() => Promise.reject(new ApiError(['Request failed (HTTP 500).'], null, 500, 'request_failed')));
    await account({ userKey: 'u1', prefs: { view: 'simple' } }, failing);
    let accepted;
    await act(async () => {
        accepted = prefs.set('view', 'advanced');
    });
    await settle();
    expect([accepted, prefs.values.view, failing.sent]).toEqual([true, 'advanced', [['prefs', { view: 'advanced' }]]]);
    expect(copyOf('u1')).toEqual({ prefs: { view: 'advanced' }, unsynced: ['view'] });
    // The next page load: the server still says "simple", the unconfirmed choice wins and is sent again.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    const api = prefsApi();
    const context = { userKey: 'u1', prefs: { view: 'simple', pageSize: 100 } };
    await account(context, api);
    expect(prefs.chosen).toEqual({ view: 'advanced', pageSize: 100 });
    await settle();
    expect(api.sent).toEqual([['prefs', { view: 'advanced' }]]);
    expect(copyOf('u1')).toEqual({ prefs: { view: 'advanced', pageSize: 100 }, unsynced: [] });
    // Without the server's preferences (they could not be read) the copy counts, and nothing is sent.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    await account({ userKey: 'u1', prefs: null }, api);
    await settle();
    expect([prefs.chosen, api.sent.length]).toEqual([{ view: 'advanced', pageSize: 100 }, 1]);
});

test('usePrefs: logged in as the customer, a change lasts for the page session and is neither stored nor sent', async () => {
    window.localStorage.setItem('runway.c1.prefs', JSON.stringify({ prefs: { view: 'advanced' }, unsynced: ['view'] }));
    const api = prefsApi();
    const context = { userKey: 'c1', prefs: { view: 'simple', homeShortcuts: 'hidden' }, prefsReadOnly: true };
    await account(context, api);
    // The customer's values from the server; the browser's copy plays no part, nothing is resent.
    expect([prefs.chosen, prefs.readOnly]).toEqual([{ view: 'simple', homeShortcuts: 'hidden' }, true]);
    await act(async () => {
        prefs.set('view', 'advanced');
    });
    await settle();
    expect([prefs.values.view, api.sent]).toEqual(['advanced', []]);
    expect(copyOf('c1')).toEqual({ prefs: { view: 'advanced' }, unsynced: ['view'] });
    // Another page of the same session keeps the choice; the customer's own session never sees it.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    await account(context, api);
    expect(prefs.values.view).toBe('advanced');
    resetSessionPrefs();
    await account({ ...context, prefs: { ...context.prefs } }, api);
    expect(prefs.values.view).toBe('simple');
});

test('usePrefs: every part of the page that shows the account follows a change at once', async () => {
    const seen = [];
    const Part = ({ name, context }) => {
        const own = usePrefs(context, null);
        seen.push([name, own.values.view]);
        if (name === 'toolbar') {
            prefs = own;
        }
        return null;
    };
    const context = { userKey: 'u5', prefs: {} };
    await render(createElement('div', null, createElement(Part, { name: 'toolbar', context }), createElement(Part, { name: 'list', context })));
    seen.length = 0;
    await act(async () => {
        prefs.set('view', 'advanced');
    });
    expect(seen.filter(([, view]) => view === 'advanced').map(([name]) => name).sort()).toEqual(['list', 'toolbar']);
});

test('usePrefs: one request at a time; what changes meanwhile goes together after the answer, and no key is lost', async () => {
    // The stand-in reads on arrival and stores on answer, as the server's code without its lock:
    // two requests at once would each store the object they read and drop the other's key.
    const api = prefsApi();
    api.hold = true;
    await account({ userKey: 'u6', prefs: {} }, api);
    await act(async () => {
        prefs.set('view', 'advanced');
        prefs.set('pageSize', 50);
        prefs.set('checklist', 'hidden');
    });
    await settle();
    expect(prefs.chosen).toEqual({ view: 'advanced', pageSize: 50, checklist: 'hidden' });
    expect(api.sent).toEqual([['prefs', { view: 'advanced' }]]);
    expect(copyOf('u6').unsynced).toEqual(['view', 'pageSize', 'checklist']);
    await api.release();
    // The waiting keys go in one request once the answer is there.
    expect(api.sent).toEqual([['prefs', { view: 'advanced' }], ['prefs', { pageSize: 50, checklist: 'hidden' }]]);
    expect(copyOf('u6').unsynced).toEqual(['pageSize', 'checklist']);
    await api.release();
    expect(api.stored).toEqual({ view: 'advanced', pageSize: 50, checklist: 'hidden' });
    expect(copyOf('u6')).toEqual({ prefs: { view: 'advanced', pageSize: 50, checklist: 'hidden' }, unsynced: [] });
    expect(api.sent).toHaveLength(2);
});

test('usePrefs: the same key twice in one handler: the later value is stored, whatever order the server answers in', async () => {
    const api = prefsApi();
    api.hold = true;
    await account({ userKey: 'u7', prefs: { view: 'simple' } }, api);
    api.stored = { view: 'simple' };
    await act(async () => {
        prefs.set('view', 'advanced');
        prefs.set('view', 'simple');
    });
    await settle();
    expect(api.sent).toEqual([['prefs', { view: 'advanced' }]]);
    await api.release('reverse');
    // "advanced" is answered, but the copy holds "simple" by now: not confirmed, sent next.
    expect(api.sent).toEqual([['prefs', { view: 'advanced' }], ['prefs', { view: 'simple' }]]);
    expect(copyOf('u7').unsynced).toEqual(['view']);
    await api.release('reverse');
    expect([api.stored, prefs.values.view, copyOf('u7').unsynced]).toEqual([{ view: 'simple' }, 'simple', []]);
});

test('usePrefs: a key is confirmed only by an answer that holds the value sent; a failure waits for the next change', async () => {
    expect([
        confirmedKeys({ view: 'advanced', pageSize: 50 }, { ...NEVER_CHOSEN, view: 'advanced', pageSize: 25 }, { view: 'advanced', pageSize: 50 }),
        confirmedKeys({ view: 'advanced' }, { ...NEVER_CHOSEN, view: 'advanced' }, { view: 'simple' }),
        confirmedKeys({ confirmRestart: null }, NEVER_CHOSEN, {}),
        confirmedKeys({ view: 'advanced' }, {}, { view: 'advanced' }),
        confirmedKeys({ view: 'advanced' }, null, { view: 'advanced' }),
        confirmedKeys({ theme: 'dark' }, { theme: 'dark' }, { theme: 'dark' }),
    ]).toEqual([['view'], [], ['confirmRestart'], [], [], []]);
    // A server that answers without the value (an empty answer, another value): the key stays unconfirmed.
    const api = prefsApi();
    api.answer = () => Promise.resolve({});
    await account({ userKey: 'u8', prefs: {} }, api);
    await act(async () => {
        prefs.set('view', 'advanced');
    });
    await settle();
    expect(copyOf('u8').unsynced).toEqual(['view']);
    api.answer = () => Promise.resolve({ ...NEVER_CHOSEN, view: 'simple' });
    await act(async () => {
        prefs.set('homeShortcuts', 'hidden');
    });
    await settle();
    // An answer that went through but holds another value is not retried in a loop: the key
    // waits for the next load (below), and the next change goes alone.
    expect([api.sent[1], copyOf('u8').unsynced]).toEqual([['prefs', { homeShortcuts: 'hidden' }], ['view', 'homeShortcuts']]);
    // A failure: the keys wait (no request of their own) and go with the next change.
    api.answer = () => Promise.reject(new ApiError(['Request failed (HTTP 500).'], null, 500, 'request_failed'));
    await act(async () => {
        prefs.set('pageSize', 100);
    });
    await settle();
    expect(api.sent).toHaveLength(3);
    api.answer = null;
    await act(async () => {
        prefs.set('checklist', 'hidden');
    });
    await settle();
    expect(api.sent[3]).toEqual(['prefs', { pageSize: 100, checklist: 'hidden' }]);
    expect([api.sent.length, copyOf('u8').unsynced]).toEqual([4, ['view', 'homeShortcuts']]);
    // The next load sends what is still unconfirmed, in one request.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    await account({ userKey: 'u8', prefs: { ...NEVER_CHOSEN, pageSize: 100, checklist: 'hidden' } }, api);
    await settle();
    expect(api.sent[4]).toEqual(['prefs', { view: 'advanced', homeShortcuts: 'hidden' }]);
    expect([api.sent.length, copyOf('u8').unsynced, prefs.chosen]).toEqual([5, [], { view: 'advanced', homeShortcuts: 'hidden', pageSize: 100, checklist: 'hidden' }]);
});

test('usePrefs: a page that loads while a change is in flight does not send it twice', async () => {
    const api = prefsApi();
    api.hold = true;
    const context = { userKey: 'u9', prefs: {} };
    await account(context, api);
    await act(async () => {
        prefs.set('view', 'advanced');
    });
    await settle();
    // Another part of the page mounts with an api/context read before the change was stored.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    await account({ userKey: 'u9', prefs: { ...NEVER_CHOSEN } }, api);
    await settle();
    expect([prefs.values.view, api.sent]).toEqual(['advanced', [['prefs', { view: 'advanced' }]]]);
    await api.release();
    expect([api.sent.length, copyOf('u9').unsynced, api.stored]).toEqual([1, [], { view: 'advanced' }]);
});
