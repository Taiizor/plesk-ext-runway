// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, mock, test } from 'bun:test';
import { answers, clone, demo, STATUS, variant } from './fixtures/index.js';
import { sdkMock } from './sdk-mock';

// The page-level form of the console's Settings tab and its save bar (WP5.2, docs/UI-REDESIGN.md sections
// 6.2, 6.3 and 7.7): the sections, the linked fields applied directly, the effect of all dirty cards, the
// requests (one per endpoint, operations first), the review, "Find a setting" and the rule of the bar.
mock.module('@plesk/plesk-ext-sdk', () => sdkMock());
const { buildCtx, describeApp } = await import('../../src/frontend/lib/actions').then(async actions => ({
    ...actions, ...(await import('../../src/frontend/lib/cards')), ...(await import('../../src/frontend/lib/appStatus')),
}));
const {
    barCards, consoleChange, consoleChanges, consoleInitial, consoleSections, dirtySections, findSettings, followConsole, resolveSection, FOLLOWED,
} = await import('../../src/frontend/lib/consoleForm');
const { consoleRequests, consoleSave, reviewRows } = await import('../../src/frontend/lib/consoleSave');
const { barStatic } = await import('../../src/frontend/ui/SaveBar');
const { errorEntries, findEntries } = await import('../../src/frontend/app/console/settingsParts');
const { PRESET } = await import('../../src/frontend/lib/cardSave');

/** Go with a start command per listen mode, and PHP without a Unix socket (as the drawers' tests). */
const DEFAULTS = {
    go: {
        build_cmd: 'go build -o bin/app .', start_cmd: './bin/app', listen: 'tcp', unix_supported: true,
        variants: {
            'tcp|': { build_cmd: 'go build -o bin/app .', start_cmd: './bin/app', unix_supported: true },
            'unix|': { build_cmd: 'go build -o bin/app .', start_cmd: './bin/app --socket $RUNWAY_SOCKET', unix_supported: true },
        },
    },
    php: { build_cmd: 'composer install', start_cmd: 'php -S 127.0.0.1:$PORT -t public', listen: 'tcp', unix_supported: false },
};
const runtimes = demo.admin.context.runtimes;
const setOf = (set, role = 'admin', patch = null) => {
    const app = clone(set.app);
    app.defaults = DEFAULTS;
    if (patch) {
        patch(app, set);
    }
    const ctx = buildCtx({ context: demo[role].context, app, status: set.status, operations: set.operations, schedules: set.schedules, isolation: set.isolation });
    const sections = consoleSections(ctx);
    const cards = barCards(ctx, sections);
    const base = consoleInitial(ctx, cards);
    const describe = describeApp(app, set.status, null, role === 'admin', { runtimes });
    return { ctx, sections, cards, base, describe, status: set.status };
};
const edit = (s, changes) => Object.keys(changes).reduce((values, name) => consoleChange(s.ctx, values, name, changes[name]), s.base);

test('the sections of the Settings tab follow the registry: hidden cards and their sections go, a customer has the managed card', () => {
    const admin = setOf(answers('running'));
    expect(admin.sections.map(section => `${section.id}:${section.cards.join('/')}`)).toEqual([
        'source:source', 'commands:commands', 'env:env', 'web:web', 'health:health', 'deployments:triggers/zerodowntime/history/preflight/releases',
        'processes:processes', 'notifications:notifications', 'backup:backup', 'limits:limits', 'isolation:isolation', 'danger:danger',
    ]);
    // The bar saves every card but the isolation policy (its own button) and the scheduled tasks (the Tasks tab).
    expect(admin.cards.map(card => card.id)).toEqual(['source', 'commands', 'env', 'web', 'health', 'triggers', 'zerodowntime', 'history', 'preflight',
        'releases', 'processes', 'notifications', 'backup', 'limits', 'danger']);
    const customer = setOf(answers('running', 'customer'), 'customer');
    expect(customer.sections.filter(section => section.id === 'limits').map(section => section.cards)).toEqual([['managed']]);
    expect(customer.sections.some(section => section.id === 'isolation')).toBe(false);
    // A background worker has no health check.
    expect(setOf(answers('failed')).sections.some(section => section.id === 'health')).toBe(false);
    // A domain without an application: the manual form's essential sections only.
    expect(setOf(answers('notSetUp')).sections.map(section => section.id)).toEqual(['source', 'commands', 'env', 'web']);
});

test('the section of the address: a section id, or a card whose section is opened with its part named', () => {
    const { sections } = setOf(answers('running'));
    expect(resolveSection('env', sections)).toEqual({ section: 'env', card: 'env' });
    expect(resolveSection('history', sections)).toEqual({ section: 'deployments', card: 'history' });
    expect(resolveSection('deployments', sections)).toEqual({ section: 'deployments', card: null });
    expect(resolveSection('nope', sections)).toEqual({ section: 'source', card: null });
    expect(resolveSection(null, [])).toEqual({ section: null, card: null });
});

test('a change applies the linked fields directly: the other section becomes dirty and its fields are marked', () => {
    const s = setOf(answers('running'));
    // Another runtime: the default commands follow (they were the defaults of Go).
    const php = edit(s, { runtime: 'php' });
    expect([php.buildCmd, php.startCmd, php[FOLLOWED]]).toEqual(['composer install', 'php -S 127.0.0.1:$PORT -t public', { buildCmd: true, startCmd: true }]);
    expect(dirtySections(s.sections, s.cards, s.base, php)).toEqual(['source', 'commands']);
    // The listen mode: the start command of the Unix socket's variant; a command the user typed is his.
    const unix = edit(s, { listen: 'unix' });
    expect([unix.startCmd, dirtySections(s.sections, s.cards, s.base, unix)]).toEqual(['./bin/app --socket $RUNWAY_SOCKET', ['commands', 'web']]);
    const typed = edit(s, { startCmd: './bin/app --mine', listen: 'unix' });
    expect([typed.startCmd, typed[FOLLOWED]]).toEqual(['./bin/app --mine', {}]);
    // Typing in a followed field takes its mark away.
    expect(consoleChange(s.ctx, php, 'startCmd', 'php artisan serve')[FOLLOWED]).toEqual({ buildCmd: true });
    // A framework preset of the commands proposes the static paths and the health check path of the other sections.
    const preset = edit(s, { [PRESET]: 'gin' });
    const go = Object.keys(preset[FOLLOWED]);
    expect(go.every(field => ['staticPaths', 'healthPath'].indexOf(field) !== -1)).toBe(true);
});

test('new server values: a clean form follows them, a dirty one keeps only what the user changed on top', () => {
    const s = setOf(answers('running'));
    const changed = consoleChanges(s.cards);
    const later = { ...s.base, history_limit: 30, healthPath: '/ready' };
    expect(followConsole({ seen: s.base, base: s.base, values: s.base }, later, changed).values).toEqual(later);
    const mine = edit(s, { startCmd: './bin/app --x' });
    const next = followConsole({ seen: s.base, base: s.base, values: mine }, later, changed);
    expect([next.base, next.values.startCmd, next.values.history_limit, next.values.healthPath]).toEqual([later, './bin/app --x', 30, '/ready']);
});

test('the bar: the effect of all dirty cards, its buttons, and the requests at most one per endpoint, operations first', () => {
    const s = setOf(answers('running'));
    const values = edit(s, { startCmd: './bin/app --x', env: 'FOO=bar', history_limit: '21', notification_url: 'https://example.test/hook' });
    const save = consoleSave(s.ctx, s.cards, s.base, values, { describe: s.describe, status: s.status });
    expect([save.level, save.line.id, save.primary.id, save.secondary && save.secondary.id, save.notes]).toEqual(['restart', 'restart', 'restart', 'deferRestart', ['defer']]);
    expect(consoleRequests(s.ctx, s.cards, s.base, values, { siteId: '1' })).toEqual([
        { endpoint: 'app/operations', body: { site_id: '1', action: 'save', options: { history_limit: 21, notification_url: 'https://example.test/hook' } }, cards: ['history', 'notifications'] },
        { endpoint: 'app/save', body: { site_id: '1', startCmd: './bin/app --x', env: 'FOO=bar', apply: 'auto' }, cards: ['commands', 'env'] },
    ]);
    expect(consoleRequests(s.ctx, s.cards, s.base, values, { siteId: '1', mode: 'defer' })[1].body.apply).toBe('defer');
    // The operations alone do not touch the process.
    const ops = consoleSave(s.ctx, s.cards, s.base, edit(s, { history_limit: '21' }), { describe: s.describe, status: s.status });
    expect([ops.level, ops.line.id, ops.primary.id, ops.primary.mode]).toEqual(['none', 'none', 'save', 'send']);
    // A build command with a changed process list offers no second button (the list cannot wait).
    const mixed = consoleSave(s.ctx, s.cards, s.base, edit(s, { buildCmd: 'go build -o bin/x .', workers: [] }), { describe: s.describe, status: s.status });
    expect([mixed.level, mixed.secondary]).toEqual(['build', null]);
    // Nothing changed: no bar.
    expect(consoleSave(s.ctx, s.cards, s.base, s.base, {}).dirty).toBe(false);
});

test('the bar: "Disable application" behind its question, a quiet limit, and a running deployment that makes the save wait', () => {
    const s = setOf(answers('running'));
    const disable = consoleSave(s.ctx, s.cards, s.base, edit(s, { enabled: false }), { describe: s.describe, status: s.status });
    expect([disable.line.id, disable.line.intent, disable.primary.id, disable.primary.confirm, disable.secondary]).toEqual(['disable', 'warning', 'disable', 'disable', null]);
    // A limit whose value in effect stays (A12): a change of the save, not of its effect.
    const quiet = setOf(answers('running'), 'admin', app => {
        app.limitDefaults = { memoryMb: 512, cpuPercent: 0, tasks: 0 };
        app.limitOverrides = { memoryMb: true, cpuPercent: false, tasks: false };
        app.limits = { ...app.limits, memoryMb: 512 };
    });
    const follows = consoleSave(quiet.ctx, quiet.cards, quiet.base, edit(quiet, { memoryMb: 'default' }), { describe: quiet.describe, status: quiet.status });
    expect([follows.level, follows.line.id, follows.primary.id, follows.primary.disabled]).toEqual(['none', 'none', 'save', null]);
    // While a deployment runs a live save waits too (the bar has no queue), and a restart waits with the job's sentence.
    const deploying = setOf(variant('running', { status: STATUS.deploying }));
    const live = consoleSave(deploying.ctx, deploying.cards, deploying.base, edit(deploying, { healthPath: '/ready' }), { describe: deploying.describe, status: deploying.status });
    expect([live.level, live.primary.id, live.primary.disabled, live.notes]).toEqual(['live', 'save', 'deployRunning', []]);
    const restart = consoleSave(deploying.ctx, deploying.cards, deploying.base, edit(deploying, { startCmd: './x' }), { describe: deploying.describe, status: deploying.status });
    expect([restart.line.id, restart.primary.disabled]).toEqual(['deployRunning', 'deployRunning']);
});

test('the manual form of a domain without an application: "Save and deploy" sends the essentials and enables it', () => {
    const s = setOf(answers('notSetUp'), 'admin', app => {
        app.config.toolchain = '';
        app.toolchains = { ...(app.toolchains || {}), go: [{ id: '1.27.4', label: 'Go 1.27.4' }] };
    });
    // It starts on an installed toolchain of the runtime, as the wizard does.
    expect([s.base.runtime, s.base.toolchain]).toEqual(['go', '1.27.4']);
    const save = consoleSave(s.ctx, s.cards, s.base, s.base, { describe: s.describe, status: s.status, manual: true });
    expect([save.dirty, save.line.id, save.primary.id, save.primary.disabled]).toEqual([true, 'buildDown', 'deploy', null]);
    const [request] = consoleRequests(s.ctx, s.cards, s.base, edit(s, { startCmd: './bin/app --port $PORT' }), { siteId: '7', manual: true });
    expect(request.endpoint).toBe('app/save');
    expect(request.body).toEqual({
        site_id: '7', startCmd: './bin/app --port $PORT', apply: 'auto', enabled: true, runtime: s.base.runtime, toolchain: s.base.toolchain, appRoot: s.base.appRoot,
        mode: s.base.mode, listen: s.base.listen, mountPath: s.base.mountPath, buildCmd: s.base.buildCmd,
    });
});

test('the review lists field by field what changes, the variables one by one and never their values', () => {
    const s = setOf(answers('running'), 'admin', app => {
        app.env = 'KEEP=1\nSECRET=old';
    });
    const values = edit(s, { runtime: 'php', env: 'KEEP=1\nSECRET=new\nADDED=x' });
    const rows = reviewRows(s.sections, s.cards, s.base, values);
    expect(rows.map(row => [row.section, row.field, row.name, row.along, row.secret])).toEqual([
        ['source', 'runtime', null, false, false],
        ['commands', 'buildCmd', null, true, false],
        ['commands', 'startCmd', null, true, false],
        ['env', 'env', 'SECRET', false, true],
        ['env', 'env', 'ADDED', false, true],
    ]);
    expect(rows.filter(row => row.name === 'ADDED').map(row => [row.before, row.after])).toEqual([[null, 'x']]);
});

test('"Find a setting" searches the labels of every field, case and accents ignored, and the errors land in their sections', () => {
    const s = setOf(answers('running'));
    const entries = findEntries(s.sections, key => key);
    const found = findSettings(entries, 'documentroot');
    expect(found.map(entry => [entry.section, entry.field])).toEqual([['web', 'documentRoot']]);
    expect(findSettings(entries, '  ')).toEqual([]);
    expect(findSettings([{ key: 'a', text: 'Sağlık denetimi' }], 'SAGLIK').length).toBe(1);
    // The danger zone's "Remove" is found too.
    expect(findSettings(entries, 'removeTitle').map(entry => entry.field)).toEqual(['remove']);
    const errors = errorEntries(s.sections, s.cards, { 'workers[0][name]': { e0: 'Invalid name.' }, mountPath: { e0: 'Bad path.' }, nope: { e0: 'x' } }, { healthPath: { client: 'Needs a path.' } });
    expect(errors.map(entry => [entry.section, entry.field, entry.messages])).toEqual([
        ['web', 'mountPath', ['Bad path.']], ['health', 'healthPath', ['Needs a path.']], ['processes', 'workers', ['Invalid name.']],
    ]);
});

test('the save bar sticks to the window, and turns static in a low window or where it would take more than a quarter of it', () => {
    // 1440x900: a bar of 120 px sticks.
    expect(barStatic({ viewport: 900, bar: 120 })).toBe(false);
    // 200 % zoom on a laptop, 640x360 CSS pixels: lower than 480 px.
    expect(barStatic({ viewport: 360, bar: 80 })).toBe(true);
    // A bar of more than a quarter of the window; it sticks again only some pixels under the quarter.
    expect(barStatic({ viewport: 600, bar: 160 })).toBe(true);
    expect(barStatic({ viewport: 600, bar: 146, flat: true })).toBe(true);
    expect(barStatic({ viewport: 600, bar: 140, flat: true })).toBe(false);
    expect(barStatic({ viewport: 0, bar: 500 })).toBe(false);
});
