// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { clearDraft, draftKey, saveDraft } from '../lib/draftStore';
import { cancel as cancelEntry, emptyQueue, enqueue as enqueueEntry, flush, hasWaiting, queuedFor, readyToSend } from '../lib/saveQueue';
import { useLeaveGuard } from '../lib/useLeaveGuard';
import { useNotify } from '../lib/useNotify';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The saves of the application page that wait for a running deployment (docs/UI-REDESIGN.md
 * section 7.7, lib/saveQueue.js): a card whose save does not touch the process queues it while a
 * deployment runs; the card says "Saves when the deployment finishes." with "Cancel", and the
 * leave guard counts it as unsaved work. When the status no longer reports the deployment
 * (succeeded or failed), the saves are sent in the order they were queued, each with its toast; a
 * failure puts the card into the error state and keeps the values as the drawer's draft, which
 * its next opening offers. A save refused because another deployment started meanwhile waits on.
 *
 * Returns {queue, enqueue({card, requests, values}), cancel(card), entryOf(card)}.
 */
export const useSaveQueue = ({ api, status, siteId, onSent = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [queue, setQueue] = useState(emptyQueue);
    const sending = useRef(false);
    const latest = useRef(null);
    latest.current = { api, siteId, onSent };
    useLeaveGuard(hasWaiting(queue));

    const enqueue = useCallback(entry => setQueue(prev => enqueueEntry(prev, entry)), []);
    // "Cancel" of a waiting save, "Discard" of a failed one: its values go too (the draft its drawer would offer).
    const cancel = useCallback(card => {
        setQueue(prev => {
            const entry = queuedFor(prev, card);
            if (entry && entry.state === 'failed') {
                clearDraft(draftKey('', latest.current.siteId || '', `card:${card}`));
            }
            return cancelEntry(prev, card);
        });
    }, []);
    const entryOf = useCallback(card => queuedFor(queue, card), [queue]);

    const ready = readyToSend(queue, status);
    useEffect(() => {
        if (!ready || sending.current) {
            return;
        }
        sending.current = true;
        const snapshot = queue;
        const current = latest.current;
        flush(snapshot, request => current.api.post(request.endpoint, request.body)).then(({ queue: sent, results }) => {
            sending.current = false;
            // Entries queued or cancelled while the saves were on their way keep that change.
            setQueue(prev => ({
                entries: sent.entries.filter(entry => prev.entries.some(item => item.card === entry.card))
                    .concat(prev.entries.filter(item => snapshot.entries.indexOf(item) === -1)),
            }));
            results.forEach(result => {
                if (result.ok) {
                    const answer = result.answers[result.answers.length - 1];
                    notify.success(isObject(answer) && typeof answer.message === 'string' && answer.message ? answer.message : translate('Domain.messages.saved'));
                    return;
                }
                const entry = snapshot.entries.filter(item => item.card === result.card)[0];
                if (entry && entry.values) {
                    saveDraft(draftKey('', current.siteId || '', `card:${result.card}`), entry.values);
                }
                notify.error(result.error);
            });
            if (results.length && current.onSent) {
                current.onSent(results);
            }
        });
    }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

    return { queue, enqueue, cancel, entryOf };
};

export default useSaveQueue;
