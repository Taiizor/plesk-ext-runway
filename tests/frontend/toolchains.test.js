// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { dependencyUpgradeRequest, runtimeDomains } from '../../src/frontend/lib/toolchains';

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
