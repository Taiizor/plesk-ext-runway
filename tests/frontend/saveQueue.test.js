// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { saveGate } from '../../src/frontend/lib/actions';
import { describeApp } from '../../src/frontend/lib/appStatus';
import { describeSave } from '../../src/frontend/lib/saveModel';
import { cancel, emptyQueue, enqueue, flush, hasWaiting, queuedFor, readyToSend, waiting } from '../../src/frontend/lib/saveQueue';
import { STATUS, answers, demo, variant } from './fixtures';

// The queue of saves that wait for a running deployment (docs/UI-REDESIGN.md section 7.7, note 2).

const request = (endpoint, body) => ({ endpoint, body: { site_id: 1, ...body }, cards: [] });
const health = { card: 'health', requests: [request('app/save', { healthPath: '/up', apply: 'auto' })], values: { healthPath: '/up' } };
const history = { card: 'history', requests: [request('app/operations', { action: 'save', options: { history: true } })], values: { history: true } };
const backup = { card: 'backup', requests: [request('app/operations', { action: 'save', options: { backup: true } })], values: { backup: true } };

test('only saves that do not touch the process can be queued', () => {
    // The card's drawer queues a save whose primary action describeSave() gives as "queue" (app/CardDrawers.js).
    const queues = save => save.primary.mode === 'queue';
    const deploying = variant('running', { status: STATUS.deploying });
    const save = (changed, endpoint = 'app/save') => describeSave({
        endpoint, changed, saveModel: demo.admin.context.saveModel, describe: describeApp(deploying.app, deploying.status, null, true),
        status: deploying.status, gate: saveGate(deploying.status),
    });
    expect(queues(save(['healthPath']))).toBe(true);
    expect(queues(save(['history'], 'app/operations'))).toBe(true);
    expect(queues(save(['schedules'], 'app/schedules'))).toBe(true);
    // A restart or a build was computed for a state the deployment is about to change: they wait in the open drawer.
    expect(queues(save(['env']))).toBe(false);
    expect(queues(save(['buildCmd']))).toBe(false);
    expect(queues(save(['enabled'], 'app/isolation'))).toBe(false);
    // No deployment: nothing to queue for.
    const idle = answers('running');
    expect(queues(describeSave({ changed: ['healthPath'], saveModel: demo.admin.context.saveModel, describe: describeApp(idle.app, idle.status, null, true), gate: saveGate(idle.status) }))).toBe(false);
});

test('the queue holds at most one save per card, in the order they were queued', () => {
    let queue = emptyQueue();
    expect(hasWaiting(queue)).toBe(false);
    queue = enqueue(queue, health);
    queue = enqueue(queue, history);
    queue = enqueue(queue, backup);
    expect(waiting(queue).map(item => item.card)).toEqual(['health', 'history', 'backup']);
    // A second save of a card replaces the first at its place: the newer values are the ones meant.
    const again = { ...health, requests: [request('app/save', { healthPath: '/healthz', apply: 'auto' })], values: { healthPath: '/healthz' } };
    const replaced = enqueue(queue, again);
    expect(waiting(replaced).map(item => item.card)).toEqual(['health', 'history', 'backup']);
    expect(queuedFor(replaced, 'health').values).toEqual({ healthPath: '/healthz' });
    // The queue is a value: the earlier one is untouched.
    expect(queuedFor(queue, 'health').values).toEqual({ healthPath: '/up' });
    // "Cancel" on the card.
    expect(waiting(cancel(replaced, 'history')).map(item => item.card)).toEqual(['health', 'backup']);
    expect(queuedFor(cancel(replaced, 'history'), 'history')).toBe(null);
    expect(queuedFor(null, 'health')).toBe(null);
    // A queued save counts as unsaved work for the leave guard.
    expect(hasWaiting(replaced)).toBe(true);
    expect(hasWaiting(cancel(cancel(cancel(replaced, 'health'), 'history'), 'backup'))).toBe(false);
});

test('the queue is sent when the deployment is over, whether it succeeded or failed', () => {
    const queue = enqueue(emptyQueue(), health);
    expect(readyToSend(queue, variant('running', { status: STATUS.deploying }).status)).toBe(false);
    expect(readyToSend(queue, variant('running', { status: STATUS.queued }).status)).toBe(false);
    expect(readyToSend(queue, answers('running').status)).toBe(true);
    expect(readyToSend(queue, variant('running', { status: STATUS.deployFailed }).status)).toBe(true);
    expect(readyToSend(emptyQueue(), answers('running').status)).toBe(false);
    expect(readyToSend(queue, null)).toBe(true);
});

test('flush: every save is sent in order and answers on its own', async () => {
    const queue = [health, history, backup].reduce(enqueue, emptyQueue());
    const sent = [];
    const result = await flush(queue, async item => {
        sent.push(item.endpoint);
        return { message: `saved ${item.endpoint}` };
    });
    expect(sent).toEqual(['app/save', 'app/operations', 'app/operations']);
    expect(result.results).toEqual([
        { card: 'health', ok: true, answers: [{ message: 'saved app/save' }], error: null },
        { card: 'history', ok: true, answers: [{ message: 'saved app/operations' }], error: null },
        { card: 'backup', ok: true, answers: [{ message: 'saved app/operations' }], error: null },
    ]);
    expect(result.queue).toEqual({ entries: [] });
    // Requests are sent one at a time.
    let inFlight = 0;
    let most = 0;
    await flush(queue, async () => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await new Promise(resolve => setTimeout(resolve, 1));
        inFlight -= 1;
        return {};
    });
    expect(most).toBe(1);
});

test('flush: a failure puts the card into the error state and keeps its values', async () => {
    const queue = [health, history, backup].reduce(enqueue, emptyQueue());
    const refusal = Object.assign(new Error('The health check path is not valid.'), { fieldErrors: { healthPath: ['...'] } });
    const result = await flush(queue, async item => {
        if (item.endpoint === 'app/save') {
            throw refusal;
        }
        return {};
    });
    // The others are still sent.
    expect(result.results.map(item => [item.card, item.ok])).toEqual([['health', false], ['history', true], ['backup', true]]);
    expect(result.results[0].error).toBe(refusal);
    // The failed save stays, with its error and its values, so that reopening the drawer restores them.
    expect(result.queue.entries).toEqual([{ ...health, state: 'failed', error: refusal }]);
    expect(queuedFor(result.queue, 'health').values).toEqual({ healthPath: '/up' });
    // It no longer waits (nothing is sent twice by itself), and saving the card again replaces it.
    expect(hasWaiting(result.queue)).toBe(false);
    const sent = [];
    await flush(result.queue, async item => sent.push(item));
    expect(sent).toEqual([]);
    expect(waiting(enqueue(result.queue, health)).map(item => item.card)).toEqual(['health']);
});

test('flush: another deployment started meanwhile, so the saves keep waiting in their order', async () => {
    const queue = [health, history, backup].reduce(enqueue, emptyQueue());
    const sent = [];
    const result = await flush(queue, async item => {
        sent.push(item.endpoint);
        throw Object.assign(new Error('A deployment is running.'), { code: 'deployment_running' });
    });
    // The first refusal stops the round: nothing is lost and nothing is sent into the next refusal.
    expect(sent).toEqual(['app/save']);
    expect(result.results).toEqual([]);
    expect(waiting(result.queue).map(item => item.card)).toEqual(['health', 'history', 'backup']);
    // The next round, after that deployment, sends them all.
    const next = await flush(result.queue, async () => ({}));
    expect(next.results.map(item => item.card)).toEqual(['health', 'history', 'backup']);
    expect(next.queue.entries).toEqual([]);
});

test('flush: a save of several requests stops at its first failure', async () => {
    const both = { card: 'bar', requests: [request('app/operations', { action: 'save' }), request('app/save', { env: 'A=1' })], values: {} };
    const sent = [];
    const result = await flush(enqueue(emptyQueue(), both), async item => {
        sent.push(item.endpoint);
        if (item.endpoint === 'app/operations') {
            throw new Error('refused');
        }
        return {};
    });
    expect(sent).toEqual(['app/operations']);
    expect(result.results[0]).toMatchObject({ card: 'bar', ok: false, answers: [] });
    expect((await flush(emptyQueue(), async () => ({}))).results).toEqual([]);
    expect((await flush(null, async () => ({}))).queue).toEqual({ entries: [] });
});
