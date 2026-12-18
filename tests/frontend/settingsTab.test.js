// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';
import { BASENAME, withRouter } from './testRouter';

// The Settings tab of the Advanced console and its save bar (WP5.2, docs/UI-REDESIGN.md sections 6.2, 6.3,
// 7.7 and 8.5) on the real library's Form, fields, Dialog and buttons, with the page's own data and
// requests: the contract of the two hosts (every card form renders in a drawer and in a section with
// the same values, and the same edit sends the same request), one bar for several sections, the
// linked fields, a partial failure, isolation outside the bar, "Find a setting", Ctrl+S, "Disable", the
// manual form of a domain without an application, and "Edit all policies on one page" of the Server page.
// The file sorts after leaveGuard.test.js and pages.test.js: a route component keeps the
// withStatusMessages of the first test file that imports it, and those collect their toasts through
// their own; this one reads the page's live region instead.
const library = await loadLibrary();
const real = {};
['Alert', 'Button', 'Checkbox', 'Dialog', 'Drawer', 'Dropdown', 'Form', 'FormField', 'FormFieldCheckbox', 'FormFieldPassword', 'FormFieldSelect', 'FormFieldText',
    'Heading', 'Icon', 'Input', 'Menu', 'MenuItem', 'Paragraph', 'Section', 'SegmentedControl', 'Select', 'SelectOption', 'Status', 'Switch', 'Text', 'TextArea',
    'Tooltip'].forEach(name => {
    real[name] = library[name];
});
// The key and its parameters (texts as they are, elements rendered where they stand: the Server page passes elements).
real.Translate = ({ content, params }) => createElement('span', null, content, ...Object.keys(params || {}).map(name => [' ', params[name]]).flat());
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ ...real, withRouter }));
const { default: Domain } = await import('../../src/frontend/Domain');
const { default: Server } = await import('../../src/frontend/Server');
const { buildCtx, cardById } = await import('../../src/frontend/lib/cards');
const { cardRequests, formValuesOf } = await import('../../src/frontend/lib/cardSave');
const { barCards, consoleChange, consoleInitial, consoleSections } = await import('../../src/frontend/lib/consoleForm');
const { consoleRequests } = await import('../../src/frontend/lib/consoleSave');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { resetSessionPrefs } = await import('../../src/frontend/lib/usePrefs');
const { clearDrafts } = await import('../../src/frontend/lib/draftStore');
const { answers, clone, demo, variant } = await import('./fixtures/index.js');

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
const CONFIG = { buildCmd: 'go build -o bin/app .', startCmd: './bin/app --port $PORT' };

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
const SCROLL_GLOBALS = ['ShadowRoot', 'innerWidth', 'innerHeight', 'visualViewport', 'scrollX', 'scrollY', 'pageXOffset', 'pageYOffset'];
const scrollGlobals = SCROLL_GLOBALS.map(name => globalThis[name]);
const original = { fetch: globalThis.fetch };
let opened;
let root;

const open = path => {
    opened = openPage('<div id="root"></div>', { url: `http://localhost${BASENAME}${path}` });
    opened.dom.window.HTMLElement.prototype.attachEvent = () => null;
    opened.dom.window.HTMLElement.prototype.detachEvent = () => null;
    // The library Form scrolls a field with an error into view (scroll-into-view-if-needed reads these globals); afterEach puts them back.
    SCROLL_GLOBALS.forEach(name => {
        globalThis[name] = opened.dom.window[name];
    });
    opened.dom.window.Element.prototype.scroll = () => null;
    opened.dom.window.Element.prototype.scrollBy = () => null;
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
    globalThis.fetch = original.fetch;
    globalThis.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
    SCROLL_GLOBALS.forEach((name, index) => {
        globalThis[name] = scrollGlobals[index];
    });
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
const choose = async radio => {
    await click(radio);
    await settle();
};


/**
 * The Go application of the demo (or another answer, `key`) on the application page at `path`, the Settings tab
 * of the console by default. `app` is laid over the page answer, `edit(base)` changes the answers.
 */
const console_ = async ({ path = '/domain?site_id=1&view=advanced&tab=settings', key = 'running', status = null, app = null, prefs = null, edit = null, role = 'admin' } = {}) => {
    open(path);
    const base = key === 'running' ? variant('running', { status, role, app: { ...(app || {}), config: { ...CONFIG, ...((app && app.config) || {}) } } }) : answers(key, role);
    base.app.defaults = clone(DEFAULTS);
    if (edit) {
        edit(base);
    }
    const context = { ...clone(demo[role].context), ...(prefs ? { prefs } : {}) };
    const server = serve({
        context: () => success(context),
        app: () => success(base.app),
        'app/status': () => success(base.status || {}),
        'app/operations': () => success(base.operations),
        'app/schedules': () => success(base.schedules),
        'app/isolation': () => success(base.isolation),
        'app/logs': () => success({ log: '' }),
        'app/metrics': () => success({ latest: null }),
    });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASENAME })));
    await settle();
    await wait(60);
    return { server, base };
};
const here = () => new URLSearchParams(window.location.search);
const tab = () => document.querySelector('[data-rw-settings]');
const section = id => document.querySelector(`[data-rw-settings] [data-rw-section="${id}"]`);
const openSection = async id => {
    await click(tab().querySelector(`[data-rw-section-link="${id}"]`));
    await settle();
};
const named = (scope, name) => scope.querySelector(`[name="${name}"]:not([type="hidden"])`);
const bar = () => document.querySelector('[data-rw-save-bar]');
const barButton = action => bar().querySelector(`[data-rw-action="${action}"]`);
const dialogWith = text => Array.from(document.querySelectorAll('[role="dialog"]')).find(node => node.textContent.includes(text)) || null;
const answerPost = async (server, path, json) => {
    const post = server.posts.filter(item => item.path === path && !item.answered).shift();
    post.answered = true;
    await act(async () => {
        post.answer(json);
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    return post;
};
/** Adds a variable in the KeyValueEditor of a scope (the drawer or the section). */
const addVariable = async (scope, name, value) => {
    await click(scope.querySelector('[data-rw-action="add-variable"]'));
    const names = scope.querySelectorAll('[data-rw-kv-name]');
    await type(names[names.length - 1], name);
    const values = scope.querySelectorAll('[data-rw-kv-value]');
    await type(values[values.length - 1], value);
};
/** The fields of a form as [name, value] (a checkbox's checked state, a radio's value only while it is checked). */
const fieldsOf = scope => Array.from(scope.querySelectorAll('input[name], textarea[name], select[name]'))
    .filter(node => node.type !== 'hidden' && node.type !== 'image' && !(node.type === 'radio' && !node.checked))
    .map(node => [node.getAttribute('name'), node.type === 'checkbox' ? node.checked : node.value]);

// The contract of the two hosts -------------------------------------------------------------

/** The cards of the bar and the isolation policy: each renders in a drawer and in its section (the danger zone has no form). */
const FORM_CARDS = ['source', 'commands', 'env', 'web', 'health', 'triggers', 'zerodowntime', 'history', 'preflight', 'releases', 'processes',
    'notifications', 'backup', 'limits', 'isolation'];

test('the contract of the two hosts: every card form renders in its drawer and in its section with the same fields and values', async () => {
    for (const id of FORM_CARDS) {
        await console_({ path: `/domain?site_id=1&card=${id}` });
        const inDrawer = document.querySelector(`[data-rw-drawer="${id}"] [data-rw-form="${id}"]`);
        const drawerFields = fieldsOf(inDrawer);
        await act(async () => root.unmount());
        root = createRoot(document.getElementById('root'));
        opened.close();
        await console_({ path: `/domain?site_id=1&view=advanced&tab=settings&section=${id}` });
        const part = section(tab().querySelector('[data-rw-section]').getAttribute('data-rw-section')).querySelector(`[data-rw-part="${id}"] [data-rw-form="${id}"]`);
        expect([id, Boolean(inDrawer), Boolean(part)]).toEqual([id, true, true]);
        expect([id, fieldsOf(part)]).toEqual([id, drawerFields]);
        await act(async () => root.unmount());
        root = createRoot(document.getElementById('root'));
        opened.close();
        open('/domain?site_id=1');
    }
}, 60000);

/** One edit per card (the values a drawer's form and the console's page-level form both take). */
const EDITS = [
    ['source', { runtime: 'php' }],
    ['source', { appRoot: 'apps/other' }],
    ['commands', { startCmd: './bin/app --mine' }],
    ['env', { env: 'LOG_LEVEL=debug' }],
    ['web', { listen: 'unix' }],
    ['web', { staticPaths: '/assets\n/images' }],
    ['health', { healthPath: '/ready', healthWatch: false }],
    ['triggers', { autoDeploy: false }],
    ['zerodowntime', { zeroDowntime: true }],
    ['history', { history_limit: '30' }],
    ['preflight', { preflight: true }],
    ['releases', { release_limit: '4' }],
    ['processes', { workers: [] }],
    ['notifications', { notification_url: 'https://example.test/hook' }],
    ['backup', { backup: true }],
    ['limits', { memoryMb: '1024' }],
    ['danger', { enabled: false }],
];

test('the contract of the two hosts: the same edit sends the same request from a drawer and from the save bar', () => {
    const set = variant('running', { app: { config: CONFIG } });
    set.app.defaults = clone(DEFAULTS);
    const ctx = buildCtx({ context: demo.admin.context, app: set.app, status: set.status, operations: set.operations, schedules: set.schedules, isolation: set.isolation });
    const sections = consoleSections(ctx);
    const cards = barCards(ctx, sections);
    const base = consoleInitial(ctx, cards);
    EDITS.forEach(([id, change]) => {
        const card = cardById(id);
        const drawerBase = formValuesOf(card, ctx);
        const drawer = cardRequests(card, ctx, { ...drawerBase, ...change }, { base: drawerBase, siteId: '1' });
        const values = Object.keys(change).reduce((current, name) => consoleChange(ctx, current, name, change[name]), base);
        const bar = consoleRequests(ctx, cards, base, values, { siteId: '1' });
        expect([id, change, bar.map(request => [request.endpoint, request.body])]).toEqual([id, change, drawer.map(request => [request.endpoint, request.body])]);
    });
});

// The bar ------------------------------------------------------------------------------------

test('two sections, one save bar: one request with apply "auto", and "Review changes" lists field by field', async () => {
    const { server } = await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=commands' });
    await type(named(section('commands'), 'startCmd'), './bin/app --port $PORT --quiet');
    await openSection('env');
    await addVariable(section('env'), 'LOG_LEVEL', 'debug');
    expect(bar().querySelector('[data-rw-save-bar-title]').textContent).toContain('Console.saveBar.unsaved');
    expect(bar().querySelector('[data-rw-save-bar-title]').textContent).toContain('Card.commands.title');
    expect(bar().querySelector('[data-rw-save-bar-title]').textContent).toContain('Domain.form.env');
    // The two sections and the tab are marked: an icon and the words for screen readers.
    expect(['commands', 'env', 'web'].map(id => tab().querySelector(`[data-rw-section-link="${id}"] [data-rw-marks]`) !== null)).toEqual([true, true, false]);
    expect(document.querySelector('[data-rw-tab-unsaved]')).not.toBeNull();
    // A restart that may wait: "Save and restart" and "Save, restart later", described by the effect line.
    expect(barButton('save').textContent).toBe('Save.action.restart');
    expect(barButton('save-later').textContent).toBe('Save.defer.restart');
    expect(bar().querySelector('[data-rw-effect]').getAttribute('data-rw-effect')).toBe('restart');
    await click(barButton('review'));
    await settle();
    const review = dialogWith('Console.saveBar.review');
    expect(Array.from(review.querySelectorAll('[data-rw-review-row]')).map(row => row.getAttribute('data-rw-review-row'))).toEqual(['startCmd:', 'env:LOG_LEVEL']);
    // The variable's value is never shown.
    expect(review.textContent.includes('debug')).toBe(false);
    await click(review.querySelector('[data-rw-action="close-review"]'));
    await settle();
    await click(barButton('save'));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/save', {
        site_id: '1', startCmd: './bin/app --port $PORT --quiet', env: 'LOG_LEVEL=debug', apply: 'auto',
    }]]);
    await answerPost(server, 'app/save', success({ message: 'Saved. The application was restarted.', effect: 'restart' }));
    expect([bar(), leaveGuard.isDirty(), document.querySelector('[data-rw-tab-unsaved]')]).toEqual([null, false, null]);
});

test('the listen mode changes the start command along: its section becomes dirty and the review marks it', async () => {
    await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=web' });
    const unix = Array.from(section('web').querySelectorAll('input[name="rw-web-listen"]')).find(node => node.value === 'unix');
    await choose(unix);
    expect(tab().querySelector('[data-rw-section-link="commands"] [data-rw-marks]')).not.toBeNull();
    await click(barButton('review'));
    await settle();
    const review = dialogWith('Console.saveBar.review');
    const row = review.querySelector('[data-rw-review-row="startCmd:"]');
    expect([Boolean(row), row && row.textContent.includes('Console.review.along'), row && row.textContent.includes('--socket $RUNWAY_SOCKET')]).toEqual([true, true, true]);
});

test('a partial failure: the operations are saved, the refused save keeps its sections dirty with a summary that links to the field', async () => {
    // The card of the history opens its part of the Deployments section (the parts of a section of several cards fold).
    const { server } = await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=history' });
    expect(Array.from(section('deployments').querySelectorAll('[data-rw-part-open="true"]')).map(node => node.getAttribute('data-rw-part'))).toEqual(['history']);
    await type(named(section('deployments'), 'history_limit'), '30');
    await openSection('commands');
    await type(named(section('commands'), 'startCmd'), './bin/app --broken');
    await click(barButton('save'));
    // Operations first; the second request only after the first answered.
    expect(server.posts.map(post => post.path)).toEqual(['app/operations']);
    await answerPost(server, 'app/operations', success({ message: 'Optional operations saved.' }));
    expect(server.posts.map(post => post.path)).toEqual(['app/operations', 'app/save']);
    await answerPost(server, 'app/save', { status: 'error', errors: { startCmd: ['The start command is invalid.'] } });
    await wait(50);
    // The deployments are saved (no mark), the commands keep theirs with the error.
    expect(tab().querySelector('[data-rw-section-link="deployments"] [data-rw-marks]')).toBeNull();
    expect(tab().querySelector('[data-rw-section-link="commands"] [data-rw-marks]').getAttribute('data-rw-marks')).toBe('dirty errors');
    const summary = document.querySelector('[data-rw-error-summary]');
    expect(summary.textContent).toContain('Console.errors.title');
    expect(summary.textContent).toContain('The start command is invalid.');
    await openSection('source');
    await click(summary.querySelector('[data-rw-error-link="startCmd"]'));
    await wait(400);
    expect([here().get('section'), document.activeElement.getAttribute('name')]).toEqual(['commands', 'startCmd']);
    expect(bar().querySelector('[data-rw-save-bar-title]').textContent).toContain('Card.commands.title');
    expect(bar().querySelector('[data-rw-save-bar-title]').textContent.includes('Card.notifications.deployments')).toBe(false);
});

test('the parts of the Deployments section fold: the first opens, a heading opens and closes its part, a changed part stays open', async () => {
    await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=deployments' });
    const opened = () => Array.from(section('deployments').querySelectorAll('[data-rw-part-open="true"]')).map(node => node.getAttribute('data-rw-part'));
    const toggle = id => section('deployments').querySelector(`[data-rw-part-heading="${id}"]`);
    expect([opened(), toggle('history').getAttribute('aria-expanded')]).toEqual([['triggers'], 'false']);
    await click(toggle('history'));
    await settle();
    expect([opened(), toggle('history').getAttribute('aria-expanded')]).toEqual([['triggers', 'history'], 'true']);
    await type(named(section('deployments'), 'history_limit'), '30');
    await click(toggle('history'));
    await settle();
    // A part with unsaved changes stays open (its values are on the screen).
    expect(opened()).toEqual(['triggers', 'history']);
    await click(toggle('triggers'));
    await settle();
    expect(opened()).toEqual(['history']);
});

test('isolation is outside the bar: its own confirmed "Save and rebuild", unavailable while other sections are dirty', async () => {
    const { server } = await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=isolation', edit: base => {
        base.isolation.options.enabled = true;
    } });
    await type(named(section('isolation'), 'writable_paths'), 'tmp');
    // Its change is not the bar's.
    expect(bar()).toBeNull();
    const rebuild = () => section('isolation').querySelector('[data-rw-isolation-save] [data-rw-action="save"]');
    expect(rebuild().textContent).toBe('Save.action.rebuild');
    await openSection('commands');
    await type(named(section('commands'), 'startCmd'), './bin/app --x');
    await openSection('isolation');
    expect([rebuild().getAttribute('aria-disabled') === 'true' || rebuild().disabled, section('isolation').textContent.includes('Save.isolation.blocked')]).toEqual([true, true]);
    await click(rebuild());
    expect(dialogWith('Confirm.isolation')).toBeNull();
    await click(barButton('discard'));
    await settle();
    // Clean elsewhere: the question first, then the whole policy to its own endpoint.
    await click(rebuild());
    await settle();
    const question = dialogWith('Confirm.isolation');
    expect(question).not.toBeNull();
    await click(question.querySelector('[data-rw-confirm="confirm"]'));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/isolation', {
        site_id: '1', options: { enabled: true, network: 'shared', writable_paths: ['tmp'], socket_paths: [] },
    }]]);
});

test('"Find a setting" finds the document root by its label and puts the focus on it in its section', async () => {
    await console_({ app: { documentRootAllowed: true } });
    const find = tab().querySelector('[data-rw-find]');
    await type(find, 'Domain.form.documentRoot');
    const results = Array.from(tab().querySelectorAll('[data-rw-find-result]')).map(node => node.getAttribute('data-rw-find-result'));
    expect(results).toEqual(['web:web:documentRoot']);
    await click(tab().querySelector('[data-rw-find-result="web:web:documentRoot"]'));
    await wait(400);
    expect([here().get('section'), document.activeElement.getAttribute('name'), find.value]).toEqual(['web', 'documentRoot', '']);
    // Nothing that matches says so.
    await type(tab().querySelector('[data-rw-find]'), 'zzz-nothing');
    expect(tab().querySelector('[data-rw-find-results="0"]').textContent).toBe('Console.findNone');
});

test('Ctrl+S saves what the bar would; a restart asks first where the account wants the question', async () => {
    const asked = await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=commands', prefs: { confirmRestart: true } });
    await type(named(section('commands'), 'startCmd'), './bin/app --x');
    await key(named(section('commands'), 'startCmd'), { key: 's', code: 'KeyS', ctrlKey: true });
    await settle();
    expect([asked.server.posts.length, Boolean(dialogWith('Confirm.restart.title'))]).toEqual([0, true]);
    await click(dialogWith('Confirm.restart.title').querySelector('[data-rw-confirm="confirm"]'));
    expect(asked.server.posts.map(post => [post.path, post.body.apply])).toEqual([['app/save', 'auto']]);
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    opened.close();
    leaveGuard.reset();
    // In Advanced the question is not asked unless the account wants it (decision D4).
    const quiet = await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=commands' });
    await type(named(section('commands'), 'startCmd'), './bin/app --x');
    await key(named(section('commands'), 'startCmd'), { key: 's', code: 'KeyS', ctrlKey: true });
    await settle();
    expect([quiet.server.posts.map(post => post.path), dialogWith('Confirm.restart.title')]).toEqual([['app/save'], null]);
});

test('the danger zone: unticking "Enable the application" makes the bar "Disable application", behind its question', async () => {
    const { server } = await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=danger' });
    await click(section('danger').querySelector('input[type="checkbox"][name="enabled"]'));
    await settle();
    expect([barButton('save').textContent, bar().querySelector('[data-rw-effect]').textContent]).toEqual(['Card.danger.disable', 'Confirm.disable.body']);
    await click(barButton('save'));
    await settle();
    const question = dialogWith('Confirm.disable.title');
    expect(server.posts).toEqual([]);
    await click(question.querySelector('[data-rw-confirm="confirm"]'));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/save', { site_id: '1', enabled: false, apply: 'auto' }]]);
});

test('the manual form of a domain without an application: the essential sections and "Save and deploy", which enables it', async () => {
    const { server, base } = await console_({ path: '/domain?site_id=1&view=advanced', key: 'notSetUp' });
    expect(Array.from(tab().querySelectorAll('[data-rw-section-link]')).map(node => node.getAttribute('data-rw-section-link'))).toEqual(['source', 'commands', 'env', 'web']);
    expect([barButton('save').textContent, barButton('review'), barButton('discard')]).toEqual(['Save.action.deploy', null, null]);
    // "Use the guided setup" is the header's.
    expect(document.querySelector('[data-rw-hero="compact"] [data-rw-action="wizard"]')).not.toBeNull();
    await click(barButton('save'));
    const [post] = server.posts;
    expect([post.path, post.body.enabled, post.body.apply, post.body.runtime, post.body.startCmd]).toEqual(['app/save', true, 'auto', base.app.config.runtime, base.app.config.startCmd]);
});

test('"Edit all policies on one page": the policy forms inline, two policies saved with one request', async () => {
    open('/settings');
    const settings = clone(demo.admin.settings);
    const server = serve({ context: () => success(demo.admin.context), settings: () => success(settings) });
    await act(async () => root.render(createElement(Server, { baseUrl: BASENAME })));
    await settle();
    await click(document.querySelector('[data-rw-action="edit-all"]'));
    await settle();
    expect(here().get('view')).toBe('advanced');
    const inline = document.querySelector('[data-rw-policies-inline]');
    expect(Array.from(inline.querySelectorAll('[data-rw-section]')).map(node => node.getAttribute('data-rw-section')))
        .toEqual(['limits', 'ports', 'plans', 'zerodowntime', 'defaults', 'webhook', 'updates']);
    await type(inline.querySelector('[name="portMin"]'), '21000');
    await type(inline.querySelector('[name="maxAppsPerSubscription"]'), '7');
    // One bar for both cards, with "Review changes" (no effect line: a server policy restarts nothing).
    expect([bar().querySelector('[data-rw-save-bar-title]').textContent.indexOf('Console.saveBar.unsaved'), Boolean(barButton('review')), bar().querySelector('[data-rw-effect]')])
        .toEqual([0, true, null]);
    await click(barButton('save'));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['settings', { portMin: 21000, maxAppsPerSubscription: 7 }]]);
    await answerPost(server, 'settings', success({ ...settings, portMin: 21000, maxAppsPerSubscription: 7 }));
    expect([bar(), leaveGuard.isDirty()]).toEqual([null, false]);
    // Back to the cards.
    await click(inline.querySelector('[data-rw-action="show-cards"]'));
    await settle();
    expect([here().get('view'), Boolean(document.querySelector('[data-rw-card-id="ports"]'))]).toEqual([null, true]);
});

// The repair of WP5.2 -------------------------------------------------------------------------

/** The Server page with the answers of a server whose first-run list is open (the resource profile not chosen). */
const serverPage = async path => {
    open(path);
    const settings = clone(demo.admin.settings);
    const server = serve({
        context: () => success({ ...clone(demo.admin.context), userKey: 'k1', prefs: { serverSetup: null } }),
        settings: () => success(settings),
        overview: () => success(demo.admin.serverOnly),
        toolchains: () => success(demo.admin.toolchains),
        update: () => success(demo.admin.update),
        metrics: () => success(demo.admin.metrics),
    });
    await act(async () => root.render(createElement(Server, { baseUrl: BASENAME })));
    await settle();
    return { server, settings };
};

test('"Edit all policies on one page": while a refused field keeps its error, typing in a field keeps the focus there (review of WP5.2)', async () => {
    const { server } = await serverPage('/settings?view=advanced');
    const inline = document.querySelector('[data-rw-policies-inline]');
    const field = name => inline.querySelector(`[name="${name}"]`);
    await type(field('portMin'), '5');
    await type(field('maxAppsPerSubscription'), '99999');
    await click(barButton('save'));
    await answerPost(server, 'settings', { status: 'error', errors: { portMin: ['The first port is out of range.'], maxAppsPerSubscription: ['Too many applications.'] } });
    // The notices take the focus and keep it (the library would move it to a field with an error half a second later
    // whenever its errors object is another one; with a form per section, to the last section's).
    await wait(600);
    const notices = inline.querySelector('[data-rw-policies-errors]');
    expect([document.activeElement === notices, Array.from(notices.querySelectorAll('[data-rw-error-link]')).map(node => node.getAttribute('data-rw-error-link'))])
        .toEqual([true, ['portMin', 'maxAppsPerSubscription']]);
    // Each field shows its own error.
    expect([field('portMin').closest('.pul-form-field').textContent.includes('The first port is out of range.'),
        field('maxAppsPerSubscription').closest('.pul-form-field').textContent.includes('Too many applications.')]).toEqual([true, true]);
    await click(notices.querySelector('[data-rw-error-link="maxAppsPerSubscription"]'));
    expect(document.activeElement).toBe(field('maxAppsPerSubscription'));
    // Key by key: the focus and the typed value stay in the field, the other field keeps its error.
    for (const value of ['9999', '999', '99']) {
        await type(field('maxAppsPerSubscription'), value);
        // Longer than the library waits before it focuses a field with an error.
        await wait(600);
        expect([document.activeElement === field('maxAppsPerSubscription'), field('maxAppsPerSubscription').value]).toEqual([true, value]);
    }
    expect(inline.querySelector('[data-rw-section="ports"]').textContent.includes('The first port is out of range.')).toBe(true);
    expect(inline.querySelector('[data-rw-section="plans"]').textContent.includes('Too many applications.')).toBe(false);
    // A field without an error keeps the focus too.
    await type(field('portMax'), '20001');
    await wait(600);
    expect(document.activeElement === field('portMax')).toBe(true);
    expect(Array.from(inline.querySelectorAll('[data-rw-error-link]')).map(node => node.getAttribute('data-rw-error-link'))).toEqual(['portMin']);
});

test('"Edit all policies on one page": a policy card of the address or of "Set up" is its section, with the focus on its heading and no drawer (review of WP5.2)', async () => {
    await serverPage('/settings?view=advanced&card=ports');
    await wait(400);
    // The address loses the card (the entry replaced); no drawer opens.
    expect([here().get('card'), here().get('view'), document.activeElement.getAttribute('data-rw-section-heading'), Boolean(document.querySelector('[data-rw-drawer]'))])
        .toEqual([null, 'advanced', 'ports', false]);
    // "Set up" of the first-run list: the section of the resource limits.
    await click(document.querySelector('[data-rw-setup] [data-rw-action="setup-profile"]'));
    await wait(400);
    expect([here().get('card'), document.activeElement.getAttribute('data-rw-section-heading'), Boolean(document.querySelector('[data-rw-drawer]'))]).toEqual([null, 'limits', false]);
});

test('"Edit all policies on one page": "Review changes" shows a port as its field does, without grouping (review of WP5.2)', async () => {
    await serverPage('/settings?view=advanced');
    await type(document.querySelector('[data-rw-policies-inline] [name="portMax"]'), '20001');
    await click(barButton('review'));
    await settle();
    const row = dialogWith('Console.saveBar.review').querySelector('[data-rw-review-row="portMax"]');
    expect(row.textContent.includes('20001')).toBe(true);
    expect(/20[,.\u00a0\u202f]001/.test(row.textContent)).toBe(false);
});

const modeButton = mode => document.querySelector(`[data-rw-mode-switch] [data-rw-mode="${mode}"]`);
const pressed = () => ['simple', 'advanced'].filter(mode => modeButton(mode).getAttribute('aria-pressed') === 'true');

test('the mode switch with unsaved changes: after "Stay" the switch shows Advanced again, and a second click on Simple asks again (review of WP5.2)', async () => {
    await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=commands' });
    await type(named(section('commands'), 'startCmd'), './bin/app --stay');
    expect(pressed()).toEqual(['advanced']);
    // A click on a button focuses it (jsdom's click events do not).
    modeButton('simple').focus();
    await click(modeButton('simple'));
    await settle();
    expect(Boolean(dialogWith('Confirm.mode.title'))).toBe(true);
    await click(dialogWith('Confirm.mode.title').querySelector('[data-rw-confirm="stay"]'));
    // The library animates the dialog out.
    await wait(400);
    expect([document.querySelector('[data-rw-app]').getAttribute('data-rw-app'), pressed(), Boolean(dialogWith('Confirm.mode.title'))]).toEqual(['advanced', ['advanced'], false]);
    // The focus is back on the button that was chosen.
    expect(document.activeElement).toBe(modeButton('simple'));
    await click(modeButton('simple'));
    await settle();
    expect(Boolean(dialogWith('Confirm.mode.title'))).toBe(true);
    // "Discard" switches.
    await click(dialogWith('Confirm.mode.title').querySelector('[data-rw-confirm="discard"]'));
    await wait(400);
    expect([document.querySelector('[data-rw-app]').getAttribute('data-rw-app'), pressed(), here().get('view')]).toEqual(['simple', ['simple'], 'simple']);
});

test('"Save" of the mode question that fails: the page stays Advanced, says "Not saved", and opens the section of the refused field with the focus on its notices (review of WP5.2)', async () => {
    const { server } = await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=commands' });
    await type(named(section('commands'), 'startCmd'), './bin/app --broken');
    await openSection('source');
    await click(modeButton('simple'));
    await settle();
    await click(dialogWith('Confirm.mode.title').querySelector('[data-rw-confirm="save"]'));
    expect(server.posts.map(post => post.path)).toEqual(['app/save']);
    await answerPost(server, 'app/save', { status: 'error', errors: { startCmd: ['The start command is invalid.'] } });
    await wait(400);
    const notices = document.querySelector('[data-rw-console-errors]');
    expect([Boolean(dialogWith('Confirm.mode.title')), document.querySelector('[data-rw-app]').getAttribute('data-rw-app'), pressed(), here().get('tab'), here().get('section')])
        .toEqual([false, 'advanced', ['advanced'], 'settings', 'commands']);
    expect([document.activeElement === notices, notices.textContent.includes('The start command is invalid.')]).toEqual([true, true]);
    // Said by the page's live region (the question's own went with it).
    expect(Array.from(document.querySelectorAll('[data-rw-live]')).map(node => node.textContent).join(' ')).toContain('Console.saveBar.failed');
    // The value is kept, and the switch asks again.
    expect(named(section('commands'), 'startCmd').value).toBe('./bin/app --broken');
    await click(modeButton('simple'));
    await settle();
    expect(Boolean(dialogWith('Confirm.mode.title'))).toBe(true);
});

test('isolation has its own "Discard", and a refused field of the policy stands under the field (review of WP5.2)', async () => {
    const { server } = await console_({ path: '/domain?site_id=1&view=advanced&tab=settings&section=isolation', edit: base => {
        base.isolation.options.enabled = true;
    } });
    const discard = () => section('isolation').querySelector('[data-rw-action="discard-isolation"]');
    expect(discard()).toBeNull();
    const saved = named(section('isolation'), 'writable_paths').value;
    await type(named(section('isolation'), 'writable_paths'), 'tmp');
    expect([leaveGuard.isDirty(), Boolean(tab().querySelector('[data-rw-section-link="isolation"] [data-rw-marks]'))]).toEqual([true, true]);
    await click(discard());
    await wait(20);
    expect([named(section('isolation'), 'writable_paths').value === saved, leaveGuard.isDirty(), Boolean(tab().querySelector('[data-rw-section-link="isolation"] [data-rw-marks]')), Boolean(discard())])
        .toEqual([true, false, false, false]);
    expect(document.activeElement.getAttribute('data-rw-action')).toBe('save');
    // A refusal of a field: under the field, and the notice asks to correct it.
    await type(named(section('isolation'), 'writable_paths'), '../escape');
    await click(section('isolation').querySelector('[data-rw-isolation-save] [data-rw-action="save"]'));
    await settle();
    await click(dialogWith('Confirm.isolation').querySelector('[data-rw-confirm="confirm"]'));
    await answerPost(server, 'app/isolation', { status: 'error', errors: { writable_paths: ['A path must stay inside the application.'] } });
    const field = named(section('isolation'), 'writable_paths').closest('.pul-form-field');
    expect([field.textContent.includes('A path must stay inside the application.'), section('isolation').querySelector('[data-rw-isolation-save] [data-rw-error]').textContent])
        .toEqual([true, 'Common.fixErrors']);
    // Changing the field takes its error away.
    await type(named(section('isolation'), 'writable_paths'), 'storage');
    expect([field.textContent.includes('A path must stay inside the application.'), Boolean(section('isolation').querySelector('[data-rw-isolation-save] [data-rw-error]'))]).toEqual([false, false]);
});

test('"Find a setting" of a customer finds the limits the administrator manages, and leads to their section (review of WP5.2)', async () => {
    await console_({ role: 'customer' });
    // A customer has no isolation section: the limits are the read-only card of what the administrator manages.
    expect(Array.from(tab().querySelectorAll('[data-rw-section-link]')).map(node => node.getAttribute('data-rw-section-link'))).not.toContain('isolation');
    await type(tab().querySelector('[data-rw-find]'), 'Domain.form.memoryMb');
    const results = Array.from(tab().querySelectorAll('[data-rw-find-result]')).map(node => node.getAttribute('data-rw-find-result'));
    expect(results).toEqual(['limits:managed:memoryMb']);
    await click(tab().querySelector('[data-rw-find-result="limits:managed:memoryMb"]'));
    await wait(400);
    expect([here().get('section'), document.activeElement.getAttribute('data-rw-section-heading')]).toEqual(['limits', 'limits']);
});
