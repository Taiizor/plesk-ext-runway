// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { bytes, number } from '../../lib/fmt';
import { isObject, isolate } from '../../lib/format';
import { downloadJson } from '../../lib/operations';
import CodeText from '../../ui/CodeText';
import InlineNotice from '../../ui/InlineNotice';
import KeyValueList from '../../ui/KeyValueList';
import StatusBadge from '../../ui/StatusBadge';
import Time from '../../ui/Time';
import { CHECK_RESULT_TEXT, DIAGNOSTIC_PREFIX } from '../operationTexts';

const MIB = 1024 * 1024;
/**
 * How long a report that a page keeps (`kept`) stands for the checks when the view shows again: the
 * Deployments tab of the console does not run them on every return to the tab (the review of WP5.3).
 * The time of the check is on screen, and "Run diagnostics" runs them again.
 */
export const DIAGNOSTICS_KEEP_MS = 60000;
/** The checks of the helper's report (ops_diagnostics()) that this version names. */
const KNOWN_CHECKS = ['source', 'writable', 'toolchain', 'disk', 'release_size'];

/** The result of a check: passed (true), failed (false) or checked only while a deployment runs (null). */
export const checkResult = check => {
    if (!isObject(check) || check.ok === null || check.ok === undefined) {
        return 'atDeploy';
    }
    return check.ok ? 'passed' : 'failed';
};

const RESULT_INTENT = { passed: 'success', failed: 'danger', atDeploy: 'info' };

/** What a check measured, as readable values: the free disk space against the reserve, the size limit of a release. */
const CheckValues = ({ check }) => {
    if (check.key === 'disk' && typeof check.free_mb === 'number') {
        return (
            <span className="rw-secondary">
                <Translate content="Task.diagnostics.disk" params={{ free: isolate(bytes(check.free_mb * MIB)), required: isolate(bytes(Number(check.required_mb || 0) * MIB)) }} />
            </span>
        );
    }
    if (check.key === 'release_size' && typeof check.limit_mb === 'number') {
        return (
            <span className="rw-fact rw-secondary">
                <span className="rw-fact__label"><Translate content="Operations.release_max_mb" /></span>
                <span className="rw-fact__value">{number(check.limit_mb)}</span>
            </span>
        );
    }
    return null;
};

CheckValues.propTypes = {
    check: PropTypes.object.isRequired,
};

/**
 * "Run diagnostics" (task `diagnostics`, docs/UI-REDESIGN.md sections 3.2 and 6.4): the preflight
 * checks of the application, run when the view opens and again on "Run diagnostics", as a list of
 * the checks with their result and readable values (the free disk space and the reserve, the size
 * limit of a release), whether they all passed, the time of the check, and "Download diagnostic
 * report" (the report as JSON). One body for the drawer of simple mode and the Deployments tab.
 * The request reads only; it is also allowed while a deployment runs. `kept`: a ref of the page
 * that keeps the last report ({siteId, report, at}); while it is younger than DIAGNOSTICS_KEEP_MS
 * the view shows it instead of running the checks again.
 */
const DiagnosticsView = ({ api, siteId, fileName = null, kept = null }) => {
    const [state, setState] = useState(() => {
        const last = kept && isObject(kept.current) ? kept.current : null;
        const fresh = last && last.siteId === siteId && Date.now() - last.at < DIAGNOSTICS_KEEP_MS;
        return { running: false, report: fresh ? last.report : null, error: null };
    });
    const alive = useRef(true);
    const run = () => {
        setState(prev => ({ ...prev, running: true, error: null }));
        api.post('app/operations', { site_id: siteId, action: 'diagnostics' }).then(report => {
            if (kept && isObject(report)) {
                kept.current = { siteId, report, at: Date.now() };
            }
            if (alive.current) {
                setState({ running: false, report: isObject(report) ? report : null, error: null });
            }
        }, error => {
            if (alive.current) {
                setState(prev => ({ ...prev, running: false, error }));
            }
        });
    };
    useEffect(() => {
        alive.current = true;
        const last = kept && isObject(kept.current) ? kept.current : null;
        if (!(last && last.siteId === siteId && Date.now() - last.at < DIAGNOSTICS_KEEP_MS && state.report === last.report)) {
            run();
        }
        return () => {
            alive.current = false;
        };
    }, [siteId]); // eslint-disable-line react-hooks/exhaustive-deps

    const { report, running, error } = state;
    const checks = report && Array.isArray(report.checks) ? report.checks.filter(isObject) : [];
    return (
        <div className="rw-stack" data-rw-view="diagnostics" aria-busy={running ? 'true' : 'false'}>
            {running && !report ? <p className="rw-secondary" role="status"><Translate content="Common.loading" /></p> : null}
            {error ? <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} error={error} onRetry={run} /> : null}
            {report ? (
                <div className="rw-stack" data-rw-report={report.ready ? 'ready' : 'failed'}>
                    <div className="rw-cluster">
                        <StatusBadge intent={report.ready ? 'success' : 'danger'}>
                            <Translate content={report.ready ? 'Operations.checksPassed' : 'Operations.checksFailed'} />
                        </StatusBadge>
                    </div>
                    <KeyValueList items={[{ key: 'time', label: <Translate content="Task.diagnostics.time" />, value: <Time value={report.checked_at} mode="absolute" /> }]} />
                    <ul className="rw-ops-list" role="list">
                        {checks.map(check => {
                            const result = checkResult(check);
                            return (
                                <li key={check.key} className="rw-ops-row" data-rw-check={check.key} data-rw-check-result={result}>
                                    <div className="rw-ops-row__head">
                                        <span className="rw-ops-row__title">
                                            {KNOWN_CHECKS.indexOf(check.key) !== -1 ? <Translate content={`${DIAGNOSTIC_PREFIX}.${check.key}`} /> : <CodeText>{String(check.key)}</CodeText>}
                                        </span>
                                        <StatusBadge intent={RESULT_INTENT[result]}><Translate content={CHECK_RESULT_TEXT[result]} /></StatusBadge>
                                    </div>
                                    <CheckValues check={check} />
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ) : null}
            <div className="rw-cluster">
                <Button className="rw-target" state={running ? 'loading' : undefined} onClick={() => !running && run()} data-rw-action="run-diagnostics">
                    <Translate content="Operations.runDiagnostics" />
                </Button>
                {report ? (
                    <Button className="rw-target" ghost onClick={() => downloadJson(`runway-${fileName || siteId}-diagnostics.json`, report)} data-rw-action="export-report">
                        <Translate content="Operations.exportReport" />
                    </Button>
                ) : null}
            </div>
        </div>
    );
};

DiagnosticsView.propTypes = {
    api: PropTypes.object.isRequired,
    siteId: PropTypes.string.isRequired,
    fileName: PropTypes.string,
    kept: PropTypes.shape({ current: PropTypes.object }),
};

export default DiagnosticsView;
