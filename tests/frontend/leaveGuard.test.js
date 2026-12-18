// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement, useContext, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { answers, demo } from './fixtures';
import { sdkMock } from './sdk-mock';
import { BASENAME, historyStep, navigate, withRouter } from './testRouter';
import { clearDraft, clearDrafts, draftCount, draftKey, hasDraft, readDraft, saveDraft } from '../../src/frontend/lib/draftStore';

// The leave guard (docs/UI-REDESIGN.md sections 2.2 and 8.5): one question whichever way out of
// unsaved work is taken, and the drafts underneath it. First the guard itself on jsdom, then
// the hook of a form, then whole pages on a stand-in of the SDK's router.
const FormContext = createContext(null);
const field = type => function Field({ name }) {
    const form = useContext(FormContext);
    const value = form && form.values ? form.values[name] : undefined;
    return createElement('input', {
        name,
        type,
        ...(type === 'checkbox' ? { checked: Boolean(value) } : { value: value === null || value === undefined ? '' : String(value) }),
        onChange: () => null,
        // See the Input of sdk-mock.js: React does not hear jsdom's typing, the stand-in listens itself.
        ref: node => {
            if (node) {
                node.oninput = event => form.onFieldChange(name, type === 'checkbox' ? event.target.checked : event.target.value);
            }
        },
    });
};
const toasts = [];
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    withRouter,
    // A router link: the address the browser would show, and a click that navigates without loading a page.
    RouterLink: ({ to, children, className }) => createElement('a', {
        href: BASENAME + to,
        className,
        onClick: event => {
            event.preventDefault();
            navigate(to);
        },
    }, children),
    // A form whose fields report what is typed, and tabs that can be clicked.
    Form: ({ children, values, onFieldChange, onSubmit, submitButton }) => createElement(FormContext.Provider, { value: { values, onFieldChange } },
        createElement('div', { 'data-form': '' }, children,
            submitButton ? createElement('button', { type: 'button', disabled: submitButton.disabled, onClick: () => onSubmit(values) }, submitButton.children) : null)),
    FormFieldText: field('text'),
    FormFieldCheckbox: field('checkbox'),
    // As the library's Drawer with a form (a card drawer of the Server page): the fields report what is
    // typed, Runway's buttons follow, then the library's Cancel.
    Drawer: ({ isOpen, title, children, form, onClose }) => (isOpen ? createElement('aside', null, title, form
        ? createElement(FormContext.Provider, { value: { values: form.values, onFieldChange: form.onFieldChange } },
            createElement('div', { 'data-form': '' }, children, ...(form.additionalButtons || []),
                createElement('button', { type: 'button', 'data-rw-action': 'cancel', onClick: () => onClose() }, 'Common.cancel')))
        : children) : null),
    // As the library's Tabs: a tab's own onClick takes the place of the library's handler (which would call onActivate).
    Tab: ({ title, onClick, onActivate, children, 'data-rw-tab': id }) => createElement('section', { 'data-tab-panel': '' },
        createElement('button', { 'data-tab': '', 'data-rw-tab': id, onClick: () => (onClick ? onClick() : onActivate()) }, title), children),
    withStatusMessages: Component => props => createElement(Component, {
        statusMessages: { add: toast => { toasts.push(toast); return `toast-${toasts.length}`; }, remove: () => null },
        ...props,
    }),
}));
const {
    capturesFirst, createLeaveGuard, leaveGuard, useLeaveGuard, IDENTITY_PARAMS,
} = await import('../../src/frontend/lib/useLeaveGuard');
const { default: LeaveGuard } = await import('../../src/frontend/ui/LeaveGuard');
const { resetJobMemory } = await import('../../src/frontend/lib/adminJob');
const { default: DraftNotice } = await import('../../src/frontend/ui/DraftNotice');
const { default: Domain } = await import('../../src/frontend/Domain');
const { default: Settings } = await import('../../src/frontend/Server');
const fmt = await import('../../src/frontend/lib/fmt');

const BASE_URL = BASENAME;
const original = {
    window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};
let dom;
let root;

// Every step through the history, also one that the guard keeps from the routers: counted in the
// capture phase by a listener that is older than any guard, so it hears each popstate first.
let pops = 0;
const open = path => {
    dom = new JSDOM('<!doctype html><html><head><title>Runway - Plesk</title></head><body>'
        + '<nav><ul class="pul-breadcrumbs__list"></ul></nav><aside id="panel-nav"></aside><div id="root"></div></body></html>',
    { pretendToBeVisual: true, url: `http://localhost${BASENAME}${path}` });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    // React took the input polyfill of old browsers when it was loaded (before any DOM): it calls
    // attachEvent() on a focused field, and detachEvent() on it when a later test moves the focus.
    dom.window.HTMLElement.prototype.attachEvent = () => null;
    dom.window.HTMLElement.prototype.detachEvent = () => null;
    pops = 0;
    dom.window.addEventListener('popstate', () => {
        pops += 1;
    }, true);
    root = createRoot(document.getElementById('root'));
};

beforeEach(() => {
    open('/domain?site_id=1');
    toasts.length = 0;
});

afterEach(async () => {
    await act(async () => root.unmount());
    leaveGuard.reset();
    clearDrafts();
    dom.window.close();
    Object.assign(globalThis, original);
    fmt.setLocale(null);
});

const here = () => window.location.pathname.slice(BASENAME.length) + window.location.search;
const url = path => new URL(`http://localhost${BASENAME}${path}`);
/** An anchor somewhere in the document; `seen` collects the clicks a router (or the browser) would get. */
const link = (parent, href, seen, attributes = {}) => {
    const anchor = document.createElement('a');
    anchor.setAttribute('href', href);
    Object.keys(attributes).forEach(name => anchor.setAttribute(name, attributes[name]));
    anchor.textContent = 'link';
    anchor.addEventListener('click', event => {
        event.preventDefault();
        seen.push(href);
    });
    parent.appendChild(anchor);
    return anchor;
};
const press = (element, init = {}) => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));
/** Waits until jsdom has taken `count` more steps through the history (they are asynchronous), and the listeners after them. */
const steps = count => new Promise(resolve => {
    const target = pops + count;
    const check = () => setTimeout(pops >= target ? resolve : check, pops >= target ? 0 : 1);
    check();
});
/** A router as the SDK's and the panel's are: a popstate listener of the ordinary phase, older than the guard. */
const routerEar = () => {
    const heard = [];
    window.addEventListener('popstate', () => heard.push(here()));
    return heard;
};

// ---------------------------------------------------------------------------------------------
// The guard
// ---------------------------------------------------------------------------------------------

test('a link that leaves unsaved work is held back until "Leave": Runway\'s own, the breadcrumb and the panel\'s', () => {
    const guard = createLeaveGuard();
    const remove = guard.install(window);
    const seen = [];
    // What a router would see: a listener below the document, in the capture phase as React's.
    const routerSaw = [];
    document.body.addEventListener('click', event => routerSaw.push(event.target.getAttribute('href')), true);
    const own = link(document.getElementById('root'), `${BASENAME}/overview`, seen);
    const crumb = link(document.querySelector('.pul-breadcrumbs__list'), `${BASENAME}/overview`, seen);
    const panel = link(document.getElementById('panel-nav'), '/admin/customer/list?context=customers', seen);

    // Nothing unsaved: every link works as always.
    press(own);
    expect([seen.length, guard.asking()]).toEqual([1, false]);

    const source = guard.register({ dirty: true });
    for (const anchor of [own, crumb, panel]) {
        seen.length = 0;
        routerSaw.length = 0;
        expect(press(anchor)).toBe(false);
        // Caught before any router: nothing navigated, the question is open.
        expect([seen, routerSaw, guard.asking()]).toEqual([[], [], true]);
        guard.answer(false);
        expect([seen, guard.asking(), guard.isDirty()]).toEqual([[], false, true]);
        // Asked again, and "Leave" makes the same click once more, which the guards let through.
        press(anchor);
        expect(guard.asking()).toBe(true);
        guard.answer(true);
        expect([seen, routerSaw, guard.asking(), guard.passing()]).toEqual([[anchor.getAttribute('href')], [anchor.getAttribute('href')], false, true]);
        guard.sync();
        expect(guard.passing()).toBe(false);
    }
    source.remove();
    remove();
    // Without the guards nothing is caught any more.
    seen.length = 0;
    press(own);
    expect(seen).toHaveLength(1);
});

test('links that do not take the page away are left alone', () => {
    const guard = createLeaveGuard();
    guard.install(window);
    guard.register({ dirty: true });
    const seen = [];
    const parent = document.getElementById('root');
    const untouched = [
        link(parent, 'https://docs.example/runway', seen, { target: '_blank' }),
        link(parent, `${BASENAME}/api/app/log-download?site_id=1`, seen, { download: 'app.log' }),
        link(parent, '#section', seen),
        link(parent, `${BASENAME}/domain?site_id=1#top`, seen),
        link(parent, 'mailto:admin@example.com', seen),
        // The same page with another filter: nothing of a form is lost.
        link(parent, `${BASENAME}/domain?site_id=1&range=24h`, seen),
    ];
    untouched.forEach(anchor => press(anchor));
    expect([seen.length, guard.asking()]).toEqual([untouched.length, false]);
    // A click that opens a new tab or window, or that somebody already handled.
    const other = link(parent, `${BASENAME}/overview`, seen);
    seen.length = 0;
    press(other, { ctrlKey: true });
    press(other, { metaKey: true });
    press(other, { shiftKey: true });
    press(other, { button: 1 });
    expect([seen.length, guard.asking()]).toEqual([4, false]);
    // Another application is another page, whatever else the address says.
    expect(IDENTITY_PARAMS).toEqual(['site_id', 'dom_id', 'domain']);
    press(link(parent, `${BASENAME}/domain?site_id=2`, seen));
    expect(guard.asking()).toBe(true);
});

test('what counts as leaving: another page always, a parameter only for the form that lives under it', () => {
    const guard = createLeaveGuard();
    guard.install(window);
    const from = url('/domain?site_id=1&tab=settings');
    const page = guard.register({ dirty: true });
    expect(guard.leaves(from, url('/overview'))).toBe(true);
    expect(guard.leaves(from, url('/domain?site_id=2&tab=settings'))).toBe(true);
    expect(guard.leaves(from, url('/domain?dom_id=9&site_id=1&tab=settings'))).toBe(true);
    expect(guard.leaves(from, null)).toBe(true);
    expect(guard.leaves(from, new URL('https://example.com/'))).toBe(true);
    // A form of the whole page stays through a tab change; a form inside a tab does not.
    expect(guard.leaves(from, url('/domain?site_id=1&tab=logs'))).toBe(false);
    const inTab = guard.register({ dirty: true, params: ['tab'] });
    expect(guard.leaves(from, url('/domain?site_id=1&tab=logs'))).toBe(true);
    expect(guard.leaves(from, url('/domain?site_id=1'))).toBe(true);
    expect(guard.leaves(from, url('/domain?site_id=1&tab=settings&lines=1000'))).toBe(false);
    // Only dirty forms count.
    inTab.update({ dirty: false });
    expect(guard.leaves(from, url('/domain?site_id=1&tab=logs'))).toBe(false);
    page.update({ dirty: false });
    expect(guard.isDirty()).toBe(false);
});

test('navigation in code asks first, and a queued save or a running bulk action counts as unsaved work', () => {
    const guard = createLeaveGuard();
    guard.install(window);
    const went = [];
    expect(guard.attempt(url('/overview'), () => went.push('clean'))).toBe(true);
    // Not a form: a save that waits for a deployment, a bulk action in flight.
    const queue = guard.register({ dirty: true });
    expect(guard.attempt(url('/overview'), () => went.push('first'), () => went.push('cancelled first'))).toBe(false);
    expect([went, guard.asking()]).toEqual([['clean'], true]);
    // A second way out while the question is open: the answer is for the last one.
    expect(guard.attempt(url('/settings'), () => went.push('second'))).toBe(false);
    expect(went).toEqual(['clean', 'cancelled first']);
    guard.answer(true);
    expect(went).toEqual(['clean', 'cancelled first', 'second']);
    // While that leave is on its way nothing asks again.
    expect(guard.attempt(url('/toolchains'), () => went.push('passing'))).toBe(true);
    guard.sync();
    expect(guard.attempt(url('/overview'), () => went.push('asked again'))).toBe(false);
    guard.answer(false);
    // Inside the page nothing is lost: no question.
    expect(guard.attempt(url('/domain?site_id=1&tab=logs'), () => went.push('tab'))).toBe(true);
    queue.update({ dirty: false });
    expect(guard.attempt(url('/overview'), () => went.push('done'))).toBe(true);
    expect(went.slice(-3)).toEqual(['passing', 'tab', 'done']);
    // An answer without a question does nothing.
    guard.answer(true);
    expect(guard.passing()).toBe(false);
});

test('the question names what is lost: a source\'s message, and its own title only while every unsaved source has one', () => {
    const guard = createLeaveGuard();
    expect([guard.message(), guard.title()]).toEqual([null, null]);
    // A running bulk action: nothing unsaved, its own question.
    const batch = guard.register({ dirty: true, message: 'Home.bulk.leave', title: 'Home.bulk.leaveTitle' });
    expect([guard.message(), guard.title()]).toEqual(['Home.bulk.leave', 'Home.bulk.leaveTitle']);
    // A dirty form as well: "Leave without saving?" again (the default title), the batch's message stays.
    const form = guard.register({ dirty: true });
    expect([guard.message(), guard.title()]).toEqual(['Home.bulk.leave', null]);
    form.update({ dirty: false });
    expect(guard.title()).toBe('Home.bulk.leaveTitle');
    batch.update({ dirty: false });
    expect([guard.message(), guard.title()]).toEqual([null, null]);
    form.remove();
    batch.remove();
});

test('beforeunload asks only while something is unsaved', () => {
    const guard = createLeaveGuard();
    guard.install(window);
    const unload = () => {
        const event = new window.Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
    };
    expect(unload()).toBe(false);
    const source = guard.register({ dirty: false });
    expect(unload()).toBe(false);
    source.update({ dirty: true });
    expect(unload()).toBe(true);
    // After "Leave" the browser must not ask a second time.
    guard.attempt(null, () => null);
    guard.answer(true);
    expect(unload()).toBe(false);
    guard.sync();
    expect(unload()).toBe(true);
    source.update({ dirty: false });
    expect(unload()).toBe(false);
    source.update({ dirty: true });
    source.remove();
    expect(unload()).toBe(false);
});

test('the window is asked whether its capture listeners run first', () => {
    // jsdom runs them first, as the DOM standard says; Chrome runs the window's in the order they were added.
    expect(capturesFirst(window)).toBe(true);
    const listeners = [];
    const older = {
        addEventListener: (type, listener) => listeners.push(listener),
        removeEventListener: (type, listener) => listeners.splice(listeners.indexOf(listener), 1),
        dispatchEvent: event => listeners.forEach(listener => listener(event)),
        Event: function Event(type) {
            this.type = type;
        },
    };
    expect([capturesFirst(older), listeners]).toEqual([false, []]);
    // A target that cannot say is treated as an older one.
    expect(capturesFirst({ addEventListener: () => { throw new Error('no'); }, removeEventListener: () => null })).toBe(false);
    expect(capturesFirst({})).toBe(false);
});

test('Back inside the page without the Navigation API: heard before the routers, taken back unseen, and the page asks', async () => {
    window.history.replaceState({ idx: 0 }, '', `${BASENAME}/domain?site_id=1`);
    window.history.pushState({ idx: 1 }, '', `${BASENAME}/domain?site_id=1&tab=settings`);
    const heard = routerEar();
    const guard = createLeaveGuard();
    guard.install(window);
    const form = guard.register({ dirty: true, params: ['tab'] });

    // Back: the address has moved before anybody could ask. The guard keeps the step from the
    // routers and goes forward again, unseen too: nothing on the page unmounted.
    let done = steps(2);
    window.history.back();
    await done;
    expect([here(), guard.asking(), guard.restoring(), heard]).toEqual(['/domain?site_id=1&tab=settings', true, false, []]);
    // "Cancel": the page is where it was.
    guard.answer(false);
    expect([here(), guard.asking(), guard.restoring()]).toEqual(['/domain?site_id=1&tab=settings', false, false]);

    // Back again, and "Leave": now the step is taken, the routers follow it, and nothing asks about it.
    done = steps(2);
    window.history.back();
    await done;
    expect([guard.asking(), heard]).toEqual([true, []]);
    done = steps(1);
    guard.answer(true);
    await done;
    expect([here(), guard.asking(), guard.passing(), heard]).toEqual(['/domain?site_id=1', false, true, ['/domain?site_id=1']]);
    guard.sync();

    // Forward is the same question (the form is still dirty in this test).
    done = steps(2);
    window.history.forward();
    await done;
    expect([here(), guard.asking(), heard.length]).toEqual(['/domain?site_id=1', true, 1]);
    guard.answer(false);
    // A clean form: Back is Back.
    form.update({ dirty: false });
    done = steps(1);
    window.history.forward();
    await done;
    expect([here(), guard.asking(), heard]).toEqual(['/domain?site_id=1&tab=settings', false, ['/domain?site_id=1', '/domain?site_id=1&tab=settings']]);
});

test('Back to another route without the Navigation API: taken back unseen as well, so the panel cannot reload the document', async () => {
    window.history.replaceState({ idx: 0 }, '', `${BASENAME}/overview`);
    window.history.pushState({ idx: 1 }, '', `${BASENAME}/domain?site_id=1`);
    const heard = routerEar();
    const guard = createLeaveGuard();
    guard.install(window);
    guard.register({ dirty: true });
    let done = steps(2);
    window.history.back();
    await done;
    expect([here(), guard.asking(), guard.restoring(), heard]).toEqual(['/domain?site_id=1', true, false, []]);
    done = steps(1);
    guard.answer(true);
    await done;
    expect([here(), heard]).toEqual(['/overview', ['/overview']]);
});

test('on an engine that runs listeners in the order they were added, the routers have followed: only a step inside the page is taken back', async () => {
    window.history.replaceState({ idx: 0 }, '', `${BASENAME}/overview`);
    window.history.pushState({ idx: 1 }, '', `${BASENAME}/domain?site_id=1`);
    window.history.pushState({ idx: 2 }, '', `${BASENAME}/domain?site_id=1&tab=settings`);
    const heard = routerEar();
    const guard = createLeaveGuard();
    guard.install(window, { order: 'registration' });
    guard.register({ dirty: true, params: ['tab'] });
    // Inside the page: the routers saw the step and see the way back; the forms take their draft back.
    let done = steps(2);
    window.history.back();
    await done;
    expect([here(), guard.asking(), guard.restoring(), heard]).toEqual(['/domain?site_id=1&tab=settings', true, true, ['/domain?site_id=1', '/domain?site_id=1&tab=settings']]);
    guard.answer(false);
    expect(guard.restoring()).toBe(false);
    // Another route is not reversed: the panel's router would reload the document on the way
    // back. No question: the forms keep their drafts instead (below).
    done = steps(1);
    window.history.go(-2);
    await done;
    await new Promise(resolve => setTimeout(resolve, 20));
    expect([here(), guard.asking(), guard.restoring()]).toEqual(['/overview', false, false]);
});

test('on an older engine, when the browser asked already (the panel tried to reload), the guard does not ask again', async () => {
    window.history.replaceState({ idx: 0 }, '', `${BASENAME}/domain?site_id=1`);
    window.history.pushState({ idx: 1 }, '', `${BASENAME}/domain?site_id=1&tab=settings`);
    const guard = createLeaveGuard();
    guard.install(window, { order: 'registration' });
    guard.register({ dirty: true, params: ['tab'] });
    // The panel's router follows the step and reloads the document: the browser asks, the user stays.
    let prompted = 0;
    const panel = () => {
        const event = new window.Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        prompted += event.defaultPrevented ? 1 : 0;
        window.removeEventListener('popstate', panel);
    };
    window.addEventListener('popstate', panel);
    const done = steps(2);
    window.history.back();
    await done;
    expect([prompted, here(), guard.asking(), guard.restoring()]).toEqual([1, '/domain?site_id=1&tab=settings', false, true]);
    // The forms take their drafts back when the page is rendered again; then nothing waits any more.
    guard.sync();
    expect(guard.restoring()).toBe(false);
    // Without the browser's question the guard asks, when its step back has arrived.
    const asked = steps(2);
    window.history.back();
    await asked;
    expect([prompted, guard.asking()]).toEqual([1, true]);
    guard.sync();
    expect(guard.restoring()).toBe(true);
    guard.answer(false);
    expect(guard.restoring()).toBe(false);
});

test('the guard\'s own step back is not taken for a way out where the browser has the Navigation API', async () => {
    window.history.replaceState({ idx: 0 }, '', `${BASENAME}/domain?site_id=1`);
    window.history.pushState({ idx: 1 }, '', `${BASENAME}/domain?site_id=1&tab=settings`);
    const listeners = [];
    window.navigation = {
        addEventListener: (type, listener) => listeners.push(listener),
        removeEventListener: () => null,
        traverseTo: () => ({ committed: Promise.resolve(), finished: Promise.resolve() }),
    };
    // A browser fires "navigate" for a step through the history, also for history.go(); a step
    // the user takes without an activation of the page cannot be cancelled.
    const prevented = [];
    const go = window.history.go.bind(window.history);
    window.history.go = delta => {
        const event = {
            navigationType: 'traverse', cancelable: true, prevented: false,
            destination: { url: `http://localhost${BASENAME}/domain?site_id=1&tab=settings`, key: 'k', sameDocument: true },
            preventDefault() {
                this.prevented = true;
            },
        };
        listeners.forEach(listener => listener(event));
        prevented.push(event.prevented);
        go(delta);
    };
    const guard = createLeaveGuard();
    guard.install(window);
    guard.register({ dirty: true, params: ['tab'] });
    const done = steps(2);
    go(-1);
    await done;
    expect([here(), guard.asking(), prevented]).toEqual(['/domain?site_id=1&tab=settings', true, [false]]);
    guard.answer(false);
    delete window.navigation;
});

test('with the Navigation API a step through the history is cancelled before anything changes', () => {
    const listeners = [];
    const traversed = [];
    window.navigation = {
        addEventListener: (type, listener) => listeners.push([type, listener]),
        removeEventListener: (type, listener) => listeners.splice(listeners.findIndex(item => item[1] === listener), 1),
        traverseTo: key => {
            traversed.push(key);
            return { committed: Promise.resolve(), finished: Promise.resolve() };
        },
    };
    const guard = createLeaveGuard();
    const remove = guard.install(window);
    expect(listeners.map(item => item[0])).toEqual(['navigate']);
    const step = (to, more = {}) => {
        const event = {
            navigationType: 'traverse', cancelable: true, prevented: false,
            destination: { url: `http://localhost${BASENAME}${to}`, key: `key:${to}`, sameDocument: true },
            preventDefault() {
                this.prevented = true;
            },
            ...more,
        };
        listeners[0][1](event);
        return event.prevented;
    };
    // Nothing unsaved.
    expect(step('/overview')).toBe(false);
    const form = guard.register({ dirty: true, params: ['tab'] });
    // Another route, and another tab under which the form lives: cancelled, then asked.
    expect(step('/overview')).toBe(true);
    expect([guard.asking(), traversed]).toEqual([true, []]);
    guard.answer(false);
    expect(step('/domain?site_id=1&tab=logs')).toBe(true);
    guard.answer(true);
    // "Leave" repeats the step, and that one passes.
    expect(traversed).toEqual(['key:/domain?site_id=1&tab=logs']);
    expect(step('/domain?site_id=1&tab=logs')).toBe(false);
    guard.sync();
    // Not for the guard: a step inside the page that loses nothing, a link or a reload (their
    // own guards), a step the browser does not let a page cancel, a step to another document.
    expect(step('/domain?site_id=1&lines=1000')).toBe(false);
    expect(step('/overview', { navigationType: 'push' })).toBe(false);
    expect(step('/overview', { navigationType: 'reload' })).toBe(false);
    expect(step('/overview', { cancelable: false })).toBe(false);
    expect(step('/overview', { destination: { url: 'http://localhost/admin/home', key: 'k', sameDocument: false } })).toBe(false);
    expect(guard.asking()).toBe(false);
    form.remove();
    remove();
    expect(listeners).toEqual([]);
});

// ---------------------------------------------------------------------------------------------
// Drafts and the hook of a form
// ---------------------------------------------------------------------------------------------

test('a draft is kept in memory under the account, the domain and the form', () => {
    const key = draftKey('u1', 7, 'settings');
    expect(key).toBe('u1/7/settings');
    expect(draftKey('', 'server', 'settings')).toBe('/server/settings');
    expect(draftKey('a/b', '1', 'x')).not.toBe(draftKey('a', 'b/1', 'x'));
    expect([hasDraft(key), readDraft(key), draftCount()]).toEqual([false, null, 0]);
    saveDraft(key, { env: 'SECRET=1' });
    saveDraft(draftKey('u1', 8, 'settings'), { env: 'B=2' });
    saveDraft(draftKey('u2', 7, 'settings'), { env: 'C=3' });
    expect([hasDraft(key), readDraft(key), draftCount()]).toEqual([true, { env: 'SECRET=1' }, 3]);
    // Another account, another domain, another form: nothing of this one.
    expect(readDraft(draftKey('u2', 7, 'settings'))).toEqual({ env: 'C=3' });
    expect(readDraft(draftKey('u1', 7, 'operations'))).toBeNull();
    saveDraft(key, { env: 'SECRET=2' });
    expect(readDraft(key)).toEqual({ env: 'SECRET=2' });
    // Nothing to keep is not kept.
    saveDraft('', { a: 1 });
    saveDraft(draftKey('u1', 9, 'settings'), null);
    expect(draftCount()).toBe(3);
    clearDraft(key);
    expect([hasDraft(key), draftCount()]).toEqual([false, 2]);
    clearDrafts();
    expect(draftCount()).toBe(0);
    // In memory only: the values hold secrets.
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
});

const KEY = draftKey('', '1', 'probe');
const PARAMS = ['tab'];
let probe;
const Form = ({ initial = 'saved' }) => {
    const [value, setValue] = useState(initial);
    const guard = useLeaveGuard(value !== initial, { params: PARAMS, draft: { key: KEY, values: { value }, restore: kept => setValue(kept.value) } });
    probe = { value, setValue, guard };
    return createElement('div', null,
        guard.draft ? createElement(DraftNotice, { onRestore: guard.restoreDraft, onDiscard: guard.discardDraft }) : null,
        createElement('output', null, value));
};
const Host = ({ show = true }) => createElement('div', null, show ? createElement(Form) : null, createElement(LeaveGuard));
const mount = async (props = {}) => {
    await act(async () => root.render(createElement(Host, props)));
    return document.getElementById('root');
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));
};
const buttons = (scope, text) => Array.from(scope.querySelectorAll('button')).filter(button => button.textContent === text);
const dialog = scope => scope.querySelector('[role="dialog"]');

test('a form that goes away dirty without "Leave" offers its values when it is back', async () => {
    await mount();
    expect([leaveGuard.isDirty(), probe.guard.draft]).toEqual([false, false]);
    await act(async () => probe.setValue('typed'));
    expect(leaveGuard.isDirty()).toBe(true);
    // The part of the page that holds the form goes away (a failed render, a way out nobody guards).
    await mount({ show: false });
    expect([leaveGuard.isDirty(), readDraft(KEY)]).toEqual([false, { value: 'typed' }]);
    let page = await mount();
    expect([probe.value, probe.guard.draft]).toEqual(['saved', true]);
    const notice = page.querySelector('[data-rw-draft]');
    expect(notice.textContent).toContain('Ui.draft.text');
    expect(Array.from(notice.querySelectorAll('button')).map(button => button.textContent)).toEqual(['Ui.draft.restore', 'Ui.discard']);
    await click(buttons(notice, 'Ui.draft.restore')[0]);
    expect([probe.value, probe.guard.draft, hasDraft(KEY), leaveGuard.isDirty()]).toEqual(['typed', false, false, true]);
    expect(page.querySelector('[data-rw-draft]')).toBeNull();

    // Again, and this time it is discarded.
    await mount({ show: false });
    page = await mount();
    await click(buttons(page.querySelector('[data-rw-draft]'), 'Ui.discard')[0]);
    expect([probe.value, probe.guard.draft, hasDraft(KEY), leaveGuard.isDirty()]).toEqual(['saved', false, false, false]);
    // A clean form leaves nothing behind.
    await mount({ show: false });
    expect(draftCount()).toBe(0);
});

test('the question of the page: "Cancel" keeps everything, "Leave" goes and keeps no draft', async () => {
    const page = await mount();
    await act(async () => probe.setValue('typed'));
    const went = [];
    await act(async () => {
        leaveGuard.attempt(url('/overview'), () => went.push('left'));
    });
    const question = dialog(page);
    expect(question.textContent).toContain('Confirm.leave.title');
    expect(question.textContent).toContain('Confirm.leave.body');
    // "Cancel" first, then the verb; never "OK".
    expect(Array.from(question.querySelectorAll('[data-rw-confirm]')).map(button => [button.getAttribute('data-rw-confirm'), button.textContent]))
        .toEqual([['cancel', 'Common.cancel'], ['confirm', 'Confirm.leave.action']]);
    await click(question.querySelector('[data-rw-confirm="cancel"]'));
    expect([dialog(page), went, probe.value]).toEqual([null, [], 'typed']);

    await act(async () => {
        leaveGuard.attempt(url('/overview'), () => went.push('left'));
    });
    await click(dialog(page).querySelector('[data-rw-confirm="confirm"]'));
    expect([dialog(page), went]).toEqual([null, ['left']]);
    // The form goes away because the user said so: nothing is offered later.
    await mount({ show: false });
    expect(draftCount()).toBe(0);
    await mount();
    expect([probe.value, probe.guard.draft]).toEqual(['saved', false]);
});

const SavingForm = () => {
    const [saved, setSaved] = useState('saved');
    const [value, setValue] = useState(saved);
    const guard = useLeaveGuard(value !== saved, { params: PARAMS, draft: { key: KEY, values: { value }, restore: kept => setValue(kept.value) } });
    // As every form on its successful save path: settle() first, then the new baseline.
    probe = { value, setValue, guard, save: () => {
        guard.settle();
        setSaved(value);
    } };
    return createElement('div', null,
        guard.draft ? createElement(DraftNotice, { onRestore: guard.restoreDraft, onDiscard: guard.discardDraft }) : null,
        createElement('output', null, value));
};
const savingHost = (show = true) => createElement('div', null, show ? createElement(SavingForm) : null, createElement(LeaveGuard));

test('a save takes the draft kept from before away with its notice: "Restore" can never write older values over it', async () => {
    // Values left behind earlier (a way out that no guard covered).
    saveDraft(KEY, { value: 'old' });
    await act(async () => root.render(savingHost()));
    const page = document.getElementById('root');
    expect([probe.guard.draft, page.querySelector('[data-rw-draft]') === null]).toEqual([true, false]);
    // The notice is ignored: something else is typed and saved.
    await act(async () => probe.setValue('new'));
    expect([leaveGuard.isDirty(), draftCount()]).toEqual([true, 1]);
    await act(async () => probe.save());
    expect([probe.value, probe.guard.draft, page.querySelector('[data-rw-draft]') === null, draftCount(), leaveGuard.isDirty()]).toEqual(['new', false, true, 0, false]);
    // The page mounts the form again after a save: nothing is offered then either.
    await act(async () => root.render(savingHost(false)));
    await act(async () => root.render(savingHost()));
    expect([probe.guard.draft, page.querySelector('[data-rw-draft]') === null, draftCount()]).toEqual([false, true, 0]);
    // A save without a draft from before changes nothing else.
    await act(async () => probe.setValue('newer'));
    await act(async () => probe.save());
    expect([probe.guard.draft, draftCount(), leaveGuard.isDirty()]).toEqual([false, 0, false]);
});

test('on an older engine, after a Back that the guard took back, the form has its values again without a question', async () => {
    window.history.replaceState({ idx: 0 }, '', `${BASENAME}/domain?site_id=1`);
    window.history.pushState({ idx: 1 }, '', `${BASENAME}/domain?site_id=1&tab=settings`);
    // The page's guard is the one installed first: as on an engine whose routers hear popstate before it.
    const older = leaveGuard.install(window, { order: 'registration' });
    const page = await mount();
    await act(async () => probe.setValue('typed'));
    // Back: both routers have followed, the tab (and the form in it) is gone ...
    const done = steps(2);
    await act(async () => {
        window.history.back();
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await mount({ show: false });
    expect(readDraft(KEY)).toEqual({ value: 'typed' });
    await act(async () => {
        await done;
    });
    // ... and comes back when the guard has gone forward again.
    await mount();
    expect([here(), probe.value, probe.guard.draft, hasDraft(KEY)]).toEqual(['/domain?site_id=1&tab=settings', 'typed', false, false]);
    expect(page.querySelector('[data-rw-draft]')).toBeNull();
    expect(dialog(page).textContent).toContain('Confirm.leave.title');
    await click(dialog(page).querySelector('[data-rw-confirm="cancel"]'));
    expect([leaveGuard.isDirty(), leaveGuard.restoring()]).toEqual([true, false]);
    await mount({ show: false });
    older();
});

// ---------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------

const success = data => ({ status: 'success', data });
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
        asked.push(path);
        return Promise.resolve(gets[path] ? gets[path]() : success(null)).then(reply);
    };
    return { posts, asked };
};
const settle = async () => {
    for (let round = 0; round < 4; round += 1) {
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    }
};
const type = async (element, value) => {
    await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
        element.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
};
/** The application page of the running demo application; `view`: the account's mode (the old console of these tests is its Advanced mode). */
const domainPage = async ({ view = 'advanced', edit = null } = {}) => {
    const app = answers('running');
    if (edit) {
        edit(app);
    }
    const server = serve({
        context: () => success({ ...demo.admin.context, prefs: view ? { view } : {} }),
        app: () => success(app.app),
        'app/status': () => success(app.status),
        'app/operations': () => success(app.operations),
        'app/schedules': () => success(app.schedules),
        'app/isolation': () => success(app.isolation),
        'app/logs': () => success({ log: 'listening on 127.0.0.1:3001' }),
    });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
    await settle();
    return { page: document.getElementById('root'), server };
};
/** The words of a tab without the mark of unsaved changes that the Settings tab may carry (WP5.2). */
const tabTitle = button => button.textContent.replace('Ui.unsaved', '');
const tabButton = (page, title) => Array.from(page.querySelectorAll('[data-tab]')).find(button => tabTitle(button) === title);
/** The tab whose content is rendered (only the active one has any). */
const openTab = page => Array.from(page.querySelectorAll('[data-tab-panel]')).filter(panel => panel.children.length > 1)
    .map(panel => tabTitle(panel.querySelector('[data-tab]')))[0];
/** The save button of the console's save bar (WP5.2), or null while the bar is not there. */
const barSave = page => page.querySelector('[data-rw-save-bar] [data-rw-action="save"]');
const goBack = async () => {
    const done = historyStep();
    await act(async () => {
        window.history.back();
        await done;
    });
    await settle();
};

test('the application page opens the tab its address names, and a reload keeps it', async () => {
    // The tabs of the console (WP5.1); the ids of the old page are mapped onto them.
    const titles = { overview: 'Console.tab.overview', deployments: 'Card.notifications.deployments', logs: 'Domain.logs.title', tasks: 'App.group.tasks', settings: 'Domain.form.title' };
    for (const [value, title, address] of [['settings', titles.settings], ['logs', titles.logs], ['deployments', titles.deployments], ['tasks', titles.tasks],
        ['project', titles.deployments], ['operations', titles.deployments], ['schedules', titles.tasks], ['status', titles.overview],
        // The old Help tab is the help drawer over the Overview tab (the mode, which only the tab chose before
        // the account's preference is known, goes into the address).
        ['help', titles.overview, '/domain?site_id=1&task=help&view=advanced']]) {
        await act(async () => root.unmount());
        dom.window.close();
        open(`/domain?site_id=1&tab=${value}`);
        const { page } = await domainPage();
        expect([value, openTab(page)]).toEqual([value, title]);
        if (address) {
            expect(here()).toBe(address);
        }
    }
});

test('a tab is a new entry of the history: the address follows, Back returns to the tab before', async () => {
    const { page, server } = await domainPage();
    expect([here(), openTab(page)]).toEqual(['/domain?site_id=1', 'Console.tab.overview']);
    // The log is not asked for while its tab is closed.
    expect(server.asked).not.toContain('app/logs');
    const start = window.history.length;
    await click(tabButton(page, 'Domain.logs.title'));
    await settle();
    expect([here(), openTab(page), window.history.length - start]).toEqual(['/domain?site_id=1&tab=logs', 'Domain.logs.title', 1]);
    expect(server.asked).toContain('app/logs');
    expect(page.textContent).toContain('listening on 127.0.0.1:3001');
    await click(tabButton(page, 'Domain.form.title'));
    await settle();
    expect([here(), openTab(page), window.history.length - start]).toEqual(['/domain?site_id=1&tab=settings', 'Domain.form.title', 2]);
    await goBack();
    expect([here(), openTab(page)]).toEqual(['/domain?site_id=1&tab=logs', 'Domain.logs.title']);
    await goBack();
    expect([here(), openTab(page)]).toEqual(['/domain?site_id=1', 'Console.tab.overview']);
    expect(dialog(page)).toBeNull();
});

test('unsaved settings of the console: another tab keeps them, the breadcrumb asks the one question (a dirty console and the breadcrumb)', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&tab=settings');
    const { page, server } = await domainPage();
    const appRoot = () => page.querySelector('input[name="appRoot"]');
    const stored = appRoot().value;
    expect(leaveGuard.isDirty()).toBe(false);
    await type(appRoot(), 'apps/other');
    expect(leaveGuard.isDirty()).toBe(true);
    // The save bar names the section; the Settings tab is marked.
    expect(page.querySelector('[data-rw-save-bar-title]').textContent).toContain('Console.saveBar.unsaved');
    expect(page.querySelector('[data-rw-tab-unsaved]')).not.toBeNull();

    // Another tab does not take the form away (it is the page's, section 6.3): no question, the values stay.
    await click(tabButton(page, 'Domain.logs.title'));
    await settle();
    expect([dialog(page), here(), openTab(page), leaveGuard.isDirty()]).toEqual([null, '/domain?site_id=1&tab=logs', 'Domain.logs.title', true]);
    await click(tabButton(page, 'Domain.form.title'));
    await settle();
    expect([dialog(page), appRoot().value]).toEqual([null, 'apps/other']);

    // The page has no link of its own back to the home (WP2.1): the way back is the breadcrumb
    // that the SDK renders into the panel's header, outside of Runway's own tree.
    expect(page.querySelector(`a[href="${BASENAME}/overview"]`)).toBeNull();
    const seen = [];
    const crumb = link(document.querySelector('.pul-breadcrumbs__list'), `${BASENAME}/overview`, seen);
    await click(crumb);
    expect([dialog(page).textContent.includes('Confirm.leave.title'), seen]).toEqual([true, []]);
    await click(dialog(page).querySelector('[data-rw-confirm="cancel"]'));
    expect([dialog(page), appRoot().value, server.posts, here()]).toEqual([null, 'apps/other', [], '/domain?site_id=1&tab=settings']);

    // "Leave": the breadcrumb's click goes on, nothing is saved and nothing is kept as a draft.
    await click(crumb);
    await click(dialog(page).querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    expect([seen, server.posts, draftCount()]).toEqual([[`${BASENAME}/overview`], [], 0]);
    expect(stored).not.toBe('apps/other');
});

test('unsaved settings of the console and the browser\'s Back (a dirty console and Back): Back between tabs keeps them, Back out of the page asks', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/overview');
    // The page was reached from the home: Back leaves it.
    window.history.replaceState({ idx: 0 }, '', `${BASENAME}/overview`);
    window.history.pushState({ idx: 1 }, '', `${BASENAME}/domain?site_id=1`);
    const { page } = await domainPage();
    await click(tabButton(page, 'Domain.form.title'));
    await settle();
    const appRoot = () => page.querySelector('input[name="appRoot"]');
    await type(appRoot(), 'apps/other');
    // Back to the Overview tab: the page stays, and so do the values (no question).
    await goBack();
    expect([here(), openTab(page), dialog(page), leaveGuard.isDirty()]).toEqual(['/domain?site_id=1', 'Console.tab.overview', null, true]);
    await click(tabButton(page, 'Domain.form.title'));
    await settle();
    expect(appRoot().value).toBe('apps/other');
    // Back to the overview of the tab before, then once more out of the page: jsdom has no Navigation
    // API, so the step is taken and taken back before the router heard of it, and the guard asks.
    await goBack();
    const done = steps(2);
    await act(async () => {
        window.history.back();
        await done;
    });
    await settle();
    expect(here()).toBe('/domain?site_id=1');
    expect(dialog(page).textContent).toContain('Confirm.leave.title');
    await click(dialog(page).querySelector('[data-rw-confirm="cancel"]'));
    await click(tabButton(page, 'Domain.form.title'));
    await settle();
    expect([leaveGuard.isDirty(), appRoot().value, page.querySelector('[data-rw-draft]')]).toEqual([true, 'apps/other', null]);
});

test('a save is not "leaving": the console is clean as soon as the save went through', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&tab=settings');
    const { page, server } = await domainPage();
    await type(page.querySelector('input[name="appRoot"]'), 'apps/other');
    expect(leaveGuard.isDirty()).toBe(true);
    await click(barSave(page));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/save', { site_id: '1', appRoot: 'apps/other', apply: 'auto' }]]);
    // While the request runs nothing is asked: the values are on their way (as in a card drawer, section 5.6).
    expect(leaveGuard.isDirty()).toBe(false);
    await act(async () => {
        server.posts[0].answer(success({ message: 'Saved. A deployment was started.', job: { state: 'queued' } }));
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    // The page stays on the form (no jump to the log since WP3.1: the header shows the deployment), and asks nothing.
    expect([dialog(page), here(), leaveGuard.isDirty(), draftCount(), barSave(page)]).toEqual([null, '/domain?site_id=1&tab=settings', false, 0, null]);
    // The result is a toast, said once by the page's live region (the toast itself has no role then).
    expect(toasts.map(toast => [toast.intent, toast.message])).toEqual([['success', 'Saved. A deployment was started.']]);
    expect(Object.prototype.hasOwnProperty.call(toasts[0], 'role') && toasts[0].role === undefined).toBe(true);
    expect(page.querySelector('[data-rw-page] > [data-rw-live]').textContent).toBe('Saved. A deployment was started.');
});

test('a card drawer of the Server page asks before a link takes unsaved values away; the job drawer opens over it without a question', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/settings?card=ports');
    resetJobMemory();
    const running = { state: 'running', title_key: 'build_deps', title_params: {}, queued_at: '2026-12-15T10:00:00+00:00', started_at: '2026-12-15T10:00:01+00:00', log: 'Job started: build-deps' };
    serve({ context: () => success(demo.admin.context), settings: () => success(demo.admin.settings), job: () => success(running) });
    await act(async () => root.render(createElement(Settings, { baseUrl: BASE_URL })));
    await settle();
    const page = document.getElementById('root');
    const port = () => page.querySelector('input[name="portMin"]');
    expect(leaveGuard.isDirty()).toBe(false);
    await type(port(), '4100');
    expect(leaveGuard.isDirty()).toBe(true);
    // The typed value is the stored one again: nothing is unsaved.
    await type(port(), String(demo.admin.settings.portMin));
    expect(leaveGuard.isDirty()).toBe(false);
    await type(port(), '4100');
    // The job drawer of the navigation is no way out: it opens and closes over the card's drawer without a question.
    await click(page.querySelector('[data-rw-job]'));
    await settle();
    expect([dialog(page), here(), page.querySelectorAll('aside').length]).toEqual([null, '/settings?card=ports&job=1', 2]);
    const closed = historyStep();
    await click(page.querySelector('aside [data-rw-close]'));
    await act(async () => closed);
    await settle();
    expect([dialog(page), here(), page.querySelectorAll('aside').length, port().value, leaveGuard.isDirty()]).toEqual([null, '/settings?card=ports', 1, '4100', true]);
    // A link of Runway's navigation ("Applications") takes the drawer away: it asks.
    await click(page.querySelector(`nav a[href="${BASENAME}/overview"]`));
    expect(dialog(page).textContent).toContain('Confirm.leave.title');
    expect(here()).toBe('/settings?card=ports');
    await click(dialog(page).querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    expect(here()).toBe('/overview');
});

/** The page goes away without "Leave" (a way out that no guard covers, a part that failed to render), and is opened again. */
const leaveUnnoticed = async path => {
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    window.history.replaceState(window.history.state, '', `${BASENAME}${path}`);
};
const answerPost = async (server, path, json) => {
    const post = server.posts.filter(item => item.path === path).pop();
    await act(async () => {
        post.answer(json);
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    return post;
};

test('the domain settings: after a save that went through, the values left behind earlier are no longer offered', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&tab=settings');
    let { page } = await domainPage();
    const appRoot = () => page.querySelector('input[name="appRoot"]');
    const stored = appRoot().value;
    await type(appRoot(), `${stored}-fb`);
    await leaveUnnoticed('/domain?site_id=1&tab=settings');
    expect(draftCount()).toBe(1);
    const again = await domainPage();
    page = again.page;
    const { server } = again;
    const noNotice = () => page.querySelector('[data-rw-draft]') === null;
    expect([noNotice(), appRoot().value]).toEqual([false, stored]);
    // The notice is ignored: something else is typed and saved.
    await type(appRoot(), `${stored}-new`);
    await click(barSave(page));
    expect(server.posts.map(post => [post.path, post.body.appRoot])).toEqual([['app/save', `${stored}-new`]]);
    await answerPost(server, 'app/save', success({ message: 'Saved.' }));
    // The console is clean with the server's answer: no notice, no draft, nothing unsaved.
    expect([noNotice(), draftCount(), leaveGuard.isDirty(), dialog(page) === null, here()]).toEqual([true, 0, false, true, '/domain?site_id=1&tab=settings']);
    expect(page.querySelectorAll('[data-rw-draft] button')).toHaveLength(0);
});

/** The isolation policy of the demo application turned on, so that its paths are fields. */
const isolationOn = app => {
    app.isolation.options.enabled = true;
};
const PANEL_FORMS = [
    // the address, the field, a value that a save would send as the stored one, another value, the endpoint of the save, its answer,
    // how it is saved (the console's bar, the isolation's own confirmed button, the Tasks tab's bar), the answers' edit
    {
        // The card of a section with several cards opens its part (WP5.2).
        path: 'tab=settings&section=history', field: 'history_limit', same: ' 20 ', other: '21', endpoint: 'app/operations',
        answer: app => success(app.operations), save: async page => click(barSave(page)),
    },
    {
        // The Tasks tab of the console (WP5.3) with the row of the address open; its own save bar.
        path: 'tab=tasks&item=1', field: 'schedules[0][timeout]', same: '60 ', other: '61', endpoint: 'app/schedules', answer: app => success(app.schedules),
        save: async page => click(barSave(page)),
    },
    {
        path: 'tab=settings&section=isolation', field: 'writable_paths', same: 'tmp, logs, storage, uploads', other: 'tmp', endpoint: 'app/isolation',
        answer: () => success(null), edit: isolationOn,
        save: async page => {
            await click(page.querySelector('[data-rw-isolation-save] [data-rw-action="save"]'));
            await click(dialog(page).querySelector('[data-rw-confirm="confirm"]'));
        },
    },
];

for (const panel of PANEL_FORMS) {
    test(`${panel.endpoint}: unsaved means "a save would send something else", and a save takes the values left behind earlier away`, async () => {
        await act(async () => root.unmount());
        dom.window.close();
        open(`/domain?site_id=1&${panel.path}`);
        let { page } = await domainPage({ edit: panel.edit || null });
        const input = () => page.querySelector(`[name="${panel.field}"]`);
        // The same value in another spelling (spaces, a number as text, a list with commas) is not unsaved.
        await type(input(), panel.same);
        expect(leaveGuard.isDirty()).toBe(false);
        await type(input(), panel.other);
        expect(leaveGuard.isDirty()).toBe(true);
        await leaveUnnoticed(`/domain?site_id=1&${panel.path}`);
        expect(draftCount()).toBe(1);
        const again = await domainPage({ edit: panel.edit || null });
        page = again.page;
        const { server } = again;
        const noNotice = () => page.querySelector('[data-rw-draft]') === null;
        expect(noNotice()).toBe(false);
        await type(input(), panel.other);
        await panel.save(page, input());
        expect(server.posts.map(post => post.path)).toEqual([panel.endpoint]);
        await answerPost(server, panel.endpoint, panel.answer(answers('running')));
        expect([noNotice(), draftCount(), leaveGuard.isDirty(), dialog(page) === null]).toEqual([true, 0, false, true]);
    });
}

test('the server settings: a card saves its own keys only, and a save that went through takes the values left behind earlier away', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/settings?card=ports');
    serve({ context: () => success(demo.admin.context), settings: () => success(demo.admin.settings) });
    await act(async () => root.render(createElement(Settings, { baseUrl: BASE_URL })));
    await settle();
    let page = document.getElementById('root');
    const port = () => page.querySelector('input[name="portMin"]');
    await type(port(), '4100');
    await leaveUnnoticed('/settings?card=ports');
    expect(draftCount()).toBe(1);
    const server = serve({ context: () => success(demo.admin.context), settings: () => success(demo.admin.settings) });
    await act(async () => root.render(createElement(Settings, { baseUrl: BASE_URL })));
    await settle();
    page = document.getElementById('root');
    expect(page.querySelector('[data-rw-draft]') === null).toBe(false);
    await type(port(), '4200');
    await click(page.querySelector('aside [data-rw-action="save"]'));
    // Only the keys of the card that changed: api/settings keeps every other value.
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['settings', { portMin: 4200 }]]);
    await answerPost(server, 'settings', success({ ...demo.admin.settings, portMin: 4200 }));
    expect([page.querySelector('[data-rw-draft]') === null, draftCount(), leaveGuard.isDirty(), here()]).toEqual([true, 0, false, '/settings']);
    // The card is still there, under the closed drawer.
    expect(page.querySelector('[data-rw-card-id="ports"]')).not.toBeNull();
});

test('an action that starts a build does not switch to the build log while the open tab holds unsaved changes', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&tab=settings');
    const { page, server } = await domainPage();
    const appRoot = () => page.querySelector('input[name="appRoot"]');
    const stored = appRoot().value;
    await type(appRoot(), 'apps/other');
    await click(buttons(page, 'Domain.actions.deploy')[0]);
    expect(server.posts.map(post => [post.path, post.body.op])).toEqual([['app/control', 'deploy']]);
    toasts.length = 0;
    await answerPost(server, 'app/control', success({ message: 'Build started.' }));
    // The build runs and says so; the page stays where the user is, and asks nothing.
    expect([dialog(page) === null, here(), appRoot().value, leaveGuard.isDirty()]).toEqual([true, '/domain?site_id=1&tab=settings', 'apps/other', true]);
    expect(toasts.map(toast => [toast.intent, toast.message])).toEqual([['success', 'Build started.']]);
    // Without unsaved changes the page stays as well (WP3.1): the Advanced mode shows a running
    // deployment inline in its header, and nothing opens or moves by itself (section 6.4).
    await type(appRoot(), stored);
    expect(leaveGuard.isDirty()).toBe(false);
    await click(buttons(page, 'Domain.actions.deploy')[0]);
    await answerPost(server, 'app/control', success({ message: 'Build started.', job: { state: 'queued', title_key: 'deploy_build' } }));
    expect([dialog(page) === null, here(), page.textContent.indexOf('Task.progress.title')]).toEqual([true, '/domain?site_id=1&tab=settings', -1]);
});

test('the application page opens by domain name: the first request names the domain, every later one its id', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?domain=gotest.local&tab=logs');
    const app = answers('running');
    serve({
        context: () => success(demo.admin.context),
        app: () => success(app.app),
        'app/status': () => success(app.status),
        'app/operations': () => success(app.operations),
        'app/schedules': () => success(app.schedules),
        'app/isolation': () => success(app.isolation),
        'app/logs': () => success({ log: 'listening on 127.0.0.1:3001' }),
    });
    const stub = globalThis.fetch;
    const addresses = [];
    globalThis.fetch = (address, init) => {
        addresses.push(address.slice(address.indexOf('/api/') + 5));
        return stub(address, init);
    };
    await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
    await settle();
    const page = document.getElementById('root');
    const id = app.app.domain.id;
    expect(addresses.filter(address => address.indexOf('app?') === 0)).toEqual(['app?domain=gotest.local']);
    // The log of the open tab is asked for by id, as is everything after the first answer.
    expect(addresses.some(address => address.indexOf(`app/logs?site_id=${id}&`) === 0)).toBe(true);
    expect(addresses.filter(address => address.indexOf('app') === 0 && address.indexOf('app?') !== 0).every(address => address.indexOf(`site_id=${id}`) !== -1)).toBe(true);
    expect([openTab(page), here()]).toEqual(['Domain.logs.title', '/domain?domain=gotest.local&tab=logs']);
});

test('a page opened by domain name reloads by id: a save, and a domain renamed meanwhile, never ask by name again', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?domain=gotest.local&tab=settings');
    const app = answers('running');
    const id = app.app.domain.id;
    const server = serve({
        context: () => success(demo.admin.context),
        app: () => success(app.app),
        'app/status': () => success(app.status),
        'app/operations': () => success(app.operations),
        'app/schedules': () => success(app.schedules),
        'app/isolation': () => success(app.isolation),
    });
    const stub = globalThis.fetch;
    const addresses = [];
    let renamed = false;
    globalThis.fetch = (address, init) => {
        const asked = address.slice(address.indexOf('/api/') + 5);
        addresses.push(asked);
        // Once renamed, the old name is unknown to the server; the id still is.
        if (renamed && asked.indexOf('app?domain=') === 0) {
            return Promise.resolve({ status: 200, text: () => Promise.resolve(JSON.stringify({ status: 'error', errors: ['Not found.'], code: 'not_found', params: {} })) });
        }
        return stub(address, init);
    };
    await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
    await settle();
    const page = document.getElementById('root');
    const appRoot = () => page.querySelector('input[name="appRoot"]');
    renamed = true;
    await type(appRoot(), 'apps/other');
    await click(barSave(page));
    expect(server.posts.map(post => [post.path, post.body.site_id])).toEqual([['app/save', String(id)]]);
    await answerPost(server, 'app/save', success({ message: 'Saved.' }));
    expect(addresses.filter(address => address.indexOf('app?') === 0)).toEqual(['app?domain=gotest.local', `app?site_id=${id}`]);
    expect([page.querySelector('[data-rw-state]'), here()]).toEqual([null, '/domain?domain=gotest.local&tab=settings']);
});

test('a domain name the server does not know is "not found or not yours", like an unknown id', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?domain=nope.example');
    serve({
        context: () => success(demo.admin.context),
        app: () => ({ status: 'error', errors: ['The domain was not found.'], code: 'not_found', params: {} }),
    });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
    await settle();
    const page = document.getElementById('root');
    expect(page.querySelector('[data-rw-state]').getAttribute('data-rw-state')).toBe('notFound');
    expect(page.querySelector('[role="alert"]').textContent).toBe('Ui.notFoundUi.backToApplications');
});
