// Copyright 2026 Taiizor. Licensed under the MIT License.

import { isObject } from '../../lib/format';

/**
 * What the task drawers of the application page share (docs/UI-REDESIGN.md section 3.2): the job a
 * request started, as the page's status shows it at once.
 */

/**
 * The job an answer names: the job object, or {job, state: "queued"} for its name ("deploy-12"),
 * null when the request started none.
 */
export const jobOf = result => {
    if (isObject(result) && isObject(result.job)) {
        return result.job;
    }
    return isObject(result) && typeof result.job === 'string' && result.job !== '' ? { job: result.job, state: 'queued' } : null;
};

/**
 * After a request that may have started a job (a download, a sample that starts): the hero shows
 * the job at once and the status is read again; the progress drawer takes the place of the task's
 * (the same history entry: Back leaves both), or the task closes. In the console (`progress`
 * false) the task closes: its header shows the job inline and nothing opens by itself (section
 * 6.4). Returns the job or null.
 */
export const afterJob = (app, result, setUrl, { progress = true } = {}) => {
    const job = jobOf(result);
    if (job) {
        app.setStatus(prev => ({ ...(prev || {}), deploy: job }));
    }
    app.refreshStatus();
    setUrl({ task: job && progress ? 'progress' : null }, { history: 'replace', force: true });
    return job;
};
