// Copyright 2026 Taiizor. Licensed under the MIT License.

import { jobRunning } from './appActions';

/**
 * The queue of saves that wait for a running deployment to end (docs/UI-REDESIGN.md section 7.7).
 * While a deployment runs the helper refuses every writer of the application. A save that does
 * not touch the process (a store-only endpoint, or a live change) is therefore held here instead
 * of being sent into the refusal: the drawer closes, the card says "Saves when the deployment
 * finishes." with "Cancel", and when the job is over, whether it succeeded or failed, the saves
 * are sent in the order they were queued. Saves that restart or build are never queued: their
 * effect was computed for a state the deployment is about to change.
 *
 * The queue is a plain value ({entries}); every function returns a new one. An entry is
 * {card, requests, values, state, error}: the card id, the requests of lib/saveModel.js, the
 * values of the form (so that reopening the drawer after a failure restores them), "queued" or
 * "failed", and the error of a failed one.
 */

export const emptyQueue = () => ({ entries: [] });

const entriesOf = queue => (queue && Array.isArray(queue.entries) ? queue.entries : []);

/**
 * Queues the save of a card. The queue holds at most one save per card: a second one replaces
 * the first at its place in the order (the newer values are the ones the user meant).
 */
export const enqueue = (queue, { card, requests, values = null }) => {
    const entry = { card, requests: Array.isArray(requests) ? requests : [], values, state: 'queued', error: null };
    const entries = entriesOf(queue);
    return entries.some(item => item.card === card)
        ? { entries: entries.map(item => (item.card === card ? entry : item)) }
        : { entries: [...entries, entry] };
};

/** Takes the save of a card out of the queue ("Cancel" on the card, or its drawer was saved again). */
export const cancel = (queue, card) => ({ entries: entriesOf(queue).filter(item => item.card !== card) });

/** The entry of a card, or null. */
export const queuedFor = (queue, card) => entriesOf(queue).filter(item => item.card === card)[0] || null;

/** The saves that still wait. A queued save counts as unsaved work for the leave guard. */
export const waiting = queue => entriesOf(queue).filter(item => item.state === 'queued');

export const hasWaiting = queue => waiting(queue).length > 0;

/** Whether the queue may be sent now: something waits and no deployment runs. */
export const readyToSend = (queue, status) => hasWaiting(queue) && !jobRunning(status && typeof status === 'object' ? status.deploy : null);

/**
 * Sends the waiting saves, one after the other, in the order they were queued:
 * resolves {queue, results}. results: [{card, ok, answers, error}], one per save, for the toasts.
 *
 * - send(request) posts one request and resolves the answer or rejects with the API error.
 * - A save that succeeded leaves the queue. A save that failed stays in it as "failed" with its
 *   error and its values: the card shows the error state and its drawer restores the values.
 * - A save refused because another deployment started meanwhile (error code
 *   "deployment_running") stays queued, and the rest waits with it: the order is kept.
 * - The requests of one save are sent in their order; the first failure stops that save.
 */
export const flush = async (queue, send) => {
    const results = [];
    let entries = entriesOf(queue);
    let blocked = false;
    for (const entry of entries.slice()) {
        if (entry.state !== 'queued' || blocked) {
            continue;
        }
        const answers = [];
        let failure = null;
        for (const request of entry.requests) {
            try {
                answers.push(await send(request));
            } catch (error) {
                failure = error || new Error('The save failed.');
                break;
            }
        }
        if (!failure) {
            entries = entries.filter(item => item !== entry);
            results.push({ card: entry.card, ok: true, answers, error: null });
        } else if (failure.code === 'deployment_running' && answers.length === 0) {
            blocked = true;
        } else {
            entries = entries.map(item => (item === entry ? { ...entry, state: 'failed', error: failure } : item));
            results.push({ card: entry.card, ok: false, answers, error: failure });
        }
    }
    return { queue: { entries }, results };
};
