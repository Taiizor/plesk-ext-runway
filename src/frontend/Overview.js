// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import {
    Alert, Button, Checkbox, Icon, Input, Label, List, ListEmptyView, Panel, RouterLink, Select, SelectOption, Text, Toolbar, ToolbarExpander, Translate, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { formatByteRate, formatBytes, formatTime, isolate, runtimeName } from './lib/format';
import { useApi, useApiData, usePolling } from './lib/hooks';
import { theme } from './lib/theme';
import ErrorAlert from './components/ErrorAlert';
import Facts from './components/Facts';
import Mono from './components/Mono';
import { StateLabel } from './components/StateLabel';
import UpdateNotice from './components/UpdateNotice';
import ResponsiveTableStyle from './components/ResponsiveTableStyle';

const OVERVIEW_POLL_MS = 15000;

const kpiGridStyle = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
    gap: '12px',
    margin: '16px 0',
};

const kpiCardStyle = {
    background: theme.surface,
    border: `1px solid ${theme.borderSubtler}`,
    borderRadius: '4px',
    padding: '12px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
};

const kpiHeaderStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '2px',
};

const domainLink = row => `/domain?site_id=${encodeURIComponent(row.domainId)}`;

const Steps = ({ isAdmin = false }) => (
    <ol style={{ margin: '0 0 0 18px', padding: 0, lineHeight: 1.7 }}>
        <li>{isAdmin ? <Translate content="Overview.emptyStep1" /> : <Translate content="Overview.emptyStep1Customer" />}</li>
        <li><Translate content="Overview.emptyStep2" /></li>
        <li><Translate content="Overview.emptyStep3" /></li>
    </ol>
);

Steps.propTypes = {
    isAdmin: PropTypes.bool,
};

const endpoint = row => {
    if (!row.configured) {
        return null;
    }
    if (row.listen === 'none' || row.mode === 'worker') {
        return <Translate content="Overview.endpointWorker" />;
    }
    const target = row.listen === 'unix' ? <Translate content="Overview.endpointSocket" /> : (row.port ? <Mono>{`127.0.0.1:${row.port}`}</Mono> : null);
    if (row.mode === 'path') {
        return <span>{target} <Text intent="muted"><Translate content="Overview.endpointPath" /></Text></span>;
    }
    return target;
};

/**
 * Memory of a running application: its own memory (memoryUsedBytes, else systemd's
 * MemoryCurrent), with the kernel's file cache charged to its service below it.
 */
const memoryCell = row => {
    if (row.state !== 'running') {
        return null;
    }
    const text = formatBytes(typeof row.memoryUsedBytes === 'number' ? row.memoryUsedBytes : row.memoryBytes);
    if (!text) {
        return null;
    }
    const cache = typeof row.memoryCacheBytes === 'number' && row.memoryCacheBytes >= 1024 * 1024 ? formatBytes(row.memoryCacheBytes) : null;
    return (
        <span>
            {text}
            {cache ? (
                <div>
                    <Text intent="muted" fontSize="sm"><Translate content="Overview.memoryCache" params={{ size: isolate(cache) }} /></Text>
                </div>
            ) : null}
        </span>
    );
};

/**
 * "Last update check" of the server panel: time (or "never"), the result or the error of the
 * check, and "Check now" (a forced check; the helper answers from its cache within a minute).
 */
const updateFact = (info, checking, checkError, checkNow) => {
    let result = null;
    if (checkError || info.error) {
        result = <Text intent="danger" fontSize="sm">{checkError || info.error}</Text>;
    } else if (info.checkedAt) {
        if (info.available && info.latest) {
            result = <Label intent="info" view="light"><Translate content="Overview.updateFound" params={{ version: isolate(info.latest.full) }} /></Label>;
        } else if (info.latest) {
            result = <Text intent="muted" fontSize="sm"><Translate content="Overview.updateCurrent" /></Text>;
        } else {
            result = <Text intent="muted" fontSize="sm"><Translate content="Overview.updateNoRelease" /></Text>;
        }
    }
    return (
        <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <span>{info.checkedAt ? formatTime(info.checkedAt) : <Translate content="Overview.updateNever" />}</span>
            {result}
            <Button ghost icon="reload" state={checking ? 'loading' : undefined} onClick={checkNow}>
                <Translate content="Overview.checkNow" />
            </Button>
        </span>
    );
};

/**
 * Start page: every domain (with hosting) the user may manage, with the state of its
 * application; administrators also see the server facts and links to Toolchains/Settings.
 */
const Overview = ({ baseUrl }) => {
    const api = useApi(baseUrl);
    const translate = useTranslate();
    const context = useApiData(() => api.get('context'), [api]);
    const overview = useApiData(() => api.get('overview'), [api]);

    const isAdmin = Boolean(context.data && context.data.isAdmin);
    // Built-in updater (administrators): the last check, without network access on page load.
    // It is reloaded with the overview (update-status reads only local files), so an admin job
    // that ends, or a self-update started elsewhere, shows up without a page reload.
    const update = useApiData(() => (isAdmin ? api.get('update') : Promise.resolve(null)), [api, isAdmin]);
    const serverMetrics = useApiData(() => (isAdmin ? api.get('metrics', { range: '1h', summary_only: 1 }) : Promise.resolve(null)), [api, isAdmin]);
    usePolling(() => Promise.all([overview.reload(), isAdmin ? update.reload() : null, isAdmin ? serverMetrics.reload() : null]), OVERVIEW_POLL_MS, Boolean(overview.data));
    const [checking, setChecking] = useState(false);
    const [checkError, setCheckError] = useState(null);
    const checkNow = () => {
        setChecking(true);
        setCheckError(null);
        api.post('update/check', {}).then(result => {
            setChecking(false);
            update.setData(result);
            // Supersedes a poll that was sent before the check finished (it would show the old state).
            update.reload();
        }, error => {
            setChecking(false);
            setCheckError(error.message);
        });
    };
    const updateInfo = update.data || null;
    const runtimes = {};
    ((context.data && context.data.runtimes) || []).forEach(meta => {
        runtimes[meta.key] = meta;
    });
    const data = overview.data || {};
    const apps = useMemo(() => (Array.isArray(data.apps) ? data.apps : []), [data.apps]);
    const configured = apps.filter(row => row.configured).length;
    const server = data.server || null;
    const buildDeps = server && server.build_deps && typeof server.build_deps === 'object' ? server.build_deps : {};
    const isolationDeps = server && server.isolationDeps && typeof server.isolationDeps === 'object' ? server.isolationDeps : null;

    const [restartingId, setRestartingId] = useState(null);
    const [actionError, setActionError] = useState(null);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [selectedIds, setSelectedIds] = useState([]);
    const [bulkBusy, setBulkBusy] = useState(null);
    const [bulkNotice, setBulkNotice] = useState(null);

    const restartApp = row => {
        setRestartingId(row.domainId);
        setActionError(null);
        api.post('app/control', { site_id: row.domainId, op: 'restart' }).then(
            () => {
                setRestartingId(null);
                overview.reload();
            },
            err => {
                setRestartingId(null);
                setActionError(err.message || String(err));
            },
        );
    };

    const runningApps = apps.filter(row => row.configured && row.state === 'running');
    const failedApps = apps.filter(row => row.configured && row.state === 'failed');
    const totalMemory = apps.reduce((sum, row) => {
        if (row.state !== 'running') {
            return sum;
        }
        const used = typeof row.memoryUsedBytes === 'number' ? row.memoryUsedBytes : row.memoryBytes;
        return sum + (typeof used === 'number' ? used : 0);
    }, 0);

    const projectSummary = (serverMetrics.data && serverMetrics.data.project_summary) || null;
    const projectMemory = (projectSummary && typeof projectSummary.memory_used_bytes === 'number')
        ? projectSummary.memory_used_bytes
        : totalMemory;

    const runtimeCounts = {};
    apps.forEach(row => {
        if (row.configured && row.runtime) {
            runtimeCounts[row.runtime] = (runtimeCounts[row.runtime] || 0) + 1;
        }
    });

    const filteredApps = useMemo(() => {
        const q = (search || '').trim().toLowerCase();
        return apps.filter(row => {
            if (statusFilter === 'configured' && !row.configured) {
                return false;
            }
            if (statusFilter === 'running' && (!row.configured || row.state !== 'running')) {
                return false;
            }
            if (statusFilter === 'attention' && (!row.configured || (row.state !== 'failed' && row.state !== 'degraded'))) {
                return false;
            }
            if (!q) {
                return true;
            }
            const name = (row.displayName || row.domain || '').toLowerCase();
            const rt = (row.runtime || '').toLowerCase();
            return name.includes(q) || rt.includes(q);
        });
    }, [apps, search, statusFilter]);

    const configuredIds = useMemo(() => new Set(apps.filter(row => row.configured).map(row => row.domainId)), [apps]);
    const selectedConfigured = useMemo(() => selectedIds.filter(id => configuredIds.has(id)), [selectedIds, configuredIds]);
    const visibleSelectable = useMemo(() => filteredApps.filter(row => row.configured).map(row => row.domainId), [filteredApps]);
    const allVisibleSelected = visibleSelectable.length > 0 && visibleSelectable.every(id => selectedConfigured.includes(id));

    const toggleRowSelection = (domainId, checked) => {
        setSelectedIds(prev => (checked ? (prev.includes(domainId) ? prev : [...prev, domainId]) : prev.filter(id => id !== domainId)));
    };
    const toggleAllVisible = checked => {
        setSelectedIds(prev => {
            if (checked) {
                const next = [...prev];
                visibleSelectable.forEach(id => {
                    if (!next.includes(id)) next.push(id);
                });
                return next;
            }
            return prev.filter(id => !visibleSelectable.includes(id));
        });
    };

    const runBulkAction = op => {
        if (!selectedConfigured.length) return;
        setBulkBusy(op);
        setActionError(null);
        setBulkNotice(null);
        api.post('bulk-control', { site_ids: selectedConfigured, op }).then(
            res => {
                setBulkBusy(null);
                const failedRows = Array.isArray(res && res.results) ? res.results.filter(r => !r.ok) : [];
                if (failedRows.length === 0) {
                    setSelectedIds([]);
                    setBulkNotice({
                        intent: 'success',
                        text: translate('Overview.bulkSucceeded', { count: String((res && res.succeeded) || selectedConfigured.length) }),
                    });
                } else {
                    const details = failedRows.map(r => `${r.domain}: ${r.error}`).join('; ');
                    setBulkNotice({
                        intent: res && res.succeeded > 0 ? 'warning' : 'danger',
                        text: translate('Overview.bulkPartial', {
                            succeeded: String((res && res.succeeded) || 0),
                            failed: String(failedRows.length),
                            details,
                        }),
                    });
                }
                overview.reload();
            },
            err => {
                setBulkBusy(null);
                setActionError(err.message || String(err));
            },
        );
    };

    const columns = [
        ...(configured > 0 ? [{
            key: 'select',
            width: '36px',
            title: (
                <Checkbox
                    checked={allVisibleSelected}
                    disabled={visibleSelectable.length === 0 || Boolean(bulkBusy)}
                    onChange={toggleAllVisible}
                    aria-label={translate('Overview.selectAll')}
                />
            ),
            render: row => (row.configured ? (
                <Checkbox
                    checked={selectedConfigured.includes(row.domainId)}
                    disabled={Boolean(bulkBusy)}
                    onChange={checked => toggleRowSelection(row.domainId, checked)}
                    aria-label={row.displayName || row.domain}
                />
            ) : null),
        }] : []),
        {
            key: 'domain',
            type: 'title',
            title: <Translate content="Overview.columnDomain" />,
            render: row => (
                <div style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                    <RouterLink to={domainLink(row)} style={{ wordBreak: 'break-all' }}>{row.displayName || row.domain}</RouterLink>
                    {/* The application's URL (with the mount path in path mode); workers have none. */}
                    {row.configured && row.appUrl && (
                        <div>
                            <a href={row.appUrl} target="_blank" rel="noopener noreferrer" style={{ wordBreak: 'break-all' }}>
                                <Text fontSize="sm">{row.appUrl}</Text>
                            </a>
                        </div>
                    )}
                </div>
            ),
        },
        {
            key: 'runtime',
            title: <Translate content="Overview.columnRuntime" />,
            render: row => {
                if (!row.configured || !row.runtime) {
                    return '—';
                }
                const meta = runtimes[row.runtime];
                return (
                    <span>
                        {meta ? runtimeName(translate, meta) : row.runtime}
                        {row.toolchain ? <Text intent="muted"> {isolate(row.toolchain)}</Text> : null}
                    </span>
                );
            },
        },
        {
            key: 'state',
            title: <Translate content="Overview.columnStatus" />,
            render: row => <StateLabel state={row.state} />,
        },
        {
            key: 'endpoint',
            title: <Translate content="Overview.columnEndpoint" />,
            render: row => endpoint(row) || '—',
        },
        {
            key: 'memory',
            title: <Translate content="Overview.columnMemory" />,
            align: 'right',
            render: row => memoryCell(row) || '—',
        },
        {
            key: 'actions',
            type: 'actions',
            render: row => (
                <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                    {row.configured && row.state === 'running' && (
                        <Button
                            ghost
                            icon="reload"
                            tooltip={translate('Domain.actions.restart')}
                            aria-label={translate('Domain.actions.restart')}
                            state={restartingId === row.domainId ? 'loading' : undefined}
                            disabled={Boolean(restartingId)}
                            onClick={() => restartApp(row)}
                        />
                    )}
                    <Button component={RouterLink} to={domainLink(row)} ghost icon="gear">
                        {row.configured ? <Translate content="Overview.manage" /> : <Translate content="Overview.setUp" />}
                    </Button>
                </span>
            ),
        },
    ];

    return (
        <div>
            <ResponsiveTableStyle />
            <ErrorAlert error={overview.data ? null : overview.error} />
            <ErrorAlert error={actionError} />
            {bulkNotice && (
                <Alert intent={bulkNotice.intent} onClose={() => setBulkNotice(null)}>
                    {bulkNotice.text}
                </Alert>
            )}
            {Array.isArray(data.errors) && data.errors.length > 0 && (
                <Alert intent="warning">
                    <Translate content="Overview.helperErrors" />
                    {data.errors.map(message => <div key={message}>{message}</div>)}
                </Alert>
            )}

            {isAdmin && <UpdateNotice api={api} update={updateInfo} onReload={() => update.reload()} />}

            {isAdmin && (
                <Toolbar style={{ flexWrap: 'wrap', gap: '8px' }}>
                    <Button component={RouterLink} to="/toolchains" icon="puzzle" intent="primary">
                        <Translate content="Overview.toolchains" />
                    </Button>
                    <Button component={RouterLink} to="/settings" icon="gear">
                        <Translate content="Overview.settings" />
                    </Button>
                    <ToolbarExpander />
                    {apps.length > 0 && (
                        <Select size="sm" value={statusFilter} onChange={setStatusFilter}>
                            <SelectOption value="all">{translate('Overview.filterAll')}</SelectOption>
                            <SelectOption value="configured">{translate('Overview.filterConfigured')}</SelectOption>
                            <SelectOption value="running">{translate('Overview.filterRunning')}</SelectOption>
                            <SelectOption value="attention">{translate('Overview.filterAttention')}</SelectOption>
                        </Select>
                    )}
                    {apps.length > 0 && (
                        <div style={{ width: '220px', maxWidth: '100%', marginInlineEnd: '8px' }}>
                            <Input
                                size="fill"
                                placeholder={translate('Overview.searchPlaceholder')}
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                prefix={<Icon name="search" size="12" />}
                            />
                        </div>
                    )}
                    <Button ghost icon="reload" onClick={() => overview.reload()} state={overview.loading ? 'loading' : undefined}>
                        <Translate content="Common.refresh" />
                    </Button>
                </Toolbar>
            )}

            {overview.data && configured === 0 && (
                <Panel title={<Translate content="Overview.emptyTitle" />}>
                    <Steps isAdmin={isAdmin} />
                </Panel>
            )}

            {overview.data && configured > 0 && (
                <div style={kpiGridStyle}>
                    <div style={kpiCardStyle}>
                        <div style={kpiHeaderStyle}>
                            <Text intent="muted" fontSize="sm"><Translate content="Domain.status.service" /></Text>
                            <Icon name="rocket" size="16" intent="info" />
                        </div>
                        <div style={{ fontSize: '20px', fontWeight: 600, display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                            <span>{runningApps.length} / {configured}</span>
                            <Label
                                intent={failedApps.length > 0 ? 'danger' : (runningApps.length === configured ? 'success' : 'info')}
                                view="light"
                            >
                                <Translate content="Overview.state.running" />
                            </Label>
                        </div>
                        {failedApps.length > 0 && (
                            <Text intent="danger" fontSize="sm">
                                {failedApps.length} <Translate content="Overview.state.failed" />
                            </Text>
                        )}
                    </div>

                    <div style={kpiCardStyle}>
                        <div style={kpiHeaderStyle}>
                            <Text intent="muted" fontSize="sm"><Translate content="Overview.columnRuntime" /></Text>
                            <Icon name="puzzle" size="16" intent="info" />
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', minHeight: '26px' }}>
                            {Object.keys(runtimeCounts).length > 0 ? (
                                Object.keys(runtimeCounts).map(rtKey => {
                                    const meta = runtimes[rtKey];
                                    const name = meta ? runtimeName(translate, meta) : rtKey;
                                    return (
                                        <Label key={rtKey} intent="info" view="light">
                                            {name} ({runtimeCounts[rtKey]})
                                        </Label>
                                    );
                                })
                            ) : (
                                <Text intent="muted" fontSize="sm">—</Text>
                            )}
                        </div>
                    </div>

                    <div style={kpiCardStyle}>
                        <div style={kpiHeaderStyle}>
                            <Text intent="muted" fontSize="sm"><Translate content="Overview.projectLoad" /></Text>
                            <Icon name="server" size="16" intent="info" />
                        </div>
                        <div style={{ fontSize: '18px', fontWeight: 600 }}>
                            <span>{projectSummary && typeof projectSummary.cpu_percent === 'number' ? `${projectSummary.cpu_percent}% ${translate('Overview.loadCpu')}` : '—'}</span>
                        </div>
                        <div style={{ fontSize: '11px', color: theme.textSubtle, display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
                            <span>{translate('Overview.loadMemory')}: {formatBytes(projectMemory) || '0 B'}</span>
                            <span>{translate('Overview.loadDisk')}: {projectSummary && typeof projectSummary.disk_bytes === 'number' ? formatBytes(projectSummary.disk_bytes) : '—'} ({translate('Domain.metricsRead')}: {formatByteRate(projectSummary && projectSummary.disk_read_rate)} · {translate('Domain.metricsWrite')}: {formatByteRate(projectSummary && projectSummary.disk_write_rate)})</span>
                            <span>{translate('Overview.loadNetwork')}: {translate('Domain.metricsDownload')}: {formatByteRate(projectSummary && projectSummary.net_rx_rate)} · {translate('Domain.metricsUpload')}: {formatByteRate(projectSummary && projectSummary.net_tx_rate)}</span>
                        </div>
                    </div>

                    {isAdmin && serverMetrics.data && serverMetrics.data.latest && (
                        <div style={kpiCardStyle}>
                            <div style={kpiHeaderStyle}>
                                <Text intent="muted" fontSize="sm"><Translate content="Overview.serverLoad" /></Text>
                                <Icon name="dashboard" size="16" intent="info" />
                            </div>
                            <div style={{ fontSize: '18px', fontWeight: 600 }}>
                                <span>{serverMetrics.data.latest.cpu_percent || 0}% {translate('Overview.loadCpu')}</span>
                            </div>
                            <div style={{ fontSize: '11px', color: theme.textSubtle, display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
                                <span>{translate('Overview.loadMemory')}: {formatBytes(serverMetrics.data.latest.memory_used_bytes)} / {formatBytes(serverMetrics.data.latest.memory_total_bytes)}</span>
                                <span>{translate('Overview.loadDisk')}: {formatBytes(serverMetrics.data.latest.disk_used_bytes)} / {formatBytes(serverMetrics.data.latest.disk_total_bytes)} ({translate('Domain.metricsRead')}: {formatByteRate(serverMetrics.data.latest.disk_read_rate)} · {translate('Domain.metricsWrite')}: {formatByteRate(serverMetrics.data.latest.disk_write_rate)})</span>
                                <span>{translate('Overview.loadNetwork')}: {translate('Domain.metricsDownload')}: {formatByteRate(serverMetrics.data.latest.net_rx_rate)} · {translate('Domain.metricsUpload')}: {formatByteRate(serverMetrics.data.latest.net_tx_rate)}</span>
                            </div>
                        </div>
                    )}
                </div>
            )}

            <div style={{ marginTop: '16px' }}>
                {selectedConfigured.length > 0 && (
                    <div style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '10px',
                        padding: '8px 12px',
                        background: theme.surface,
                        border: `1px solid ${theme.borderSubtle}`,
                        borderRadius: '4px',
                    }}>
                        <Text fontSize="sm" style={{ fontWeight: 600 }}>
                            {translate('Overview.selectedCount', { count: String(selectedConfigured.length) })}
                        </Text>
                        <Button size="small" icon="play" state={bulkBusy === 'start' ? 'loading' : undefined} disabled={Boolean(bulkBusy)} onClick={() => runBulkAction('start')}>
                            <Translate content="Domain.actions.start" />
                        </Button>
                        <Button size="small" icon="reload" state={bulkBusy === 'restart' ? 'loading' : undefined} disabled={Boolean(bulkBusy)} onClick={() => runBulkAction('restart')}>
                            <Translate content="Domain.actions.restart" />
                        </Button>
                        <Button size="small" icon="stop" intent="danger" state={bulkBusy === 'stop' ? 'loading' : undefined} disabled={Boolean(bulkBusy)} onClick={() => runBulkAction('stop')}>
                            <Translate content="Domain.actions.stop" />
                        </Button>
                        <Button size="small" ghost disabled={Boolean(bulkBusy)} onClick={() => setSelectedIds([])}>
                            <Translate content="Overview.clearSelection" />
                        </Button>
                    </div>
                )}
                <List
                    columns={columns}
                    data={filteredApps}
                    rowKey="domainId"
                    vertical={720}
                    loading={!overview.data && overview.loading}
                    emptyView={overview.data ? (
                        <ListEmptyView
                            title={<Translate content="Overview.noDomainsTitle" />}
                            description={<Translate content="Overview.noDomains" />}
                        />
                    ) : undefined}
                />
            </div>

            {isAdmin && server && (
                <Panel title={<Translate content="Overview.server" />} collapsible>
                    <Facts
                        rows={[
                            { key: 'os', label: <Translate content="Overview.serverOs" />, value: [server.os, server.arch].filter(Boolean).join(' / ') },
                            { key: 'systemd', label: <Translate content="Overview.serverSystemd" />, value: server.systemd ? String(server.systemd) : null },
                            { key: 'python', label: <Translate content="Overview.serverPython" />, value: server.python || null },
                            { key: 'helper', label: <Translate content="Overview.serverHelper" />, value: server.helperVersion || null },
                            { key: 'version', label: <Translate content="Overview.serverVersion" />, value: updateInfo && updateInfo.installed ? isolate(updateInfo.installed) : null },
                            { key: 'updates', label: <Translate content="Overview.serverUpdateCheck" />, value: updateInfo ? updateFact(updateInfo, checking, checkError, checkNow) : null },
                            {
                                // Only on servers with SELinux (null: not present).
                                key: 'selinux',
                                label: <Translate content="Overview.serverSelinux" />,
                                value: server.selinux === 'enforcing' ? (
                                    <span>
                                        <Label intent="warning" view="light"><Translate content="Overview.selinuxEnforcing" /></Label>
                                        {' '}
                                        <Text fontSize="sm"><Translate content="Overview.selinuxHint" /></Text>
                                    </span>
                                ) : (server.selinux === 'permissive' ? <Translate content="Overview.selinuxPermissive" /> : null),
                            },
                            {
                                key: 'isolationDeps',
                                label: <Translate content="Overview.serverIsolationDeps" />,
                                value: isolationDeps ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px' }}>
                                        <Label intent={isolationDeps.bubblewrap ? 'success' : 'warning'} view="light">
                                            {'bubblewrap ≥ 0.10: '}
                                            {isolationDeps.bubblewrap ? isolate(isolationDeps.version) : <Translate content="Toolchains.depMissing" />}
                                        </Label>
                                        <Label intent={isolationDeps.libseccomp ? 'success' : 'warning'} view="light">
                                            {'libseccomp: '}
                                            <Translate content={isolationDeps.libseccomp ? 'Toolchains.depFound' : 'Toolchains.depMissing'} />
                                        </Label>
                                        <RouterLink to="/toolchains"><Translate content="Overview.toolchains" /></RouterLink>
                                    </span>
                                ) : null,
                            },
                            {
                                key: 'deps',
                                label: <Translate content="Overview.serverBuildDeps" />,
                                value: Object.keys(buildDeps).length ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px' }}>
                                        {Object.keys(buildDeps).map(tool => (
                                            <Label key={tool} intent={buildDeps[tool] ? 'success' : 'warning'} view="light">{tool}</Label>
                                        ))}
                                        <RouterLink to="/toolchains"><Translate content="Overview.toolchains" /></RouterLink>
                                    </span>
                                ) : null,
                            },
                        ].filter(row => ['selinux', 'version', 'updates'].indexOf(row.key) === -1 || row.value)}
                    />
                    {updateInfo && !updateInfo.updateCheck && (
                        <div style={{ marginBottom: '8px' }}>
                            <Text fontSize="sm">
                                <Translate content="Overview.updateChecksOff" />
                                {' '}
                                <RouterLink to="/settings"><Translate content="Overview.openSettings" /></RouterLink>
                            </Text>
                        </div>
                    )}
                    <div style={{ marginTop: '16px' }}>
                        <Alert intent="info">
                            <Translate content="Overview.hint" />
                        </Alert>
                    </div>
                </Panel>
            )}
        </div>
    );
};

Overview.propTypes = {
    baseUrl: PropTypes.string.isRequired,
};

export default Overview;
