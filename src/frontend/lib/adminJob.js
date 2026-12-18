// Copyright 2026 Taiizor. Licensed under the MIT License.

import { k } from './keys';

/**
 * The administrator's background job (docs/UI-REDESIGN.md sections 2.3, 8.1 and 9.4): the one job
 * slot of the helper ("admin") that toolchain installations and updates, the build and isolation
 * dependencies and the self-update of Runway share. Pure rules, and what the page session knows of
 * the job: the bundle stays loaded while the administrator moves between Applications, Toolchains
 * and Server, so the next page shows the job at once and a job that ends during the move is
 * reported once (lib/useAdminJob.js). A reload starts with nothing.
 */

/** The job of the API (GET api/job?job=admin). */
export const ADMIN_JOB = 'admin';

/** Lines of the log a poll asks for while the drawer is open, and while it is closed (the API's minimum). */
export const LOG_LINES_OPEN = 400;
export const LOG_LINES_CLOSED = 10;

const PHASES = ['queued', 'running', 'succeeded', 'failed'];

/** The words of each phase (the existing job states of the progress drawer). */
export const PHASE_KEYS = {
    queued: k('Common.job.queued'),
    running: k('Common.job.running'),
    succeeded: k('Common.job.succeeded'),
    failed: k('Common.job.failed'),
};

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** "none" (no job), one of the helper's states, or "unknown" for a state this version does not know. */
export const adminJobPhase = job => {
    const state = isObject(job) && typeof job.state === 'string' ? job.state : '';
    if (state === '' || state === 'none') {
        return 'none';
    }
    return PHASES.indexOf(state) !== -1 ? state : 'unknown';
};

export const isRunningPhase = phase => phase === 'queued' || phase === 'running';

/**
 * What tells two runs of the job apart: the time it was queued (the helper writes it with every
 * start); null for a job without one (the answer of the request that started it says only
 * "admin", so the page holds a placeholder until the first poll).
 */
export const jobKey = job => {
    if (!isObject(job)) {
        return null;
    }
    const stamp = job.queued_at || job.started_at || null;
    return stamp === null ? null : String(stamp);
};

/**
 * The memory of the page session: the last answer and its log, the runs this session saw queued or
 * running (only those show their result in the navigation after they ended), whether a run that
 * this session started is expected, what the job watcher compared last (useJobWatcher's
 * `memory`, so that the end of a run is reported once, whichever page is open when it ends), and
 * whether the user is an administrator (adminRole(); null until the first api/context answer).
 */
export const createJobMemory = () => ({
    job: null,
    log: '',
    loaded: false,
    seen: [],
    expect: false,
    watch: { subject: ADMIN_JOB, state: null },
    admin: null,
});

export const adminJobMemory = createJobMemory();

/**
 * Whether the user is an administrator (the navigation, the job and the administrator's parts of
 * the three pages): the page's api/context answer, and until it arrives the last answer of this
 * page session, so that the next page has its navigation from its first frame instead of moving
 * its content down when the answer comes (a user changes their role only with a new document).
 * False while nothing is known: a customer is never shown the administrator's parts.
 */
export const adminRole = (context, memory = adminJobMemory) => {
    if (isObject(context)) {
        memory.admin = Boolean(context.isAdmin);
    }
    return memory.admin === true;
};

/** Forgets everything (tests). */
export const resetJobMemory = (memory = adminJobMemory) => {
    Object.assign(memory, createJobMemory());
};

const SEEN_LIMIT = 20;

/**
 * Takes an answer into the memory: `log` is the log tail that came with it (undefined keeps the
 * one before). A run that is queued or running is "seen"; so is the first run that arrives after
 * this session started one (a short job can end before the first poll). Returns the memory.
 */
export const rememberJob = (memory, job, log) => {
    const answer = isObject(job) ? job : null;
    memory.job = answer;
    memory.loaded = true;
    if (typeof log === 'string') {
        memory.log = log;
    }
    const key = jobKey(answer);
    if (key !== null && (isRunningPhase(adminJobPhase(answer)) || memory.expect)) {
        memory.expect = false;
        if (memory.seen.indexOf(key) === -1) {
            memory.seen = memory.seen.concat(key).slice(-SEEN_LIMIT);
        }
    }
    return memory;
};

/** A run that this session started: a placeholder until the first poll brings the job itself. */
export const expectJob = (memory, job = null) => {
    memory.expect = true;
    const placeholder = isObject(job) && typeof job.state === 'string' ? job : { state: 'queued' };
    memory.job = placeholder;
    memory.loaded = true;
    memory.log = '';
    return memory;
};

/**
 * Whether this session saw the run queued or running, or started it: the placeholder of a run
 * that this session started (expectJob(), no key until the first poll) counts, so that the page
 * follows its own run from the first moment (the updater does not offer "Update now" again, with
 * "Another job is running", for the run it has just started).
 */
export const seenJob = (memory, job) => {
    const key = jobKey(job);
    if (key === null) {
        return Boolean(memory.expect && job && job === memory.job);
    }
    return memory.seen.indexOf(key) !== -1;
};

/**
 * The job indicator of RunwayNav: null (nothing to show), or {phase, intent, progress, stateKey}.
 * A run that is queued or running always shows, with progress. A run that ended shows its
 * result only when this session saw it run, so that the administrator can open its log again
 * after closing the drawer, on any of the three pages, until the next reload; an old run is
 * reached through ?job=1 and the "View job" button of Toolchains.
 */
export const jobIndicator = (job, seen = false) => {
    const phase = adminJobPhase(job);
    if (isRunningPhase(phase)) {
        return { phase, intent: 'info', progress: true, stateKey: PHASE_KEYS[phase] };
    }
    if ((phase === 'succeeded' || phase === 'failed') && seen) {
        return { phase, intent: phase === 'succeeded' ? 'success' : 'danger', progress: false, stateKey: PHASE_KEYS[phase] };
    }
    return null;
};

/** Whether a job ended (succeeded, failed, or a state this version does not know) and so has a log to read. */
export const hasEnded = job => {
    const phase = adminJobPhase(job);
    return phase !== 'none' && !isRunningPhase(phase);
};
