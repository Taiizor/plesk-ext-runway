// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect, useRef } from 'react';
import { isBusy } from './hooks';

/**
 * What the change of a job's state means: "started" (it is queued or runs now and did not
 * before), "finished" (it was queued or running and has an end state now), or null. A job that
 * is first seen finished is nothing: it ended before anybody watched (a page that opens on an
 * old job must not report it again).
 */
export const jobTransition = (previous, next) => {
    const was = isBusy({ state: previous });
    const is = isBusy({ state: next });
    if (!was && is) {
        return 'started';
    }
    return was && !is && typeof next === 'string' && next !== '' ? 'finished' : null;
};

/**
 * One place that turns the state changes of a background job into a refresh and a toast
 * (docs/UI-REDESIGN.md section 9.5): the deployment of an application, the administrator's job
 * (toolchains, dependencies), the self-update.
 *
 *   const busy = useJobWatcher(job, {
 *       subject: siteId,                               // another subject: nothing to compare with
 *       onFinish: finished => { page.reload(); notify(...); },
 *       onStart: started => ...,
 *   });
 *
 * `job` is the job object of the API ({state, ...}) or null. Each transition is reported once;
 * the callbacks may change on every render. Returns whether the job is queued or running.
 *
 * `memory` ({subject, state}, kept by the caller) replaces the watcher's own memory of what it
 * compared last. A job that outlives the page (the administrator's job, lib/adminJob.js) passes
 * one that outlives the page too: the watcher of the next page compares with what the last one
 * saw, so a job that ends while the administrator moves between pages is reported once, by the
 * page that is open then, and a job that was already reported is not reported again.
 */
export const useJobWatcher = (job, { subject = null, onFinish = null, onStart = null, memory = null } = {}) => {
    const state = job && typeof job.state === 'string' ? job.state : null;
    const own = useRef({ subject, state: null });
    const seen = memory || own.current;
    const latest = useRef(null);
    latest.current = { job, onFinish, onStart, seen };

    useEffect(() => {
        const store = latest.current.seen;
        const previous = store.subject === subject ? store.state : null;
        store.subject = subject;
        store.state = state;
        const transition = jobTransition(previous, state);
        const { job: current, onFinish: finish, onStart: start } = latest.current;
        if (transition === 'finished' && finish) {
            finish(current);
        } else if (transition === 'started' && start) {
            start(current);
        }
    }, [state, subject]);

    return isBusy(job);
};

export default useJobWatcher;
