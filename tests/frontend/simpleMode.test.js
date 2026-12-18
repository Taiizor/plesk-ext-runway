// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createContext, createElement, useContext } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';
import { BASENAME, historyStep, withRouter } from './testRouter';

// The file sorts after leaveGuard.test.js and pages.test.js on purpose: a route component keeps the
// withStatusMessages of the first file that imports it (withPage() runs when the module loads), and
// those files collect the page's toasts through their own.
// The application page of WP3.1 (docs/UI-REDESIGN.md sections 2.4, 2.5, 5.1 to 5.5 and 6.1): the mode
// and its resolution, the status hero for every state and both roles, the actions with their
// questions, simple mode's groups and checklist, and the Advanced console (its tabs since WP5.1 to WP5.3).
// A form whose fields report what is typed (as in leaveGuard.test.js): the console's forms.
const FormContext = createContext(null);
const field = kind => function Field({ name }) {
    const form = useContext(FormContext);
    const value = form && form.values ? form.values[name] : undefined;
    return createElement('input', {
        name,
        type: kind,
        ...(kind === 'checkbox' ? { checked: Boolean(value) } : { value: value === null || value === undefined ? '' : String(value) }),
        onChange: () => null,
        ref: node => {
            if (node) {
                node.oninput = event => form.onFieldChange(name, kind === 'checkbox' ? event.target.checked : event.target.value);
            }
        },
    });
};
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    withRouter,
    Form: ({ children, values, onFieldChange }) => createElement(FormContext.Provider, { value: { values, onFieldChange } }, createElement('div', { 'data-form': '' }, children)),
    FormFieldText: field('text'),
    FormFieldCheckbox: field('checkbox'),
}));
const { default: Domain } = await import('../../src/frontend/Domain');
const { default: StatusHero } = await import('../../src/frontend/app/StatusHero');
const { pendingCards } = await import('../../src/frontend/app/pending');
const { deployCardAction } = await import('../../src/frontend/app/SimpleView');
const { modeChanges, rawTab, resolveMode } = await import('../../src/frontend/app/mode');
const { badgeWords, causeSentence, copyDetails } = await import('../../src/frontend/app/causes');
const { CARD_REASON_TEXT, CAUSE_TEXT, HEALTH_TEXT, HERO_STATE_TEXT } = await import('../../src/frontend/app/texts');
const { targetChanges } = await import('../../src/frontend/app/useHeroActions');
const { appActions } = await import('../../src/frontend/lib/actions');
const { describeApp } = await import('../../src/frontend/lib/appStatus');
const { CONSUMER_REASONS } = await import('../../src/frontend/lib/catalogue');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { resetSessionPrefs } = await import('../../src/frontend/lib/usePrefs');
const { clearDrafts } = await import('../../src/frontend/lib/draftStore');
const { answers, clone, demo, merge, processDown, STATUS, variant } = await import('./fixtures/index.js');

const BASE_URL = BASENAME;
const original = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT };
let dom;
let root;

const open = path => {
    dom = new JSDOM('<!doctype html><title>Plesk Obsidian</title><div id="root"></div>', { pretendToBeVisual: true, url: `http://localhost${BASENAME}${path}` });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    root = createRoot(document.getElementById('root'));
};

beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    resetSessionPrefs();
    open('/domain?site_id=1');
});

afterEach(async () => {
    await act(async () => root.unmount());
    leaveGuard.reset();
    clearDrafts();
    dom.window.close();
    Object.assign(globalThis, original);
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
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));
};
const type = async (element, value) => {
    await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
        element.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
};
const here = () => window.location.pathname.slice(BASENAME.length) + window.location.search;
const page = () => document.getElementById('root');
const dialog = () => page().querySelector('[role="dialog"]');

/** The application page of a demo application; `prefs`: the account's choices (api/context). */
const appPage = async ({ key = 'running', role = 'admin', prefs = null, status = null, app = null, userKey = null, extra = {} } = {}) => {
    const base = status || app ? variant(key, { status, app, role }) : answers(key, role);
    const context = { ...clone(demo[role].context), ...(prefs ? { prefs } : {}), ...(userKey ? { userKey } : {}) };
    const server = serve({
        context: () => success(context),
        app: () => success(base.app),
        'app/status': () => success(base.status),
        'app/operations': () => success(base.operations),
        'app/schedules': () => success(base.schedules),
        'app/isolation': () => success(base.isolation),
        'app/logs': () => success({ log: 'Could not open input file: artisan' }),
        ...extra,
    });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
    await settle();
    return { server, base };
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

// The mode -----------------------------------------------------------------------------------

test('the mode: the address, then a tab of the console, then the account, then Simple; unknown while the context loads', () => {
    expect(resolveMode({ view: 'advanced', prefsReady: true, prefView: 'simple' })).toBe('advanced');
    expect(resolveMode({ view: 'simple', tab: 'logs', prefsReady: true, prefView: 'advanced' })).toBe('simple');
    expect(resolveMode({ tab: 'logs', prefsReady: true, prefView: 'simple' })).toBe('advanced');
    // An old tab id and a name of the new console both count; a value nobody knows does not.
    expect(resolveMode({ tab: 'deployments', prefsReady: false })).toBe('advanced');
    expect(resolveMode({ tab: 'nonsense', prefsReady: true, prefView: 'simple' })).toBe('simple');
    expect(resolveMode({ prefsReady: true, prefView: 'advanced' })).toBe('advanced');
    expect(resolveMode({ prefsReady: true, prefView: 'simple' })).toBe('simple');
    expect(resolveMode({ prefsReady: false })).toBe(null);
    expect(resolveMode({ prefsReady: false, contextFailed: true })).toBe('simple');
    expect([rawTab('?site_id=1&tab=logs'), rawTab('?site_id=1'), rawTab('')]).toEqual(['logs', null, null]);
    // The switch keeps the place, not the drawers; going to Simple takes the console's place away.
    expect(modeChanges('advanced')).toEqual({ view: 'advanced', card: null, task: null });
    expect(modeChanges('simple')).toEqual({
        view: 'simple', card: null, task: null, tab: null, section: null, list: null, type: null, item: null, release: null, deployment: null,
    });
    // A link of the page changes only what its target names; a tab of the old console leaves an explicit Simple.
    expect(targetChanges({ place: 'tab', query: { site_id: 1, tab: 'project' } }, { view: 'simple' })).toEqual({ tab: 'project', view: null });
    expect(targetChanges({ place: 'drawer', query: { site_id: 1, task: 'logs', source: 'deploy' } }, { view: 'simple' })).toEqual({ task: 'logs', source: 'deploy' });
});

test('every account starts in Simple mode: the hero, the groups and the switch, the domain as the title', async () => {
    await appPage();
    expect(page().querySelector('[data-rw-app]').getAttribute('data-rw-app')).toBe('simple');
    expect(page().querySelector('[data-rw-hero="simple"]')).not.toBeNull();
    expect(page().querySelector('[data-rw-mode-switch]').getAttribute('data-rw-mode-switch')).toBe('simple');
    expect(page().querySelector('[data-rw-mode="simple"]').getAttribute('aria-pressed')).toBe('true');
    expect(Array.from(page().querySelectorAll('[data-rw-grid]')).map(node => node.getAttribute('data-rw-grid'))).toEqual(['tasks', 'essentials', 'features', 'admin', 'danger']);
    // The old console is not on the page; no h1 of Runway's own (the panel's header is the page's heading).
    expect(page().querySelector('[data-rw-legacy]')).toBeNull();
    expect(page().querySelectorAll('h1')).toHaveLength(0);
    expect(document.title.split(' - ')[0]).toBe('gotest.local');
});

test('the account\'s Advanced mode, a tab of the address and the view of the address', async () => {
    await appPage({ prefs: { view: 'advanced' } });
    expect(page().querySelector('[data-rw-app]').getAttribute('data-rw-app')).toBe('advanced');
    expect(page().querySelector('[data-rw-hero="compact"]')).not.toBeNull();
    // The console opens on its Overview tab (WP5.1); the old panels of legacy/ are gone since WP5.3.
    expect(page().querySelector('[data-rw-console-tab="overview"]')).not.toBeNull();
    expect(page().querySelector('[data-rw-legacy]')).toBeNull();
    // The compact header has no next step and no technical details (the Overview tab has them); one set of actions.
    expect(page().querySelector('[data-rw-next]')).toBeNull();
    expect(page().querySelector('[data-rw-hero="compact"] [data-rw-details]')).toBeNull();
    expect(page().querySelector('[data-rw-console-tab="overview"] [data-rw-details]')).not.toBeNull();
    expect(page().querySelectorAll('[data-rw-action="restart"]')).toHaveLength(1);
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&view=simple');
    await appPage({ prefs: { view: 'advanced' } });
    expect(page().querySelector('[data-rw-app]').getAttribute('data-rw-app')).toBe('simple');
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&tab=logs');
    await appPage();
    expect(page().querySelector('[data-rw-app]').getAttribute('data-rw-app')).toBe('advanced');
    expect(page().querySelector('[data-rw-console-tab="logs"] [data-rw-view="logs"]')).not.toBeNull();
    expect(page().textContent).toContain('Could not open input file: artisan');
});

test('no paint of the other mode: the skeleton stays until the account\'s preference is known', async () => {
    let release;
    const context = new Promise(resolve => {
        release = resolve;
    });
    const base = answers('running');
    serve({ context: () => context, app: () => success(base.app), 'app/status': () => success(base.status) });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
    await settle();
    expect(page().querySelector('[data-rw-state="loading"]')).not.toBeNull();
    expect(page().querySelector('[data-rw-app]')).toBeNull();
    await act(async () => release(success({ ...clone(demo.admin.context), prefs: { view: 'advanced' } })));
    await settle();
    expect(page().querySelector('[data-rw-app]').getAttribute('data-rw-app')).toBe('advanced');
});

test('the mode switch: an entry of the history, remembered by the account, and Back returns to the mode before', async () => {
    const { server } = await appPage({ userKey: 'u1' });
    const start = window.history.length;
    await click(page().querySelector('[data-rw-mode="advanced"]'));
    await settle();
    expect([here(), window.history.length - start, page().querySelector('[data-rw-app]').getAttribute('data-rw-app')])
        .toEqual(['/domain?site_id=1&view=advanced', 1, 'advanced']);
    expect(server.posts.filter(post => post.path === 'prefs').map(post => post.body)).toEqual([{ view: 'advanced' }]);
    const step = historyStep();
    await act(async () => {
        window.history.back();
        await step;
    });
    await settle();
    // The entry it left says Simple itself: the account's new choice does not take it over.
    expect([here(), page().querySelector('[data-rw-app]').getAttribute('data-rw-app')]).toEqual(['/domain?site_id=1&view=simple', 'simple']);
});

test('the mode switch asks when something is unsaved, and keeps the place when it may go', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&tab=settings');
    await appPage();
    const appRoot = () => page().querySelector('input[name="appRoot"]');
    await type(appRoot(), 'apps/other');
    expect(leaveGuard.isDirty()).toBe(true);
    // The console's unsaved changes (WP5.2): "Save your changes before switching?" with Stay, Discard and Save.
    await click(page().querySelector('[data-rw-mode="simple"]'));
    expect(dialog().textContent).toContain('Confirm.mode.title');
    await click(dialog().querySelector('[data-rw-confirm="stay"]'));
    await settle();
    expect([here(), appRoot().value, page().querySelector('[data-rw-app]').getAttribute('data-rw-app')]).toEqual(['/domain?site_id=1&tab=settings', 'apps/other', 'advanced']);
    await click(page().querySelector('[data-rw-mode="simple"]'));
    await click(dialog().querySelector('[data-rw-confirm="discard"]'));
    await settle();
    expect([here(), page().querySelector('[data-rw-app]').getAttribute('data-rw-app'), leaveGuard.isDirty(), dialog()]).toEqual(['/domain?site_id=1&view=simple', 'simple', false, null]);
});

test('the mode switch with unsaved changes of the console: "Save" sends the bar\'s save and switches once it went through', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&tab=settings');
    const { server } = await appPage();
    await type(page().querySelector('input[name="appRoot"]'), 'apps/other');
    await click(page().querySelector('[data-rw-mode="simple"]'));
    await click(dialog().querySelector('[data-rw-confirm="save"]'));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/save', { site_id: '1', appRoot: 'apps/other', apply: 'auto' }]]);
    // The question waits for the answer, busy.
    expect(dialog().textContent).toContain('Confirm.mode.title');
    await act(async () => {
        server.posts[0].answer(success({ message: 'Saved.' }));
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    expect([here(), page().querySelector('[data-rw-app]').getAttribute('data-rw-app'), leaveGuard.isDirty(), dialog()]).toEqual(['/domain?site_id=1&view=simple', 'simple', false, null]);
});

// The hero ----------------------------------------------------------------------------------

/** Every state the fixtures can give, with the edits of fixtures/index.js. */
const FIXTURES = [
    ['running', () => answers('running')],
    ['stopped', () => answers('stopped')],
    ['failed', () => answers('failed')],
    ['notSetUp', () => answers('notSetUp')],
    ...Object.keys(STATUS).map(name => [name, () => variant('running', { status: STATUS[name] })]),
    ['processDown', () => processDown()],
    ['oom', () => variant('failed', { status: { service: { result: 'oom-kill' } } })],
    ['toolchainMissing', () => variant('running', { app: { config: { toolchain: '0.0.1' } }, status: STATUS.deployFailed })],
];

const renderHero = async (base, role, view = 'simple') => {
    const isAdmin = role === 'admin';
    const describe = describeApp(base.app, base.status, null, isAdmin, { runtimes: demo[role].context.runtimes });
    const actions = appActions(describe, { view, prefs: null });
    const ran = [];
    const links = [];
    await act(async () => root.render(createElement(StatusHero, {
        describe, actions, data: base.app, status: base.status, runtimes: demo[role].context.runtimes, compact: view === 'advanced',
        copyText: 'details', onAction: action => ran.push(action.id), onCauseLink: link => links.push(link), onNextStep: () => null,
    })));
    return { describe, actions, ran, links };
};

test('the hero renders every state fixture, for both roles: one badge, the causes, the actions of the table', async () => {
    for (const role of ['admin', 'customer']) {
        for (const [name, make] of FIXTURES) {
            const base = make();
            if (role === 'customer') {
                base.app.isAdmin = false;
            }
            const { describe, actions } = await renderHero(base, role);
            const label = `${role} ${name}`;
            const badge = page().querySelector('[data-rw-badge]');
            const words = badgeWords(describe);
            expect([label, badge.textContent]).toEqual([label, words.state + (words.health ? ' \u00b7 ' + words.health : '')]);
            expect([label, Array.from(page().querySelectorAll('[data-rw-cause]')).map(node => node.getAttribute('data-rw-cause'))])
                .toEqual([label, describe.causes.map(cause => cause.id)]);
            const primary = page().querySelector('[data-rw-hero-actions] > button');
            expect([label, primary ? primary.getAttribute('data-rw-action') : null]).toEqual([label, actions.primary ? actions.primary.id : (actions.secondary[0] ? actions.secondary[0].id : null)]);
            // No state shows two Stop buttons (the old Status tab's second copy is gone).
            expect([label, page().querySelectorAll('[data-rw-action="stop"]').length <= 1]).toEqual([label, true]);
            // A customer never gets a link to a page or a card the customer cannot open; the generic line instead.
            const fixes = page().querySelectorAll('[data-rw-action^="fix-"]');
            const adminOnly = page().querySelector('[data-rw-admin-only]');
            if (role === 'customer') {
                expect([label, fixes.length, Boolean(adminOnly), describe.adminOnly]).toEqual([label, 0, describe.adminOnly, describe.adminOnly]);
                expect([label, page().querySelector('[data-rw-action="details"]')]).toEqual([label, null]);
            } else {
                expect([label, Boolean(adminOnly)]).toEqual([label, false]);
                expect([label, fixes.length]).toEqual([label, describe.causes.filter(cause => cause.link).length]);
            }
            // The words of every cause and state exist in the tables of app/texts.js.
            expect([label, Boolean(HERO_STATE_TEXT[describe.state])]).toEqual([label, true]);
            describe.causes.forEach(cause => expect([label, cause.id, Boolean(CAUSE_TEXT[cause.id])]).toEqual([label, cause.id, true]));
        }
    }
});

test('Running · Unhealthy in warning colour, the health once, and the failed worker\'s view logs as the primary action', async () => {
    let { describe } = await renderHero(variant('running', { status: STATUS.unhealthy }), 'admin');
    expect([describe.intent, page().querySelector('[data-rw-badge]').textContent]).toEqual(['warning', `Overview.state.running \u00b7 ${HEALTH_TEXT.unhealthy}`]);
    expect(page().querySelector('[data-rw-badge] output').getAttribute('role')).toBeNull();
    expect(page().querySelector('[data-rw-cause="unhealthy"]').textContent).toBe('Domain.status.healthDetail.http');
    ({ describe } = await renderHero(answers('failed'), 'admin'));
    expect(describe.state).toBe('failed');
    expect(page().querySelector('[data-rw-hero-actions] > button').getAttribute('data-rw-action')).toBe('logs');
    expect(page().querySelectorAll('[data-rw-hero-actions] > button')[0].textContent).toBe('Task.logs.title');
    expect(page().querySelector('[data-rw-next]').getAttribute('data-rw-next')).toBe('failed');
});

test('a customer: the generic line with "Copy details", and the details name the domain, the state and the causes', async () => {
    const base = variant('running', { app: { config: { toolchain: '0.0.1' }, isAdmin: false }, role: 'customer' });
    const { describe, links } = await renderHero(base, 'customer');
    expect(describe.adminOnly).toBe(true);
    expect(page().querySelector('[data-rw-admin-only]').textContent).toContain('Ui.adminMustFix');
    expect(page().querySelector('[data-rw-admin-only] button').textContent).toContain('Ui.copyDetails');
    expect(links).toEqual([]);
    const translate = (key, params) => (params && Object.keys(params).length ? `${key} ${JSON.stringify(params)}` : key);
    const text = copyDetails(describe, { translate, domain: 'gotest.local', runtimes: demo.customer.context.runtimes, toolchains: base.app.toolchains, now: new Date('2026-12-16T10:00:00Z') });
    expect(text.split('\n')[0]).toBe('gotest.local');
    expect(text).toContain('(toolchainMissing)');
    expect(text).toContain('Go 0.0.1');
    expect(text.split('\n').pop()).toBe('2026-12-16T10:00:00.000Z');
    expect(causeSentence({ id: 'notReachable', params: { code: 'none', params: { endpoint: '127.0.0.1:1' } } }, { translate: key => key }).content)
        .toBe('State.notReachable');
    // As the panel's translate() answers: "[key]" for a key the locale does not have, the fallback when one is given.
    // A code of a newer helper is no key of the locale: the general sentence, never "[Domain.status.listenerDetail.…]".
    const messages = { 'Domain.status.listenerDetail.none': 'Nothing listens on %%endpoint%%' };
    const panel = (key, params, fallback) => (Object.prototype.hasOwnProperty.call(messages, key) ? messages[key] : (typeof fallback === 'string' ? fallback : `[${key}]`));
    const sentence = code => causeSentence({ id: 'notReachable', params: { code, params: { endpoint: '127.0.0.1:1' } } }, { translate: panel }).content;
    expect([sentence('none'), sentence('worker'), sentence('newer_code')]).toEqual(['Domain.status.listenerDetail.none', 'State.notReachable', 'State.notReachable']);
    const health = code => causeSentence({ id: 'unhealthy', params: { code, params: {} } }, { translate: panel }).content;
    expect(health('newer_code')).toBe(CAUSE_TEXT.unhealthy);
});

test('the reasons of the card rules that the catalogue does not name all have words here', () => {
    expect(Object.keys(CARD_REASON_TEXT).sort()).toEqual(CONSUMER_REASONS.cards.slice().sort());
});

// The actions ------------------------------------------------------------------------------

test('"Deploy a new version": the hero\'s action where it offers one, else a deployment of its own that asks as a restart', () => {
    const at = (base, options = {}) => {
        const describe = describeApp(base.app, base.status, null, true, { runtimes: demo.admin.context.runtimes });
        return deployCardAction(describe, appActions(describe, { view: 'simple' }), options);
    };
    // Running with a build command: the hero's Build & restart, with its question.
    expect(at(answers('running'))).toMatchObject({ id: 'deploy', op: 'deploy', label: 'deploy', confirm: 'restart' });
    // The failed worker has no build command and no such button in its hero: a deployment that restarts it, no question.
    expect(at(answers('failed'))).toMatchObject({ id: 'deploy', op: 'deploy', label: 'restart', confirm: null, disabled: null });
    // The stopped binary: the hero offers no restart; the card deploys (it restarts), without asking.
    expect(at(answers('stopped'))).toMatchObject({ id: 'deploy', op: 'deploy', confirm: null });
    // While another action of the page is in flight, and while a deployment runs.
    expect(at(answers('failed'), { busy: true }).disabled).toBe('busy');
    expect(at(variant('failed', { status: STATUS.deploying })).disabled).toBe('deployRunning');
});

test('Build & restart asks in Simple and opens the progress drawer; the page does not jump to the logs', async () => {
    const { server } = await appPage();
    await click(page().querySelector('[data-rw-hero-actions] [data-rw-action="deploy"]'));
    expect(dialog().textContent).toContain('Confirm.deploy.title');
    expect(dialog().textContent).toContain('Ui.dontAskAgain');
    await click(dialog().querySelector('[data-rw-confirm="confirm"]'));
    expect(server.posts.map(post => [post.path, post.body.op])).toEqual([['app/control', 'deploy']]);
    await answerPost(server, 'app/control', success({ message: 'Build started.', job: { state: 'queued', title_key: 'deploy_build' } }));
    expect(here()).toBe('/domain?site_id=1&task=progress');
    expect(page().textContent).toContain('Task.progress.title');
});

test('in Advanced Build & restart does not ask and nothing opens by itself; Stop always asks', async () => {
    const { server } = await appPage({ prefs: { view: 'advanced' } });
    await click(page().querySelector('[data-rw-hero-actions] [data-rw-action="deploy"]'));
    expect(dialog()).toBeNull();
    await answerPost(server, 'app/control', success({ message: 'Build started.', job: { state: 'queued', title_key: 'deploy_build' } }));
    expect([here(), page().textContent.indexOf('Task.progress.title')]).toEqual(['/domain?site_id=1', -1]);
    await click(page().querySelector('[data-rw-hero-actions] [data-rw-action="stop"]'));
    expect(dialog().textContent).toContain('Domain.confirm.stopTitle');
    await click(dialog().querySelector('[data-rw-confirm="confirm"]'));
    expect(server.posts.map(post => post.body.op)).toEqual(['deploy', 'stop']);
});

test('a running deployment in Advanced: inline in the header, and "View progress" opens the drawer only on request', async () => {
    await appPage({ prefs: { view: 'advanced' }, status: STATUS.deploying });
    expect(page().querySelector('[data-rw-hero="compact"]').getAttribute('data-rw-app-state')).toBe('deploying');
    expect(page().querySelector('[data-rw-elapsed]')).not.toBeNull();
    expect([here(), page().textContent.indexOf('Task.progress.title')]).toEqual(['/domain?site_id=1', -1]);
    await click(page().querySelector('[data-rw-hero-actions] [data-rw-action="progress"]'));
    await settle();
    expect([here(), page().textContent.indexOf('Task.progress.title') !== -1]).toEqual(['/domain?site_id=1&task=progress', true]);
});

test('the failed worker: the cause, the last log lines once and "View logs" in its drawer', async () => {
    open('/domain?site_id=5');
    const { server } = await appPage({ key: 'failed' });
    expect(page().querySelector('[data-rw-cause="exitCode"]')).not.toBeNull();
    expect(page().querySelector('[data-rw-log-tail]').textContent).toContain('Could not open input file: artisan');
    expect(server.asked.filter(address => address.indexOf('app/logs?') === 0)).toHaveLength(1);
    await click(page().querySelector('[data-rw-hero-actions] [data-rw-action="logs"]'));
    await settle();
    expect(here()).toBe('/domain?site_id=5&task=logs');
});

// Simple mode ------------------------------------------------------------------------------

test('the checklist: running and the recommended cards, done and to do with words, "Set up" and "Hide"', async () => {
    await appPage({ userKey: 'u1' });
    const items = Array.from(page().querySelectorAll('[data-rw-item]')).map(node => [node.getAttribute('data-rw-item'), node.getAttribute('data-rw-done')]);
    // Notifications are not recommended here: the server-wide webhook of the demo data covers the application (A11).
    expect(answers('running').app.serverWebhook).toBe(true);
    expect(items).toEqual([['running', 'true'], ['health', 'true'], ['history', 'true'], ['backup', 'false']]);
    expect(page().querySelector('[data-rw-checklist-count]').textContent).toBe('Ui.doneOf');
    expect(page().querySelector('[data-rw-item="backup"] .rw-visually-hidden').textContent).toBe('App.checklist.todo');
    // The hero's next step is the first open item, with its benefit line and "Set up".
    expect(page().querySelector('[data-rw-next]').getAttribute('data-rw-next')).toBe('card-backup');
    // "Set up" opens the card's drawer (Backup and recovery has its form since WP3.4).
    await click(page().querySelector('[data-rw-item="backup"] [data-rw-action="set-up"]'));
    await settle();
    expect(here()).toBe('/domain?site_id=1&card=backup');
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1');
    await appPage({ userKey: 'u1' });
    await click(page().querySelector('[data-rw-checklist] [data-rw-action="hide-here"]'));
    await settle();
    expect([page().querySelector('[data-rw-checklist]'), window.localStorage.getItem('runway.u1.checklist.1')]).toEqual([null, 'hidden']);
    // Hidden, the checklist no longer gives the hero its next step.
    expect(page().querySelector('[data-rw-next]')).toBeNull();
});

test('the groups: the tasks, the essential cards, the features with "Show all features", the administrator\'s cards and the customer\'s one', async () => {
    await appPage();
    const ids = grid => Array.from(page().querySelectorAll(`[data-rw-grid="${grid}"] [data-rw-card-id]`)).map(node => node.getAttribute('data-rw-card-id'));
    expect(ids('tasks')).toEqual(['task-deploy', 'task-logs', 'task-command', 'task-rollback', 'task-usage']);
    expect(ids('essentials')).toEqual(['source', 'commands', 'env', 'web']);
    const shown = ids('features');
    expect(shown).not.toContain('backup');
    await click(page().querySelector('[data-rw-action="show-all-features"]'));
    expect(ids('features').length).toBeGreaterThan(shown.length);
    expect(ids('admin')).toEqual(['limits', 'isolation']);
    expect(ids('danger')).toEqual(['danger']);
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1');
    await appPage({ role: 'customer' });
    expect(ids('admin')).toEqual(['managed']);
    // The customer's card shows the limits as text and has no button; nothing of the page opens administrator content.
    expect(page().querySelector('[data-rw-card-id="managed"] button')).toBeNull();
    expect(page().querySelector('[data-rw-card-id="limits"]')).toBeNull();
});

test('pending changes: the banner names the cards of the fields once, with "Restart now"', async () => {
    expect(pendingCards({ level: 'build', fields: ['buildCmd', 'env', 'startCmd'] })).toEqual(['Card.commands.title', 'Domain.form.env']);
    expect(pendingCards(null)).toEqual([]);
    const { server } = await appPage({ status: STATUS.pendingRestart, prefs: { view: 'advanced' } });
    const banner = page().querySelector('[data-rw-pending]');
    expect([banner.getAttribute('data-rw-pending'), banner.textContent]).toEqual(['restart', 'Save.pending.titleSave.pending.noteSave.defer.noteSave.pending.restartNow']);
    await click(banner.querySelector('[data-rw-action="restart-now"]'));
    expect(server.posts.map(post => [post.path, post.body.op])).toEqual([['app/control', 'restart']]);
});

test('since WP3.5 every card and task of an address opens in simple mode (the old tab held what had no drawer yet)', async () => {
    // Scheduled tasks have their drawer since WP3.5: the address keeps the card, the page stays simple.
    open('/domain?site_id=1&card=schedules');
    await appPage();
    expect([here(), page().querySelector('[data-rw-app]').getAttribute('data-rw-app')]).toEqual(['/domain?site_id=1&card=schedules', 'simple']);
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&task=help');
    await appPage();
    expect([here(), page().textContent.indexOf('Domain.help.intro') !== -1]).toEqual(['/domain?site_id=1&task=help', true]);
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&task=sample');
    await appPage();
    expect([here(), Boolean(page().querySelector('[data-rw-task="sample"]'))]).toEqual(['/domain?site_id=1&task=sample', true]);
});

test('a domain without an application: simple mode is the wizard in place, "Configure manually" the manual form with the way back', async () => {
    open('/domain?site_id=9');
    const base = answers('notSetUp');
    serve({ context: () => success(demo.admin.context), app: () => success(base.app) });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
    await settle();
    // WP4.1: the wizard replaces the hero "Not set up" with "Set up"; the address stays /domain.
    const wizard = page().querySelector('[data-rw-wizard]');
    expect([wizard.getAttribute('data-rw-wizard'), wizard.getAttribute('data-rw-wizard-current'), here()]).toEqual(['domain', 'code', '/domain?site_id=9']);
    expect(page().querySelector('[data-rw-hero]')).toBeNull();
    expect(page().querySelector('[data-rw-grid]')).toBeNull();
    await click(page().querySelector('[data-rw-action="configure-manually"]'));
    await settle();
    expect([here(), page().querySelector('[data-rw-app]').getAttribute('data-rw-app')]).toEqual(['/domain?site_id=9&tab=settings&section=source', 'advanced']);
    // Above the manual form the compact header says "Not set up" and leads to the wizard ("Use the guided setup").
    expect(page().querySelector('[data-rw-hero]').getAttribute('data-rw-app-state')).toBe('notConfigured');
    const guided = page().querySelector('[data-rw-action="wizard"]');
    expect(guided.textContent).toBe('Wizard.guided');
    await click(guided);
    await settle();
    expect(here()).toBe('/add?site_id=9');
    expect(merge({ a: 1 }, { b: 2 })).toEqual({ a: 1, b: 2 });
});

// The repair after the review of WP3.1 ----------------------------------------------------------

const { default: HeroActions } = await import('../../src/frontend/app/HeroActions');
const { default: Checklist } = await import('../../src/frontend/ui/Checklist');
const { checklistShownFor } = await import('../../src/frontend/app/useAppData');
const { localeStrings, LOCALES: LOCALE_DIR } = await import('../../scripts/ui-checks');
const { readdirSync } = await import('node:fs');
const { join } = await import('node:path');

/** The keys under `root` whose text the page shows (the stand-in of Translate renders a key as its text). */
const count = (root, key) => (root ? root.textContent.split(key).length - 1 : 0);
const narrowWindow = () => {
    window.matchMedia = query => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => null, removeEventListener: () => null });
};

test('the hero labels the start of a running application with "Started", which its relative time can follow in every language', async () => {
    await appPage();
    const fact = page().querySelector('[data-rw-hero] [data-rw-fact="started"]');
    expect(fact.firstElementChild.textContent).toBe('App.hero.started');
    // The relative time is an element of its own, with the exact time for screen readers.
    expect(fact.querySelector('time').getAttribute('datetime')).toBe('2026-12-10T16:44:23.000Z');
    expect(page().textContent).not.toContain('App.hero.since');
    // "Running since" + "11 minutes ago" read "Läuft seit vor 11 Minuten": the key is gone from every locale.
    const locales = readdirSync(join(LOCALE_DIR, 'app')).map(name => name.replace(/\.php$/, ''));
    expect(locales).toHaveLength(32);
    locales.forEach(code => {
        const strings = localeStrings(code);
        expect([code, strings['App.hero.since'], typeof strings['App.hero.started']]).toEqual([code, undefined, 'string']);
        // "Start again" of an application stopped for safety is no "Restart" in any language.
        expect([code, strings['Confirm.tampered.title'] === strings['Confirm.restart.title']]).toEqual([code, false]);
    });
    expect(localeStrings('tr-TR')['Confirm.tampered.title']).toBe('%%domain%% tekrar çalıştırılsın mı?');
});

test('?task= of the address: taskState() decides in both modes, before anything opens', async () => {
    const fresh = async (path, prefs = null) => {
        await act(async () => root.unmount());
        dom.window.close();
        open(path);
        const base = answers('notSetUp');
        serve({ context: () => success({ ...clone(demo.admin.context), ...(prefs ? { prefs } : {}) }), app: () => success(base.app) });
        await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
        await settle();
    };
    // A domain without an application: no command form, no progress that says the application was started.
    await fresh('/domain?site_id=9&task=command');
    expect([here(), count(page(), 'Domain.project.taskPresets')]).toEqual(['/domain?site_id=9', 0]);
    await fresh('/domain?site_id=9&task=progress');
    expect([here(), count(page(), 'Task.progress.title'), count(page(), 'Task.progress.noJob')]).toEqual(['/domain?site_id=9', 0, 0]);
    await fresh('/domain?site_id=9&task=logs');
    expect([here(), count(page(), 'Task.logs.title')]).toEqual(['/domain?site_id=9', 0]);
    await fresh('/domain?site_id=9&view=advanced&task=progress', { view: 'advanced' });
    expect([here(), count(page(), 'Task.progress.title')]).toEqual(['/domain?site_id=9&view=advanced', 0]);
    // The help works without an application (its drawer: the variables Runway sets, WP3.5).
    await fresh('/domain?site_id=9&task=help');
    expect([here(), count(page(), 'Domain.help.intro') > 0]).toEqual(['/domain?site_id=9&task=help', true]);
});

test('?task=command on a suspended domain and during a deployment is taken out of the address; a task that needs a card leads to it', async () => {
    const again = async (path, options) => {
        await act(async () => root.unmount());
        dom.window.close();
        open(path);
        return appPage(options);
    };
    await again('/domain?site_id=1&task=command', { status: STATUS.suspended });
    expect([here(), count(page(), 'Domain.project.taskPresets')]).toEqual(['/domain?site_id=1', 0]);
    await again('/domain?site_id=1&task=command', { status: STATUS.deploying });
    expect([here(), count(page(), 'Domain.project.taskPresets')]).toEqual(['/domain?site_id=1', 0]);
    await again('/domain?site_id=1&view=advanced&task=command', { status: STATUS.deploying });
    expect(here()).toBe('/domain?site_id=1&view=advanced');
    // Where it may run, it opens.
    await again('/domain?site_id=1&task=command');
    expect([here(), count(page(), 'Domain.project.taskPresets') > 0]).toEqual(['/domain?site_id=1&task=command', true]);
    // Diagnostics need "Preflight checks": with them off, the place of the reason, the card's drawer (WP3.4), once
    // the answer that decides is there (until then the task waits in the address).
    let release;
    const operations = new Promise(resolve => {
        release = resolve;
    });
    await again('/domain?site_id=1&task=diagnostics', { extra: { 'app/operations': () => operations } });
    expect(here()).toBe('/domain?site_id=1&task=diagnostics');
    const off = answers('running').operations;
    off.options.diagnostics = false;
    await act(async () => release(success(off)));
    await settle();
    expect(here()).toBe('/domain?site_id=1&card=preflight');
    // With them on (the demo data), its drawer opens and runs the checks.
    const { server } = await again('/domain?site_id=1&task=diagnostics');
    expect([here(), server.posts.filter(post => post.path === 'app/operations').map(post => post.body.action)]).toEqual(['/domain?site_id=1&task=diagnostics', ['diagnostics']]);
});

test('the progress drawer: neutral without a job; "started" only after a deployment of this page that started none; a named job shows queued at once', async () => {
    open('/domain?site_id=1&task=progress');
    let { server } = await appPage({ status: { deploy: { state: 'none' } } });
    expect(page().querySelector('[data-rw-result="none"]').textContent).toBe('Task.progress.none');
    // A deployment of this page that started no job: now the drawer may say that the application was started.
    await click(page().querySelector('[data-rw-hero-actions] [data-rw-action="deploy"]'));
    await click(dialog().querySelector('[data-rw-confirm="confirm"]'));
    await answerPost(server, 'app/control', success({ message: 'Restarted.', job: null }));
    expect(page().querySelector('[data-rw-result="none"]').textContent).toBe('Task.progress.noJob');
    // The API names the job it started: the drawer shows it queued, not the record of the job before it.
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1');
    let hold = false;
    const base = answers('running');
    ({ server } = await appPage({ extra: { 'app/status': () => (hold ? new Promise(() => null) : success(base.status)) } }));
    await click(page().querySelector('[data-rw-hero-actions] [data-rw-action="deploy"]'));
    await click(dialog().querySelector('[data-rw-confirm="confirm"]'));
    hold = true;
    await answerPost(server, 'app/control', success({ message: 'Build started.', job: 'deploy-1' }));
    expect(here()).toBe('/domain?site_id=1&task=progress');
    const drawer = Array.from(page().querySelectorAll('aside')).find(node => node.textContent.indexOf('Task.progress.title') === 0);
    // A job that waits or runs: "Closing this does not stop the job.", and no result of the job before it.
    expect([count(drawer, 'Task.progress.keepsRunning'), drawer.querySelector('[data-rw-result]')]).toEqual([1, null]);
    expect(page().querySelector('[data-rw-hero]').getAttribute('data-rw-app-state')).toBe('deploying');
});

test('in Advanced, closing "View progress" leaves the Logs tab its source', async () => {
    open('/domain?site_id=1&tab=logs&source=deploy&task=progress');
    await appPage();
    expect(count(page(), 'Task.progress.title') > 0).toBe(true);
    await click(page().querySelector('[data-rw-progress] [data-rw-close]') || Array.from(page().querySelectorAll('[data-rw-close]')).pop());
    await settle();
    expect(here()).toBe('/domain?site_id=1&tab=logs&source=deploy');
});

test('the checklist: gone in a visit that starts complete, one line with "Hide" in the visit that completed it', async () => {
    const items = done => [{ id: 'running', card: null, done: true }, { id: 'backup', card: 'backup', done }];
    const list = done => ({ items: items(done), done: done ? 2 : 1, total: 2, next: done ? null : 'backup', complete: done === true });
    expect(checklistShownFor(list(false))).toBe(true);
    expect(checklistShownFor(list(true))).toBe(false);
    expect(checklistShownFor(list(true), { openSeen: true })).toBe(true);
    expect(checklistShownFor(list(false), { hidden: true })).toBe(false);
    // Still loading, none known to be open: not yet.
    expect(checklistShownFor(list(null))).toBe(false);
    expect(checklistShownFor(null)).toBe(false);
    // The demo application with backup on: every item done when the page opens, no block at all.
    const operations = answers('running').operations;
    operations.options.backup = true;
    await appPage({ extra: { 'app/operations': () => success(operations) } });
    expect(page().querySelector('[data-rw-checklist]')).toBeNull();
    // The one line keeps "Hide".
    const hidden = [];
    await act(async () => root.render(createElement(Checklist, {
        items: items(true).map(item => ({ ...item, title: item.id })), done: 2, total: 2, complete: true, onSetUp: () => null, onHide: scope => hidden.push(scope),
    })));
    expect(page().querySelector('[data-rw-checklist]').getAttribute('data-rw-checklist')).toBe('complete');
    await click(page().querySelector('[data-rw-checklist] [data-rw-action="hide-here"]'));
    expect(hidden).toEqual(['here']);
});

test('limits of 0 read "No limit" (processes: "Set by the system"); a card says what its badge says once; "Resource usage" shows the processor and the memory', async () => {
    await appPage({ extra: { 'app/metrics': () => success({ latest: { cpu_percent: 0.1, memory_used_bytes: 1 }, metrics: [] }) } });
    const card = id => page().querySelector(`[data-rw-card-id="${id}"]`);
    expect(count(card('limits'), 'Ui.noLimit')).toBe(2);
    expect(card('limits').textContent).not.toMatch(/\b0\b/);
    // The failing scheduled task: "Failing: 1" is the badge; the summary does not say it again.
    expect([count(card('schedules'), 'Card.schedules.failing'), count(card('schedules'), 'Card.schedules.count')]).toEqual([1, 1]);
    const usage = card('task-usage');
    expect(usage.querySelector('[data-rw-fact="cpu"]').textContent).toBe('Domain.metricsCpu0.1%');
    expect(usage.querySelector('[data-rw-fact="memory"] .rw-fact__label').textContent).toBe('Domain.metricsMemory');
    // Each value is one Quantity: in a right-to-left page the number is not split from its unit ("MiB 2.0").
    expect(['cpu', 'memory'].map(id => Boolean(usage.querySelector('[data-rw-fact="' + id + '"] .rw-fact__value bdi.rw-quantity[dir="ltr"]')))).toEqual([true, true]);
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1');
    await appPage({ role: 'customer' });
    // A process limit of 0 leaves the system's own limit in force (Runway writes no TasksMax): not "No limit".
    expect([count(card('managed'), 'Ui.noLimit'), count(card('managed'), 'Card.limits.systemLimit')]).toEqual([2, 1]);
});

test('below 768 px the sticky bar holds the primary action and "More", which takes the secondary actions first', async () => {
    open('/domain?site_id=5');
    narrowWindow();
    await appPage({ key: 'failed' });
    const bar = page().querySelector('[data-rw-actionbar] [data-rw-hero-actions="bar"]');
    const shown = Array.from(bar.querySelectorAll('[data-rw-action]')).filter(node => !node.closest('[role="menu"]')).map(node => node.getAttribute('data-rw-action'));
    expect(shown).toEqual(['logs', 'more-actions']);
    const base = answers('failed');
    const actions = appActions(describeApp(base.app, base.status, null, true, { runtimes: demo.admin.context.runtimes }), { view: 'simple' });
    const menu = Array.from(bar.querySelectorAll('[role="menu"] [data-rw-action]')).map(node => node.getAttribute('data-rw-action'));
    expect(menu).toEqual(actions.secondary.concat(actions.more).map(action => action.id));
    expect(actions.secondary.length).toBeGreaterThan(0);
    // The hero is not in the way: its own row of actions is gone at this width.
    expect(page().querySelector('[data-rw-hero-actions="hero"]')).toBeNull();
    // Without a primary action the first secondary one stands in its place.
    await act(async () => root.render(createElement(HeroActions, {
        actions: { primary: null, secondary: [{ id: 'logs', kind: 'task' }, { id: 'edit-start', kind: 'card' }], more: [] }, onAction: () => null, placement: 'bar',
    })));
    expect(Array.from(page().querySelectorAll('[data-rw-action]')).filter(node => !node.closest('[role="menu"]')).map(node => node.getAttribute('data-rw-action')))
        .toEqual(['logs', 'more-actions']);
});

test('the skeleton has the tab strip only where the page opens in Advanced', async () => {
    const pending = async path => {
        await act(async () => root.unmount());
        dom.window.close();
        open(path);
        const base = answers('running');
        // Neither the account's mode nor the page answer is there yet.
        serve({ context: () => new Promise(() => null), app: () => new Promise(() => null), 'app/status': () => success(base.status) });
        await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
        await settle();
        return page().querySelector('[data-rw-state="loading"]') ? Boolean(page().querySelector('[data-skeleton="tabs"]')) : null;
    };
    expect(await pending('/domain?site_id=1')).toBe(false);
    expect(await pending('/domain?site_id=1&tab=logs')).toBe(true);
    expect(await pending('/domain?site_id=1&view=advanced')).toBe(true);
});

// The console (WP5.1) ------------------------------------------------------------------------

const query = () => Object.fromEntries(new URLSearchParams(window.location.search));

test('the console: a task of the address opens its tab, a card its section', async () => {
    // The body of a tab: a section of the Settings tab of WP5.2, or the tab of WP5.3.
    const bodyOf = body => (body.indexOf(':') === -1 ? `[data-rw-console-tab="${body}"]` : `[data-rw-settings] [data-rw-section="${body.split(':')[1]}"]`);
    const cases = [
        ['/domain?site_id=1&view=advanced&task=logs&source=deploy', { site_id: '1', view: 'advanced', tab: 'logs', source: 'deploy' }, 'logs'],
        ['/domain?site_id=1&view=advanced&task=command', { site_id: '1', view: 'advanced', tab: 'tasks' }, 'tasks'],
        ['/domain?site_id=1&view=advanced&card=env', { site_id: '1', view: 'advanced', tab: 'settings', section: 'env' }, 'settings:env'],
        ['/domain?site_id=1&view=advanced&card=schedules', { site_id: '1', view: 'advanced', tab: 'tasks' }, 'tasks'],
        // A card of a section with several cards opens that section (the Deployments section holds the history).
        ['/domain?site_id=1&view=advanced&card=history', { site_id: '1', view: 'advanced', tab: 'settings', section: 'history' }, 'settings:deployments'],
        ['/domain?site_id=1&tab=settings&section=backup', { site_id: '1', tab: 'settings', section: 'backup' }, 'settings:backup'],
        ['/domain?site_id=1&view=advanced&task=remove', { site_id: '1', view: 'advanced', tab: 'settings', section: 'danger' }, 'settings:danger'],
    ];
    for (const [address, expected, body] of cases) {
        await act(async () => root.unmount());
        dom.window.close();
        open(address);
        await appPage();
        await settle();
        expect([address, query(), page().querySelector('[data-rw-console-tabs]').getAttribute('data-rw-console-tabs'), Boolean(page().querySelector(bodyOf(body)))])
            .toEqual([address, expected, body.split(':')[0], true]);
    }
});

test('the console: ?task=usage lands on the metrics of the Overview tab with the range of the address', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&view=advanced&task=usage&range=24h');
    const { server } = await appPage();
    await settle();
    expect(query()).toEqual({ site_id: '1', view: 'advanced', range: '24h' });
    expect(page().querySelector('[data-rw-console-tab="overview"]')).not.toBeNull();
    expect(document.activeElement).toBe(page().querySelector('[data-rw-console-part="metrics"] h3'));
    expect(server.asked).toContain('app/metrics?site_id=1&range=24h');
});

test('the console: a deployment shows in the header and nothing opens by itself; "?" opens the help; the range survives a tab change', async () => {
    await act(async () => root.unmount());
    dom.window.close();
    open('/domain?site_id=1&range=7d');
    await appPage({ prefs: { view: 'advanced' }, status: STATUS.deploying });
    expect(page().querySelector('[data-rw-hero="compact"] [data-rw-action="progress"]')).not.toBeNull();
    expect(query().task).toBeUndefined();
    expect(dialog()).toBeNull();
    await click(page().querySelector('[data-rw-tab-menu] [data-rw-tab="logs"]'));
    await settle();
    expect(query()).toEqual({ site_id: '1', range: '7d', tab: 'logs' });
    await click(page().querySelector('[data-rw-tab-menu] [data-rw-tab="overview"]'));
    await settle();
    expect(query()).toEqual({ site_id: '1', range: '7d' });
    expect(page().querySelector('[data-rw-view="metrics"]').getAttribute('data-rw-range')).toBe('7d');
    await click(page().querySelector('[data-rw-action="help"]'));
    await settle();
    expect(query().task).toBe('help');
});

test('the console: where only the tab of the address chose Advanced, a change to the default tab keeps it', async () => {
    for (const [address, expected] of [
        ['/domain?site_id=1&tab=help', { site_id: '1', task: 'help', view: 'advanced' }],
        ['/domain?site_id=1&tab=logs&task=usage', { site_id: '1', view: 'advanced' }],
    ]) {
        await act(async () => root.unmount());
        dom.window.close();
        open(address);
        await appPage();
        await settle();
        expect([address, query(), page().querySelector('[data-rw-app]').getAttribute('data-rw-app')]).toEqual([address, expected, 'advanced']);
    }
});

test('the console of a customer: no unit names and no PID', async () => {
    await appPage({ role: 'customer', prefs: { view: 'advanced' } });
    await settle();
    expect(page().querySelector('[data-rw-console-tab="overview"]')).not.toBeNull();
    expect(page().textContent).not.toMatch(/runway-app-[\w-]+\.service/);
    expect(page().textContent).not.toContain('Domain.status.pid');
});

// The repair after the review of WP5.1 ---------------------------------------------------------

/** Waits until the focus is where `expected()` says (a place is focused once the page around it stopped moving), or half a second. */
const focusOn = async expected => {
    for (let round = 0; round < 6 && document.activeElement !== expected(); round += 1) {
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 100));
        });
    }
    return document.activeElement;
};

/** The address of the page again, rendered anew (a new window). */
const reopen = async (address, options = {}) => {
    await act(async () => root.unmount());
    dom.window.close();
    open(address);
    const result = await appPage(options);
    await settle();
    return result;
};

test('the console: "Run a command" opens the Tasks tab with the command runner and its heading focused, from the address and from "More"', async () => {
    await reopen('/domain?site_id=1&view=advanced&task=command');
    expect(query()).toEqual({ site_id: '1', view: 'advanced', tab: 'tasks' });
    const part = () => page().querySelector('[data-rw-console-tab="tasks"] [data-rw-console-part="command"]');
    expect([Boolean(part()), Boolean(part() && part().querySelector('[name="command"]')), Boolean(part() && part().querySelector('[data-rw-action="run-command"]'))])
        .toEqual([true, true, true]);
    expect(await focusOn(() => part().querySelector('[data-rw-part-title]'))).toBe(part().querySelector('[data-rw-part-title]'));
    expect(part().querySelector('[data-rw-part-title]').textContent).toBe('Task.command.title');
    // The scheduled tasks are the rest of the tab.
    expect(page().querySelector('[data-rw-console-tab="tasks"] [data-rw-console-part="schedules"]').textContent).toContain('Schedules.title');
    // "More" > "Run a command" of the header, from another tab.
    await reopen('/domain?site_id=1&view=advanced&tab=logs');
    await click(page().querySelector('[data-rw-hero="compact"] [role="menu"] [data-rw-action="command"]'));
    await settle();
    expect(query()).toEqual({ site_id: '1', view: 'advanced', tab: 'tasks' });
    expect(Boolean(part() && part().querySelector('[name="command"]'))).toBe(true);
    expect(await focusOn(() => part().querySelector('[data-rw-part-title]'))).toBe(part().querySelector('[data-rw-part-title]'));
    // A stopped application offers it in "More" too.
    await reopen('/domain?site_id=1&view=advanced', { key: 'stopped' });
    await click(page().querySelector('[data-rw-hero="compact"] [role="menu"] [data-rw-action="command"]'));
    await settle();
    expect([query().tab, Boolean(part() && part().querySelector('[name="command"]'))]).toEqual(['tasks', true]);
});

test('the console: "?task=remove" focuses "Remove" of the danger zone, not the first field of the form', async () => {
    await reopen('/domain?site_id=1&view=advanced&task=remove');
    expect(query()).toEqual({ site_id: '1', view: 'advanced', tab: 'settings', section: 'danger' });
    const remove = () => page().querySelector('[data-rw-settings] [data-rw-section="danger"] [data-rw-action="remove"]');
    expect(await focusOn(remove)).toBe(remove());
    // The form's own place of the danger zone (its first field) does not take it afterwards.
    await settle();
    expect(document.activeElement).toBe(remove());
});

test('the console of a failed application: on the Overview tab the failure block has the actions, the header keeps "More"; one primary button', async () => {
    await reopen('/domain?site_id=5&view=advanced', { key: 'failed' });
    const ids = root => Array.from(root.querySelectorAll('[data-rw-action]')).filter(node => !node.closest('[role="menu"]')).map(node => node.getAttribute('data-rw-action'));
    const header = page().querySelector('[data-rw-hero="compact"] [data-rw-hero-actions]');
    const block = page().querySelector('[data-rw-failure] [data-rw-hero-actions]');
    expect([ids(header), ids(block)]).toEqual([['more-actions'], ['logs', 'start', 'edit-start']]);
    expect(page().querySelectorAll('[data-rw-primary]')).toHaveLength(1);
    expect(block.querySelector('[data-rw-primary]').getAttribute('data-rw-action')).toBe('logs');
    // Every action is on the view once: the header's "More" holds the rest of the page's menu.
    const base = answers('failed');
    const actions = appActions(describeApp(base.app, base.status, null, true, { runtimes: demo.admin.context.runtimes }), { view: 'advanced' });
    expect(Array.from(header.querySelectorAll('[role="menu"] [data-rw-action]')).map(node => node.getAttribute('data-rw-action')))
        .toEqual(actions.more.map(action => action.id));
    ['logs', 'start', 'edit-start'].forEach(id => expect([id, page().querySelectorAll(`[data-rw-hero-actions] [data-rw-action="${id}"]`).length]).toEqual([id, 1]));
    // On another tab there is no failure block: the header has the actions again, still one primary button.
    await click(page().querySelector('[data-rw-tab-menu] [data-rw-tab="logs"]'));
    await settle();
    expect([page().querySelector('[data-rw-failure]'), ids(page().querySelector('[data-rw-hero="compact"] [data-rw-hero-actions]'))])
        .toEqual([null, ['logs', 'start', 'edit-start', 'more-actions']]);
    expect(page().querySelectorAll('[data-rw-primary]')).toHaveLength(1);
});

test('the console of a failed application below 768 px: the sticky bar keeps "More" while the failure block shows', async () => {
    open('/domain?site_id=5&view=advanced');
    narrowWindow();
    await appPage({ key: 'failed' });
    await settle();
    const bar = page().querySelector('[data-rw-actionbar] [data-rw-hero-actions="bar"]');
    expect(Array.from(bar.querySelectorAll('[data-rw-action]')).filter(node => !node.closest('[role="menu"]')).map(node => node.getAttribute('data-rw-action')))
        .toEqual(['more-actions']);
    expect(page().querySelectorAll('[data-rw-primary]')).toHaveLength(1);
    expect(page().querySelector('[data-rw-failure] [data-rw-primary]')).not.toBeNull();
});

test('the console of a domain without an application: a tab it does not have leaves the address, which names the Settings tab that shows', async () => {
    for (const [address, expected] of [
        ['/domain?site_id=9&tab=logs', { site_id: '9', view: 'advanced' }],
        ['/domain?site_id=9&view=advanced&tab=overview', { site_id: '9', view: 'advanced' }],
        ['/domain?site_id=9&tab=deployments', { site_id: '9', tab: 'deployments' }],
    ]) {
        await act(async () => root.unmount());
        dom.window.close();
        open(address);
        const base = answers('notSetUp');
        serve({ context: () => success(demo.admin.context), app: () => success(base.app) });
        await act(async () => root.render(createElement(Domain, { baseUrl: BASE_URL })));
        await settle();
        expect([address, query(), page().querySelector('[data-rw-console-tabs]').getAttribute('data-rw-console-tabs'), page().querySelector('[data-rw-app]').getAttribute('data-rw-app')])
            .toEqual([address, expected, expected.tab || 'settings', 'advanced']);
    }
});

test('the console: "Technical details" of a tampered application on another tab keeps Advanced where only the tab chose it', async () => {
    await reopen('/domain?site_id=1&tab=logs', { status: STATUS.tampered });
    await click(page().querySelector('[data-rw-hero="compact"] [data-rw-action="details"]'));
    await settle();
    expect([query(), page().querySelector('[data-rw-app]').getAttribute('data-rw-app')]).toEqual([{ site_id: '1', view: 'advanced' }, 'advanced']);
    expect(page().querySelector('[data-rw-console-tab="overview"] [data-rw-details]').open).toBe(true);
});

test('the console: a section of the address takes the focus to its heading, a card of a section with several cards to its part', async () => {
    // The card id of a section of its own focuses the section's heading; one of the Deployments section its part's heading (WP5.2).
    for (const [card, focus] of [['history', 'part:history'], ['backup', 'section:backup'], ['notifications', 'section:notifications']]) {
        await reopen(`/domain?site_id=1&view=advanced&card=${card}`);
        const attribute = focus.indexOf('part:') === 0 ? 'data-rw-part-heading' : 'data-rw-section-heading';
        const wanted = focus.split(':')[1];
        for (let round = 0; round < 6 && !(document.activeElement && document.activeElement.getAttribute(attribute) === wanted); round += 1) {
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 120));
            });
        }
        expect([card, query().tab, document.activeElement.getAttribute(attribute)]).toEqual([card, 'settings', wanted]);
    }
});
