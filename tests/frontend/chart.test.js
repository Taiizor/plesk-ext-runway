// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import PropTypes from 'prop-types';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';
import { axisTimes, chartModel, cleanSamples, moveCursor, nearestPoint, seriesSummary, valueScale } from '../../src/frontend/lib/chart';
import { chartTime } from '../../src/frontend/lib/fmt';
import { chartLimits } from '../../src/frontend/lib/metrics';

mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    Translate: ({ content, params }) => createElement('span', null, params ? content + ' ' + JSON.stringify(params) : content),
    // The library reads the direction of the page.
    isRtl: () => document.documentElement.getAttribute('dir') === 'rtl',
}));
const { default: ChartCard, keyboardFocus } = await import('../../src/frontend/ui/ChartCard');

const original = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', { pretendToBeVisual: true });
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

const COLORS = ['#126ff0', '#019c63'];
const one = (data, extra = {}) => [{ key: 'cpu', color: COLORS[0], data, ...extra }];
const two = (read, write) => [
    { key: 'read', label: 'Read', color: COLORS[0], data: read },
    { key: 'write', label: 'Write', color: COLORS[1], data: write },
];
const render = async props => {
    await act(async () => root.render(createElement(ChartCard, { title: 'Processor usage', unit: 'percent', ...props })));
    return document.getElementById('root');
};
const key = async (element, name, type = 'keydown') => {
    let event;
    await act(async () => {
        event = new dom.window.KeyboardEvent(type, { key: name, bubbles: true, cancelable: true });
        element.dispatchEvent(event);
    });
    return event;
};
/** A key pressed and released, as a reader does: [the keydown, the keyup]. */
const stroke = async (element, name) => [await key(element, name), await key(element, name, 'keyup')];
const pointer = async (element, type, clientX, pointerType = 'mouse') => {
    element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 160, right: 500, bottom: 160 });
    await act(async () => {
        const event = new dom.window.MouseEvent(type, { clientX, bubbles: true, cancelable: true });
        Object.defineProperty(event, 'pointerType', { value: pointerType });
        element.dispatchEvent(event);
    });
};

const sparse = [{ time: 3600, value: 1 }, { time: 7200, value: 2 }, { time: 46800, value: 3 }];

test('the model places samples by their time and breaks a line where samples are missing', () => {
    const model = chartModel({ series: one(sparse), startTime: 0, endTime: 50400, step: 3600, range: '7d', width: 500, unit: 'percent' });
    const line = model.lines[0].line;
    const xs = Array.from(line.matchAll(/[ML] ([\d.]+) [\d.]+/g), match => Number(match[1]));
    expect(xs).toHaveLength(3);
    expect((xs[2] - xs[1]) / (xs[1] - xs[0])).toBeCloseTo(11, 1);
    // The eleven-hour gap is not connected: two segments, the second one a single point.
    expect(line.match(/M /g)).toHaveLength(2);
    expect(model.lines[0].singletons).toHaveLength(1);
    expect(model.points.map(point => point.time)).toEqual([3600, 7200, 46800]);
    // Coordinates of the plot, never text: rounded to a tenth.
    expect(line).not.toContain('NaN');
});

test('without a window the range ends at the last sample, and invalid samples are left out', () => {
    expect(cleanSamples([{ time: 5, value: 1 }, { time: 1, value: 2 }, { time: 3, value: NaN }, { time: null, value: 1 }, null])).toEqual([
        { time: 1, value: 2, peak: null }, { time: 5, value: 1, peak: null },
    ]);
    const model = chartModel({ series: one([{ time: 7200, value: 3 }]), range: '1h' });
    expect([model.first, model.last]).toEqual([3600, 7200]);
    expect(model.lines[0].singletons[0].x).toBe(model.plotRight);
    expect(chartModel({ series: one([]) })).toBeNull();
    expect(chartModel({ series: two([], [{ time: 1, value: NaN }]) })).toBeNull();
    // Samples, but none in the window (it slid past them): the empty state, not a chart without points.
    expect(chartModel({ series: one([{ time: 0, value: 1 }, { time: 60, value: 2 }]), startTime: 3600, endTime: 7200 })).toBeNull();
});

test('the value axis has round steps in the unit of the values', () => {
    expect(valueScale(37, 'percent')).toEqual({ max: 40, ticks: [0, 10, 20, 30, 40] });
    // Below 1 no quarters: 0.25 would read "0.3%".
    expect(valueScale(0, 'percent')).toEqual({ max: 1, ticks: [0, 0.5, 1] });
    expect(valueScale(9, 'percent')).toEqual({ max: 10, ticks: [0, 2.5, 5, 7.5, 10] });
    const mib = 1048576;
    expect(valueScale(5.7 * mib, 'bytes')).toEqual({ max: 6 * mib, ticks: [0, 2 * mib, 4 * mib, 6 * mib] });
    // Round in the unit that is shown (250 KiB), not in bytes (256,000 would read "250 KiB" too, 262,144 "256 KiB").
    expect(valueScale(900 * 1024, 'rate').ticks).toEqual([0, 250 * 1024, 500 * 1024, 750 * 1024, 1000 * 1024]);
    const model = chartModel({ series: one([{ time: 0, value: 12 }, { time: 60, value: 37 }]), startTime: 0, endTime: 60, unit: 'percent' });
    expect(model.yTicks.map(tick => tick.value)).toEqual([0, 10, 20, 30, 40]);
    expect(model.yTicks[0].y).toBe(model.plotBottom);
    expect(model.yTicks[4].y).toBe(model.plotTop);
});

test('two series share one time and value scale; the second is dashed', () => {
    const model = chartModel({
        series: two([{ time: 0, value: 1024 }, { time: 60, value: 2048 }], [{ time: 0, value: 1048576 }, { time: 60, value: 2097152 }]),
        startTime: 0, endTime: 60, unit: 'rate',
    });
    expect(model.lines.map(line => line.dashed)).toEqual([false, true]);
    const startY = line => Number(line.line.match(/M [\d.]+ ([\d.]+)/)[1]);
    expect(startY(model.lines[0])).toBeGreaterThan(startY(model.lines[1]));
    expect(model.points).toHaveLength(2);
    expect(model.points[1].entries.map(entry => entry.key)).toEqual(['read', 'write']);
});

test('the limit is a line when it is near the values and a legend entry when it is far above them', () => {
    const data = [{ time: 0, value: 30 }, { time: 60, value: 40 }];
    const near = chartModel({ series: one(data), startTime: 0, endTime: 60, unit: 'percent', limit: 50 });
    expect(near.scaleMax).toBe(60);
    expect(near.limit).toEqual({ value: 50, drawn: true, y: Math.round((near.plotBottom - (50 / 60) * (near.plotBottom - near.plotTop)) * 10) / 10 });
    const far = chartModel({ series: one(data), startTime: 0, endTime: 60, unit: 'percent', limit: 400 });
    expect(far.limit).toEqual({ value: 400, drawn: false, y: null });
    expect(far.scaleMax).toBe(40);
    expect(chartModel({ series: one(data), startTime: 0, endTime: 60, limit: 0 }).limit).toBeNull();
    expect(chartLimits({ memoryMb: 512, cpuPercent: 150, tasks: 64 })).toEqual({ cpu: 150, memory: 512 * 1048576 });
    expect(chartLimits({ memoryMb: 0, cpuPercent: 0 })).toEqual({ cpu: null, memory: null });
    expect(chartLimits(null)).toEqual({ cpu: null, memory: null });
});

test('the summary of a series: the latest measurement, the average, a peak never below the latest', () => {
    expect(seriesSummary([{ time: 60, value: 0.2, peak: 0.6 }], 0.3)).toEqual({ current: 0.3, average: 0.2, peak: 0.6, count: 1 });
    expect(seriesSummary([{ time: 60, value: 0.2, peak: 0.6 }], 0.8)).toEqual({ current: 0.8, average: 0.2, peak: 0.8, count: 1 });
    expect(seriesSummary([{ time: 0, value: 1, peak: null }, { time: 60, value: 3, peak: null }])).toEqual({ current: 3, average: 2, peak: 3, count: 2 });
    expect(seriesSummary([], null)).toEqual({ current: null, average: null, peak: null, count: 0 });
});

test('the cursor keys walk the time axis left to right, the pointer takes the nearest time', () => {
    expect(moveCursor(null, 'ArrowLeft', 5)).toBe(4);
    expect(moveCursor(null, 'ArrowRight', 5)).toBe(4);
    expect(moveCursor(null, 'Home', 5)).toBe(0);
    expect(moveCursor(2, 'ArrowLeft', 5)).toBe(1);
    expect(moveCursor(2, 'ArrowDown', 5)).toBe(1);
    expect(moveCursor(2, 'ArrowRight', 5)).toBe(3);
    expect(moveCursor(4, 'ArrowRight', 5)).toBe(4);
    expect(moveCursor(0, 'ArrowLeft', 5)).toBe(0);
    expect(moveCursor(30, 'PageDown', 60)).toBe(24);
    expect(moveCursor(30, 'PageUp', 60)).toBe(36);
    expect(moveCursor(3, 'End', 5)).toBe(4);
    expect(moveCursor(3, 'Enter', 5)).toBeUndefined();
    expect(moveCursor(null, 'ArrowLeft', 0)).toBeUndefined();
    const points = [{ x: 10 }, { x: 50 }, { x: 400 }];
    expect(nearestPoint(points, 80)).toBe(1);
    expect(nearestPoint(points, 300)).toBe(2);
    expect(nearestPoint([], 3)).toBeNull();
});

test('times of the axis and of the cursor follow the range in the panel\'s language', () => {
    const moment = new Date(2026, 11, 9, 14, 5).getTime() / 1000;
    expect(chartTime(moment, { range: '1h', locale: 'en-US' })).toBe('2:05 PM');
    expect(chartTime(moment, { range: '24h', locale: 'en-US' })).toBe('2:05 PM');
    expect(chartTime(moment, { range: '24h', detail: true, locale: 'en-US' })).toBe('Wed 2:05 PM');
    expect(chartTime(moment, { range: '7d', locale: 'en-US' })).toBe('Dec 9');
    expect(chartTime(moment, { range: '7d', detail: true, locale: 'de-DE' })).toBe('9. Dez., 14:05');
    expect(chartTime(moment, { range: '1h', locale: 'ar' })).toMatch(/^[\d:\s\u200f\u061c\u0635\u0645]+$/);
    expect(chartTime(null)).toBeNull();
    expect(axisTimes(null)).toEqual([]);
});

test('the chart is an image named by its title and described by a sentence per series', async () => {
    const chart = await render({ series: one([{ time: 0, value: 2 }, { time: 60, value: 4 }], { latestValue: 9 }), startTime: 0, endTime: 60 });
    const section = chart.querySelector('section.rw-chart');
    const title = chart.querySelector('h3.rw-chart__title');
    expect(section.getAttribute('aria-labelledby')).toBe(title.id);
    const svg = chart.querySelector('svg.rw-chart__svg');
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-labelledby')).toBe(title.id);
    const summary = document.getElementById(svg.getAttribute('aria-describedby'));
    expect(summary.className).toBe('rw-visually-hidden');
    const sentence = JSON.parse(summary.textContent.replace(/^Chart\.summary /, ''));
    expect(Object.keys(sentence)).toEqual(['label', 'current', 'average', 'peak']);
    expect(sentence.label).toBe('Processor usage');
    // The values are isolated inside the sentence (a right-to-left language keeps "9%" whole).
    expect(sentence.current).toBe('\u20689%\u2069');
    expect(sentence.average).toBe('\u20683%\u2069');
    expect(sentence.peak).toBe('\u20689%\u2069');
    // The legend says the latest measurement; the facts the average and the peak.
    expect(chart.querySelector('.rw-chart__legend').textContent).toBe('9%');
    expect(chart.querySelector('.rw-chart__stats').textContent).toBe('Domain.metricsAvg3%Domain.metricsPeak9%');
    // No inline style anywhere: the series colour is an attribute of the marks only.
    expect(chart.querySelectorAll('[style]')).toHaveLength(0);
    expect(Array.from(chart.querySelectorAll('[stroke="#126ff0"], [fill="#126ff0"], [stop-color="#126ff0"]')).every(node => node.closest('svg'))).toBe(true);
});

test('the body is left to right in every locale; its time axis runs from the earliest time', async () => {
    document.documentElement.setAttribute('dir', 'rtl');
    const chart = await render({ series: one([{ time: 0, value: 1 }, { time: 3600, value: 2 }]), startTime: 0, endTime: 3600 });
    const body = chart.querySelector('[data-rw-chart]');
    expect(body.getAttribute('dir')).toBe('ltr');
    const times = Array.from(body.querySelectorAll('text[data-rw-axis="time"]'));
    expect(times).toHaveLength(3);
    expect(times.map(node => node.getAttribute('text-anchor'))).toEqual(['start', 'middle', 'end']);
    expect(Number(times[0].getAttribute('x'))).toBeLessThan(Number(times[2].getAttribute('x')));
    // Value labels on the grid lines (not at 0), in the unit of the values.
    expect(Array.from(body.querySelectorAll('.rw-chart__tick--value')).map(node => node.textContent)).toEqual(['0.5%', '1%', '1.5%', '2%']);
    // The texts around the body follow the page: no direction of their own.
    expect(chart.querySelector('.rw-chart__head').getAttribute('dir')).toBeNull();
    expect(chart.querySelector('[data-rw-chart-readout]').getAttribute('dir')).toBeNull();
});

test('the arrow keys move the cursor along the time axis, also right to left, and Escape takes it away', async () => {
    document.documentElement.setAttribute('dir', 'rtl');
    const data = [{ time: 0, value: 1 }, { time: 60, value: 2 }, { time: 120, value: 3 }];
    const chart = await render({ series: one(data), startTime: 0, endTime: 120 });
    const scrub = chart.querySelector('.rw-chart__scrub');
    expect(scrub.getAttribute('role')).toBe('slider');
    expect(scrub.getAttribute('tabindex')).toBe('0');
    expect(scrub.getAttribute('aria-labelledby')).toBe(chart.querySelector('.rw-chart__title').id);
    // The hint is the value text while there is no value; no description repeats it.
    expect(scrub.getAttribute('aria-valuetext')).toBe('Chart.keyboard');
    expect(scrub.hasAttribute('aria-describedby')).toBe(false);
    expect(chart.querySelectorAll('.rw-visually-hidden')).toHaveLength(1);
    expect(keyboardFocus(scrub)).toBe(false);
    await act(async () => scrub.focus());
    expect(keyboardFocus(scrub)).toBe(true);
    expect(chart.querySelector('[data-rw-chart-readout]').textContent).toBe('Chart.keyboard');
    await key(scrub, 'ArrowLeft');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('2');
    // The slider's values are the times of the axis (epoch seconds): the value stays with its time.
    expect([scrub.getAttribute('aria-valuemin'), scrub.getAttribute('aria-valuenow'), scrub.getAttribute('aria-valuemax')]).toEqual(['0', '120', '120']);
    const text = JSON.parse(scrub.getAttribute('aria-valuetext').replace(/^Chart\.point /, ''));
    expect(text.values).toBe('\u20683%\u2069');
    expect(chart.querySelector('[data-rw-chart-readout]').textContent).toContain('3%');
    expect(chart.querySelector('[data-rw-chart-at]').getAttribute('data-rw-chart-at')).toBe('120');
    // ArrowLeft is earlier in a right-to-left page too: the axis does not mirror.
    await key(scrub, 'ArrowLeft');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('1');
    await key(scrub, 'Home');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('0');
    await key(scrub, 'ArrowRight');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('1');
    expect(scrub.getAttribute('aria-valuenow')).toBe('60');
    // Escape takes the cursor away first and goes no further: neither its keydown nor its keyup
    // (the library's drawers close on the keyup) reaches the page.
    const outer = mock();
    document.addEventListener('keydown', outer);
    document.addEventListener('keyup', outer);
    const [down, up] = await stroke(scrub, 'Escape');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('');
    expect([down.defaultPrevented, up.defaultPrevented]).toEqual([true, true]);
    expect(outer).not.toHaveBeenCalled();
    // The readout gives the hint again (the focus came from the keyboard).
    expect(chart.querySelector('[data-rw-chart-readout]').textContent).toBe('Chart.keyboard');
    const [down2, up2] = await stroke(scrub, 'Escape');
    expect([down2.defaultPrevented, up2.defaultPrevented]).toEqual([false, false]);
    expect(outer).toHaveBeenCalledTimes(2);
    document.removeEventListener('keydown', outer);
    document.removeEventListener('keyup', outer);
    // Another key is left alone (Tab moves on).
    await key(scrub, 'ArrowLeft');
    await act(async () => scrub.blur());
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('');
});

test('the pointer and a finger put the cursor on the nearest time; a mouse leaving takes it away', async () => {
    const chart = await render({ series: one(sparse), startTime: 0, endTime: 50400, step: 3600, range: '7d' });
    const scrub = chart.querySelector('.rw-chart__scrub');
    await pointer(scrub, 'pointermove', 80);
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('1');
    expect(chart.querySelector('[data-rw-chart-readout]').textContent).toContain('2%');
    await pointer(scrub, 'pointerout', 600);
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('');
    await pointer(scrub, 'pointerdown', 499, 'touch');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('2');
    // A finger that lifts leaves the value in view.
    await pointer(scrub, 'pointerout', 600, 'touch');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('2');
});

test('two series: the second dashed, each named in the legend, the readout and the value text', async () => {
    const chart = await render({
        title: 'Disk I/O', unit: 'rate', startTime: 0, endTime: 60,
        series: two([{ time: 0, value: 1024 }, { time: 60, value: 2048 }], [{ time: 0, value: 1048576 }, { time: 60, value: 2097152 }]),
    });
    const lines = Array.from(chart.querySelectorAll('path.rw-chart__line'));
    expect(lines.map(line => [line.getAttribute('stroke'), line.getAttribute('stroke-dasharray')])).toEqual([[COLORS[0], null], [COLORS[1], '6 4']]);
    // The legend's marks are dashed like their lines: colour is never the only difference.
    const marks = Array.from(chart.querySelectorAll('.rw-chart__legend .rw-chart__mark line'));
    expect(marks.map(mark => mark.getAttribute('stroke-dasharray'))).toEqual([null, '4 3']);
    expect(chart.querySelector('.rw-chart__legend').textContent).toBe('Read2.0 KiB/sWrite2.0 MiB/s');
    expect(chart.querySelector('.rw-chart__stats').textContent).toContain('Read');
    const scrub = chart.querySelector('.rw-chart__scrub');
    await key(scrub, 'End');
    const text = JSON.parse(scrub.getAttribute('aria-valuetext').replace(/^Chart\.point /, ''));
    expect(text.values).toContain('Chart.pointValue');
    expect(text.values).toContain('Read');
    expect(text.values).toContain('Write');
    expect(chart.querySelector('[data-rw-chart-readout]').textContent).toContain('Read2.0 KiB/s');
    expect(chart.querySelector('[data-rw-chart-readout]').textContent).toContain('Write2.0 MiB/s');
    expect(chart.querySelectorAll('[data-rw-chart-at] circle')).toHaveLength(2);
    const summary = document.getElementById(chart.querySelector('svg.rw-chart__svg').getAttribute('aria-describedby'));
    expect(summary.querySelectorAll('.rw-chart__sentence')).toHaveLength(2);
});

test('"View as table" shows the same values as a table, and "View as chart" brings the chart back', async () => {
    const chart = await render({
        title: 'Disk I/O', unit: 'rate', startTime: 0, endTime: 120,
        series: two([{ time: 0, value: 1024 }, { time: 60, value: 2048 }], [{ time: 60, value: 4096 }, { time: 120, value: 0 }]),
    });
    const toggle = chart.querySelector('[data-rw-action="chart-view"]');
    expect(toggle.textContent).toBe('Chart.asTable');
    await act(async () => toggle.click());
    expect(chart.querySelector('[data-rw-chart]')).toBeNull();
    const box = chart.querySelector('[data-rw-chart-table]');
    expect([box.getAttribute('role'), box.getAttribute('tabindex')]).toEqual(['region', '0']);
    const table = box.querySelector('table');
    expect(table.querySelector('caption').textContent).toBe('Disk I/O');
    expect(Array.from(table.querySelectorAll('thead th')).map(cell => [cell.textContent, cell.getAttribute('scope')])).toEqual([
        ['Chart.time', 'col'], ['Read', 'col'], ['Write', 'col'],
    ]);
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    expect(rows).toHaveLength(3);
    expect(rows.map(row => row.querySelector('th').getAttribute('scope'))).toEqual(['row', 'row', 'row']);
    expect(Array.from(rows[0].querySelectorAll('td')).map(cell => cell.textContent)).toEqual(['1.0 KiB/s', '\u2013Ui.notAvailable']);
    expect(Array.from(rows[2].querySelectorAll('td')).map(cell => cell.textContent)).toEqual(['\u2013Ui.notAvailable', '0 B/s']);
    // The legend and the facts stay above the table.
    expect(chart.querySelector('.rw-chart__legend')).not.toBeNull();
    expect(chart.querySelector('[data-rw-action="chart-view"]').textContent).toBe('Chart.asChart');
    await act(async () => chart.querySelector('[data-rw-action="chart-view"]').click());
    expect(chart.querySelector('[data-rw-chart-table]')).toBeNull();
    expect(chart.querySelector('[data-rw-chart] svg[role="img"]')).not.toBeNull();
});

test('a limit near the values is a dotted line with its value; a far one is named in the legend', async () => {
    let chart = await render({ series: one([{ time: 0, value: 30 }, { time: 60, value: 45 }]), startTime: 0, endTime: 60, limit: 50 });
    expect(chart.querySelector('[data-rw-chart-limit]').getAttribute('data-rw-chart-limit')).toBe('line');
    expect(chart.querySelector('[data-rw-chart-limit]').textContent).toBe('Chart.limit50%');
    expect(chart.querySelector('[data-rw-chart-limit-line]').getAttribute('stroke-dasharray')).toBe('2 3');
    expect(Array.from(chart.querySelectorAll('.rw-chart__tick--value')).map(node => node.textContent)).toContain('50%');
    const summary = document.getElementById(chart.querySelector('svg.rw-chart__svg').getAttribute('aria-describedby'));
    // A sentence of its own from a template: the word and the value in the order of the language.
    const sentences = Array.from(summary.querySelectorAll('.rw-chart__sentence')).map(node => node.textContent);
    expect(sentences[1]).toBe('Chart.limitValue ' + JSON.stringify({ value: '\u206850%\u2069' }));
    chart = await render({ series: one([{ time: 0, value: 3 }, { time: 60, value: 4 }]), startTime: 0, endTime: 60, limit: 200 });
    expect(chart.querySelector('[data-rw-chart-limit]').getAttribute('data-rw-chart-limit')).toBe('legend');
    expect(chart.querySelector('[data-rw-chart-limit-line]')).toBeNull();
});

test('a range without samples says so, with no chart, no cursor and no table', async () => {
    const chart = await render({ series: one([{ time: 0, value: NaN }]), startTime: 0, endTime: 60, latestValue: 3 });
    expect(chart.querySelector('[data-rw-empty="chart"]').textContent).toBe('Ui.noDataRange');
    expect(chart.querySelector('[data-rw-chart]')).toBeNull();
    expect(chart.querySelector('[data-rw-action="chart-view"]')).toBeNull();
    expect(chart.querySelector('.rw-chart__title').textContent).toBe('Processor usage');
});

test('Escape on the cursor inside a drawer: the first one takes the cursor away, the drawer stays; the second closes it', async () => {
    // A stand-in of the library's Overlay (every Drawer): it closes on the keyup of Escape unless that keyup was handled.
    const closes = [];
    const Drawer = ({ children }) => createElement('div', {
        role: 'dialog',
        onKeyUp: event => {
            if (!event.isDefaultPrevented() && event.key === 'Escape') {
                closes.push(event.key);
            }
        },
    }, children);
    await act(async () => root.render(createElement(Drawer, null,
        createElement(ChartCard, { title: 'Processor usage', unit: 'percent', series: one([{ time: 0, value: 1 }, { time: 60, value: 2 }]), startTime: 0, endTime: 60 }))));
    const scrub = document.querySelector('.rw-chart__scrub');
    await act(async () => scrub.focus());
    await stroke(scrub, 'ArrowLeft');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('1');
    await stroke(scrub, 'Escape');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('');
    expect(closes).toEqual([]);
    await stroke(scrub, 'Escape');
    expect(closes).toEqual(['Escape']);
    // A keyup of Escape without the keydown that took the cursor (the focus came with the key held) is not kept either.
    await stroke(scrub, 'ArrowLeft');
    await key(scrub, 'Escape', 'keyup');
    expect(closes).toEqual(['Escape', 'Escape']);
});

test('the cursor stays on its time while a poll slides the window, and goes when that time leaves it', async () => {
    const at = (start, end) => ({ series: one([0, 60, 120, 180, 240].filter(time => time >= start && time <= end).map(time => ({ time, value: time / 60 }))), startTime: start, endTime: end });
    let chart = await render(at(0, 120));
    const scrub = chart.querySelector('.rw-chart__scrub');
    await act(async () => scrub.focus());
    await key(scrub, 'ArrowLeft');
    await key(scrub, 'ArrowLeft');
    const text = scrub.getAttribute('aria-valuetext');
    expect([scrub.getAttribute('data-rw-chart-cursor'), scrub.getAttribute('aria-valuenow')]).toEqual(['1', '60']);
    // The next poll: one sample more at the end, one less at the start. The cursor keeps 60 s, now the first point.
    chart = await render(at(60, 180));
    expect([scrub.getAttribute('data-rw-chart-cursor'), scrub.getAttribute('aria-valuenow')]).toEqual(['0', '60']);
    expect(scrub.getAttribute('aria-valuetext')).toBe(text);
    expect(chart.querySelector('[data-rw-chart-at]').getAttribute('data-rw-chart-at')).toBe('60');
    // The time has left the window: no cursor, and the arrow keys start again at the latest value.
    chart = await render(at(120, 240));
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('');
    expect(chart.querySelector('[data-rw-chart-at]')).toBeNull();
    await key(scrub, 'ArrowLeft');
    expect(scrub.getAttribute('aria-valuenow')).toBe('240');
});

test('the hint on the keys is for the keyboard: a click that focuses the cursor shows none', async () => {
    const chart = await render({ series: one([{ time: 0, value: 1 }, { time: 60, value: 2 }]), startTime: 0, endTime: 60 });
    const scrub = chart.querySelector('.rw-chart__scrub');
    const readout = () => chart.querySelector('[data-rw-chart-readout]').textContent;
    // As in the browser after a click: the focus is not :focus-visible.
    const matches = scrub.matches.bind(scrub);
    scrub.matches = selector => (selector === ':focus-visible' ? false : matches(selector));
    await pointer(scrub, 'pointerdown', 499);
    await act(async () => scrub.focus());
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('1');
    await pointer(scrub, 'pointerout', 600);
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('');
    expect(readout()).toBe('');
    // A key turns it into keyboard use: the values, and after Escape the hint.
    await key(scrub, 'End');
    expect(readout()).toContain('2%');
    await stroke(scrub, 'Escape');
    expect(readout()).toBe('Chart.keyboard');
    await act(async () => scrub.blur());
    expect(readout()).toBe('');
    // Where the browser cannot tell, the hint is shown.
    expect(keyboardFocus({ matches: () => {
        throw new Error('unknown pseudo-class');
    } })).toBe(true);
});

test('the time axis of 24 hours names the weekday at its ends: the start is yesterday', async () => {
    const end = new Date(2026, 11, 10, 0, 7).getTime() / 1000;
    const start = end - 86400;
    const chart = await render({ series: one([{ time: start + 300, value: 1 }, { time: end, value: 2 }]), startTime: start, endTime: end, step: 300, range: '24h' });
    const times = Array.from(chart.querySelectorAll('text[data-rw-axis="time"]')).map(node => node.textContent);
    expect(times).toEqual([
        chartTime(start, { range: '24h', detail: true }),
        chartTime((start + end) / 2, { range: '24h' }),
        chartTime(end, { range: '24h', detail: true }),
    ]);
    expect(times[0]).not.toBe(times[2]);
    expect(times[0].endsWith(chartTime(end, { range: '24h' }))).toBe(true);
    // The hour is time only, as before.
    const hour = await render({ series: one([{ time: end - 60, value: 1 }, { time: end, value: 2 }]), startTime: end - 3600, endTime: end });
    expect(Array.from(hour.querySelectorAll('text[data-rw-axis="time"]')).map(node => node.textContent)[2]).toBe(chartTime(end, { range: '1h' }));
});

test('the title is a string: it goes into the sentences of the chart', () => {
    expect(ChartCard.propTypes.title).toBe(PropTypes.string.isRequired);
});

test('the heading level follows the place of the chart', async () => {
    const chart = await render({ series: one([{ time: 0, value: 1 }]), startTime: 0, endTime: 60, headingLevel: 4 });
    expect(chart.querySelector('.rw-chart__title').tagName).toBe('H4');
});
