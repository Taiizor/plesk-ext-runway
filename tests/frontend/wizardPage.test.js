// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';
import { BASENAME, withRouter } from './testRouter';

// The "Add application" wizard (docs/UI-REDESIGN.md section 4, WP4.1) as a page, on the real library's
// Form, fields, buttons and drawers, with the page's own requests on a stubbed fetch(): the steps as they
// render, every choice a native radio group, the preflight on the first step, the request sequences of
// section 4.6 and where the page goes after them, the server's field errors on their step, the draft
// that survives a reload (and is checked against the plan), the Domain step of /add, the wizard in place
// on the application page, and "Install" next to a runtime without losing the answers.
const library = await loadLibrary();
const real = {};
['Alert', 'Button', 'Checkbox', 'Dialog', 'Drawer', 'Form', 'FormField', 'FormFieldCheckbox', 'FormFieldSelect', 'FormFieldText', 'Heading', 'Icon',
    'Input', 'Paragraph', 'Section', 'Select', 'SelectOption', 'Status', 'Text', 'Tooltip'].forEach(name => {
    real[name] = library[name];
});
real.Translate = ({ content, params }) => createElement('span', null, params && Object.keys(params).length ? `${content} ${JSON.stringify(params)}` : content);
const toasts = [];
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    ...real,
    withRouter,
    withStatusMessages: Component => props => createElement(Component, {
        statusMessages: { add: toast => { toasts.push(toast); return `toast-${toasts.length}`; }, remove: () => null },
        ...props,
    }),
}));
const { default: AddApplication } = await import('../../src/frontend/AddApplication');
const { default: Domain } = await import('../../src/frontend/Domain');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { resetSessionPrefs } = await import('../../src/frontend/lib/usePrefs');
const { resetJobMemory } = await import('../../src/frontend/lib/adminJob');
const { draftOf, initialValues } = await import('../../src/frontend/lib/wizard');
const { afterWizard, wizardArrival } = await import('../../src/frontend/wizard/outcome');
const { clone, demo, answers } = await import('./fixtures/index.js');

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
const original = { fetch: globalThis.fetch };
const SCROLL_GLOBALS = ['ShadowRoot', 'innerWidth', 'innerHeight', 'scrollX', 'scrollY', 'pageXOffset', 'pageYOffset', 'visualViewport'];
const scrollBefore = SCROLL_GLOBALS.map(name => globalThis[name]);
let opened;
let root;

const open = path => {
    opened = openPage('<div id="root"></div>', { url: `http://localhost${BASENAME}${path}` });
    SCROLL_GLOBALS.forEach(name => {
        globalThis[name] = opened.dom.window[name];
    });
    opened.dom.window.HTMLElement.prototype.attachEvent = () => null;
    opened.dom.window.HTMLElement.prototype.detachEvent = () => null;
    // jsdom does not scroll: the library brings a field with an error into view.
    opened.dom.window.Element.prototype.scroll = () => null;
    root = createRoot(document.getElementById('root'));
};

beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    toasts.length = 0;
    resetSessionPrefs();
    resetJobMemory();
});

afterEach(async () => {
    await act(async () => root.unmount());
    await new Promise(resolve => setTimeout(resolve, 20));
    leaveGuard.reset();
    opened.close();
    SCROLL_GLOBALS.forEach((name, index) => {
        globalThis[name] = scrollBefore[index];
    });
    globalThis.fetch = original.fetch;
    globalThis.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
});

const success = data => ({ status: 'success', data });
/** Stubs fetch(): a GET is answered by the function of its path (with the query); a POST waits until the test answers it. */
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
        const query = Object.fromEntries(new URLSearchParams(full.indexOf('?') === -1 ? '' : full.slice(full.indexOf('?') + 1)));
        return Promise.resolve(gets[path] ? gets[path](query) : success(null)).then(reply);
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
    await settle();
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
const answer = async (server, path, json) => {
    const post = server.posts.filter(item => item.path === path).pop();
    await act(async () => {
        // An answer without an envelope is a success with that data.
        post.answer(json && (json.status === 'success' || json.status === 'error') ? json : success(json));
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    return post;
};
const page = () => document.getElementById('root');
const wizard = () => page().querySelector('[data-rw-wizard]');
const current = () => wizard().getAttribute('data-rw-wizard-current');
const question = () => page().querySelector('[data-rw-wizard-question]');
const action = name => page().querySelector(`[data-rw-action="${name}"]`);
// A checkbox of the library comes with a hidden input of the same name first.
const field = name => page().querySelector(`.rw-wizard__form [name="${name}"]:not([type="hidden"])`);
const radios = name => Array.from(page().querySelectorAll(`input[type="radio"][name="${name}"]`));
const choice = (group, value) => radios(group).filter(input => input.value === value)[0];
const here = () => window.location.pathname.slice(BASENAME.length) + window.location.search;
const routerState = () => (window.history.state ? window.history.state.usr : null);
const stepper = () => Array.from(page().querySelectorAll('[data-rw-stepper] [data-rw-step]')).map(node => [node.getAttribute('data-rw-step'), node.className.replace(/^.*--/, '')]);
const barButtons = () => Array.from(page().querySelectorAll('[data-rw-wizard-bar] button')).map(button => button.getAttribute('data-rw-action'));

/** api/context of the demo with an account key (the draft lives under it) and the apply modes of the server. */
const context = (role = 'admin', extra = {}) => ({ ...clone(demo[role].context), userKey: 'u1', saveModel: {}, ...extra });
/** The page answer of the demo's domain without an application; `inspect` of the Go project when `project`. */
const fresh = ({ project = false, role = 'admin', edit = null } = {}) => {
    const app = answers('notSetUp', role).app;
    if (project) {
        app.inspect = clone(answers('running').app.inspect);
        app.defaults = clone(answers('running').app.defaults);
    }
    if (edit) {
        edit(app);
    }
    return app;
};
const SITE = () => fresh().domain.id;
const show = async (path, gets) => {
    open(path);
    const server = serve(gets);
    await act(async () => root.render(createElement(AddApplication, { baseUrl: BASENAME })));
    await settle();
    return server;
};
const proceed = async () => click(action('wizard-continue'));

test('my own code in four steps: every choice a radio group, the heading takes the focus, one save, then the progress', async () => {
    const app = fresh({ project: true });
    const server = await show(`/add?site_id=${SITE()}`, { context: () => success(context()), app: () => success(app) });
    // The domain was given: no Domain step; the address carries no step until the user moves.
    expect(stepper().map(item => item[0])).toEqual(['code', 'runtime', 'run', 'review']);
    expect([current(), here()]).toEqual(['code', `/add?site_id=${SITE()}`]);
    expect(question().textContent).toBe('Wizard.q.code');
    // Every choice is a fieldset of native radio buttons with one name (arrow keys and Space are the browser's).
    expect(radios('rw-wizard-source').map(input => [input.value, input.checked])).toEqual([['own', true], ['sample', false], ['binary', false]]);
    expect(radios('rw-wizard-source')[0].closest('fieldset').querySelector('legend').textContent).toBe('Wizard.q.code');
    expect(page().textContent).toContain('Card.source.detected');
    await proceed();
    expect([current(), here(), document.activeElement === question()]).toEqual(['runtime', `/add?site_id=${SITE()}&step=runtime`, true]);
    // Detected and ready first; a managed runtime without a toolchain: unavailable, focusable, with its reason and "Install".
    const runtimes = radios('rw-wizard-runtime');
    expect([runtimes[0].value, runtimes[0].checked]).toEqual(['go', true]);
    const rust = choice('rw-wizard-runtime', 'rust');
    expect([rust.getAttribute('aria-disabled'), rust.disabled]).toEqual(['true', false]);
    expect(page().querySelector(`#${rust.getAttribute('aria-describedby').split(' ').pop()}`).textContent).toBe('Wizard.runtime.notInstalled');
    expect(rust.closest('[data-rw-choice]').querySelector('[data-rw-action="install-runtime"]')).not.toBe(null);
    // An unavailable option is never selected (a click, Space: the browser checks it, the change is not passed on).
    await click(rust);
    expect([choice('rw-wizard-runtime', 'go').checked, choice('rw-wizard-runtime', 'rust').checked]).toEqual([true, false]);
    await proceed();
    expect(current()).toBe('run');
    expect([field('startCmd').value, field('buildCmd').value]).toEqual([app.defaults.go.start_cmd, app.defaults.go.build_cmd]);
    expect(radios('rw-wizard-mode').map(input => input.value)).toEqual(['web', 'path', 'worker']);
    await proceed();
    expect(current()).toBe('review');
    // The effect in one sentence; "Deploy application" is primary, at the end of a wide bar.
    expect(page().querySelector('[data-rw-wizard-effect]').getAttribute('data-rw-wizard-effect')).toBe('deploy');
    // The document root in the sentence is written as a folder (a subdomain's folder is named like the subdomain).
    expect(page().querySelector('[data-rw-wizard-effect]').textContent).toContain(`${app.domain.documentRoot}/`);
    expect(barButtons()).toEqual(['wizard-back', 'wizard-save', 'wizard-deploy']);
    expect(window.sessionStorage.getItem(`runway.u1.wizard.${SITE()}`)).not.toBe(null);
    await click(action('wizard-deploy'));
    expect(server.posts.map(post => post.path)).toEqual(['app/save']);
    expect(server.posts[0].body).toEqual({
        site_id: SITE(), enabled: true, runtime: 'go', toolchain: app.toolchains.go[0].id, appRoot: app.defaultAppRoot, mode: 'web', listen: 'tcp',
        mountPath: '', buildCmd: app.defaults.go.build_cmd, startCmd: app.defaults.go.start_cmd,
    });
    await answer(server, 'app/save', { job: { job: 'deploy-37', state: 'queued' }, message: 'Saved. The application is being built.' });
    // The application page with the progress; the draft is gone.
    expect(here()).toBe(`/domain?site_id=${SITE()}&task=progress`);
    expect(wizardArrival(routerState())).toEqual({ fetchFailed: null, plainStart: false });
    expect(window.sessionStorage.getItem(`runway.u1.wizard.${SITE()}`)).toBe(null);
    expect(toasts.map(toast => toast.message)).toContain('Saved. The application is being built.');
}, 20000);

test('exploring the sources with the radio group keeps the detected runtime and its default commands', async () => {
    const app = fresh({ project: true });
    await show(`/add?site_id=${SITE()}`, { context: () => success(context()), app: () => success(app) });
    await proceed();
    expect(choice('rw-wizard-runtime', 'go').checked).toBe(true);
    await click(action('wizard-back'));
    // Every option of the group looked at (a radio group selects on every arrow key), back on "My own code".
    await click(choice('rw-wizard-source', 'binary'));
    await click(choice('rw-wizard-source', 'sample'));
    await click(choice('rw-wizard-source', 'binary'));
    await click(choice('rw-wizard-source', 'own'));
    await proceed();
    expect([current(), choice('rw-wizard-runtime', 'go').checked, choice('rw-wizard-runtime', 'binary').checked]).toEqual(['runtime', true, false]);
    await proceed();
    expect([field('buildCmd').value, field('startCmd').value]).toEqual([app.defaults.go.build_cmd, app.defaults.go.start_cmd]);
    // A runtime the user picked comes back after the binary replaced it.
    await click(action('wizard-back'));
    await click(choice('rw-wizard-runtime', 'php'));
    await click(action('wizard-back'));
    await click(choice('rw-wizard-source', 'binary'));
    await click(choice('rw-wizard-source', 'own'));
    await proceed();
    expect(choice('rw-wizard-runtime', 'php').checked).toBe(true);
}, 20000);

test('a Continue that cannot go on puts the focus on the first field with an error every time; the domain is named; the review names a URL path by itself', async () => {
    await show(`/add?site_id=${SITE()}`, { context: () => success(context()), app: () => success(fresh({ project: true })) });
    // No Domain step names the domain here: the top row does.
    expect(page().querySelector('[data-rw-wizard-site]').textContent).toContain(fresh().domain.name);
    await proceed();
    await proceed();
    await click(choice('rw-wizard-mode', 'path'));
    await act(async () => action('wizard-continue').focus());
    await proceed();
    // The library's Form moves the focus after a moment (it scrolls the field into view first).
    await wait(600);
    expect([current(), document.activeElement === field('mountPath')]).toEqual(['run', true]);
    expect(page().textContent).toContain('Wizard.error.mountPath');
    // A second attempt with another wrong value: the focus goes to the field again, not left on Continue.
    await type(field('mountPath'), '/plesk-stat');
    await act(async () => action('wizard-continue').focus());
    await proceed();
    await wait(600);
    expect([current(), document.activeElement === field('mountPath')]).toEqual(['run', true]);
    // Fewer characters than the limit that take more bytes than the server allows say so.
    await type(field('startCmd'), 'Ж'.repeat(600));
    expect(page().textContent).toContain('Wizard.error.tooLongBytes');
    expect(page().textContent).not.toContain('Wizard.error.tooLong {');
    await type(field('startCmd'), './bin/app');
    await type(field('mountPath'), '/api');
    await proceed();
    expect(current()).toBe('review');
    // "Serves" names the URL path alone, not the option's label with its example.
    const summary = page().querySelector('[data-rw-wizard-summary]').textContent;
    expect([summary.indexOf('/api') !== -1, summary.indexOf('Domain.form.modePath') !== -1]).toEqual([true, false]);
}, 20000);

test('the suggested document root: "Use it" opens the field with the focus in it; emptied it stays; "Keep the current value" closes it', async () => {
    const app = fresh({ project: true, edit: answer => {
        answer.documentRootSuggestions = { ...answer.documentRootSuggestions, go: ['public'] };
        answer.documentRootAllowed = true;
    } });
    const server = await show(`/add?site_id=${SITE()}`, { context: () => success(context()), app: () => success(app) });
    await proceed();
    await proceed();
    expect(page().querySelector('[data-rw-wizard-docroot]').textContent).toContain('Domain.form.documentRootSuggestion');
    await click(action('use-suggested-root'));
    expect([field('documentRoot').value, document.activeElement === field('documentRoot')]).toEqual(['public', true]);
    // Emptied to type another folder: the field and the focus stay.
    await type(field('documentRoot'), '');
    expect([field('documentRoot') !== null, document.activeElement === field('documentRoot')]).toEqual([true, true]);
    await type(field('documentRoot'), 'web');
    expect([field('documentRoot').value, document.activeElement === field('documentRoot')]).toEqual(['web', true]);
    // "Keep the current value" closes it; the focus goes back to "Use it", and nothing is sent.
    await click(action('keep-document-root'));
    expect([field('documentRoot'), document.activeElement === action('use-suggested-root')]).toEqual([null, true]);
    await click(action('use-suggested-root'));
    await type(field('documentRoot'), 'web');
    await proceed();
    expect(current()).toBe('review');
    await click(action('wizard-deploy'));
    expect(server.posts[0].body.documentRoot).toBe('web');
}, 20000);

test('an empty folder: "Save without starting" is primary and stores only; a deployment without a job says so on arrival', async () => {
    const server = await show(`/add?site_id=${SITE()}`, { context: () => success(context()), app: () => success(fresh()) });
    // The folder does not exist yet: how the code gets in, once.
    expect(page().querySelector('[data-rw-wizard-howto]').textContent).toBe('Wizard.code.howTo');
    for (let step = 0; step < 3; step += 1) {
        await proceed();
    }
    expect(current()).toBe('review');
    expect(page().querySelector('[data-rw-wizard-effect]').getAttribute('data-rw-wizard-effect')).toBe('save');
    expect(barButtons()).toEqual(['wizard-back', 'wizard-deploy', 'wizard-save']);
    expect(page().querySelector('[data-rw-action="wizard-save"]').className).toContain('primary');
    await click(action('wizard-save'));
    expect(server.posts[0].body.enabled).toBe(false);
    expect(server.posts[0].body.apply).toBe(undefined);
    await answer(server, 'app/save', { job: null, message: 'Saved.' });
    expect([here(), wizardArrival(routerState())]).toEqual([`/domain?site_id=${SITE()}`, { fetchFailed: null, plainStart: false }]);
    // "Deploy application" without a build command starts the application at once: no job to follow.
    expect(afterWizard({ siteId: 7, action: 'deploy', job: null })).toEqual({
        href: '/domain?site_id=7&task=progress', state: { rw: { wizard: { fetchFailed: null, plainStart: true } } },
    });
    // The sample's answer names no job, but says that a build started: the progress follows that build.
    expect(afterWizard({ siteId: 7, action: 'deploy', job: null, built: true }).state.rw.wizard.plainStart).toBe(false);
}, 20000);

test('the prebuilt binary: the URL is checked on its step; save deferred, then the download; a failed download goes to the page', async () => {
    const server = await show(`/add?site_id=${SITE()}`, { context: () => success(context()), app: () => success(fresh()) });
    await click(choice('rw-wizard-source', 'binary'));
    expect(page().querySelector('[data-rw-wizard-binary]')).not.toBe(null);
    // Continue without a URL: the field says why, and so does the bar; nothing moves.
    await proceed();
    expect(current()).toBe('code');
    expect(page().querySelector('[data-rw-wizard-reason="fixErrors"]')).not.toBe(null);
    expect(page().textContent).toContain('Wizard.error.url');
    await type(field('url'), 'http://example.com/app');
    expect(page().textContent).toContain('Wizard.error.url');
    await type(field('url'), 'https://example.com/app.tar.gz');
    await click(field('extract'));
    await proceed();
    // A runtime without build support is preselected for a binary.
    expect([current(), choice('rw-wizard-runtime', 'binary').checked]).toEqual(['runtime', true]);
    await proceed();
    expect(field('buildCmd')).toBe(null);
    await type(field('startCmd'), './app');
    await proceed();
    expect(page().querySelector('[data-rw-wizard-effect]').getAttribute('data-rw-wizard-effect')).toBe('binary');
    await click(action('wizard-deploy'));
    expect(server.posts[0]).toMatchObject({ path: 'app/save', body: { enabled: true, runtime: 'binary', apply: 'defer', buildCmd: '', startCmd: './app' } });
    await answer(server, 'app/save', { job: null, message: 'Saved.' });
    // The second request only after the first succeeded.
    expect(server.posts.map(post => post.path)).toEqual(['app/save', 'app/fetch']);
    expect(server.posts[1].body).toEqual({ site_id: SITE(), url: 'https://example.com/app.tar.gz', extract: true });
    await answer(server, 'app/fetch', { status: 'error', errors: ['The download URL resolves to a private address.'] });
    // The application is saved: its page says that the download failed (Disable application, Download a binary).
    expect(here()).toBe(`/domain?site_id=${SITE()}`);
    expect(wizardArrival(routerState())).toEqual({ fetchFailed: { message: 'The download URL resolves to a private address.', code: null }, plainStart: false });
}, 20000);

test('field errors of the server open the step that holds them, mark it in the step list and go with an edit', async () => {
    const server = await show(`/add?site_id=${SITE()}`, { context: () => success(context()), app: () => success(fresh({ project: true })) });
    for (let step = 0; step < 3; step += 1) {
        await proceed();
    }
    await click(action('wizard-deploy'));
    await answer(server, 'app/save', { status: 'error', errors: { startCmd: ['The start command must be a single line.'] } });
    expect(current()).toBe('run');
    expect(stepper()).toEqual([['code', 'done'], ['runtime', 'done'], ['run', 'error'], ['review', 'todo']]);
    expect(page().querySelector('[data-rw-step="run"] .rw-visually-hidden').textContent).toBe('Wizard.step.errors');
    expect(page().textContent).toContain('The start command must be a single line.');
    await type(field('startCmd'), './bin/app --port $PORT');
    expect(page().textContent).not.toContain('The start command must be a single line.');
    expect(stepper()[2]).toEqual(['run', 'current']);
    // Back to the review by the step list: a done step is a link back, a later one that was answered too.
    await click(page().querySelector('[data-rw-step="review"] button'));
    expect(current()).toBe('review');
    await click(page().querySelector('[data-rw-change="code"]'));
    expect(current()).toBe('code');
}, 20000);

test('the preflight: the application limit on the first step and only "Save without starting"; no runtime for a customer or an administrator', async () => {
    const limited = fresh({ project: true, edit: app => { app.appLimit = { max: 1, used: 1 }; } });
    await show(`/add?site_id=${SITE()}`, { context: () => success(context()), app: () => success(limited) });
    expect(page().querySelector('[data-rw-wizard-preflight="limit"]').textContent).toContain('Home.add.limit');
    for (let step = 0; step < 3; step += 1) {
        await proceed();
    }
    expect([page().querySelector('[data-rw-wizard-effect]').getAttribute('data-rw-wizard-effect'), barButtons()]).toEqual(['save', ['wizard-back', 'wizard-save']]);
    await act(async () => root.unmount());
    opened.close();
    // A customer whose plan allows PHP only, without any toolchain: the sentence to ask the administrator, no "Install".
    const none = fresh({ role: 'customer', edit: app => {
        Object.keys(app.toolchains).forEach(key => { app.toolchains[key] = []; });
        app.planPolicy = { allowedRuntimes: ['php', 'binary'] };
        app.isAdmin = false;
    } });
    await show(`/add?site_id=${SITE()}`, { context: () => success(context('customer')), app: () => success(none) });
    expect(page().querySelector('[data-rw-wizard-preflight="runtime"]').textContent).toContain('Domain.form.toolchainNoneInstalled');
    await proceed();
    const go = choice('rw-wizard-runtime', 'go');
    expect(go.getAttribute('aria-disabled')).toBe('true');
    expect(go.closest('[data-rw-choice]').textContent).toContain('Wizard.runtime.notInPlan');
    const php = choice('rw-wizard-runtime', 'php');
    expect(php.closest('[data-rw-choice]').textContent).toContain('Wizard.runtime.noVersion');
    expect(page().querySelector('[data-rw-action="install-runtime"]')).toBe(null);
    // The prebuilt binary stays available.
    expect([choice('rw-wizard-runtime', 'binary').getAttribute('aria-disabled'), choice('rw-wizard-runtime', 'binary').checked]).toEqual([null, true]);
    await act(async () => root.unmount());
    opened.close();
    // An administrator without a runtime: "Install a runtime".
    const bare = fresh({ edit: app => { Object.keys(app.toolchains).forEach(key => { app.toolchains[key] = []; }); } });
    await show(`/add?site_id=${SITE()}`, { context: () => success(context()), app: () => success(bare) });
    expect(page().querySelector('[data-rw-wizard-preflight="runtime"]').textContent).toContain('Wizard.noRuntime');
    expect(page().querySelector('[data-rw-action="install-runtime-page"]')).not.toBe(null);
}, 20000);

test('a draft survives a reload, checked against the plan; leaving with typed answers asks, "Leave" forgets them', async () => {
    const key = `runway.u1.wizard.${SITE()}`;
    const base = initialValues(context('customer'), fresh({ role: 'customer' }));
    open(`/add?site_id=${SITE()}&step=review`);
    window.sessionStorage.setItem(key, JSON.stringify(draftOf({ ...base, runtime: 'go', startCmd: './custom --port $PORT' }, ['code', 'runtime', 'run'])));
    // The plan now allows PHP and the prebuilt binary only.
    const plan = fresh({ role: 'customer', edit: app => { app.planPolicy = { allowedRuntimes: ['php', 'binary'] }; app.isAdmin = false; } });
    serve({ context: () => success(context('customer')), app: () => success(plan) });
    await act(async () => root.render(createElement(AddApplication, { baseUrl: BASENAME })));
    await settle();
    expect(page().querySelector('[data-rw-wizard-draft]').textContent).toContain('Wizard.draft');
    // The runtime was replaced: the wizard opens on the Runtime step (not on the review the address named), with the new choice.
    expect([current(), here()]).toEqual(['runtime', `/add?site_id=${SITE()}&step=runtime`]);
    expect(choice('rw-wizard-runtime', 'php').checked).toBe(true);
    await proceed();
    // The typed start command stayed.
    expect(field('startCmd').value).toBe('./custom --port $PORT');
    // Cancel asks first; "Stay" keeps everything.
    await click(action('wizard-cancel'));
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('Confirm.leave.title');
    expect(window.sessionStorage.getItem(key)).not.toBe(null);
    await click(dialog.querySelector('[data-rw-confirm="confirm"]'));
    expect(here()).toBe('/overview');
    expect(window.sessionStorage.getItem(key)).toBe(null);
}, 20000);

test('/add without a domain: the Domain step, a single candidate preselected; none left says so with the way back', async () => {
    const overview = clone(demo.admin.overview);
    const server = await show('/add', { context: () => success(context()), overview: () => success(overview), app: () => success(fresh()) });
    expect(stepper().map(item => item[0])).toEqual(['domain', 'code', 'runtime', 'run', 'review']);
    expect([current(), question().textContent]).toEqual(['domain', 'Wizard.q.domain']);
    // The step list names the chosen domain: no second line at the top.
    expect(page().querySelector('[data-rw-wizard-site]')).toBe(null);
    // The one domain without an application is chosen, and its answer is read.
    expect(server.asked).toContain(`app?site_id=${SITE()}`);
    expect(page().querySelector('[data-rw-step="domain"]').textContent).toContain(fresh().domain.name);
    await proceed();
    expect(current()).toBe('code');
    // Preselected, not chosen: a reload preselects it again (a domain chosen from several is kept in the session).
    expect(window.sessionStorage.getItem('runway.u1.wizard')).toBe(null);
    await act(async () => root.unmount());
    opened.close();
    // A reload of /add on a later step (a draft, the single candidate preselected): while the domain's
    // answer is on its way the address keeps its step, and the wizard opens on it, without moving the focus.
    const app = fresh({ project: true });
    open('/add?step=run');
    window.sessionStorage.setItem(`runway.u1.wizard.${SITE()}`, JSON.stringify(draftOf({ ...initialValues(context(), app), mode: 'worker' }, ['domain', 'code', 'runtime'])));
    serve({ context: () => success(context()), overview: () => success(clone(demo.admin.overview)), app: () => new Promise(resolve => setTimeout(() => resolve(success(app)), 60)) });
    await act(async () => root.render(createElement(AddApplication, { baseUrl: BASENAME })));
    await settle();
    expect([current(), here()]).toEqual(['domain', '/add?step=run']);
    await wait(80);
    await settle();
    expect([current(), here()]).toEqual(['run', '/add?step=run']);
    expect(page().querySelector('[data-rw-wizard-draft]')).not.toBe(null);
    expect(choice('rw-wizard-mode', 'worker').checked).toBe(true);
    expect(document.activeElement === question()).toBe(false);
    await act(async () => root.unmount());
    opened.close();
    const full = clone(demo.admin.overview);
    full.apps = full.apps.filter(row => row.configured);
    await show('/add', { context: () => success(context()), overview: () => success(full) });
    expect(page().querySelector('[data-rw-wizard-empty]').textContent).toContain('Wizard.domain.none');
    expect(page().querySelector('[data-rw-action="back-to-applications"]')).not.toBe(null);
    expect(page().querySelector('[data-rw-action="add-domain"]')).not.toBe(null);
    await act(async () => root.unmount());
    opened.close();
    // A domain that has an application already: its page.
    await show('/add?site_id=1', { context: () => success(context()), app: () => success(answers('running').app) });
    expect(here()).toBe('/domain?site_id=1');
}, 20000);

test('in place on the application page: the sample in three steps, then the page with the progress that says nothing was built', async () => {
    open(`/domain?site_id=${SITE()}`);
    const ready = answers('running').app;
    const server = serve({ context: () => success(context()), app: () => success(fresh({ project: true })), 'app/status': () => success(ready.status) });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASENAME })));
    await settle();
    expect(wizard().getAttribute('data-rw-wizard')).toBe('domain');
    // The page's title names the wizard's step: the top row names the domain.
    expect(page().querySelector('[data-rw-wizard-site]').textContent).toContain(fresh().domain.name);
    await click(choice('rw-wizard-source', 'sample'));
    // The sample is written into the default folder; one that is not empty needs "Overwrite existing files".
    expect(page().querySelector('[data-rw-wizard-sample]').textContent).toContain('Domain.project.sampleForce');
    await proceed();
    expect(page().textContent).toContain('Wizard.error.force');
    await click(field('force'));
    await proceed();
    // No Run step for the sample: it brings its own commands; the listen mode where the runtime can use a socket.
    expect(stepper().map(item => item[0])).toEqual(['code', 'runtime', 'review']);
    expect(radios('rw-wizard-sample-listen').map(input => input.value)).toEqual(['tcp', 'unix']);
    await proceed();
    await click(action('wizard-deploy'));
    expect(server.posts[0]).toEqual(expect.objectContaining({ path: 'app/sample', body: { site_id: SITE(), runtime: 'go', listen: 'tcp', enable: true, force: true } }));
    await answer(server, 'app/sample', { ...ready, written: ['main.go'], build: false, buildError: null, message: 'Created.', job: null });
    await settle();
    expect(page().querySelector('[data-rw-wizard]')).toBe(null);
    expect(here()).toBe(`/domain?site_id=${SITE()}&task=progress`);
    // The progress drawer (the library's Drawer renders outside the page's root).
    expect(document.querySelector('[data-rw-result="none"]').textContent).toBe('Task.progress.noJob');
    expect(document.querySelector('.rw-progress [data-rw-action="open-site"]')).not.toBe(null);
}, 20000);

test('"Install" next to a runtime installs in place: the drawer of Toolchains, the job, and the answers stay', async () => {
    const app = fresh({ project: true });
    const installed = clone(app);
    installed.toolchains.rust = [{ id: '1.83.0', label: 'Rust 1.83.0', path: '/opt/runway/rust/1.83.0' }];
    let rustReady = false;
    let jobState = 'none';
    const server = await show(`/add?site_id=${SITE()}`, {
        context: () => success(context()),
        app: () => success(rustReady ? installed : app),
        toolchains: () => success({ runtimes: { rust: { installed: [], available: [{ id: '1.83.0', label: '1.83.0' }], availableError: null, inUse: {}, toolchainKind: 'managed' } } }),
        job: () => success({ state: jobState, title: 'Install Rust 1.83.0', title_key: 'install', title_params: { runtime: 'Rust', version: '1.83.0' }, queued_at: '2026-12-17T10:00:00+00:00', log: '' }),
    });
    // An answer typed before: a start command of its own (it is no default, so it stays with another runtime).
    await proceed();
    await proceed();
    await type(field('startCmd'), './server --port $PORT');
    await click(action('wizard-back'));
    expect(current()).toBe('runtime');
    await click(page().querySelector('[data-rw-choice="rust"] [data-rw-action="install-runtime"]'));
    // The drawer opens for Rust (no runtime step in it) and reads the installable versions.
    expect(server.asked).toContain('toolchains?runtime=rust');
    const drawer = page().ownerDocument.querySelector('.rw-tc-install');
    expect(drawer).not.toBe(null);
    const install = page().ownerDocument.querySelector('.rw-tc-install [data-rw-action="install-version"]');
    await click(install);
    expect(server.posts.map(post => [post.path, post.body.runtime, post.body.op])).toEqual([['toolchain', 'rust', 'install']]);
    jobState = 'running';
    await answer(server, 'toolchain', { job: { state: 'queued', title_key: 'install' } });
    // The job's drawer in place of the install drawer, the wizard behind it on the same step.
    expect(here()).toContain('job=1');
    expect(current()).toBe('runtime');
    jobState = 'succeeded';
    rustReady = true;
    await wait(2300);
    await settle();
    // The end of the job reads the domain again: Rust is ready and chosen, and the typed answer is still there.
    expect(choice('rw-wizard-runtime', 'rust').checked).toBe(true);
    expect(choice('rw-wizard-runtime', 'rust').getAttribute('aria-disabled')).toBe(null);
    await proceed();
    expect([current(), field('startCmd').value]).toEqual(['run', './server --port $PORT']);
}, 30000);
