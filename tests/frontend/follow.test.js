// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { applyPreset, followChanges, foreignProposals, listenFor, pathList, pickToolchain } from '../../src/frontend/lib/follow';
import { answers } from './fixtures';

// Linked fields (docs/UI-REDESIGN.md section 3.1): every row of the table, with the captured
// defaults (Go; PHP with its toolchains, whose built-in server has no Unix socket) and a
// customised command that must not be replaced.

const page = answers('running').app;
const ctx = { defaults: page.defaults, storedAppRoot: page.config.appRoot };
const stored = { ...page.config, memoryMb: 0, cpuPercent: 0, tasks: 0 };
const fields = proposals => proposals.map(item => item.field);

/** Defaults whose commands differ per listen mode and toolchain (the captured Go ones do not). */
const defaults = {
    ...page.defaults,
    go: {
        build_cmd: 'go build -o bin/app .', start_cmd: './bin/app', listen: 'tcp', unix_supported: true,
        variants: {
            'tcp|': { build_cmd: 'go build -o bin/app .', start_cmd: './bin/app --port $PORT', unix_supported: true },
            'unix|': { build_cmd: 'go build -o bin/app .', start_cmd: './bin/app --socket $RUNWAY_SOCKET', unix_supported: true },
        },
    },
    php: {
        build_cmd: '', start_cmd: 'php -S $HOST:$PORT -t public', listen: 'tcp', unix_supported: false,
        variants: {
            'tcp|': { build_cmd: '', start_cmd: 'php -S $HOST:$PORT -t public', unix_supported: false },
            'unix|': { build_cmd: '', start_cmd: 'php -S $HOST:$PORT -t public', unix_supported: false },
            'tcp|frankenphp-1.4': { build_cmd: 'composer install --no-dev', start_cmd: 'frankenphp php-server --listen :$PORT', unix_supported: true },
            'unix|frankenphp-1.4': { build_cmd: 'composer install --no-dev', start_cmd: 'frankenphp php-server --listen unix/$RUNWAY_SOCKET', unix_supported: true },
        },
    },
};
const tuned = { defaults, storedAppRoot: 'apps/gotest.local' };
const go = { ...stored, runtime: 'go', toolchain: '1.27.4', listen: 'tcp', mode: 'web', buildCmd: 'go build -o bin/app .', startCmd: './bin/app --port $PORT' };

test('the captured defaults: nothing follows when nothing that matters changed', () => {
    expect(followChanges(ctx, stored, stored)).toEqual([]);
    // Another card's edit (a health check path) proposes nothing.
    expect(followChanges(ctx, stored, { ...stored, healthPath: '/healthz', healthWatch: false })).toEqual([]);
    expect(followChanges(null, null, null)).toEqual([]);
});

test('source: a runtime without a Unix socket falls back to TCP (required)', () => {
    const before = { ...go, listen: 'unix', startCmd: './bin/app --socket $RUNWAY_SOCKET' };
    const after = { ...before, runtime: 'php', toolchain: 'plesk-8.4' };
    const proposals = followChanges(tuned, before, after);
    expect(proposals[0]).toEqual({ field: 'listen', owner: 'web', kind: 'required', from: 'unix', to: 'tcp', reason: 'noUnixSocket' });
    // The commands then follow the TCP defaults of the new runtime.
    expect(proposals.slice(1)).toEqual([
        { field: 'buildCmd', owner: 'commands', kind: 'optional', from: 'go build -o bin/app .', to: '', reason: 'defaultCommand' },
        { field: 'startCmd', owner: 'commands', kind: 'optional', from: './bin/app --socket $RUNWAY_SOCKET', to: 'php -S $HOST:$PORT -t public', reason: 'defaultCommand' },
    ]);
    // A toolchain of the same runtime that can serve a socket keeps it.
    expect(fields(followChanges(tuned, before, { ...before, runtime: 'php', toolchain: 'frankenphp-1.4' }))).toEqual(['buildCmd', 'startCmd']);
    // A stored state that is inconsistent already is not this card's business.
    const odd = { ...before, runtime: 'php', toolchain: 'plesk-8.4' };
    expect(followChanges(tuned, odd, { ...odd, healthPath: '/up' })).toEqual([]);
});

test('source: runtime and toolchain propose the defaults of the new choice (optional)', () => {
    const proposals = followChanges(tuned, go, { ...go, runtime: 'php', toolchain: 'plesk-8.4' });
    expect(proposals).toEqual([
        { field: 'buildCmd', owner: 'commands', kind: 'optional', from: 'go build -o bin/app .', to: '', reason: 'defaultCommand' },
        { field: 'startCmd', owner: 'commands', kind: 'optional', from: './bin/app --port $PORT', to: 'php -S $HOST:$PORT -t public', reason: 'defaultCommand' },
    ]);
    // The toolchain alone (PHP: the built-in server against FrankenPHP).
    const php = { ...go, runtime: 'php', toolchain: 'plesk-8.4', buildCmd: '', startCmd: 'php -S $HOST:$PORT -t public' };
    expect(followChanges(tuned, php, { ...php, toolchain: 'frankenphp-1.4' }).map(item => [item.field, item.to])).toEqual([
        ['buildCmd', 'composer install --no-dev'], ['startCmd', 'frankenphp php-server --listen :$PORT'],
    ]);
    // A customised command is the user's: it is never proposed away. An empty one follows.
    const custom = { ...go, startCmd: './bin/server --config prod.yaml' };
    expect(fields(followChanges(tuned, custom, { ...custom, runtime: 'php', toolchain: 'plesk-8.4' }))).toEqual(['buildCmd']);
    const empty = { ...go, buildCmd: '   ', startCmd: './custom' };
    expect(followChanges(tuned, empty, { ...empty, runtime: 'php', toolchain: 'frankenphp-1.4' }).map(item => [item.field, item.to])).toEqual([['buildCmd', 'composer install --no-dev']]);
    // A runtime whose start command cannot be derived (.NET without a project) keeps the current one,
    // because an empty start command cannot be saved; the wizard, where nothing is stored, may empty it.
    const dotnet = followChanges(ctx, stored, { ...stored, runtime: 'dotnet', toolchain: '' });
    expect(dotnet.map(item => [item.field, item.to])).toEqual([['buildCmd', 'dotnet publish -c Release -o publish --nologo']]);
    expect(followChanges(ctx, stored, { ...stored, runtime: 'dotnet', toolchain: '' }, { emptyStart: true }).map(item => [item.field, item.to]))
        .toEqual([['buildCmd', 'dotnet publish -c Release -o publish --nologo'], ['startCmd', '']]);
    // The captured answer: Go to the prebuilt binary.
    expect(followChanges(ctx, stored, { ...stored, runtime: 'binary', toolchain: '' }).map(item => [item.field, item.to]))
        .toEqual([['buildCmd', ''], ['startCmd', page.defaults.binary.start_cmd]]);
    expect(page.defaults.binary.start_cmd).not.toBe('');
});

test('source: a new application root proposes the commands the helper found there', () => {
    const inspected = {
        appRoot: 'apps/next',
        defaults: { ...defaults, go: { ...defaults.go, variants: { 'tcp|': { build_cmd: 'go build -o bin/server ./cmd/server', start_cmd: './bin/server', unix_supported: true } } } },
    };
    const after = { ...go, appRoot: 'apps/next' };
    expect(followChanges({ ...tuned, inspected }, go, after)).toEqual([
        { field: 'buildCmd', owner: 'commands', kind: 'optional', from: 'go build -o bin/app .', to: 'go build -o bin/server ./cmd/server', reason: 'defaultCommand' },
        { field: 'startCmd', owner: 'commands', kind: 'optional', from: './bin/app --port $PORT', to: './bin/server', reason: 'defaultCommand' },
    ]);
    // Until the folder was inspected nothing can be proposed for it, and another folder's inspection does not count.
    expect(followChanges(tuned, go, after)).toEqual([]);
    expect(followChanges({ ...tuned, inspected: { ...inspected, appRoot: 'apps/other' } }, go, after)).toEqual([]);
    // Spelling the same folder differently is no change.
    expect(followChanges(tuned, go, { ...go, appRoot: ' apps/gotest.local ' })).toEqual([]);
});

test('web: the serve mode and the listen mode propose the matching commands', () => {
    // TCP to a Unix socket: the start command of the socket variant.
    expect(followChanges(tuned, go, { ...go, listen: 'unix' })).toEqual([
        { field: 'startCmd', owner: 'commands', kind: 'optional', from: './bin/app --port $PORT', to: './bin/app --socket $RUNWAY_SOCKET', reason: 'defaultCommand' },
    ]);
    // A web application on a socket becomes a background worker (no listener): the TCP defaults.
    const socket = { ...go, listen: 'unix', startCmd: './bin/app --socket $RUNWAY_SOCKET' };
    expect(followChanges(tuned, socket, { ...socket, mode: 'worker', listen: 'none' }).map(item => [item.field, item.to])).toEqual([['startCmd', './bin/app --port $PORT']]);
    // And back: a worker becomes a web application on a socket.
    const worker = { ...go, mode: 'worker', listen: 'none' };
    expect(followChanges(tuned, worker, { ...worker, mode: 'web', listen: 'unix' }).map(item => [item.field, item.to])).toEqual([['startCmd', './bin/app --socket $RUNWAY_SOCKET']]);
    // Whole website to URL path changes no command.
    expect(followChanges(tuned, go, { ...go, mode: 'path', mountPath: '/api' })).toEqual([]);
    // The user edited the command in the same change (a page-level form): it stays theirs.
    expect(followChanges(tuned, go, { ...go, listen: 'unix', startCmd: './mine' })).toEqual([]);
    // Choosing a socket the runtime cannot serve is answered at once.
    const php = { ...go, runtime: 'php', toolchain: 'plesk-8.4', buildCmd: '', startCmd: 'php -S $HOST:$PORT -t public' };
    expect(followChanges(tuned, php, { ...php, listen: 'unix' })).toEqual([
        { field: 'listen', owner: 'web', kind: 'required', from: 'unix', to: 'tcp', reason: 'noUnixSocket' },
    ]);
});

test('commands: a framework preset proposes static paths and the health check path', () => {
    const python = { ...go, runtime: 'python', toolchain: '', staticPaths: [], healthPath: '' };
    expect(followChanges(tuned, python, python, { preset: 'django' })).toEqual([
        { field: 'staticPaths', owner: 'web', kind: 'optional', from: [], to: ['/static'], reason: 'preset' },
        { field: 'healthPath', owner: 'health', kind: 'optional', from: '', to: '/', reason: 'preset' },
    ]);
    // Several paths; what is there already is not proposed again.
    const php = { ...go, runtime: 'php', staticPaths: '/build\n/storage', healthPath: '/up' };
    expect(followChanges(tuned, php, php, { preset: 'laravel' })).toEqual([]);
    expect(followChanges(tuned, { ...php, staticPaths: ['/build'] }, { ...php, staticPaths: ['/build'] }, { preset: 'laravel' }).map(item => [item.field, item.to]))
        .toEqual([['staticPaths', ['/build', '/storage']]]);
    // A preset without static paths proposes none; a worker has no health check.
    expect(fields(followChanges(tuned, python, python, { preset: 'fastapi' }))).toEqual(['healthPath']);
    const worker = { ...python, mode: 'worker', listen: 'none' };
    expect(fields(followChanges(tuned, worker, worker, { preset: 'django' }))).toEqual(['staticPaths']);
    // A preset of another runtime, or an unknown one, is nothing.
    expect(followChanges(tuned, go, go, { preset: 'django' })).toEqual([]);
    expect(followChanges(tuned, go, go, { preset: 'constructor' })).toEqual([]);
});

test('a card shows the proposals of a runtime change that belong to other cards', () => {
    const before = { ...go, listen: 'unix', startCmd: './bin/app --socket $RUNWAY_SOCKET' };
    const after = { ...before, runtime: 'php', toolchain: 'plesk-8.4' };
    const proposals = followChanges(tuned, before, after);
    expect(proposals.map(item => [item.field, item.to])).toEqual(expect.arrayContaining([['listen', 'tcp'], ['buildCmd', ''], ['startCmd', 'php -S $HOST:$PORT -t public']]));
    // A card shows only what belongs to other cards.
    expect(fields(foreignProposals(proposals, ['runtime', 'toolchain', 'appRoot']))).toEqual(['listen', 'buildCmd', 'startCmd']);
    expect(fields(foreignProposals(proposals, ['mode', 'listen']))).toEqual(['buildCmd', 'startCmd']);
    expect(foreignProposals(null, [])).toEqual([]);
});

test('the helpers of the forms: toolchain, listen mode, preset, path lists', () => {
    // A runtime change picks an installed version: the current one when that runtime has it.
    expect(pickToolchain(page.toolchains, 'go', '')).toBe('1.27.4');
    expect(pickToolchain(page.toolchains, 'go', '1.27.4')).toBe('1.27.4');
    expect(pickToolchain(page.toolchains, 'php', '1.27.4')).toBe('plesk-8.4');
    expect(pickToolchain(page.toolchains, 'php', 'plesk-8.3')).toBe('plesk-8.3');
    expect(pickToolchain(page.toolchains, 'rust', 'stable')).toBe('');
    expect(pickToolchain(null, 'go', '1.0')).toBe('');
    // A worker has no listener; a web application gets TCP, or its socket back where the runtime can.
    expect(listenFor(tuned, { ...go, mode: 'worker' })).toBe('none');
    expect(listenFor(tuned, { ...go, mode: 'web', listen: 'none' })).toBe('tcp');
    expect(listenFor(tuned, { ...go, mode: 'web', listen: 'none' }, 'unix')).toBe('unix');
    expect(listenFor(tuned, { ...go, mode: 'web', listen: 'unix' })).toBe('unix');
    expect(listenFor(tuned, { ...go, runtime: 'php', toolchain: 'plesk-8.4', mode: 'web', listen: 'unix' })).toBe('tcp');
    // The commands card's own fields after a preset.
    expect(applyPreset(tuned, { ...go, runtime: 'python', buildCmd: 'x', startCmd: 'y' }, 'django')).toMatchObject({
        buildCmd: 'python manage.py collectstatic --noinput', startCmd: 'gunicorn config.wsgi:application --bind ${LISTEN_ADDR}',
    });
    // A preset without a start command keeps the current one, or takes the default when there is none.
    const php = { ...go, runtime: 'php', toolchain: 'plesk-8.4' };
    expect(applyPreset(tuned, { ...php, startCmd: 'php artisan octane:start' }, 'laravel').startCmd).toBe('php artisan octane:start');
    expect(applyPreset(tuned, { ...php, startCmd: ' ' }, 'laravel')).toMatchObject({ buildCmd: 'composer install --no-dev --optimize-autoloader', startCmd: 'php -S $HOST:$PORT -t public' });
    // A runtime that does not build keeps its (empty) build command.
    expect(applyPreset(tuned, { ...go, buildCmd: '' }, 'fiber', false)).toMatchObject({ buildCmd: '', startCmd: './app' });
    expect(applyPreset(tuned, go, 'nonsense')).toBe(go);
    expect(pathList('/a\n /b ,/c\r\n')).toEqual(['/a', '/b', '/c']);
    expect(pathList(['/a', ' ', '/b'])).toEqual(['/a', '/b']);
    expect(pathList(null)).toEqual([]);
});
