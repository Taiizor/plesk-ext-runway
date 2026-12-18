// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Select, SelectOption, Switch, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { dateTime, number } from '../../lib/fmt';
import { isObject } from '../../lib/format';
import { POLL_BUSY_MS, POLL_IDLE_MS } from '../../lib/hooks';
import { SEARCH_DELAY_MS } from '../../lib/intervals';
import { LOG_LINE_COUNTS, logDownloadUrl, logQuery, logRequest, WEB_PROCESS } from '../../lib/logs';
import { usePolledResource } from '../../lib/usePolledResource';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import LogViewer from '../../ui/LogViewer';
import { useUid } from '../../ui/uid';

const text = value => (value === null || value === undefined ? '' : String(value));
const logText = result => (isObject(result) && typeof result.log === 'string' ? result.log : '');

/** A label and a select that is not a field of a form (the controls of the view). */
const Control = ({ id, label, children }) => (
    <span className="rw-field rw-logs__control">
        <span className="rw-field__label" id={`${id}-label`}>{label}</span>
        {children}
    </span>
);

Control.propTypes = {
    id: PropTypes.string.isRequired,
    label: PropTypes.node.isRequired,
    children: PropTypes.node.isRequired,
};

/**
 * How long the address of a downloaded text (a blob) stays valid: a browser may still be starting
 * the download after the click returns, and revoking the address at once can cancel it.
 */
const BLOB_LIFETIME_MS = 40000;

/** Downloads a file: an address of the API (the full log), or a text of the page (a deployment record). */
const download = ({ href = null, content = null, name }) => {
    const link = document.createElement('a');
    let url = href;
    if (!url) {
        url = URL.createObjectURL(new Blob([content || ''], { type: 'text/plain;charset=utf-8' }));
    }
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (!href) {
        setTimeout(() => URL.revokeObjectURL(url), BLOB_LIFETIME_MS);
    }
};

/**
 * The logs of an application (docs/UI-REDESIGN.md sections 3.2 and 6.2), one body for the drawer
 * "View logs" of simple mode and the Logs tab of the console: the source (the application's
 * journal, the build and deploy log, or one deployment record), the process (all, the main process
 * or one additional process: a filter of the server, API addition A10, so that a quiet process is
 * not lost among the lines of a talkative one), the length, "Live" (polling) or "Refresh", and the
 * viewer with its search, wrap, time, copy, download and full screen. Its options are the address's
 * (`source`, `process`, `lines`, `q`, `deployment`, through `url` and `setUrl`). The log is read
 * and polled only while the view is on screen (`active`); a deployment record is read once (it
 * does not change). `workers`: the names of the additional processes; `switchable`: both
 * zero-downtime instances write into the application's log.
 */
const LogsView = ({
    api, siteId, baseUrl = '', url, setUrl, workers = [], switchable = false, active = true, deploying = false, fileName = '',
}) => {
    const translate = useTranslate();
    const id = useUid('logs');
    const [live, setLive] = useState(true);
    // The search follows the keys at once; the address gets it after a pause in typing (it is written
    // through the router, which would drop the keys typed meanwhile), and a change of the address made
    // elsewhere (Back, a link) comes back into the field.
    const [search, setSearch] = useState(url.q || '');
    const written = useRef(url.q || '');
    const typing = useRef(null);
    useEffect(() => {
        const value = url.q || '';
        if (value !== written.current) {
            written.current = value;
            setSearch(value);
        }
    }, [url.q]);
    useEffect(() => () => clearTimeout(typing.current), []);
    const onSearch = value => {
        setSearch(value);
        clearTimeout(typing.current);
        typing.current = setTimeout(() => {
            written.current = value;
            setUrl({ q: value || null });
        }, SEARCH_DELAY_MS);
    };
    const query = logQuery({ source: url.source, process: url.process, lines: url.lines, deployment: url.deployment }, workers);
    const record = query.source === 'deployment';
    // The log that is shown: another one ends a pause of the viewer (the old text never stands for it).
    const logKey = [query.source, query.process || '', query.lines, query.deployment || ''].join('|');
    const journal = usePolledResource(
        () => api.get('app/logs', logRequest(query, siteId)).then(logText),
        [api, siteId, query.source, query.process, query.lines],
        { interval: deploying ? POLL_BUSY_MS : POLL_IDLE_MS, enabled: Boolean(active && siteId && !record), poll: live },
    );
    const stored = usePolledResource(
        () => api.post('app/operations', { site_id: siteId, action: 'history', id: query.deployment }),
        [api, siteId, query.deployment],
        { enabled: Boolean(active && siteId && record), poll: false },
    );
    const resource = record ? stored : journal;
    const entry = record && isObject(stored.data) ? stored.data : null;
    const log = record ? logText(entry) : text(journal.data);
    const recordTime = entry && (entry.started_at || entry.finished_at) ? dateTime(entry.started_at || entry.finished_at) : null;
    const names = (Array.isArray(workers) ? workers : []).map(text).filter(Boolean);

    const onDownload = () => {
        const base = text(fileName) || 'runway';
        if (record) {
            download({ content: log, name: `${base}-deployment-${query.deployment}.log` });
            return;
        }
        download({ href: logDownloadUrl(baseUrl, query, siteId), name: `${base}-${query.source}${query.process ? `-${query.process}` : ''}.log` });
    };

    const toolbar = [
        <Control key="source" id={`${id}-source`} label={<Translate content="Task.logs.source" />}>
            <Select
                aria-labelledby={`${id}-source-label`}
                value={query.source}
                onChange={value => value && setUrl({ source: value })}
                data-rw-logs="source"
            >
                <SelectOption value="app">{translate('Domain.log_app')}</SelectOption>
                <SelectOption value="deploy">{translate('Domain.log_deploy')}</SelectOption>
                {url.deployment ? (
                    <SelectOption value="deployment">{translate('Task.logs.deployment', { time: recordTime || text(url.deployment) })}</SelectOption>
                ) : null}
            </Select>
        </Control>,
        query.source === 'app' && names.length ? (
            <Control key="process" id={`${id}-process`} label={<Translate content="Task.logs.process" />}>
                <Select
                    aria-labelledby={`${id}-process-label`}
                    value={query.process || ''}
                    onChange={value => setUrl({ process: value || null })}
                    data-rw-logs="process"
                >
                    <SelectOption value="">{translate('Task.logs.allProcesses')}</SelectOption>
                    <SelectOption value={WEB_PROCESS}>{translate('Task.logs.mainProcess')}</SelectOption>
                    {names.map(name => <SelectOption key={name} value={name}>{name}</SelectOption>)}
                </Select>
            </Control>
        ) : null,
        record ? null : (
            <Control key="lines" id={`${id}-lines`} label={<Translate content="Task.logs.lines" />}>
                <Select
                    aria-labelledby={`${id}-lines-label`}
                    value={String(query.lines)}
                    onChange={value => value && setUrl({ lines: Number(value) })}
                    data-rw-logs="lines"
                >
                    {LOG_LINE_COUNTS.map(count => (
                        <SelectOption key={count} value={String(count)}>{translate('Domain.logs.linesCount', { count: number(count) })}</SelectOption>
                    ))}
                </Select>
            </Control>
        ),
        record ? null : (
            <span key="live" className="rw-logs__live">
                <Switch checked={live} onChange={setLive} data-rw-logs="live">
                    <Translate content="Task.logs.live" />
                </Switch>
            </span>
        ),
        !record && !live ? (
            <Button key="refresh" className="rw-target" icon={icon('refresh')} state={resource.isRefreshing ? 'loading' : undefined} onClick={() => resource.reload()} data-rw-action="refresh">
                <Translate content="Common.refresh" />
            </Button>
        ) : null,
    ];

    return (
        <div className="rw-stack rw-logs" data-rw-view="logs" data-rw-log-source={query.source} data-rw-log-process={query.process || ''}>
            {resource.error ? (
                <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} error={resource.error} onRetry={() => resource.reload()} />
            ) : null}
            {query.source === 'app' && switchable ? <p className="rw-secondary rw-logs__note"><Translate content="Domain.logs.slotsHint" /></p> : null}
            <LogViewer
                text={log}
                resetKey={logKey}
                live={!record && live}
                height="lg"
                search
                query={search}
                onQuery={onSearch}
                zones
                fullScreen
                toolbar={toolbar}
                onDownload={siteId ? onDownload : null}
                empty={resource.isLoading ? <Translate content="Common.loading" /> : null}
                label={<Translate content="Domain.logs.title" />}
            />
        </div>
    );
};

LogsView.propTypes = {
    api: PropTypes.object.isRequired,
    siteId: PropTypes.string,
    baseUrl: PropTypes.string,
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    workers: PropTypes.arrayOf(PropTypes.string),
    switchable: PropTypes.bool,
    active: PropTypes.bool,
    deploying: PropTypes.bool,
    fileName: PropTypes.string,
};

export default LogsView;
