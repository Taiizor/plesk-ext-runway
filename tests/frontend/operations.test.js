// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { documentRootChange } from '../../src/frontend/lib/documentRoot';
import {
    NOTIFICATION_EVENTS, NOTIFICATION_FORMATS, SERVER_NOTIFICATION_EVENTS, applyOperationDefaults, deliveryText, notificationOutcome,
    notificationPlaceholder, operationsBody, operationsValues, recoveryBundle,
} from '../../src/frontend/lib/operations';

test('document root changes require explicit opt-in and hosting permission', () => {
    const values = { mode: 'web', documentRoot: 'apps/api/wwwroot', changeDocumentRoot: false };
    expect(documentRootChange(values, true, 'httpdocs')).toBe(false);
    expect(documentRootChange({ ...values, changeDocumentRoot: true }, true, 'httpdocs')).toBe(true);
    expect(documentRootChange({ ...values, changeDocumentRoot: true }, false, 'httpdocs')).toBe(false);
    expect(documentRootChange({ ...values, changeDocumentRoot: true, mode: 'worker' }, true, 'httpdocs')).toBe(false);
    expect(documentRootChange({ ...values, changeDocumentRoot: true, documentRoot: ' /httpdocs/ ' }, true, 'httpdocs')).toBe(false);
});

test('operation form preserves disabled flags, converts paths and never resends the secret indicator', () => {
    const values = operationsValues({ history: false, releases: false, shared_paths: ['wwwroot'], exclude_paths: ['.git'],
        history_limit: 20, min_free_mb: 256, release_limit: 3, release_max_mb: 2048, has_notification_secret: true });
    const body = operationsBody({ ...values, shared_paths: 'wwwroot\r\nuploads\n', release_limit: '4', notification_format: 'slack' });
    expect(values.notification_format).toBe('generic');
    expect(body.notification_format).toBe('slack');
    expect(body.history).toBe(false);
    expect(body.releases).toBe(false);
    expect(body.shared_paths).toEqual(['wwwroot', 'uploads']);
    expect(body.exclude_paths).toEqual(['.git']);
    expect(body.release_limit).toBe(4);
    expect(body.notification_secret).toBe('');
    expect(body.has_notification_secret).toBeUndefined();
});

test('server defaults load into an edited form without touching paths or the secret', () => {
    const values = operationsValues({ history: false, notifications: false, shared_paths: ['wwwroot'], exclude_paths: ['.git', '.runway'],
        notification_events: ['deploy_failed'], notification_format: 'generic', notification_url: '', history_limit: 20,
        has_notification_secret: true });
    const edited = { ...values, notification_secret: 'typed-secret-value' };
    const defaults = { history: true, history_limit: 50, notifications: true, notification_format: 'teams',
        notification_url: 'https://example.com/hook', notification_events: ['app_crashed', 'deploy_failed'], unknown: 'x' };
    const applied = applyOperationDefaults(edited, defaults);
    expect(applied.history).toBe(true);
    expect(applied.history_limit).toBe(50);
    expect(applied.notification_format).toBe('teams');
    expect(applied.notification_events).toEqual(['app_crashed', 'deploy_failed']);
    expect(applied.notification_events).not.toBe(defaults.notification_events);
    expect(applied.exclude_paths).toBe('.git\n.runway');
    expect(applied.shared_paths).toBe('wwwroot');
    expect(applied.notification_secret).toBe('typed-secret-value');
    expect(applied.unknown).toBeUndefined();
    expect(applyOperationDefaults(values, { exclude_paths: ['tmp', 'cache'] }).exclude_paths).toBe('tmp\ncache');
    expect(operationsBody(applied).exclude_paths).toEqual(['.git', '.runway']);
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

test('invalid numeric input reaches server validation without silent coercion', () => {
    const body = operationsBody({ history_limit: 'x', min_free_mb: '-1', release_limit: '2.5', release_max_mb: '100' });
    expect(body.history_limit).toBe('x');
    expect(body.min_free_mb).toBe('-1');
    expect(body.release_limit).toBe('2.5');
    expect(body.release_max_mb).toBe(100);
});

test('recovery parser rejects malformed, oversized and unsupported bundles', () => {
    const bundle = { schema: 1, application: { runtime: 'dotnet' }, operations: { backup: true } };
    expect(recoveryBundle(JSON.stringify(bundle))).toEqual(bundle);
    for (const input of ['{}', '{', 'null', JSON.stringify({ ...bundle, schema: 2 }), ' '.repeat(512 * 1024 + 1)]) {
        expect(() => recoveryBundle(input)).toThrow();
    }
});
