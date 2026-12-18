// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The resource usage of an application (api/app/metrics, docs/UI-REDESIGN.md sections 3.2 and 6.2)
 * as the metrics view shows it: the series of the four charts and the four tiles (the current
 * value, the average and the peak of the range, the values of the sparkline). Pure functions.
 *
 * The answer: {metrics: [{time, cpu, cpu_peak, memory_used | memory, memory_used_peak | memory_peak,
 * disk_read_rate(_peak), disk_write_rate(_peak), net_rx_rate(_peak), net_tx_rate(_peak)}], start_time,
 * end_time, step, latest: {cpu_percent, memory_used_bytes | memory_bytes, disk_read_rate,
 * disk_write_rate, net_rx_rate, net_tx_rate}}. Memory is in bytes, the rates in bytes per second.
 */

/** The four tiles and charts, in their order. */
export const METRIC_KINDS = ['cpu', 'memory', 'disk', 'network'];

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const num = value => (typeof value === 'number' && isFinite(value) ? value : null);
const first = (...values) => values.map(num).filter(value => value !== null)[0];
const orNull = value => (value === undefined ? null : value);

/** The samples of a metric: [{time, value, peak}], the samples without a value left out. */
const samples = (rows, value, peak) => rows
    .map(row => ({ time: num(row.time), value: orNull(value(row)), peak: orNull(peak(row)) }))
    .filter(sample => sample.time !== null && sample.value !== null);

/** The sum of two rates of a sample (read and write, received and sent); null when neither is known. */
const sum = (a, b) => (a === null && b === null ? null : (a || 0) + (b || 0));

/**
 * The series of an answer: {cpu, memory, read, write, download, upload, disk, network} (each a list
 * of {time, value, peak}; `disk` and `network` the sums of their two rates), the time window
 * ({startTime, endTime, step}) and the latest sample.
 */
export const metricSeries = answer => {
    const data = isObject(answer) ? answer : {};
    const rows = (Array.isArray(data.metrics) ? data.metrics : []).filter(isObject);
    const rate = name => row => num(row[name]);
    return {
        cpu: samples(rows, row => num(row.cpu), row => num(row.cpu_peak)),
        memory: samples(rows, row => first(row.memory_used, row.memory), row => first(row.memory_used_peak, row.memory_peak)),
        read: samples(rows, rate('disk_read_rate'), rate('disk_read_rate_peak')),
        write: samples(rows, rate('disk_write_rate'), rate('disk_write_rate_peak')),
        download: samples(rows, rate('net_rx_rate'), rate('net_rx_rate_peak')),
        upload: samples(rows, rate('net_tx_rate'), rate('net_tx_rate_peak')),
        disk: samples(rows, row => sum(num(row.disk_read_rate), num(row.disk_write_rate)),
            row => sum(first(row.disk_read_rate_peak, row.disk_read_rate), first(row.disk_write_rate_peak, row.disk_write_rate))),
        network: samples(rows, row => sum(num(row.net_rx_rate), num(row.net_tx_rate)),
            row => sum(first(row.net_rx_rate_peak, row.net_rx_rate), first(row.net_tx_rate_peak, row.net_tx_rate))),
        window: { startTime: num(data.start_time), endTime: num(data.end_time), step: num(data.step) },
        latest: isObject(data.latest) ? data.latest : null,
    };
};

/** {average, peak, last} of a series (null each for an empty one); the peak counts the peaks of the samples. */
export const seriesStats = series => {
    const list = Array.isArray(series) ? series : [];
    if (!list.length) {
        return { average: null, peak: null, last: null };
    }
    const values = list.map(sample => sample.value);
    const peaks = list.map(sample => (sample.peak === null || sample.peak === undefined ? sample.value : Math.max(sample.peak, sample.value)));
    return {
        average: values.reduce((total, value) => total + value, 0) / values.length,
        peak: Math.max(...peaks),
        last: values[values.length - 1],
    };
};

/** The current value of a tile: the latest sample of the answer where it has one, else the last of the series. */
const currentOf = (kind, latest, stats) => {
    const l = isObject(latest) ? latest : {};
    let value;
    if (kind === 'cpu') {
        value = num(l.cpu_percent);
    } else if (kind === 'memory') {
        value = first(l.memory_used_bytes, l.memory_bytes);
    } else if (kind === 'disk') {
        value = sum(num(l.disk_read_rate), num(l.disk_write_rate));
    } else {
        value = sum(num(l.net_rx_rate), num(l.net_tx_rate));
    }
    return value === null || value === undefined ? stats.last : value;
};

/** The unit of a tile's values, for lib/fmt.js: percent, bytes, or bytes per second. */
export const METRIC_UNITS = { cpu: 'percent', memory: 'bytes', disk: 'rate', network: 'rate' };

/** The four tiles of an answer: [{id, unit, current, average, peak, spark}] (`spark`: the values of the range, oldest first). */
export const metricTiles = answer => {
    const series = metricSeries(answer);
    return METRIC_KINDS.map(kind => {
        const stats = seriesStats(series[kind]);
        return {
            id: kind,
            unit: METRIC_UNITS[kind],
            current: currentOf(kind, series.latest, stats),
            average: stats.average,
            peak: stats.peak,
            spark: series[kind].map(sample => sample.value),
        };
    });
};

/** A number above 0, or null (api/app "limits": 0 is unlimited). */
const positive = value => (typeof value === 'number' && isFinite(value) && value > 0 ? value : null);

/**
 * The limit lines of the processor and memory charts from api/app "limits" ({memoryMb, cpuPercent},
 * 0 for none): the unit's CPUQuota in percent of one processor (the unit of the samples, which can
 * exceed 100 on several processors) and its MemoryMax in bytes (the samples' unit; the limit is in
 * MiB). Null each where there is no limit.
 */
export const chartLimits = limits => {
    const own = isObject(limits) ? limits : {};
    const memory = positive(Number(own.memoryMb));
    return { cpu: positive(Number(own.cpuPercent)), memory: memory === null ? null : memory * 1048576 };
};

/** Whether an answer has any sample (the view then says "No metric data available yet"). */
export const hasMetrics = answer => {
    const series = metricSeries(answer);
    return METRIC_KINDS.some(kind => series[kind].length > 0);
};
