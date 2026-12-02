// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Checkbox, Icon, Input, Panel, Select, SelectOption, Tab, Tabs, Text, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import LogOutput from '../components/LogOutput';

const KINDS = ['app', 'deploy'];
const LINE_COUNTS = [300, 1000, 2000];

/**
 * Logs card: application log (journal) and build/deploy log in tabs, refreshed with the
 * status polling while "Auto-refresh" is on, plus line count, filter, and full download.
 */
const LogsPanel = ({
    kind, text = '', error = null, loading = false, autoRefresh = true, switchable = false,
    lines = 300, downloadUrl = '', onKind, onLines = null, onAutoRefresh, onRefresh,
}) => {
    const translate = useTranslate();
    const [filter, setFilter] = useState('');

    const { filteredText, matchCount, totalCount } = useMemo(() => {
        const allLines = text ? text.split('\n') : [];
        if (!filter.trim()) {
            return { filteredText: text, matchCount: allLines.length, totalCount: allLines.length };
        }
        const lower = filter.toLowerCase();
        const matched = allLines.filter(line => line.toLowerCase().includes(lower));
        return { filteredText: matched.join('\n'), matchCount: matched.length, totalCount: allLines.length };
    }, [text, filter]);

    const downloadLog = () => {
        if (downloadUrl) {
            const a = document.createElement('a');
            a.href = downloadUrl;
            a.download = `${kind}-log.log`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            return;
        }
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${kind}-log.log`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const body = (
        <div style={{ paddingTop: '12px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                    <Checkbox checked={autoRefresh} onChange={onAutoRefresh}>
                        <Translate content="Domain.logs.autoRefresh" />
                    </Checkbox>
                    {onLines && (
                        <Select size="sm" value={String(lines)} onChange={val => onLines(Number(val))}>
                            {LINE_COUNTS.map(count => (
                                <SelectOption key={count} value={String(count)}>
                                    {translate('Domain.logs.linesCount', { count: String(count) })}
                                </SelectOption>
                            ))}
                        </Select>
                    )}
                    <Button ghost icon="reload" state={loading ? 'loading' : undefined} onClick={onRefresh}>
                        <Translate content="Common.refresh" />
                    </Button>
                    <Button ghost icon="download" disabled={!text && !downloadUrl} onClick={downloadLog}>
                        <Translate content="Domain.logs.download" />
                    </Button>
                    {error && <Text intent="danger">{error}</Text>}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {filter.trim() && text && (
                        <Text intent="muted" fontSize="sm">
                            {translate('Domain.logs.matchesCount', { matches: String(matchCount), total: String(totalCount) })}
                        </Text>
                    )}
                    <div style={{ width: '230px', maxWidth: '100%' }}>
                        <Input
                            size="fill"
                            value={filter}
                            onChange={e => setFilter(e.target.value)}
                            placeholder={translate('Domain.logs.filterPlaceholder')}
                            prefix={<Icon name="search" size="12" />}
                        />
                    </div>
                </div>
            </div>
            {kind === 'app' && switchable && (
                // Zero-downtime slots: both versions write into the application log.
                <div style={{ marginBottom: '8px' }}><Text intent="muted" fontSize="sm"><Translate content="Domain.logs.slotsHint" /></Text></div>
            )}
            <LogOutput text={filteredText} empty={filter.trim() && text ? <Translate content="Domain.logs.noMatches" /> : null} />
        </div>
    );
    return (
        <Panel title={<Translate content="Domain.logs.title" />}>
            <Tabs active={KINDS.indexOf(kind) + 1}>
                <Tab title={<Translate content="Domain.log_app" />} onActivate={() => onKind('app')}>
                    {kind === 'app' ? body : null}
                </Tab>
                <Tab title={<Translate content="Domain.log_deploy" />} onActivate={() => onKind('deploy')}>
                    {kind === 'deploy' ? body : null}
                </Tab>
            </Tabs>
        </Panel>
    );
};

LogsPanel.propTypes = {
    kind: PropTypes.oneOf(KINDS).isRequired,
    text: PropTypes.string,
    error: PropTypes.string,
    loading: PropTypes.bool,
    autoRefresh: PropTypes.bool,
    switchable: PropTypes.bool,
    lines: PropTypes.number,
    downloadUrl: PropTypes.string,
    onKind: PropTypes.func.isRequired,
    onLines: PropTypes.func,
    onAutoRefresh: PropTypes.func.isRequired,
    onRefresh: PropTypes.func.isRequired,
};

export default LogsPanel;
