// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement, useContext } from 'react';
import { createRoot } from 'react-dom/client';
import { clone, demo } from './fixtures';
import { sdkMock } from './sdk-mock';
import { BASENAME, historyStep, withRouter } from './testRouter';

// The Server page (docs/UI-REDESIGN.md section 3.5, WP2.3) on the stand-ins of the SDK and its router:
// the cards and their drawers as ?card=, what each save sends, the resource profile with its
// preview and "Undo", "Show all values", the first-run list and its "Got it", the test webhook.
const FormContext = createContext(null);
const field = type => function Field({ name, label = null, description = null, vertical = undefined }) {
    const form = useContext(FormContext);
    const value = form && form.values ? form.values[name] : undefined;
    return createElement('label', { 'data-vertical': vertical === undefined ? undefined : String(vertical) }, label, createElement('input', {
        name,
        type,
        ...(type === 'checkbox' ? { checked: Boolean(value) } : { value: value === null || value === undefined ? '' : String(value) }),
        onChange: () => null,
        ref: node => {
            if (node) {
                node.oninput = event => form.onFieldChange(name, type === 'checkbox' ? event.target.checked : event.target.value);
            }
        },
    }), description);
};
const toasts = [];
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    withRouter,
    // A parameter that is an element (the package names) is rendered after the text, so that its markup can be read.
    Translate: ({ content, params }) => createElement('span', null, params && Object.keys(params).length
        ? `${content} ${JSON.stringify(params, (key, value) => (value && value.$$typeof ? '<node>' : value))}` : content,
    ...Object.keys(params || {}).filter(name => params[name] && params[name].$$typeof).map(name => createElement('span', { key: name, 'data-param': name }, params[name]))),
    FormFieldText: field('text'),
    FormFieldCheckbox: field('checkbox'),
    FormFieldPassword: field('password'),
    // As the library's Drawer with a form: the fields report what is typed and the errors of the
    // form stand on it; Runway's buttons follow, then the library's Cancel.
    Drawer: ({ isOpen, title, children, form, onClose }) => (isOpen ? createElement('aside', null, title, form
        ? createElement(FormContext.Provider, { value: { values: form.values, onFieldChange: form.onFieldChange } },
            createElement('div', { 'data-form': '', 'data-form-errors': JSON.stringify(form.errors || {}) }, children, ...(form.additionalButtons || []),
                createElement('button', { type: 'button', 'data-rw-action': 'cancel', onClick: () => onClose() }, 'Common.cancel')))
        : children) : null),
    withStatusMessages: Component => props => createElement(Component, {
        statusMessages: { add: toast => { toasts.push(toast); return `toast-${toasts.length}`; }, remove: () => null },
        ...props,
    }),
}));
const { default: Settings } = await import('../../src/frontend/Server');
const { default: Toolchains } = await import('../../src/frontend/Toolchains');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { clearDrafts } = await import('../../src/frontend/lib/draftStore');
const { resetJobMemory } = await import('../../src/frontend/lib/adminJob');
const { resetSessionPrefs } = await import('../../src/frontend/lib/usePrefs');
const fmt = await import('../../src/frontend/lib/fmt');

const original = {
    window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};
let dom;
let root;

const open = path => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: `http://localhost${BASENAME}${path}` });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    // React took the input polyfill of old browsers when it was loaded (before any DOM): it calls attachEvent().
    dom.window.HTMLElement.prototype.attachEvent = () => null;
    dom.window.HTMLElement.prototype.detachEvent = () => null;
    root = createRoot(document.getElementById('root'));
};

beforeEach(() => {
    toasts.length = 0;
    resetJobMemory();
    resetSessionPrefs();
});

afterEach(async () => {
    await act(async () => root.unmount());
    leaveGuard.reset();
    clearDrafts();
    dom.window.close();
    Object.assign(globalThis, original);
    fmt.setLocale(null);
});

const success = data => ({ status: 'success', data });
/** The ranges api/context gives the number fields (A13), as the PHP test checks them. */
const FIELD_LIMITS = {
    settings: { portMin: { min: 1024, max: 65535 }, portMax: { min: 1024, max: 65535 }, memoryMb: { min: 0, max: 1048576 } },
    operations: { min_free_mb: { min: 0, max: 1048576 } },
};
const CONTEXT = { ...demo.admin.context, fieldLimits: FIELD_LIMITS, prefs: { serverSetup: 'dismissed' } };
/** Stubs fetch(): GET answers by path, POSTs wait until the test answers them. `asked` keeps the queries. */
const serve = gets => {
    const posts = [];
    const asked = [];
    const reply = json => ({ status: 200, text: () => Promise.resolve(JSON.stringify(json)) });
    globalThis.fetch = (address, init) => {
        const full = address.slice(address.indexOf('/api/') + 5);
        const path = full.replace(/\?.*$/, '');
        if (init.method === 'POST') {
            return new Promise(resolve => {
                posts.push({ path, body: JSON.parse(init.body), answer: json => resolve(reply(json)) });
            });
        }
        asked.push(full);
        return Promise.resolve(gets[path] ? gets[path]() : success(null)).then(reply);
    };
    return { posts, asked };
};
const ANSWERS = {
    context: () => success(CONTEXT),
    settings: () => success(demo.admin.settings),
    overview: () => success(demo.admin.serverOnly),
    toolchains: () => success(demo.admin.toolchains),
    update: () => success(demo.admin.update),
    metrics: () => success(demo.admin.metrics),
    job: () => success({ ...demo.admin.update.job, log: '' }),
};
const settle = async () => {
    for (let round = 0; round < 5; round += 1) {
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    }
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));
    await settle();
};
const type = async (element, value) => {
    await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
        element.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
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
const here = () => window.location.pathname.slice(BASENAME.length) + window.location.search;
const page = () => document.getElementById('root');
/** The text of a node without the isolation marks around placeholders (lib/format.js isolate()). */
const text = node => node.textContent.replace(/[\u2068\u2069]/g, '');
const drawer = () => page().querySelector('aside');
const card = id => page().querySelector(`[data-rw-card-id="${id}"]`);
const showPage = async (path = '/settings', gets = {}) => {
    open(path);
    const server = serve({ ...ANSWERS, ...gets });
    await act(async () => root.render(createElement(Settings, { baseUrl: BASENAME })));
    await settle();
    return server;
};

test('the page reads the server facts without the domains and shows the health and the policy cards', async () => {
    const server = await showPage();
    expect(server.asked).toContain('overview?server_only=1');
    expect(server.asked.filter(path => path.indexOf('overview') === 0)).toEqual(['overview?server_only=1']);
    expect(server.asked).toContain('metrics?range=1h&summary_only=1');
    expect(server.asked).toContain('toolchains?available=0');
    const grids = Array.from(page().querySelectorAll('[data-rw-grid]')).map(node => node.getAttribute('data-rw-grid'));
    expect(grids).toEqual(['health', 'policies']);
    expect(text(card('build-tools'))).toContain('Server.found {"found":"13","total":"13"}');
    expect(text(card('runway'))).toContain('Home.server.version');
    expect(text(card('webhook'))).toContain('Server.webhook.deliveryFailed');
    // Each card has one button, named by itself and the card's title.
    ['build-tools', 'runway', 'system', 'load', 'ports', 'webhook'].forEach(id => {
        expect([id, card(id).querySelectorAll('button').length]).toEqual([id, 1]);
        expect(card(id).querySelector('button').getAttribute('aria-labelledby').split(' ')).toHaveLength(2);
    });
    // The account ended the first-run list: none.
    expect(page().querySelector('[data-rw-setup]')).toBeNull();
    // The page is called "Server", as in the navigation: the route component is Server, its title Server.title
    // (the route's old title, Settings.title, said "Runway Settings").
    expect(document.title.split(' - ')[0]).toBe('Server.title');
    // "Check again" reads every fact again.
    const before = server.asked.length;
    await click(page().querySelector('[data-rw-action="check-again"]'));
    expect(server.asked.slice(before).map(path => path.replace(/\?.*$/, '')).sort()).toEqual(['metrics', 'overview', 'toolchains', 'update']);
});

test('?card=ports opens its drawer; its save sends the two ports only, and a wrong range marks the field in the drawer', async () => {
    const server = await showPage('/settings?card=ports');
    expect(text(drawer())).toContain('Settings.sectionPorts');
    const port = name => drawer().querySelector(`input[name="${name}"]`);
    expect([port('portMin').value, port('portMax').value]).toEqual(['20000', '29999']);
    // The range under the field comes from api/context.
    expect(text(drawer())).toContain('Ui.rangeBetween {"min":"1,024","max":"65,535"}');
    expect(text(drawer().querySelector('[data-rw-count]'))).toContain('Server.ports.count {"count":"10,000"}');
    await type(port('portMin'), '30000');
    expect(drawer().querySelector('[data-rw-count]')).toBeNull();
    await click(drawer().querySelector('[data-rw-action="save"]'));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['settings', { portMin: 30000 }]]);
    await answerPost(server, 'settings', { status: 'error', errors: { portMax: ['The first port must not be greater than the last port.'] } });
    // The drawer stays open with the server's error under the field.
    expect(here()).toBe('/settings?card=ports');
    expect(JSON.parse(drawer().querySelector('[data-form]').getAttribute('data-form-errors'))).toEqual({ portMax: { e0: 'The first port must not be greater than the last port.' } });
    expect(text(drawer())).toContain('Common.fixErrors');
    await type(port('portMax'), '30999');
    await click(drawer().querySelector('[data-rw-action="save"]'));
    expect(server.posts[1].body).toEqual({ portMin: 30000, portMax: 30999 });
    await answerPost(server, 'settings', success({ ...demo.admin.settings, portMin: 30000, portMax: 30999 }));
    expect(drawer()).toBeNull();
    expect(here()).toBe('/settings');
    expect(text(card('ports'))).toContain('Ui.rangeBetween {"min":"30000","max":"30999"}');
});

test('the resource profile is a radio group: a choice lists the values it changes, "Use these values" fills them in and "Undo" puts them back', async () => {
    const server = await showPage('/settings?card=limits');
    const radios = Array.from(drawer().querySelectorAll('fieldset input[type="radio"]'));
    expect(radios.map(radio => radio.value)).toEqual(['vps', 'standard', 'high', 'custom']);
    expect(radios.every(radio => radio.name === radios[0].name)).toBe(true);
    // The factory limits are no profile.
    expect(radios.filter(radio => radio.checked).map(radio => radio.value)).toEqual(['custom']);
    await click(radios[1]);
    const preview = drawer().querySelector('[data-rw-preview]');
    expect(Array.from(preview.querySelectorAll('[data-rw-change]')).map(node => node.getAttribute('data-rw-change')))
        .toEqual(['memoryMb', 'cpuPercent', 'tasks', 'buildMemoryMb', 'buildCpuPercent', 'buildTasks']);
    expect(Array.from(preview.querySelectorAll('[data-rw-change="buildTasks"] del, [data-rw-change="buildTasks"] ins')).map(node => node.textContent)).toEqual(['4,096', '2,048']);
    // Nothing changed yet: the fields keep their values until "Use these values".
    expect(drawer().querySelector('input[name="memoryMb"]').value).toBe('0');
    await click(preview.querySelector('[data-rw-action="apply-profile"]'));
    expect(drawer().querySelector('[data-rw-preview]')).toBeNull();
    expect(drawer().querySelector('input[name="memoryMb"]').value).toBe('512');
    expect(text(drawer().querySelector('[data-rw-undo]'))).toContain('Settings.presetApplied');
    expect(Array.from(drawer().querySelectorAll('fieldset input[type="radio"]')).filter(radio => radio.checked).map(radio => radio.value)).toEqual(['standard']);
    await click(drawer().querySelector('[data-rw-action="undo-profile"]'));
    expect(drawer().querySelector('input[name="memoryMb"]').value).toBe('0');
    expect(drawer().querySelector('[data-rw-undo]')).toBeNull();
    expect(leaveGuard.isDirty()).toBe(false);
    // Applied and saved: the profile's values that differ, nothing else.
    await click(drawer().querySelectorAll('fieldset input[type="radio"]')[0]);
    await click(drawer().querySelector('[data-rw-action="apply-profile"]'));
    await click(drawer().querySelector('[data-rw-action="save"]'));
    expect(server.posts.map(post => post.body)).toEqual([{ memoryMb: 256, cpuPercent: 50, tasks: 128, buildTimeout: 1800, buildMemoryMb: 1024, buildCpuPercent: 50, buildTasks: 1024 }]);
    expect(text(drawer())).toContain('Server.restartNote');
});

test('the focus stays in the drawer: after "Use these values" on "Undo", described by the applied profile, after "Undo" on the checked profile (review of WP2.3)', async () => {
    await showPage('/settings?card=limits');
    const radios = () => Array.from(drawer().querySelectorAll('fieldset input[type="radio"]'));
    await click(radios()[2]);
    // By keyboard: the focus is on the button, which goes with the preview.
    const useThem = drawer().querySelector('[data-rw-action="apply-profile"]');
    useThem.focus();
    expect(document.activeElement).toBe(useThem);
    await click(useThem);
    expect(useThem.isConnected).toBe(false);
    // "Undo" has the focus, and says which profile was applied (a line of text would send the
    // next Tab of the library's focus trap to the top of the drawer).
    const undo = drawer().querySelector('[data-rw-action="undo-profile"]');
    expect(document.activeElement).toBe(undo);
    const applied = drawer().querySelector('[data-rw-applied]');
    expect(undo.getAttribute('aria-describedby')).toBe(applied.id);
    expect(text(applied)).toContain('Settings.presetApplied');
    await click(undo);
    expect(undo.isConnected).toBe(false);
    // The factory limits are no profile again: "Custom" is checked and has the focus.
    const checked = radios().filter(radio => radio.checked);
    expect(checked.map(radio => radio.value)).toEqual(['custom']);
    expect(document.activeElement).toBe(checked[0]);
});

test('the fields of the resource limits are vertical: in two columns a label beside its field left the range and the hint a column of one word', async () => {
    await showPage('/settings?card=limits');
    // The stand-in of the library's field shows what the drawer asks of it.
    const fields = Array.from(drawer().querySelectorAll('[data-rw-form="limits"] input:not([type="radio"])'));
    expect(fields.map(input => input.name)).toEqual(['memoryMb', 'cpuPercent', 'tasks', 'buildTimeout', 'buildMemoryMb', 'buildCpuPercent', 'buildTasks']);
    expect(fields.map(input => input.closest('label').getAttribute('data-vertical'))).toEqual(Array(7).fill('true'));
});

test('a policy card opened by its address while its values could not be loaded: the drawer says so with "Retry", and becomes the form once they are there (review of WP2.3)', async () => {
    let settingsFail = true;
    const server = await showPage('/settings?card=ports', {
        settings: () => (settingsFail ? { status: 'error', errors: ['The helper did not answer.'] } : success(demo.admin.settings)),
    });
    // The card is an error with "Retry"; the address opens its drawer, which explains instead of staying shut.
    expect(card('ports').querySelector('[data-rw-action="retry"]')).not.toBeNull();
    expect(here()).toBe('/settings?card=ports');
    expect(drawer()).not.toBeNull();
    expect(text(drawer())).toContain('State.loadFailed');
    expect(drawer().querySelectorAll('input')).toHaveLength(0);
    settingsFail = false;
    const before = server.asked.length;
    await click(drawer().querySelector('[data-rw-action="retry"]'));
    expect(server.asked.slice(before)).toContain('settings');
    expect(text(drawer())).not.toContain('State.loadFailed');
    expect([drawer().querySelector('input[name="portMin"]').value, drawer().querySelector('input[name="portMax"]').value]).toEqual(['20000', '29999']);
});

test('the server-wide webhook opened by its address while the helper did not answer for it: no form of defaults, the reason and "Retry" (review of WP2.3)', async () => {
    await showPage('/settings?card=webhook', { settings: () => success({ ...clone(demo.admin.settings), serverNotifications: null }) });
    expect(card('webhook').querySelector('[data-rw-action="retry"]')).not.toBeNull();
    expect(text(drawer())).toContain('State.loadFailed');
    expect(drawer().querySelectorAll('input')).toHaveLength(0);
    expect(drawer().querySelector('[data-rw-action="save"]')).toBeNull();
    // Another policy card of the same answer opens its form.
    await act(async () => {
        window.history.pushState({}, '', `${BASENAME}/settings?card=ports`);
        window.dispatchEvent(new window.PopStateEvent('popstate'));
    });
    await settle();
    expect(drawer().querySelector('input[name="portMin"]')).not.toBeNull();
});

test('"Show all values" lists every value of every policy card on the page, and folds them again', async () => {
    await showPage();
    const toggle = page().querySelector('[data-rw-action="show-values"]');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(page().querySelectorAll('[data-rw-values]')).toHaveLength(0);
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(Array.from(page().querySelectorAll('[data-rw-values]')).map(node => node.getAttribute('data-rw-values')))
        .toEqual(['limits', 'ports', 'plans', 'zerodowntime', 'defaults', 'webhook', 'updates']);
    expect(text(page().querySelector('[data-rw-values="webhook"]'))).toContain('https://localhost/runway-demo-server-hook');
    expect(text(page().querySelector('[data-rw-values="webhook"]'))).not.toContain('secret');
    await click(toggle);
    expect(page().querySelectorAll('[data-rw-values]')).toHaveLength(0);
});

test('the test of the server-wide webhook sends the typed values and reports in the drawer', async () => {
    const server = await showPage('/settings?card=webhook');
    expect(drawer().querySelectorAll('input[type="checkbox"][name="srv_notifications"]')).toHaveLength(1);
    // The server event is offered next to the events of every application.
    expect(text(drawer())).toContain('Operations.events.disk_low');
    await type(drawer().querySelector('input[name="srv_notification_url"]'), 'https://example.com/typed');
    await click(drawer().querySelector('[data-rw-action="test-notification"]'));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['settings/test-notification', { options: {
        notification_url: 'https://example.com/typed', notification_format: 'generic', notification_secret: '', clear_notification_secret: false,
    } }]]);
    await answerPost(server, 'settings/test-notification', success({ ok: true, result: { state: 'succeeded', status: 204 } }));
    expect(text(drawer())).toContain('Operations.testNotificationOk {"status":"204"}');
    expect(here()).toBe('/settings?card=webhook');
    // The last delivery of the stored webhook.
    expect(text(drawer())).toContain('Operations.lastNotification');
});

test('the runway card: "Check now" updates the card, and the drawer has the version, the helper and the last job', async () => {
    let update = demo.admin.update;
    const server = await showPage('/settings?card=runway', { update: () => success(update) });
    expect(text(drawer())).toContain('1.6.0-1');
    expect(text(drawer())).toContain('1.6.0');
    expect(text(drawer().querySelector('[data-rw-last-job]'))).toContain('Common.job.succeeded');
    expect(text(card('runway'))).toContain('Overview.updateCurrent');
    await click(drawer().querySelector('[data-rw-action="check-update"]'));
    expect(server.posts.map(post => post.path)).toEqual(['update/check']);
    const found = { ...clone(demo.admin.update), available: true, latest: { ...demo.admin.update.latest, full: '1.7.0-1' } };
    update = found;
    await answerPost(server, 'update/check', success(found));
    expect(text(card('runway'))).toContain('Overview.updateFound {"version":"1.7.0-1"}');
    expect(drawer().querySelector('[data-rw-action="self-update"]')).not.toBeNull();
});

test('the runway card before the first background job: no job row and no "View job"; a state this version does not know stays raw (review of WP6.3)', async () => {
    // The helper's job slot answers {state: "none"} until the first toolchain, dependency or update job.
    await showPage('/settings?card=runway', { job: () => success({ job: 'admin', state: 'none', log: '' }) });
    expect(text(drawer())).toContain('Overview.checkNow');
    expect([drawer().querySelector('[data-rw-last-job]'), drawer().querySelector('[data-rw-action="view-job"]')]).toEqual([null, null]);
    expect(text(drawer())).not.toContain('Common.job.');
    await act(async () => root.unmount());
    dom.window.close();
    // A state of a newer helper: the row, with the helper's word instead of a key built from it.
    await showPage('/settings?card=runway', { job: () => success({ job: 'admin', state: 'paused', title: 'Install Go', queued_at: 1, log: '' }) });
    const row = drawer().querySelector('[data-rw-last-job]');
    expect(text(row)).toContain('paused');
    expect(text(row)).not.toContain('Common.job.');
    expect(drawer().querySelector('[data-rw-action="view-job"]')).not.toBeNull();
});

test('the build tools card: the packages with their state, and "Install missing" asks with the missing ones', async () => {
    const missing = { ...demo.admin.toolchains, buildDeps: { ...demo.admin.toolchains.buildDeps, git: false } };
    const server = await showPage('/settings', { toolchains: () => success(missing) });
    expect(card('build-tools').querySelector('button').getAttribute('data-rw-action')).toBe('install-missing');
    await click(card('build-tools').querySelector('button'));
    expect(here()).toBe('/settings?card=build-tools');
    const packages = Array.from(drawer().querySelectorAll('[data-rw-package]'));
    expect(packages).toHaveLength(13);
    expect(packages.filter(node => node.getAttribute('data-rw-found') === 'false').map(node => node.getAttribute('data-rw-package'))).toEqual(['git']);
    // The badge of the card names the package as the drawer does: under lang="en", never translated (review of WP2.3).
    expect(Array.from(card('build-tools').querySelectorAll('[data-rw-packages] [lang="en"][translate="no"]')).map(node => node.textContent)).toEqual(['git']);
    // Package names stay English words under any language (capitals, direction).
    expect(drawer().querySelector('[data-rw-package="git"] [lang="en"]').getAttribute('dir')).toBe('ltr');
    await click(drawer().querySelector('[data-rw-action="build-deps"]'));
    const question = page().querySelector('[role="dialog"]');
    expect(Array.from(question.querySelectorAll('[data-rw-names] li')).map(node => node.textContent)).toEqual(['git']);
    await click(question.querySelector('[data-rw-confirm="cancel"]') || question.querySelector('[data-cancel]'));
    expect(server.posts).toEqual([]);
});

test('the first-run list heads the page while the server is not ready; "Got it" ends it for the account', async () => {
    const context = { ...CONTEXT, userKey: 'k1', prefs: { serverSetup: null } };
    const server = await showPage('/settings', { context: () => success(context) });
    const setup = page().querySelector('[data-rw-setup]');
    expect(Array.from(setup.querySelectorAll('[data-rw-setup-item]')).map(node => [node.getAttribute('data-rw-setup-item'), node.getAttribute('data-rw-done')]))
        .toEqual([['buildTools', 'true'], ['runtime', 'true'], ['profile', 'false'], ['customers', 'false']]);
    expect(text(setup)).toContain('Ui.doneOf {"done":"2","total":"4"}');
    // The step of an open item opens its card.
    await click(setup.querySelector('[data-rw-action="setup-profile"]'));
    expect(here()).toBe('/settings?card=limits');
    const closed = historyStep();
    await click(drawer().querySelector('[data-rw-action="cancel"]'));
    await act(async () => closed);
    await settle();
    expect(here()).toBe('/settings');
    await click(page().querySelector('[data-rw-action="setup-got-it"]'));
    expect(page().querySelector('[data-rw-setup]')).toBeNull();
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['prefs', { serverSetup: 'dismissed' }]]);
});

test('a customer gets the page for administrators with the way back, and no request of the cards', async () => {
    const server = await showPage('/settings', { context: () => success({ ...CONTEXT, isAdmin: false }), settings: () => ({ status: 'error', errors: ['Access denied'], code: 'access_denied' }) });
    expect(page().querySelector('[data-rw-state="denied"]')).not.toBeNull();
    expect(page().querySelector('[data-rw-card-id]')).toBeNull();
    expect(server.asked.filter(path => /^(overview|toolchains|update|metrics|job)/.test(path))).toEqual([]);
});

test('Toolchains says in one line that a build tool is missing and leads to its card', async () => {
    open('/toolchains');
    const missing = { ...demo.admin.toolchains, buildDeps: { ...demo.admin.toolchains.buildDeps, cmake: false, git: false } };
    serve({ ...ANSWERS, context: () => success(demo.admin.context), toolchains: () => success(missing) });
    await act(async () => root.render(createElement(Toolchains, { baseUrl: BASENAME })));
    await settle();
    const line = page().querySelector('[data-rw-action="open-build-tools"]');
    expect(line).not.toBeNull();
    expect(text(page())).toContain('Home.server.buildToolsMissing {"names":"<node>"}');
    // The package names: the list of the language, each name under lang="en" and never translated (review of WP2.3).
    const names = page().querySelector('[data-param="names"] [data-rw-packages]');
    expect(text(names)).toBe('cmake and git');
    expect(Array.from(names.querySelectorAll('[lang="en"][translate="no"][dir="ltr"]')).map(node => node.textContent)).toEqual(['cmake', 'git']);
    // The dependency panels are cards of the Server page now.
    expect(page().querySelector('[data-rw-action="build-deps"]')).toBeNull();
    expect(page().querySelector('[data-rw-action="isolation-deps"]')).toBeNull();
});
