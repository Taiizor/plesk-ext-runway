// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';
import { BASENAME, withRouter } from './testRouter';

// The card drawers of WP3.3 on the application page (docs/UI-REDESIGN.md sections 3.3, 5.6, 7.7, 8.6
// and 10): health check, deploy triggers, zero-downtime deployments, additional processes, resource
// limits, isolation and the danger zone, opened by their address on the real library's Drawer, Form,
// fields and buttons, with the page's own data and requests. The file sorts after
// simpleModeCards.test.js on purpose (a route component keeps the withStatusMessages of the first
// test file that imports it).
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

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
const original = { fetch: globalThis.fetch };
let opened;
let root;

// The library scrolls a field with an error into view: compute-scroll-into-view reads these globals.
const SCROLL_GLOBALS = ['ShadowRoot', 'innerWidth', 'innerHeight', 'scrollX', 'scrollY', 'pageXOffset', 'pageYOffset', 'visualViewport'];
const scrollBefore = SCROLL_GLOBALS.map(name => globalThis[name]);
const open = path => {
    opened = openPage('<div id="root"></div>', { url: `http://localhost${BASENAME}${path}` });
    SCROLL_GLOBALS.forEach(name => {
        globalThis[name] = opened.dom.window[name];
    });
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
    SCROLL_GLOBALS.forEach((name, index) => {
        globalThis[name] = scrollBefore[index];
    });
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

/** The ranges of api/context (A13) as the server gives them for the demo (fieldLimits). */
const FIELD_LIMITS = {
    app: {
        healthWatchInterval: { min: 10, max: 3600 },
        healthWatchFailures: { min: 1, max: 20 },
        proxyTimeout: { min: 10, max: 3600, zero: true },
        readyTimeout: { min: 5, max: 120 },
        drainSeconds: { min: 0, max: 30 },
        memoryMb: { min: 0, max: 1048576 },
        cpuPercent: { min: 0, max: 25600 },
        tasks: { min: 0, max: 1000000 },
    },
};

/** A demo application ("running", "failed", ...) of a role with a card's drawer (or a task) open by its address. */
const page = async ({
    card = null, task = null, key = 'running', role = 'admin', status = null, app = null, isolation = null, statusOf = null, appOf = null, extra = {}, context = {},
} = {}) => {
    const query = [card ? `card=${card}` : null, task ? `task=${task}` : null].filter(Boolean).join('&');
    open(`/domain?site_id=1${query ? `&${query}` : ''}`);
    const base = variant(key, { status, app, role });
    base.app.defaults = clone(DEFAULTS);
    if (isolation) {
        base.isolation = { ...base.isolation, ...isolation };
    }
    const ctx = { ...clone(demo[role].context), fieldLimits: FIELD_LIMITS, ...context };
    const server = serve({
        context: () => success(ctx),
        app: () => success(appOf ? appOf(base.app) : base.app),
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

const fail = async (server, path, json) => {
    const post = server.posts.filter(item => item.path === path).pop();
    await act(async () => {
        post.answer({ status: 'error', ...json });
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    return post;
};
const checkbox = name => drawer().querySelector(`input[type="checkbox"][name="${name}"]`);
/** The open confirmation (ConfirmAction) whose text holds `text`; the drawer is a dialog too, but has no confirm buttons. */
const dialog = text => Array.from(document.querySelectorAll('[role="dialog"]'))
    .filter(node => node.querySelector('[data-rw-confirm]')).find(node => node.textContent.includes(text)) || null;
const card = id => document.querySelector(`[data-rw-card-id="${id}"]`);
const descriptionOf = element => (element.getAttribute('aria-describedby') || '').split(' ').filter(Boolean)
    .map(id => (document.getElementById(id) ? document.getElementById(id).textContent : '')).join(' ');

// Health check --------------------------------------------------------------------------------

test('Health check: "Test endpoint" reports inline and the result goes when the path changes', async () => {
    const { server } = await page({ card: 'health' });
    expect(drawer().getAttribute('data-rw-drawer')).toBe('health');
    expect(field('healthPath').value).toBe('/');
    await click(drawer().querySelector('[data-rw-action="test-health"]'));
    await settle();
    // The typed values are asked, nothing is saved.
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/health-ping', { site_id: '1', health_path: '/', health_match: '' }]]);
    await answer(server, 'app/health-ping', { healthy: true, status: 'healthy', code: 'http', params: { code: 200, path: '/' }, latency_ms: 12.4 });
    const result = () => drawer().querySelector('[data-rw-health-result]');
    expect(result().getAttribute('data-rw-health-result')).toBe('healthy');
    expect(result().textContent).toContain('Domain.status.healthDetail.http');
    expect(result().textContent).toContain('Card.health.latency {"time":"12 ms"}');
    await type(field('healthPath'), '/healthz');
    expect(result()).toBe(null);
    // A failing check: the helper's sentence in danger colour; a refused request: its message.
    await click(drawer().querySelector('[data-rw-action="test-health"]'));
    await settle();
    await answer(server, 'app/health-ping', { healthy: false, status: 'unhealthy', code: 'not_listening', params: {}, latency_ms: 3 });
    expect([result().getAttribute('data-rw-health-result'), result().textContent]).toEqual(['unhealthy', 'Domain.status.healthDetail.not_listeningCard.health.latency {"time":"3 ms"}']);
    expect(server.posts.filter(post => post.path === 'app/save')).toEqual([]);
});

test('Health check: an answer that arrives after the path or the content changed is dropped, neither shown nor said', async () => {
    const { server } = await page({ card: 'health' });
    const testButton = () => drawer().querySelector('[data-rw-action="test-health"]');
    const result = () => drawer().querySelector('[data-rw-health-result]');
    const heard = () => Array.from(document.querySelectorAll('[data-rw-live]')).map(node => node.textContent).join(' ');
    const healthy = { healthy: true, status: 'healthy', code: 'http', params: { code: 200, path: '/' }, latency_ms: 4 };
    // A slow endpoint: the answer for "/" is still on its way when another path is typed.
    await click(testButton());
    await settle();
    expect(testButton().className).toContain('pul-button--loading');
    await type(field('healthPath'), '//other');
    // The test of "/" is over: the button can test the new path at once.
    expect(testButton().className).not.toContain('pul-button--loading');
    await answer(server, 'app/health-ping', healthy);
    expect(result()).toBe(null);
    expect(heard()).not.toContain('Domain.status.healthDetail');
    // The same for the expected content.
    await click(testButton());
    await settle();
    expect(server.posts.filter(post => post.path === 'app/health-ping').pop().body).toEqual({ site_id: '1', health_path: '//other', health_match: '' });
    await type(field('healthMatch'), 'ok');
    await answer(server, 'app/health-ping', { ...healthy, params: { code: 200, path: '//other' } });
    expect(result()).toBe(null);
    expect(heard()).not.toContain('Domain.status.healthDetail');
    // A path typed away and back again does not bring the old answer back either; a new test reports.
    await click(testButton());
    await settle();
    await type(field('healthPath'), '/x');
    await type(field('healthPath'), '//other');
    await answer(server, 'app/health-ping', healthy);
    expect(result()).toBe(null);
    await click(testButton());
    await settle();
    await answer(server, 'app/health-ping', { ...healthy, params: { code: 200, path: '//other' } });
    expect(result().getAttribute('data-rw-health-result')).toBe('healthy');
    expect(heard()).toContain('Domain.status.healthDetail.http');
    expect(server.posts.filter(post => post.path === 'app/health-ping').map(post => [post.body.health_path, post.body.health_match]))
        .toEqual([['/', ''], ['//other', ''], ['//other', 'ok'], ['//other', 'ok']]);
}, 20000);

test('Health check: a code of the test the locale does not know gives the state, never "[key]" (review of WP6.3)', async () => {
    const { pingResult } = await import('../../src/frontend/app/cards/HealthForm');
    // As the panel's translate() answers: "[key]" for a missing key, the fallback when one is given.
    const messages = { 'Domain.status.healthDetail.http': 'HTTP %%code%% from %%path%%' };
    const panel = (key, params, fallback) => (Object.prototype.hasOwnProperty.call(messages, key) ? messages[key] : (typeof fallback === 'string' ? fallback : `[${key}]`));
    const answer = { healthy: false, status: 'unhealthy', params: { code: 200, path: '/' }, latency_ms: 3 };
    expect(pingResult({ ...answer, healthy: true, code: 'http' }, panel).key).toBe('Domain.status.healthDetail.http');
    expect(pingResult({ ...answer, code: 'newer_code' }, panel)).toMatchObject({ healthy: false, key: 'Domain.status.healthUnhealthy', params: {} });
    expect(pingResult({ ...answer, healthy: true, code: 'newer_code' }, panel).key).toBe('Domain.status.healthHealthy');
});

test('Health check: a change that makes another field wrong shows that field\'s check at once', async () => {
    await page({ card: 'health', app: { config: { healthWatch: true, healthMatch: 'ok' } } });
    expect(drawer().querySelectorAll('[aria-invalid="true"]').length).toBe(0);
    await type(field('healthPath'), '');
    const invalid = Array.from(drawer().querySelectorAll('[aria-invalid="true"]')).map(node => node.getAttribute('name')).sort();
    expect(invalid).toEqual(['healthMatch', 'healthWatch']);
}, 20000);

test('Health check: the watch is a live change (no restart); its ranges come from api/context; without a path it says what is missing', async () => {
    const { server } = await page({ card: 'health' });
    // The ranges under the number fields are the data of fieldLimits, not text of the form.
    expect(descriptionOf(field('healthWatchInterval'))).toContain('Ui.rangeBetween {"min":"10","max":"3,600"}');
    expect(descriptionOf(field('healthWatchFailures'))).toContain('Ui.rangeBetween {"min":"1","max":"20"}');
    await type(field('healthWatchInterval'), '60');
    expect([effect().level, effect().text]).toEqual(['live', 'Save.effect.live']);
    expect(actions()).toEqual(['save', 'cancel']);
    // Without a path the watch cannot run: said under the switch, and nothing can be saved.
    await type(field('healthPath'), '');
    expect(drawer().querySelector('[data-rw-form="health"]').textContent).toContain('Domain.form.healthNeedsPath');
    expect(footer().querySelector('.rw-reason').textContent).toBe('Common.fixErrors');
    expect(drawer().querySelector('[data-rw-action="test-health"]').getAttribute('aria-disabled')).toBe('true');
    await type(field('healthPath'), '/healthz');
    await click(button('save'));
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/save', { site_id: '1', healthPath: '/healthz', healthWatchInterval: 60, apply: 'auto' }]]);
});

test('Health check: hidden for a background worker; its address opens nothing and is forgotten', async () => {
    await page({ card: 'health', key: 'failed' });
    expect(drawer()).toBe(null);
    expect(here().get('card')).toBe(null);
    expect(card('health')).toBe(null);
});

// Deploy triggers -----------------------------------------------------------------------------

test('Deploy triggers: the two commands to copy, the watcher, and a live switch', async () => {
    const { server } = await page({ card: 'triggers' });
    const form = drawer().querySelector('[data-rw-form="triggers"]');
    expect(Array.from(form.querySelectorAll('[data-rw-trigger] .rw-code')).map(node => node.textContent)).toEqual(['touch tmp/deploy.txt', 'touch tmp/restart.txt']);
    expect(form.querySelectorAll('[data-rw-trigger] button').length).toBe(2);
    expect(form.textContent).toContain('Domain.status.triggersOn');
    expect(form.textContent).toContain('Domain.help.git');
    await click(checkbox('autoDeploy'));
    await settle();
    expect([effect().level, effect().text]).toEqual(['live', 'Save.effect.live']);
    await click(button('save'));
    expect(server.posts.map(post => post.body)).toEqual([{ site_id: '1', autoDeploy: false, apply: 'auto' }]);
});

// Zero-downtime deployments -------------------------------------------------------------------

test('Zero-downtime deployments: turning it on is a live change; the timeouts show with their ranges', async () => {
    const { server } = await page({ card: 'zerodowntime' });
    expect(field('readyTimeout')).toBe(null);
    await click(checkbox('zeroDowntime'));
    await settle();
    expect(descriptionOf(field('readyTimeout'))).toContain('Ui.rangeBetween {"min":"5","max":"120"}');
    expect(descriptionOf(field('drainSeconds'))).toContain('Ui.rangeBetween {"min":"0","max":"30"}');
    expect([effect().level, effect().text, button('save').textContent]).toEqual(['live', 'Save.effect.live', 'Common.save']);
    await click(button('save'));
    expect(server.posts.map(post => post.body)).toEqual([{ site_id: '1', zeroDowntime: true, apply: 'auto' }]);
});

test('Zero-downtime deployments: on but not switched yet, the card says so and offers "Restart now" (with the restart question)', async () => {
    const { server } = await page({ app: { config: { zeroDowntime: true } }, status: { zero_downtime: false, slot: '' } });
    const zd = card('zerodowntime');
    expect(zd.textContent).toContain('Card.zerodowntime.next');
    const restart = zd.querySelector('[data-rw-action="restart-now"]');
    expect(restart.getAttribute('aria-labelledby').split(' ').map(id => document.getElementById(id).textContent)).toEqual(['Save.pending.restartNow', 'Domain.form.zeroDowntime']);
    // The card keeps its own button.
    expect(zd.querySelector('[data-rw-card="zerodowntime"]').getAttribute('data-rw-action')).toBe('manage');
    await click(restart);
    await settle();
    const question = dialog('Confirm.restart.title');
    expect(question).not.toBe(null);
    await click(question.querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    expect(server.posts.map(post => [post.path, post.body.op])).toEqual([['app/control', 'restart']]);
    // Its drawer says the same at the top.
    await act(async () => root.unmount());
    opened.close();
    await page({ card: 'zerodowntime', app: { config: { zeroDowntime: true } }, status: { zero_downtime: false, slot: '' } });
    expect(drawer().querySelector('[data-rw-zerodowntime-notice="notActiveYet"]').textContent).toContain('Card.zerodowntime.next');
}, 20000);

test('Zero-downtime deployments for a customer the server does not allow it: read only, the reason and the value, no input', async () => {
    const { server } = await page({ role: 'customer' });
    const zd = card('zerodowntime');
    // Off and locked: behind "Show all features", with "View".
    if (!zd) {
        await click(document.querySelector('[data-rw-action="show-all-features"]'));
        await settle();
    }
    expect(card('zerodowntime').querySelector('[data-rw-locked]').textContent).toBe('Domain.form.zeroDowntimeAdminOnly');
    await click(card('zerodowntime').querySelector('[data-rw-card="zerodowntime"]'));
    await settle();
    await wait(30);
    expect(drawer().querySelector('[data-rw-readonly]')).not.toBe(null);
    expect(drawer().textContent).toContain('Domain.form.zeroDowntimeAdminOnly');
    expect(drawer().textContent).toContain('State.off');
    expect(drawer().querySelectorAll('input, textarea, select').length).toBe(0);
    expect(server.posts).toEqual([]);
});

// Additional processes ------------------------------------------------------------------------

test('Additional processes: a new row restarts once; the client checks stand under the fields; a server error of a row under its field', async () => {
    const { server } = await page({ card: 'processes' });
    const rows = () => Array.from(drawer().querySelectorAll('[data-rw-process]'));
    expect(rows().length).toBe(2);
    await click(drawer().querySelector('[data-rw-action="add-process"]'));
    await settle();
    await wait(20);
    expect(rows().length).toBe(3);
    expect(document.activeElement.getAttribute('name')).toBe('workers[2][name]');
    // A new row is not checked before the user reached its fields (section 4.5: as typed, on blur, or
    // after a save was tried): no error and nothing invalid yet; Save says why it cannot be used.
    const invalid = () => Array.from(rows()[2].querySelectorAll('[aria-invalid="true"]')).map(node => node.getAttribute('name'));
    expect(rows()[2].textContent).not.toContain('Card.processes.nameInvalid');
    expect(rows()[2].textContent).not.toContain('Card.processes.commandInvalid');
    expect(invalid()).toEqual([]);
    expect(footer().querySelector('.rw-reason').textContent).toBe('Common.fixErrors');
    // What is typed is checked at once; the focus stays where the user types: a check that appears or goes does not move it.
    await type(field('workers[2][name]'), 'C');
    expect(rows()[2].textContent).toContain('Card.processes.nameInvalid {"max":"30"}');
    expect(rows()[2].textContent).not.toContain('Card.processes.commandInvalid');
    await type(field('workers[2][name]'), 'c');
    await wait(600);
    expect(document.activeElement.getAttribute('name')).toBe('workers[2][name]');
    expect(rows()[2].textContent).not.toContain('Card.processes.nameInvalid');
    // A field that was left shows its check.
    await act(async () => field('workers[2][command]').focus());
    await act(async () => field('workers[2][name]').focus());
    await settle();
    expect(rows()[2].textContent).toContain('Card.processes.commandInvalid {"max":"1,000"}');
    expect(invalid()).toEqual(['workers[2][command]']);
    await type(field('workers[2][name]'), 'queue');
    expect(rows()[2].textContent).toContain('Card.processes.nameTaken');
    await type(field('workers[2][name]'), 'cron');
    await type(field('workers[2][command]'), 'php artisan schedule:work');
    expect([effect().level, effect().text, button('save').textContent, actions()]).toEqual(['restart', 'Save.effect.restart', 'Save.action.restart', ['save', 'cancel']]);
    await click(button('save'));
    const sent = server.posts.find(post => post.path === 'app/save');
    expect(sent.body).toEqual({
        site_id: '1',
        workers: [
            { name: 'queue', command: 'while true; do echo processed job; sleep 5; done', enabled: true },
            { name: 'mailer', command: 'while true; do echo sending digest; sleep 60; done', enabled: false },
            { name: 'cron', command: 'php artisan schedule:work', enabled: true },
        ],
        apply: 'auto',
    });
    await fail(server, 'app/save', { errors: { 'workers[2][command]': ['The command is refused.'] } });
    expect(rows()[2].textContent).toContain('The command is refused.');
    expect(drawer().querySelector('[data-rw-error]').textContent).toContain('Common.fixErrors');
}, 20000);

test('Additional processes: a save tried with an untouched new row shows its checks and brings the focus to the first', async () => {
    await page({ card: 'processes' });
    const row = () => drawer().querySelector('[data-rw-process="2"]');
    await click(drawer().querySelector('[data-rw-action="add-process"]'));
    await settle();
    await wait(20);
    expect(row().querySelectorAll('[aria-invalid="true"]').length).toBe(0);
    // The unavailable Save sends nothing; the click shows what is wrong.
    await act(async () => field('workers[0][command]').focus());
    await click(button('save'));
    await settle();
    await wait(600);
    expect(Array.from(row().querySelectorAll('[aria-invalid="true"]')).map(node => node.getAttribute('name'))).toEqual(['workers[2][name]', 'workers[2][command]']);
    expect(row().textContent).toContain('Card.processes.nameInvalid {"max":"30"}');
    expect(row().textContent).toContain('Card.processes.commandInvalid {"max":"1,000"}');
    expect(document.activeElement.getAttribute('name')).toBe('workers[2][name]');
}, 20000);

test('Additional processes: removing a row moves the focus to the next one, the last one to "Add process"; at the limit "Add" says why', async () => {
    await page({ card: 'processes' });
    await click(drawer().querySelector('[data-rw-process="0"] [data-rw-action="remove-process"]'));
    await settle();
    await wait(20);
    expect(document.activeElement.getAttribute('name')).toBe('workers[0][name]');
    expect(field('workers[0][name]').value).toBe('mailer');
    await click(drawer().querySelector('[data-rw-process="0"] [data-rw-action="remove-process"]'));
    await settle();
    await wait(20);
    expect(document.activeElement.getAttribute('data-rw-action')).toBe('add-process');
    expect(drawer().querySelector('[data-rw-empty="processes"]')).not.toBe(null);
    for (let index = 0; index < 5; index += 1) {
        await click(drawer().querySelector('[data-rw-action="add-process"]'));
        await settle();
    }
    const add = drawer().querySelector('[data-rw-action="add-process"]');
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(drawer().querySelector('[data-rw-form="processes"]').textContent).toContain('Domain.workers.limit {"max":"5"}');
}, 20000);

// Resource limits -----------------------------------------------------------------------------

test('Resource limits with A12: "Use the server default" shows the default and removes one override; a number keeps its range', async () => {
    const { server } = await page({
        card: 'limits',
        app: { limits: { memoryMb: 512, cpuPercent: 100, tasks: 0 }, limitDefaults: { memoryMb: 1024, cpuPercent: 100, tasks: 0 }, limitOverrides: { memoryMb: true, cpuPercent: false, tasks: false } },
    });
    const limit = id => drawer().querySelector(`[data-rw-limit="${id}"]`);
    expect(field('memoryMb').value).toBe('512');
    expect(descriptionOf(field('memoryMb'))).toContain('Ui.rangeBetween {"min":"0","max":"1,048,576"}');
    expect(limit('memoryMb').querySelector('[data-rw-use-default] input').checked).toBe(false);
    expect(limit('memoryMb').textContent).toContain('Card.limits.defaultValue {"value":"1,024"}');
    // A limit that follows the default has no number field, only its value.
    expect(field('cpuPercent')).toBe(null);
    expect(limit('cpuPercent').querySelector('[data-rw-use-default] input').checked).toBe(true);
    expect(limit('cpuPercent').textContent).toContain('Card.limits.defaultValue {"value":"100"}');
    // Processes: 0 leaves the system's own limit in force; the number field says "0 = system default".
    expect(limit('tasks').textContent).toContain('Card.limits.defaultValue {"value":"Card.limits.systemLimit"}');
    await click(limit('memoryMb').querySelector('[data-rw-use-default] input'));
    await settle();
    expect(field('memoryMb')).toBe(null);
    expect([effect().level, button('save').textContent]).toEqual(['restart', 'Save.action.restart']);
    await click(button('save'));
    expect(server.posts.map(post => post.body)).toEqual([{ site_id: '1', memoryMb: 'default', apply: 'auto' }]);
});

test('Resource limits without A12: three numbers, 0 = unlimited (processes: the system default), no "Use the server default"', async () => {
    await page({ card: 'limits' });
    expect(['memoryMb', 'cpuPercent', 'tasks'].map(name => field(name).value)).toEqual(['0', '0', '0']);
    expect(drawer().querySelectorAll('[data-rw-use-default]').length).toBe(0);
    expect(descriptionOf(field('memoryMb'))).toContain('Ui.zeroUnlimited');
    expect(descriptionOf(field('tasks'))).toContain('Card.limits.tasksZero');
});

// Isolation -----------------------------------------------------------------------------------

test('Isolation: "Save and rebuild" always asks first, by click and by Ctrl+S; "Cancel" sends nothing', async () => {
    const { server } = await page({ card: 'isolation' });
    expect(drawer().querySelector('[data-rw-form="isolation"]')).not.toBe(null);
    await click(checkbox('enabled'));
    await settle();
    expect([effect().level, effect().text, effect().intent]).toEqual(['isolation', 'Save.effect.isolation', 'warning']);
    expect([button('save').textContent, actions()]).toEqual(['Save.action.rebuild', ['save', 'cancel']]);
    // No network access needs a Unix socket or a worker: unavailable on the demo's TCP port, with its reason.
    const network = drawer().querySelector('[data-rw-isolation-network] input[type="checkbox"]');
    expect([network.disabled, descriptionOf(network)]).toEqual([true, 'Isolation.networkHint']);
    await click(button('save'));
    await settle();
    let question = dialog('Confirm.isolation.title');
    expect(question.textContent).toContain('Confirm.isolation.body');
    await click(question.querySelector('[data-rw-confirm="cancel"]'));
    await settle();
    expect(server.posts).toEqual([]);
    expect(drawer().getAttribute('data-rw-drawer')).toBe('isolation');
    await key(checkbox('enabled'), { key: 's', ctrlKey: true });
    await settle();
    question = dialog('Confirm.isolation.title');
    expect(question).not.toBe(null);
    await click(question.querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/isolation', {
        site_id: '1', options: { enabled: true, network: 'shared', writable_paths: ['tmp', 'logs', 'storage', 'uploads'], socket_paths: [] },
    }]]);
    await answer(server, 'app/isolation', { options: { enabled: true, network: 'shared', writable_paths: ['tmp'], socket_paths: [] }, available: true, canEdit: true });
    expect(here().get('card')).toBe(null);
}, 20000);

test('Isolation of a disabled application: nothing is rebuilt, so the button and the question say "Save"', async () => {
    const { server } = await page({ card: 'isolation', status: STATUS.disabled, app: { config: { enabled: false } } });
    await click(checkbox('enabled'));
    await settle();
    expect([effect().text, button('save').textContent]).toEqual(['Save.effect.off', 'Common.save']);
    await click(button('save'));
    await settle();
    const question = dialog('Confirm.isolation.saveTitle');
    expect(question).not.toBe(null);
    expect(question.textContent).toContain('Save.effect.off');
    expect(question.querySelector('[data-rw-confirm="confirm"]').textContent).toBe('Common.save');
    await click(question.querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    expect(server.posts.map(post => post.path)).toEqual(['app/isolation']);
}, 20000);

test('Isolation: "Open in Advanced" with a change, then "Save": the rebuild question opens alone with the focus on "Cancel", which returns it to "Open in Advanced"', async () => {
    const { server } = await page({ card: 'isolation' });
    await click(checkbox('enabled'));
    await settle();
    const advanced = () => drawer().querySelector('[data-rw-action="open-advanced"]');
    await act(async () => advanced().focus());
    await click(advanced());
    await settle();
    await wait(30);
    const mode = document.querySelector('[data-rw-mode-question]');
    expect(mode).not.toBe(null);
    await act(async () => mode.closest('[role="dialog"]').querySelector('[data-rw-confirm="save"]').focus());
    await click(mode.closest('[role="dialog"]').querySelector('[data-rw-confirm="save"]'));
    await settle();
    await wait(400);
    await settle();
    // One question at a time: the mode question is gone, the rebuild question is open with the focus on its "Cancel".
    expect(document.querySelector('[data-rw-mode-question]')).toBe(null);
    const question = dialog('Confirm.isolation.title');
    expect(question).not.toBe(null);
    expect(document.activeElement).toBe(question.querySelector('[data-rw-confirm="cancel"]'));
    await click(question.querySelector('[data-rw-confirm="cancel"]'));
    await settle();
    await wait(400);
    await settle();
    expect(server.posts).toEqual([]);
    expect(drawer().getAttribute('data-rw-drawer')).toBe('isolation');
    expect(document.activeElement).toBe(advanced());
    // "Save and rebuild" of the question sends, then the page goes to Advanced.
    await click(advanced());
    await settle();
    await wait(30);
    await click(document.querySelector('[data-rw-mode-question]').closest('[role="dialog"]').querySelector('[data-rw-confirm="save"]'));
    await settle();
    await wait(400);
    await settle();
    await click(dialog('Confirm.isolation.title').querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    expect(server.posts.map(post => post.path)).toEqual(['app/isolation']);
    await answer(server, 'app/isolation', { options: { enabled: true, network: 'shared', writable_paths: ['tmp'], socket_paths: [] }, available: true, canEdit: true });
    await wait(50);
    await settle();
    expect(here().get('card')).toBe(null);
}, 20000);

test('Isolation: turning it off asks to rebuild without the sandbox; a detected socket is added to the list', async () => {
    const { server } = await page({ card: 'isolation', isolation: { options: { enabled: true, network: 'shared', writable_paths: ['tmp'], socket_paths: [] } } });
    await click(drawer().querySelector('[data-rw-action="add-socket"]'));
    await settle();
    expect(field('socket_paths').value).toBe('/run/mysqld/mysqld.sock');
    await click(checkbox('enabled'));
    await settle();
    expect(effect().text).toBe('Save.effect.isolationOff');
    await click(button('save'));
    await settle();
    expect(dialog('Confirm.isolation.offTitle')).not.toBe(null);
    await click(dialog('Confirm.isolation.offTitle').querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    expect(server.posts.map(post => post.body.options)).toEqual([{ enabled: false, network: 'shared', writable_paths: ['tmp'], socket_paths: ['/run/mysqld/mysqld.sock'] }]);
});

test('Isolation: the drawer waits for its answer instead of a form that starts from nothing; where the sandbox cannot run it says so', async () => {
    let release = null;
    const later = new Promise(resolve => {
        release = resolve;
    });
    await page({ card: 'isolation', extra: { 'app/isolation': () => later } });
    expect(drawer().querySelector('[data-rw-readonly]').textContent).toContain('Common.loading');
    expect(drawer().querySelector('[data-rw-form="isolation"]')).toBe(null);
    await act(async () => {
        release(success({ options: { enabled: false, network: 'shared', writable_paths: [], socket_paths: [] }, available: false, reason: 'bubblewrap is missing', canEdit: true }));
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    const notice = drawer().querySelector('[data-rw-isolation-unavailable]');
    // The title names neither the tools nor the kernel: the helper's reason says which.
    expect(notice.textContent).toContain('Card.isolation.cannotRun');
    expect(notice.textContent).toContain('bubblewrap is missing');
    expect(notice.querySelector('[data-rw-action="open-isolation-tools"]')).not.toBe(null);
    // The helper refuses to turn it on there.
    expect(checkbox('enabled').disabled).toBe(true);
});

// The customer's card -------------------------------------------------------------------------

test('A customer sees one read-only card with the limits and isolation, no disabled inputs; the administrator cards open nothing', async () => {
    await page({ role: 'customer', card: 'limits' });
    expect(drawer()).toBe(null);
    expect(here().get('card')).toBe(null);
    const grid = document.querySelector('[data-rw-grid="admin"]');
    expect(Array.from(grid.querySelectorAll('[data-rw-card-id]')).map(node => node.getAttribute('data-rw-card-id'))).toEqual(['managed']);
    const managed = card('managed');
    expect(managed.querySelectorAll('input, select, textarea, button').length).toBe(0);
    expect(managed.textContent).toContain('Domain.form.memoryMb');
    expect(managed.textContent).toContain('Isolation.title');
    // A limit of 0: "No limit" for memory and CPU, "Set by the system" for processes (as the limits drawer says).
    const shown = managed.textContent;
    expect(shown).toContain('Domain.form.tasks');
    expect(shown.slice(shown.indexOf('Domain.form.tasks'))).toMatch(/^Domain\.form\.tasksCard\.limits\.systemLimit/);
    expect(shown.slice(shown.indexOf('Domain.form.memoryMb'))).toMatch(/^Domain\.form\.memoryMbUi\.noLimit/);
});

// Danger zone ---------------------------------------------------------------------------------

test('Danger zone: Disable asks, saves enabled: false and the hero offers "Enable the application"', async () => {
    let disabled = false;
    const off = status => ({ ...status, enabled: false, service: { active_state: 'inactive', sub_state: 'dead', main_pid: 0 } });
    const { server } = await page({
        card: 'danger',
        statusOf: status => (disabled ? off(status) : status),
        appOf: app => (disabled ? { ...app, config: { ...app.config, enabled: false }, status: off(app.status) } : app),
    });
    expect(drawer().querySelector('[data-rw-form="danger"]')).not.toBe(null);
    await click(drawer().querySelector('[data-rw-action="disable"]'));
    await settle();
    const question = dialog('Confirm.disable.title');
    expect(question.textContent).toContain('Confirm.disable.body');
    await click(question.querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/save', { site_id: '1', enabled: false, apply: 'auto' }]]);
    disabled = true;
    await answer(server, 'app/save', { message: 'Disabled.' });
    await wait(50);
    await settle();
    expect(here().get('card')).toBe(null);
    expect(document.querySelector('[data-rw-hero] [data-rw-action="enable"]')).not.toBe(null);
}, 20000);

test('Danger zone: Remove needs the tick, then removes; files are kept', async () => {
    const { server } = await page({ card: 'danger' });
    await click(drawer().querySelector('[data-rw-action="remove"]'));
    await settle();
    const question = dialog('Domain.confirm.removeTitle');
    expect(question.textContent).toContain('Confirm.remove.kept');
    const confirm = question.querySelector('[data-rw-confirm="confirm"]');
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    await click(confirm);
    await settle();
    expect(server.posts).toEqual([]);
    await click(question.querySelector('input[type="checkbox"]'));
    await settle();
    expect(question.querySelector('[data-rw-confirm="confirm"]').getAttribute('aria-disabled')).not.toBe('true');
    await click(question.querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['app/remove', { site_id: '1' }]]);
});

test('Danger zone: after "Remove" the page is the wizard, and the focus goes to its question, not to the page', async () => {
    let removed = false;
    const { server } = await page({
        card: 'danger',
        appOf: app => (removed ? { ...app, configured: false } : app),
    });
    await click(drawer().querySelector('[data-rw-action="remove"]'));
    await settle();
    const question = dialog('Domain.confirm.removeTitle');
    await click(question.querySelector('input[type="checkbox"]'));
    await settle();
    await click(question.querySelector('[data-rw-confirm="confirm"]'));
    await settle();
    removed = true;
    await answer(server, 'app/remove', { message: 'Removed.' });
    await wait(400);
    await settle();
    expect(here().get('card')).toBe(null);
    expect(card('danger')).toBe(null);
    // WP4.1: a domain without an application shows the wizard in simple mode (until then the hero's "Set up").
    const heading = document.querySelector('[data-rw-wizard-question]');
    expect(heading).not.toBe(null);
    expect(document.activeElement).toBe(heading);
    // The wizard names no runtime of the removed application: its answers are a new application's defaults.
    expect(document.querySelector('[data-rw-hero]')).toBe(null);
}, 20000);

test('Danger zone of a disabled application: "Disable" is unavailable with a sentence, not the state\'s one word', async () => {
    await page({ card: 'danger', status: STATUS.disabled, app: { config: { enabled: false } } });
    const disable = drawer().querySelector('[data-rw-action="disable"]');
    expect(disable.getAttribute('aria-disabled')).toBe('true');
    expect(drawer().querySelector('[data-rw-danger="disable"] .rw-reason').textContent).toBe('Schedules.skip.disabled');
    expect(drawer().querySelector('[data-rw-action="remove"]').getAttribute('aria-disabled')).not.toBe('true');
}, 20000);

test('Danger zone while a deployment runs: both actions wait with the visible reason; ?task=disable opens the danger zone', async () => {
    await page({ task: 'disable', status: STATUS.deploying });
    // The task is refused while the deployment runs: the address forgets it.
    expect(here().get('task')).toBe(null);
    await act(async () => root.unmount());
    opened.close();
    await page({ card: 'danger', status: STATUS.deploying });
    for (const action of ['disable', 'remove']) {
        const control = drawer().querySelector(`[data-rw-action="${action}"]`);
        expect([action, control.getAttribute('aria-disabled')]).toEqual([action, 'true']);
    }
    expect(Array.from(drawer().querySelectorAll('.rw-reason')).map(node => node.textContent)).toEqual(['Ui.deployRunning', 'Ui.deployRunning']);
    await act(async () => root.unmount());
    opened.close();
    await page({ task: 'disable' });
    expect([here().get('task'), here().get('card')]).toEqual([null, 'danger']);
    expect(drawer().getAttribute('data-rw-drawer')).toBe('danger');
}, 20000);
