// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';
import { SERIES_COLORS } from '../../src/frontend/lib/chartColors';

mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    useTranslate: () => key => key,
    Grid: ({ children }) => createElement('div', null, children),
    GridCol: ({ children }) => createElement('div', null, children),
    Alert: ({ children }) => createElement('div', { role: 'alert' }, children),
    Button: ({ children }) => createElement('button', null, children),
    Label: ({ children }) => createElement('span', null, children),
    Panel: ({ children }) => createElement('section', null, children),
    Text: ({ children }) => createElement('span', null, children),
    Translate: ({ content, params }) => createElement('span', null, content, params && params.time),
    // The library reads the direction of the page.
    isRtl: () => document.documentElement.getAttribute('dir') === 'rtl',
}));
const { default: MetricsView } = await import('../../src/frontend/app/views/MetricsView');

const original = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
});

test('application overview keeps four charts and plots I/O rates instead of capacity', async () => {
    const api = { get: mock(() => Promise.resolve({
        start_time: 0, end_time: 60, step: 60,
        metrics: [{ time: 0, net_rate: 987654321 },
            { time: 60, cpu: 1, memory_used: 1048576, disk: 1099511627776, net_rate: 987654321,
                disk_read_rate: 2048, disk_write_rate: 4096, net_rx_rate: 1024, net_tx_rate: 2048 }],
        latest: { cpu_percent: 1, memory_used_bytes: 1048576, disk_bytes: 1099511627776, net_rate: 1024,
            disk_read_rate: 2048, disk_write_rate: 4096, net_rx_rate: 4096, net_tx_rate: 8192 },
    })) };
    // The metrics of the console's Overview tab and of the drawer "Resource usage" (MetricsView with ChartCard).
    await act(async () => root.render(createElement(MetricsView, { api, siteId: '17', range: '1h', onRange: mock(), charts: 'shown' })));
    expect(api.get).toHaveBeenCalledWith('app/metrics', { site_id: '17', range: '1h' });
    const charts = () => Array.from(document.querySelectorAll('[data-rw-charts] [data-rw-chart-card]'));
    expect(charts().map(chart => chart.getAttribute('data-rw-chart-card'))).toEqual(['cpu', 'memory', 'disk', 'network']);
    expect(document.querySelectorAll('[data-rw-charts] svg[role="img"]')).toHaveLength(4);
    const diskChart = charts()[2];
    expect(diskChart.querySelectorAll('path.rw-chart__line')).toHaveLength(2);
    expect(diskChart.textContent).toContain('Domain.metricsDiskIO');
    expect(diskChart.querySelector('.rw-chart__legend').textContent).toBe('Domain.metricsRead2.0 KiB/sDomain.metricsWrite4.0 KiB/s');
    expect(document.body.textContent).not.toContain('TiB');
    const networkChart = charts()[3];
    const paths = networkChart.querySelectorAll('path.rw-chart__line');
    expect(paths).toHaveLength(2);
    expect(paths[0].getAttribute('d')).not.toContain('L ');
    expect(paths[1].getAttribute('d')).not.toContain('L ');
    // The legend of a chart names the last sample of its range; the tile above it the latest measurement.
    expect(networkChart.querySelector('.rw-chart__legend').textContent).toBe('Domain.metricsDownload1.0 KiB/sDomain.metricsUpload2.0 KiB/s');
    expect(document.querySelector('[data-rw-tiles]').textContent).toContain('Domain.metricsNetwork12 KiB/s');
    // The memory chart is in bytes, like its tile ("1.0 MiB"), on a value axis of the same unit.
    expect(charts()[1].querySelector('.rw-chart__legend').textContent).toBe('1.0 MiB');
    expect(Array.from(charts()[1].querySelectorAll('.rw-chart__tick--value')).map(node => node.textContent)).toEqual(['512 KiB', '1.0 MiB']);
    const scrub = networkChart.querySelector('.rw-chart__scrub');
    scrub.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 160 });
    await act(async () => scrub.dispatchEvent(new dom.window.MouseEvent('pointermove', { clientX: 490, bubbles: true })));
    const readout = networkChart.querySelector('[data-rw-chart-readout]');
    expect(readout.textContent).toContain('Domain.metricsDownload1.0 KiB/s');
    expect(readout.textContent).toContain('Domain.metricsUpload2.0 KiB/s');
});

test('the processor and memory charts mark the limits of the application', async () => {
    const api = { get: mock(() => Promise.resolve({
        start_time: 0, end_time: 120, step: 60,
        metrics: [{ time: 60, cpu: 30, memory_used: 6 * 1048576 }, { time: 120, cpu: 40, memory_used: 7 * 1048576 }],
        latest: { cpu_percent: 40, memory_used_bytes: 7 * 1048576 },
    })) };
    await act(async () => root.render(createElement(MetricsView, {
        api, siteId: '17', range: '1h', onRange: mock(), charts: 'shown', limits: { memoryMb: 512, cpuPercent: 50, tasks: 0 }, headingLevel: 4,
    })));
    const [cpu, memory, disk] = Array.from(document.querySelectorAll('[data-rw-charts] [data-rw-chart-card]'));
    // 50 % is near 40 %: a line; 512 MiB is far above 7 MiB: named in the legend only.
    expect(cpu.querySelector('[data-rw-chart-limit]').getAttribute('data-rw-chart-limit')).toBe('line');
    expect(cpu.querySelector('[data-rw-chart-limit]').textContent).toBe('Chart.limit50%');
    expect(memory.querySelector('[data-rw-chart-limit]').getAttribute('data-rw-chart-limit')).toBe('legend');
    expect(memory.querySelector('[data-rw-chart-limit]').textContent).toBe('Chart.limit512 MiB');
    expect(disk.querySelector('[data-rw-chart-limit]')).toBeNull();
    // Under the "Metrics" heading of the console the tiles and the charts are one level lower.
    expect(cpu.querySelector('.rw-chart__title').tagName).toBe('H4');
    expect(document.querySelector('[data-rw-tiles] .rw-stat__label').tagName).toBe('H4');
});

test('legacy combined traffic is kept unknown for both network directions', async () => {
    const api = { get: mock(() => Promise.resolve({
        metrics: [{ time: 60, net_rate: 1024 }], latest: { net_rate: 2048 },
    })) };
    await act(async () => root.render(createElement(MetricsView, { api, siteId: '17', range: '1h', onRange: mock(), charts: 'shown' })));
    // Neither direction is known: the range has no sample that MetricsView can show.
    expect(document.querySelector('[data-rw-empty="metrics"]')).not.toBeNull();
    expect(document.querySelector('[data-rw-charts]')).toBeNull();
    expect(document.body.textContent).not.toContain('KiB/s');
});

// WCAG 2 contrast of two "#rrggbb" colors, and what Plesk's dark theme makes of a color: it
// filters the whole page with invert(.9) hue-rotate(180deg) (in sRGB) instead of using own colors.
const channels = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
const luminance = rgb => {
    const [r, g, b] = rgb.map(value => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (first, second) => {
    const [high, low] = [luminance(first), luminance(second)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
};
const darkTheme = rgb => {
    const [r, g, b] = rgb.map(value => 0.9 - 0.8 * value);
    return [-0.574 * r + 1.430 * g + 0.144 * b, 0.426 * r + 0.430 * g + 0.144 * b, 0.426 * r + 1.430 * g - 0.856 * b]
        .map(value => Math.max(0, Math.min(1, value)));
};

test('every series color keeps 3:1 against the chart surface in the light and in the dark theme', () => {
    const surface = channels('#ffffff');
    expect(contrast(channels('#000000'), surface)).toBeCloseTo(21, 5);
    expect(Object.keys(SERIES_COLORS)).toEqual(['cpu', 'memory', 'read', 'write', 'download', 'upload']);
    Object.keys(SERIES_COLORS).forEach(name => {
        const color = channels(SERIES_COLORS[name]);
        expect([name, 'light', contrast(color, surface) >= 3]).toEqual([name, 'light', true]);
        expect([name, 'dark', contrast(darkTheme(color), darkTheme(surface)) >= 3]).toEqual([name, 'dark', true]);
    });
    // The colors this palette replaced fail the same check (the lines were hard to see).
    expect(contrast(channels('#f59e0b'), surface)).toBeLessThan(3);
    expect(contrast(channels('#06b6d4'), surface)).toBeLessThan(3);
});
