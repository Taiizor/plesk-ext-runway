// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';
import { BASENAME, withRouter } from './testRouter';

// The card drawers of WP3.2 on the application page (docs/UI-REDESIGN.md sections 3.1, 3.3, 5.6 and
// 7.7): the four cards of "Your application" opened by their address, on the real library's Drawer,
// Form, fields and buttons, with the page's own data and requests. The file sorts after
// simpleMode.test.js on purpose: a route component keeps the withStatusMessages of the first test
// file that imports it, and the earlier files collect the page's toasts through their own.
const library = await loadLibrary();
const real = {};
['Alert', 'Button', 'Checkbox', 'Dialog', 'Drawer', 'Form', 'FormField', 'FormFieldCheckbox', 'FormFieldSelect', 'FormFieldText', 'Heading', 'Icon', 'Input',
    'Paragraph', 'Section', 'SegmentedControl', 'Select', 'SelectOption', 'Status', 'Text', 'TextArea', 'Tooltip'].forEach(name => {
    real[name] = library[name];
});
real.Translate = ({ content, params }) => createElement('span', null, params && Object.keys(params).length ? `${content} ${JSON.stringify(params)}` : content);
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ ...real, withRouter }));
const { default: Domain } = await import('../../src/frontend/Domain');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { resetSessionPrefs } = await import('../../src/frontend/lib/usePrefs');
const { clearDrafts } = await import('../../src/frontend/lib/draftStore');
const { clone, demo, STATUS, variant } = await import('./fixtures/index.js');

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
const DOWN = { stopped: false, service: { active_state: 'failed', sub_state: 'failed', result: 'exit-code', main_pid: 0 }, listener: 'none', health: 'unknown' };

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
const original = { fetch: globalThis.fetch };
let opened;
let root;

const open = path => {
    opened = openPage('<div id="root"></div>', { url: `http://localhost${BASENAME}${path}` });
    opened.dom.window.HTMLElement.prototype.attachEvent = () => null;
    opened.dom.window.HTMLElement.prototype.detachEvent = () => null;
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

/** The page of the demo's Go application with a card's drawer open by its address. */
const page = async ({ card, status = null, app = null, prefs = null, userKey = null, extra = {}, statusOf = null, appOf = null, appFor = null } = {}) => {
    open(`/domain?site_id=1&card=${card}`);
    const base = variant('running', { status, app: { ...(app || {}), config: { ...CONFIG, ...((app && app.config) || {}) } } });
    // The defaults as they are here, not merged with the capture's (whose PHP variants name its toolchains).
    base.app.defaults = clone(DEFAULTS);
    const context = { ...clone(demo.admin.context), ...(prefs ? { prefs } : {}), ...(userKey ? { userKey } : {}) };
    const server = serve({
        context: () => success(context),
        app: address => success(appFor ? appFor(address, base.app) : (appOf ? appOf(base.app) : base.app)),
        'app/status': () => success(statusOf ? statusOf(base.status) : base.status),
        'app/operations': () => success(base.operations),
        'app/schedules': () => success(base.schedules),
        'app/isolation': () => success(base.isolation),
        'app/logs': () => success({ log: '' }),
        'app/metrics': () => success({ latest: null }),
        ...extra,
    });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASENAME })));
    await settle();
    await wait(60);
    return { server, base };
};
const drawer = () => document.querySelector('.rw-card-drawer');
const footer = () => drawer().querySelector('.pul-drawer__footer');
const actions = () => Array.from(footer().querySelectorAll('button')).map(node => node.getAttribute('data-rw-action'));
const button = action => footer().querySelector(`[data-rw-action="${action}"]`);
const effect = () => {
    const line = drawer().querySelector('.rw-card-drawer__effect [data-rw-effect]');
    return line ? {
        level: line.getAttribute('data-rw-effect'),
        text: line.querySelector('.rw-effect__line').textContent,
        intent: (line.querySelector('.pul-status').className.match(/pul-status--(\w+)/) || [])[1],
        notes: Array.from(line.querySelectorAll('.rw-effect__note')).map(node => node.textContent),
    } : null;
};
const field = name => drawer().querySelector(`[name="${name}"]`);
const answer = async (server, path, json) => {
    const post = server.posts.filter(item => item.path === path).pop();
    await act(async () => {
        post.answer(success(json));
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    return post;
};
const here = () => new URLSearchParams(window.location.search);

// The rows of section 7.7 -------------------------------------------------------------------

/** One change of a card that has a known level: live (a static path), restart (a variable), build (the build command). */
const EDITS = {
    live: { card: 'web', run: () => type(field('staticPaths'), '/assets') },
    restart: { card: 'env', run: async () => {
        await click(drawer().querySelector('[data-rw-action="add-variable"]'));
        const names = drawer().querySelectorAll('[data-rw-kv-name]');
        await type(names[names.length - 1], 'LOG_LEVEL');
        const values = drawer().querySelectorAll('[data-rw-kv-value]');
        await type(values[values.length - 1], 'debug');
    } },
    build: { card: 'commands', run: () => type(field('buildCmd'), 'go build -trimpath -o bin/app .') },
};
const ROWS = [
    { level: 'live', state: 'running', status: null, line: ['Save.effect.live', 'info'], primary: 'Common.save', defer: null },
    { level: 'live', state: 'down', status: DOWN, line: ['Save.effect.liveOff', 'info'], primary: 'Common.save', defer: null },
    { level: 'live', state: 'stopped', status: STATUS.stoppedByUser, line: ['Save.effect.liveOff', 'info'], primary: 'Common.save', defer: null },
    { level: 'restart', state: 'running, can switch', status: STATUS.switchable, line: ['Save.effect.restartZd', 'info'], primary: 'Save.action.restart', defer: 'Save.defer.restart' },
    { level: 'restart', state: 'running', status: null, line: ['Save.effect.restart', 'warning'], primary: 'Save.action.restart', defer: 'Save.defer.restart' },
    { level: 'restart', state: 'down', status: DOWN, line: ['Save.effect.restartDown', 'info'], primary: 'Save.action.restart', defer: null },
    { level: 'restart', state: 'stopped', status: STATUS.stoppedByUser, line: ['Save.effect.off', 'info'], primary: 'Common.save', defer: null },
    { level: 'build', state: 'running', status: null, line: ['Save.effect.build', 'warning'], primary: 'Save.action.deploy', defer: 'Save.defer.build' },
    { level: 'build', state: 'down', status: DOWN, line: ['Save.effect.buildDown', 'info'], primary: 'Save.action.deploy', defer: null },
    { level: 'build', state: 'stopped', status: STATUS.stoppedByUser, line: ['Save.effect.buildStopped', 'info'], primary: 'Common.save', defer: null },
    { level: 'build', state: 'disabled', status: STATUS.disabled, line: ['Save.effect.off', 'info'], primary: 'Common.save', defer: null },
    { level: 'build', state: 'suspended', status: STATUS.suspended, line: ['Save.effect.off', 'info'], primary: 'Common.save', defer: null },
];

ROWS.forEach(row => {
    test(`section 7.7: ${row.level}, ${row.state}`, async () => {
        const edit = EDITS[row.level];
        const { server } = await page({ card: edit.card, status: row.status });
        expect(drawer().getAttribute('data-rw-drawer')).toBe(edit.card);
        // A clean drawer has no line and a Save that says why it waits.
        expect(effect()).toBe(null);
        await edit.run();
        const shown = effect();
        expect([shown.level, shown.text, shown.intent]).toEqual([row.level, ...row.line]);
        expect(button('save').textContent).toBe(row.primary);
        expect(actions()).toEqual(row.defer ? ['save', 'save-later', 'cancel'] : ['save', 'cancel']);
        if (row.defer) {
            expect(button('save-later').textContent).toBe(row.defer);
            expect(shown.notes).toEqual(['Save.defer.note']);
        }
        // Both buttons are described by the line.
        expect(button('save').getAttribute('aria-describedby')).toBe(drawer().querySelector('[data-rw-effect]').id);
        await click(button('save'));
        expect(server.posts.map(post => [post.path, post.body.apply])).toEqual([['app/save', 'auto']]);
    });
});

test('section 7.7 while a deployment runs: a live change waits in the queue and is sent when the job ends; a restart waits with its reason', async () => {
    let job = STATUS.deploying.deploy;
    const { server } = await page({ card: 'web', status: STATUS.deploying, statusOf: status => ({ ...status, deploy: job }) });
    await type(field('staticPaths'), '/assets');
    expect([effect().text, effect().notes]).toEqual(['Save.effect.live', ['Ui.deployRunning']]);
    expect([actions(), button('save-queue').textContent]).toEqual([['save-queue', 'cancel'], 'Ui.saveAfterDeploy']);
    await click(button('save-queue'));
    await settle();
    // Nothing is sent; the drawer closed and the card says that its save waits, with "Cancel".
    expect(server.posts).toEqual([]);
    expect(here().get('card')).toBe(null);
    const card = document.querySelector('[data-rw-card-id="web"]');
    expect(card.querySelector('[data-rw-queued="queued"]').textContent).toContain('Ui.saveQueued');
    // A queued save is unsaved work for the leave guard.
    expect(leaveGuard.isDirty()).toBe(true);
    // The job ends: the save goes, with apply "auto".
    job = { ...STATUS.deploying.deploy, state: 'succeeded' };
    await wait(2300);
    await settle();
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/save', { site_id: '1', staticPaths: ['/assets'], apply: 'auto' }]]);
    await answer(server, 'app/save', { message: 'Saved.', effect: 'live', pending: null });
    expect(Boolean(document.querySelector('[data-rw-card-id="web"] [data-rw-queued]'))).toBe(false);
    expect(leaveGuard.isDirty()).toBe(false);
}, 20000);

test('section 7.7: a queued save that fails after the deployment puts the card into the error state; its drawer offers the values, "Discard" drops them', async () => {
    let job = STATUS.deploying.deploy;
    const { server } = await page({ card: 'web', status: STATUS.deploying, statusOf: status => ({ ...status, deploy: job }) });
    await type(field('staticPaths'), '/assets');
    await click(button('save-queue'));
    await settle();
    job = { ...STATUS.deploying.deploy, state: 'failed' };
    await wait(2300);
    await settle();
    // Sent when the job ended, whether it succeeded or failed; the server refuses it.
    const post = server.posts.find(item => item.path === 'app/save');
    expect(post.body).toEqual({ site_id: '1', staticPaths: ['/assets'], apply: 'auto' });
    await act(async () => {
        post.answer({ status: 'error', errors: ['The disk is full.'] });
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    const card = () => document.querySelector('[data-rw-card-id="web"]');
    expect(card().querySelector('[data-rw-queued]').getAttribute('data-rw-queued')).toBe('failed');
    expect(card().textContent).toContain('Save.queueFailed');
    expect(card().querySelector('[data-rw-action="cancel-save"]').textContent).toBe('Ui.discard');
    // Its drawer offers the values that were not saved.
    await click(card().querySelector('button[data-rw-card="web"]'));
    await settle();
    await wait(30);
    expect(here().get('card')).toBe('web');
    expect(Boolean(drawer().querySelector('[data-rw-draft]'))).toBe(true);
    await click(drawer().querySelector('[data-rw-draft-action="restore"]'));
    await settle();
    expect(field('staticPaths').value).toBe('/assets');
    // "Discard" on the card drops the failed save.
    await click(drawer().querySelector('[data-rw-action="cancel"]'));
    await settle();
    const leave = Array.from(document.querySelectorAll('button')).find(node => node.textContent === 'Confirm.leave.action' || node.textContent === 'ClosingConfirmation.confirm');
    if (leave) {
        await click(leave);
        await settle();
    }
    await click(card().querySelector('[data-rw-action="cancel-save"]'));
    await settle();
    expect(Boolean(card().querySelector('[data-rw-queued]'))).toBe(false);
}, 20000);

/** The card's own button on the page (it opens the drawer again). */
const cardButton = id => document.querySelector(`[data-rw-card-id="${id}"] button[data-rw-card="${id}"]`);
const reopen = async id => {
    await click(cardButton(id));
    await settle();
    await wait(30);
};
/** The library's "More options" section of Web access, opened. */
const openMore = async () => {
    const toggle = drawer().querySelector('[data-rw-form="web"] .pul-section__control-button--collapse');
    if (toggle && toggle.getAttribute('aria-expanded') === 'false') {
        await click(toggle);
        await settle();
    }
};
/** The status and the page's answer both report the deployment as it is now (the page reloads its answer after a save). */
const following = job => ({
    statusOf: status => ({ ...status, deploy: job() }),
    appOf: answer => ({ ...answer, status: { ...(answer.status || {}), deploy: job() } }),
});
const enabled = node => Boolean(node) && node.getAttribute('aria-disabled') !== 'true' && !node.disabled;
const closingQuestion = () => Array.from(document.querySelectorAll('button')).find(node => node.textContent === 'Confirm.leave.action' || node.textContent === 'ClosingConfirmation.confirm') || null;

test('section 7.7 (repair of WP3.2): a card whose save waits opens on the waiting values; a second queued save carries both changes', async () => {
    let job = STATUS.deploying.deploy;
    const { server } = await page({ card: 'web', status: STATUS.deploying, ...following(() => job) });
    await type(field('staticPaths'), '/assets');
    await click(button('save-queue'));
    await settle();
    expect(here().get('card')).toBe(null);
    // Opened again: the waiting values, said at the top, compared with what the server has.
    await reopen('web');
    expect(here().get('card')).toBe('web');
    expect(field('staticPaths').value).toBe('/assets');
    expect(drawer().querySelector('[data-rw-queued-save]').textContent).toContain('Ui.saveQueued');
    expect([enabled(button('save-queue')), effect().text]).toEqual([true, 'Save.effect.live']);
    // Closing loses nothing (the save still waits): no question.
    await click(button('cancel'));
    await settle();
    expect([closingQuestion(), here().get('card')]).toEqual([null, null]);
    expect(document.querySelector('[data-rw-card-id="web"] [data-rw-queued]').getAttribute('data-rw-queued')).toBe('queued');
    // Another field changed: queued again, in place of the first save, with both changes.
    await reopen('web');
    await openMore();
    await type(field('proxyTimeout'), '120');
    expect(enabled(button('save-queue'))).toBe(true);
    await click(button('save-queue'));
    await settle();
    expect(server.posts).toEqual([]);
    job = { ...STATUS.deploying.deploy, state: 'succeeded' };
    await wait(2300);
    await settle();
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/save', { site_id: '1', staticPaths: ['/assets'], proxyTimeout: 120, apply: 'auto' }]]);
    await answer(server, 'app/save', { message: 'Saved.', effect: 'live', pending: null });
    expect(Boolean(document.querySelector('[data-rw-card-id="web"] [data-rw-queued]'))).toBe(false);
}, 20000);

test('section 7.7 (repair of WP3.2): "Cancel" of a waiting save: nothing is sent, and the drawer opens on the stored values again', async () => {
    let job = STATUS.deploying.deploy;
    const { server } = await page({ card: 'web', status: STATUS.deploying, ...following(() => job) });
    await type(field('staticPaths'), '/cancelled');
    await click(button('save-queue'));
    await settle();
    await click(document.querySelector('[data-rw-card-id="web"] [data-rw-action="cancel-save"]'));
    await settle();
    expect(Boolean(document.querySelector('[data-rw-card-id="web"] [data-rw-queued]'))).toBe(false);
    expect(leaveGuard.isDirty()).toBe(false);
    job = { ...STATUS.deploying.deploy, state: 'succeeded' };
    await wait(2300);
    await settle();
    expect(server.posts).toEqual([]);
    await reopen('web');
    expect([field('staticPaths').value, Boolean(drawer().querySelector('[data-rw-queued-save]'))]).toEqual(['', false]);
    expect([enabled(button('save')), footer().querySelector('.rw-reason').textContent]).toEqual([false, 'Save.unchanged']);
    // A change now is a change against the stored values.
    await type(field('staticPaths'), '/again');
    await click(button('save'));
    expect(server.posts.map(post => post.body)).toEqual([{ site_id: '1', staticPaths: ['/again'], apply: 'auto' }]);
}, 20000);

test('section 7.7 (repair of WP3.2): the restored values of a refused queued save can be saved again', async () => {
    let job = STATUS.deploying.deploy;
    const { server } = await page({ card: 'web', status: STATUS.deploying, ...following(() => job) });
    await type(field('staticPaths'), '/failing');
    await click(button('save-queue'));
    await settle();
    job = { ...STATUS.deploying.deploy, state: 'failed' };
    await wait(2300);
    await settle();
    const refused = server.posts.find(item => item.path === 'app/save');
    await act(async () => {
        refused.answer({ status: 'error', errors: ['The disk is full.'] });
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    expect(document.querySelector('[data-rw-card-id="web"] [data-rw-queued]').getAttribute('data-rw-queued')).toBe('failed');
    // The drawer starts from the stored values and offers the refused ones.
    await reopen('web');
    expect([field('staticPaths').value, Boolean(drawer().querySelector('[data-rw-draft]')), Boolean(drawer().querySelector('[data-rw-queued-save]'))]).toEqual(['', true, false]);
    expect(enabled(button('save'))).toBe(false);
    await click(drawer().querySelector('[data-rw-draft-action="restore"]'));
    await settle();
    expect(field('staticPaths').value).toBe('/failing');
    expect([enabled(button('save')), footer().querySelector('.rw-reason')]).toEqual([true, null]);
    await click(button('save'));
    const again = server.posts.filter(item => item.path === 'app/save');
    expect(again.length).toBe(2);
    expect(again[1].body).toEqual({ site_id: '1', staticPaths: ['/failing'], apply: 'auto' });
    await answer(server, 'app/save', { message: 'Saved.', effect: 'live', pending: null });
    // Saved: the card leaves the error state.
    expect(here().get('card')).toBe(null);
    expect(Boolean(document.querySelector('[data-rw-card-id="web"] [data-rw-queued]'))).toBe(false);
}, 20000);

test('section 7.7 while a deployment runs: Environment variables wait with the visible reason', async () => {
    const { server } = await page({ card: 'env', status: STATUS.deploying });
    await EDITS.restart.run();
    expect([effect().text, effect().notes]).toEqual(['Ui.deployRunning', []]);
    expect(actions()).toEqual(['save', 'cancel']);
    expect([button('save').getAttribute('aria-disabled'), footer().querySelector('.rw-reason').textContent]).toEqual(['true', 'Ui.deployRunning']);
    await click(button('save'));
    expect(server.posts).toEqual([]);
});

test('Web access (repair of WP3.2): a refused "Serve" or "Listen on" is said under its choice; the library\'s toggles say what they belong to', async () => {
    const { server } = await page({ card: 'web' });
    // The section toggle is named by its title, and each "Show description" by its field.
    const toggle = drawer().querySelector('.pul-section__control-button--collapse');
    expect(toggle.getAttribute('aria-labelledby').split(' ').map(id => document.getElementById(id).textContent)).toEqual(['Card.web.more']);
    const infos = Array.from(drawer().querySelectorAll('.pul-form-field__full-description [aria-label]'));
    expect(infos.length > 0).toBe(true);
    infos.forEach(info => {
        const names = info.getAttribute('aria-labelledby').split(' ').map(id => document.getElementById(id));
        expect(names[0]).toBe(info);
        expect(names[1].tagName).toBe('LABEL');
    });
    await type(field('staticPaths'), '/assets');
    await click(button('save'));
    await act(async () => {
        server.posts[0].answer({ status: 'error', errors: { listen: ['errorListenMode'], mode: ['The mode is not valid.'] } });
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    const said = selector => drawer().querySelector(`${selector}`).closest('fieldset').querySelector('.rw-choices__error');
    expect(said('[data-rw-choice="tcp"]').textContent).toBe('errorListenMode');
    expect(said('[data-rw-choice="web"]').textContent).toBe('The mode is not valid.');
    const described = said('[data-rw-choice="tcp"]').id;
    expect(drawer().querySelector('[data-rw-choice="tcp"]').closest('fieldset').getAttribute('aria-describedby').split(' ')).toContain(described);
    expect(drawer().querySelector('[data-rw-error] .rw-notice__title').textContent).toBe('Common.fixErrors');
});

test('Web access: a document root inside the application root explains that Runway opens its files for the web server (review of WP6.3)', async () => {
    await page({ card: 'web' });
    // The description of the field (the library's "Show description" next to its label).
    const explain = async () => {
        const info = field('documentRoot').closest('.pul-form-field').querySelector('.pul-form-field__full-description [aria-label]');
        await click(info);
        await settle();
        const note = document.querySelector('[data-rw-readable-note]');
        const shown = [document.body.textContent.includes('Domain.form.documentRootHint'), note ? note.textContent : null];
        await click(info);
        await settle();
        return shown;
    };
    // httpdocs lies outside apps/gotest.local: the hint alone.
    expect(await explain()).toEqual([true, null]);
    await type(field('documentRoot'), 'apps/gotest.local/wwwroot');
    expect(await explain()).toEqual([true, 'Domain.form.documentRootBuildChmod']);
    // The application root itself, or a folder beside it whose name starts the same, is no document root inside it.
    await type(field('documentRoot'), 'apps/gotest.local');
    expect((await explain())[1]).toBeNull();
    await type(field('documentRoot'), 'apps/gotest.local2/public');
    expect((await explain())[1]).toBeNull();
});

// Linked fields and the request -------------------------------------------------------------

const alsoRows = () => Array.from(drawer().querySelectorAll('[data-rw-also]')).map(item => [
    item.getAttribute('data-rw-also'),
    item.querySelector('.rw-also__from').textContent,
    item.querySelector('.rw-also__to').textContent,
    item.querySelector('.rw-also__required') ? 'required' : (item.querySelector('input[type="checkbox"]').checked ? 'kept' : 'optional'),
]);

test('Web access to a Unix socket: "Also changes" shows the new start command; the request carries it, or not when kept', async () => {
    const run = async keep => {
        const { server } = await page({ card: 'web' });
        await choose(drawer().querySelector('[data-rw-choice="unix"] input'));
        expect(alsoRows()).toEqual([['startCmd', './bin/app --port $PORT', './bin/app --socket $RUNWAY_SOCKET', 'optional']]);
        // The "Also changes" block stands between the form and the effect line, named by its title.
        const block = drawer().querySelector('[data-rw-also-changes]');
        expect(document.getElementById(block.getAttribute('aria-labelledby')).textContent).toBe('Save.alsoChanges');
        expect([effect().text, button('save').textContent, actions()]).toEqual(['Save.effect.restart', 'Save.action.restart', ['save', 'cancel']]);
        if (keep) {
            await click(drawer().querySelector('[data-rw-also="startCmd"] input[type="checkbox"]'));
            await settle();
            expect(alsoRows()[0][3]).toBe('kept');
        }
        await click(button('save'));
        return server.posts[0].body;
    };
    expect(await run(false)).toEqual({ site_id: '1', listen: 'unix', startCmd: './bin/app --socket $RUNWAY_SOCKET', apply: 'auto' });
    await act(async () => root.unmount());
    opened.close();
    expect(await run(true)).toEqual({ site_id: '1', listen: 'unix', apply: 'auto' });
}, 20000);

test('Web access to a background worker: no listener, the worker\'s start command proposed, the reach and the web fields gone', async () => {
    const { server } = await page({ card: 'web', app: { config: { startCmd: '' } } });
    expect(Boolean(drawer().querySelector('[data-rw-reach]'))).toBe(true);
    expect(drawer().querySelector('[data-rw-reach-row="PORT"]').textContent).toContain('20002');
    await choose(drawer().querySelector('[data-rw-choice="worker"] input'));
    expect(alsoRows()).toEqual([['startCmd', 'Save.empty', './bin/app --port $PORT', 'optional']]);
    expect([drawer().querySelector('[data-rw-reach]'), field('staticPaths'), drawer().querySelector('[data-rw-choice="unix"]')].map(Boolean)).toEqual([false, false, false]);
    expect(effect().text).toBe('Save.effect.restart');
    await click(button('save'));
    expect(server.posts[0].body).toEqual({ site_id: '1', mode: 'worker', listen: 'none', startCmd: './bin/app --port $PORT', apply: 'auto' });
});

/** Picks an option of the library's Select by keyboard: the arrow opens it and moves, Enter takes the highlighted option. */
const pick = async (control, label) => {
    await act(async () => control.focus());
    await key(control, { key: 'ArrowDown' });
    await settle();
    for (let step = 0; step < 20; step += 1) {
        const active = document.querySelector('[role="option"][aria-selected="true"], [role="option"].pul-select__option--highlighted, [role="listbox"] [data-highlighted="true"]');
        const options = Array.from(document.querySelectorAll('[role="option"]'));
        const target = options.find(option => option.textContent.replace(/[\u2068\u2069]/g, '').trim() === label);
        if (target) {
            await click(target);
            await settle();
            return true;
        }
        if (!active) {
            break;
        }
    }
    return false;
};

test('Code and runtime: a runtime without a Unix socket requires TCP and proposes its commands; the toolchain follows', async () => {
    const { server } = await page({ card: 'source', app: { config: { listen: 'unix', startCmd: './bin/app --socket $RUNWAY_SOCKET' } } });
    const control = drawer().querySelector('[data-rw-form="source"] [role="combobox"]');
    expect(await pick(control, 'PHP')).toBe(true);
    expect(alsoRows()).toEqual([
        ['listen', 'Domain.form.listenUnix', 'Domain.form.listenTcp', 'required'],
        ['buildCmd', 'go build -o bin/app .', 'composer install', 'optional'],
        ['startCmd', './bin/app --socket $RUNWAY_SOCKET', 'php -S 127.0.0.1:$PORT -t public', 'optional'],
    ]);
    expect(drawer().querySelector('[data-rw-also="listen"] .rw-also__required').textContent).toBe('Save.required');
    expect([effect().text, button('save').textContent]).toEqual(['Save.effect.build', 'Save.action.deploy']);
    await click(drawer().querySelector('[data-rw-also="buildCmd"] input[type="checkbox"]'));
    await settle();
    await click(button('save'));
    // The kept build command goes along with its current value; the PHP toolchain the demo has is picked.
    const body = server.posts[0].body;
    expect([body.runtime, body.listen, body.buildCmd, body.startCmd, body.apply]).toEqual(['php', 'tcp', 'go build -o bin/app .', 'php -S 127.0.0.1:$PORT -t public', 'auto']);
    expect(Object.keys(body).sort()).toEqual(['apply', 'buildCmd', 'listen', 'runtime', 'site_id', 'startCmd'].concat(Object.prototype.hasOwnProperty.call(body, 'toolchain') ? ['toolchain'] : []).sort());
});

test('Code and runtime: a typed application root is inspected (A5); its default commands are proposed and "What Runway found" is that folder\'s', async () => {
    const inspected = {
        defaults: { go: { build_cmd: 'go build -o server ./cmd/server', start_cmd: './server --port $PORT', listen: 'tcp', unix_supported: true,
            variants: { 'tcp|': { build_cmd: 'go build -o server ./cmd/server', start_cmd: './server --port $PORT', unix_supported: true } } } },
        inspect: { exists: true, entries: ['cmd', 'go.mod', 'go.sum'], entry_count: 3, detected: { go: { facts: ['go: 1.22'] } } },
    };
    const { server } = await page({ card: 'source', appFor: (address, app) => (/app_root=/.test(address) ? inspected : app) });
    await type(field('appRoot'), 'apps/other');
    // Typing waits; then the folder is asked for once.
    expect(server.asked.filter(path => /app_root=/.test(path))).toEqual([]);
    await wait(700);
    await settle();
    expect(server.asked.filter(path => /app_root=/.test(path)).map(path => decodeURIComponent(path.slice(path.indexOf('app_root=') + 9)).replace(/&.*$/, ''))).toEqual(['apps/other']);
    expect(alsoRows()).toEqual([
        ['buildCmd', 'go build -o bin/app .', 'go build -o server ./cmd/server', 'optional'],
        ['startCmd', './bin/app --port $PORT', './server --port $PORT', 'optional'],
    ]);
    expect(Array.from(drawer().querySelectorAll('[data-rw-found="files"] .rw-chip')).map(node => node.textContent)).toEqual(['cmd', 'go.mod', 'go.sum']);
    expect([effect().level, button('save').textContent]).toEqual(['build', 'Save.action.deploy']);
    await click(button('save'));
    expect(server.posts[0].body).toEqual({ site_id: '1', appRoot: 'apps/other', buildCmd: 'go build -o server ./cmd/server', startCmd: './server --port $PORT', apply: 'auto' });
});

test('section 7.7 while a deployment runs (repair of WP3.2): Code and runtime and Build and start commands wait with the visible reason', async () => {
    const runs = [['commands', EDITS.build.run], ['source', () => type(field('appRoot'), 'apps/other')]];
    for (const [index, [card, run]] of runs.entries()) {
        if (index) {
            await act(async () => root.unmount());
            opened.close();
        }
        const { server } = await page({ card, status: STATUS.deploying });
        await run();
        expect([card, effect().text, effect().notes]).toEqual([card, 'Ui.deployRunning', []]);
        expect(actions()).toEqual(['save', 'cancel']);
        expect([button('save').getAttribute('aria-disabled'), footer().querySelector('.rw-reason').textContent]).toEqual(['true', 'Ui.deployRunning']);
        await click(button('save'));
        await key(drawer().querySelector('input, textarea'), { key: 's', ctrlKey: true });
        await settle();
        expect(server.posts.filter(post => post.path === 'app/save')).toEqual([]);
    }
}, 20000);

test('Code and runtime (section 3.1, repair of WP3.2): the toolchain alone proposes the default commands of the new toolchain', async () => {
    const php = {
        build_cmd: '', start_cmd: 'php -S $HOST:$PORT -t public', listen: 'tcp', unix_supported: false,
        variants: {
            'tcp|': { build_cmd: '', start_cmd: 'php -S $HOST:$PORT -t public', unix_supported: false },
            'tcp|plesk-8.4': { build_cmd: '', start_cmd: 'php -S $HOST:$PORT -t public', unix_supported: false },
            'tcp|plesk-8.3': { build_cmd: 'composer install', start_cmd: 'php8.3 -S $HOST:$PORT -t public', unix_supported: false },
        },
    };
    const { server } = await page({
        card: 'source',
        app: { config: { runtime: 'php', toolchain: 'plesk-8.4', buildCmd: '', startCmd: 'php -S $HOST:$PORT -t public' } },
        appOf: answer => ({ ...answer, defaults: { ...answer.defaults, php } }),
    });
    expect(await pick(drawer().querySelector('[id="toolchain"]'), 'PHP 8.3.37 (Plesk)')).toBe(true);
    expect(alsoRows()).toEqual([
        ['buildCmd', 'Save.empty', 'composer install', 'optional'],
        ['startCmd', 'php -S $HOST:$PORT -t public', 'php8.3 -S $HOST:$PORT -t public', 'optional'],
    ]);
    // A toolchain is a build-level change: it cannot wait for later.
    expect([effect().text, button('save').textContent, actions()]).toEqual(['Save.effect.build', 'Save.action.deploy', ['save', 'cancel']]);
    await click(button('save'));
    expect(server.posts[0].body).toEqual({ site_id: '1', toolchain: 'plesk-8.3', buildCmd: 'composer install', startCmd: 'php8.3 -S $HOST:$PORT -t public', apply: 'auto' });
});

test('Build and start commands: a preset fills the commands and proposes the static paths and the health check path', async () => {
    const { server } = await page({ card: 'commands' });
    const control = drawer().querySelector('[data-rw-presets] [role="combobox"]');
    expect(await pick(control, 'Go Web / Gin / Fiber')).toBe(true);
    expect([field('buildCmd').value, field('startCmd').value]).toEqual(['go build -o app .', './app']);
    expect(drawer().querySelector('[data-rw-applied]').textContent).toContain('Settings.presetApplied');
    expect(alsoRows()).toEqual([['staticPaths', 'Save.empty', '/static', 'optional'], ['healthPath', '/', '/healthz', 'optional']]);
    await click(drawer().querySelector('[data-rw-also="healthPath"] input[type="checkbox"]'));
    await settle();
    await click(button('save'));
    expect(server.posts[0].body).toEqual({ site_id: '1', buildCmd: 'go build -o app .', startCmd: './app', staticPaths: ['/static'], apply: 'auto' });
});

test('Build and start commands: "Use the default commands" shows them first, fills them in, and Undo puts the old ones back', async () => {
    await page({ card: 'commands', app: { config: { buildCmd: 'make', startCmd: './run' } } });
    await click(drawer().querySelector('[data-rw-action="use-defaults"]'));
    await settle();
    const preview = drawer().querySelector('[data-rw-preview]');
    expect(Array.from(preview.querySelectorAll('[data-rw-change]')).map(item => [item.getAttribute('data-rw-change'), item.querySelector('del').textContent, item.querySelector('ins').textContent]))
        .toEqual([['buildCmd', 'make', 'go build -o bin/app .'], ['startCmd', './run', './bin/app --port $PORT']]);
    // Nothing changed yet.
    expect([field('buildCmd').value, effect()]).toEqual(['make', null]);
    await click(drawer().querySelector('[data-rw-action="apply-defaults"]'));
    await settle();
    await wait(20);
    expect([field('buildCmd').value, field('startCmd').value]).toEqual(['go build -o bin/app .', './bin/app --port $PORT']);
    expect(document.activeElement.getAttribute('data-rw-action')).toBe('undo-commands');
    await click(drawer().querySelector('[data-rw-action="undo-commands"]'));
    await settle();
    await wait(20);
    expect([field('buildCmd').value, field('startCmd').value, effect()]).toEqual(['make', './run', null]);
    expect(document.activeElement.getAttribute('data-rw-action')).toBe('use-defaults');
});

// The variables -----------------------------------------------------------------------------

test('Environment variables: Enter never saves; it moves from the name to the value and from the last value to a new row', async () => {
    // After the deferred save the server reports the marker (A3) in its status, as it does.
    let pending = null;
    const { server } = await page({
        card: 'env',
        app: { env: '# Database\nDATABASE_URL=postgres://db\nLOG_LEVEL=info' },
        statusOf: status => ({ ...status, pending }),
        appOf: answer => ({ ...answer, pending, status: { ...answer.status, pending } }),
    });
    const names = () => Array.from(drawer().querySelectorAll('[data-rw-kv-name]'));
    const values = () => Array.from(drawer().querySelectorAll('[data-rw-kv-value]'));
    expect(names().map(input => input.value)).toEqual(['DATABASE_URL', 'LOG_LEVEL']);
    // Values are masked; the icons are named with their words and the variable.
    expect(values().map(input => input.type)).toEqual(['password', 'password']);
    const show = drawer().querySelector('[data-rw-kv-row="DATABASE_URL"] [data-rw-action="toggle-value"]');
    expect(show.getAttribute('aria-labelledby').split(' ').map(id => document.getElementById(id).textContent)).toEqual(['Domain.envShow', 'DATABASE_URL']);
    await type(values()[1], 'debug');
    await key(values()[1], { key: 'Enter' });
    await settle();
    await wait(20);
    // The last value: a new row, whose name has the focus.
    expect(names().length).toBe(3);
    expect(document.activeElement === names()[2]).toBe(true);
    await type(names()[2], 'FEATURE');
    await key(names()[2], { key: 'Enter' });
    expect(document.activeElement === values()[2]).toBe(true);
    await key(values()[0], { key: 'Enter' });
    await settle();
    expect(names().length).toBe(3);
    expect(server.posts).toEqual([]);
    // The text keeps the comment and the order; the empty value of the new row is written as is.
    await click(drawer().querySelector('[data-rw-action="env-raw"]'));
    await settle();
    expect(drawer().querySelector('[data-rw-kv-raw]').value).toBe('# Database\nDATABASE_URL=postgres://db\nLOG_LEVEL=debug\nFEATURE=');
    expect([effect().text, button('save').textContent, button('save-later').textContent]).toEqual(['Save.effect.restart', 'Save.action.restart', 'Save.defer.restart']);
    // "Save, restart later": apply "defer"; the answer's pending marker brings the banner.
    await click(button('save-later'));
    expect(server.posts[0].body).toEqual({ site_id: '1', env: '# Database\nDATABASE_URL=postgres://db\nLOG_LEVEL=debug\nFEATURE=', apply: 'defer' });
    pending = { level: 'restart', since: 'now', fields: ['env'] };
    await answer(server, 'app/save', { message: 'Saved. Restart to apply.', effect: 'restart', applied: false, pending });
    expect(here().get('card')).toBe(null);
    const banner = document.querySelector('[data-rw-pending]');
    expect(banner.getAttribute('data-rw-pending')).toBe('restart');
    expect(banner.textContent).toContain('Save.defer.note');
    expect(document.querySelector('[data-rw-card-id="env"]').textContent).toContain('Save.notApplied');
});

test('"Restart now" of the pending banner: the banner goes with the status that no longer reports the marker, also while the page answer still has it', async () => {
    const marker = { level: 'restart', since: 'now', fields: ['env'] };
    let pending = marker;
    const { server } = await page({
        card: 'env',
        statusOf: status => ({ ...status, pending }),
        // The page answer is read once: it keeps the marker of the moment it was read.
        appOf: answer => ({ ...answer, pending: marker, status: { ...answer.status, pending: marker } }),
    });
    expect(document.querySelector('[data-rw-pending]').getAttribute('data-rw-pending')).toBe('restart');
    await click(document.querySelector('[data-rw-pending] [data-rw-action="restart-now"]'));
    await settle();
    const confirm = Array.from(document.querySelectorAll('[role="dialog"] [data-rw-confirm="confirm"]')).pop();
    if (confirm) {
        await click(confirm);
        await settle();
    }
    expect(server.posts.map(post => [post.path, post.body.op])).toEqual([['app/control', 'restart']]);
    pending = null;
    await answer(server, 'app/control', { message: 'Restarted.' });
    await wait(50);
    await settle();
    expect(document.querySelector('[data-rw-pending]')).toBe(null);
});

test('Environment variables (repair of WP3.2): what Runway sets in each listen mode, each name isolated; a name field says its variable; the raw text says what is saved', async () => {
    const reserved = async app => {
        await page({ card: 'env', app: { env: 'A_ONE=1', ...app } });
        const text = drawer().querySelector('[data-rw-kv-reserved]').textContent;
        return (text.match(/\u2068[^\u2069]*\u2069/g) || []).map(name => name.slice(1, -1));
    };
    const account = ['RUNWAY_START_CMD', 'HOME', 'USER', 'LOGNAME'];
    expect(await reserved({})).toEqual(['PORT', 'HOST', 'LISTEN_ADDR', 'RUNWAY_LISTEN', 'RUNWAY_APP_ROOT', ...account]);
    // The labels: "Name" and the variable, as the value's "Value" and the variable.
    const row = drawer().querySelector('[data-rw-kv-row="A_ONE"]');
    const names = node => node.getAttribute('aria-labelledby').split(' ').map(id => document.getElementById(id).textContent);
    expect(names(row.querySelector('[data-rw-kv-name]'))).toEqual(['Domain.workers.name', 'A_ONE']);
    expect(names(row.querySelector('[data-rw-kv-value]'))).toEqual(['Card.env.value', 'A_ONE']);
    // The raw text: only the variables are saved, a comment alone is no change.
    expect(drawer().querySelector('[data-rw-kv-raw-note]')).toBe(null);
    await click(drawer().querySelector('[data-rw-action="env-raw"]'));
    await settle();
    const raw = drawer().querySelector('[data-rw-kv-raw]');
    const note = drawer().querySelector('[data-rw-kv-raw-note]');
    expect([note.textContent, raw.getAttribute('aria-describedby')]).toEqual(['Card.env.rawNote', note.id]);
    await type(raw, '# a comment\nA_ONE=1');
    expect([effect(), footer().querySelector('.rw-reason').textContent]).toEqual([null, 'Save.unchanged']);
    for (const [app, expected] of [
        [{ config: { listen: 'unix' } }, ['RUNWAY_SOCKET', 'RUNWAY_LISTEN', 'RUNWAY_APP_ROOT', ...account]],
        // A background worker gets the port variables too (helper/systemd.py forced_env()).
        [{ config: { mode: 'worker', listen: 'none' } }, ['PORT', 'HOST', 'LISTEN_ADDR', 'RUNWAY_LISTEN', 'RUNWAY_APP_ROOT', ...account]],
    ]) {
        await act(async () => root.unmount());
        opened.close();
        expect(await reserved(app)).toEqual(expected);
    }
}, 20000);

test('Environment variables: search, delete with the focus on the next row, and a .env file added', async () => {
    await page({ card: 'env', app: { env: 'A_ONE=1\nB_TWO=2\nA_THREE=3' } });
    const names = () => Array.from(drawer().querySelectorAll('[data-rw-kv-name]')).map(input => input.value);
    await type(drawer().querySelector('[data-rw-kv-search]'), 'a_');
    expect(names()).toEqual(['A_ONE', 'A_THREE']);
    await type(drawer().querySelector('[data-rw-kv-search]'), 'nothing');
    expect(drawer().querySelector('[data-rw-kv-empty]').textContent).toBe('ListEmptyView.filteredTitle');
    await type(drawer().querySelector('[data-rw-kv-search]'), '');
    await click(drawer().querySelector('[data-rw-kv-row="A_ONE"] [data-rw-action="remove-variable"]'));
    await settle();
    await wait(20);
    expect(names()).toEqual(['B_TWO', 'A_THREE']);
    expect(document.activeElement.getAttribute('data-rw-kv-name')).not.toBe(null);
    expect(document.activeElement.value).toBe('B_TWO');
    const input = drawer().querySelector('[data-rw-env-file]');
    const chosen = new window.File(['# imported\nB_TWO=22\nC_NEW=new\n'], 'prod.env', { type: 'text/plain' });
    Object.defineProperty(input, 'files', { value: [chosen] });
    await act(async () => input.dispatchEvent(new window.Event('change', { bubbles: true })));
    await wait(50);
    await settle();
    expect(names()).toEqual(['B_TWO', 'A_THREE', 'C_NEW']);
    await click(drawer().querySelector('[data-rw-action="env-raw"]'));
    await settle();
    expect(drawer().querySelector('[data-rw-kv-raw]').value).toBe('B_TWO=22\nA_THREE=3\n# imported\nC_NEW=new');
});

test('Environment variables that could not be read: the editor is read only, says so, and nothing can be saved', async () => {
    const { server } = await page({ card: 'env', app: { env: null } });
    expect(drawer().querySelector('[data-rw-form="env"]').textContent).toContain('Domain.form.envUnavailable');
    expect(drawer().querySelector('[data-rw-action="add-variable"]').getAttribute('aria-disabled') === 'true'
        || drawer().querySelector('[data-rw-action="add-variable"]').disabled).toBe(true);
    await key(drawer().querySelector('[data-rw-kv-search]'), { key: 's', ctrlKey: true });
    await settle();
    expect(server.posts).toEqual([]);
});

// Keyboard, questions, "Open in Advanced" ---------------------------------------------------

test('Ctrl+S of a restart asks the restart question first; "Do not ask again" is remembered', async () => {
    const { server } = await page({ card: 'env', userKey: 'admin' });
    await EDITS.restart.run();
    const values = drawer().querySelectorAll('[data-rw-kv-value]');
    await key(values[values.length - 1], { key: 's', ctrlKey: true });
    await settle();
    const question = Array.from(document.querySelectorAll('[role="dialog"]')).find(node => node.textContent.includes('Confirm.restart.title'));
    expect(question.textContent).toContain('Confirm.restart.body');
    expect(server.posts).toEqual([]);
    const tick = Array.from(question.querySelectorAll('input[type="checkbox"]'))[0];
    await click(tick);
    await settle();
    const confirm = Array.from(question.querySelectorAll('button')).find(node => node.textContent === 'Save.action.restart');
    await click(confirm);
    await settle();
    const save = server.posts.find(post => post.path === 'app/save');
    expect(save.body.apply).toBe('auto');
    expect(server.posts.find(post => post.path === 'prefs').body).toMatchObject({ confirmRestart: false });
});

test('a click on "Save and restart" needs no question; a live change by Ctrl+S neither', async () => {
    const { server } = await page({ card: 'web' });
    await type(field('staticPaths'), '/assets');
    await key(field('staticPaths'), { key: 's', ctrlKey: true });
    await settle();
    expect(Array.from(document.querySelectorAll('[role="dialog"]')).some(node => node.textContent.includes('Confirm.restart.title'))).toBe(false);
    expect(server.posts.map(post => post.body.staticPaths)).toEqual([['/assets']]);
});

test('"Open in Advanced" of a changed drawer asks first; Discard leads to the card\'s section of the console, in place of the drawer', async () => {
    await page({ card: 'web' });
    await type(field('staticPaths'), '/assets');
    await click(drawer().querySelector('[data-rw-action="open-advanced"]'));
    await settle();
    const question = Array.from(document.querySelectorAll('[role="dialog"]')).find(node => node.textContent.includes('Confirm.mode.title'));
    const discard = Array.from(question.querySelectorAll('button')).find(node => node.textContent === 'Ui.discard');
    await click(discard);
    await settle();
    await wait(30);
    expect([here().get('card'), here().get('tab'), here().get('section')]).toEqual([null, 'settings', 'web']);
    expect(Boolean(document.querySelector('[data-rw-view="advanced"]'))).toBe(true);
    // The card's section of the Settings tab (WP5.2): its heading has the focus once the page stands still; nothing was carried across.
    for (let round = 0; round < 15 && document.activeElement.getAttribute('data-rw-section-heading') !== 'web'; round += 1) {
        await wait(100);
    }
    expect(document.activeElement.getAttribute('data-rw-section-heading')).toBe('web');
    expect(document.querySelector('[data-rw-save-bar]')).toBeNull();
});

test('"Open in Advanced" (repair of WP3.2, the console of WP5.2): a card opens its section with the heading focused, once', async () => {
    await page({ card: 'commands' });
    await click(drawer().querySelector('[data-rw-action="open-advanced"]'));
    await settle();
    for (let round = 0; round < 15 && document.activeElement.getAttribute('data-rw-section-heading') !== 'commands'; round += 1) {
        await wait(100);
    }
    expect([here().get('card'), here().get('tab'), here().get('section')]).toEqual([null, 'settings', 'commands']);
    expect(document.activeElement.getAttribute('data-rw-section-heading')).toBe('commands');
    // The section holds the card's form (the same component as the drawer's).
    expect(Boolean(document.querySelector('[data-rw-section="commands"] [data-rw-form="commands"] textarea[name="buildCmd"]'))).toBe(true);
    // Elsewhere afterwards: the focus stays where the user put it.
    const other = document.querySelector('[data-rw-section="commands"] [name="startCmd"]');
    await act(async () => other.focus());
    await wait(120);
    expect(document.activeElement).toBe(other);
});

test('the scheduled tasks, the last card without a form before WP3.5, open their drawer', async () => {
    // Every card has its form since WP3.5: the scheduled tasks open their drawer, no old tab.
    open('/domain?site_id=1&card=schedules');
    const base = variant('running', { app: { defaults: DEFAULTS } });
    serve({
        context: () => success(clone(demo.admin.context)), app: () => success(base.app), 'app/status': () => success(base.status),
        'app/schedules': () => success(base.schedules),
    });
    await act(async () => root.render(createElement(Domain, { baseUrl: BASENAME })));
    await settle();
    expect([here().get('card'), here().get('tab'), here().get('section')]).toEqual(['schedules', null, null]);
});
