// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { hasMetrics, metricSeries, metricTiles, seriesStats } from '../../src/frontend/lib/metrics';
import { sparkPoints } from '../../src/frontend/ui/Sparkline';

// The tiles and series of the metrics view (docs/UI-REDESIGN.md sections 6.2 and 9.4, WP3.5).

const answer = {
    start_time: 1000,
    end_time: 1180,
    step: 60,
    metrics: [
        { time: 1000, cpu: 2, cpu_peak: 9, memory_used: 1048576, disk_read_rate: 10, disk_write_rate: 30, net_rx_rate: 100, net_tx_rate: 50 },
        { time: 1060, cpu: 4, memory_used: 3145728, memory_used_peak: 4194304, disk_read_rate: null, disk_write_rate: 0, net_rx_rate: 0, net_tx_rate: 0 },
        { time: 1120, cpu: null, memory: 2097152 },
    ],
    latest: { cpu_percent: 3.5, memory_used_bytes: 5242880, disk_read_rate: 1, disk_write_rate: 2 },
};

test('the series of an answer, the sums of disk and network, the window', () => {
    const series = metricSeries(answer);
    expect(series.cpu.map(sample => sample.value)).toEqual([2, 4]);
    expect(series.memory.map(sample => sample.value)).toEqual([1048576, 3145728, 2097152]);
    expect(series.disk.map(sample => sample.value)).toEqual([40, 0]);
    expect(series.network.map(sample => sample.value)).toEqual([150, 0]);
    expect(series.window).toEqual({ startTime: 1000, endTime: 1180, step: 60 });
    expect(metricSeries(null).cpu).toEqual([]);
});

test('the four tiles: the current value of the latest sample, the average and the peak of the range', () => {
    const tiles = metricTiles(answer);
    expect(tiles.map(tile => tile.id)).toEqual(['cpu', 'memory', 'disk', 'network']);
    expect(tiles[0]).toMatchObject({ unit: 'percent', current: 3.5, average: 3, peak: 9, spark: [2, 4] });
    expect(tiles[1]).toMatchObject({ unit: 'bytes', current: 5242880, peak: 4194304 });
    expect(tiles[2]).toMatchObject({ unit: 'rate', current: 3, average: 20, peak: 40 });
    // No latest network sample: the last of the range.
    expect(tiles[3]).toMatchObject({ current: 0, peak: 150 });
    expect(seriesStats([])).toEqual({ average: null, peak: null, last: null });
    expect([hasMetrics(answer), hasMetrics({ metrics: [] }), hasMetrics(null)]).toEqual([true, false, false]);
});

test('a sparkline draws two values or more, left to right, scaled from 0', () => {
    expect(sparkPoints([5])).toBe('');
    expect(sparkPoints([0, 10])).toBe('2,22 98,2');
    expect(sparkPoints([1, Number.NaN, 1]).split(' ').length).toBe(2);
});
