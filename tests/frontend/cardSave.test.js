// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { buildCtx, cardById } from '../../src/frontend/lib/cards';
import { cardChanges, cardEdit, cardRequests, cardSave, INSPECTED, KEEP, PRESET } from '../../src/frontend/lib/cardSave';
import { describeApp } from '../../src/frontend/lib/appStatus';
import { clone, demo, STATUS, variant } from './fixtures';

// The save engine of one card in a drawer (lib/cardSave.js, docs/UI-REDESIGN.md sections 3.1 and
// 7.7): the card's own changed fields, the proposals for the fields of other cards and which of
// them are sent, the effect, and the request. The rendered drawers are tests/frontend/simpleModeCards.test.js.

/** Go with defaults whose start command differs per listen mode (the example of section 5.6). */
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

const ctxOf = ({ config = {}, status = null, app = {}, key = 'running' } = {}) => {
    const base = variant(key, { status, app: { defaults: DEFAULTS, ...app, config: { buildCmd: 'go build -o bin/app .', startCmd: './bin/app --port $PORT', ...config } } });
    return buildCtx({ context: demo.admin.context, ...base });
};
const card = id => cardById(id);
const valuesOf = (id, ctx, patch = {}) => {
    const values = {};
    card(id).fields.forEach(field => {
        values[field] = field === 'env' ? ctx.env : (field === 'documentRoot' ? ctx.app.domain.documentRoot : ctx.config[field]);
    });
    return { ...values, ...patch };
};
const describeOf = ctx => describeApp(ctx.app, ctx.status, null, true, { runtimes: ctx.runtimes });

test('a live change of Web access sends its own field with apply "auto" and proposes nothing', () => {
    const ctx = ctxOf();
    const values = valuesOf('web', ctx, { staticPaths: '/assets\n/images' });
    const edit = cardEdit(card('web'), ctx, values);
    expect([edit.own, edit.proposals, edit.fields]).toEqual([['staticPaths'], [], ['staticPaths']]);
    const save = cardSave(card('web'), ctx, values, { describe: describeOf(ctx), status: ctx.status });
    expect([save.level, save.line, save.primary.id, save.primary.mode, save.secondary]).toEqual(['live', { id: 'live', intent: 'info' }, 'save', 'auto', null]);
    expect(cardRequests(card('web'), ctx, values, { siteId: 1 })).toEqual([
        { endpoint: 'app/save', body: { site_id: 1, staticPaths: ['/assets', '/images'], apply: 'auto' }, cards: ['web'] },
    ]);
});

test('switching Web access to a Unix socket proposes the start command of the socket; kept, it is not sent', () => {
    const ctx = ctxOf();
    const values = valuesOf('web', ctx, { listen: 'unix' });
    const edit = cardEdit(card('web'), ctx, values);
    expect(edit.proposals).toEqual([
        { field: 'startCmd', owner: 'commands', kind: 'optional', from: './bin/app --port $PORT', to: './bin/app --socket $RUNWAY_SOCKET', reason: 'defaultCommand', keep: false },
    ]);
    expect(edit.fields).toEqual(['listen', 'startCmd']);
    const save = cardSave(card('web'), ctx, values, { describe: describeOf(ctx), status: ctx.status });
    // A changed listen mode never switches without an interruption; it may not wait.
    expect([save.level, save.line.id, save.primary.id, save.secondary]).toEqual(['restart', 'restart', 'restart', null]);
    expect(cardRequests(card('web'), ctx, values, { siteId: 1 })[0].body)
        .toEqual({ site_id: 1, listen: 'unix', startCmd: './bin/app --socket $RUNWAY_SOCKET', apply: 'auto' });
    const kept = { ...values, [KEEP]: ['startCmd'] };
    expect(cardEdit(card('web'), ctx, kept).proposals[0].keep).toBe(true);
    expect(cardRequests(card('web'), ctx, kept, { siteId: 1 })[0].body).toEqual({ site_id: 1, listen: 'unix', apply: 'auto' });
});

test('a runtime without a Unix socket requires TCP; kept commands are sent with their current value', () => {
    const ctx = ctxOf({ config: { listen: 'unix', toolchain: '', startCmd: './bin/app --socket $RUNWAY_SOCKET' } });
    const values = valuesOf('source', ctx, { runtime: 'php', toolchain: '' });
    const edit = cardEdit(card('source'), ctx, values);
    expect(edit.proposals.map(item => [item.field, item.kind, item.to])).toEqual([
        ['listen', 'required', 'tcp'],
        ['buildCmd', 'optional', 'composer install'],
        ['startCmd', 'optional', 'php -S 127.0.0.1:$PORT -t public'],
    ]);
    expect(cardRequests(card('source'), ctx, values, { siteId: 1 })[0].body).toEqual({
        site_id: 1, runtime: 'php', listen: 'tcp', buildCmd: 'composer install', startCmd: 'php -S 127.0.0.1:$PORT -t public', apply: 'auto',
    });
    // A required proposal cannot be kept; kept commands go with the request, or the server would follow the runtime.
    const kept = { ...values, [KEEP]: ['listen', 'buildCmd', 'startCmd'] };
    expect(cardEdit(card('source'), ctx, kept).proposals.map(item => item.keep)).toEqual([false, true, true]);
    expect(cardRequests(card('source'), ctx, kept, { siteId: 1 })[0].body).toEqual({
        site_id: 1, runtime: 'php', listen: 'tcp', buildCmd: 'go build -o bin/app .', startCmd: './bin/app --socket $RUNWAY_SOCKET', apply: 'auto',
    });
    // A changed runtime is a build.
    expect(cardSave(card('source'), ctx, values, { describe: describeOf(ctx), status: ctx.status }).level).toBe('build');
});

test('a customised command is never proposed for replacement', () => {
    const ctx = ctxOf({ config: { startCmd: './bin/app --port $PORT --verbose' } });
    const edit = cardEdit(card('web'), ctx, valuesOf('web', ctx, { listen: 'unix' }));
    expect(edit.proposals).toEqual([]);
});

test('a framework preset proposes static paths and the health check path, not the health check path for a worker', () => {
    const ctx = ctxOf();
    const values = valuesOf('commands', ctx, { buildCmd: 'go build -o app .', startCmd: './app', [PRESET]: 'fiber' });
    const edit = cardEdit(card('commands'), ctx, values, { ...valuesOf('commands', ctx), [PRESET]: '' });
    expect(edit.proposals.map(item => [item.field, item.owner, item.to])).toEqual([['staticPaths', 'web', ['/static']], ['healthPath', 'health', '/healthz']]);
    expect(cardRequests(card('commands'), ctx, values, { siteId: 1, base: { ...valuesOf('commands', ctx), [PRESET]: '' } })[0].body).toEqual({
        site_id: 1, buildCmd: 'go build -o app .', startCmd: './app', staticPaths: ['/static'], healthPath: '/healthz', apply: 'auto',
    });
    // Kept: only the commands go.
    const kept = { ...values, [KEEP]: ['staticPaths', 'healthPath'] };
    expect(cardRequests(card('commands'), ctx, kept, { siteId: 1, base: { ...valuesOf('commands', ctx), [PRESET]: '' } })[0].body)
        .toEqual({ site_id: 1, buildCmd: 'go build -o app .', startCmd: './app', apply: 'auto' });
    const worker = ctxOf({ config: { mode: 'worker', listen: 'none' } });
    expect(cardEdit(card('commands'), worker, valuesOf('commands', worker, { [PRESET]: 'fiber' }), { ...valuesOf('commands', worker), [PRESET]: '' })
        .proposals.map(item => item.field)).toEqual(['staticPaths']);
    // A preset that only proposes still makes the drawer dirty; after the save (the baseline holds it) nothing is left.
    const same = valuesOf('commands', ctx, { [PRESET]: 'fiber' });
    expect(cardChanges(card('commands'), ctx)({ ...valuesOf('commands', ctx), [PRESET]: '' }, same)).toEqual(['staticPaths', 'healthPath']);
    expect(cardChanges(card('commands'), ctx)(same, same)).toEqual([]);
});

test('Web access: a background worker proposes the commands of the new mode; the typed folder of Code and runtime its own defaults', () => {
    const ctx = ctxOf({ config: { startCmd: '' } });
    const edit = cardEdit(card('web'), ctx, valuesOf('web', ctx, { mode: 'worker', listen: 'none' }));
    expect(edit.proposals.map(item => [item.field, item.to])).toEqual([['startCmd', './bin/app --port $PORT']]);
    // An inspected folder (A5) brings its own defaults; a folder nobody inspected proposes nothing.
    const typed = valuesOf('source', ctx, { appRoot: 'apps/other' });
    expect(cardEdit(card('source'), ctx, typed).proposals).toEqual([]);
    const inspected = { ...typed, [INSPECTED]: { appRoot: 'apps/other', defaults: { go: { build_cmd: 'make', start_cmd: './other', listen: 'tcp', variants: {} } } } };
    expect(cardEdit(card('source'), ctx, inspected).proposals.map(item => [item.field, item.to])).toEqual([['buildCmd', 'make'], ['startCmd', './other']]);
});

test('variables: a restart that may wait; variables that could not be read are never a change', () => {
    const running = ctxOf();
    const values = valuesOf('env', running, { env: 'A=1' });
    const save = cardSave(card('env'), running, values, { describe: describeOf(running), status: running.status });
    expect([save.level, save.line, save.primary.id, save.secondary, save.notes]).toEqual(['restart', { id: 'restart', intent: 'warning' }, 'restart', { id: 'deferRestart', mode: 'defer', disabled: null }, ['defer']]);
    expect(cardRequests(card('env'), running, values, { siteId: 1, mode: 'defer' })[0].body).toEqual({ site_id: 1, env: 'A=1', apply: 'defer' });
    // Zero-downtime that can switch: without downtime.
    const switching = ctxOf({ status: STATUS.switchable });
    expect(cardSave(card('env'), switching, valuesOf('env', switching, { env: 'A=1' }), { describe: describeOf(switching), status: switching.status }).line.id).toBe('restartZd');
    const unknown = ctxOf({ app: { env: null } });
    expect(unknown.env).toBe(null);
    expect(cardEdit(card('env'), unknown, { env: '' }).fields).toEqual([]);
    expect(cardRequests(card('env'), unknown, { env: '' }, { siteId: 1 })).toEqual([]);
});

test('the document root alone is Plesk\'s own path: no apply; with other fields one request with "auto"', () => {
    const ctx = ctxOf();
    expect(cardRequests(card('web'), ctx, valuesOf('web', ctx, { documentRoot: 'apps/x/public' }), { siteId: 1 })[0].body).toEqual({ site_id: 1, documentRoot: 'apps/x/public' });
    expect(cardRequests(card('web'), ctx, valuesOf('web', ctx, { documentRoot: 'apps/x/public', proxyTimeout: '60' }), { siteId: 1 })[0].body)
        .toEqual({ site_id: 1, documentRoot: 'apps/x/public', proxyTimeout: 60, apply: 'auto' });
});

test('while a deployment runs: a live save is queued, a restart waits with its reason', () => {
    const ctx = ctxOf({ status: STATUS.deploying });
    const live = cardSave(card('web'), ctx, valuesOf('web', ctx, { proxyTimeout: '60' }), { describe: describeOf(ctx), status: ctx.status });
    expect([live.primary.id, live.primary.mode, live.notes]).toEqual(['queue', 'queue', ['deployRunning']]);
    const restart = cardSave(card('env'), ctx, valuesOf('env', ctx, { env: 'A=1' }), { describe: describeOf(ctx), status: ctx.status });
    expect([restart.line.id, restart.primary.disabled, restart.secondary]).toEqual(['deployRunning', 'deployRunning', null]);
    // Another action of the application in flight: the save waits for it.
    const busy = cardSave(card('web'), ctxOf(), valuesOf('web', ctxOf(), { proxyTimeout: '60' }), { describe: describeOf(ctxOf()), status: ctxOf().status, busy: true });
    expect(busy.primary.disabled).toBe('busy');
    // The server policy that rides along.
    const drift = ctxOf({ app: { policyDrift: true } });
    expect(cardSave(card('web'), drift, valuesOf('web', drift, { proxyTimeout: '60' }), { describe: describeOf(drift), status: drift.status }).notes).toEqual(['policy']);
    expect(clone(STATUS.deploying).deploy.state).toBe('running');
});
