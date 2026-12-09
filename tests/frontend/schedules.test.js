// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { NOTIFICATION_EVENTS, SERVER_NOTIFICATION_EVENTS } from '../../src/frontend/lib/operations';
import {
    CUSTOM, SCHEDULE_PRESETS, changeTaskField, newTask, presetOf, runSummary, scheduleErrors, scheduleValues, schedulesBody,
} from '../../src/frontend/lib/schedules';

const stored = [
    { id: 3, name: 'Cleanup', command: 'php artisan cleanup', schedule: 'hourly', timeout: 900, enabled: true },
    { id: 7, name: 'Report', command: './bin/report', schedule: 'Mon..Fri 08:00', timeout: 60, enabled: false },
];

test('stored tasks become form values with a preset or the custom expression', () => {
    const values = scheduleValues(stored);
    expect(values.tasks.map(task => [task.id, task.preset, task.schedule, task.timeout, task.enabled])).toEqual([
        [3, 'hourly', 'hourly', '900', true],
        [7, CUSTOM, 'Mon..Fri 08:00', '60', false],
    ]);
    expect(scheduleValues(null)).toEqual({ tasks: [] });
    expect(presetOf('*:0/5')).toBe('*:0/5');
    expect(presetOf('*:0/10')).toBe(CUSTOM);
    expect(SCHEDULE_PRESETS.map(preset => preset.value)).toEqual(['*:0/5', 'hourly', 'daily', 'weekly']);
});

test('the save body keeps ids of stored tasks, trims fields and sends the chosen expression', () => {
    const values = scheduleValues(stored);
    values.tasks.push({ ...newTask(), name: ' Backup ', command: ' ./backup.sh ', timeout: ' 120 ' });
    values.tasks[1] = { ...values.tasks[1], timeout: 'abc' };
    expect(schedulesBody(values)).toEqual([
        { id: 3, name: 'Cleanup', command: 'php artisan cleanup', schedule: 'hourly', timeout: 900, enabled: true },
        { id: 7, name: 'Report', command: './bin/report', schedule: 'Mon..Fri 08:00', timeout: 'abc', enabled: false },
        { name: 'Backup', command: './backup.sh', schedule: '*:0/5', timeout: 120, enabled: true },
    ]);
});

test('choosing a preset sets the expression, custom keeps it for editing', () => {
    let values = scheduleValues(stored);
    values = changeTaskField(values, 'tasks[0][preset]', CUSTOM);
    expect([values.tasks[0].preset, values.tasks[0].schedule]).toEqual([CUSTOM, 'hourly']);
    values = changeTaskField(values, 'tasks[0][schedule]', '*-*-* 03:30');
    expect(schedulesBody(values)[0].schedule).toBe('*-*-* 03:30');
    values = changeTaskField(values, 'tasks[1][preset]', 'daily');
    expect(schedulesBody(values)[1].schedule).toBe('daily');
    expect(changeTaskField(values, 'unknown', 'x')).toBe(values);
});

test('field errors are nested for the form and an expression error of a preset shows on its select', () => {
    const values = scheduleValues(stored);
    const { form, other } = scheduleErrors({
        'tasks[0][schedule]': ['Invalid schedule'],
        'tasks[1][schedule]': ['Too often'],
        'tasks[1][name]': ['Name?'],
        tasks: ['At most 10'],
    }, values);
    expect(form.tasks['0'].preset).toEqual({ e0: 'Invalid schedule' });
    expect(form.tasks['1'].schedule).toEqual({ e0: 'Too often' });
    expect(form.tasks['1'].name).toEqual({ e0: 'Name?' });
    expect(other).toEqual(['At most 10']);
    expect(scheduleErrors(null, values)).toEqual({ form: {}, other: [] });
});

test('run records summarise success, failure, timeouts, start failures and skips', () => {
    expect(runSummary(null)).toBeNull();
    expect(runSummary({ ok: true, exit_code: 0, duration_seconds: 0.4 })).toEqual(
        { intent: 'success', key: 'exitCode', params: { code: '0', duration: '0.4' } });
    expect(runSummary({ ok: false, exit_code: 3, duration_seconds: 1 }).intent).toBe('danger');
    expect(runSummary({ timed_out: true, exit_code: -1, duration_seconds: 10 })).toEqual(
        { intent: 'danger', key: 'timedOut', params: { duration: '10' } });
    expect(runSummary({ error: 'The configured toolchain is not installed', exit_code: -1 }).key).toBe('startFailed');
    expect(runSummary({ skipped: 'stopped' })).toEqual({ intent: 'warning', key: 'skipped', params: {}, reason: 'skip.stopped' });
    expect(runSummary({ skipped: 'other' }).reason).toBeNull();
});

test('schedule_failed is an application event of both webhooks', () => {
    expect(NOTIFICATION_EVENTS).toContain('schedule_failed');
    expect(SERVER_NOTIFICATION_EVENTS).toContain('schedule_failed');
});
