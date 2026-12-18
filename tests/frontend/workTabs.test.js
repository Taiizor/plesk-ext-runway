// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';
import { BASENAME, historyStep, withRouter } from './testRouter';

// The Deployments, Logs and Tasks tabs of the Advanced console (WP5.3, docs/UI-REDESIGN.md sections 6.2, 6.3
// and 6.4) on the real library's List, Form, fields, Dialog and buttons, with the page's own data and
// requests: the history joins the deployment records and the releases, a failed deployment is red,
// "Roll back" is offered only where the release can be activated and asks for its release, "View log"
// opens the record's log in the Logs tab, the activity keeps its filter in the address, "Turn on" opens
// the card's part with its switch on, the scheduled tasks save two edited rows with one request and ask
// before a save that deletes. The selects are the native stand-ins of sdk-mock.js (easier to drive).
// The file sorts after leaveGuard.test.js and pages.test.js: a route component keeps the
// withStatusMessages of the first test file that imports it.
const ROOT = join(import.meta.dir, '..', '..');
const library = await loadLibrary();
const real = {};
['Alert', 'Button', 'Checkbox', 'ConsoleOutput', 'Dialog', 'Drawer', 'Dropdown', 'Form', 'FormField', 'FormFieldCheckbox', 'FormFieldPassword', 'FormFieldSelect', 'FormFieldText',
    'Heading', 'Icon', 'Input', 'List', 'Menu', 'MenuItem', 'Paragraph', 'Section', 'SegmentedControl', 'Status', 'Switch', 'Text', 'TextArea', 'Tooltip'].forEach(name => {
    real[name] = library[name];
});
real.Translate = ({ content, params }) => createElement('span', null, content, ...Object.keys(params || {}).map(name => [' ', params[name]]).flat());
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ ...real, withRouter }));
const { default: Domain } = await import('../../src/frontend/Domain');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { resetSessionPrefs } = await import('../../src/frontend/lib/usePrefs');
const { clearDrafts } = await import('../../src/frontend/lib/draftStore');
const { clone, demo, STATUS, variant } = await import('./fixtures/index.js');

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
    SCROLL_GLOBALS.forEach(name => {
        globalThis[name] = opened.dom.window[name];
    });
    opened.dom.window.Element.prototype.scroll = () => null;
    opened.dom.window.Element.prototype.scrollBy = () => null;
    opened.dom.window.Element.prototype.scrollIntoView = () => null;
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
    await settle();
};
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
const choose = async (select, value) => {
    await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(select, value);
        select.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();
};

/** The Go application of the demo on the application page at `path` (the console's Deployments tab by default); `edit(base)` changes the answers. */
const consoleAt = async ({ path = '/domain?site_id=1&view=advanced&tab=deployments', edit = null } = {}) => {
    open(path);
    const base = variant('running');
    if (edit) {
        edit(base);
    }
    const server = serve({
        context: () => success(clone(demo.admin.context)),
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
const tab = id => document.querySelector(`[data-rw-console-tab="${id}"]`);
const rows = () => Array.from(document.querySelectorAll('[data-rw-history-row]'));
const dialogWith = text => Array.from(document.querySelectorAll('[role="dialog"]')).find(node => node.textContent.includes(text)) || null;
/** Chooses an item of a menu of the library (the tab menu, the header's "More"): its button, then the item. */
const choose2 = async (button, item) => {
    // A pointer's click (detail 1): the tab menu does not pass on a key's press of its button right after a choice.
    await act(async () => button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })));
    await settle();
    await wait(30);
    await click(document.querySelector(`.pul-menu ${item}`));
};
const toTab = id => choose2(document.querySelector('[data-rw-tab-menu] [data-rw-action="tab-menu"]'), `[data-rw-tab="${id}"]`);
const headerTask = action => choose2(document.querySelector('[data-rw-console] [data-rw-hero-actions] [data-rw-action="more-actions"], [data-rw-view="advanced"] [data-rw-hero-actions] [data-rw-action="more-actions"]'), `[data-rw-action="${action}"]`);
const rowOf = id => rows().filter(row => row.getAttribute('data-rw-history-row') === id)[0];
const logSource = () => tab('logs').querySelector('[data-rw-view="logs"]').getAttribute('data-rw-log-source');
const answerPost = async (server, path, json, which = () => true) => {
    const post = server.posts.filter(item => item.path === path && !item.answered && which(item.body)).shift();
    post.answered = true;
    await act(async () => {
        post.answer(json);
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    return post;
};

test('the Deployments tab: one row per deployment record with its release, a failed one red, "Roll back" only where the release can be activated', async () => {
    const { base } = await consoleAt();
    const records = base.operations.history;
    const active = base.operations.releases.filter(release => release.active)[0].id;
    // The history comes first (in the first viewport), then where the code lives and the preflight checks.
    expect(tab('deployments').firstElementChild.getAttribute('data-rw-console-part')).toBe('history');
    expect(document.querySelector('[data-rw-history-table]').getAttribute('data-rw-history-table')).toBe('history');
    expect(rows().map(row => row.getAttribute('data-rw-history-row'))).toEqual(records.map(entry => entry.id));
    const failed = rows().filter(row => row.getAttribute('data-rw-result') === 'failed');
    expect(failed).toHaveLength(1);
    expect([failed[0].className.includes('rw-history__row--failed'), failed[0].textContent.includes('Common.job.failed')]).toEqual([true, true]);
    // The failed build left no release: nothing to roll back to; the active release says so and has no button.
    expect(failed[0].querySelector('[data-rw-action="rollback"]')).toBeNull();
    const first = rows()[0];
    expect([first.textContent.includes('Operations.active'), Boolean(first.querySelector('[data-rw-action="rollback"]'))]).toEqual([true, false]);
    const offered = Array.from(document.querySelectorAll('[data-rw-history-table] [data-rw-action="rollback"]')).map(button => button.getAttribute('data-rw-release'));
    expect(offered).toEqual(base.operations.releases.filter(release => release.id !== active).map(release => release.id));
    // Every row has "View log", named with the row.
    rows().forEach(row => {
        const view = row.querySelector('[data-rw-action="view-log"]');
        expect(view.getAttribute('aria-labelledby').split(' ')).toHaveLength(3);
    });
    // The columns: the time (the row's title in the cards of a narrow list, as in jsdom), status, type, started by, duration, release.
    expect(rows().every(row => Boolean(row.querySelector('[data-rw-history-time]')))).toBe(true);
    const table = document.querySelector('[data-rw-history-table]').textContent;
    ['Overview.columnStatus', 'Console.deploy.type', 'Card.history.by', 'Card.history.duration', 'Console.deploy.release']
        .forEach(title => expect([title, table.includes(title)]).toEqual([title, true]));
});

test('the Deployments tab: "View log" opens the record\'s log in the Logs tab; "Roll back" asks for its release, and nothing opens after it', async () => {
    const { server, base } = await consoleAt();
    const failed = base.operations.history.filter(entry => entry.state === 'failed')[0].id;
    await click(rows().filter(row => row.getAttribute('data-rw-history-row') === failed)[0].querySelector('[data-rw-action="view-log"]'));
    expect([here().get('tab'), here().get('source'), here().get('deployment')]).toEqual(['logs', 'deployment', failed]);
    expect(tab('logs').querySelector('[data-rw-view="logs"]').getAttribute('data-rw-log-source')).toBe('deployment');
    expect(server.posts.filter(post => post.path === 'app/operations' && post.body.action === 'history').map(post => post.body.id)).toEqual([failed]);
    // The page is not locked: no dialog, no drawer.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => root.unmount());
    opened.close();
    const again = await consoleAt();
    const target = base.operations.releases[2].id;
    await click(document.querySelector(`[data-rw-history-table] [data-rw-action="rollback"][data-rw-release="${target}"]`));
    expect(here().get('release')).toBe(target);
    const ask = dialogWith('Confirm.rollback.title');
    expect(ask).not.toBeNull();
    await click(ask.querySelector('[data-rw-confirm="confirm"]'));
    expect(again.server.posts.filter(post => post.path === 'app/operations' && post.body.action === 'rollback').map(post => post.body.id)).toEqual([target]);
    await answerPost(again.server, 'app/operations', success({ job: 'deploy-7' }), body => body.action === 'rollback');
    await wait(350);
    // The header shows the deployment; no progress drawer, the address forgets the release.
    expect([here().get('release'), here().get('task'), here().get('tab'), Boolean(dialogWith('Confirm.rollback.title'))]).toEqual([null, null, 'deployments', false]);
});

test('the Deployments tab: list=activity&type=... reloads into the same filter; "Show more"; back to the records', async () => {
    const events = Array.from({ length: 25 }, (_, index) => ({
        id: `2026121${index < 10 ? '0' : '1'}T1${String(index).padStart(5, '0')}-${String(index).padStart(12, '0')}`,
        event: index % 8 === 0 ? 'deploy_failed' : 'deploy_succeeded', time: '2026-12-10T16:44:00+00:00', domain: 'gotest.local', detail: { actor: 'admin' },
    }));
    const edit = base => {
        base.operations.events = events;
    };
    await consoleAt({ path: '/domain?site_id=1&view=advanced&tab=deployments&list=activity&type=deploy_failed', edit });
    const shown = () => Array.from(document.querySelectorAll('[data-rw-list="activity"] [data-rw-event]')).map(item => item.getAttribute('data-rw-event'));
    const select = () => document.querySelector('[data-rw-activity] select');
    expect([select().value, shown()]).toEqual(['deploy_failed', ['deploy_failed', 'deploy_failed', 'deploy_failed', 'deploy_failed']]);
    expect(document.querySelector('[data-rw-history-table]')).toBeNull();
    await choose(select(), '');
    expect([here().get('list'), here().get('type'), shown()]).toEqual(['activity', null, events.slice(0, 20).map(event => event.event)]);
    await click(document.querySelector('[data-rw-action="activity-more"]'));
    expect([shown().length, Boolean(document.querySelector('[data-rw-action="activity-more"]'))]).toEqual([25, false]);
    await click(document.querySelector('[data-rw-list-choice="history"]'));
    expect([here().get('list'), Boolean(document.querySelector('[data-rw-history-table]'))]).toEqual([null, true]);
});

test('the Deployments tab: while history is off one notice says its benefit with "Turn on", the releases are the table, and "Turn on" opens the part with the switch on', async () => {
    const edit = base => {
        base.operations.options.history = false;
        base.operations.history = [];
        base.operations.events = [];
    };
    const { base } = await consoleAt({ edit });
    const off = document.querySelector('[data-rw-history-off]');
    expect([Boolean(off), off.textContent.includes('Card.history.benefit')]).toEqual([true, true]);
    expect(document.querySelector('[data-rw-history-table]').getAttribute('data-rw-history-table')).toBe('releases');
    expect(rows().map(row => row.getAttribute('data-rw-kind'))).toEqual(base.operations.releases.map(() => 'release'));
    expect(document.querySelectorAll('[data-rw-history-table] [data-rw-action="rollback"]')).toHaveLength(base.operations.releases.length - 1);
    // No switch to the activity: it needs the history.
    expect(document.querySelector('[data-rw-list-choice]')).toBeNull();
    await click(off.querySelector('[data-rw-action="turn-on-history"]'));
    await wait(60);
    expect([here().get('tab'), here().get('section')]).toEqual(['settings', 'history']);
    // Nothing is sent: the save bar says what is unsaved, the switch is on in the console's form.
    expect(document.querySelector('[data-rw-save-bar]')).not.toBeNull();
    const box = Array.from(document.querySelectorAll('[data-rw-settings] [name="history"]')).filter(node => node.type === 'checkbox')[0];
    expect(box.checked).toBe(true);
});

test('the Deployments tab: where the code lives with "Download a binary" and the sample, and the preflight checks', async () => {
    const { server } = await consoleAt();
    const source = document.querySelector('[data-rw-console-part="source"]');
    expect(source.querySelector('[data-rw-source-row="path"]').textContent).toContain('/');
    expect(source.querySelectorAll('[data-rw-trigger]')).toHaveLength(2);
    // The checks run when they show (diagnostics are on in the demo).
    expect(document.querySelector('[data-rw-console-part="diagnostics"] [data-rw-view="diagnostics"]')).not.toBeNull();
    expect(server.posts.filter(post => post.path === 'app/operations').map(post => post.body.action)).toEqual(['diagnostics']);
    await click(source.querySelector('[data-rw-action="fetch"]'));
    expect([here().get('task'), here().get('tab')]).toEqual(['fetch', 'deployments']);
    await act(async () => root.unmount());
    opened.close();
    await consoleAt({ edit: base => {
        base.operations.options.diagnostics = false;
    } });
    const off = document.querySelector('[data-rw-diagnostics-off]');
    expect([off.textContent.includes('Card.preflight.benefit'), Boolean(off.querySelector('[data-rw-action="turn-on-preflight"]'))]).toEqual([true, true]);
});

test('the Tasks tab: the tasks with "Run a command" folded above; two edited rows are saved with one request; a save that deletes asks first', async () => {
    const { server, base } = await consoleAt({ path: '/domain?site_id=1&view=advanced&tab=tasks' });
    const stored = base.schedules.schedules;
    expect(Array.from(document.querySelectorAll('[data-rw-row]')).map(row => row.getAttribute('data-rw-task-id'))).toEqual(stored.map(task => String(task.id)));
    const command = tab('tasks').querySelector('[data-rw-console-part="command"]');
    expect([command.getAttribute('data-rw-open'), Boolean(command.querySelector('[name="command"]'))]).toEqual(['false', false]);
    const edits = Array.from(document.querySelectorAll('[data-rw-action="edit-task"]'));
    await click(edits[0]);
    await click(edits[1]);
    await type(document.querySelector('[name="schedules[0][name]"]'), 'Heartbeat');
    await type(document.querySelector('[name="schedules[1][name]"]'), 'Inventory');
    // The tab is marked while the rows hold unsaved changes; one bar for both rows.
    expect(document.querySelector('[data-rw-console-tabs] [data-rw-tab-unsaved]')).not.toBeNull();
    expect(document.querySelectorAll('[data-rw-save-bar]')).toHaveLength(1);
    await click(document.querySelector('[data-rw-save-bar] [data-rw-action="save"]'));
    const saves = server.posts.filter(post => post.path === 'app/schedules');
    expect(saves.map(post => [post.body.action, post.body.schedules.map(task => task.name)])).toEqual([['save', ['Heartbeat', 'Inventory', stored[2].name]]]);
    const answer = clone(base.schedules);
    answer.schedules[0].name = 'Heartbeat';
    answer.schedules[1].name = 'Inventory';
    await answerPost(server, 'app/schedules', success(answer));
    expect([Boolean(document.querySelector('[data-rw-save-bar]')), Boolean(document.querySelector('[data-rw-console-tabs] [data-rw-tab-unsaved]')), leaveGuard.isDirty()]).toEqual([false, false, false]);
    // "Remove" marks a stored row; the save asks with its name, and sends nothing before "Save and delete".
    await click(document.querySelectorAll('[data-rw-action="remove-task"]')[2]);
    await click(document.querySelector('[data-rw-save-bar] [data-rw-action="save"]'));
    const ask = dialogWith('Confirm.tasksDelete.title');
    expect([Boolean(ask), ask.textContent.includes(stored[2].name), server.posts.filter(post => post.path === 'app/schedules').length]).toEqual([true, true, 1]);
    await click(ask.querySelector('[data-rw-confirm="confirm"]'));
    const last = server.posts.filter(post => post.path === 'app/schedules').pop();
    expect(last.body.schedules.map(task => task.id)).toEqual([stored[0].id, stored[1].id]);
}, 20000);

test('the tabs add no list or viewer of their own: they host the bodies of app/views/', () => {
    const read = name => readFileSync(join(ROOT, 'src', 'frontend', 'app', 'console', name), 'utf8');
    const expected = {
        'DeploymentsTab.js': ['../views/ReleaseHistory', '../views/DiagnosticsView'],
        'LogsTab.js': ['../views/LogsView'],
        'TasksTab.js': ['../views/ScheduleList', '../views/CommandRunner'],
    };
    Object.keys(expected).forEach(name => {
        const source = read(name);
        expected[name].forEach(view => expect([name, source.includes(`from '${view}'`)]).toEqual([name, true]));
        // No list, table or log viewer written here: no List of the library, no list markup, no LogViewer.
        expect([name, /\bList\b[,} ]/.test(source.split('\n').filter(line => line.startsWith('import')).join('\n')), /<(ul|ol|table)\b/.test(source), /LogViewer|rw-ops-list/.test(source)])
            .toEqual([name, false, false, false]);
    });
});

test('the Logs tab: after "View log" of a record, another tab and "View logs" of the header show the application\'s log (the review of WP5.3)', async () => {
    const { base } = await consoleAt();
    const failed = base.operations.history.filter(entry => entry.state === 'failed')[0].id;
    await click(rowOf(failed).querySelector('[data-rw-action="view-log"]'));
    expect([here().get('tab'), here().get('source'), here().get('deployment'), logSource()]).toEqual(['logs', 'deployment', failed, 'deployment']);
    // Another tab: its address carries nothing of the Logs tab.
    await toTab('deployments');
    expect([here().get('tab'), here().get('source'), here().get('deployment')]).toEqual(['deployments', null, null]);
    // "View logs" of the header: the application's log, not the old record.
    await headerTask('logs');
    expect([here().get('tab'), here().get('source'), here().get('deployment'), logSource()]).toEqual(['logs', null, null, 'app']);
    expect(Array.from(tab('logs').querySelector('select').options).map(option => option.value)).toEqual(['app', 'deploy']);
    // The same straight from the Logs tab while it shows the record.
    await toTab('deployments');
    await click(rowOf(failed).querySelector('[data-rw-action="view-log"]'));
    expect(logSource()).toBe('deployment');
    await headerTask('logs');
    expect([here().get('tab'), here().get('source'), here().get('deployment'), logSource()]).toEqual(['logs', null, null, 'app']);
    // The strip's own Logs tab after another tab: the application's log as well.
    await toTab('deployments');
    await click(rowOf(failed).querySelector('[data-rw-action="view-log"]'));
    await toTab('overview');
    await toTab('logs');
    expect([here().get('source'), here().get('deployment'), logSource()]).toEqual([null, null, 'app']);
}, 20000);

test('the Deployments tab: "View log" gives the log the focus, and Back gives it to the row\'s "View log" again (the review of WP5.3)', async () => {
    const { base } = await consoleAt();
    const failed = base.operations.history.filter(entry => entry.state === 'failed')[0].id;
    const button = rowOf(failed).querySelector('[data-rw-action="view-log"]');
    await act(async () => button.focus());
    await click(button);
    await wait(400);
    const log = tab('logs').querySelector('[data-rw-log]');
    expect([document.activeElement === log, log.getAttribute('tabindex'), log.getAttribute('role')]).toEqual([true, '0', 'region']);
    // The log fills the window below what stands above it: the tab measured it.
    expect(tab('logs').style.getPropertyValue('--rw-logs-height')).toMatch(/^\d+px$/);
    const back = historyStep();
    await act(async () => {
        window.history.back();
        await back;
    });
    await settle();
    await wait(150);
    expect(here().get('tab')).toBe('deployments');
    const focused = document.activeElement;
    expect([focused.getAttribute('data-rw-action'), focused.closest('[data-rw-history-row]').getAttribute('data-rw-history-row')]).toEqual(['view-log', failed]);
});

test('the Deployments tab: a direct load reads the operations once; a return within a minute shows the checks without running them again (the review of WP5.3)', async () => {
    const { server, base } = await consoleAt();
    expect(server.asked.filter(path => path.startsWith('app/operations')).length).toBe(1);
    const diagnostics = () => server.posts.filter(post => post.path === 'app/operations' && post.body.action === 'diagnostics');
    expect(diagnostics()).toHaveLength(1);
    await answerPost(server, 'app/operations', success({ ready: true, checked_at: '2026-12-17T16:00:00+00:00', checks: [{ key: 'disk', ok: true, free_mb: 900, required_mb: 100 }] }),
        body => body.action === 'diagnostics');
    const failed = base.operations.history.filter(entry => entry.state === 'failed')[0].id;
    await click(rowOf(failed).querySelector('[data-rw-action="view-log"]'));
    await toTab('deployments');
    // The report of a moment ago, and its "Run diagnostics" runs them again.
    expect([diagnostics().length, document.querySelector('[data-rw-view="diagnostics"] [data-rw-report]').getAttribute('data-rw-report')]).toEqual([1, 'ready']);
    await click(document.querySelector('[data-rw-action="run-diagnostics"]'));
    expect(diagnostics()).toHaveLength(2);
});

test('the Deployments tab: a release of the address while a deployment runs leaves the address, and no question opens (the review of WP5.3)', async () => {
    const edit = base => {
        Object.assign(base.status, clone(STATUS.deploying));
        Object.assign(base.app.status, clone(STATUS.deploying));
    };
    const target = variant('running').operations.releases.filter(release => !release.active)[0].id;
    const start = () => window.history.length;
    await consoleAt({ path: `/domain?site_id=1&view=advanced&tab=deployments&release=${target}`, edit });
    const length = start();
    await wait(60);
    expect([here().get('release'), here().get('tab'), Boolean(dialogWith('Confirm.rollback.title')), window.history.length]).toEqual([null, 'deployments', false, length]);
});

test('the Deployments tab: a refused rollback says so in a sentence, the helper\'s message under "Technical details" (the review of WP5.3)', async () => {
    const { server, base } = await consoleAt();
    const target = base.operations.releases.filter(release => !release.active)[0].id;
    await click(document.querySelector(`[data-rw-history-table] [data-rw-action="rollback"][data-rw-release="${target}"]`));
    await click(dialogWith('Confirm.rollback.title').querySelector('[data-rw-confirm="confirm"]'));
    const refusal = 'Restore the release\'s runtime, toolchain and start command before rolling back';
    await answerPost(server, 'app/operations', { status: 'error', errors: [refusal] }, body => body.action === 'rollback');
    const notice = document.querySelector('[data-rw-rollback-failed]');
    expect([notice.querySelector('.rw-notice__title').textContent, notice.querySelector('.rw-details').textContent.includes(refusal)]).toEqual(['Task.rollback.failed', true]);
});

test('the Tasks tab: the folded "Run a command" names the part it controls only while that part is there (the review of WP5.3)', async () => {
    await consoleAt({ path: '/domain?site_id=1&view=advanced&tab=tasks' });
    const toggle = () => tab('tasks').querySelector('[data-rw-action="toggle-command"]');
    expect([toggle().getAttribute('aria-expanded'), toggle().hasAttribute('aria-controls')]).toEqual(['false', false]);
    await click(toggle());
    const controls = toggle().getAttribute('aria-controls');
    expect([toggle().getAttribute('aria-expanded'), Boolean(controls && document.getElementById(controls))]).toEqual(['true', true]);
});
