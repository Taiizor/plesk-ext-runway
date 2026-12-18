// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { runBulk } from '../lib/bulk';
import { number } from '../lib/fmt';
import { k } from '../lib/keys';
import { useLeaveGuard } from '../lib/useLeaveGuard';
import { addToast, ToastContext, useNotify } from '../lib/useNotify';

/** What a failed row says until its next action: the server's sentence when it has a code, else the helper's text. */
const rowError = (result, generic) => (result.code && result.error ? { message: result.error, code: result.code } : { message: generic, details: result.error || null });

/**
 * The bulk actions of the home (docs/UI-REDESIGN.md section 2.3): lib/bulk.js runBulk() with the
 * page around it.
 *
 * - run: null, or {op, total, done, succeeded, failed, inflight, cancelling} while a batch runs:
 *   "Done: 40 of 300" in the toolbar, the chunk in flight as the list's loading rows. The live
 *   region says the progress after every chunk but the last (the end has its toast).
 * - start(op, ids): sends the batch in sequential chunks (10, or 5 for Build & restart, whose
 *   next chunk waits for the deploy jobs of the last one); resolves the result of runBulk().
 * - cancel(): "Cancel the rest" stops before the next chunk; the chunk in flight completes on the
 *   server.
 * - errors: {id: {message, code, details}} of the rows that failed, kept until the row's next
 *   action (forget(id)) or the next batch that includes it; failedIds: the rows of the last batch
 *   that failed ("Show failed (N)").
 * - dismissToast(): takes the toast of failures away; the list calls it when it shows the failed
 *   rows.
 *
 * While a batch runs, leaving the page asks first ("Leave while applications are being
 * processed?", "The remaining applications are not processed."), and that holds: "Leave", or the
 * list going away by any other way, stops the batch before its next chunk (the chunk in flight
 * completes on the server). The end is one toast: "Done: N of N"; or, when some failed, "Failed: N
 * of M" (M: the applications that were processed) with "Show failed (N)", a toast that stays
 * until it is closed, the next batch starts, the list shows the failed rows or the list goes away
 * (a toast with an action does not close by itself, section 8.4; its action needs the list). A
 * batch that was stopped ("Cancel the rest", leaving the page) says that first ("Cancelled. Done:
 * 10 of 60"), followed by its failures when there are any. After the list has gone, onFinished is
 * not called and a toast has no action. The numbers are formatted for the panel's language
 * (lib/fmt.js, section 8.7).
 */
export const useBulk = ({ api, onFinished = null, onShowFailed = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    // The panel's toaster, for the end of a batch after the list has gone: then the page's live
    // region has gone with it, so the toast has to speak for itself (its own role="status").
    const toaster = useRef(null);
    toaster.current = useContext(ToastContext);
    const [run, setRun] = useState(null);
    const [errors, setErrors] = useState({});
    const [failedIds, setFailedIds] = useState([]);
    const cancelled = useRef(false);
    const running = useRef(false);
    const toast = useRef(null);
    // Whether the list is still there: a batch that ends after it has gone reports without the list.
    const mounted = useRef(true);
    const stop = useCallback(() => {
        cancelled.current = true;
    }, []);
    useLeaveGuard(Boolean(run), { title: k('Home.bulk.leaveTitle'), message: k('Home.bulk.leave'), onLeave: stop });

    const dismissToast = useCallback(() => {
        notify.dismiss(toast.current);
        toast.current = null;
    }, [notify]);

    // The list goes away (any way out of the page, also one the leave guard does not see): the
    // batch stops before its next chunk, and the toast of failures goes, because its "Show failed"
    // belongs to the list.
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            cancelled.current = true;
            notify.dismiss(toast.current);
            toast.current = null;
        };
    }, [notify]);

    const forget = useCallback(id => {
        setErrors(prev => {
            if (!Object.prototype.hasOwnProperty.call(prev, id)) {
                return prev;
            }
            const next = { ...prev };
            delete next[id];
            return next;
        });
    }, []);

    const start = useCallback((op, ids) => {
        // A held Enter key or a double press must not start a second batch.
        if (running.current || !ids.length) {
            return Promise.resolve(null);
        }
        running.current = true;
        cancelled.current = false;
        dismissToast();
        setErrors(prev => {
            const next = { ...prev };
            ids.forEach(id => {
                delete next[id];
            });
            return next;
        });
        setFailedIds([]);
        setRun({ op, total: ids.length, done: 0, succeeded: 0, failed: 0, inflight: [], cancelling: false });
        return runBulk({
            op,
            ids,
            post: (chunk, operation) => {
                setRun(prev => (prev ? { ...prev, inflight: chunk } : prev));
                return api.post('bulk-control', { site_ids: chunk, op: operation });
            },
            status: id => api.get('app/status', { site_id: id }),
            onProgress: progress => {
                setRun(prev => (prev ? { ...prev, ...progress, inflight: [] } : prev));
                // The toolbar's "Done: 40 of 300" is said too; the end is said by its toast.
                if (mounted.current && !cancelled.current && progress.done < progress.total) {
                    notify.announce(translate('Ui.doneOf', { done: number(progress.done), total: number(progress.total) }));
                }
            },
            isCancelled: () => cancelled.current,
        }).then(result => {
            running.current = false;
            const failedCount = result.failedResults.length;
            const failedIntent = result.succeeded > 0 ? 'warning' : 'danger';
            // What was done: a stopped batch says so first; the failures count what was processed.
            const cancelledText = result.cancelled ? translate('Home.bulk.cancelled', { done: number(result.done), total: number(result.total) }) : null;
            const failedText = failedCount ? translate('Home.bulk.partial', { failed: number(failedCount), total: number(result.done) }) : null;
            if (!mounted.current) {
                // The page was left: say what was done, without the list's actions.
                let ending = { intent: 'success', message: translate('Ui.doneOf', { done: number(result.done), total: number(result.total) }) };
                if (cancelledText) {
                    ending = { intent: failedText ? failedIntent : 'info', message: failedText ? `${cancelledText} ${failedText}` : cancelledText };
                } else if (failedText) {
                    ending = { intent: failedIntent, message: failedText };
                }
                addToast(toaster.current, ending);
                return result;
            }
            setRun(null);
            const generic = translate('Ui.helperError');
            const failed = {};
            result.failedResults.forEach(item => {
                failed[item.id] = rowError(item, generic);
            });
            setErrors(prev => ({ ...prev, ...failed }));
            const failedList = result.failedResults.map(item => item.id);
            setFailedIds(failedList);
            if (failedText) {
                toast.current = notify(failedIntent, (
                    <span className="rw-toast" data-rw-bulk-result={result.cancelled ? 'cancelled' : 'failed'}>
                        {cancelledText ? <span>{cancelledText}</span> : null}
                        <span>{failedText}</span>
                        {onShowFailed ? (
                            <span>
                                <Button className="rw-target" data-rw-action="show-failed" onClick={() => onShowFailed(failedList)}>
                                    <Translate content="Home.bulk.failed" params={{ count: number(failedCount) }} />
                                </Button>
                            </span>
                        ) : null}
                    </span>
                ), { sticky: true });
            } else if (cancelledText) {
                notify.info(cancelledText);
            } else {
                notify.success(translate('Ui.doneOf', { done: number(result.done), total: number(result.total) }));
            }
            if (onFinished) {
                onFinished(result);
            }
            return result;
        }, error => {
            // runBulk() itself does not fail on a chunk; this is a defect of the page.
            running.current = false;
            if (mounted.current) {
                setRun(null);
            }
            notify.error(error);
            return null;
        });
    }, [api, translate, notify, dismissToast, onFinished, onShowFailed]);

    const cancel = useCallback(() => {
        cancelled.current = true;
        setRun(prev => (prev ? { ...prev, cancelling: true } : prev));
    }, []);

    return { run, start, cancel, errors, failedIds, forget, dismissToast };
};

export default useBulk;
