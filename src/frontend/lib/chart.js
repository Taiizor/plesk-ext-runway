// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The geometry and the numbers of a time series chart (ui/ChartCard.js, docs/UI-REDESIGN.md
 * sections 6.2, 9.4 and 11.1): the samples of each series cleaned and sorted, the time window, a
 * value scale with round steps in the unit of the values, the lines (broken where samples are
 * missing for longer than one and a half steps), the points of the time axis that the cursor walks
 * along, the limit line, the summary values of each series and the cursor's keys. Pure functions:
 * coordinates of an SVG drawn left to right in every locale, never text anybody reads.
 */

/** The length of each range of the metrics in seconds, and the step of its samples (helper metrics.py). */
export const RANGE_SECONDS = { '1h': 3600, '24h': 86400, '7d': 604800 };
export const RANGE_STEP = { '1h': 60, '24h': 300, '7d': 3600 };

/** The plot: its height in CSS pixels, the room for the time axis below it and the inner margins. */
export const PLOT = { height: 140, axis: 20, padTop: 18, padBottom: 4, padX: 6 };

/** A limit farther above the highest value than this factor is named in the legend, not drawn (the line would flatten the data). */
export const LIMIT_SCALE_FACTOR = 2;

const isNumber = value => typeof value === 'number' && isFinite(value);

/** The samples of a series: [{time, value, peak}] with a finite time and value, oldest first. */
export const cleanSamples = data => (Array.isArray(data) ? data : [])
    .filter(sample => sample && isNumber(sample.time) && isNumber(sample.value))
    .map(sample => ({ time: sample.time, value: sample.value, peak: isNumber(sample.peak) ? sample.peak : null }))
    .sort((a, b) => a.time - b.time);

/**
 * The summary of a series: `current` (the latest measurement where the caller has one, else the
 * last sample), `average` of the samples, `peak` (the highest sample or bucket peak, never below
 * the latest measurement). Null each for a series without samples.
 */
export const seriesSummary = (samples, latest = null) => {
    const list = Array.isArray(samples) ? samples : [];
    if (!list.length) {
        return { current: isNumber(latest) ? latest : null, average: null, peak: isNumber(latest) ? latest : null, count: 0 };
    }
    const values = list.map(sample => sample.value);
    const peaks = list.map(sample => (isNumber(sample.peak) ? Math.max(sample.peak, sample.value) : sample.value));
    const current = isNumber(latest) ? latest : values[values.length - 1];
    return {
        current,
        average: values.reduce((total, value) => total + value, 0) / values.length,
        peak: Math.max(...peaks, isNumber(latest) ? latest : -Infinity),
        count: list.length,
    };
};

/**
 * A round step for a scale from 0 to `max` with about `count` intervals: 1, 2, 2.5 or 5 times a
 * power of ten (2.5 not below 1, whose quarters lib/fmt.js would round), in the unit that is shown:
 * KiB, MiB or GiB for bytes (so a step reads "250 KiB", not "244 KiB").
 */
export const niceStep = (max, unit = 'number', count = 4) => {
    if (!isNumber(max) || max <= 0) {
        return 1;
    }
    let base = 1;
    if (unit === 'bytes' || unit === 'rate') {
        while (max / base >= 1024) {
            base *= 1024;
        }
    }
    const raw = max / base / count;
    const power = Math.pow(10, Math.floor(Math.log10(raw)));
    const fraction = raw / power;
    // 2.5 only from a power of one up: 0.25 would be shown as "0.3" (one decimal, lib/fmt.js).
    const quarter = power >= 1 && fraction <= 2.5;
    const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : quarter ? 2.5 : fraction <= 5 ? 5 : 10;
    return nice * power * base;
};

/** The value scale: {max, ticks} from 0 to a round maximum at or above `top` (at least 1 for a percentage, 1 KiB for bytes). */
export const valueScale = (top, unit = 'number', count = 4) => {
    const floor = unit === 'percent' ? 1 : (unit === 'bytes' || unit === 'rate' ? 1024 : 1);
    const high = Math.max(isNumber(top) ? top : 0, floor);
    const step = niceStep(high, unit, count);
    const max = Math.ceil(high / step - 1e-9) * step;
    const ticks = [];
    for (let value = 0; value <= max + step / 2; value += step) {
        ticks.push(Math.round(value * 1e6) / 1e6);
    }
    return { max, ticks };
};

/**
 * Everything the chart draws for a width in CSS pixels: `series` [{key, label, color, data,
 * latestValue}] (the first is solid, the others dashed), the window (`startTime`, `endTime`,
 * `step` in seconds; without them the range ending at the last sample), `unit` of the values
 * (percent, bytes, rate) and `limit` (a value in the same unit, or null).
 *
 * Returns null without any sample in the window (the empty state). Otherwise {width, height, plotBottom, first, last, yTicks
 * [{value, y}], lines [{key, label, color, dashed, line, area, singletons}], points [{time, x,
 * entries [{key, label, color, value, y}]}] (one per time that any series has, oldest first),
 * limit {value, y, drawn}, summaries {key: seriesSummary}}.
 */
export const chartModel = ({ series = [], startTime = null, endTime = null, step = null, range = '1h', width = 500, unit = 'number', limit = null } = {}) => {
    const datasets = (Array.isArray(series) ? series : []).map((item, index) => ({
        key: String(item.key || index),
        label: item.label || '',
        color: item.color,
        dashed: index > 0,
        samples: cleanSamples(item.data),
        latest: isNumber(item.latestValue) ? item.latestValue : null,
    }));
    const all = datasets.flatMap(item => item.samples);
    if (!all.length) {
        return null;
    }
    const last = isNumber(endTime) ? endTime : Math.max(...all.map(sample => sample.time));
    const first = isNumber(startTime) ? startTime : last - (RANGE_SECONDS[range] || RANGE_SECONDS['1h']);
    const span = Math.max(1, last - first);
    const gap = (isNumber(step) && step > 0 ? step : (RANGE_STEP[range] || 60)) * 1.5;
    const inWindow = datasets.map(item => ({ ...item, samples: item.samples.filter(sample => sample.time >= first && sample.time <= last) }));
    // Samples outside the window only (a window that slid past them): nothing to draw, no point for the cursor.
    if (!inWindow.some(item => item.samples.length)) {
        return null;
    }
    const summaries = {};
    inWindow.forEach(item => {
        summaries[item.key] = seriesSummary(item.samples, item.latest);
    });
    const dataTop = Math.max(0, ...inWindow.flatMap(item => item.samples.map(sample => sample.value)));
    const limitValue = isNumber(limit) && limit > 0 ? limit : null;
    const limitDrawn = limitValue !== null && limitValue <= Math.max(dataTop, 0) * LIMIT_SCALE_FACTOR;
    const scale = valueScale(Math.max(dataTop, limitDrawn ? limitValue : 0), unit);
    const w = Math.max(120, Math.round(isNumber(width) ? width : 500));
    const top = PLOT.padTop;
    const bottom = PLOT.height - PLOT.padBottom;
    const innerW = w - PLOT.padX * 2;
    const x = time => PLOT.padX + ((time - first) / span) * innerW;
    const y = value => bottom - (Math.max(0, value) / scale.max) * (bottom - top);
    const round = value => Math.round(value * 10) / 10;
    const byTime = new Map();
    const lines = inWindow.map(item => {
        const segments = [];
        item.samples.forEach((sample, index) => {
            if (index === 0 || sample.time - item.samples[index - 1].time > gap) {
                segments.push([]);
            }
            const point = { time: sample.time, x: round(x(sample.time)), y: round(y(sample.value)), value: sample.value };
            segments[segments.length - 1].push(point);
            if (!byTime.has(sample.time)) {
                byTime.set(sample.time, { time: sample.time, x: point.x, entries: [] });
            }
            byTime.get(sample.time).entries.push({ key: item.key, label: item.label, color: item.color, dashed: item.dashed, value: sample.value, y: point.y });
        });
        const line = segments.map(segment => segment.map((point, index) => (index === 0 ? 'M' : 'L') + ' ' + point.x + ' ' + point.y).join(' ')).join(' ');
        const area = segments.filter(segment => segment.length > 1).map(segment => segment.map((point, index) => (index === 0 ? 'M' : 'L') + ' ' + point.x + ' ' + point.y).join(' ')
            + ' L ' + segment[segment.length - 1].x + ' ' + bottom + ' L ' + segment[0].x + ' ' + bottom + ' Z').join(' ');
        return {
            key: item.key, label: item.label, color: item.color, dashed: item.dashed, line, area,
            singletons: segments.filter(segment => segment.length === 1).map(segment => segment[0]),
        };
    });
    return {
        width: w,
        height: PLOT.height + PLOT.axis,
        plotTop: top,
        plotBottom: bottom,
        plotLeft: PLOT.padX,
        plotRight: w - PLOT.padX,
        first,
        last,
        yTicks: scale.ticks.map(value => ({ value, y: round(y(value)) })),
        scaleMax: scale.max,
        lines,
        points: Array.from(byTime.values()).sort((a, b) => a.time - b.time),
        limit: limitValue === null ? null : { value: limitValue, drawn: limitDrawn, y: limitDrawn ? round(y(limitValue)) : null },
        summaries,
    };
};

/** The point of `points` nearest to `x` (CSS pixels of the plot), by its place on the time axis; null without points. */
export const nearestPoint = (points, x) => {
    let best = null;
    (Array.isArray(points) ? points : []).forEach((point, index) => {
        if (best === null || Math.abs(point.x - x) < Math.abs(points[best].x - x)) {
            best = index;
        }
    });
    return best;
};

/**
 * The cursor after a key (section 11.2, rule 10: the time axis runs left to right in every
 * locale, so ArrowLeft is always earlier): ArrowLeft and ArrowDown one point earlier, ArrowRight
 * and ArrowUp one later (the keys of a slider), PageDown and PageUp a tenth of the points, Home and
 * End the first and the last. Without a cursor every key starts at the latest point, Home at the
 * first. `undefined` for a key the cursor does not handle.
 */
export const moveCursor = (index, key, count) => {
    if (!count) {
        return undefined;
    }
    const lastIndex = count - 1;
    const page = Math.max(1, Math.round(count / 10));
    const clamp = value => Math.max(0, Math.min(lastIndex, value));
    const start = index === null || index === undefined;
    switch (key) {
    case 'Home':
        return 0;
    case 'End':
        return lastIndex;
    case 'ArrowLeft':
    case 'ArrowDown':
        return start ? lastIndex : clamp(index - 1);
    case 'ArrowRight':
    case 'ArrowUp':
        return start ? lastIndex : clamp(index + 1);
    case 'PageDown':
        return start ? lastIndex : clamp(index - page);
    case 'PageUp':
        return start ? lastIndex : clamp(index + page);
    default:
        return undefined;
    }
};

/** The three times of the time axis: the start, the middle and the end of the window. */
export const axisTimes = model => (model ? [model.first, (model.first + model.last) / 2, model.last] : []);
