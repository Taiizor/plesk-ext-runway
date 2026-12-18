// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { BULK_OPS, CHUNK_SIZE, MAX_IDS, chunksOf, confirmationList, runBulk, uniqueIds } from '../../src/frontend/lib/bulk';
import { listView, selectableIds } from '../../src/frontend/lib/overview';
import { overviewRows } from './fixtures';

// The chunked executor of the home's bulk actions (docs/UI-REDESIGN.md section 2.3): 120 selected
// of 500 rows, sequential chunks, cancel in the middle, partial failure, and Build & restart
// waiting for the jobs of a chunk.

const apps = overviewRows(500);
const selection = selectableIds(listView(apps, { state: 'all', per: 100 })).slice(0, 120);
const answer = (ids, op, fail = () => null) => ({
    op,
    results: ids.map(id => {
        const error = fail(id);
        return error ? { site_id: id, domain: `d${id}`, ok: false, error: error.message, code: error.code || null }
            : { site_id: id, domain: `d${id}`, ok: true, message: 'done', job: op === 'deploy' ? `deploy-${id}` : null };
    }),
});

test('chunks: at most 50 ids per request, 10 per chunk, 5 for Build & restart', () => {
    expect(selection.length).toBe(120);
    expect(BULK_OPS).toEqual(['start', 'stop', 'restart', 'deploy']);
    expect(chunksOf(selection, CHUNK_SIZE.restart).map(piece => piece.length)).toEqual(Array(12).fill(10));
    expect(chunksOf(selection, CHUNK_SIZE.deploy).length).toBe(24);
    expect(chunksOf([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
    // Never more than the server takes, whatever is asked for.
    expect(chunksOf(Array.from({ length: 120 }, (_item, index) => index), 500).map(piece => piece.length)).toEqual([MAX_IDS, MAX_IDS, 20]);
    expect(chunksOf([1, 2], 0)).toEqual([[1], [2]]);
    expect(chunksOf(null, 10)).toEqual([]);
    expect(Object.values(CHUNK_SIZE).every(size => size <= MAX_IDS)).toBe(true);
    expect(uniqueIds([3, '4', 3, 0, -1, 'x', 2.5, null, ' 7 ', '4'])).toEqual([3, 4, 7]);
});

test('120 of 500: sequential chunks, one in flight, progress after each', async () => {
    const calls = [];
    const progress = [];
    let inFlight = 0;
    let most = 0;
    const result = await runBulk({
        op: 'restart',
        ids: selection,
        post: async (ids, op) => {
            inFlight += 1;
            most = Math.max(most, inFlight);
            calls.push(ids);
            await new Promise(resolve => setTimeout(resolve, 1));
            inFlight -= 1;
            return answer(ids, op);
        },
        onProgress: state => progress.push(`${state.done} of ${state.total}`),
    });
    expect(calls.length).toBe(12);
    expect(most).toBe(1);
    // The chunks cover the selection once, in the order of the list.
    expect(calls.reduce((list, ids) => list.concat(ids), [])).toEqual(selection);
    expect(progress).toEqual(Array.from({ length: 12 }, (_item, index) => `${(index + 1) * 10} of 120`));
    expect(result).toMatchObject({ op: 'restart', total: 120, done: 120, succeeded: 120, failed: 0, cancelled: false, remaining: [], failedResults: [] });
    expect(result.results[0]).toEqual({ id: selection[0], domain: `d${selection[0]}`, ok: true, message: 'done', error: null, code: null, job: null });
});

test('"Cancel the rest" stops before the next chunk; the chunk in flight completes', async () => {
    let cancelled = false;
    const calls = [];
    const result = await runBulk({
        op: 'stop',
        ids: selection,
        post: async (ids, op) => {
            calls.push(ids);
            if (calls.length === 4) {
                // The user cancels while the fourth chunk is in flight.
                cancelled = true;
            }
            return answer(ids, op);
        },
        isCancelled: () => cancelled,
    });
    expect(calls.length).toBe(4);
    expect(result).toMatchObject({ total: 120, done: 40, succeeded: 40, failed: 0, cancelled: true });
    // The remaining applications are not processed, and the result says which.
    expect(result.remaining).toEqual(selection.slice(40));
    // Cancelled before anything was sent.
    const none = await runBulk({ op: 'stop', ids: selection, post: async () => { throw new Error('never'); }, isCancelled: () => true });
    expect(none).toMatchObject({ done: 0, cancelled: true });
    expect(none.remaining).toEqual(selection);
});

test('partial failure: rows that failed keep their error, the run goes on', async () => {
    const result = await runBulk({
        op: 'restart',
        ids: selection,
        post: async (ids, op) => {
            if (ids[0] === selection[30]) {
                // The fourth request fails as a whole (a timeout, a lost connection).
                throw Object.assign(new Error('The request timed out.'), { code: 'timeout' });
            }
            return answer(ids, op, id => (id === selection[5] ? { message: 'A deployment is running.', code: 'deployment_running' } : null));
        },
    });
    expect(result).toMatchObject({ total: 120, done: 120, succeeded: 109, failed: 11, cancelled: false, remaining: [] });
    // "Show failed (N)" filters the list to them.
    expect(result.failedResults.map(item => item.id)).toEqual([selection[5], ...selection.slice(30, 40)]);
    expect(result.failedResults[0]).toEqual({ id: selection[5], domain: `d${selection[5]}`, ok: false, message: null, error: 'A deployment is running.', code: 'deployment_running', job: null });
    expect(result.failedResults[1]).toMatchObject({ id: selection[30], ok: false, error: 'The request timed out.', code: 'timeout' });
    // An application the answer does not name was not handled: that is a failure, not a success.
    const silent = await runBulk({ op: 'start', ids: [1, 2, 3], post: async () => ({ results: [{ site_id: 2, ok: true, message: 'ok' }] }) });
    expect(silent.results.map(item => item.ok)).toEqual([false, true, false]);
    expect((await runBulk({ op: 'start', ids: [1], post: async () => null })).failed).toBe(1);
});

test('Build & restart: chunks of five, and the next one waits for the jobs of the last', async () => {
    const ids = selection.slice(0, 12);
    const log = [];
    const running = new Map();
    let clock = 0;
    const result = await runBulk({
        op: 'deploy',
        ids,
        post: async (piece, op) => {
            log.push(`post ${piece.length}`);
            // Every job of this chunk needs two polls; the first application of the selection fails to start one.
            piece.forEach(id => running.set(id, 2));
            return answer(piece, op, id => (id === ids[0] ? { message: 'The application is disabled.' } : null));
        },
        status: async id => {
            log.push(`status ${ids.indexOf(id)}`);
            if (id === ids[6]) {
                // A status that cannot be read is not waited for.
                throw new Error('unreachable');
            }
            running.set(id, running.get(id) - 1);
            return { deploy: { state: running.get(id) > 0 ? 'running' : 'succeeded' } };
        },
        sleep: async ms => {
            clock += ms;
            log.push('sleep');
        },
        now: () => clock,
    });
    expect(result).toMatchObject({ total: 12, done: 12, succeeded: 11, failed: 1, cancelled: false });
    expect(log).toEqual([
        'post 5',
        // Four jobs started (the first application failed): they are asked until none is queued or running.
        'sleep', 'status 1', 'status 2', 'status 3', 'status 4',
        'sleep', 'status 1', 'status 2', 'status 3', 'status 4',
        'post 5',
        'sleep', 'status 5', 'status 6', 'status 7', 'status 8', 'status 9',
        'sleep', 'status 5', 'status 7', 'status 8', 'status 9',
        // The last chunk is not waited for: the toast comes when everything was sent.
        'post 2',
    ]);
    // Every 5 s.
    expect(clock).toBe(20000);
});

test('Build & restart: a chunk is waited for ten minutes at most, and cancelling ends the wait', async () => {
    let clock = 0;
    const posts = [];
    const stuck = await runBulk({
        op: 'deploy',
        ids: [1, 2, 3, 4, 5, 6],
        post: async (piece, op) => {
            posts.push(piece);
            return answer(piece, op);
        },
        status: async () => ({ deploy: { state: 'running' } }),
        sleep: async ms => {
            clock += ms;
        },
        now: () => clock,
    });
    expect(posts).toEqual([[1, 2, 3, 4, 5], [6]]);
    expect(clock).toBe(600000);
    expect(stuck.done).toBe(6);
    let cancelled = false;
    let polls = 0;
    const stopped = await runBulk({
        op: 'deploy',
        ids: [1, 2, 3, 4, 5, 6],
        post: async (piece, op) => answer(piece, op),
        status: async () => ({ deploy: { state: 'running' } }),
        sleep: async () => {
            polls += 1;
            cancelled = polls >= 2;
        },
        now: () => 0,
        isCancelled: () => cancelled,
    });
    expect(stopped).toMatchObject({ done: 5, cancelled: true, remaining: [6] });
    // Without a way to read the status the chunks simply follow each other.
    const blind = await runBulk({ op: 'deploy', ids: [1, 2, 3, 4, 5, 6], post: async (piece, op) => answer(piece, op) });
    expect(blind.done).toBe(6);
    await expect(runBulk({ op: 'remove', ids: [1], post: async () => ({}) })).rejects.toThrow('Unknown bulk operation');
});

test('the confirmation lists the number, the first ten names and how many more', () => {
    const picked = apps.filter(row => selection.indexOf(row.domainId) !== -1);
    const list = confirmationList(picked);
    expect(list.count).toBe(120);
    expect(list.names.length).toBe(10);
    expect(list.names[0]).toBe(picked[0].displayName);
    expect(list.more).toBe(110);
    expect(confirmationList(picked.slice(0, 3))).toEqual({ count: 3, names: picked.slice(0, 3).map(row => row.displayName), more: 0 });
    expect(confirmationList(null)).toEqual({ count: 0, names: [], more: 0 });
});
