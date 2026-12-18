// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, mock, test } from 'bun:test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { buildCtx, cardById, cardValues, fieldRange, LIMIT_DEFAULT, limitFollowsDefault, storedValues } from '../../src/frontend/lib/cards';
import { cardChecks } from '../../src/frontend/lib/cardChecks';
import { describeApp } from '../../src/frontend/lib/appStatus';
import { cardEdit, cardRequests, cardSave, quietFields } from '../../src/frontend/lib/cardSave';
import { milliseconds } from '../../src/frontend/lib/fmt';
import { changedFields, comparable, policyPaths, saveRequests } from '../../src/frontend/lib/saveModel';
import { namePath, setPath } from '../../src/frontend/lib/useDirtyForm';
import { MAX_WORKER_COMMAND, MAX_WORKER_NAME, MAX_WORKERS, RE_WORKER_NAME, validateWorkers, WEB_PROCESS } from '../../src/frontend/lib/workers';
import { demo, variant } from './fixtures';
import { sdkMock } from './sdk-mock';

// ui/drawerParts.js reaches the SDK through its hooks: the stand-ins of sdk-mock.js are enough here.
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({}));
const { baseName, nestErrors, splitErrors } = await import('../../src/frontend/ui/drawerParts');

// The pure parts of the cards of WP3.3 (docs/UI-REDESIGN.md sections 3.3, 5.6 and 7.7): the client
// checks of the processes and the health check, the ranges of the number fields, "Use the server
// default" of the limits (A12), the isolation policy's paths, and the nested field names of a list
// in a drawer.

const ROOT = join(import.meta.dir, '..', '..');
const php = readFileSync(join(ROOT, 'src', 'plib', 'library', 'App.php'), 'utf8');
const constant = name => {
    const match = new RegExp(`const ${name} = ([^;]+);`).exec(php);
    return match ? match[1].trim() : null;
};
const FIELD_LIMITS = {
    app: {
        healthWatchInterval: { min: 10, max: 3600 },
        healthWatchFailures: { min: 1, max: 20 },
        readyTimeout: { min: 5, max: 120 },
        drainSeconds: { min: 0, max: 30 },
        memoryMb: { min: 0, max: 1048576 },
    },
    operations: { history_limit: { min: 1, max: 100 } },
};
const ctxOf = (set, context = {}) => buildCtx({ context: { ...demo.admin.context, ...context }, ...set });

test('the client checks of the processes follow the server (App::validateWorkers())', () => {
    // The constants are the server's.
    expect(String(MAX_WORKERS)).toBe(constant('MAX_WORKERS'));
    expect(String(MAX_WORKER_COMMAND)).toBe(constant('MAX_START_CMD'));
    expect(`'${WEB_PROCESS}'`).toBe(constant('WEB_PROCESS'));
    expect(constant('RE_WORKER_NAME')).toBe(`'/${RE_WORKER_NAME.source}/D'`);
    expect(RE_WORKER_NAME.source).toContain(`{0,${MAX_WORKER_NAME - 1}}`);
    expect(validateWorkers([])).toEqual({});
    expect(validateWorkers([{ name: ' queue ', command: ' php artisan queue:work ', enabled: true }])).toEqual({});
    expect(validateWorkers([
        { name: 'Queue', command: 'run' },
        { name: 'web', command: 'run' },
        { name: 'mail', command: '' },
        { name: 'mail', command: 'line one\nline two' },
        { name: '', command: 'x'.repeat(MAX_WORKER_COMMAND + 1) },
        { name: 'a'.repeat(31), command: 'ok' },
    ])).toEqual({
        'workers[0][name]': { id: 'name', params: { max: 30 } },
        'workers[1][name]': { id: 'nameReserved', params: { name: 'web' } },
        'workers[2][command]': { id: 'command', params: { max: MAX_WORKER_COMMAND } },
        'workers[3][name]': { id: 'nameTaken', params: {} },
        'workers[3][command]': { id: 'command', params: { max: MAX_WORKER_COMMAND } },
        'workers[4][name]': { id: 'name', params: { max: 30 } },
        'workers[4][command]': { id: 'command', params: { max: MAX_WORKER_COMMAND } },
        'workers[5][name]': { id: 'name', params: { max: 30 } },
        workers: { id: 'count', params: { max: MAX_WORKERS } },
    });
    // Bytes, as the server counts them: 334 three-byte characters are more than 1000 bytes.
    expect(validateWorkers([{ name: 'wide', command: '\u20ac'.repeat(334) }])).toEqual({ 'workers[0][command]': { id: 'command', params: { max: MAX_WORKER_COMMAND } } });
    expect(cardChecks('processes', { workers: [{ name: 'web', command: 'x' }] })).toEqual({ 'workers[0][name]': { id: 'nameReserved', params: { name: 'web' } } });
});

test('the client checks of the health check: the watch and the expected content need a path', () => {
    expect(cardChecks('health', { healthPath: '/healthz', healthWatch: true, healthMatch: 'ok' })).toEqual({});
    expect(cardChecks('health', { healthPath: ' ', healthWatch: true, healthMatch: 'ok' }))
        .toEqual({ healthWatch: { id: 'needsPath', params: {} }, healthMatch: { id: 'needsPath', params: {} } });
    expect(cardChecks('health', { healthPath: '', healthWatch: false, healthMatch: '' })).toEqual({});
    expect(cardChecks('triggers', { autoDeploy: false })).toEqual({});
});

test('the ranges under the number fields come from api/context fieldLimits (A13)', () => {
    const ctx = ctxOf(variant('running'), { fieldLimits: FIELD_LIMITS });
    expect(fieldRange(ctx, 'healthWatchInterval')).toEqual({ min: 10, max: 3600 });
    expect(fieldRange(ctx, 'drainSeconds')).toEqual({ min: 0, max: 30 });
    expect(fieldRange(ctx, 'history_limit', 'operations')).toEqual({ min: 1, max: 100 });
    // A field the context has no range for, or an older context: no range, nothing invented.
    expect(fieldRange(ctx, 'nothing')).toEqual({});
    expect(fieldRange(ctxOf(variant('running')), 'healthWatchInterval')).toEqual({});
    expect(fieldRange(null, 'healthWatchInterval')).toEqual({});
});

test('"Use the server default" (A12): a limit the domain does not set follows the default and is sent as the word "default"', () => {
    const a12 = variant('running', { app: { limitDefaults: { memoryMb: 512, cpuPercent: 0, tasks: 0 }, limitOverrides: { memoryMb: false, cpuPercent: true, tasks: false } } });
    const ctx = ctxOf(a12);
    const card = cardById('limits');
    expect([limitFollowsDefault(ctx, 'memoryMb'), limitFollowsDefault(ctx, 'cpuPercent')]).toEqual([true, false]);
    expect(cardValues(card, ctx)).toEqual({ memoryMb: LIMIT_DEFAULT, cpuPercent: 0, tasks: LIMIT_DEFAULT });
    expect(storedValues(ctx).memoryMb).toBe('default');
    // Removing the override of the CPU limit sends that limit only, as "default"; a number makes one.
    const base = cardValues(card, ctx);
    expect(cardRequests(card, ctx, { ...base, cpuPercent: 'default' }, { base, siteId: 1 }).map(request => request.body))
        .toEqual([{ site_id: 1, cpuPercent: 'default', apply: 'auto' }]);
    expect(cardRequests(card, ctx, { ...base, memoryMb: '512' }, { base, siteId: 1 }).map(request => request.body))
        .toEqual([{ site_id: 1, memoryMb: 512, apply: 'auto' }]);
    // Without A12 (an older server, or a customer: null) every limit is a number of its own.
    const plain = ctxOf(variant('running'));
    expect(cardValues(card, plain)).toEqual({ memoryMb: 0, cpuPercent: 0, tasks: 0 });
    expect(limitFollowsDefault(ctxOf(variant('running', { app: { limitDefaults: null, limitOverrides: null } })), 'memoryMb')).toBe(false);
});

test('a limit that only starts or stops following a default of the same value is no restart (A12: the server compares the values in effect)', () => {
    const set = variant('running', {
        app: { limits: { memoryMb: 512, cpuPercent: 0, tasks: 0 }, limitDefaults: { memoryMb: 512, cpuPercent: 100, tasks: 0 }, limitOverrides: { memoryMb: true, cpuPercent: true, tasks: false } },
    });
    const ctx = ctxOf(set);
    const card = cardById('limits');
    const base = cardValues(card, ctx);
    expect(base).toEqual({ memoryMb: 512, cpuPercent: 0, tasks: 'default' });
    const describe = describeApp(set.app, set.status, null, true);
    const say = values => {
        const save = cardSave(card, ctx, values, { base, describe, status: set.status });
        return [save.level, save.line.id, save.primary.id, save.primary.disabled];
    };
    // 512 of its own to the default of 512, and the default of 0 to 0 of its own: nothing in effect changes.
    expect(say({ ...base, memoryMb: 'default' })).toEqual(['none', 'none', 'save', null]);
    expect(say({ ...base, tasks: '0' })).toEqual(['none', 'none', 'save', null]);
    // A value that changes in effect restarts, also together with a quiet one.
    expect(say({ ...base, cpuPercent: 'default' })).toEqual(['restart', 'restart', 'restart', null]);
    expect(say({ ...base, memoryMb: '256' })).toEqual(['restart', 'restart', 'restart', null]);
    expect(quietFields(ctx, cardEdit(card, ctx, { ...base, memoryMb: 'default', cpuPercent: 'default' }, base))).toEqual(['memoryMb']);
    // The quiet change is still sent: it is what removes or makes the override.
    expect(cardRequests(card, ctx, { ...base, memoryMb: 'default' }, { base, siteId: 1 })[0].body).toEqual({ site_id: 1, memoryMb: 'default', apply: 'auto' });
    // Without A12 nothing is quiet.
    expect(quietFields(ctxOf(variant('running')), cardEdit(card, ctxOf(variant('running')), { memoryMb: '0', cpuPercent: 0, tasks: 0 }, null))).toEqual([]);
});

test('the isolation policy: path lists compared and sent as lists, the network as a word', () => {
    expect(policyPaths('tmp\n storage ,logs\n\n')).toEqual(['tmp', 'storage', 'logs']);
    expect(policyPaths(['a', ' b ', ''])).toEqual(['a', 'b']);
    expect(comparable('writable_paths', ['tmp', 'logs'])).toBe(comparable('writable_paths', 'tmp\nlogs\n'));
    expect(changedFields({ socket_paths: [] }, { socket_paths: '  ' }, ['socket_paths'])).toEqual([]);
    const card = cardById('isolation');
    const requests = saveRequests([{
        card,
        before: { enabled: false, network: 'shared', writable_paths: ['tmp'], socket_paths: [] },
        after: { enabled: true, network: 'offline', writable_paths: 'tmp\nlogs', socket_paths: '/run/mysqld/mysqld.sock' },
    }], { siteId: 4 });
    expect(requests).toEqual([{
        endpoint: 'app/isolation',
        body: { site_id: 4, options: { enabled: true, network: 'offline', writable_paths: ['tmp', 'logs'], socket_paths: ['/run/mysqld/mysqld.sock'] } },
        cards: ['isolation'],
    }]);
});

test('a field of a list in a drawer: its path, its change and its errors', () => {
    expect(namePath('workers[1][name]')).toEqual(['workers', '1', 'name']);
    const values = { workers: [{ name: 'a', command: 'x', enabled: true }], other: 1 };
    const next = setPath(values, 'workers[0][name]', 'b');
    expect(next).toEqual({ workers: [{ name: 'b', command: 'x', enabled: true }], other: 1 });
    // Nothing is changed in place.
    expect(values.workers[0].name).toBe('a');
    expect(next.other).toBe(1);
    expect(setPath({}, 'workers[1][enabled]', false)).toEqual({ workers: [undefined, { enabled: false }] });
    expect(setPath(values, 'other', 2).other).toBe(2);
    expect(baseName('workers[0][name]')).toBe('workers');
    expect(nestErrors({ 'workers[0][name]': { client: 'bad' }, workers: { e0: 'too many' }, healthPath: { e0: 'no' } }))
        .toEqual({ workers: { e0: 'too many', 0: { name: { client: 'bad' } } }, healthPath: { e0: 'no' } });
    // A server error of a row belongs to the list's field: under the field, cleared by a change of the row or of the list.
    const error = { fieldErrors: { 'workers[1][command]': ['Enter the command.'], startCmd: ['elsewhere'] } };
    const toForm = failure => {
        const out = {};
        Object.keys(failure.fieldErrors).forEach(name => {
            out[name] = { e0: failure.fieldErrors[name][0] };
        });
        return out;
    };
    expect(splitErrors(error, ['workers'], toForm)).toEqual({
        fields: { 'workers[1][command]': { e0: 'Enter the command.' } }, inForm: true, notice: { error: null, text: 'elsewhere' }, title: 'Common.fixErrors',
    });
    expect(splitErrors(error, ['workers'], toForm, ['workers']).fields).toEqual({});
    expect(splitErrors(error, ['workers'], toForm, ['workers[1][command]']).fields).toEqual({});
});

test('a response time in milliseconds, from one second on as a duration', () => {
    expect([milliseconds(12.4, 'en-US'), milliseconds(940, 'en-US'), milliseconds(1400, 'en-US'), milliseconds(null), milliseconds(-1)])
        .toEqual(['12 ms', '940 ms', '1.4 sec', null, null]);
});

test('the checks of the operations cards: the ranges of fieldLimits while the field shows, the endpoint of a webhook that is on (WP3.4)', () => {
    const ctx = { context: { fieldLimits: { operations: { history_limit: { min: 1, max: 200 }, min_free_mb: { min: 0, max: 1048576 },
        release_limit: { min: 2, max: 20 }, release_max_mb: { min: 1, max: 1048576 } } } } };
    const range = (min, max) => ({ id: 'range', params: { min, max } });
    expect(cardChecks('history', { history: true, history_limit: '20' }, ctx)).toEqual({});
    expect(cardChecks('history', { history: true, history_limit: '0' }, ctx)).toEqual({ history_limit: range(1, 200) });
    expect(cardChecks('history', { history: true, history_limit: '2x' }, ctx)).toEqual({ history_limit: range(1, 200) });
    // A field that does not show is not checked (its stored value is sent only when it changed).
    expect(cardChecks('history', { history: false, history_limit: '0' }, ctx)).toEqual({});
    expect(cardChecks('preflight', { diagnostics: false, min_free_mb: '' }, ctx)).toEqual({ min_free_mb: range(0, 1048576) });
    expect(cardChecks('releases', { releases: true, release_limit: '1', release_max_mb: '2048' }, ctx)).toEqual({ release_limit: range(2, 20) });
    expect(cardChecks('releases', { releases: false, release_limit: '1' }, ctx)).toEqual({});
    // Without the ranges (an older answer) the server checks alone.
    expect(cardChecks('history', { history: true, history_limit: '0' }, null)).toEqual({});
    expect(cardChecks('notifications', { notifications: true, notification_url: '  ' })).toEqual({ notification_url: { id: 'needsUrl', params: {} } });
    expect(cardChecks('notifications', { notifications: true, notification_url: 'https://example.com/hook' })).toEqual({});
    expect(cardChecks('notifications', { notifications: false, notification_url: '' })).toEqual({});
    expect(cardChecks('backup', { backup: true })).toEqual({});
});
