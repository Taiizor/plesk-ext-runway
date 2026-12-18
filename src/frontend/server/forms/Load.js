// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Heading, Translate } from '@plesk/plesk-ext-sdk';
import KeyValueList from '../../ui/KeyValueList';
import Quantity from '../../ui/Quantity';
import { useUid } from '../../ui/uid';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNumber = value => typeof value === 'number' && Number.isFinite(value);

/** A share as the browser's own bar (hidden from assistive technology: the value next to it says it). */
const Bar = ({ share }) => (
    <meter className="rw-meter" min={0} max={100} value={Math.max(0, Math.min(100, share))} aria-hidden="true" />
);

Bar.propTypes = {
    share: PropTypes.number.isRequired,
};

/** A value with its bar where a total (or a percentage) gives it a share. */
const Measure = ({ value, unit, total = null }) => {
    if (!isNumber(value)) {
        return null;
    }
    let share = null;
    if (unit === 'percent') {
        share = value;
    } else if (isNumber(total) && total > 0) {
        share = (value / total) * 100;
    }
    return (
        <span className="rw-measure">
            <Quantity value={value} unit={unit} total={isNumber(total) ? total : undefined} />
            {share === null ? null : <Bar share={share} />}
        </span>
    );
};

Measure.propTypes = {
    value: PropTypes.number,
    unit: PropTypes.string.isRequired,
    total: PropTypes.number,
};

/** Read and write, or download and upload, as two rates. */
const Rates = ({ first, second, labels }) => (isNumber(first) || isNumber(second) ? (
    <span className="rw-cluster">
        <span><Translate content={labels[0]} />{' '}<Quantity value={isNumber(first) ? first : 0} unit="rate" /></span>
        <span><Translate content={labels[1]} />{' '}<Quantity value={isNumber(second) ? second : 0} unit="rate" /></span>
    </span>
) : null);

Rates.propTypes = {
    first: PropTypes.number,
    second: PropTypes.number,
    labels: PropTypes.arrayOf(PropTypes.string).isRequired,
};

/** The items of one column: the server's (with totals) or the applications' (their sum). */
export const loadItems = (data, withTotals) => {
    const facts = isObject(data) ? data : {};
    return [
        { key: 'cpu', label: <Translate content="Overview.loadCpu" />, value: <Measure value={facts.cpu_percent} unit="percent" /> },
        {
            key: 'memory',
            label: <Translate content="Overview.loadMemory" />,
            value: <Measure value={facts.memory_used_bytes} unit="bytes" total={withTotals ? facts.memory_total_bytes : null} />,
        },
        {
            key: 'disk',
            label: <Translate content="Overview.loadDisk" />,
            value: (
                <span className="rw-stack-tight">
                    <Measure value={withTotals ? facts.disk_used_bytes : facts.disk_bytes} unit="bytes" total={withTotals ? facts.disk_total_bytes : null} />
                    <Rates first={facts.disk_read_rate} second={facts.disk_write_rate} labels={['Domain.metricsRead', 'Domain.metricsWrite']} />
                </span>
            ),
        },
        {
            key: 'network',
            label: <Translate content="Overview.loadNetwork" />,
            value: <Rates first={facts.net_rx_rate} second={facts.net_tx_rate} labels={['Domain.metricsDownload', 'Domain.metricsUpload']} />,
        },
    ];
};

/**
 * The drawer of "Load" (card `load`, read-only): two columns, the server and all applications,
 * each with processor, memory, disk and network as values, with a bar where there is a share.
 */
const Load = ({ ctx }) => {
    const metrics = isObject(ctx.metrics) ? ctx.metrics : {};
    const serverId = useUid('load-server');
    const appsId = useUid('load-apps');
    return (
        <div className="rw-server-columns" data-rw-view="load">
            <section className="rw-stack" aria-labelledby={serverId}>
                <Heading level={3} className="rw-server-columns__title" id={serverId}><Translate content="Nav.server" /></Heading>
                <KeyValueList items={loadItems(metrics.latest, true)} />
            </section>
            <section className="rw-stack" aria-labelledby={appsId}>
                <Heading level={3} className="rw-server-columns__title" id={appsId}><Translate content="Nav.applications" /></Heading>
                <KeyValueList items={loadItems(metrics.project_summary, false)} />
            </section>
        </div>
    );
};

Load.propTypes = {
    ctx: PropTypes.object.isRequired,
};

export default Load;
