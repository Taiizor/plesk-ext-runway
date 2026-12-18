// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { NOTIFICATION_EVENTS, SERVER_NOTIFICATION_EVENTS } from '../../src/frontend/lib/operations';
import {
    buildSchedule, changeSchedule, CUSTOM, INTERVAL_MINUTES, newScheduleRow, parseSchedule, removedTasks, runSummary, scheduleChecks, scheduleErrorPaths,
    scheduleList, scheduleRows, WEEKDAYS,
} from '../../src/frontend/lib/schedules';

const stored = [
    { id: 3, name: 'Cleanup', command: 'php artisan cleanup', schedule: 'hourly', timeout: 900, enabled: true },
    { id: 7, name: 'Report', command: './bin/report', schedule: 'Mon..Fri 08:00', timeout: 60, enabled: false },
];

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

// The schedule builder (docs/UI-REDESIGN.md sections 6.2 and 8.7, WP3.5).

test('the builder reads the old presets and writes them back unchanged', () => {
    const reading = value => {
        const parsed = parseSchedule(value);
        return [parsed.frequency, parsed.minutes, parsed.minute, parsed.hour, parsed.at, parsed.day];
    };
    expect(reading('*:0/5')).toEqual(['interval', 5, 0, 3, 0, 'Mon']);
    expect(reading('hourly')).toEqual(['hourly', 5, 0, 3, 0, 'Mon']);
    expect(reading('daily')).toEqual(['daily', 5, 0, 0, 0, 'Mon']);
    expect(reading('weekly')).toEqual(['weekly', 5, 0, 0, 0, 'Mon']);
    // Round trip: what the builder reads, it writes as it was.
    ['*:0/5', 'hourly', 'daily', 'weekly'].forEach(value => expect(buildSchedule(parseSchedule(value))).toBe(value));
});

test('the builder: at an interval, hourly, daily, weekly and a custom expression', () => {
    // At an interval of N minutes.
    expect(buildSchedule({ frequency: 'interval', minutes: 15 })).toBe('*:0/15');
    expect(parseSchedule('*:0/15')).toMatchObject({ frequency: 'interval', minutes: 15 });
    expect(parseSchedule('*-*-* *:00/10:00')).toMatchObject({ frequency: 'interval', minutes: 10 });
    expect(parseSchedule('minutely')).toMatchObject({ frequency: 'interval', minutes: 1 });
    expect(parseSchedule('*:*')).toMatchObject({ frequency: 'interval', minutes: 1 });
    expect(INTERVAL_MINUTES.every(minutes => 60 % minutes === 0)).toBe(true);
    // Only a divisor of an hour repeats evenly: systemd runs "*:0/45" at :00 and :45, so it is custom.
    ['*:0/45', '*:0/7', '*-*-* *:00/25:00', '*:0/59'].forEach(value => {
        expect([value, parseSchedule(value).frequency]).toEqual([value, CUSTOM]);
    });
    expect(buildSchedule({ frequency: 'interval', minutes: 45 })).toBe('*:0/5');
    // Hourly at a minute.
    expect(buildSchedule({ frequency: 'hourly', minute: 15 })).toBe('*:15');
    expect(buildSchedule({ frequency: 'hourly', minute: 0 })).toBe('hourly');
    expect(parseSchedule('*-*-* *:45:00')).toMatchObject({ frequency: 'hourly', minute: 45 });
    // Daily at a time of the server.
    expect(buildSchedule({ frequency: 'daily', hour: 3, at: 30 })).toBe('*-*-* 03:30');
    expect(parseSchedule('*-*-* 03:30')).toMatchObject({ frequency: 'daily', hour: 3, at: 30 });
    expect(parseSchedule('23:05:00')).toMatchObject({ frequency: 'daily', hour: 23, at: 5 });
    // Weekly on a day at a time.
    expect(buildSchedule({ frequency: 'weekly', day: 'Fri', hour: 18, at: 0 })).toBe('Fri *-*-* 18:00');
    expect(parseSchedule('Fri *-*-* 18:00')).toMatchObject({ frequency: 'weekly', day: 'Fri', hour: 18, at: 0 });
    expect(parseSchedule('friday 08:15')).toMatchObject({ frequency: 'weekly', day: 'Fri', hour: 8, at: 15 });
    expect(WEEKDAYS).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    // Custom: what the builder cannot read stays as it is, whitespace collapsed as the helper does.
    ['Mon..Fri 08:00', '*-*-01 00:00', 'Sat,Sun 10:00', '*:0/7:30', '25:00', ''].forEach(value => {
        expect(parseSchedule(value).frequency).toBe(CUSTOM);
    });
    expect(parseSchedule('Mon..Fri   08:00').expression).toBe('Mon..Fri 08:00');
    expect(buildSchedule({ frequency: CUSTOM, expression: ' Mon..Fri 08:00 ' })).toBe('Mon..Fri 08:00');
    // A part out of range takes its default.
    expect(buildSchedule({ frequency: 'daily', hour: 99, at: -1 })).toBe('*-*-* 03:00');
    expect(buildSchedule({ frequency: 'weekly', day: 'Someday', hour: 0, at: 0 })).toBe('weekly');
});

test('changing the frequency keeps the parts both have; custom keeps the expression for editing', () => {
    let choice = parseSchedule('*-*-* 03:30');
    choice = changeSchedule(choice, { frequency: 'weekly' });
    expect([choice.frequency, choice.expression]).toEqual(['weekly', 'Mon *-*-* 03:30']);
    choice = changeSchedule(choice, { day: 'Sun' });
    expect(choice.expression).toBe('Sun *-*-* 03:30');
    choice = changeSchedule(choice, { frequency: CUSTOM });
    expect([choice.frequency, choice.expression]).toEqual([CUSTOM, 'Sun *-*-* 03:30']);
    choice = changeSchedule(choice, { expression: 'Mon..Fri 08:00' });
    expect(choice.expression).toBe('Mon..Fri 08:00');
    choice = changeSchedule(parseSchedule('hourly'), { frequency: 'interval' });
    expect(choice.expression).toBe('*:0/5');
});

test('rows: the stored tasks, a new row, the save body without the removed rows, and the errors by row', () => {
    const rows = scheduleRows(stored);
    expect(rows.map(row => [row.key, row.id, row.timeout, row.enabled, row.frequency, row.removed])).toEqual([
        ['task-3', 3, '900', true, 'hourly', false],
        ['task-7', 7, '60', false, CUSTOM, false],
    ]);
    const added = { ...newScheduleRow(), name: ' Backup ', command: ' ./backup.sh ' };
    expect([added.id, added.schedule, added.frequency, added.added]).toEqual([null, '*-*-* 03:00', 'daily', true]);
    expect(newScheduleRow().key).not.toBe(added.key);
    const edited = [{ ...rows[0], removed: true }, { ...rows[1], schedule: ' Mon..Fri   09:00 ' }, added];
    // One save carries every changed task: the edited one with its id, the new one without, not the removed one.
    expect(scheduleList(edited)).toEqual([
        { id: 7, name: 'Report', command: './bin/report', schedule: 'Mon..Fri 09:00', timeout: 60, enabled: false },
        { name: 'Backup', command: './backup.sh', schedule: '*-*-* 03:00', timeout: 600, enabled: true },
    ]);
    // The stored tasks as the API gives them compare equal to their rows (no change after opening).
    expect(scheduleList(stored)).toEqual(scheduleList(rows));
    expect(removedTasks(edited).map(row => row.id)).toEqual([3]);
    // The server counts the tasks it was sent: the second one sent is the third row.
    expect(scheduleErrorPaths({ 'tasks[1][name]': ['Name?'], 'tasks[0][schedule]': ['Invalid'], tasks: ['At most 10'], other: ['x'] }, edited)).toEqual({
        'schedules[2][name]': ['Name?'],
        'schedules[1][schedule]': ['Invalid'],
        schedules: ['At most 10'],
        other: ['x'],
    });
});

test('the client checks of the rows: a name, a one-line command, the time limit, an expression', () => {
    const rows = [
        { name: '', command: 'true', schedule: 'daily', timeout: '600' },
        { name: 'x'.repeat(61), command: 'a\nb', schedule: ' ', timeout: '5' },
        { name: 'Fine', command: 'true', schedule: 'hourly', timeout: '' },
        { name: '', command: '', schedule: '', timeout: 'abc', removed: true },
    ];
    expect(scheduleChecks(rows)).toEqual({
        'schedules[0][name]': { id: 'taskName', params: { max: 60 } },
        'schedules[1][name]': { id: 'taskName', params: { max: 60 } },
        'schedules[1][command]': { id: 'taskCommand', params: { max: 1000 } },
        'schedules[1][timeout]': { id: 'range', params: { min: 10, max: 21600 } },
        'schedules[1][schedule]': { id: 'taskSchedule', params: {} },
    });
});
