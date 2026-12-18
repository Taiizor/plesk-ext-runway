// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import {
    MAX_WORKERS, RE_WORKER_NAME, newWorker, processRows, workersBody,
} from '../../src/frontend/lib/workers';

const stored = [
    { name: 'queue', command: 'php artisan queue:work', enabled: true },
    { name: 'tick', command: 'while true; do echo tick; sleep 5; done', enabled: false },
];

test('the save body trims the names and commands of the rows', () => {
    const edited = [...stored, { ...newWorker(), name: ' mail ', command: ' ./mailer ' }];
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
