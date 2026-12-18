// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, List, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { bytes, duration, UNKNOWN } from '../../lib/fmt';
import { isObject } from '../../lib/format';
import { LIST_WIDTHS } from '../../lib/home';
import { ACTIVITY_EVENTS, deploymentTitleKey, releaseMismatch, rollbackOffer } from '../../lib/operations';
import CodeText from '../../ui/CodeText';
import DisabledReason from '../../ui/DisabledReason';
import InlineNotice from '../../ui/InlineNotice';
import Quantity from '../../ui/Quantity';
import LogViewer from '../../ui/LogViewer';
import StatusBadge from '../../ui/StatusBadge';
import Time from '../../ui/Time';
import { icon } from '../../ui/icons';
import { useUid } from '../../ui/uid';
import { toolchainLabel } from '../labels';
import { EVENT_PREFIX } from '../operationTexts';
import { REASON_TEXT, VALUE_TEXT } from '../texts';

const text = value => (value === null || value === undefined ? '' : String(value));
const RESULT_INTENT = { succeeded: 'success', failed: 'danger', running: 'info', queued: 'info' };
/** The audit events this version names (an event of a newer helper shows as code). */
const KNOWN_EVENTS = ACTIVITY_EVENTS;

/** A label and its value as two elements (a fact, never one sentence). */
const Fact = ({ label, children }) => (
    <span className="rw-fact">
        <span className="rw-fact__label"><Translate content={label} /></span>
        <span className="rw-fact__value">{children}</span>
    </span>
);

Fact.propTypes = {
    label: PropTypes.string.isRequired,
    children: PropTypes.node,
};

/**
 * One deployment record: its kind (the title of its job), its result, when it ran (relative, the
 * exact times when it is open), how long it took and who started it; "View log" opens the record's
 * stored log in the log viewer (`onViewLog(id)`: the logs task with `source=deployment`, WP3.5), or,
 * without it, below the row (`loadLog(id)` resolves the record with its `log`), with the record's
 * message, and closes it again. The button is named with the record (its kind and time).
 */
const DeploymentRow = ({ entry, loadLog = null, onViewLog = null }) => {
    const id = useUid('deployment');
    const [open, setOpen] = useState(false);
    const [log, setLog] = useState(null);
    const titleKey = deploymentTitleKey(entry);
    const state = text(entry.state);
    const load = () => {
        setLog({ state: 'loading' });
        Promise.resolve(loadLog(entry.id)).then(record => {
            setLog({ state: 'ready', text: isObject(record) ? text(record.log) : '' });
        }, error => setLog({ state: 'error', error }));
    };
    const toggle = () => {
        if (onViewLog) {
            onViewLog(entry.id);
            return;
        }
        if (open) {
            setOpen(false);
            return;
        }
        setOpen(true);
        if (!log || log.state === 'error') {
            load();
        }
    };
    return (
        <li className="rw-ops-row" data-rw-deployment={entry.id} data-rw-result={state}>
            <div className="rw-ops-row__head">
                <span className="rw-ops-row__title" id={`${id}-title`}>
                    {titleKey ? <Translate content={titleKey} /> : <CodeText>{text(entry.mode)}</CodeText>}
                </span>
                {VALUE_TEXT.job[state] ? (
                    <StatusBadge intent={RESULT_INTENT[state]}><Translate content={VALUE_TEXT.job[state]} /></StatusBadge>
                ) : <CodeText>{state}</CodeText>}
            </div>
            <div className="rw-ops-row__facts">
                <span id={`${id}-time`}><Time value={entry.finished_at || entry.started_at} /></span>
                {typeof entry.duration_seconds === 'number' ? <Fact label="Card.history.duration">{duration(entry.duration_seconds)}</Fact> : null}
                {entry.actor ? <Fact label="Card.history.by"><bdi>{text(entry.actor)}</bdi></Fact> : null}
            </div>
            <div className="rw-cluster">
                <Button
                    ghost
                    className="rw-target"
                    id={`${id}-view`}
                    aria-expanded={onViewLog ? undefined : (open ? 'true' : 'false')}
                    aria-labelledby={`${id}-view ${id}-title ${id}-time`}
                    onClick={toggle}
                    data-rw-action="view-log"
                >
                    <Translate content="Operations.viewLog" />
                </Button>
            </div>
            {open ? (
                <div className="rw-stack rw-ops-row__detail" data-rw-record-log={entry.id}>
                    <div className="rw-ops-row__facts">
                        {entry.started_at ? <Fact label="Common.jobStarted"><Time value={entry.started_at} mode="absolute" /></Fact> : null}
                        {entry.finished_at ? <Fact label="Common.jobFinished"><Time value={entry.finished_at} mode="absolute" /></Fact> : null}
                    </div>
                    {entry.message ? <Fact label="Common.jobMessage"><CodeText lang={null}>{text(entry.message)}</CodeText></Fact> : null}
                    {log && log.state === 'loading' ? <p className="rw-secondary" role="status"><Translate content="Common.loading" /></p> : null}
                    {log && log.state === 'error' ? <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} error={log.error} onRetry={load} /> : null}
                    {log && log.state === 'ready' ? <LogViewer text={log.text} height="md" /> : null}
                </div>
            ) : null}
        </li>
    );
};

DeploymentRow.propTypes = {
    entry: PropTypes.object.isRequired,
    loadLog: PropTypes.func,
    onViewLog: PropTypes.func,
};

/** "Recent deployments": the records of the history, newest first ("No deployments yet." while there is none). */
export const DeploymentList = ({ history, loadLog = null, onViewLog = null }) => {
    const titleId = useUid('deployments');
    const rows = (Array.isArray(history) ? history : []).filter(entry => isObject(entry) && entry.id);
    return (
        <section className="rw-stack rw-ops-section" aria-labelledby={titleId} data-rw-list="deployments">
            <h3 className="rw-ops-section__title" id={titleId}><Translate content="Card.history.recent" /></h3>
            {rows.length ? (
                <ul className="rw-ops-list" role="list">
                    {rows.map(entry => <DeploymentRow key={entry.id} entry={entry} loadLog={loadLog} onViewLog={onViewLog} />)}
                </ul>
            ) : <p className="rw-secondary" data-rw-empty=""><Translate content="Card.history.empty" /></p>}
        </section>
    );
};

DeploymentList.propTypes = {
    history: PropTypes.array,
    loadLog: PropTypes.func,
    onViewLog: PropTypes.func,
};

/**
 * "Activity": the audit events of the application (the newest `limit`), each its name, its time and who started it.
 * `title`: with its own heading (the drawer of the history; the Deployments tab of the console names it in its switch,
 * `labelledBy`); `onMore`: "Show more" below the list while it holds more events than it shows.
 */
export const ActivityList = ({ events, limit = 20, title = true, labelledBy = null, onMore = null }) => {
    const titleId = useUid('activity');
    const all = (Array.isArray(events) ? events : []).filter(event => isObject(event) && event.id);
    const rows = all.slice(0, limit);
    return (
        <section className="rw-stack rw-ops-section" aria-labelledby={title ? titleId : labelledBy || undefined} data-rw-list="activity">
            {title ? <h3 className="rw-ops-section__title" id={titleId}><Translate content="Card.history.activity" /></h3> : null}
            {rows.length ? (
                <ul className="rw-ops-list" role="list">
                    {rows.map(event => {
                        const actor = isObject(event.detail) && event.detail.actor ? text(event.detail.actor) : '';
                        return (
                            <li key={event.id} className="rw-ops-row rw-ops-row--compact" data-rw-event={text(event.event)}>
                                <span className="rw-ops-row__title">
                                    {KNOWN_EVENTS.indexOf(text(event.event)) !== -1 ? <Translate content={`${EVENT_PREFIX}.${event.event}`} /> : <CodeText>{text(event.event)}</CodeText>}
                                </span>
                                <span className="rw-ops-row__facts">
                                    <Time value={event.time} />
                                    {actor ? <Fact label="Card.history.by"><bdi>{actor}</bdi></Fact> : null}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            ) : <p className="rw-secondary" data-rw-empty=""><Translate content="Operations.empty" /></p>}
            {onMore && all.length > rows.length ? (
                <div className="rw-cluster">
                    <Button ghost className="rw-target" onClick={onMore} data-rw-action="activity-more">
                        <Translate content="Ui.showMore" />
                    </Button>
                </div>
            ) : null}
        </section>
    );
};

ActivityList.propTypes = {
    events: PropTypes.array,
    limit: PropTypes.number,
    title: PropTypes.bool,
    labelledBy: PropTypes.string,
    onMore: PropTypes.func,
};

/** Why a release cannot be rolled back to besides the task's own reason (lib/operations.js, shared with the history table). */
export { releaseMismatch };

/**
 * What a release is: when it was built, its size and its runtime (the rows, and the rollback
 * question with `mode` "exact": the time with seconds, so that two builds of the same minute differ).
 */
export const ReleaseFacts = ({ release, ctx, mode = 'auto', runtime = true }) => {
    const translate = useTranslate();
    return (
        <span className="rw-ops-row__facts">
            <Time value={release.created_at} mode={mode} />
            {typeof release.size_bytes === 'number' ? <span className="rw-ops-row__size"><Quantity value={release.size_bytes} unit="bytes" /></span> : null}
            {runtime && release.runtime ? (
                <span className="rw-ops-row__runtime">
                    {toolchainLabel(translate, { runtimes: ctx.runtimes, toolchains: ctx.toolchains, runtime: release.runtime, toolchain: release.toolchain || '' })}
                </span>
            ) : null}
        </span>
    );
};

ReleaseFacts.propTypes = {
    release: PropTypes.object.isRequired,
    ctx: PropTypes.object.isRequired,
    mode: PropTypes.oneOf(['auto', 'relative', 'absolute', 'exact']),
    runtime: PropTypes.bool,
};

/**
 * The retained releases, newest first: when each was built, its size, its runtime, "Active" for the
 * one that runs, and "Roll back" for the others (named with the release's time), unavailable with
 * the task's reason (`reason`: a deployment runs, ...) or the release's own (another runtime).
 * Both reasons are visible text (section 8.8: there is no hover on a touch screen): the task's once
 * above the list, as it holds for every row, and a release's own in its row; the buttons also get
 * them as their tooltip, which opens on keyboard focus.
 */
export const ReleaseList = ({ releases, ctx, reason = null, onRollback, title = true }) => {
    const titleId = useUid('releases');
    const id = useUid('release');
    const rows = (Array.isArray(releases) ? releases : []).filter(release => isObject(release) && release.id);
    return (
        <section className="rw-stack rw-ops-section" aria-labelledby={title ? titleId : undefined} data-rw-list="releases">
            {title ? <h3 className="rw-ops-section__title" id={titleId}><Translate content="Task.rollback.choose" /></h3> : null}
            {reason && rows.some(release => !release.active) ? <p className="rw-reason" data-rw-rollback-reason="">{reason}</p> : null}
            {rows.length ? (
                <ul className="rw-ops-list" role="list">
                    {rows.map((release, index) => {
                        const own = releaseMismatch(release, ctx.config) ? <Translate content="Task.rollback.otherRuntime" /> : null;
                        return (
                            <li key={release.id} className="rw-ops-row" data-rw-release={release.id} data-rw-active={release.active ? 'true' : 'false'}>
                                <div className="rw-ops-row__head">
                                    <span className="rw-ops-row__title" id={`${id}-${index}`}><ReleaseFacts release={release} ctx={ctx} /></span>
                                    {release.active ? <StatusBadge intent="success"><Translate content="Operations.active" /></StatusBadge> : null}
                                </div>
                                {release.active ? null : (
                                    <div className="rw-cluster">
                                        <DisabledReason reason={own || reason} visible={Boolean(own)}>
                                            <Button
                                                className="rw-target"
                                                id={`${id}-${index}-go`}
                                                aria-labelledby={`${id}-${index}-go ${id}-${index}`}
                                                onClick={() => onRollback(release.id)}
                                                data-rw-action="rollback"
                                            >
                                                <Translate content="Operations.rollback" />
                                            </Button>
                                        </DisabledReason>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            ) : <p className="rw-secondary" data-rw-empty=""><Translate content="Card.releases.empty" /></p>}
        </section>
    );
};

ReleaseList.propTypes = {
    releases: PropTypes.array,
    ctx: PropTypes.object.isRequired,
    reason: PropTypes.node,
    onRollback: PropTypes.func.isRequired,
    title: PropTypes.bool,
};

/** The result of a deployment record as a badge (an unknown state as code). */
const ResultBadge = ({ state }) => (VALUE_TEXT.job[state] ? (
    <StatusBadge intent={RESULT_INTENT[state]}><Translate content={VALUE_TEXT.job[state]} /></StatusBadge>
) : <CodeText>{state}</CodeText>);

ResultBadge.propTypes = {
    state: PropTypes.string.isRequired,
};

/** A cell without a value: the dash of lib/fmt.js (read as "not available" by the column's title). */
const Empty = () => <span className="rw-secondary" aria-hidden="true">{UNKNOWN}</span>;

/**
 * The history of the Deployments tab of the console (docs/UI-REDESIGN.md section 6.2) on the
 * library's List: the rows of lib/operations.js historyRows(), one per deployment record with the
 * release it ran, and the retained releases that no record names. Columns: when (the record's end,
 * else its start; a release's creation), its result (a failed deployment is red: its badge and
 * the row's mark), its type (the title of its job), who started it, how long it took, the release
 * (its size, "Active" for the one that runs, its own time where the row did not build it), and the
 * row's buttons: "View log" (`onViewLog(id)`: the record's stored log in the log viewer) and "Roll
 * back" where rollbackOffer() allows it (`onRollback(release id)`: its question), else disabled with
 * the reason: a release built with another runtime says so in its row, a reason of the task
 * (`rollback`: taskState() of "rollback", its text `reason`) is said once above the table, as it
 * holds for every row. `mode` "releases" (only the releases are kept) leaves out the columns of a
 * record. Every button is named with its row (its type and time). Below 900 px of width the library
 * shows the rows as cards.
 */
export const HistoryTable = ({ rows, ctx, mode = 'history', releases = true, rollback = null, reason = null, onViewLog = null, onRollback = null }) => {
    const id = useUid('history');
    const list = Array.isArray(rows) ? rows.filter(row => isObject(row) && row.key) : [];
    const records = mode === 'history';
    const state = isObject(rollback) ? rollback : { available: false, reason: 'loading' };
    const offerOf = row => rollbackOffer(row, { config: ctx.config, available: Boolean(state.available), taskReason: state.reason });
    const cell = (row, part) => `${id}-${row.kind}-${row.id}-${part}`;
    const named = (row, button) => `${cell(row, button)} ${records && row.entry ? `${cell(row, 'type')} ` : ''}${cell(row, 'time')}`;
    const taskBlocked = list.some(row => offerOf(row).reason === 'task');
    const columns = [
        {
            key: 'time',
            type: 'title',
            title: <Translate content="Console.deploy.time" />,
            render: row => (
                <span id={cell(row, 'time')} data-rw-history-time="">
                    <Time value={row.entry ? row.entry.finished_at || row.entry.started_at : row.time} />
                </span>
            ),
        },
        records ? {
            key: 'state',
            title: <Translate content="Overview.columnStatus" />,
            render: row => (row.entry ? <span data-rw-history-state={text(row.entry.state)}><ResultBadge state={text(row.entry.state)} /></span> : <Empty />),
        } : null,
        records ? {
            key: 'type',
            title: <Translate content="Console.deploy.type" />,
            render: row => {
                if (!row.entry) {
                    return <Empty />;
                }
                const key = deploymentTitleKey(row.entry);
                return <span id={cell(row, 'type')}>{key ? <Translate content={key} /> : <CodeText>{text(row.entry.mode)}</CodeText>}</span>;
            },
        } : null,
        records ? {
            key: 'by',
            title: <Translate content="Card.history.by" />,
            render: row => (row.entry && row.entry.actor ? <bdi>{text(row.entry.actor)}</bdi> : <Empty />),
        } : null,
        records ? {
            key: 'duration',
            title: <Translate content="Card.history.duration" />,
            render: row => (row.entry && typeof row.entry.duration_seconds === 'number' ? <bdi dir="ltr">{duration(row.entry.duration_seconds)}</bdi> : <Empty />),
        } : null,
        releases ? {
            key: 'release',
            title: <Translate content="Console.deploy.release" />,
            render: row => {
                const release = row.release;
                if (!release) {
                    return <Empty />;
                }
                return (
                    <span className="rw-history__release" data-rw-history-release={text(release.id)}>
                        {release.active ? <StatusBadge intent="success"><Translate content="Operations.active" /></StatusBadge> : null}
                        {typeof release.size_bytes === 'number' ? <bdi dir="ltr">{bytes(release.size_bytes)}</bdi> : null}
                        {row.kind === 'deployment' && release.id !== row.id ? <Time value={release.created_at} /> : null}
                    </span>
                );
            },
        } : null,
        {
            key: 'actions',
            render: row => {
                const offer = offerOf(row);
                const own = offer.reason === 'otherRuntime' ? <Translate content="Task.rollback.otherRuntime" /> : null;
                const blocked = offer.reason === 'task' ? <Translate content={REASON_TEXT[state.reason] || REASON_TEXT.loading} /> : null;
                return (
                    <span className="rw-cluster rw-history__actions">
                        {row.entry && onViewLog ? (
                            <Button
                                ghost
                                className="rw-target"
                                icon={icon('logs')}
                                id={cell(row, 'view')}
                                aria-labelledby={named(row, 'view')}
                                onClick={() => onViewLog(row.id)}
                                data-rw-action="view-log"
                            >
                                <Translate content="Operations.viewLog" />
                            </Button>
                        ) : null}
                        {(offer.offer === 'offered' || offer.offer === 'disabled') && onRollback ? (
                            <DisabledReason reason={own || blocked} visible={Boolean(own)}>
                                <Button
                                    ghost
                                    className="rw-target"
                                    id={cell(row, 'rollback')}
                                    aria-labelledby={named(row, 'rollback')}
                                    onClick={() => onRollback(row.release.id)}
                                    data-rw-action="rollback"
                                    data-rw-release={text(row.release.id)}
                                >
                                    <Translate content="Operations.rollback" />
                                </Button>
                            </DisabledReason>
                        ) : null}
                    </span>
                );
            },
        },
    ].filter(Boolean);
    if (!list.length) {
        return (
            <p className="rw-secondary" data-rw-empty="history">
                <Translate content={records ? 'Card.history.empty' : 'Card.releases.empty'} />
            </p>
        );
    }
    return (
        <div className="rw-stack rw-history" data-rw-history-table={mode}>
            {taskBlocked && reason ? <p className="rw-reason" data-rw-rollback-reason="">{reason}</p> : null}
            <List
                columns={columns}
                data={list}
                rowKey="key"
                vertical={LIST_WIDTHS.runtime}
                rowProps={row => ({
                    className: row.entry && row.entry.state === 'failed' ? 'rw-history__row rw-history__row--failed' : 'rw-history__row',
                    'data-rw-history-row': row.id,
                    'data-rw-kind': row.kind,
                    'data-rw-result': row.entry ? text(row.entry.state) : '',
                })}
            />
        </div>
    );
};

HistoryTable.propTypes = {
    rows: PropTypes.array.isRequired,
    ctx: PropTypes.object.isRequired,
    mode: PropTypes.oneOf(['history', 'releases']),
    releases: PropTypes.bool,
    rollback: PropTypes.shape({ available: PropTypes.bool, reason: PropTypes.string }),
    reason: PropTypes.node,
    onViewLog: PropTypes.func,
    onRollback: PropTypes.func,
};

/**
 * The deployments and releases of an application (docs/UI-REDESIGN.md sections 3.2, 3.3 and 9.6):
 * one body for the drawer of "Deployment history" (`show` deployments and activity), the one of
 * "Releases and rollback" and the task "Roll back" (releases). The Deployments tab of the console
 * (app/console/DeploymentsTab.js) joins the records and the releases in HistoryTable and shows the
 * activity with ActivityList. `operations` is the answer of api/app/operations; `ctx` the card
 * context (the runtimes and toolchains that name a release, the configuration a release has to match).
 */
const ReleaseHistory = ({ operations, ctx, show = ['deployments', 'activity'], loadLog = null, onViewLog = null, onRollback = null, rollbackReason = null }) => {
    const answer = isObject(operations) ? operations : {};
    return (
        <div className="rw-stack rw-stack--loose" data-rw-history={show.join(' ')}>
            {show.indexOf('deployments') !== -1 && (loadLog || onViewLog) ? <DeploymentList history={answer.history} loadLog={loadLog} onViewLog={onViewLog} /> : null}
            {show.indexOf('releases') !== -1 && onRollback ? <ReleaseList releases={answer.releases} ctx={ctx} reason={rollbackReason} onRollback={onRollback} /> : null}
            {show.indexOf('activity') !== -1 ? <ActivityList events={answer.events} /> : null}
        </div>
    );
};

ReleaseHistory.propTypes = {
    operations: PropTypes.object,
    ctx: PropTypes.object.isRequired,
    show: PropTypes.arrayOf(PropTypes.oneOf(['deployments', 'activity', 'releases'])),
    loadLog: PropTypes.func,
    onViewLog: PropTypes.func,
    onRollback: PropTypes.func,
    rollbackReason: PropTypes.node,
};

export default ReleaseHistory;
