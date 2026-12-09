// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import {
    MAX_WORKERS, RE_WORKER_NAME, changeWorkerField, isWorkerField, newWorker, processRows, workerErrors, workerValues, workersBody,
} from '../../src/frontend/lib/workers';

const stored = [
    { name: 'queue', command: 'php artisan queue:work', enabled: true },
    { name: 'tick', command: 'while true; do echo tick; sleep 5; done', enabled: false },
];

test('stored processes become form values and the save body trims them', () => {
    const values = workerValues(stored);
    expect(values).toEqual(stored);
    expect(workerValues(null)).toEqual([]);
    expect(workerValues([null, 'x', { name: 'a' }])).toEqual([{ name: 'a', command: '', enabled: true }]);
    const edited = [...values, { ...newWorker(), name: ' mail ', command: ' ./mailer ' }];
    expect(workersBody(edited)).toEqual([
        { name: 'queue', command: 'php artisan queue:work', enabled: true },
        { name: 'tick', command: 'while true; do echo tick; sleep 5; done', enabled: false },
        { name: 'mail', command: './mailer', enabled: true },
    ]);
    expect(workersBody(undefined)).toEqual([]);
    expect(MAX_WORKERS).toBe(5);
    expect(['queue', 'a', 'mail-2'].every(name => RE_WORKER_NAME.test(name))).toBe(true);
    expect(['Queue', '1a', 'a_b', '', 'a'.repeat(31)].some(name => RE_WORKER_NAME.test(name))).toBe(false);
});

test('a field change updates only that process', () => {
    const values = workerValues(stored);
    expect(isWorkerField('workers[1][enabled]')).toBe(true);
    expect(isWorkerField('startCmd')).toBe(false);
    const changed = changeWorkerField(values, 'workers[1][enabled]', true);
    expect(changed[1].enabled).toBe(true);
    expect(changed[0]).toBe(values[0]);
    expect(changeWorkerField(values, 'startCmd', 'x')).toBe(values);
});

test('field errors are nested for the form; errors of the list are kept apart', () => {
    const { form, list } = workerErrors({
        'workers[0][name]': ['Bad name'],
        'workers[1][command]': ['Bad command', 'Too long'],
        workers: ['At most 5'],
        startCmd: ['Other'],
    });
    expect(form.workers['0'].name).toEqual({ e0: 'Bad name' });
    expect(form.workers['1'].command).toEqual({ e0: 'Bad command', e1: 'Too long' });
    expect(list).toEqual(['At most 5']);
    expect(workerErrors(null)).toEqual({ form: {}, list: [] });
});

test('status rows report state, PID, memory and restarts', () => {
    const rows = processRows({
        processes: [
            { name: 'queue', enabled: true, active_state: 'active', sub_state: 'running', pid: 4242, memory_bytes: 2048,
                memory_used_bytes: 1024, restarts: 2 },
            { name: 'tick', enabled: false, active_state: 'inactive', sub_state: 'dead', pid: 0, memory_bytes: null, restarts: 0 },
            { enabled: true },
        ],
    });
    expect(rows).toEqual([
        { name: 'queue', enabled: true, running: true, activeState: 'active', subState: 'running', pid: 4242, memory: 1024, restarts: 2 },
        { name: 'tick', enabled: false, running: false, activeState: 'inactive', subState: 'dead', pid: null, memory: null, restarts: 0 },
    ]);
    expect(processRows({})).toEqual([]);
    expect(processRows(null)).toEqual([]);
});
