// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { STATUS, ZIG, answers, demo, merge, overviewRows, rows, variant, withZig } from './fixtures';

// The captured API answers (scripts/refresh-fixtures.ts) keep what the tests of the pure models
// rely on. A refresh that changes one of these facts fails here, with a reason, instead of in
// forty places.

test('both roles have the answers of the three demo applications and of a domain without one', () => {
    for (const role of ['admin', 'customer']) {
        const data = demo[role];
        expect(data.context.isAdmin).toBe(role === 'admin');
        expect(Object.keys(data.apps).sort()).toEqual(['failed', 'notSetUp', 'running', 'stopped']);
        ['running', 'stopped', 'failed'].forEach(key => {
            expect([role, key, Object.keys(data.apps[key]).sort()]).toEqual([role, key, ['app', 'isolation', 'operations', 'schedules', 'status']]);
            expect(data.apps[key].app.configured).toBe(true);
            expect(data.apps[key].app.isAdmin).toBe(role === 'admin');
        });
        expect(data.apps.notSetUp.app.configured).toBe(false);
        // The three states, as the list reports them.
        const states = {};
        data.overview.apps.forEach(row => {
            states[row.domain] = row.configured ? row.state : 'notConfigured';
        });
        expect(states[data.apps.running.app.domain.name]).toBe('running');
        expect(states[data.apps.stopped.app.domain.name]).toBe('stopped');
        expect(states[data.apps.failed.app.domain.name]).toBe('failed');
        expect(states[data.apps.notSetUp.app.domain.name]).toBe('notConfigured');
    }
});

test('the demo applications are what the seed makes them', () => {
    const { running, stopped, failed } = demo.admin.apps;
    // A Go application with a health check, two additional processes, three tasks and the optional operations.
    expect(running.app.config).toMatchObject({ runtime: 'go', mode: 'web', listen: 'tcp', healthPath: '/', healthWatch: true, enabled: true });
    expect(running.status).toMatchObject({ health: 'healthy', listener: 'ok', stopped: false });
    expect(running.status.service.active_state).toBe('active');
    expect(running.app.config.workers.map(item => [item.name, item.enabled])).toEqual([['queue', true], ['mailer', false]]);
    expect(running.schedules.schedules.length).toBe(3);
    expect(running.operations.options).toMatchObject({ history: true, diagnostics: true, releases: true, notifications: true, backup: false });
    expect(running.isolation.options.enabled).toBe(false);
    // A prebuilt binary, stopped by the user.
    expect(stopped.app.config).toMatchObject({ runtime: 'binary', buildCmd: '' });
    expect(stopped.status.stopped).toBe(true);
    // A PHP background worker whose start command fails until systemd gives up.
    expect(failed.app.config).toMatchObject({ runtime: 'php', mode: 'worker', listen: 'none' });
    expect(failed.status.service).toMatchObject({ active_state: 'failed', result: 'exit-code' });
    // The server knows the save model, and the administrator answers are there.
    expect(demo.admin.context.saveModel.version).toBe(1);
    expect(Object.keys(demo.admin).sort()).toEqual(['about', 'apps', 'context', 'metrics', 'overview', 'overviewPoll', 'serverOnly', 'settings', 'toolchains', 'update']);
    expect(demo.admin.overviewPoll.server).toBe(null);
    expect('apps' in demo.admin.serverOnly).toBe(false);
    expect(demo.customer.overview.server).toBe(null);
    // Nothing secret is in a capture: the signing secret is never returned.
    expect(JSON.stringify(demo).indexOf('runway-demo-signing-secret')).toBe(-1);
    expect(running.operations.options.notification_secret).toBe('');
});

test('the helpers make edited copies and leave the captures alone', () => {
    const before = JSON.stringify(demo);
    const set = variant('running', { status: STATUS.deploying, app: { config: { buildCmd: '' } } });
    expect(set.status.deploy.state).toBe('running');
    // The page's own copy of the status is edited with it.
    expect(set.app.status.deploy.state).toBe('running');
    expect(set.app.config.buildCmd).toBe('');
    answers('running').app.config.runtime = 'changed';
    expect(merge({ a: { b: 1, c: [1, 2] } }, { a: { c: [3] } })).toEqual({ a: { b: 1, c: [3] } });
    expect(withZig().context.runtimes.map(meta => meta.key)).toContain(ZIG.key);
    expect(JSON.stringify(demo)).toBe(before);
    // The generated list is deterministic.
    expect(overviewRows(500)).toEqual(overviewRows(500));
    expect(overviewRows(500).length).toBe(500);
    expect(Object.keys(overviewRows(1)[0]).sort()).toEqual(Object.keys(demo.admin.overview.apps[0]).sort());
    expect(rows.length).toBeGreaterThan(20);
});
