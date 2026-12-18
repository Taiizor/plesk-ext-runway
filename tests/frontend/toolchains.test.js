// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import {
    defaultVersion, dependencyUpgradeRequest, homeFilter, installChoice, installCommands, isChannel, isPrerelease, OTHER_VERSION, runtimeDomains, runtimeRows,
    validVersion, versionUsers,
} from '../../src/frontend/lib/toolchains';
import { validVersion as wizardRule } from '../../src/frontend/lib/wizard';
import { clone, demo, ZIG } from './fixtures';

test('the domains of a runtime come from inUse of api/toolchains', () => {
    const entry = { installed: [{ id: '1.27.4' }, { id: '1.26.9' }], inUse: { '1.27.4': ['gotest.local', 'a.example'], '1.26.9': ['a.example'] } };
    expect([...runtimeDomains(entry)].sort()).toEqual(['a.example', 'gotest.local']);
});

test('an unused runtime, a missing entry and malformed values give no domains', () => {
    expect(runtimeDomains({ installed: [{ id: '1.27.4' }], inUse: {} }).size).toBe(0);
    expect(runtimeDomains(undefined).size).toBe(0);
    expect(runtimeDomains({ installed: 'x', inUse: { a: 'b', c: [null, '', 5] } }).size).toBe(0);
});

test('domains listed on an installed entry count as well', () => {
    expect([...runtimeDomains({ installed: [{ id: 'x', domains: [{ name: 'b.example' }, 'c.example'] }] })].sort()).toEqual(['b.example', 'c.example']);
});

test('a failed dependency job that lists required system package updates can be approved', () => {
    const upgrades = [{ name: 'libc6', from: '2.39-0ubuntu8.12', to: '2.39-0ubuntu8.13' }, { name: 'libc-bin', from: '1', to: '2' }];
    const job = { state: 'failed', code: 'dependency_upgrade_required', title_key: 'isolation_deps', upgrades };
    expect(dependencyUpgradeRequest(job)).toEqual({ action: 'isolation-deps', upgrades, names: ['libc6', 'libc-bin'] });
    expect(dependencyUpgradeRequest({ ...job, title_key: 'build_deps' }).action).toBe('build-deps');
    expect(dependencyUpgradeRequest({ ...job, upgrades: [{ name: '-o' }, { name: 'ok-pkg' }] }).names).toEqual(['ok-pkg']);
    for (const other of [null, { ...job, state: 'succeeded' }, { ...job, code: null }, { ...job, title_key: 'install' },
        { ...job, upgrades: [] }, { ...job, upgrades: 'libc6' }, { ...job, upgrades: [{ name: 'Bad Name' }] }]) {
        expect(dependencyUpgradeRequest(other)).toBeNull();
    }
});

// --- Toolchains (docs/UI-REDESIGN.md section 3.6, WP2.4) -------------------------------------------

const meta = key => demo.admin.context.runtimes.filter(item => item.key === key)[0];

test('channels and pre-releases are told apart from stable versions', () => {
    for (const id of ['stable', 'beta', 'nightly', 'nightly-2026-12-01', 'latest']) {
        expect([id, isChannel(id)]).toEqual([id, true]);
    }
    for (const id of ['1.83.0', '1.27.5', 'frankenphp-1.4.2', 'plesk-8.4', '21.0.5+11', 'system', '3.13']) {
        expect([id, isChannel(id)]).toEqual([id, false]);
    }
    expect(isChannel({ id: '1.2.3', channel: true })).toBe(true);
    for (const id of ['1.28rc1', '1.26beta2', '10.0.100-rc.2.25502.107', '9.0.100-preview.7', 'beta', 'nightly', 'nightly-2026-12-01', '3.15.0a1', '3.14.0b3', '26-ea']) {
        expect([id, isPrerelease(id)]).toEqual([id, true]);
    }
    for (const id of ['1.27.5', '1.83.0', 'latest', 'stable', 'frankenphp-1.4.2', '21.0.5+11', 'plesk-8.4', 'system', '10.0.100']) {
        expect([id, isPrerelease(id)]).toEqual([id, false]);
    }
    expect(isPrerelease({ id: '2.0.0', prerelease: true })).toBe(true);
});

test('the default version is the first stable one of the helper\'s list, never a channel or a pre-release', () => {
    const list = ids => ids.map(id => ({ id, label: id }));
    // Rust: the three channels first, then the newest stable release.
    expect(defaultVersion(list(['stable', 'beta', 'nightly', '1.83.0']))).toBe('1.83.0');
    // Bun: the channel "latest" first.
    expect(defaultVersion(list(['latest', '1.1.38', '1.1.37']))).toBe('1.1.38');
    // Go and .NET: a release candidate or a preview at the top.
    expect(defaultVersion(list(['1.28rc1', '1.27.5', '1.26.10']))).toBe('1.27.5');
    expect(defaultVersion(list(['10.0.100-rc.2.25502.107', '9.0.306']))).toBe('9.0.306');
    expect(defaultVersion(list(['3.15.0a1', '3.14.2']))).toBe('3.14.2');
    // Without a stable version nothing is chosen for the user; malformed entries are skipped.
    expect(defaultVersion(list(['stable', 'beta', 'nightly']))).toBeNull();
    expect(defaultVersion([])).toBeNull();
    expect(defaultVersion(null)).toBeNull();
    expect(defaultVersion([null, 'x', { label: 'no id' }, { id: '' }, { id: 7 }])).toBe('7');
});

test('a typed version follows the rule of its runtime (version_re), for every runtime of the fixture and an invented one', () => {
    const cases = {
        go: [['1.27.5', true], ['1.28rc1', true], ['go1.27', false], ['1.27.5; rm -rf /', false]],
        rust: [['stable', true], ['nightly-2026-12-01', true], ['1.83.0', true], ['stable-2', false], ['latest', false]],
        bun: [['latest', true], ['1.1.38', true], ['v1.1.38', false]],
        java: [['21', true], ['21.0.5+11', true], ['jdk-21', false]],
        dotnet: [['10.0', true], ['10.0.100', true], ['10.0.1000', false]],
        python: [['3.13', true], ['3.13.1', true], ['2.7', false]],
        ruby: [['system', true], ['3.3.6', true], ['3.3', false]],
        php: [['frankenphp-1.4.2', true], ['plesk-8.4', true], ['8.4', false]],
    };
    Object.keys(cases).forEach(key => cases[key].forEach(([value, valid]) => {
        expect([key, value, validVersion(meta(key), value)]).toEqual([key, value, valid]);
    }));
    expect(validVersion(ZIG, '0.14.1')).toBe(true);
    expect(validVersion(ZIG, '1.0')).toBe(false);
    // No rule: any text; a rule this browser cannot read: the helper checks; nothing typed: never.
    expect(validVersion(meta('binary'), 'anything')).toBe(true);
    expect(validVersion({ version_re: '(' }, '1.0')).toBe(true);
    expect(validVersion(meta('go'), '   ')).toBe(false);
    // The wizard checks with the same rule.
    expect(wizardRule).toBe(validVersion);
});

test('what Install sends, and why it waits', () => {
    const go = meta('go');
    expect(installChoice({ meta: go, selected: '1.27.5', installed: ['1.27.4'] })).toEqual({ version: '1.27.5', reason: null, invalid: false });
    expect(installChoice({ meta: go, selected: '1.27.4', installed: ['1.27.4'] })).toEqual({ version: '1.27.4', reason: 'installedAlready', invalid: false });
    expect(installChoice({ meta: go, selected: null })).toEqual({ version: null, reason: 'chooseVersion', invalid: false });
    expect(installChoice({ meta: go, selected: OTHER_VERSION, custom: '  ' })).toEqual({ version: null, reason: 'chooseVersion', invalid: false });
    expect(installChoice({ meta: go, selected: OTHER_VERSION, custom: 'go1.27' })).toEqual({ version: null, reason: 'invalidVersion', invalid: true });
    expect(installChoice({ meta: go, selected: OTHER_VERSION, custom: ' 1.26.10 ' })).toEqual({ version: '1.26.10', reason: null, invalid: false });
    expect(installChoice({ meta: go, selected: OTHER_VERSION, custom: '1.27.4', installed: ['1.27.4'] }).reason).toBe('installedAlready');
    // "Other" is no version: no runtime's rule takes it.
    demo.admin.context.runtimes.concat([ZIG]).forEach(item => expect([item.key, item.version_re !== '' && validVersion(item, OTHER_VERSION)]).toEqual([item.key, false]));
});

test('one row per runtime of the fixture and of an invented one, with the versions, their use and what can be done with them', () => {
    const runtimes = clone(demo.admin.context.runtimes).concat([clone(ZIG)]);
    const answer = clone(demo.admin.toolchains);
    answer.runtimes.rust.installed = [
        { id: 'stable', label: 'Rust stable (1.83.0)', path: '/opt/runway/rust/toolchains/stable', version: 'rustc 1.83.0' },
        { id: '1.82.0', label: 'Rust 1.82.0', path: '/opt/runway/rust/toolchains/1.82.0', version: '1.82.0' },
    ];
    answer.runtimes.php.installed.push({ id: 'frankenphp-1.4.2', label: 'FrankenPHP 1.4.2', path: '/opt/runway/frankenphp/1.4.2/frankenphp', kind: 'managed' });
    const rows = runtimeRows(runtimes, answer);
    expect(rows.map(item => item.key)).toEqual(['go', 'rust', 'bun', 'java', 'dotnet', 'python', 'ruby', 'php', 'binary', 'zig']);
    const byKey = key => rows.filter(item => item.key === key)[0];
    expect(byKey('go')).toMatchObject({ kind: 'managed', installedCount: 1, usedBy: 1, canAdd: true, channels: [] });
    expect(byKey('go').versions).toEqual([{
        id: '1.27.4', label: 'Go 1.27.4', path: '/opt/runway/go/1.27.4', version: '', users: ['gotest.local'], removable: true, updatable: false,
    }]);
    // A channel can be updated from the runtime's row; the version of a toolchain that equals its id is not repeated.
    expect(byKey('rust').channels.map(item => item.id)).toEqual(['stable']);
    expect(byKey('rust').versions.map(item => [item.id, item.version, item.updatable])).toEqual([['stable', 'rustc 1.83.0', true], ['1.82.0', '', false]]);
    // Detected versions belong to the system or to Plesk; FrankenPHP is Runway's.
    expect(byKey('php').versions.map(item => [item.id, item.removable, item.users])).toEqual([
        ['plesk-8.4', false, ['worker.gotest.local']], ['plesk-8.3', false, []], ['frankenphp-1.4.2', true, []],
    ]);
    expect(byKey('php')).toMatchObject({ kind: 'detected', usedBy: 1, canAdd: true });
    expect(byKey('binary')).toMatchObject({ kind: 'none', versions: [], installedCount: 0, usedBy: 0, canAdd: false });
    // A runtime the answer does not know yet: no versions, nothing used, a version can be added.
    expect(byKey('zig')).toMatchObject({ kind: 'managed', versions: [], installedCount: 0, usedBy: 0, canAdd: true });
    // Without an answer, every runtime is there with nothing installed; malformed runtimes are left out.
    expect(runtimeRows(runtimes, null).map(item => item.installedCount)).toEqual(runtimes.map(() => 0));
    expect(runtimeRows([null, { label: 'no key' }, { key: '' }, ZIG], answer).map(item => item.key)).toEqual(['zig']);
    // The kind of the answer counts where the metadata has none.
    expect(runtimeRows([{ key: 'go', label: 'Go' }], answer)[0].kind).toBe('managed');
});

test('the users of a version and the home filtered by them', () => {
    expect(versionUsers({ inUse: { '1.27.4': ['b.example', 'a.example', 'b.example', '', 5] } }, '1.27.4')).toEqual(['a.example', 'b.example']);
    expect(versionUsers({ inUse: { '1.27.4': ['a.example'] } }, '1.26.9')).toEqual([]);
    expect(versionUsers(null, '1.27.4')).toEqual([]);
    expect(homeFilter('go')).toBe('/overview?runtime=go');
    expect(homeFilter('go', '1.27.4')).toBe('/overview?runtime=go&toolchain=1.27.4');
    expect(homeFilter('java', '21.0.5+11')).toBe('/overview?runtime=java&toolchain=21.0.5%2B11');
});

test('the commands of "How to add" come from the helper\'s metadata, as plain strings', () => {
    expect(installCommands({ install_commands: ['plesk bin extension --install ruby', '', '  ', 5, 'dnf install ruby ruby-devel'] }))
        .toEqual(['plesk bin extension --install ruby', 'dnf install ruby ruby-devel']);
    expect(installCommands(meta('go'))).toEqual([]);
    expect(installCommands(null)).toEqual([]);
});
