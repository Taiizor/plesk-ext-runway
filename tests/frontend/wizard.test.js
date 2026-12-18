// Copyright 2026 Taiizor. Licensed under the MIT License.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import {
    MAX_APP_ROOT, MAX_BUILD_CMD, MAX_START_CMD, RESERVED_PATHS, RE_APP_ROOT, RE_URL_PREFIX, SOURCES, STEPS, answersChanged, changeValues, detection,
    domainOptions, draftOf, errorSteps, initialValues, isReservedPath, openingStep, parseDraft, preflight, preselectRuntime,
    reachableSteps, restoreDraft, runtimeCards, runtimeChoice, stepOfField, stepPlace, validVersion, validate, wizardModel, wizardRequests, wizardTarget,
} from '../../src/frontend/lib/wizard';
import * as wizardModule from '../../src/frontend/lib/wizard';
import * as wizardChecksModule from '../../src/frontend/lib/wizardChecks';
import * as wizardRuntimesModule from '../../src/frontend/lib/wizardRuntimes';
import * as wizardValuesModule from '../../src/frontend/lib/wizardValues';
import { ZIG, answers, clone, demo, withZig } from './fixtures';

// The model of the "Add application" wizard (docs/UI-REDESIGN.md section 4): every runtime of the
// captured answers and an invented one, the preflight cases, the validation and the requests.

const context = demo.admin.context;
const fresh = () => answers('notSetUp').app;
const keys = cards => cards.map(card => card.key);
const card = (cards, key) => cards.filter(item => item.key === key)[0];

test('one option per runtime of api/context, from the metadata alone', () => {
    const cards = runtimeCards(context, fresh());
    expect(keys(cards).sort()).toEqual(context.runtimes.map(meta => meta.key).sort());
    context.runtimes.forEach(meta => {
        const option = card(cards, meta.key);
        const installed = fresh().toolchains[meta.key];
        const ready = meta.toolchain === 'none' || installed.length > 0;
        // Ready when a version is installed or the runtime needs none; otherwise the reason by kind.
        expect([meta.key, option.ready, option.status]).toEqual([meta.key, ready, ready ? 'ready' : (meta.toolchain === 'detected' ? 'noVersion' : 'notInstalled')]);
        expect([meta.key, option.label, option.kind, option.supportsBuild, option.docsUrl]).toEqual([meta.key, meta.label, meta.toolchain, meta.supports_build !== false, meta.docs_url]);
        expect([meta.key, option.versions.map(item => item.id)]).toEqual([meta.key, installed.map(item => String(item.id))]);
        expect([meta.key, option.available, option.reason]).toEqual([meta.key, ready, ready ? null : option.status]);
        // An administrator installs a managed runtime in place; a detected one shows how to add it.
        expect([meta.key, option.canInstall]).toEqual([meta.key, !ready && meta.toolchain === 'managed']);
        expect([meta.key, option.installHelpKey]).toEqual([meta.key, !ready && meta.toolchain === 'detected' ? meta.install_help_key : '']);
    });
    // The demo server: Go and PHP have a version, the prebuilt binary needs none.
    expect(keys(cards.filter(item => item.ready)).sort()).toEqual(['binary', 'go', 'php']);
    expect(card(cards, 'ruby')).toMatchObject({ status: 'noVersion', canInstall: false, available: false });
    expect(card(cards, 'rust')).toMatchObject({ status: 'notInstalled', canInstall: true, available: false });
    // The order of the metadata while nothing is detected.
    expect(keys(cards)).toEqual(context.runtimes.map(meta => meta.key));
    expect(runtimeCards(null, null)).toEqual([]);
});

test('detected runtimes come first, with their facts as untranslated chips', () => {
    // The Go demo project, read as the folder of a domain that is not set up yet.
    const app = fresh();
    app.inspect = clone(answers('running').app.inspect);
    const cards = runtimeCards(context, app);
    expect(cards[0]).toMatchObject({ key: 'go', detected: true, ready: true });
    expect(cards[0].facts).toEqual(['go: 1.22', 'has_main', 'module: example.com/go-hello']);
    expect(keys(cards).slice(1)).toEqual(context.runtimes.map(meta => meta.key).filter(key => key !== 'go'));
    expect(detection(app.inspect, context.runtimes)).toEqual([{ key: 'go', facts: ['go: 1.22', 'has_main', 'module: example.com/go-hello'] }]);
    // Detected but not ready (Ruby without a version on the server) does not jump the queue;
    // detected and ready (PHP) does, after Go, which the metadata lists first.
    app.inspect.ruby = { gemfile: true };
    app.inspect.php = { composer: true, packages: ['laravel/framework', 'laravel/octane'] };
    const both = runtimeCards(context, app);
    expect(keys(both)).toEqual(['go', 'php', ...context.runtimes.map(meta => meta.key).filter(key => key !== 'go' && key !== 'php')]);
    expect(card(both, 'ruby')).toMatchObject({ detected: true, available: false, facts: ['gemfile'] });
    expect(card(both, 'php').facts).toEqual(['composer', 'packages: laravel/framework, laravel/octane']);
    expect(detection(null, context.runtimes)).toEqual([]);
    expect(detection({ detected: ['php'] }, context.runtimes)).toEqual([{ key: 'php', facts: [] }]);
});

test('the preselection of the Runtime step', () => {
    const app = fresh();
    // Nothing detected: the first ready runtime.
    expect(preselectRuntime(runtimeCards(context, app))).toBe('go');
    // Detected, ready and allowed wins.
    app.inspect = { ...app.inspect, exists: true, php: { composer: true } };
    expect(preselectRuntime(runtimeCards(context, app))).toBe('php');
    // The binary source: the first ready runtime that does not build.
    expect(preselectRuntime(runtimeCards(context, app), 'binary')).toBe('binary');
    expect(preselectRuntime([], 'own')).toBe('');
    expect(preselectRuntime(null)).toBe('');
    const none = fresh();
    Object.keys(none.toolchains).forEach(key => {
        none.toolchains[key] = [];
    });
    // Without any toolchain only the prebuilt binary is left.
    expect(preselectRuntime(runtimeCards(context, none))).toBe('binary');
});

test('an invented runtime gets its option, readiness, commands, socket option and plan state', () => {
    const { context: zigContext, app } = withZig('notSetUp', { detected: true });
    const cards = runtimeCards(zigContext, app);
    // Detected and ready: first, and preselected.
    expect(cards[0]).toEqual({
        key: 'zig', label: 'Zig', hint: ZIG.hint, hintKey: 'Runtime.zig.hint', docsUrl: ZIG.docs_url, kind: 'managed', supportsBuild: true, detected: true,
        facts: ['name: hello', 'build_zig'], versions: [{ id: '0.14.1', label: 'Zig 0.14.1' }], ready: true, allowed: true, status: 'ready', available: true,
        reason: null, canInstall: false, installHelp: '', installHelpKey: '', unix: true,
    });
    const values = initialValues(zigContext, app);
    expect(values).toMatchObject({ runtime: 'zig', toolchain: '0.14.1', listen: 'unix', buildCmd: 'zig build -Doptimize=ReleaseSafe', startCmd: './zig-out/bin/app --socket $RUNWAY_SOCKET' });
    // Its default commands follow the listen mode, and it has no presets and needs none.
    const tcp = changeValues(zigContext, app, values, 'listen', 'tcp');
    expect(tcp.startCmd).toBe('./zig-out/bin/app --port $PORT');
    expect(runtimeChoice(zigContext, app, values)).toMatchObject({ supportsBuild: true, unix: true, defaultListen: 'unix', presets: [], kind: 'managed' });
    expect(wizardModel(zigContext, app, values).canContinue.runtime).toEqual({ ok: true, reason: null });
    expect(wizardRequests(values)[0].body).toMatchObject({ runtime: 'zig', toolchain: '0.14.1', listen: 'unix' });
    // Not installed: an administrator gets "Install".
    const missing = withZig('notSetUp', { installed: [] });
    expect(card(runtimeCards(missing.context, missing.app), 'zig')).toMatchObject({ status: 'notInstalled', available: false, canInstall: true });
    // A customer: "Ask your administrator"; and outside the plan: "Not in your plan".
    const customer = withZig('notSetUp', { installed: [], role: 'customer' });
    expect(card(runtimeCards(customer.context, customer.app), 'zig')).toMatchObject({ status: 'notInstalled', available: false, canInstall: false });
    const planned = withZig('notSetUp', { role: 'customer' });
    planned.app.planPolicy = { allowedRuntimes: ['go', 'php'] };
    expect(card(runtimeCards(planned.context, planned.app), 'zig')).toMatchObject({ status: 'notInPlan', available: false, reason: 'notInPlan', allowed: false, canInstall: false });
    planned.app.planPolicy = { allowedRuntimes: ['zig'] };
    expect(card(runtimeCards(planned.context, planned.app), 'zig')).toMatchObject({ status: 'ready', available: true });
    expect(validVersion(ZIG, '0.14.1')).toBe(true);
    expect(validVersion(ZIG, '1.0')).toBe(false);
});

test('plan policy: runtimes outside a customer\'s plan are unavailable with the reason', () => {
    const app = answers('notSetUp', 'customer').app;
    // No restriction in the demo data.
    expect(app.planPolicy).toBe(null);
    expect(keys(runtimeCards(demo.customer.context, app).filter(item => item.available)).sort()).toEqual(['binary', 'go', 'php']);
    app.planPolicy = { allowedRuntimes: ['php'] };
    const cards = runtimeCards(demo.customer.context, app);
    expect(card(cards, 'go')).toMatchObject({ status: 'notInPlan', available: false, allowed: false });
    expect(card(cards, 'binary')).toMatchObject({ status: 'notInPlan', available: false });
    expect(card(cards, 'php')).toMatchObject({ status: 'ready', available: true });
    // Not installed and not in the plan: the plan is the reason; a customer never gets "Install".
    expect(card(cards, 'rust')).toMatchObject({ status: 'notInPlan', canInstall: false });
    expect(preselectRuntime(cards)).toBe('php');
    // The administrator is never restricted by a plan.
    const admin = fresh();
    admin.planPolicy = { allowedRuntimes: [] };
    expect(card(runtimeCards(context, admin), 'go').allowed).toBe(true);
});

test('preflight: what would otherwise fail at the last step', () => {
    expect(preflight(context, fresh())).toEqual({ configured: false, limitReached: false, limit: null, noRuntime: false, binaryOnly: false });
    // The domain already has an application: its page opens instead.
    expect(preflight(context, answers('running').app).configured).toBe(true);
    // The subscription has reached its application limit.
    const limited = fresh();
    limited.appLimit = { max: 2, used: 2 };
    expect(preflight(context, limited)).toMatchObject({ limitReached: true, limit: 2 });
    limited.appLimit = { max: 2, used: 1 };
    expect(preflight(context, limited).limitReached).toBe(false);
    limited.appLimit = { max: 0, used: 0 };
    expect(preflight(context, limited)).toMatchObject({ limitReached: true, limit: 0 });
    // The Review step then offers only "Save without starting".
    limited.appLimit = { max: 1, used: 1 };
    expect(wizardModel(context, limited, initialValues(context, limited)).review).toEqual({ effect: 'save', actions: ['save'] });
    // No runtime is ready and allowed: the prebuilt binary stays available when the plan allows it.
    const none = fresh();
    Object.keys(none.toolchains).forEach(key => {
        none.toolchains[key] = [];
    });
    expect(preflight(context, none)).toMatchObject({ noRuntime: true, binaryOnly: true });
    const customer = answers('notSetUp', 'customer').app;
    customer.planPolicy = { allowedRuntimes: ['rust'] };
    expect(preflight(demo.customer.context, customer)).toMatchObject({ noRuntime: true, binaryOnly: false });
    expect(preflight(null, null)).toMatchObject({ configured: false, limitReached: false, noRuntime: true });
});

test('the answers a wizard starts with', () => {
    const app = fresh();
    const values = initialValues(context, app);
    expect(values).toMatchObject({
        siteId: app.domain.id, source: 'own', appRoot: app.defaultAppRoot, otherFolder: false, runtime: 'go', toolchain: '1.27.4', listen: 'tcp', mode: 'web',
        mountPath: '', buildCmd: 'go build -o bin/app .', startCmd: './bin/app', preset: '', staticPaths: [], healthPath: '', force: false, url: '', sha256: '', extract: false,
    });
    expect(SOURCES).toEqual(['own', 'sample', 'binary']);
    expect(STEPS).toEqual(['domain', 'code', 'runtime', 'run', 'review']);
});

test('changing an earlier answer recomputes the later ones and keeps what is still valid', () => {
    const app = fresh();
    let values = initialValues(context, app);
    // Another runtime: an installed version, its default commands.
    values = changeValues(context, app, values, 'runtime', 'php');
    expect(values).toMatchObject({ runtime: 'php', toolchain: 'plesk-8.4', listen: 'tcp', buildCmd: '', startCmd: 'php -S $HOST:$PORT -t public' });
    // A command the user edited is theirs: the next runtime leaves it alone.
    values = changeValues(context, app, values, 'startCmd', 'php artisan octane:start');
    values = changeValues(context, app, values, 'runtime', 'go');
    expect(values).toMatchObject({ runtime: 'go', toolchain: '1.27.4', buildCmd: 'go build -o bin/app .', startCmd: 'php artisan octane:start' });
    // Back to the default: it follows again.
    values = changeValues(context, app, values, 'startCmd', '');
    values = changeValues(context, app, values, 'runtime', 'binary');
    expect(values).toMatchObject({ runtime: 'binary', toolchain: '', buildCmd: '', startCmd: app.defaults.binary.start_cmd });
    // A runtime whose start command cannot be derived leaves the field empty, with the hint to type it.
    values = changeValues(context, app, values, 'runtime', 'dotnet');
    expect(values.startCmd).toBe('');
    expect(wizardModel(context, app, values).errors.startCmd).toEqual({ id: 'startCmd', params: {} });
    // A background worker has no listener and no URL path; back to the website it listens again.
    values = changeValues(context, app, initialValues(context, app), 'mode', 'path');
    values = changeValues(context, app, values, 'mountPath', '/api');
    expect(values).toMatchObject({ mode: 'path', mountPath: '/api', listen: 'tcp' });
    values = changeValues(context, app, values, 'mode', 'worker');
    expect(values).toMatchObject({ mode: 'worker', listen: 'none', mountPath: '' });
    values = changeValues(context, app, values, 'mode', 'web');
    expect(values).toMatchObject({ mode: 'web', listen: 'tcp' });
    // A Unix socket only where the runtime can serve one (PHP's built-in server cannot).
    values = changeValues(context, app, values, 'listen', 'unix');
    expect(values.listen).toBe('unix');
    values = changeValues(context, app, values, 'runtime', 'php');
    expect(values).toMatchObject({ runtime: 'php', listen: 'tcp' });
    // A framework preset writes the commands, the static paths and the health check path.
    values = changeValues(context, app, initialValues(context, app), 'preset', 'fiber');
    expect(values).toMatchObject({ preset: 'fiber', buildCmd: 'go build -o app .', startCmd: './app', staticPaths: ['/static'], healthPath: '/healthz' });
    // Another runtime forgets the preset of the old one.
    expect(changeValues(context, app, values, 'runtime', 'php').preset).toBe('');
});

test('the sources: my own code, a sample, a prebuilt binary', () => {
    const app = fresh();
    let values = initialValues(context, app);
    // The sample always uses the default folder and brings its own commands: no Run step.
    values = changeValues(context, app, { ...values, otherFolder: true, appRoot: 'apps/elsewhere' }, 'source', 'sample');
    expect(values).toMatchObject({ source: 'sample', appRoot: app.defaultAppRoot, otherFolder: false });
    expect(wizardModel(context, app, values).steps.map(step => step.id)).toEqual(['code', 'runtime', 'review']);
    // The binary source preselects a runtime that does not build.
    values = changeValues(context, app, initialValues(context, app), 'source', 'binary');
    expect(values).toMatchObject({ source: 'binary', runtime: 'binary', toolchain: '', buildCmd: '' });
    expect(wizardModel(context, app, values).steps.map(step => step.id)).toEqual(['code', 'runtime', 'run', 'review']);
    // On /add without a domain the Domain step comes first.
    expect(wizardModel(context, app, values, { chooseDomain: true }).steps.map(step => [step.id, step.number])).toEqual([['domain', 1], ['code', 2], ['runtime', 3], ['run', 4], ['review', 5]]);
    // "Use another folder" off again: the default folder.
    values = changeValues(context, app, { ...initialValues(context, app), otherFolder: true, appRoot: 'apps/x' }, 'otherFolder', false);
    expect(values.appRoot).toBe(app.defaultAppRoot);
});

test('exploring the sources never swaps the preselected runtime; a runtime the user picked stays theirs', () => {
    // A PHP project in the domain's folder: PHP is detected, ready and preselected (Go comes first in the metadata).
    const app = fresh();
    app.inspect = { ...app.inspect, exists: true, entry_count: 2, entries: ['composer.json', 'public'], php: { composer: true } };
    const start = initialValues(context, app);
    expect(start).toMatchObject({ runtime: 'php', runtimeChosen: '', toolchain: 'plesk-8.4', buildCmd: '', startCmd: app.defaults.php.start_cmd });
    // My own code, a prebuilt binary, my own code again (two clicks, or the arrow keys of the radio group):
    // the binary's runtime does not stay behind; PHP and its default commands come back.
    const binary = changeValues(context, app, start, 'source', 'binary');
    expect(binary).toMatchObject({ runtime: 'binary', toolchain: '', buildCmd: '', startCmd: app.defaults.binary.start_cmd });
    const back = changeValues(context, app, binary, 'source', 'own');
    expect(back).toMatchObject({ source: 'own', runtime: 'php', runtimeChosen: '', toolchain: start.toolchain, buildCmd: start.buildCmd, startCmd: start.startCmd });
    expect(answersChanged(context, app, back)).toBe(false);
    // The same through every source, in any order.
    let values = start;
    ['sample', 'binary', 'sample', 'own'].forEach(source => {
        values = changeValues(context, app, values, 'source', source);
    });
    expect([values.runtime, values.startCmd]).toEqual(['php', start.startCmd]);
    // The Go project: Go with its build command comes back after the binary (its build command was cleared there).
    const project = fresh();
    project.inspect = clone(answers('running').app.inspect);
    project.defaults = clone(answers('running').app.defaults);
    const go = initialValues(context, project);
    const goBack = changeValues(context, project, changeValues(context, project, go, 'source', 'binary'), 'source', 'own');
    expect(goBack).toMatchObject({ runtime: 'go', buildCmd: project.defaults.go.build_cmd, startCmd: project.defaults.go.start_cmd });
    // A runtime the user picked stays theirs: through the sample, and back after the binary replaced it (Go builds).
    let picked = changeValues(context, app, start, 'runtime', 'go');
    expect(picked).toMatchObject({ runtime: 'go', runtimeChosen: 'go' });
    picked = changeValues(context, app, picked, 'source', 'sample');
    expect(picked.runtime).toBe('go');
    picked = changeValues(context, app, picked, 'source', 'binary');
    expect([picked.runtime, picked.runtimeChosen]).toEqual(['binary', 'go']);
    // A new folder on the binary source keeps the binary's runtime; back to my own code, the pick returns.
    expect(changeValues(context, app, picked, 'otherFolder', true).runtime).toBe('binary');
    picked = changeValues(context, app, picked, 'source', 'own');
    expect(picked).toMatchObject({ runtime: 'go', toolchain: '1.27.4' });
    // A runtime that builds, picked on purpose for the binary source, stays while the folder changes.
    const onBinary = changeValues(context, app, changeValues(context, app, start, 'source', 'binary'), 'runtime', 'go');
    expect(changeValues(context, app, onBinary, 'appRoot', 'apps/other').runtime).toBe('go');
    // A pick that can no longer be chosen gives way to the preselection.
    expect(changeValues(context, app, { ...start, runtimeChosen: 'rust' }, 'source', 'sample').runtime).toBe('php');
});

test('the preselection follows the inspection of a typed folder until the user picks a runtime', () => {
    const app = fresh();
    const inspected = { appRoot: 'apps/other', inspect: { exists: true, entry_count: 2, entries: ['composer.json', 'artisan'], php: { composer: true } }, defaults: app.defaults };
    let values = changeValues(context, app, initialValues(context, app), 'otherFolder', true);
    values = changeValues(context, app, values, 'appRoot', 'apps/other');
    // Nothing is known about the typed folder yet: the first ready runtime.
    expect(values.runtime).toBe('go');
    values = changeValues(context, app, values, 'inspected', inspected);
    expect([values.runtime, values.startCmd]).toEqual(['php', app.defaults.php.start_cmd]);
    // A runtime the user picked is not replaced by what the folder holds.
    const picked = changeValues(context, app, changeValues(context, app, initialValues(context, app), 'runtime', 'go'), 'otherFolder', true);
    expect(changeValues(context, app, { ...picked, appRoot: 'apps/other' }, 'inspected', inspected).runtime).toBe('go');
});

test('a typed folder is inspected again, and nothing is claimed about it before', () => {
    const app = fresh();
    app.inspect = clone(answers('running').app.inspect);
    let values = { ...initialValues(context, app), otherFolder: true, appRoot: 'apps/other' };
    // Until the inspection of the typed folder is there: no detection, no default commands of the old folder.
    let model = wizardModel(context, app, values);
    expect(model.detected).toEqual([]);
    expect(model.folder).toMatchObject({ unknown: true });
    expect(model.runtimeCards.some(item => item.detected)).toBe(false);
    // The inspection arrives (api/app?app_root=): detection, defaults and suggestions follow it.
    const inspected = { appRoot: 'apps/other', inspect: { exists: true, entry_count: 2, entries: ['composer.json', 'artisan'], php: { composer: true } }, defaults: app.defaults };
    values = { ...values, inspected };
    model = wizardModel(context, app, values);
    expect(model.detected).toEqual([{ key: 'php', facts: ['composer'] }]);
    expect(model.folder).toEqual({ exists: true, empty: false, entries: ['composer.json', 'artisan'], unknown: false });
    expect(model.runtimeCards[0].key).toBe('php');
    // An inspection of another folder does not count.
    expect(wizardModel(context, app, { ...values, appRoot: 'apps/third' }).folder.unknown).toBe(true);
});

test('validation with the server\'s rules', () => {
    const app = fresh();
    const base = initialValues(context, app);
    const errors = edit => validate(context, app, { ...base, ...edit });
    expect(errors({})).toEqual({});
    // Application root: the pattern, at most 255 characters, no "." or ".." segment.
    ['', '   ', '../etc', 'apps/../x', 'apps/./x', 'apps//x', 'apps/x y', 'a'.repeat(MAX_APP_ROOT + 1), 'apps/x\n'].forEach(root => {
        expect([root, errors({ appRoot: root }).appRoot]).toEqual([root, { id: 'appRoot', params: {} }]);
    });
    ['apps/shop.example.com', 'a', '/apps/x/', 'apps\\x', 'a'.repeat(MAX_APP_ROOT), 'my-app_1.2+b@c'].forEach(root => {
        expect([root, errors({ appRoot: root }).appRoot]).toEqual([root, undefined]);
    });
    // URL path: only in "path" mode; a prefix, no dot segments, not reserved.
    expect(errors({ mode: 'web', mountPath: 'whatever is here' })).toEqual({});
    ['', '/', 'a b', '/a/../b', '/a/./b', '/plesk-stat', '/plesk-stat/x', '/.well-known', '/.well-known/acme-challenge/x', `/${'a'.repeat(200)}`].forEach(path => {
        expect([path, errors({ mode: 'path', mountPath: path }).mountPath]).toEqual([path, { id: 'mountPath', params: {} }]);
    });
    ['/api', 'api/', '/a/b-c_d.e~f', '/webstats'].forEach(path => {
        expect([path, errors({ mode: 'path', mountPath: path }).mountPath]).toEqual([path, undefined]);
    });
    // Start command: not empty, one line, at most 1000 bytes. The server has one text for an empty
    // command and another for a line break or a control character, so the ids differ too.
    expect(errors({ startCmd: '  ' }).startCmd).toEqual({ id: 'startCmd', params: {} });
    ['./a\n./b', './a\r\n./b', './a\t--flag', './a\u0000', './a\u001b[0m', './a\u007f'].forEach(command => {
        expect([command, errors({ startCmd: command }).startCmd]).toEqual([command, { id: 'oneLine', params: {} }]);
    });
    expect(errors({ startCmd: ' ./a --flag \n' }).startCmd).toBe(undefined);
    expect(errors({ startCmd: 'x'.repeat(MAX_START_CMD + 1) }).startCmd).toEqual({ id: 'tooLong', params: { max: 1000 } });
    expect(errors({ startCmd: 'x'.repeat(MAX_START_CMD) }).startCmd).toBe(undefined);
    // The server counts bytes: 500 two-byte letters fit, 501 do not, and neither do 334 three-byte signs.
    // Fewer characters than the limit that still take too many bytes say so ("tooLongBytes"), so that
    // 600 Cyrillic letters are not refused with "At most 1000 characters".
    expect(errors({ startCmd: 'ü'.repeat(500) }).startCmd).toBe(undefined);
    expect(errors({ startCmd: 'ü'.repeat(501) }).startCmd).toEqual({ id: 'tooLongBytes', params: { max: 1000 } });
    expect(errors({ startCmd: '€'.repeat(333) }).startCmd).toBe(undefined);
    expect(errors({ startCmd: '€'.repeat(334) }).startCmd).toEqual({ id: 'tooLongBytes', params: { max: 1000 } });
    expect(errors({ startCmd: 'Ж'.repeat(600) }).startCmd).toEqual({ id: 'tooLongBytes', params: { max: 1000 } });
    expect(errors({ startCmd: '漢'.repeat(MAX_START_CMD + 1) }).startCmd).toEqual({ id: 'tooLong', params: { max: 1000 } });
    // Characters, not UTF-16 units: 250 four-byte signs are 250 characters and 1000 bytes.
    expect(errors({ startCmd: '\u{1F680}'.repeat(250) }).startCmd).toBe(undefined);
    expect(errors({ startCmd: '\u{1F680}'.repeat(251) }).startCmd).toEqual({ id: 'tooLongBytes', params: { max: 1000 } });
    // Build command: at most 1500 bytes; line breaks may stay (Windows ones are read as one), other control characters may not.
    expect(errors({ buildCmd: 'x'.repeat(MAX_BUILD_CMD + 1) }).buildCmd).toEqual({ id: 'tooLong', params: { max: 1500 } });
    expect(errors({ buildCmd: 'ü'.repeat(750) }).buildCmd).toBe(undefined);
    expect(errors({ buildCmd: 'ü'.repeat(751) }).buildCmd).toEqual({ id: 'tooLongBytes', params: { max: 1500 } });
    expect(errors({ buildCmd: 'make\nmake install' }).buildCmd).toBe(undefined);
    expect(errors({ buildCmd: 'make\r\nmake install\r\n' }).buildCmd).toBe(undefined);
    expect(errors({ buildCmd: `${'x'.repeat(749)}\r\n${'y'.repeat(750)}` }).buildCmd).toBe(undefined);
    ['make\tall', 'make\rmake install', 'make\u0000', 'make\u007f', 'make\u000bx'].forEach(command => {
        expect([command, errors({ buildCmd: command }).buildCmd]).toEqual([command, { id: 'controlChars', params: {} }]);
    });
    expect(errors({ buildCmd: '' }).buildCmd).toBe(undefined);
    // Prebuilt binary: an https URL; a checksum of 64 hexadecimal characters when one is given.
    const binary = { source: 'binary', url: 'https://example.com/app.tar.gz' };
    expect(errors(binary)).toEqual({});
    ['', 'http://example.com/app', 'ftp://example.com/app', 'example.com/app', 'https://', 'https://exa mple.com/app', `https://example.com/${'ü'.repeat(1015)}`].forEach(url => {
        expect([url, errors({ ...binary, url }).url]).toEqual([url, { id: 'url', params: {} }]);
    });
    expect(errors({ ...binary, sha256: 'abc' }).sha256).toEqual({ id: 'sha256', params: {} });
    expect(errors({ ...binary, sha256: 'A'.repeat(64) }).sha256).toBe(undefined);
    expect(errors({ ...binary, sha256: 'g'.repeat(64) }).sha256).toEqual({ id: 'sha256', params: {} });
    // The sample: a folder that is not empty needs "Overwrite existing files"; its commands are not checked.
    const full = fresh();
    full.inspect = { ...full.inspect, exists: true, entry_count: 3, entries: ['a', 'b', 'c'] };
    expect(validate(context, full, { ...base, source: 'sample', startCmd: '' })).toEqual({ force: { id: 'force', params: {} } });
    expect(validate(context, full, { ...base, source: 'sample', force: true })).toEqual({});
    expect(validate(context, app, { ...base, source: 'sample' })).toEqual({});
    expect(validate(context, app, null).appRoot).toEqual({ id: 'appRoot', params: {} });
});

test('the copied rules equal the PHP constants', () => {
    const php = readFileSync(join(import.meta.dir, '..', '..', 'src', 'plib', 'library', 'App.php'), 'utf-8');
    const constant = name => new RegExp(`const ${name} = (.+);`).exec(php)[1];
    // const RE_APP_ROOT = '#^...$#D'; the delimiters and the "D" flag are PHP's.
    expect(constant('RE_APP_ROOT')).toBe(`'#${RE_APP_ROOT.source.replace(/\\\//g, '/')}#D'`);
    expect(constant('RE_URL_PREFIX')).toBe(`'#${RE_URL_PREFIX.source.replace(/\\\//g, '/')}#'`);
    expect(Number(constant('MAX_APP_ROOT'))).toBe(MAX_APP_ROOT);
    expect(Number(constant('MAX_BUILD_CMD'))).toBe(MAX_BUILD_CMD);
    expect(Number(constant('MAX_START_CMD'))).toBe(MAX_START_CMD);
    const reserved = /public static \$reservedPaths = \[([^\]]+)\]/.exec(php)[1].match(/'[^']+'/g).map(item => item.slice(1, -1));
    expect(reserved).toEqual(RESERVED_PATHS);
    expect(isReservedPath('/webstat')).toBe(true);
    expect(isReservedPath('/webstat/x')).toBe(true);
    expect(isReservedPath('/.well-known')).toBe(true);
    expect(isReservedPath('/webstats')).toBe(false);
});

test('server field errors are mapped to their step', () => {
    expect(['runtime', 'toolchain'].map(stepOfField)).toEqual(['runtime', 'runtime']);
    expect(['appRoot', 'url', 'sha256', 'force'].map(stepOfField)).toEqual(['code', 'code', 'code', 'code']);
    expect(['mode', 'listen', 'mountPath', 'buildCmd', 'startCmd', 'staticPaths', 'healthPath'].map(stepOfField)).toEqual(Array(7).fill('run'));
    expect(stepOfField('enabled')).toBe('review');
    expect(stepOfField('somethingElse')).toBe(null);
    // In step order, whatever order the server names the fields in; an unknown field shows on Review.
    expect(errorSteps({ enabled: ['limit'], startCmd: ['empty'], runtime: ['plan'] })).toEqual(['runtime', 'run', 'review']);
    expect(errorSteps({ mystery: ['?'] })).toEqual(['review']);
    expect(errorSteps(null)).toEqual([]);
    // The wizard marks the steps that have errors and opens the first of them.
    const app = fresh();
    const model = wizardModel(context, app, initialValues(context, app), { fieldErrors: { runtime: ['Not in your plan.'], enabled: ['Limit reached.'] } });
    expect(model.steps.filter(step => step.errors).map(step => step.id)).toEqual(['runtime', 'review']);
});

test('Continue is never disabled without a reason', () => {
    const app = fresh();
    const base = initialValues(context, app);
    const model = wizardModel(context, app, base, { chooseDomain: true });
    expect(model.canContinue).toEqual({
        domain: { ok: true, reason: null }, code: { ok: true, reason: null }, runtime: { ok: true, reason: null }, run: { ok: true, reason: null }, review: { ok: true, reason: null },
    });
    expect(wizardModel(context, app, { ...base, siteId: null }, { chooseDomain: true }).canContinue.domain).toEqual({ ok: false, reason: 'chooseDomain' });
    expect(wizardModel(context, app, { ...base, appRoot: '../x' }).canContinue.code).toEqual({ ok: false, reason: 'fixErrors' });
    expect(wizardModel(context, app, { ...base, runtime: '' }).canContinue.runtime).toEqual({ ok: false, reason: 'chooseRuntime' });
    expect(wizardModel(context, app, { ...base, runtime: 'rust' }).canContinue.runtime).toEqual({ ok: false, reason: 'runtimeUnavailable' });
    expect(wizardModel(context, app, { ...base, startCmd: '' }).canContinue.run).toEqual({ ok: false, reason: 'fixErrors' });
    // The steps that still need an answer (openingStep() opens on the first of them).
    const open = next => next.steps.filter(step => !step.done).map(step => step.id);
    expect(open(model)).toEqual([]);
    expect(open(wizardModel(context, app, { ...base, startCmd: '' }))).toEqual(['run']);
    expect(open(wizardModel(context, app, { ...base, runtime: 'rust', startCmd: '' }))[0]).toBe('runtime');
});

test('the Review step: the sentence and the buttons per case', () => {
    const app = fresh();
    const base = initialValues(context, app);
    // The folder of the fresh domain does not exist yet: saving is the sensible first step.
    expect(wizardModel(context, app, base).folder).toMatchObject({ exists: false, empty: true });
    expect(wizardModel(context, app, base).review).toEqual({ effect: 'save', actions: ['save', 'deploy'] });
    // Own code that is there, or a sample: "Deploy application" first.
    const coded = fresh();
    coded.inspect = clone(answers('running').app.inspect);
    expect(wizardModel(context, coded, base).review).toEqual({ effect: 'deploy', actions: ['deploy', 'save'] });
    expect(wizardModel(context, app, { ...base, source: 'sample' }).review).toEqual({ effect: 'deploy', actions: ['deploy', 'save'] });
    // A prebuilt binary: the download, with the gap said before the click.
    expect(wizardModel(context, app, { ...base, source: 'binary', url: 'https://example.com/app' }).review).toEqual({ effect: 'binary', actions: ['deploy', 'save'] });
    // What the domain serves afterwards decides the second half of the sentence (WP4.1): a URL path only
    // there, a background worker not at all, and then the download's gap is no error page of the domain.
    const path = changeValues(context, coded, { ...base, mountPath: '/api' }, 'mode', 'path');
    const worker = changeValues(context, coded, base, 'mode', 'worker');
    expect([wizardModel(context, coded, path).review.effect, wizardModel(context, coded, worker).review.effect]).toEqual(['deployPath', 'deployWorker']);
    const binary = { ...base, source: 'binary', url: 'https://example.com/app' };
    expect([wizardModel(context, app, { ...binary, mode: 'path', mountPath: '/api' }).review.effect, wizardModel(context, app, { ...binary, mode: 'worker' }).review.effect])
        .toEqual(['binaryPath', 'binaryWorker']);
    // The sample serves the whole website; the application limit leaves only the save, whatever the mode.
    expect(wizardModel(context, coded, { ...worker, source: 'sample' }).review.effect).toBe('deploy');
    const limited = fresh();
    limited.appLimit = { max: 2, used: 2 };
    expect(wizardModel(context, limited, { ...binary, mode: 'worker' }).review).toEqual({ effect: 'save', actions: ['save'] });
});

test('the requests of the last step', () => {
    const app = fresh();
    const id = app.domain.id;
    const base = { ...initialValues(context, app), healthPath: '/healthz', staticPaths: '/static\n/assets' };
    // My own code, "Deploy application": one save, a full apply (no "apply").
    expect(wizardRequests(base, 'deploy')).toEqual([{
        endpoint: 'app/save',
        body: {
            site_id: id, enabled: true, runtime: 'go', toolchain: '1.27.4', appRoot: app.defaultAppRoot, mode: 'web', listen: 'tcp', mountPath: '',
            buildCmd: 'go build -o bin/app .', startCmd: './bin/app', staticPaths: ['/static', '/assets'], healthPath: '/healthz',
        },
    }]);
    // "Save without starting": the same with enabled false.
    expect(wizardRequests(base, 'save')[0].body).toMatchObject({ enabled: false, runtime: 'go' });
    expect('apply' in wizardRequests(base, 'save')[0].body).toBe(false);
    // Static paths and the health check path only when set; a URL path only in path mode.
    const plain = wizardRequests(initialValues(context, app))[0].body;
    expect(['staticPaths', 'healthPath'].filter(key => key in plain)).toEqual([]);
    expect(wizardRequests({ ...base, mode: 'path', mountPath: 'api/' })[0].body).toMatchObject({ mode: 'path', mountPath: '/api' });
    expect(wizardRequests({ ...base, mode: 'web', mountPath: '/left-over' })[0].body.mountPath).toBe('');
    // A background worker: no listener, no static paths, no health check.
    const worker = wizardRequests(changeValues(context, app, base, 'mode', 'worker'))[0].body;
    expect(worker).toMatchObject({ mode: 'worker', listen: 'none' });
    expect(['staticPaths', 'healthPath'].filter(key => key in worker)).toEqual([]);
    // A sample: one request; the helper picks the version and the commands.
    expect(wizardRequests({ ...base, source: 'sample', force: true }, 'deploy')).toEqual([{ endpoint: 'app/sample', body: { site_id: id, runtime: 'go', listen: 'tcp', enable: true, force: true } }]);
    expect(wizardRequests({ ...base, source: 'sample' }, 'save')[0].body).toEqual({ site_id: id, runtime: 'go', listen: 'tcp', enable: false, force: false });
    // A prebuilt binary: stored and rendered without starting, then the download.
    const binary = changeValues(context, app, { ...initialValues(context, app), url: ' https://example.com/app.tar.gz ', sha256: 'AB'.repeat(32), extract: true }, 'source', 'binary');
    const requests = wizardRequests(binary, 'deploy');
    expect(requests.map(request => request.endpoint)).toEqual(['app/save', 'app/fetch']);
    expect(requests[0].body).toMatchObject({ enabled: true, apply: 'defer', runtime: 'binary', toolchain: '', buildCmd: '' });
    expect(requests[1].body).toEqual({ site_id: id, url: 'https://example.com/app.tar.gz', extract: true, sha256: 'ab'.repeat(32) });
    // Without a checksum none is sent; a server without apply modes gets none.
    expect('sha256' in wizardRequests({ ...binary, sha256: '' })[1].body).toBe(false);
    expect('apply' in wizardRequests(binary, 'deploy', { defer: false })[0].body).toBe(false);
    // "Save without starting" stores the settings only: no download, nothing deferred.
    const stored = wizardRequests(binary, 'save');
    expect(stored.map(request => request.endpoint)).toEqual(['app/save']);
    expect(stored[0].body).toMatchObject({ enabled: false, runtime: 'binary' });
    expect('apply' in stored[0].body).toBe(false);
    // The document root the Run step suggests (Plesk's setting) goes with the save; never for a background worker.
    expect(wizardRequests({ ...base, documentRoot: ' public ' })[0].body.documentRoot).toBe('public');
    expect('documentRoot' in wizardRequests({ ...base, mode: 'worker', listen: 'none', documentRoot: 'public' })[0].body).toBe(false);
    expect('documentRoot' in wizardRequests(base)[0].body).toBe(false);
    // Where the wizard goes: the application page, with the progress after a deployment; no mode is forced.
    expect(wizardTarget(base, 'deploy')).toEqual({ path: '/domain', query: { site_id: id, task: 'progress' } });
    expect(wizardTarget(base, 'save')).toEqual({ path: '/domain', query: { site_id: id } });
});

test('a restored draft is checked against the current plan and toolchains', () => {
    const app = fresh();
    const draft = { ...initialValues(context, app), startCmd: './bin/app --tuned', mode: 'path', mountPath: '/api' };
    // Nothing changed on the server: every answer is kept.
    const same = restoreDraft(context, app, clone(draft));
    expect(same.changed).toBe(false);
    expect(same.values).toMatchObject({ runtime: 'go', toolchain: '1.27.4', startCmd: './bin/app --tuned', mode: 'path', mountPath: '/api' });
    // The version of the draft was removed meanwhile: another installed one.
    const php = changeValues(context, app, draft, 'runtime', 'php');
    const fewer = fresh();
    fewer.toolchains.php = fewer.toolchains.php.slice(1);
    const moved = restoreDraft(context, fewer, php);
    expect(moved.changed).toBe(true);
    expect(moved.values).toMatchObject({ runtime: 'php', toolchain: fewer.toolchains.php[0].id, mode: 'path', mountPath: '/api' });
    // The runtime is no longer ready: the preselection takes over, the edited command stays.
    const gone = fresh();
    gone.toolchains.go = [];
    const replaced = restoreDraft(context, gone, { ...clone(draft), runtimeChosen: 'go' });
    expect(replaced.changed).toBe(true);
    expect(replaced.values.runtime).toBe('php');
    // The replacement is a preselection, not the user's pick.
    expect(replaced.values.runtimeChosen).toBe('');
    expect(replaced.values.startCmd).toBe('./bin/app --tuned');
    // A draft of another domain never brings its domain along; rubbish becomes a fresh start.
    expect(restoreDraft(context, app, { ...draft, siteId: 999 }).values.siteId).toBe(app.domain.id);
    expect(restoreDraft(context, app, { source: 'nonsense' })).toMatchObject({ changed: true, values: { source: 'own', runtime: 'go' } });
    expect(restoreDraft(context, app, null).values).toEqual(initialValues(context, app));
});

test('the Domain step offers the domains without an application', () => {
    const options = domainOptions(demo.admin.overview);
    // The capture has one such domain: it is preselected.
    expect(options.options.map(item => item.name)).toEqual(demo.admin.overview.apps.filter(row => !row.configured).map(row => row.displayName));
    expect(options.options.length).toBe(1);
    expect(options.preselected).toBe(options.options[0].id);
    const two = clone(demo.admin.overview);
    two.apps.push({ ...two.apps.filter(row => !row.configured)[0], domainId: 9999, domain: 'second.example', displayName: 'second.example' });
    expect(domainOptions(two)).toMatchObject({ preselected: null });
    expect(domainOptions(two).options.length).toBe(2);
    expect(domainOptions(null)).toEqual({ options: [], preselected: null });
});

test('lib/wizard.js is the import path of its parts (section 9.6)', () => {
    [wizardRuntimesModule, wizardChecksModule, wizardValuesModule].forEach(part => Object.keys(part).forEach(name => {
        expect([name, wizardModule[name] === part[name]]).toEqual([name, true]);
    }));
    expect(Object.keys(wizardRuntimesModule)).toEqual(expect.arrayContaining(['detection', 'runtimeCards', 'preselectRuntime', 'preflight', 'runtimeChoice', 'sourceOf', 'normalRoot']));
    expect(Object.keys(wizardChecksModule)).toEqual(expect.arrayContaining(['STEPS', 'SOURCES', 'validate', 'stepOfField', 'errorSteps', 'urlPath', 'isReservedPath']));
    expect(Object.keys(wizardValuesModule).sort()).toEqual(['changeValues', 'initialValues', 'restoreDraft']);
});

test('the step the wizard opens on, the way through the steps and the step list\'s links', () => {
    const app = fresh();
    const values = initialValues(context, app);
    const model = wizardModel(context, app, values, { chooseDomain: true });
    // A new wizard opens on its first step, although its defaults pass every check.
    expect(model.steps.every(step => step.done)).toBe(true);
    expect(openingStep(model, [], null)).toBe('domain');
    // The step of the address counts while every step before it was answered; otherwise the first one that was not.
    expect(openingStep(model, ['domain', 'code'], 'runtime')).toBe('runtime');
    expect(openingStep(model, ['domain'], 'review')).toBe('code');
    expect(openingStep(model, ['domain', 'code', 'runtime', 'run'], 'review')).toBe('review');
    expect(openingStep(model, ['domain', 'code', 'runtime', 'run', 'review'], 'nonsense')).toBe('review');
    // An answered step that fails its checks now is open again.
    const broken = { ...values, startCmd: '' };
    expect(openingStep(wizardModel(context, app, broken, { chooseDomain: true }), ['domain', 'code', 'runtime', 'run'], 'review')).toBe('run');
    // The neighbours of a step among the shown ones (no Run step for the sample).
    expect(stepPlace(model, 'domain')).toEqual({ index: 0, total: 5, previous: null, next: 'code' });
    expect(stepPlace(model, 'review')).toEqual({ index: 4, total: 5, previous: 'run', next: null });
    const sample = wizardModel(context, app, { ...values, source: 'sample' });
    expect(stepPlace(sample, 'runtime')).toEqual({ index: 1, total: 3, previous: 'code', next: 'review' });
    expect(stepPlace(sample, 'run').index).toBe(-1);
    // The step list: the steps before the current one, and later ones while every step before them is answered.
    expect(reachableSteps(model, ['domain', 'code'], 'runtime')).toEqual(['domain', 'code']);
    expect(reachableSteps(model, ['domain', 'code', 'runtime', 'run'], 'code')).toEqual(['domain', 'runtime', 'run', 'review']);
    expect(reachableSteps(model, [], 'domain')).toEqual([]);
});

test('the draft: the answers without the inspection, read back only for its domain; typed answers make the page ask', () => {
    const app = fresh();
    const values = { ...initialValues(context, app), startCmd: './custom', inspected: { appRoot: 'apps/x', inspect: {} } };
    const draft = draftOf(values, ['code', 'runtime', 'bogus']);
    expect('inspected' in draft.values).toBe(false);
    expect(draft.visited).toEqual(['code', 'runtime']);
    expect(typeof draft.savedAt).toBe('number');
    const text = JSON.stringify(draft);
    expect(parseDraft(text, app.domain.id)).toEqual({ values: draft.values, visited: ['code', 'runtime'] });
    expect(parseDraft(text, String(app.domain.id))).not.toBe(null);
    // Another domain's draft, a broken or empty text: none.
    expect([parseDraft(text, 999), parseDraft('{"values":', app.domain.id), parseDraft(null, app.domain.id), parseDraft('[]', app.domain.id)]).toEqual([null, null, null, null]);
    // Answers that differ from the ones a new wizard starts with (an inspection alone is no answer).
    expect(answersChanged(context, app, initialValues(context, app))).toBe(false);
    expect(answersChanged(context, app, { ...initialValues(context, app), inspected: { appRoot: 'x' } })).toBe(false);
    expect(answersChanged(context, app, values)).toBe(true);
    expect(answersChanged(context, app, changeValues(context, app, initialValues(context, app), 'source', 'sample'))).toBe(true);
    expect(answersChanged(context, app, null)).toBe(false);
});

test('the document root of a suggestion goes with another runtime and with a background worker', () => {
    const app = fresh();
    const base = { ...initialValues(context, app), documentRoot: 'public' };
    expect(changeValues(context, app, base, 'startCmd', './x').documentRoot).toBe('public');
    expect(changeValues(context, app, base, 'mode', 'path').documentRoot).toBe('public');
    expect(changeValues(context, app, base, 'mode', 'worker').documentRoot).toBe('');
    expect(changeValues(context, app, base, 'runtime', 'php').documentRoot).toBe('');
    expect(initialValues(context, app).documentRoot).toBe('');
    // Its server errors belong to the Run step; an error of the apply mode to the Review step.
    expect([stepOfField('documentRoot'), stepOfField('apply')]).toEqual(['run', 'review']);
});
