// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { normalDocumentRoot } from '../../src/frontend/lib/documentRoot';
import {
    ACTIVITY_EVENTS, NOTIFICATION_EVENTS, NOTIFICATION_FORMATS, SERVER_NOTIFICATION_EVENTS, activityOf, activityTypes, deliveryText,
    historyMode, historyRows, notificationOutcome, notificationPlaceholder, releaseMismatch, rollbackOffer,
} from '../../src/frontend/lib/operations';
import { clone } from './fixtures/index.js';

test('a document root is compared without its outer slashes and spaces', () => {
    expect([normalDocumentRoot(' /httpdocs/ '), normalDocumentRoot('apps/api/wwwroot'), normalDocumentRoot(null), normalDocumentRoot('//')])
        .toEqual(['httpdocs', 'apps/api/wwwroot', '', '']);
});

test('webhook lists, placeholders and delivery records', () => {
    expect(NOTIFICATION_FORMATS).toContain('ntfy');
    expect(NOTIFICATION_EVENTS).toContain('app_crashed');
    expect(NOTIFICATION_EVENTS).toEqual(expect.arrayContaining(['memory_high', 'cpu_high']));
    // disk_low has no domain: only the server-wide webhook offers it.
    expect(NOTIFICATION_EVENTS).not.toContain('disk_low');
    expect(SERVER_NOTIFICATION_EVENTS).toEqual([...NOTIFICATION_EVENTS, 'disk_low']);
    expect(notificationPlaceholder('ntfy')).toBe('https://ntfy.sh/<topic>');
    expect(notificationPlaceholder('generic')).toBe('https://example.com/runway');
    const translate = (key, params) => (params ? `${key}:${params.status}` : key);
    expect(notificationOutcome(null)).toBeNull();
    expect(notificationOutcome({ state: 'failed', status: 404, attempts: 1, event: 'deploy_failed' }).reason).toBe('HTTP 404');
    expect(notificationOutcome({ state: 'failed', status: null, error: 'URLError', event: 'test' })).toEqual(
        { ok: false, status: null, reason: 'URLError', attempts: 1, event: null });
    expect(deliveryText(translate, { state: 'succeeded', status: 204, event: 'app_stop' }))
        .toBe('Operations.events.app_stop — Operations.testNotificationOk:204');
    expect(deliveryText(translate, { state: 'failed', status: 503, attempts: 3 }))
        .toBe('Operations.testNotificationFailed: HTTP 503 (×3)');
    expect(notificationOutcome({ state: 'succeeded', status: 200, event: 'disk_low', domain: '' }).event).toBe('disk_low');
});

// WP3.4: the operations cards ------------------------------------------------------------------

const { OPERATION_CARDS, EVENT_GROUPS, FAILURE_EVENTS, defaultsChanges, deploymentTitleKey, undoDefaults } = await import('../../src/frontend/lib/operations');
const { cardById, cardValues } = await import('../../src/frontend/lib/cards');
const { cardRequests } = await import('../../src/frontend/lib/cardSave');
const { changedFields } = await import('../../src/frontend/lib/saveModel');
const { answers } = await import('./fixtures/index.js');

const opsCtx = () => {
    const base = answers('running');
    return { operations: base.operations, config: base.app.config, app: base.app, saveModel: null };
};
/** The form's values of a card as the drawer starts them (paths one per line). */
const formOf = (id, ctx) => {
    const values = cardValues(cardById(id), ctx);
    ['shared_paths', 'exclude_paths'].forEach(key => {
        if (key in values) {
            values[key] = (values[key] || []).join('\n');
        }
    });
    return values;
};

test('each operations card owns its option keys, and its save sends only the changed ones (section 7.8)', () => {
    expect(Object.keys(OPERATION_CARDS)).toEqual(['history', 'preflight', 'releases', 'notifications', 'backup']);
    Object.keys(OPERATION_CARDS).forEach(id => expect([id, cardById(id).fields, cardById(id).endpoint]).toEqual([id, OPERATION_CARDS[id], 'app/operations']));
    // Every option of the answer belongs to exactly one card (the secret indicator is the answer's own).
    const owned = [].concat(...Object.values(OPERATION_CARDS));
    expect(new Set(owned).size).toBe(owned.length);
    const ctx = opsCtx();
    expect(Object.keys(ctx.operations.options).filter(key => key !== 'has_notification_secret' && owned.indexOf(key) === -1)).toEqual([]);
    const sent = (id, change) => {
        const before = formOf(id, ctx);
        const requests = cardRequests(cardById(id), ctx, { ...before, ...change }, { base: before, siteId: '1' });
        return requests.map(request => [request.endpoint, request.body]);
    };
    expect(sent('history', { history: false })).toEqual([['app/operations', { site_id: '1', action: 'save', options: { history: false } }]]);
    expect(sent('history', { history_limit: '25' })).toEqual([['app/operations', { site_id: '1', action: 'save', options: { history_limit: 25 } }]]);
    expect(sent('preflight', { preflight: true, min_free_mb: '512' })).toEqual([['app/operations', { site_id: '1', action: 'save', options: { preflight: true, min_free_mb: 512 } }]]);
    expect(sent('releases', { shared_paths: 'uploads\r\n storage \n', release_limit: '4' }))
        .toEqual([['app/operations', { site_id: '1', action: 'save', options: { shared_paths: ['uploads', 'storage'], release_limit: 4 } }]]);
    expect(sent('notifications', { notification_format: 'slack', notification_secret: 'a-secret-of-sixteen' }))
        .toEqual([['app/operations', { site_id: '1', action: 'save', options: { notification_format: 'slack', notification_secret: 'a-secret-of-sixteen' } }]]);
    expect(sent('backup', { backup: true, backup_secrets: true })).toEqual([['app/operations', { site_id: '1', action: 'save', options: { backup: true, backup_secrets: true } }]]);
    // Nothing changed, nothing sent; the same paths in another spelling are no change.
    expect(sent('releases', { exclude_paths: ' .git\n\n.runway ' })).toEqual([]);
});

test('the events of a webhook are a set: another order is no change', () => {
    const before = { notification_events: ['deploy_failed', 'app_crashed'] };
    expect(changedFields(before, { notification_events: ['app_crashed', 'deploy_failed'] }, ['notification_events'])).toEqual([]);
    expect(changedFields(before, { notification_events: ['app_crashed'] }, ['notification_events'])).toEqual(['notification_events']);
    // The four groups cover every event of an application once; "Failures only" picks the eight failures.
    const grouped = [].concat(...EVENT_GROUPS.map(group => group.events));
    expect(grouped.slice().sort()).toEqual(NOTIFICATION_EVENTS.slice().sort());
    expect(EVENT_GROUPS.map(group => group.key)).toEqual(['deployments', 'health', 'application', 'resources']);
    expect(FAILURE_EVENTS.length).toBe(8);
    FAILURE_EVENTS.forEach(event => expect(NOTIFICATION_EVENTS).toContain(event));
});

test('"Fill from server defaults": the preview lists the card\'s fields the defaults change, never a secret', () => {
    const ctx = opsCtx();
    const defaults = ctx.operations.serverDefaults;
    const preview = id => defaultsChanges(formOf(id, ctx), defaults, OPERATION_CARDS[id]).map(change => [change.field, change.from, change.to]);
    expect(preview('history')).toEqual([['history_limit', 20, 30]]);
    expect(preview('preflight')).toEqual([['min_free_mb', 256, 512]]);
    // The releases of the demo are the defaults already; the defaults name no paths.
    expect(preview('releases')).toEqual([]);
    expect(preview('notifications')).toEqual([
        ['notifications', true, false],
        ['notification_url', 'https://localhost/runway-demo-hook', ''],
        ['notification_events', ['deploy_started', 'deploy_succeeded', 'deploy_failed', 'health_restart', 'health_paused', 'app_crashed', 'schedule_failed'],
            ['deploy_failed', 'health_restart', 'health_paused']],
    ]);
    expect(preview('backup')).toEqual([['backup', false, true]]);
    // The secret never: not even a default that names it.
    expect(defaultsChanges({ notification_secret: 'typed' }, { notification_secret: 'x' }, ['notification_secret'])).toEqual([]);
    // Paths of the defaults become the text of the form; the events another order of the same set is no change.
    expect(defaultsChanges({ exclude_paths: '.git' }, { exclude_paths: ['.git', 'tmp2'] }, ['exclude_paths'])).toEqual([{ field: 'exclude_paths', from: '.git', to: '.git\ntmp2' }]);
    expect(defaultsChanges({ notification_events: ['b', 'a'] }, { notification_events: ['a', 'b'] }, ['notification_events'])).toEqual([]);
    // "Use these values" fills in those fields and nothing else; the lists are copies.
    const values = formOf('history', ctx);
    expect(defaultsChanges(values, defaults, OPERATION_CARDS.history).map(change => [change.field, change.to])).toEqual([['history_limit', 30]]);
    const events = defaultsChanges({ notification_events: [] }, defaults, ['notification_events'])[0].to;
    expect([events, events === defaults.notification_events]).toEqual([defaults.notification_events, false]);
});

test('"Undo" after a fill puts back only the fields that still hold the filled value', () => {
    const changes = [
        { field: 'release_limit', from: '5', to: 3 },
        { field: 'exclude_paths', from: '.git', to: '.git\n.runway' },
        { field: 'releases', from: true, to: false },
    ];
    // release_limit was edited after the fill (the edit stays); the paths hold the filled value in another notation.
    const values = { release_limit: '7', exclude_paths: '.git\r\n.runway\n', releases: false };
    expect(undoDefaults(values, changes)).toEqual([{ field: 'exclude_paths', value: '.git' }, { field: 'releases', value: true }]);
    expect(undoDefaults({ release_limit: '3', exclude_paths: 'tmp', releases: true }, changes)).toEqual([{ field: 'release_limit', value: '5' }]);
    expect(undoDefaults(values, null)).toEqual([]);
});

test('a deployment record is titled like its job', () => {
    expect(deploymentTitleKey({ mode: 'build' })).toBe('Common.jobTitle.deploy_build');
    expect(deploymentTitleKey({ mode: 'rollback', stopped: true })).toBe('Common.jobTitle.deploy_rollback_only');
    expect(deploymentTitleKey({ mode: 'fetch', stopped: false })).toBe('Common.jobTitle.deploy_fetch');
    expect([deploymentTitleKey({ mode: 'migrate' }), deploymentTitleKey(null)]).toEqual([null, null]);
});

// The history of the console's Deployments tab (WP5.3, docs/UI-REDESIGN.md section 6.2) ----------------------------

const OPS = answers('running').operations;
const RECORDS = OPS.history.map(entry => entry.id);
const ACTIVE = OPS.releases.filter(release => release.active)[0].id;

test('the history joins every deployment record to the retained release it ran, newest first', () => {
    const rows = historyRows(OPS);
    expect(rows.map(row => [row.kind, row.id])).toEqual(RECORDS.map(id => ['deployment', id]));
    // A build that created a release names it; a failed build left none that is retained.
    const failed = rows.filter(row => row.entry.state === 'failed')[0];
    expect([failed.release, rows[0].release.id, rows[0].release.active]).toEqual([null, ACTIVE, true]);
    rows.filter(row => row.entry.state === 'succeeded').forEach(row => expect(row.release.id).toBe(row.id));
    // A restart and a rollback run an older release: the row names that one.
    const later = clone(OPS);
    later.history.unshift(
        { ...later.history[0], id: '20261211T090000-aaaaaaaaaaaa', mode: 'rollback', started_at: '2026-12-11T09:00:00+00:00', release: OPS.releases[3].id },
        { ...later.history[0], id: '20261211T100000-bbbbbbbbbbbb', mode: 'restart', started_at: '2026-12-11T10:00:00+00:00', release: OPS.releases[3].id },
    );
    const joined = historyRows(later);
    expect(joined.slice(0, 2).map(row => [row.entry.mode, row.release.id])).toEqual([['restart', OPS.releases[3].id], ['rollback', OPS.releases[3].id]]);
});

test('the history lists the retained releases no record names, by their time, and only the releases while history is off', () => {
    const kept = clone(OPS);
    kept.history = kept.history.slice(0, 2);
    const rows = historyRows(kept);
    // Two records kept (the newest build and the failed one): the four older releases have rows of their own, after the records and newest first.
    expect(rows.map(row => row.kind)).toEqual(['deployment', 'deployment', 'release', 'release', 'release', 'release']);
    expect(rows.slice(2).map(row => row.id)).toEqual(OPS.releases.slice(1).map(release => release.id));
    expect(rows.slice(2).every(row => row.entry === null && row.release.id === row.id)).toBe(true);
    // Only the releases are kept: the rows are the releases (the helper sends no records then).
    const releasesOnly = { ...clone(OPS), options: { ...OPS.options, history: false }, history: [], events: [] };
    expect([historyMode(releasesOnly), historyRows(releasesOnly).map(row => row.kind)]).toEqual(['releases', OPS.releases.map(() => 'release')]);
    // Neither: nothing; the records of a history whose releases are off name no release.
    expect([historyMode({ options: {} }), historyRows({ options: {} })]).toEqual(['off', []]);
    const noReleases = { ...clone(OPS), options: { ...OPS.options, releases: false }, releases: [] };
    expect(historyRows(noReleases).every(row => row.release === null)).toBe(true);
    // A row without a readable time keeps its place after the others.
    const odd = clone(OPS);
    odd.history[0].started_at = 'later';
    odd.history[0].finished_at = null;
    expect(historyRows(odd).map(row => row.id).pop()).toBe(RECORDS[0]);
    expect([historyRows(null), historyMode(null)]).toEqual([[], 'off']);
});

test('"Roll back" is offered only for a retained release that is not active, of this runtime, while the task can run', () => {
    const rows = historyRows(OPS);
    const config = { runtime: 'go', toolchain: '1.27.4' };
    const offers = rows.map(row => rollbackOffer(row, { config, available: true }).offer);
    expect(offers).toEqual(rows.map(row => {
        if (!row.release) {
            return 'none';
        }
        return row.release.active ? 'active' : 'offered';
    }));
    expect(offers.filter(offer => offer === 'offered')).toHaveLength(OPS.releases.length - 1);
    // Another toolchain: disabled with the release's own reason; a task that cannot run: with the task's.
    const other = rows.filter(row => row.release && !row.release.active)[0];
    expect(rollbackOffer(other, { config: { runtime: 'go', toolchain: '1.28.0' }, available: true })).toEqual({ offer: 'disabled', reason: 'otherRuntime' });
    expect(rollbackOffer(other, { config, available: false, taskReason: 'deployRunning' })).toEqual({ offer: 'disabled', reason: 'task', taskReason: 'deployRunning' });
    expect(rollbackOffer(other, { config })).toEqual({ offer: 'disabled', reason: 'task', taskReason: 'loading' });
    // The active one and a row without a release never offer it.
    expect(rollbackOffer(rows[0], { config, available: true }).offer).toBe('active');
    expect(rollbackOffer({ release: null }, { config, available: true }).offer).toBe('none');
    expect([releaseMismatch(other.release, config), releaseMismatch({ id: 'x' }, config)]).toEqual([null, null]);
});

test('the activity is filtered by an event type it holds, newest first', () => {
    const events = OPS.events;
    expect(activityTypes(events)).toEqual(['deploy_started', 'deploy_succeeded', 'deploy_failed', 'schedule_failed']);
    // A type of the address that the list does not hold stays a choice (it was asked for), an unknown one does not.
    expect(activityTypes(events, 'app_crashed')).toContain('app_crashed');
    expect(activityTypes(events, 'nope')).not.toContain('nope');
    expect(activityOf(events, 'deploy_failed').map(event => event.event)).toEqual(['deploy_failed']);
    expect(activityOf(events)).toHaveLength(events.length);
    expect([activityOf(null), activityTypes(null)]).toEqual([[], []]);
    expect(ACTIVITY_EVENTS).toEqual([...SERVER_NOTIFICATION_EVENTS, 'app_task']);
});
