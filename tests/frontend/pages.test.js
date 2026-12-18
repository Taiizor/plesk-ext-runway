// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';
import { withRouter } from './testRouter';

// Whole pages (Overview, the domain page) with the real API client on a stubbed fetch(): what a
// click sends, and what the page shows while a request runs or after it failed.
// The stand-in of the SDK's router: the pages write their parameters through it (lib/useUrlState.js),
// and a module that another test file imported first keeps the router it was made with.
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ withRouter }));
const { default: ConfirmAction } = await import('../../src/frontend/ui/ConfirmAction');
const { default: Overview } = await import('../../src/frontend/Overview');
const { default: Domain } = await import('../../src/frontend/Domain');
const { default: Toolchains } = await import('../../src/frontend/Toolchains');
const { default: Settings } = await import('../../src/frontend/Server');
const { default: PageTabs } = await import('../../src/frontend/components/PageTabs');
const fmt = await import('../../src/frontend/lib/fmt');
const { resetJobMemory } = await import('../../src/frontend/lib/adminJob');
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

beforeEach(() => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/modules/runway/index.php/domain?site_id=1' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
    // Every test is a page session of its own: no role and no job known from the one before.
    resetJobMemory();
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
    console.error = consoleError;
    fmt.setLocale(null);
});

const success = data => ({ status: 'success', data });
const failure = (message, code) => (code ? { status: 'error', errors: [message], code } : { status: 'error', errors: [message] });
/**
 * Stubs fetch() for the API client. `gets`: {path: () => answer}, an answer being the JSON the
 * server sends or a promise of it (a request that is still running). A POST stays open until the
 * test answers it: `posts` lists {path, body, answer(json)}.
 */
const serve = gets => {
    const posts = [];
    const reply = json => ({ status: 200, text: () => Promise.resolve(JSON.stringify(json)) });
    globalThis.fetch = (url, init) => {
        const path = url.slice(url.indexOf('/api/') + 5).replace(/\?.*$/, '');
        if (init.method === 'POST') {
            return new Promise(resolve => {
                posts.push({ path, body: JSON.parse(init.body), answer: json => resolve(reply(json)) });
            });
        }
        return Promise.resolve(gets[path] ? gets[path]() : success(null)).then(reply);
    };
    return { gets, posts };
};

const render = async (component, props) => {
    await act(async () => root.render(createElement(component, props)));
    return document.getElementById('root');
};
/** Lets the requests of the page (and the ones that follow from their answers) settle. */
const settle = async () => {
    for (let round = 0; round < 3; round += 1) {
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    }
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};
const buttons = (scope, text) => Array.from(scope.querySelectorAll('button')).filter(button => button.textContent === text);
const busy = page => page.querySelector('[aria-busy="true"]');
const live = page => page.querySelector('[data-rw-live]');
const pageState = page => (page.querySelector('[data-rw-state]') ? page.querySelector('[data-rw-state]').getAttribute('data-rw-state') : 'ready');
const rowIds = page => Array.from(page.querySelectorAll('tbody tr')).map(row => Number(row.getAttribute('data-row')));

const apps = [
    { domainId: 1, domain: 'gotest.local', configured: true, state: 'running', runtime: 'go', toolchain: '1.27.4', port: 3001 },
    { domainId: 4, domain: 'api.gotest.local', configured: true, state: 'stopped', runtime: 'binary' },
    { domainId: 5, domain: 'worker.gotest.local', configured: true, state: 'failed', runtime: 'php', mode: 'worker' },
    { domainId: 6, domain: 'shop.example', configured: true, state: 'running', runtime: 'go', toolchain: '1.27.4', port: 3002 },
    { domainId: 7, domain: 'plain.example', configured: false, state: 'notConfigured' },
];
const adminContext = { isAdmin: true, runtimes: [{ key: 'go', label: 'Go' }, { key: 'php', label: 'PHP' }, { key: 'binary', label: 'Prebuilt binary' }] };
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
/** What a toast says: its text, or the sentence and the technical text of a ToastText. */
const overviewPage = async (gets = {}) => {
    const server = serve({ context: () => success(adminContext), overview: () => success({ apps, server: null, errors: [] }), ...gets });
    const toasts = toaster();
    const page = await render(Overview, { baseUrl: BASE_URL, statusMessages: toasts });
    await settle();
    return { page, server, toasts };
};

test('a confirmation dialog confirms once: while the request runs, confirming again does nothing', async () => {
    const onConfirm = mock(() => null);
    const onClose = mock(() => null);
    const props = { isOpen: true, title: 'Stop the application', confirmLabel: 'Stop', onConfirm, onClose };
    let page = await render(ConfirmAction, props);
    expect(buttons(page, 'Stop')[0].getAttribute('aria-disabled')).toBeNull();
    await click(buttons(page, 'Stop')[0]);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    // The handler gets no click event, only whether "Do not ask again" was ticked.
    expect(onConfirm.mock.calls[0]).toEqual([{ dontAskAgain: false }]);
    // The request runs: the button stays focusable (not disabled) but is announced as inactive,
    // and Enter, Space or a held key on it (a click here) is ignored.
    page = await render(ConfirmAction, { ...props, busy: true });
    const confirm = buttons(page, 'Stop')[0];
    expect(confirm.disabled).toBe(false);
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    await click(confirm);
    await click(confirm);
    await click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await click(page.querySelector('[data-rw-confirm="cancel"]'));
    expect(onClose).not.toHaveBeenCalled();
    // Afterwards (a failed request that keeps the dialog open) it can be confirmed again.
    page = await render(ConfirmAction, props);
    await click(buttons(page, 'Stop')[0]);
    expect(onConfirm).toHaveBeenCalledTimes(2);
    await click(page.querySelector('[data-rw-confirm="cancel"]'));
    expect(onClose).toHaveBeenCalledTimes(1);
});

test('Overview without the context says that a part is missing and loads it again on Retry', async () => {
    let contextAnswer = failure('The session has expired.');
    const { page } = await overviewPage({ context: () => contextAnswer });
    // The list is there, but nothing tells an administrator from a customer: no navigation.
    expect(rowIds(page)).toEqual([5, 4, 1, 6]);
    expect(page.querySelector('[data-rw-runway-nav]')).toBeNull();
    const alert = page.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Common.partLoadFailed');
    expect(alert.textContent).not.toContain('Common.loadFailed');
    // A server message without a code may be the helper's English: folded under "Technical details".
    expect(alert.querySelector('details summary').textContent).toBe('Ui.technicalDetails');
    expect(alert.querySelector('details').textContent).toContain('The session has expired.');
    contextAnswer = success(adminContext);
    await click(buttons(alert, 'Common.retry')[0]);
    await settle();
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.querySelector('[data-rw-runway-nav]')).not.toBeNull();
    expect(page.querySelector('input[placeholder="Home.search.placeholder"]')).not.toBeNull();
});

test('Overview shows the skeleton of the home, then the error with Retry, never the empty list', async () => {
    let release;
    let overviewAnswer = new Promise(resolve => {
        release = resolve;
    });
    const { page } = await overviewPage({ overview: () => overviewAnswer });
    expect(pageState(page)).toBe('loading');
    // Four shortcuts and five rows that a screen reader does not read; "Loading..." is said once, by the page's live region.
    expect(busy(page).querySelectorAll('.rw-skeleton-row')).toHaveLength(5);
    expect(busy(page).querySelectorAll('.rw-skeleton-card')).toHaveLength(4);
    expect(busy(page).querySelector('[data-skeleton]').closest('[aria-hidden="true"]')).not.toBeNull();
    expect(live(page).textContent).toBe('Common.loading');
    expect(page.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(page.querySelector('[data-empty]')).toBeNull();
    // The administrator's navigation is there already: Toolchains and the Server page stay reachable.
    expect(page.querySelector('a[href="/toolchains"]')).not.toBeNull();
    await act(async () => release(failure('Request failed (HTTP 500).')));
    await settle();
    expect(busy(page)).toBeNull();
    expect(pageState(page)).toBe('error');
    const alert = page.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Common.loadFailed');
    expect(alert.textContent).toContain('Request failed (HTTP 500).');
    // On the home itself there is nowhere to go back to.
    expect(alert.querySelector('a')).toBeNull();
    expect(page.querySelector('[data-empty]')).toBeNull();
    overviewAnswer = success({ apps: [], server: null, errors: [] });
    await click(buttons(page, 'Common.retry')[0]);
    await settle();
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(pageState(page)).toBe('ready');
    expect(page.querySelector('[data-empty]').textContent).toContain('Overview.noDomainsTitle');
});

test('times on a page are in the language of the panel, not of the browser', async () => {
    const checkedAt = '2026-12-01T11:10:09Z';
    // The last update check is a line of the Server page's `runway` card (the home's server facts went there, WP2.3).
    const pageIn = async locale => {
        serve({
            context: () => success({ ...adminContext, locale }),
            settings: () => success(demo.admin.settings),
            overview: () => success({ server: { os: 'Ubuntu 24.04', arch: 'x86_64' }, errors: [] }),
            update: () => success({ installed: '1.6.0-1', checkedAt, updateCheck: true, available: false, latest: { full: '1.6.0-1' } }),
        });
        const page = await render(Settings, { baseUrl: BASE_URL });
        await settle();
        return page.querySelector('[data-rw-card-id="runway"]').textContent;
    };
    expect(await pageIn('tr-TR')).toContain(fmt.exactTime(checkedAt, { locale: 'tr-TR' }));
    expect(fmt.dateTime(checkedAt, { seconds: true, locale: 'tr-TR' })).toMatch(/^1 Ara 2026 \d{2}:10:09$/);
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    // Another language of the panel is another document: a new page session.
    resetJobMemory();
    expect(await pageIn('de-DE')).toContain(fmt.exactTime(checkedAt, { locale: 'de-DE' }));
});

test('the domain page shows a failed request at once, also while the context still loads', async () => {
    let release;
    const slowContext = new Promise(resolve => {
        release = resolve;
    });
    let appAnswer = failure('The domain was not found.');
    serve({ context: () => slowContext, app: () => appAnswer });
    const page = await render(Domain, { baseUrl: BASE_URL });
    await settle();
    expect(busy(page)).toBeNull();
    expect(pageState(page)).toBe('error');
    const alert = page.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Common.loadFailed');
    expect(alert.textContent).toContain('The domain was not found.');
    expect(alert.querySelector('a[href="/overview"]').textContent).toBe('Ui.backToApplications');
    // Retry: loading replaces the error until the page request has its answer.
    appAnswer = new Promise(() => null);
    await click(buttons(alert, 'Common.retry')[0]);
    await settle();
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(pageState(page)).toBe('loading');
    expect(live(page).textContent).toBe('Common.loading');
    await act(async () => release(success(adminContext)));
    await settle();
    expect(pageState(page)).toBe('loading');
});

test('a domain the server refuses is "not found or not yours", with a way back and nothing to retry', async () => {
    serve({ context: () => success({ isAdmin: false, runtimes: [] }), app: () => failure('Erişim reddedildi.', 'access_denied') });
    const page = await render(Domain, { baseUrl: BASE_URL });
    await settle();
    expect(pageState(page)).toBe('notFound');
    const message = page.querySelector('[role="alert"]');
    expect(message.textContent).toBe('Ui.notFoundUi.backToApplications');
    expect(message.querySelector('a').getAttribute('href')).toBe('/overview');
    expect(page.querySelectorAll('button')).toHaveLength(0);
});

test('a customer who opens Toolchains or Settings is told whose page it is and how to get back', async () => {
    for (const Page of [Toolchains, Settings]) {
        let release;
        const context = new Promise(resolve => {
            release = resolve;
        });
        // The server refuses the page's own request at once; who is asking is known a moment later.
        const refusal = () => failure('Access denied.');
        serve({ context: () => context, toolchains: refusal, settings: refusal });
        const page = await render(Page, { baseUrl: BASE_URL });
        await settle();
        // Until then: the skeleton, not the server's refusal.
        expect(pageState(page)).toBe('loading');
        expect(page.querySelector('[role="alert"]')).toBeNull();
        await act(async () => release(success({ isAdmin: false, locale: 'en-US', runtimes: [] })));
        await settle();
        expect(pageState(page)).toBe('denied');
        expect(page.querySelector('[role="alert"]')).toBeNull();
        const message = page.querySelector('[data-rw-state] [role="status"]');
        expect(message.textContent).toBe('Ui.adminOnlyUi.backToApplications');
        expect(message.querySelector('a').getAttribute('href')).toBe('/overview');
        expect(page.textContent).not.toContain('Access denied.');
        expect(page.querySelectorAll('button')).toHaveLength(0);
        await act(async () => root.unmount());
        root = createRoot(document.getElementById('root'));
    }
});

test('an administrator whose Toolchains request fails gets the error with Retry', async () => {
    for (const [Page, path] of [[Toolchains, 'toolchains']]) {
        let calls = 0;
        const server = serve({ context: () => success(adminContext), [path]: () => { calls += 1; return failure('The privileged helper failed: exit 1'); } });
        const page = await render(Page, { baseUrl: BASE_URL });
        await settle();
        expect([path, pageState(page)]).toEqual([path, 'error']);
        const alert = page.querySelector('[role="alert"]');
        expect(alert.textContent).toContain('Common.loadFailed');
        expect(alert.querySelector('details').textContent).toContain('The privileged helper failed: exit 1');
        expect(alert.querySelector('a[href="/overview"]')).not.toBeNull();
        const before = calls;
        await click(buttons(alert, 'Common.retry')[0]);
        await settle();
        // Toolchains also asks again for the version list that failed with the page.
        expect(calls).toBeGreaterThan(before);
        expect(server.posts).toHaveLength(0);
        await act(async () => root.unmount());
        root = createRoot(document.getElementById('root'));
    }
});

test('on the Server page a part that failed is an error of its own cards, with Retry; without the context the page fails', async () => {
    let calls = 0;
    let server = serve({ context: () => success(adminContext), settings: () => { calls += 1; return failure('The privileged helper failed: exit 1'); } });
    let page = await render(Settings, { baseUrl: BASE_URL });
    await settle();
    expect(pageState(page)).toBe('ready');
    const policies = ['limits', 'ports', 'plans', 'zerodowntime', 'defaults', 'webhook', 'updates'];
    policies.forEach(id => {
        const card = page.querySelector(`[data-rw-card-id="${id}"]`);
        expect([id, card.textContent.indexOf('State.loadFailed') !== -1, Boolean(card.querySelector('[data-rw-action="retry"]'))]).toEqual([id, true, true]);
    });
    // "Show all values" needs the values: not offered while they are missing.
    expect(page.querySelector('[data-rw-action="show-values"]')).toBeNull();
    const before = calls;
    await click(page.querySelector('[data-rw-card-id="ports"] [data-rw-action="retry"]'));
    await settle();
    expect(calls).toBeGreaterThan(before);
    expect(server.posts).toHaveLength(0);
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    // Without the context nobody knows who is asking: the page's error with Retry and the way back.
    server = serve({ context: () => failure('The privileged helper failed: exit 1'), settings: () => failure('The privileged helper failed: exit 1') });
    page = await render(Settings, { baseUrl: BASE_URL });
    await settle();
    expect(pageState(page)).toBe('error');
    const alert = page.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Common.loadFailed');
    expect(alert.querySelector('a[href="/overview"]')).not.toBeNull();
    expect(server.posts).toHaveLength(0);
});

test('an answer with something that is not a row is not a blank page: the rows that can be shown are', async () => {
    console.error = () => null;
    let overviewAnswer = success({ apps: [null, ...apps, 'x'], server: null, errors: [] });
    const { page } = await overviewPage({ overview: () => overviewAnswer });
    expect(page.querySelector('[data-rw-page]')).not.toBeNull();
    expect(pageState(page)).toBe('ready');
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(rowIds(page)).toEqual([5, 4, 1, 6]);
    // Nothing usable at all is the home of a server without domains, not an error.
    overviewAnswer = success({ apps: [null], server: null, errors: [] });
    await click(page.querySelector('[data-rw-action="refresh"]'));
    await settle();
    expect(page.querySelector('[data-empty]').textContent).toContain('Overview.noDomainsTitle');
});

test('a part of the Overview that fails to render says so, reloads on Retry and keeps the rest of the page', async () => {
    console.error = () => null;
    // The name of a domain is an object: the page's own render copes, the cell of the list does not.
    const broken = [{ ...apps[0], displayName: { text: 'gotest.local' } }];
    let overviewAnswer = success({ apps: broken, server: null, errors: [] });
    let calls = 0;
    const { page } = await overviewPage({ overview: () => { calls += 1; return overviewAnswer; } });
    const alert = page.querySelector('[role="alert"]');
    expect(alert.querySelector('.rw-notice__title').textContent).toBe('Ui.partFailed');
    expect(pageState(page)).toBe('ready');
    expect(live(page)).not.toBeNull();
    const before = calls;
    overviewAnswer = success({ apps, server: null, errors: [] });
    await click(buttons(alert, 'Common.retry')[0]);
    await settle();
    // The boundary of the shell asks the page for its data again.
    expect(calls).toBeGreaterThan(before);
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(rowIds(page)).toEqual([5, 4, 1, 6]);
});

test('the pages carry the data-rw-* attributes that the smoke test and the screenshots select by', async () => {
    const attribute = (page, name) => Array.from(page.querySelectorAll('[' + name + ']')).map(node => node.getAttribute(name));
    // The home: the links of the navigation, the search, Refresh, the shortcuts, the bulk actions and the rows.
    const { page: home } = await overviewPage();
    expect(attribute(home, 'data-rw-nav')).toEqual(['overview', 'toolchains', 'settings']);
    expect(attribute(home, 'data-rw-search')).toEqual(['']);
    const actions = attribute(home, 'data-rw-action');
    ['refresh', 'view-options', 'bulk-start', 'bulk-restart', 'bulk-deploy', 'bulk-stop', 'select-all', 'hide-shortcuts', 'add-application',
        'install-runtime', 'open-server'].forEach(name => expect([name, actions.includes(name)]).toEqual([name, true]));
    // Restart only where an application runs (gotest.local and shop.example); a menu on every application.
    expect(home.querySelectorAll('button[data-rw-action="restart"]')).toHaveLength(2);
    expect(actions.filter(name => name === 'more-actions')).toHaveLength(4);
    expect(attribute(home, 'data-rw-row')).toEqual(['5', '4', '1', '6']);
    expect(attribute(home, 'data-rw-filter')).toEqual(['all', 'running', 'stopped', 'attention', 'notsetup']);
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));

    // The Server page: the navigation, the twelve cards, "Check again", "Show all values", "Edit all policies on one page"
    // (WP5.2) and each card's button.
    serve({ context: () => success(adminContext), settings: () => success(demo.admin.settings) });
    let page = await render(Settings, { baseUrl: BASE_URL });
    await settle();
    expect(attribute(page, 'data-rw-nav')).toEqual(['overview', 'toolchains', 'settings']);
    expect(attribute(page, 'data-rw-card-id')).toEqual(['build-tools', 'isolation-tools', 'runway', 'system', 'load',
        'limits', 'ports', 'plans', 'zerodowntime', 'defaults', 'webhook', 'updates']);
    // The health cards wait for their answers (none here): no button until then.
    expect(attribute(page, 'data-rw-action')).toEqual(['check-again', 'show-values', 'edit-all', 'manage', 'manage', 'manage', 'manage', 'manage', 'manage', 'manage']);
    expect(attribute(page, 'data-rw-tab')).toEqual([]);
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));

    // Toolchains: the navigation, Refresh and one card per runtime.
    serve({ context: () => success(demo.admin.context), toolchains: () => success(demo.admin.toolchains) });
    page = await render(Toolchains, { baseUrl: BASE_URL });
    await settle();
    expect(attribute(page, 'data-rw-nav')).toEqual(['overview', 'toolchains', 'settings']);
    expect(attribute(page, 'data-rw-action')).toContain('refresh');
    expect(attribute(page, 'data-rw-runtime')).toEqual(demo.admin.context.runtimes.map(runtime => runtime.key));
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));

    // A page that failed (here: nobody knows who is asking): Retry and the way back.
    serve({ context: () => failure('The privileged helper failed: exit 1'), settings: () => failure('The privileged helper failed: exit 1') });
    page = await render(Settings, { baseUrl: BASE_URL });
    await settle();
    expect(page.querySelector('[data-rw-state="error"] [data-rw-action="retry"]')).not.toBeNull();
    expect(page.querySelector('[data-rw-state="error"] [data-rw-nav="overview"]')).not.toBeNull();
});

test('every route component is exported through withPage', () => {
    const root = join(import.meta.dir, '..', '..');
    const { routes } = createRequire(import.meta.url)(join(root, 'extension.config.js'));
    expect(routes.map(route => route.component)).toEqual(['Overview', 'Toolchains', 'Server', 'AddApplication', 'Domain']);
    routes.forEach(route => {
        const source = readFileSync(join(root, 'src', 'frontend', `${route.component}.js`), 'utf8');
        // The outer boundary is the outermost wrapper: nothing of the page renders outside it.
        expect([route.component, /^export default withPage\(/m.test(source)]).toEqual([route.component, true]);
        expect([route.component, source.match(/^export default /mg).length]).toEqual([route.component, 1]);
    });
    [Overview, Toolchains, Settings, Domain].forEach(Page => {
        expect(Page.displayName).toMatch(/^withPage\(/);
    });
});

test('the domain page without a domain in its link says so inside the page frame, with the way back', async () => {
    dom.reconfigure({ url: 'http://localhost/modules/runway/index.php/domain' });
    const server = serve({ context: () => success({ ...adminContext, locale: 'tr-TR' }) });
    const page = await render(Domain, { baseUrl: BASE_URL });
    await settle();
    expect(page.querySelector('[data-rw-page]')).not.toBeNull();
    expect(live(page)).not.toBeNull();
    expect(pageState(page)).toBe('notFound');
    const message = page.querySelector('[data-rw-state] [role="alert"]');
    // "Choose an application" (WP3.1), with the way back and "Add an application" (until the wizard: the domains without one).
    expect(message.textContent).toBe('App.choose.titleDomain.noSiteUi.backToApplicationsAddApplication.title');
    expect(message.querySelector('a').getAttribute('href')).toBe('/overview');
    expect(page.textContent).not.toContain('Common.backToOverview');
    expect(Array.from(page.querySelectorAll('button')).map(node => node.getAttribute('data-rw-action'))).toEqual(['add-application']);
    expect(server.posts).toHaveLength(0);
    expect(fmt.getLocale()).toBe('tr-TR');
});

test('an empty answer for the domain page is an error with Retry, not a skeleton that stays', async () => {
    let appAnswer = success(null);
    let calls = 0;
    serve({ context: () => success(adminContext), app: () => { calls += 1; return appAnswer; } });
    const page = await render(Domain, { baseUrl: BASE_URL });
    await settle();
    expect(busy(page)).toBeNull();
    expect(pageState(page)).toBe('error');
    const alert = page.querySelector('[role="alert"]');
    expect(alert.querySelector('.rw-notice__title').textContent).toBe('Common.loadFailed');
    // There is no message to fold.
    expect(alert.querySelector('details')).toBeNull();
    expect(live(page).textContent).toBe('');
    const before = calls;
    appAnswer = new Promise(() => null);
    await click(buttons(alert, 'Common.retry')[0]);
    await settle();
    expect(calls).toBe(before + 1);
    expect(pageState(page)).toBe('loading');
});

test('Retry on Settings asks again for who is asking: a customer gets from "failed" to "not for you"', async () => {
    // Both requests fail (the session of a customer hiccups): nothing says yet that this is a customer.
    let contextAnswer = failure('The session has expired.');
    let contextCalls = 0;
    let settingsCalls = 0;
    serve({
        context: () => { contextCalls += 1; return contextAnswer; },
        settings: () => { settingsCalls += 1; return failure('Access denied.'); },
    });
    const page = await render(Settings, { baseUrl: BASE_URL });
    await settle();
    expect(pageState(page)).toBe('error');
    expect([contextCalls, settingsCalls]).toEqual([1, 1]);
    contextAnswer = success({ isAdmin: false, locale: 'en-US', runtimes: [] });
    await click(buttons(page, 'Common.retry')[0]);
    await settle();
    expect([contextCalls, settingsCalls]).toEqual([2, 2]);
    expect(pageState(page)).toBe('denied');
    expect(page.querySelector('[data-rw-state] [role="status"]').textContent).toBe('Ui.adminOnlyUi.backToApplications');
    expect(page.textContent).not.toContain('Access denied.');
});

test('a tab that fails to render says so and the other tabs keep working', async () => {
    console.error = () => null;
    const Broken = () => {
        throw new Error('status is undefined');
    };
    const tabs = [
        { id: 'status', title: 'Status', render: () => createElement(Broken) },
        { id: 'logs', title: 'Logs', render: () => createElement('p', { 'data-logs': '' }, 'log lines') },
        { id: 'throws', title: 'Throws', render: () => { throw new Error('render function failed'); } },
    ];
    let page = await render(PageTabs, { tabs, active: 'status', onActivate: () => null });
    expect(page.querySelector('[role="alert"] .rw-notice__title').textContent).toBe('Ui.partFailed');
    expect(page.querySelector('[role="alert"] details').textContent).toContain('status is undefined');
    page = await render(PageTabs, { tabs, active: 'logs', onActivate: () => null });
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.querySelector('[data-logs]').textContent).toBe('log lines');
    // Also when the tab's own render function throws.
    page = await render(PageTabs, { tabs, active: 'throws', onActivate: () => null });
    expect(page.querySelector('[role="alert"] details').textContent).toContain('render function failed');
});
