// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Icon, Translate } from '@plesk/plesk-ext-sdk';
import { processTable } from '../../lib/workers';
import { icon } from '../../ui/icons';
import { useUid } from '../../ui/uid';
import Reach from '../cards/Reach';
import MetricsView from '../views/MetricsView';
import FailureBanner, { failureShown } from './FailureBanner';
import ProcessesTable from './ProcessesTable';
import StatusSummary from './StatusSummary';

/**
 * The Overview tab of the console (docs/UI-REDESIGN.md sections 6.2 and 6.6): the failure block when
 * something is wrong (FailureBanner), "Status" (StatusSummary) next to "How your app is reached"
 * (cards/Reach.js), the processes (ProcessesTable) and the metrics (MetricsView of the drawer
 * "Resource usage": four tiles, one range of the address, "Show charts"). While the failure block
 * shows, the metrics start folded (their heading is the button that opens them, in the heading's own
 * type like "Processes", with the chevron of its state), so the cause and
 * the log come first. `focus` "metrics" (`?task=usage` in Advanced) opens the metrics and brings
 * their heading into view with the focus, once; `onFocused()` says it is done. "Logs" of a process
 * opens the Logs tab filtered by it, and `onLogsOpened()` gives the log the focus there (the button
 * leaves the page with this tab). The metrics are read and polled only while this tab is open and
 * they are unfolded.
 */
const OverviewTab = ({
    app, actions, url, setUrl, busy = null, copyText = '', onAction, onCauseLink = null, onProcessSettings, onLogsOpened = null, detailsOpen = false,
    onDetails = null, focus = null, onFocused = null,
}) => {
    const id = useUid('overview');
    const { describe, data, status } = app;
    const failure = failureShown(describe);
    const [metricsOpen, setMetricsOpen] = useState(() => !failure || focus === 'metrics');
    const heading = useRef(null);
    useEffect(() => {
        if (focus !== 'metrics') {
            return undefined;
        }
        setMetricsOpen(true);
        const timer = setTimeout(() => {
            if (heading.current) {
                if (typeof heading.current.scrollIntoView === 'function') {
                    heading.current.scrollIntoView({ block: 'start' });
                }
                heading.current.focus({ preventScroll: true });
            }
            if (onFocused) {
                onFocused();
            }
        }, 0);
        return () => clearTimeout(timer);
    }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
    const current = status || (data && data.status) || null;
    const processes = processTable(current).length > 0;
    // Folded only while the failure block shows: once the application recovers, the metrics are there again.
    const metricsShown = !failure || metricsOpen;
    return (
        <div className="rw-stack rw-stack--loose rw-console-overview" data-rw-console-tab="overview">
            {failure ? (
                <FailureBanner
                    describe={describe}
                    data={data}
                    actions={actions}
                    logTail={app.logTail}
                    runtimes={app.runtimes}
                    copyText={copyText}
                    busy={busy}
                    onAction={onAction}
                    onCauseLink={onCauseLink}
                />
            ) : null}
            <div className="rw-console-overview__top">
                <StatusSummary describe={describe} status={current} data={data} detailsOpen={detailsOpen} onDetails={onDetails} />
                <Reach ctx={app.ctx} console />
            </div>
            {processes ? (
                <section className="rw-stack" aria-labelledby={`${id}-processes`} data-rw-console-part="processes">
                    <h3 className="rw-console__heading" id={`${id}-processes`}><Translate content="Console.processes.title" /></h3>
                    <ProcessesTable
                        status={current}
                        isAdmin={Boolean(describe.isAdmin)}
                        onLogs={process => {
                            if (setUrl({ tab: 'logs', source: null, deployment: null, process }) !== false && onLogsOpened) {
                                onLogsOpened();
                            }
                        }}
                        onSettings={onProcessSettings}
                    />
                </section>
            ) : null}
            <section className="rw-stack" aria-labelledby={`${id}-metrics`} data-rw-console-part="metrics" data-rw-open={metricsShown ? 'true' : 'false'}>
                <h3 className="rw-console__heading" id={`${id}-metrics`} ref={heading} tabIndex={-1}>
                    {failure ? (
                        <button
                            type="button"
                            className="rw-console__heading-toggle"
                            aria-expanded={metricsOpen ? 'true' : 'false'}
                            onClick={() => setMetricsOpen(!metricsOpen)}
                            data-rw-action="toggle-metrics"
                        >
                            <span><Translate content="Console.metrics.title" /></span>
                            <Icon name={icon(metricsOpen ? 'collapse' : 'expand')} size="16" aria-hidden="true" />
                        </button>
                    ) : <Translate content="Console.metrics.title" />}
                </h3>
                {metricsShown && app.siteId ? (
                    <MetricsView api={app.api} siteId={app.siteId} range={url.range || '1h'} onRange={range => setUrl({ range })} active={metricsShown} charts="toggle" limits={app.ctx ? app.ctx.limits : null} headingLevel={4} />
                ) : null}
            </section>
        </div>
    );
};

OverviewTab.propTypes = {
    app: PropTypes.object.isRequired,
    actions: PropTypes.object.isRequired,
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    busy: PropTypes.string,
    copyText: PropTypes.string,
    onAction: PropTypes.func.isRequired,
    onCauseLink: PropTypes.func,
    onProcessSettings: PropTypes.func.isRequired,
    onLogsOpened: PropTypes.func,
    detailsOpen: PropTypes.bool,
    onDetails: PropTypes.func,
    focus: PropTypes.string,
    onFocused: PropTypes.func,
};

export default OverviewTab;
