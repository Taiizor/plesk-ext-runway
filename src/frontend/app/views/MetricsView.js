// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { SERIES_COLORS } from '../../lib/chartColors';
import { bytes, percent, rate, UNKNOWN } from '../../lib/fmt';
import { METRICS_POLL_MS, METRICS_POLL_SLOW_MS } from '../../lib/intervals';
import { chartLimits, hasMetrics, metricSeries, metricTiles } from '../../lib/metrics';
import { k } from '../../lib/keys';
import { usePolledResource } from '../../lib/usePolledResource';
import ChartCard from '../../ui/ChartCard';
import InlineNotice from '../../ui/InlineNotice';
import RangePicker from '../../ui/RangePicker';
import StatTile from '../../ui/StatTile';

/** The title of each tile and chart (the titles of the old charts). */
const TITLE = {
    cpu: k('Domain.metricsCpu'),
    memory: k('Domain.metricsMemory'),
    disk: k('Domain.metricsDiskIO'),
    network: k('Domain.metricsNetwork'),
};
/** The colour of each tile's sparkline (a series colour of lib/chartColors.js). */
const COLOR = { cpu: SERIES_COLORS.cpu, memory: SERIES_COLORS.memory, disk: SERIES_COLORS.read, network: SERIES_COLORS.download };
const FORMAT = { percent, bytes, rate };

/** A value of a tile in its unit (lib/fmt.js), or null. */
const shown = (tile, value) => (value === null || value === undefined ? null : FORMAT[tile.unit](value));

/**
 * The resource usage of an application (docs/UI-REDESIGN.md sections 3.2, 6.2 and 9.4), one body for
 * the drawer "Resource usage" of simple mode and the metrics of the console's Overview: one range
 * (`range` of the address, RangePicker), four tiles (processor, memory, disk and network: the
 * current value, a sparkline of the range, the average and the peak) and the four charts of the
 * range below them (`charts` "shown"), or behind "Show charts" ("toggle"); "No data in this range
 * yet." while the range has no sample. The charts are ui/ChartCard.js (value axis, "View as table",
 * the keyboard cursor); the processor and memory charts mark the unit's limit (`limits`: api/app
 * "limits", chartLimits() of lib/metrics.js). `headingLevel`: the level of the tiles' and the
 * charts' titles (4 under the "Metrics" heading of the console's Overview). The answer of
 * api/app/metrics is read and polled only while the view is on screen (`active`): every 15 s for
 * the last hour, every minute for the longer ranges.
 */
const MetricsView = ({ api, siteId, range = '1h', onRange, active = true, charts = 'toggle', limits = null, headingLevel = 3 }) => {
    const translate = useTranslate();
    const [open, setOpen] = useState(charts === 'shown');
    const metrics = usePolledResource(
        () => api.get('app/metrics', { site_id: siteId, range }),
        [api, siteId, range],
        { interval: range === '1h' ? METRICS_POLL_MS : METRICS_POLL_SLOW_MS, enabled: Boolean(active && siteId) },
    );
    const answer = metrics.data;
    const tiles = metricTiles(answer);
    const series = metricSeries(answer);
    const empty = Boolean(answer) && !hasMetrics(answer);
    const footer = tile => (
        <span className="rw-cluster rw-stat__facts">
            <span className="rw-fact">
                <span className="rw-fact__label"><Translate content="Domain.metricsAvg" /></span>
                <span className="rw-fact__value"><bdi dir="ltr">{shown(tile, tile.average) || UNKNOWN}</bdi></span>
            </span>
            <span className="rw-fact">
                <span className="rw-fact__label"><Translate content="Domain.metricsPeak" /></span>
                <span className="rw-fact__value"><bdi dir="ltr">{shown(tile, tile.peak) || UNKNOWN}</bdi></span>
            </span>
        </span>
    );
    const limit = chartLimits(limits);
    const latest = value => (value === null ? undefined : value);
    const chartProps = { ...series.window, range, headingLevel };
    return (
        <div className="rw-stack" data-rw-view="metrics" data-rw-range={range}>
            <RangePicker value={range} onChange={onRange} />
            {metrics.error ? (
                <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} error={metrics.error} onRetry={() => metrics.reload()} />
            ) : null}
            {metrics.isLoading && !answer ? <p className="rw-secondary" role="status"><Translate content="Common.loading" /></p> : null}
            {empty ? <p className="rw-secondary" data-rw-empty="metrics"><Translate content="Ui.noDataRange" /></p> : null}
            {answer && !empty ? (
                <div className="rw-stat-grid" data-rw-tiles="">
                    {tiles.map(tile => (
                        <StatTile
                            key={tile.id}
                            id={`metric-${tile.id}`}
                            label={<Translate content={TITLE[tile.id]} />}
                            value={shown(tile, tile.current)}
                            spark={tile.spark}
                            color={COLOR[tile.id]}
                            footer={footer(tile)}
                            headingLevel={headingLevel}
                        />
                    ))}
                </div>
            ) : null}
            {answer && !empty && charts === 'toggle' ? (
                <div className="rw-cluster">
                    <Button className="rw-target" aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen(!open)} data-rw-action="show-charts">
                        <Translate content={open ? 'Ui.showLess' : 'Task.usage.charts'} />
                    </Button>
                </div>
            ) : null}
            {answer && !empty && open ? (
                <div className="rw-chart-list" data-rw-charts="">
                    <ChartCard
                        {...chartProps}
                        id="cpu"
                        title={translate(TITLE.cpu)}
                        unit="percent"
                        limit={limit.cpu}
                        series={[{ key: 'cpu', color: SERIES_COLORS.cpu, data: series.cpu, latestValue: latest(tiles[0].current) }]}
                    />
                    <ChartCard
                        {...chartProps}
                        id="memory"
                        title={translate(TITLE.memory)}
                        unit="bytes"
                        limit={limit.memory}
                        series={[{ key: 'memory', color: SERIES_COLORS.memory, data: series.memory, latestValue: latest(tiles[1].current) }]}
                    />
                    <ChartCard
                        {...chartProps}
                        id="disk"
                        title={translate(TITLE.disk)}
                        unit="rate"
                        series={[
                            { key: 'read', label: translate('Domain.metricsRead'), color: SERIES_COLORS.read, data: series.read },
                            { key: 'write', label: translate('Domain.metricsWrite'), color: SERIES_COLORS.write, data: series.write },
                        ]}
                    />
                    <ChartCard
                        {...chartProps}
                        id="network"
                        title={translate(TITLE.network)}
                        unit="rate"
                        series={[
                            { key: 'download', label: translate('Domain.metricsDownload'), color: SERIES_COLORS.download, data: series.download },
                            { key: 'upload', label: translate('Domain.metricsUpload'), color: SERIES_COLORS.upload, data: series.upload },
                        ]}
                    />
                </div>
            ) : null}
        </div>
    );
};

MetricsView.propTypes = {
    api: PropTypes.object.isRequired,
    siteId: PropTypes.string,
    range: PropTypes.oneOf(['1h', '24h', '7d']),
    onRange: PropTypes.func.isRequired,
    active: PropTypes.bool,
    charts: PropTypes.oneOf(['shown', 'toggle']),
    limits: PropTypes.object,
    headingLevel: PropTypes.oneOf([3, 4]),
};

export default MetricsView;
