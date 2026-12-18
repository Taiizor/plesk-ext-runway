// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, SegmentedControl, Select, SelectOption, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { taskState } from '../../lib/actions';
import { cardById, cardEditable, featureGap, featureOptions } from '../../lib/cards';
import { isObject } from '../../lib/format';
import { isBusy, usePolling } from '../../lib/hooks';
import { OPERATIONS_POLL_DEPLOY_MS, OPERATIONS_POLL_MS } from '../../lib/intervals';
import { activityOf, activityTypes, historyMode, historyRows } from '../../lib/operations';
import { focusWhenSettled, returnFocus } from '../../ui/focus';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import { useUid } from '../../ui/uid';
import { EVENT_PREFIX } from '../operationTexts';
import { RollbackQuestion } from '../tasks/RollbackTask';
import { REASON_TEXT } from '../texts';
import { FEATURE_FRESH_MS } from '../useAppData';
import DiagnosticsView from '../views/DiagnosticsView';
import { ActivityList, HistoryTable } from '../views/ReleaseHistory';
import SourceCard from './SourceCard';

/** How many audit events the activity shows at first, and how many more each "Show more" adds. */
export const ACTIVITY_PAGE = 20;
/** The parts of the tab that a task of the address focuses once: "Roll back" the history, "Run diagnostics" the preflight checks. */
const FOCUS_PARTS = { history: 'history', diagnostics: 'diagnostics' };

/**
 * The Deployments tab of the Advanced console (docs/UI-REDESIGN.md sections 6.2 and 6.4): the
 * history first (in the first viewport at 1440x900), then where the code lives and the preflight
 * checks.
 *
 * - The history (`HistoryTable` of app/views/ReleaseHistory.js) joins the deployment records and the
 *   retained releases (lib/operations.js historyRows()): every record with the release it ran, "View
 *   log" (the record's stored log in the Logs tab, `source=deployment&deployment=<id>`, no dialog; the
 *   log takes the focus, `onLogOpened()`, and when Back returns here the row's "View log" takes it
 *   again, `viewedLog`: a ref of the console that remembers the record), and "Roll back" where the
 *   release can be activated; `release=<id>` asks the question of that release (RollbackQuestion of
 *   app/tasks/RollbackTask.js; nothing opens after it: the header shows the deployment; while the
 *   task cannot run, the address forgets the release instead of asking later by itself). A refused
 *   rollback is a notice above the history. The switch "Recent deployments | Activity" (`list=activity`) shows the audit events
 *   (ActivityList) with a filter by event type (`type=`) and "Show more". While the history is off:
 *   one notice with the card's benefit and "Turn on"; while only the releases are kept, the table
 *   lists them. "Configure" opens the Deployments section of the Settings tab.
 * - "Turn on" (the history, the preflight checks) opens the card's part of the Settings tab with its
 *   switch already on in the console's form (`form`, app/console/useConsoleForm.js): the save bar
 *   says what is unsaved, and nothing is sent until the user saves.
 * - Where the code lives (app/console/SourceCard.js) with "Download a binary" and "Create a sample
 *   application" (`onTask(id)`: their drawers over this tab); a domain without an application has
 *   only this part.
 * - The preflight checks (DiagnosticsView, which runs them when it shows) while they are on, else
 *   their benefit and "Turn on".
 *
 * The operations answer is read when the tab opens (unless the page asked for it a moment ago:
 * FEATURE_FRESH_MS) and polled while it shows what keeps changing (15 s, 6 s during a deployment).
 * The preflight checks keep their report in `kept` (a ref of the console) for a minute, so a return
 * to the tab does not run them again. `focus`: "history" or "diagnostics" (`?task=rollback`,
 * `?task=diagnostics`), whose heading takes the focus once; `onFocused()` says it is done.
 */
const DeploymentsTab = ({
    app, form, url, setUrl, onTask, focus = null, onFocused = null, onLogOpened = null, viewedLog = null, kept = null,
}) => {
    const translate = useTranslate();
    const id = useUid('deployments');
    const root = useRef(null);
    const asked = useRef(null);
    const { ctx, describe, status, siteId } = app;
    const configured = Boolean(app.configured);
    const [error, setError] = useState(null);
    const [limit, setLimit] = useState(ACTIVITY_PAGE);
    const answer = configured && isObject(ctx.operations) ? ctx.operations : null;
    const gap = configured ? featureGap(ctx, 'operations') : null;
    const options = featureOptions(ctx);
    const mode = historyMode(answer);
    const list = url.list === 'activity' && mode === 'history' ? 'activity' : 'history';
    const rollback = describe ? taskState('rollback', describe, ctx) : { available: false, reason: 'loading' };
    const domain = app.data && isObject(app.data.domain) ? String(app.data.domain.displayName || app.data.domain.name || '') : '';
    const fileName = app.data && isObject(app.data.domain) ? String(app.data.domain.name || '') : '';
    const operations = app.features && app.features.operations ? app.features.operations : null;

    // The answer when the tab opens, and while it shows what keeps changing (the records, the releases).
    useEffect(() => {
        const fresh = operations && typeof operations.recent === 'function' && operations.recent(FEATURE_FRESH_MS);
        if (configured && operations && typeof operations.reload === 'function' && !fresh) {
            operations.reload();
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    // Back from the log that "View log" opened: the row's "View log" takes the focus again where the
    // focus went nowhere (the log that had it left the page with its tab); not after a task that
    // focuses a part of this tab, nor when the user is somewhere else already (a tab of the strip).
    useEffect(() => {
        const deployment = viewedLog ? viewedLog.current : null;
        if (viewedLog) {
            viewedLog.current = null;
        }
        if (!deployment || FOCUS_PARTS[focus]) {
            return undefined;
        }
        return returnFocus(() => (root.current ? root.current.querySelector(`[data-rw-history-row="${deployment}"] [data-rw-action="view-log"]`)
            || root.current.querySelector('[data-rw-console-part="history"] [data-rw-part-heading]') : null));
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    usePolling(
        () => (operations ? operations.reload() : null),
        isBusy(isObject(status) ? status.deploy : null) ? OPERATIONS_POLL_DEPLOY_MS : OPERATIONS_POLL_MS,
        Boolean(configured && (options.history || options.releases)),
    );
    // Another filter starts the activity at its first page again.
    useEffect(() => {
        setLimit(ACTIVITY_PAGE);
    }, [url.type, list]);
    // A part a task of the address names takes the focus once the page stands still.
    useEffect(() => {
        const part = FOCUS_PARTS[focus];
        if (!part) {
            return undefined;
        }
        if (part === 'history' && url.release) {
            // The question of the release takes the focus (a dialog); the heading must not take it away.
            if (onFocused) {
                onFocused();
            }
            return undefined;
        }
        return focusWhenSettled(() => (root.current ? root.current.querySelector(`[data-rw-console-part="${part}"] [data-rw-part-heading]`) : null), {
            tries: 20,
            onDone: () => {
                if (onFocused) {
                    onFocused();
                }
            },
        });
    }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
    if (url.release) {
        asked.current = url.release;
    }

    const editable = card => cardEditable(cardById(card), ctx);
    /** "Turn on": the card's part of the Settings tab, its switch on in the console's form (saved with the bar). */
    const turnOn = (card, field) => {
        form.change(field, true);
        setUrl({ tab: 'settings', section: card, list: null, type: null, release: null });
    };
    const turnOnButton = (card, field) => (editable(card) ? (
        <Button className="rw-target" onClick={() => turnOn(card, field)} data-rw-action={`turn-on-${card}`}>
            <Translate content="Console.deploy.turnOn" />
        </Button>
    ) : null);
    const viewLog = deployment => {
        if (viewedLog) {
            viewedLog.current = deployment;
        }
        if (setUrl({ tab: 'logs', source: 'deployment', deployment, process: null, list: null, type: null }) !== false && onLogOpened) {
            onLogOpened();
        }
    };
    const events = answer && Array.isArray(answer.events) ? answer.events : [];
    const type = url.type && activityTypes(events, url.type).indexOf(url.type) !== -1 ? url.type : null;
    const types = activityTypes(events, type);
    const reason = rollback.available ? null : <Translate content={REASON_TEXT[rollback.reason] || REASON_TEXT.loading} />;

    let history = null;
    if (configured) {
        let body;
        if (gap && gap.state === 'loading') {
            body = <p className="rw-secondary" role="status" data-rw-part-loading=""><Translate content="Common.loading" /></p>;
        } else if (gap) {
            body = <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} onRetry={() => (operations ? operations.reload() : null)} />;
        } else if (list === 'activity') {
            body = (
                <div className="rw-stack" data-rw-activity="">
                    <span className="rw-field rw-console-deploy__filter">
                        <span className="rw-field__label" id={`${id}-type`}><Translate content="Console.deploy.eventType" /></span>
                        <Select aria-labelledby={`${id}-type`} value={type || ''} onChange={value => setUrl({ type: value || null })} data-rw-activity-type="">
                            <SelectOption value="">{translate('Home.filter.all')}</SelectOption>
                            {types.map(name => <SelectOption key={name} value={name}>{translate(`${EVENT_PREFIX}.${name}`)}</SelectOption>)}
                        </Select>
                    </span>
                    <ActivityList events={activityOf(events, type)} limit={limit} title={false} labelledBy={`${id}-history`} onMore={() => setLimit(limit + ACTIVITY_PAGE)} />
                </div>
            );
        } else {
            body = mode === 'off' ? null : (
                <HistoryTable
                    rows={historyRows(answer)}
                    ctx={ctx}
                    mode={mode}
                    releases={Boolean(options.releases)}
                    rollback={rollback}
                    reason={reason}
                    onViewLog={mode === 'history' ? viewLog : null}
                    onRollback={release => setUrl({ release })}
                />
            );
        }
        history = (
            <section className="rw-stack" aria-labelledby={`${id}-history`} data-rw-console-part="history" data-rw-history-mode={gap ? 'loading' : mode}>
                <div className="rw-console-deploy__head">
                    <h3 className="rw-console__heading" id={`${id}-history`} tabIndex={-1} data-rw-part-heading="">
                        <Translate content={mode === 'releases' ? 'Card.releases.title' : 'Card.history.title'} />
                    </h3>
                    {!gap && mode === 'history' ? (
                        <SegmentedControl
                            aria-label={translate('Card.history.title')}
                            selected={list}
                            onChange={next => (next && next !== list ? setUrl({ list: next === 'activity' ? 'activity' : null, type: null }) : null)}
                            buttons={[
                                { value: 'history', title: translate('Card.history.recent'), 'data-rw-list-choice': 'history' },
                                { value: 'activity', title: translate('Card.history.activity'), 'data-rw-list-choice': 'activity' },
                            ]}
                        />
                    ) : null}
                    <span className="rw-console-deploy__configure">
                        <Button ghost className="rw-target" icon={icon('settings')} onClick={() => setUrl({ tab: 'settings', section: 'deployments', list: null, type: null })} data-rw-action="configure-deployments">
                            <Translate content="Console.deploy.configure" />
                        </Button>
                    </span>
                </div>
                {!gap && !options.history ? (
                    <div data-rw-history-off="">
                        <InlineNotice intent="info" title={<Translate content="Card.history.title" />} actions={turnOnButton('history', 'history')}>
                            <Translate content="Card.history.benefit" />
                        </InlineNotice>
                    </div>
                ) : null}
                {error ? (
                    <div data-rw-rollback-failed="">
                        <InlineNotice intent="danger" title={<Translate content="Task.rollback.failed" />} error={error} onClose={() => setError(null)} />
                    </div>
                ) : null}
                {body}
            </section>
        );
    }

    let diagnostics = null;
    if (configured) {
        let body = null;
        if (!gap && options.diagnostics && siteId) {
            body = <DiagnosticsView api={app.api} siteId={siteId} fileName={fileName || null} kept={kept} />;
        } else if (!gap) {
            body = (
                <div className="rw-stack" data-rw-diagnostics-off="">
                    <p className="rw-secondary"><Translate content="Card.preflight.benefit" /></p>
                    {turnOnButton('preflight', 'diagnostics') ? <div className="rw-cluster">{turnOnButton('preflight', 'diagnostics')}</div> : null}
                </div>
            );
        }
        diagnostics = (
            <section className="rw-card rw-console__card rw-stack" aria-labelledby={`${id}-diagnostics`} data-rw-console-part="diagnostics">
                <h3 className="rw-console__heading" id={`${id}-diagnostics`} tabIndex={-1} data-rw-part-heading="">
                    <Translate content="Card.preflight.title" />
                </h3>
                {body}
            </section>
        );
    }

    return (
        <div className="rw-stack rw-stack--loose rw-console-deploy" ref={root} data-rw-console-tab="deployments">
            {history}
            <div className="rw-console-deploy__more">
                <SourceCard app={app} onTask={onTask} />
                {diagnostics}
            </div>
            {configured ? (
                <RollbackQuestion
                    app={app}
                    release={url.release || null}
                    domain={domain}
                    onCancel={() => setUrl({ release: null })}
                    onStarted={() => setUrl({ release: null }, { force: true })}
                    onFailed={failure => {
                        setError(failure);
                        setUrl({ release: null });
                    }}
                    onStale={() => setUrl({ release: null }, { history: 'replace' })}
                    onUnavailable={() => setUrl({ release: null }, { history: 'replace' })}
                    focusAfterClose={() => (root.current ? root.current.querySelector(`[data-rw-action="rollback"][data-rw-release="${asked.current}"]`)
                        || root.current.querySelector('[data-rw-console-part="history"] [data-rw-part-heading]') : null)}
                />
            ) : null}
        </div>
    );
};

DeploymentsTab.propTypes = {
    app: PropTypes.object.isRequired,
    form: PropTypes.shape({ change: PropTypes.func.isRequired }).isRequired,
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    onTask: PropTypes.func.isRequired,
    focus: PropTypes.string,
    onFocused: PropTypes.func,
    onLogOpened: PropTypes.func,
    viewedLog: PropTypes.shape({ current: PropTypes.string }),
    kept: PropTypes.shape({ current: PropTypes.object }),
};

export default DeploymentsTab;
