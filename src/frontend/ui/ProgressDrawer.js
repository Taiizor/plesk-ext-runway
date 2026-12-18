// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Drawer, ProgressStep, Status, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { duration, toDate } from '../lib/fmt';
import { isolate } from '../lib/format';
import CodeText from './CodeText';
import { pageAnchor, returnFocus } from './focus';
import LiveRegion from './LiveRegion';
import LogViewer from './LogViewer';
import StatusBadge from './StatusBadge';

// i18n-keys: Common.job.queued Common.job.running Common.job.succeeded Common.job.failed

/** The elapsed time of a running job is updated this often. */
export const ELAPSED_TICK_MS = 1000;

const PHASES = ['queued', 'running', 'succeeded', 'failed'];
/** The ProgressStep status of each job state. */
export const STEP_STATUS = { queued: 'not_started', running: 'running', succeeded: 'done', failed: 'error' };

/**
 * Where a job is: "none" (no job: the action started none, or the job object is empty), one of
 * the helper's states queued, running, succeeded and failed, or "unknown" for a state this
 * version does not know (shown as a step with a warning, never as "nothing to build").
 */
export const jobPhase = job => {
    const state = job && typeof job.state === 'string' ? job.state : '';
    if (state === '' || state === 'none') {
        return 'none';
    }
    return PHASES.includes(state) ? state : 'unknown';
};

export const isRunning = phase => phase === 'queued' || phase === 'running';

/**
 * The steps to show: `steps` when the job reports phases ([{key, title, status, text}]: status a
 * ProgressStep status, text what the step says about itself), otherwise one step for the job
 * itself, titled `title`, with the job's state as its text (`textKey`, a locale key). No step
 * without a job.
 */
export const progressSteps = (job, { steps = null, title = null } = {}) => {
    const phase = jobPhase(job);
    if (Array.isArray(steps) && steps.length) {
        return steps;
    }
    if (phase === 'none') {
        return [];
    }
    return [{
        key: 'job',
        title,
        status: STEP_STATUS[phase] || 'warning',
        textKey: PHASES.includes(phase) ? `Common.job.${phase}` : null,
    }];
};

/**
 * Seconds since the job started (or was queued), up to its end or `now`; null without a start.
 * A finished job without an end time has no elapsed time either.
 */
export const elapsedSeconds = (job, now = Date.now()) => {
    const phase = jobPhase(job);
    if (phase === 'none') {
        return null;
    }
    const start = toDate(job.started_at) || toDate(job.queued_at);
    const end = isRunning(phase) ? new Date(now) : toDate(job.finished_at);
    if (!start || !end) {
        return null;
    }
    return Math.max(0, (end.getTime() - start.getTime()) / 1000);
};

/** "Elapsed time: 2 min 10 s", ticking while the job runs; on its own so that the log does not render every second. */
const Elapsed = ({ job, ticking }) => {
    const translate = useTranslate();
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!ticking) {
            return undefined;
        }
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS);
        return () => clearInterval(timer);
    }, [ticking]);
    const seconds = elapsedSeconds(job, now);
    if (seconds === null) {
        return null;
    }
    return <div className="rw-secondary" data-rw-elapsed="">{translate('Task.progress.elapsed', { time: isolate(duration(seconds)) })}</div>;
};

Elapsed.propTypes = {
    job: PropTypes.object,
    ticking: PropTypes.bool.isRequired,
};

/**
 * The progress of a long job (docs/UI-REDESIGN.md sections 3.2, 8.1 and 9.4): a deployment, a
 * toolchain or dependency installation, an update. A plain library Drawer (placed at the end:
 * the library's RTL stylesheet mirrors it) with the job's steps as ProgressStep elements, the
 * elapsed time and the log, and the closing actions in its body. Not the library's `progress`
 * mode, which replaces the children with its own list and closes the drawer by itself.
 *
 * It never closes by itself: only `onClose` (its Close button, the header's close button, Esc,
 * the backdrop) closes it, and closing does not stop the job, which the drawer says while the job
 * runs. When the action started no job (`job` null or "none") it says so instead (`noJob`,
 * default "The application was started. There was nothing to build."). At the end: `failed`
 * (default "The deployment failed.") with the job's message, or `succeeded` when given; "View full
 * log" with `onViewLog`; `actions` ("Open site") before Close. While open it holds the page's
 * live region (an overlay is modal for assistive technology): the finished job's toast is said
 * there. The drawer itself announces nothing, so the end of a job is not said twice. `details`
 * stands under the elapsed time (the job drawer: when an ended job ran).
 *
 * The focus is not dropped when it closes (section 11.1): where the library cannot give it back
 * to the element that had it (that element is disabled now, as the button that started the job,
 * or gone, or there was none: a drawer opened by its address), the element that
 * `focusAfterClose()` returns takes it, and without one the page's content area (ui/focus.js).
 */
const ProgressDrawer = ({
    isOpen, title, job = null, steps = null, stepTitle = null, log = '', logLabel = null, succeeded = null, failed = null, noJob = null,
    onViewLog = null, actions = null, details = null, focusAfterClose = null, onClose, size = 'md',
}) => {
    const phase = jobPhase(job);
    const running = isRunning(phase);
    const list = progressSteps(job, { steps, title: stepTitle || title });
    const content = useRef(null);
    const shown = useRef(false);
    const target = useRef(focusAfterClose);
    target.current = focusAfterClose;
    useEffect(() => {
        if (isOpen) {
            shown.current = true;
            return undefined;
        }
        if (!shown.current) {
            return undefined;
        }
        // The library is still animating the drawer closed: a focus inside it has no place.
        const closing = content.current && typeof content.current.closest === 'function' ? content.current.closest('[role="dialog"]') : null;
        return returnFocus(() => (target.current && target.current()) || pageAnchor(), { closing });
    }, [isOpen]);
    return (
        <Drawer isOpen={isOpen} title={title} placement="right" size={size} onClose={onClose} className="rw-overlay" data-rw-progress={phase}>
            <div className="rw-progress" ref={content}>
                {phase === 'none' ? (
                    <p className="rw-progress__result" data-rw-result="none">{noJob || <Translate content="Task.progress.noJob" />}</p>
                ) : (
                    <Fragment>
                        <div className="rw-progress__steps" role="list">
                            {list.map(step => {
                                const text = step.text || (step.textKey ? <Translate content={step.textKey} /> : null);
                                // A Status of the library is taken as it is: anything else the step wraps
                                // in a Status of its own, which would be a live region (section 8.8).
                                return (
                                    <ProgressStep
                                        key={step.key}
                                        role="listitem"
                                        title={step.title}
                                        status={step.status}
                                        statusText={text ? <Status role={undefined}>{text}</Status> : undefined}
                                    />
                                );
                            })}
                        </div>
                        <Elapsed job={job} ticking={isOpen && running} />
                        {details}
                        {running ? <div className="rw-secondary"><Translate content="Task.progress.keepsRunning" /></div> : null}
                        {phase === 'failed' ? (
                            <div className="rw-progress__result" data-rw-result="failed">
                                <StatusBadge intent="danger">{failed || <Translate content="Task.progress.failed" />}</StatusBadge>
                                {job.message ? <CodeText block lang={null}>{String(job.message)}</CodeText> : null}
                            </div>
                        ) : null}
                        {phase === 'succeeded' && succeeded ? (
                            <div className="rw-progress__result" data-rw-result="succeeded">
                                <StatusBadge intent="success">{succeeded}</StatusBadge>
                            </div>
                        ) : null}
                        <LogViewer text={log || ''} live={running} label={logLabel} />
                    </Fragment>
                )}
                <div className="rw-cluster rw-progress__actions">
                    {onViewLog && phase !== 'none' ? (
                        <Button data-rw-action="view-log" className="rw-target" onClick={onViewLog}><Translate content="Task.progress.viewLog" /></Button>
                    ) : null}
                    {actions}
                    <Button className="rw-target" onClick={onClose} data-rw-close="">
                        <Translate content="Common.close" />
                    </Button>
                </div>
                {isOpen ? <LiveRegion /> : null}
            </div>
        </Drawer>
    );
};

ProgressDrawer.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    title: PropTypes.node.isRequired,
    job: PropTypes.shape({
        state: PropTypes.string,
        queued_at: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        started_at: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        finished_at: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        message: PropTypes.string,
    }),
    steps: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string.isRequired,
        title: PropTypes.node.isRequired,
        status: PropTypes.oneOf(['not_started', 'running', 'done', 'warning', 'error', 'canceled']).isRequired,
        text: PropTypes.node,
    })),
    stepTitle: PropTypes.node,
    log: PropTypes.string,
    logLabel: PropTypes.node,
    succeeded: PropTypes.node,
    failed: PropTypes.node,
    noJob: PropTypes.node,
    onViewLog: PropTypes.func,
    actions: PropTypes.node,
    details: PropTypes.node,
    focusAfterClose: PropTypes.func,
    onClose: PropTypes.func.isRequired,
    size: PropTypes.oneOf(['sm', 'md', 'lg']),
};

export default ProgressDrawer;
