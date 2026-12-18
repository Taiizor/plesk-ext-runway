// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useState } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import {
    ADMIN_JOB, LOG_LINES_CLOSED, LOG_LINES_OPEN, adminJobMemory, expectJob, jobIndicator, rememberJob, seenJob,
} from './adminJob';
import { jobTitle } from './format';
import { useLatest, usePolling } from './hooks';
import { ADMIN_JOB_POLL_MS, POLL_BUSY_MS } from './intervals';
import { useJobWatcher } from './useJobWatcher';
import { useNotify } from './useNotify';
import { useUrlState } from './useUrlState';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

const snapshotOf = memory => ({ job: memory.job, log: memory.log, loaded: memory.loaded, seen: memory.seen });

/**
 * The administrator's background job on the three pages of RunwayNav (docs/UI-REDESIGN.md sections
 * 2.2, 2.3, 8.1 and 9.4): one implementation of what the job panel of Toolchains and the updater
 * of the home did each for themselves.
 *
 *   const adminJob = useAdminJob(api, { enabled: isAdmin, params: URL_PARAMS.toolchains, onFinish: () => toolchains.reload() });
 *   <PageShell nav={<RunwayNav active="toolchains" job={adminJob.job} jobSeen={adminJob.seen} onOpenJob={adminJob.openDrawer} />}>
 *   <JobDrawer isOpen={adminJob.open} job={adminJob.job} log={adminJob.log} onClose={adminJob.closeDrawer} />
 *   api.post('toolchain', ...).then(result => adminJob.started(result.job));
 *
 * RunwayNav takes the job itself and `seen` (it derives the indicator, lib/adminJob.js
 * jobIndicator()); `indicator` is that same value for a page that needs it (Toolchains: "View job"
 * in the toolbar only when the navigation shows nothing).
 *
 * - The job is polled from GET api/job (every ADMIN_JOB_POLL_MS, every POLL_BUSY_MS while it runs;
 *   paused in a hidden tab as every poll), with a long log tail only while the drawer is open. A
 *   failed poll keeps what is known: the self-update replaces the extension's files while it runs.
 * - The drawer is the URL parameter `job` of the page (`params` must have it), through
 *   useUrlState (section 2.2): on the page the document was loaded with, opening pushes one entry
 *   and closing goes back; on a page reached through a Runway link it opens and closes in place
 *   (overlaysPush() of lib/router.js), because a step back there would reload the document. When it
 *   closes, the focus goes back to what opened it, else to the job indicator (ui/JobDrawer.js).
 * - The end of a run is one toast, "Finished: ..." or "Failed: ...", said by the page's live region
 *   (inside the open drawer, when it is open), and then onFinish(job). The memory of the page
 *   session (lib/adminJob.js) makes that once, also when the run ends while the administrator
 *   moves to another page; the drawer stays open on the result.
 * - started(job) is for the page that started a run: the drawer opens on it at once, and `seen` is
 *   true from its placeholder on (before the first poll brings the run itself). The page says
 *   nothing else about the start: the drawer is the answer. started(job, changes) also closes the
 *   overlay the run was started from (the install drawer of Toolchains: {task: null}) in the same
 *   step, which replaces the entry: the job drawer takes the place of the closed one, so closing
 *   the job drawer does not step back into the overlay that started the run.
 *
 * Without `enabled` (a customer, or the role is not known yet) nothing is requested.
 */
export const useAdminJob = (api, { enabled = true, params, onFinish = null } = {}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [url, setUrl] = useUrlState(params);
    const open = Boolean(enabled && url.job);
    const [snapshot, setSnapshot] = useState(() => snapshotOf(adminJobMemory));
    const begin = useLatest();

    const refresh = useCallback(() => {
        if (!enabled) {
            return Promise.resolve(null);
        }
        const current = begin();
        return api.get('job', { job: ADMIN_JOB, lines: open ? LOG_LINES_OPEN : LOG_LINES_CLOSED }).then(result => {
            if (!current() || !isObject(result)) {
                return null;
            }
            const { log, ...job } = result;
            rememberJob(adminJobMemory, job, typeof log === 'string' ? log : '');
            setSnapshot(snapshotOf(adminJobMemory));
            return job;
        }, () => null);
    }, [api, enabled, open, begin]);

    const job = snapshot.job;
    const busy = useJobWatcher(job, {
        subject: ADMIN_JOB,
        memory: adminJobMemory.watch,
        onFinish: finished => {
            const title = jobTitle(translate, finished) || translate('Nav.jobTitle');
            if (finished.state === 'succeeded') {
                notify.success(translate('Toolchains.jobDone', { title }));
            } else if (finished.state === 'failed') {
                notify.danger(translate('Toolchains.jobFailed', { title, message: finished.message || '' }));
            }
            if (onFinish) {
                onFinish(finished);
            }
        },
    });

    // The first answer on every page (the memory shows the last one meanwhile), and the long log
    // when the drawer opens.
    useEffect(() => {
        refresh();
    }, [refresh]);

    const poke = usePolling(refresh, busy ? POLL_BUSY_MS : ADMIN_JOB_POLL_MS, enabled);

    const openDrawer = useCallback(() => setUrl({ job: true }), [setUrl]);
    const closeDrawer = useCallback(() => setUrl({ job: null }), [setUrl]);

    /** A run that this page started: the drawer opens on it (in place of the overlay `changes` closes), and the poll follows it at once. */
    const started = useCallback((startedJob = null, changes = null) => {
        // A poll that was sent before the run started would bring back the run before it.
        begin();
        expectJob(adminJobMemory, startedJob);
        setSnapshot(snapshotOf(adminJobMemory));
        poke();
        if (isObject(changes)) {
            setUrl({ ...changes, job: true }, { history: 'replace' });
        } else {
            openDrawer();
        }
    }, [begin, poke, openDrawer, setUrl]);

    const seen = seenJob(adminJobMemory, job);
    return {
        job,
        log: snapshot.log,
        loaded: snapshot.loaded,
        busy,
        seen,
        indicator: enabled ? jobIndicator(job, seen) : null,
        open,
        openDrawer,
        closeDrawer,
        started,
        refresh,
        poke,
    };
};

export default useAdminJob;
