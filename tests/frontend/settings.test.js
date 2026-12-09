// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import {
    KNOWN_FIELDS, serverNotificationsBody, serverTestOptions, toBody, toFormValues, toggleEvent, unknownFieldErrors,
} from '../../src/frontend/lib/settings';

const answer = {
    portMin: 20000,
    portMax: 29999,
    memoryMb: 512,
    updateCheck: true,
    opsDefaults: { history: true, history_limit: 20, releases: false, notification_url: 'https://example.com/hook' },
    serverNotifications: {
        options: { notifications: true, notification_format: 'slack', notification_url: 'https://hooks.slack.com/x', has_notification_secret: true },
        last: null,
    },
};

test('api/settings becomes flat form values with defaults for operations and the server webhook', () => {
    const values = toFormValues(answer);
    expect(values.portMin).toBe(20000);
    expect(values.opsDefaults).toBe(answer.opsDefaults);
    expect(values.ops_history).toBe(true);
    expect(values.ops_releases).toBe(false);
    expect(values.ops_backup).toBe(false);
    expect(values.ops_history_limit).toBe('20');
    expect(values.ops_min_free_mb).toBe('');
    expect(values.ops_notification_format).toBe('generic');
    expect(values.ops_notification_url).toBe('https://example.com/hook');
    expect(values.ops_notification_events).toEqual(['deploy_failed', 'health_restart', 'health_paused']);
    expect(values.srv_notifications).toBe(true);
    expect(values.srv_notification_format).toBe('slack');
    expect(values.srv_notification_secret).toBe('');
    expect(values.srv_clear_notification_secret).toBe(false);
    expect(values.srv_notification_events).toEqual(['deploy_failed', 'health_paused', 'app_crashed', 'app_tampered']);
    const bare = toFormValues({});
    expect(bare.srv_notifications).toBe(false);
    expect(bare.srv_notification_url).toBe('');
    expect(toFormValues({ opsDefaults: { notification_events: [] } }).ops_notification_events).toEqual([]);
});

test('the save body converts whole numbers and switches and leaves other input to server validation', () => {
    const values = { ...toFormValues(answer), portMin: ' 21000 ', portMax: '2.5', cpuPercent: 'abc', updateAuto: 1, ops_release_limit: '-3' };
    const body = toBody(values, false);
    expect(body.portMin).toBe(21000);
    expect(body.portMax).toBe('2.5');
    expect(body.cpuPercent).toBe('abc');
    expect(body.memoryMb).toBe(512);
    expect(body.updateCheck).toBe(true);
    expect(body.updateAuto).toBe(true);
    expect('tasks' in body).toBe(false);
    expect('zeroDowntimeCustomers' in body).toBe(false);
    expect(body.opsDefaults).toEqual({
        history: true, diagnostics: false, preflight: false, releases: false, notifications: false, backup: false, restore_start: false,
        history_limit: 20, min_free_mb: '', release_limit: -3, release_max_mb: '',
        notification_format: 'generic', notification_url: 'https://example.com/hook',
        notification_events: ['deploy_failed', 'health_restart', 'health_paused'],
    });
    expect(body.serverNotifications).toBeUndefined();
    expect(toBody(values, true).serverNotifications).toEqual(serverNotificationsBody(values));
});

test('the server webhook body keeps a stored secret unless a new one is typed or it is cleared', () => {
    const values = toFormValues(answer);
    expect(serverNotificationsBody({ ...values, srv_notification_url: '  https://hooks.slack.com/y  ' })).toEqual({
        notifications: true, notification_format: 'slack', notification_url: 'https://hooks.slack.com/y',
        notification_events: ['deploy_failed', 'health_paused', 'app_crashed', 'app_tampered'],
    });
    const typed = serverNotificationsBody({ ...values, srv_notification_secret: 's3cret', srv_clear_notification_secret: true });
    expect(typed.notification_secret).toBe('s3cret');
    expect(typed.clear_notification_secret).toBe(true);
    const empty = serverNotificationsBody({});
    expect(empty).toEqual({ notifications: false, notification_format: 'generic', notification_url: '', notification_events: [] });
});

test('the test notification sends the typed server webhook, never the stored secret indicator', () => {
    const values = toFormValues(answer);
    expect(serverTestOptions(values)).toEqual({
        notification_url: 'https://hooks.slack.com/x', notification_format: 'slack', notification_secret: '', clear_notification_secret: false,
    });
    expect(serverTestOptions({ ...values, srv_notification_secret: 'new', srv_clear_notification_secret: true })).toEqual({
        notification_url: 'https://hooks.slack.com/x', notification_format: 'slack', notification_secret: 'new', clear_notification_secret: true,
    });
});

test('field errors outside the form are listed, known fields are not', () => {
    expect(KNOWN_FIELDS).toEqual(expect.arrayContaining(['portMin', 'planPolicies', 'ops_history_limit', 'ops_notification_events',
        'srv_notification_url', 'srv_clear_notification_secret']));
    expect(unknownFieldErrors(null)).toEqual([]);
    expect(unknownFieldErrors(new Error('x'))).toEqual([]);
    expect(unknownFieldErrors({ fieldErrors: { portMin: 'Too low', opsDefaults: ['Invalid', 'options'], serverNotifications: 'Bad URL' } }))
        .toEqual(['Invalid options', 'Bad URL']);
});

test('an event is checked once and unchecked everywhere; a missing list counts as empty', () => {
    const list = ['deploy_failed'];
    expect(toggleEvent(list, 'app_crashed', true)).toEqual(['deploy_failed', 'app_crashed']);
    expect(list).toEqual(['deploy_failed']);
    expect(toggleEvent(['a', 'b', 'a'], 'a', false)).toEqual(['b']);
    expect(toggleEvent(undefined, 'disk_low', true)).toEqual(['disk_low']);
    expect(toggleEvent(null, 'disk_low', false)).toEqual([]);
});
