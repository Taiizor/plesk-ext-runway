// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import {
    CARDS, CHECKLIST, GROUPS, buildCtx, cardAction, cardById, cardEditable, cardLayout, cardOfField, cardState, cardSummary, cardValues, cardVisible,
    checklist, documentRootOf, storedValues,
} from '../../src/frontend/lib/cards';
import * as cardsModule from '../../src/frontend/lib/cards';
import * as cardContextModule from '../../src/frontend/lib/cardContext';
import * as cardRegistryModule from '../../src/frontend/lib/cardRegistry';
import * as cardRulesModule from '../../src/frontend/lib/cardRules';
import { STATUS, answers, demo, merge, processDown, variant } from './fixtures';

// The registry of the "Set up" cards (docs/UI-REDESIGN.md sections 3.1 and 3.3): every card's
// state rules, its summary, who sees and who edits it, and the checklist built from it.

const ctxOf = (set, role = 'admin', extra = {}) => buildCtx({ context: demo[role].context, ...set, ...extra });
const admin = (key = 'running', edit = {}) => ctxOf(variant(key, edit));
const state = (id, ctx) => cardState(cardById(id), ctx);
const brief = (id, ctx) => {
    const result = state(id, ctx);
    return result.reason ? [result.state, result.reason] : [result.state];
};
const withOptions = (key, options, extra = {}) => {
    const set = answers(key);
    set.operations = merge(set.operations, { options, ...extra });
    return ctxOf(set);
};

test('the registry: ids, groups, endpoints and fields', () => {
    expect(CARDS.map(card => card.id)).toEqual(['source', 'commands', 'env', 'web', 'triggers', 'zerodowntime', 'history', 'preflight', 'releases', 'health',
        'processes', 'schedules', 'notifications', 'backup', 'limits', 'isolation', 'managed', 'danger']);
    // Seventeen cards with a drawer, and the one read-only card customers get instead of two.
    expect(CARDS.filter(card => card.endpoint).length).toBe(17);
    expect(new Set(CARDS.map(card => card.id)).size).toBe(CARDS.length);
    expect(CARDS.filter(card => GROUPS.indexOf(card.group) === -1)).toEqual([]);
    expect(GROUPS.map(group => CARDS.filter(card => card.group === group).map(card => card.id))).toEqual([
        ['source', 'commands', 'env', 'web'],
        ['triggers', 'zerodowntime', 'history', 'preflight', 'releases'],
        ['health', 'processes', 'schedules', 'notifications', 'backup'],
        ['limits', 'isolation', 'managed'],
        ['danger'],
    ]);
    const endpoints = {};
    CARDS.forEach(card => {
        endpoints[card.endpoint] = (endpoints[card.endpoint] || []).concat(card.id);
    });
    expect(endpoints).toEqual({
        'app/save': ['source', 'commands', 'env', 'web', 'triggers', 'zerodowntime', 'health', 'processes', 'limits', 'danger'],
        'app/operations': ['history', 'preflight', 'releases', 'notifications', 'backup'],
        'app/schedules': ['schedules'],
        'app/isolation': ['isolation'],
        null: ['managed'],
    });
    // No field of api/app/save belongs to two cards: two cards can never overwrite each other unseen.
    const fields = CARDS.filter(card => card.endpoint === 'app/save').reduce((list, card) => list.concat(card.fields), []);
    expect(new Set(fields).size).toBe(fields.length);
    expect(cardOfField('healthPath').id).toBe('health');
    expect(cardOfField('listen').id).toBe('web');
    expect(cardOfField('history')).toBe(null);
    // Every option key of the operations cards exists in the captured answer.
    const options = demo.admin.apps.running.operations.options;
    CARDS.filter(card => card.endpoint === 'app/operations').forEach(card => {
        expect([card.id, card.fields.filter(key => !(key in options) && key !== 'clear_notification_secret')]).toEqual([card.id, []]);
    });
    expect(cardById('nonsense')).toBe(null);
    // The catalogue (WP1.7): every card has a title, and every card with a drawer a benefit line, as
    // locale keys (their existence is checked in catalogue.test.js and by tests/check_locales.py).
    expect(CARDS.filter(card => typeof card.title !== 'string' || !card.title)).toEqual([]);
    expect(CARDS.filter(card => card.endpoint && (typeof card.benefit !== 'string' || !card.benefit)).map(card => card.id)).toEqual([]);
    expect(cardById('managed').benefit).toBe(null);
});

test('lib/cards.js is its three parts, exported as one', () => {
    const parts = { ...cardContextModule, ...cardRegistryModule, ...cardRulesModule };
    expect(Object.keys(parts).sort()).toEqual(Object.keys(cardsModule).sort());
    Object.keys(cardsModule).forEach(name => expect([name, parts[name] === cardsModule[name]]).toEqual([name, true]));
    // No name is exported by two parts.
    expect(Object.keys(cardContextModule).length + Object.keys(cardRegistryModule).length + Object.keys(cardRulesModule).length).toBe(Object.keys(parts).length);
    expect(Object.keys(cardsModule)).toEqual(expect.arrayContaining(['CARDS', 'GROUPS', 'CHECKLIST', 'buildCtx', 'cardState', 'cardLayout', 'checklist']));
});

test('the demo applications: the state of every card', () => {
    const running = ctxOf(answers('running'));
    expect(CARDS.filter(card => cardVisible(card, running)).map(card => [card.id, ...brief(card.id, running)])).toEqual([
        ['source', 'on'], ['commands', 'on'], ['env', 'notSetUp'], ['web', 'on'], ['triggers', 'on'], ['zerodowntime', 'notSetUp'],
        ['history', 'on'], ['preflight', 'on'], ['releases', 'on'], ['health', 'on'], ['processes', 'on'],
        ['schedules', 'attention', 'scheduleFailed'], ['notifications', 'attention', 'deliveryFailed'], ['backup', 'notSetUp'],
        ['limits', 'on'], ['isolation', 'notSetUp'], ['danger', 'on'],
    ]);
    // The PHP worker: no Health check and no Zero-downtime card.
    const worker = ctxOf(answers('failed'));
    expect(CARDS.filter(card => !cardVisible(card, worker)).map(card => card.id)).toEqual(['zerodowntime', 'health', 'managed']);
    expect(brief('web', worker)).toEqual(['on']);
    expect(brief('processes', worker)).toEqual(['notSetUp']);
    // The customer: one read-only card instead of Resource limits and Isolation.
    const customer = ctxOf(answers('running', 'customer'), 'customer');
    expect(CARDS.filter(card => card.group === 'admin' && cardVisible(card, customer)).map(card => card.id)).toEqual(['managed']);
    expect(state('managed', customer)).toEqual({ state: 'locked', reason: 'managedByAdmin', params: {}, under: 'on' });
    expect(cardAction(cardById('managed'), customer)).toBe(null);
    expect(cardSummary(cardById('managed'), customer).map(fact => fact.id)).toEqual(['memoryMb', 'cpuPercent', 'tasks', 'isolation']);
    expect(cardSummary(cardById('managed'), customer)[3]).toEqual({ id: 'isolation', value: 'off' });
});

test('source: code and runtime', () => {
    const base = admin();
    expect(cardSummary(cardById('source'), base)).toEqual([{ id: 'runtime', runtime: 'go', toolchain: '1.27.4' }, { id: 'appRoot', value: 'apps/gotest.local', code: true }]);
    // Attention: the configured toolchain is not installed.
    expect(state('source', admin('running', { app: { config: { toolchain: '1.99.0' } } }))).toMatchObject({ state: 'attention', reason: 'toolchainMissing', params: { runtime: 'go', toolchain: '1.99.0' } });
    expect(brief('source', admin('running', { app: { config: { runtime: 'rust', toolchain: '' } } }))).toEqual(['attention', 'toolchainMissing']);
    expect(brief('source', admin('stopped'))).toEqual(['on']);
    // Attention: the folder does not exist; the root lies in a document root.
    expect(brief('source', admin('running', { app: { inspect: { exists: false } } }))).toEqual(['attention', 'folderMissing']);
    expect(state('source', admin('running', { app: { appRootDocumentRoot: { domain: 'gotest.local', path: 'httpdocs', own: true } } })))
        .toMatchObject({ state: 'attention', reason: 'inDocumentRoot', params: { path: 'httpdocs' } });
    expect(brief('source', admin('running', { app: { config: { appRoot: 'httpdocs/app' } } }))).toEqual(['attention', 'inDocumentRoot']);
    // Error: the folder could not be inspected.
    expect(brief('source', admin('running', { app: { inspect: null } }))).toEqual(['error', 'inspectFailed']);
    expect(documentRootOf('httpdocs', [{ path: 'httpdocs' }]).path).toBe('httpdocs');
    expect(documentRootOf('/httpdocs/sub/', [{ path: 'httpdocs' }]).path).toBe('httpdocs');
    expect(documentRootOf('httpdocs2', [{ path: 'httpdocs' }])).toBe(null);
    expect(documentRootOf('', [{ path: 'httpdocs' }])).toBe(null);
});

test('commands, env, web', () => {
    expect(cardSummary(cardById('commands'), admin())).toEqual([{ id: 'startCmd', value: './bin/app', code: true }]);
    // Attention: the last build failed (a failed restart job is not a failed build).
    expect(brief('commands', admin('running', { status: STATUS.deployFailed }))).toEqual(['attention', 'buildFailed']);
    expect(brief('commands', admin('running', { status: STATUS.restartFailed }))).toEqual(['on']);
    expect(brief('commands', admin('running', { status: STATUS.deploying }))).toEqual(['on']);
    // Environment variables: not set up without any, on with at least one, an error when they could not be loaded.
    expect(brief('env', admin())).toEqual(['notSetUp']);
    expect(cardSummary(cardById('env'), admin())).toEqual([{ id: 'variables', count: 0 }]);
    const three = admin('running', { app: { env: 'DATABASE_URL=postgres://db\n# note\nLOG_LEVEL=debug\nexport TZ="UTC"' } });
    expect(brief('env', three)).toEqual(['on']);
    expect(cardSummary(cardById('env'), three)).toEqual([{ id: 'variables', count: 3 }]);
    const unknown = admin('running', { app: { env: null } });
    expect(brief('env', unknown)).toEqual(['error', 'envUnavailable']);
    expect(cardSummary(cardById('env'), unknown)).toEqual([]);
    expect(cardValues(cardById('env'), unknown)).toEqual({ env: null });
    // Web access: what the domain serves and how the web server reaches the application.
    expect(cardSummary(cardById('web'), admin())).toEqual([{ id: 'serve', value: 'web' }, { id: 'listen', value: 'tcp' }]);
    expect(cardSummary(cardById('web'), admin('running', { app: { config: { mode: 'path', mountPath: '/api', listen: 'unix' } } })))
        .toEqual([{ id: 'serve', value: 'path', path: '/api' }, { id: 'listen', value: 'unix' }]);
    expect(cardSummary(cardById('web'), admin('failed'))).toEqual([{ id: 'serve', value: 'worker' }]);
    // Attention: running, but the listener check is not ok.
    expect(state('web', admin('running', { status: STATUS.notReachable }))).toMatchObject({ state: 'attention', reason: 'notReachable', params: { code: 'none' } });
    expect(state('web', admin('running', { status: STATUS.foreign })).params).toEqual({ code: 'foreign', params: { port: 20002, uids: '10001', endpoint: expect.any(String) } });
    // Not while it does not run (nothing listens then, and that is no finding).
    expect(brief('web', admin('stopped'))).toEqual(['on']);
});

test('deployments: triggers, zero-downtime, history, preflight, releases', () => {
    // Deploy triggers: on by default, not set up when off.
    expect(cardSummary(cardById('triggers'), admin())).toEqual([{ id: 'on' }]);
    expect(brief('triggers', admin('running', { app: { config: { autoDeploy: false } } }))).toEqual(['notSetUp']);
    expect(cardSummary(cardById('triggers'), admin('running', { app: { config: { autoDeploy: false } } }))).toEqual([]);
    // A job that a trigger file started.
    expect(cardSummary(cardById('triggers'), admin('running', { status: STATUS.triggered }))).toEqual([{ id: 'on' }, { id: 'deployPending' }]);
    expect(cardSummary(cardById('triggers'), admin('running', { status: merge(STATUS.triggered, { deploy: { title_key: 'deploy_restart' } }) }))).toEqual([{ id: 'on' }, { id: 'restartPending' }]);
    expect(cardSummary(cardById('triggers'), admin('running', { status: STATUS.deploying }))).toEqual([{ id: 'on' }]);
    // Zero-downtime: off; on and active; on but not active yet; the standby port is held by another user.
    expect(brief('zerodowntime', admin())).toEqual(['notSetUp']);
    const on = { app: { config: { zeroDowntime: true } } };
    expect(brief('zerodowntime', admin('running', { ...on, status: STATUS.switchable }))).toEqual(['on']);
    expect(brief('zerodowntime', admin('running', on))).toEqual(['attention', 'notActiveYet']);
    expect(brief('zerodowntime', admin('running', { ...on, status: { zero_downtime: true, slot: '' } }))).toEqual(['attention', 'notActiveYet']);
    expect(state('zerodowntime', admin('running', { ...on, status: { ...STATUS.switchable, standby_listener: 'foreign', standby_params: { port: 20003, uids: '10001' } } })))
        .toMatchObject({ state: 'attention', reason: 'standbyForeign', params: { port: 20003, uids: '10001' } });
    // Turned off, but the zero-downtime instance still runs until the next restart.
    expect(state('zerodowntime', admin('running', { status: { zero_downtime: false, slot: 'b' } }))).toMatchObject({ state: 'attention', reason: 'offPending', params: { slot: 'b' } });
    // Deployment history.
    expect(brief('history', withOptions('running', { history: false }))).toEqual(['notSetUp']);
    expect(brief('history', withOptions('running', { history: true }, { history: [{ id: 'a', state: 'failed' }, { id: 'b', state: 'succeeded' }] }))).toEqual(['attention', 'deployFailed']);
    expect(brief('history', withOptions('running', { history: true }, { history: [] }))).toEqual(['on']);
    const history = cardSummary(cardById('history'), admin());
    expect(history[0]).toEqual({ id: 'records', count: 20 });
    expect(history[1]).toMatchObject({ id: 'lastDeployment', value: 'succeeded' });
    expect(cardSummary(cardById('history'), withOptions('running', { history: false }))).toEqual([]);
    // Preflight checks: on demand, or blocking failing deployments.
    expect(brief('preflight', withOptions('running', { diagnostics: false }))).toEqual(['notSetUp']);
    expect(cardSummary(cardById('preflight'), admin())).toEqual([{ id: 'onDemand' }]);
    expect(cardSummary(cardById('preflight'), withOptions('running', { diagnostics: true, preflight: true }))).toEqual([{ id: 'blocks' }]);
    // Releases and rollback.
    expect(brief('releases', withOptions('running', { releases: false }))).toEqual(['notSetUp']);
    const releases = cardSummary(cardById('releases'), admin());
    expect(releases[0]).toEqual({ id: 'releases', count: 5 });
    expect(releases[1].id).toBe('activeRelease');
    // The stopped binary and the failed worker have none of them.
    const stopped = admin('stopped');
    expect(['history', 'preflight', 'releases', 'notifications', 'backup'].map(id => brief(id, stopped)[0])).toEqual(
        ['history', 'diagnostics', 'releases', 'notifications', 'backup'].map(key => (demo.admin.apps.stopped.operations.options[key] ? 'on' : 'notSetUp')));
});

test('reliability: health, processes, schedules, notifications, backup', () => {
    // Health check.
    expect(brief('health', admin('running', { app: { config: { healthPath: '' } } }))).toEqual(['notSetUp']);
    expect(cardSummary(cardById('health'), admin())).toEqual([{ id: 'healthPath', value: '/', code: true }, { id: 'health', value: 'healthy' }]);
    expect(state('health', admin('running', { status: STATUS.unhealthy }))).toMatchObject({ state: 'attention', reason: 'unhealthy', params: { code: 'http', params: { code: 500, path: '/' } } });
    expect(state('health', admin('running', { status: STATUS.watchPaused }))).toMatchObject({ state: 'attention', reason: 'watchPaused', params: { count: 3 } });
    expect(cardSummary(cardById('health'), admin('running', { status: { health: 'unknown' } }))).toEqual([{ id: 'healthPath', value: '/', code: true }]);
    // Additional processes.
    expect(cardSummary(cardById('processes'), admin())).toEqual([{ id: 'processes', count: 2 }]);
    const down = ctxOf(processDown());
    expect(state('processes', down)).toMatchObject({ state: 'attention', reason: 'processes', params: { names: ['queue'] } });
    expect(cardSummary(cardById('processes'), down)).toEqual([{ id: 'processes', count: 2 }, { id: 'processesDown', names: ['queue'] }]);
    // While the application itself does not run its processes are stopped with it: no failure of theirs.
    expect(brief('processes', admin('running', { status: STATUS.stoppedByUser }))).toEqual(['on']);
    // Scheduled tasks.
    const schedules = cardSummary(cardById('schedules'), admin());
    expect(schedules).toEqual([{ id: 'tasks', count: 3 }, { id: 'failing', count: 1 }]);
    const set = answers('running');
    set.schedules.runs = set.schedules.runs.map(run => (run ? { ...run, ok: true, exit_code: 0 } : run));
    expect(brief('schedules', ctxOf(set))).toEqual(['on']);
    set.schedules.runs = [{ ok: false, skipped: 'stopped' }, { ok: true, timed_out: true }, { error: 'could not start' }];
    // A skipped run is no failure; a timeout and a start error are.
    expect(state('schedules', ctxOf(set)).params).toEqual({ count: 2 });
    set.schedules.schedules = [];
    expect(brief('schedules', ctxOf(set))).toEqual(['notSetUp']);
    expect(cardSummary(cardById('schedules'), ctxOf(set))).toEqual([]);
    // Notifications.
    expect(brief('notifications', withOptions('running', { notifications: false }))).toEqual(['notSetUp']);
    expect(brief('notifications', withOptions('running', { notifications: true }, { notification: { state: 'succeeded', status: 204, time: 't' } }))).toEqual(['on']);
    expect(brief('notifications', withOptions('running', { notifications: true }, { notification: null }))).toEqual(['on']);
    expect(cardSummary(cardById('notifications'), admin())[0]).toEqual({ id: 'format', value: 'generic' });
    expect(cardSummary(cardById('notifications'), admin())[1]).toMatchObject({ id: 'lastDelivery', value: 'failed' });
    // Backup and recovery.
    expect(brief('backup', admin())).toEqual(['notSetUp']);
    expect(brief('backup', withOptions('running', { backup: true }))).toEqual(['on']);
    expect(cardSummary(cardById('backup'), withOptions('running', { backup: true }))).toEqual([{ id: 'inBackups' }]);
});

test('administrator: limits, isolation, danger zone', () => {
    expect(cardSummary(cardById('limits'), admin())).toEqual([{ id: 'memoryMb', value: 0 }, { id: 'cpuPercent', value: 0 }, { id: 'tasks', value: 0 }]);
    expect(cardSummary(cardById('limits'), admin('running', { app: { limits: { memoryMb: 512, cpuPercent: 100, tasks: 64 } } })).map(fact => fact.value)).toEqual([512, 100, 64]);
    // Isolation: off; on; on but the backend is not available; off while the tools are missing.
    const iso = edit => {
        const set = answers('running');
        set.isolation = merge(set.isolation, edit);
        return ctxOf(set);
    };
    expect(brief('isolation', iso({}))).toEqual(['notSetUp']);
    expect(cardSummary(cardById('isolation'), iso({}))).toEqual([{ id: 'off' }]);
    expect(brief('isolation', iso({ options: { enabled: true } }))).toEqual(['on']);
    expect(cardSummary(cardById('isolation'), iso({ options: { enabled: true, network: 'offline' } }))).toEqual([{ id: 'on' }, { id: 'network', value: 'offline' }]);
    expect(state('isolation', iso({ options: { enabled: true }, available: false, reason: 'bubblewrap is missing' })))
        .toMatchObject({ state: 'error', reason: 'backendUnavailable', params: { reason: 'bubblewrap is missing' } });
    expect(brief('isolation', iso({ available: false, reason: 'bubblewrap is missing' }))).toEqual(['attention', 'toolsMissing']);
    // Disable or remove: no badge, the danger intent.
    const danger = cardById('danger');
    expect([danger.badge, danger.intent, brief('danger', admin()), cardSummary(danger, admin())]).toEqual([false, 'danger', ['on'], []]);
});

test('locked cards: read-only for this user, with the reason', () => {
    // Zero-downtime: customers may turn it on only where the administrator allows it.
    const customer = ctxOf(answers('running', 'customer'), 'customer');
    expect(customer.app.zeroDowntimeAllowed).toBe(false);
    expect(cardEditable(cardById('zerodowntime'), customer)).toBe(false);
    expect(state('zerodowntime', customer)).toEqual({ state: 'locked', reason: 'zeroDowntimeAdminOnly', params: {}, under: 'notSetUp' });
    expect(cardAction(cardById('zerodowntime'), customer)).toBe('view');
    // It stays editable once it is on, so that it can be turned off.
    const on = ctxOf(variant('running', { role: 'customer', app: { config: { zeroDowntime: true } }, status: STATUS.switchable }), 'customer');
    expect(brief('zerodowntime', on)).toEqual(['on']);
    expect(brief('zerodowntime', ctxOf(variant('running', { role: 'customer', app: { zeroDowntimeAllowed: true } }), 'customer'))).toEqual(['notSetUp']);
    // Every other card is editable for whoever can open the page.
    expect(CARDS.filter(card => cardVisible(card, customer) && !cardEditable(card, customer)).map(card => card.id)).toEqual(['zerodowntime', 'managed']);
    // Scheduled tasks honour the API's flag.
    const set = answers('running', 'customer');
    set.schedules.canEdit = false;
    expect(state('schedules', ctxOf(set, 'customer'))).toMatchObject({ state: 'locked', reason: 'readOnly', under: 'attention' });
});

test('while the feature answers load, and when one fails', () => {
    const set = answers('running');
    const early = buildCtx({ context: demo.admin.context, app: set.app, status: set.status });
    // The three answers arrive after the first paint: the cards that need them show a skeleton badge.
    expect(CARDS.filter(card => brief(card.id, early)[0] === 'loading').map(card => card.id)).toEqual(['history', 'preflight', 'releases', 'schedules', 'notifications', 'backup', 'isolation']);
    expect(cardSummary(cardById('history'), early)).toEqual([]);
    expect(cardAction(cardById('history'), early)).toBe(null);
    expect(cardLayout(early).features.map(card => card.id)).toEqual(['triggers', 'history', 'preflight', 'releases', 'health', 'processes', 'schedules', 'notifications', 'backup']);
    // One of them failed: its cards say so and offer "Retry"; the others are unaffected.
    const failed = buildCtx({ context: demo.admin.context, ...set, operations: undefined, errors: { operations: new Error('The helper did not answer.') } });
    expect(['history', 'notifications', 'schedules', 'isolation'].map(id => brief(id, failed))).toEqual([['error', 'loadFailed'], ['error', 'loadFailed'], ['attention', 'scheduleFailed'], ['notSetUp']]);
    expect(cardAction(cardById('history'), failed)).toBe('retry');
    expect(buildCtx().configured).toBe(false);
    expect(brief('env', buildCtx())).toEqual(['error', 'envUnavailable']);
});

test('pending changes: the affected cards need attention with "Not applied yet"', () => {
    const ctx = admin('running', { status: STATUS.pendingBuild });
    expect(state('env', ctx)).toEqual({ state: 'attention', reason: 'notApplied', params: { level: 'build' }, under: null });
    expect(brief('commands', ctx)).toEqual(['attention', 'notApplied']);
    expect(brief('health', ctx)).toEqual(['on']);
    // A card that already needs attention for another reason keeps its own.
    expect(brief('commands', admin('running', { status: { ...STATUS.pendingBuild, ...STATUS.deployFailed } }))).toEqual(['attention', 'buildFailed']);
    expect(brief('history', ctx)).toEqual(['on']);
});

test('the button of a card', () => {
    const ctx = admin();
    expect(CARDS.filter(card => cardVisible(card, ctx)).map(card => [card.id, cardAction(card, ctx)])).toEqual([
        ['source', 'manage'], ['commands', 'manage'], ['env', 'setUp'], ['web', 'manage'], ['triggers', 'manage'], ['zerodowntime', 'setUp'],
        ['history', 'manage'], ['preflight', 'manage'], ['releases', 'manage'], ['health', 'manage'], ['processes', 'manage'], ['schedules', 'manage'],
        ['notifications', 'manage'], ['backup', 'setUp'], ['limits', 'manage'], ['isolation', 'setUp'], ['danger', 'manage'],
    ]);
    // An error of the feature itself is managed, not retried.
    expect(cardAction(cardById('env'), admin('running', { app: { env: null } }))).toBe('manage');
});

test('the stored values a form starts with', () => {
    const ctx = admin();
    expect(cardValues(cardById('source'), ctx)).toEqual({ runtime: 'go', toolchain: '1.27.4', appRoot: 'apps/gotest.local' });
    expect(cardValues(cardById('web'), ctx)).toEqual({ mode: 'web', mountPath: '', listen: 'tcp', documentRoot: 'httpdocs', staticPaths: [], proxyTimeout: 0, proxyBuffering: true });
    expect(cardValues(cardById('limits'), ctx)).toEqual({ memoryMb: 0, cpuPercent: 0, tasks: 0 });
    expect(cardValues(cardById('history'), ctx)).toEqual({ history: true, history_limit: 20 });
    // The signing secret is write-only: the form starts empty and "keep" is the default.
    expect(cardValues(cardById('notifications'), ctx)).toMatchObject({ notifications: true, notification_secret: '', clear_notification_secret: false, notification_url: 'https://localhost/runway-demo-hook' });
    expect(cardValues(cardById('schedules'), ctx).schedules.length).toBe(3);
    expect(Object.keys(cardValues(cardById('isolation'), ctx))).toEqual(['enabled', 'network', 'writable_paths', 'socket_paths']);
    expect(cardValues(cardById('managed'), ctx)).toEqual({});
    expect(cardValues(null, ctx)).toEqual({});
    // Every field of api/app/save, for the snapshots of the linked fields.
    const stored = storedValues(ctx);
    expect(Object.keys(stored).sort()).toEqual(CARDS.filter(card => card.endpoint === 'app/save').reduce((list, card) => list.concat(card.fields), []).sort());
    expect(stored).toMatchObject({ runtime: 'go', startCmd: './bin/app', enabled: true, env: '' });
});

test('linked fields are declared by the cards that have them', () => {
    const ctx = admin();
    const before = storedValues(ctx);
    expect(CARDS.filter(card => typeof card.linked === 'function').map(card => card.id)).toEqual(['source', 'commands', 'web']);
    // Code and runtime may propose the listen mode and the commands, never its own fields.
    const source = cardById('source').linked(ctx, before, { ...before, runtime: 'binary', toolchain: '' });
    expect(source.map(item => [item.field, item.owner])).toEqual([['buildCmd', 'commands'], ['startCmd', 'commands']]);
    // Build and start commands: a preset proposes the static paths and the health check path.
    const commands = cardById('commands').linked(ctx, before, before, { preset: 'fiber' });
    expect(commands.map(item => [item.field, item.owner, item.to])).toEqual([['staticPaths', 'web', ['/static']], ['healthPath', 'health', '/healthz']]);
    // Web access: nothing to propose with the captured defaults (Go starts the same way on a socket).
    expect(cardById('web').linked(ctx, before, { ...before, listen: 'unix' })).toEqual([]);
    expect(source.concat(commands).every(item => cardOfField(item.field).id === item.owner)).toBe(true);
});

test('the layout of the simple page', () => {
    const layout = cardLayout(admin());
    const ids = list => list.map(card => card.id);
    expect(ids(layout.essentials)).toEqual(['source', 'commands', 'env', 'web']);
    // "Features": the optional cards that are on or need attention; the rest behind "Show all features (N)".
    expect(ids(layout.features)).toEqual(['triggers', 'history', 'preflight', 'releases', 'health', 'processes', 'schedules', 'notifications']);
    expect(ids(layout.hidden)).toEqual(['zerodowntime', 'backup']);
    expect(ids(layout.admin)).toEqual(['limits', 'isolation']);
    expect(ids(layout.danger)).toEqual(['danger']);
    // The customer: the locked card that is off stays behind "Show all"; one managed card.
    const customer = cardLayout(ctxOf(answers('running', 'customer'), 'customer'));
    expect(ids(customer.hidden)).toEqual(['zerodowntime', 'backup']);
    expect(ids(customer.admin)).toEqual(['managed']);
    // A worker has neither Health check nor Zero-downtime.
    const worker = cardLayout(admin('failed'));
    expect(ids(worker.features).concat(ids(worker.hidden)).sort()).toEqual(['backup', 'history', 'notifications', 'preflight', 'processes', 'releases', 'schedules', 'triggers']);
});

test('the checklist: "Application is running" and the recommended cards', () => {
    expect(CHECKLIST).toEqual(['health', 'history', 'notifications', 'backup']);
    expect(CARDS.filter(card => typeof card.recommended === 'function').map(card => card.id).sort()).toEqual([...CHECKLIST].sort());
    // The demo server has its server-wide webhook on: the application is covered, Notifications is not recommended.
    const demoList = checklist(admin(), true);
    expect(demoList.items).toEqual([
        { id: 'running', card: null, done: true }, { id: 'health', card: 'health', done: true }, { id: 'history', card: 'history', done: true },
        { id: 'backup', card: 'backup', done: false },
    ]);
    expect(demoList).toMatchObject({ done: 3, total: 4, next: 'backup', complete: false });
    // Without the server-wide webhook: five items, in the order of the checklist.
    const five = checklist(admin('running', { app: { serverWebhook: false } }), true);
    expect(five.items.map(item => item.id)).toEqual(['running', 'health', 'history', 'notifications', 'backup']);
    expect(five).toMatchObject({ done: 4, total: 5, next: 'backup' });
    // A fresh application after the wizard: nothing set up yet, the first open card is the next step.
    const fresh = answers('running');
    fresh.app.serverWebhook = false;
    fresh.app.config.healthPath = '';
    fresh.operations.options = { ...fresh.operations.options, history: false, notifications: false, backup: false };
    expect(checklist(ctxOf(fresh), false)).toMatchObject({ done: 0, total: 5, next: 'health', complete: false });
    // A card that needs attention is set up: its item is done.
    expect(checklist(admin('running', { app: { serverWebhook: false }, status: STATUS.unhealthy }), true).items[1]).toEqual({ id: 'health', card: 'health', done: true });
    // Not for workers: no Health check item.
    expect(checklist(admin('failed'), false).items.map(item => item.id)).toEqual(['running', 'history', 'backup']);
    // While the operations answer loads nobody knows; nothing is offered as the next step.
    const set = answers('running');
    const early = checklist(buildCtx({ context: demo.admin.context, app: { ...set.app, serverWebhook: false }, status: set.status }), true);
    expect(early.items.map(item => item.done)).toEqual([true, true, null, null, null]);
    expect(early).toMatchObject({ done: 2, total: 5, next: null, complete: false });
    // Everything done.
    const all = answers('running');
    all.operations.options = { ...all.operations.options, backup: true };
    expect(checklist(ctxOf(all), true)).toMatchObject({ done: 4, total: 4, next: null, complete: true });
});
