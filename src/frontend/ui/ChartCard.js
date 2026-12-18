// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { axisTimes, chartModel, moveCursor, nearestPoint } from '../lib/chart';
import { bytes, chartTime, list, number, percent, rate, UNKNOWN } from '../lib/fmt';
import { isolate } from '../lib/format';
import NotAvailable from './NotAvailable';
import { useUid } from './uid';

/** The formatter of each unit of the values (lib/fmt.js, the panel's language). */
const FORMAT = { percent, bytes, rate, number: value => number(value, { maximumFractionDigits: 1 }) };
/** The dash of every series after the first and of the limit line: colour is never the only difference. */
const DASH = '6 4';
const LIMIT_DASH = '2 3';

/**
 * Whether an element has the keyboard's focus (:focus-visible), not a click's: the readout's hint
 * on the keys is for a keyboard user. True where the browser cannot tell.
 */
export const keyboardFocus = node => {
    try {
        return Boolean(node && node.matches(':focus-visible'));
    } catch (_error) {
        return true;
    }
};

/** The mark of a series (or of the limit) in the legend and the readout: a short line, dashed like its line. */
const LineMark = ({ color = null, dashed = false, limit = false }) => (
    <svg className="rw-chart__mark" viewBox="0 0 16 8" width="16" height="8" aria-hidden="true" focusable="false">
        <line
            x1="1"
            y1="4"
            x2="15"
            y2="4"
            className={limit ? 'rw-chart__limit' : undefined}
            stroke={limit ? undefined : color}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={limit ? LIMIT_DASH : (dashed ? '4 3' : undefined)}
        />
    </svg>
);

LineMark.propTypes = {
    color: PropTypes.string,
    dashed: PropTypes.bool,
    limit: PropTypes.bool,
};

/**
 * A time series chart with its numbers (docs/UI-REDESIGN.md sections 6.2, 9.4, 11.1 and 11.2): the
 * title (a heading), a legend (each series with its mark and its current value, and the limit),
 * the average and the peak of each series, and either the chart or the same values as a table
 * ("View as table" / "View as chart").
 *
 * The chart's body is left to right in every locale (the time axis runs from the earliest time on
 * the left); the title, the legend, the readout and the table follow the page. The body is an SVG
 * drawn for its measured width: a value axis with round steps in the unit of the values (labels on
 * the grid lines), the first series solid with its area, the others dashed, the limit as a dotted
 * line with its value when it lies within twice the highest value (otherwise the legend names it),
 * and the time axis with the start, the middle and the end of the window. It is an image
 * (role="img") named by the title and described by one sentence per series ("now", "average",
 * "peak": `Chart.summary`). Over it lies the cursor: a slider of the points of the time axis that
 * the pointer (also a finger, dragged sideways) and the arrow keys move (ArrowLeft is earlier in
 * every locale, section 11.2 rule 10; Home, End, PageUp, PageDown; Escape takes it away and goes no
 * further: the library's drawers close on the keyup of Escape, so that keyup is kept from them too).
 * The cursor stands on a time, not on a place: a poll that slides the window leaves it on its time
 * (and takes it away once that time has left the window). The readout below the chart shows the
 * time and the values at the cursor, or how to use the keys while the cursor has the keyboard's
 * focus without a value (not after a click); the slider says them as its value text.
 *
 * `series`: [{key, label, color, data: [{time, value, peak}], latestValue}] (a series colour of
 * lib/chartColors.js; `label` may stay empty for a chart of one series); `unit`: percent, bytes,
 * rate or number; `limit`: a value in that unit, or null; `startTime`, `endTime`, `step`:
 * the window of api/app/metrics (epoch seconds); `range`: 1h, 24h or 7d.
 */
const ChartCard = ({
    title, series, unit = 'number', range = '1h', startTime = null, endTime = null, step = null, limit = null, headingLevel = 3, id = null,
}) => {
    const translate = useTranslate();
    const uid = useUid('chart');
    const titleId = uid + '-title';
    const summaryId = uid + '-summary';
    const gradientId = uid + '-area';
    const Heading = 'h' + ([3, 4, 5].indexOf(headingLevel) === -1 ? 3 : headingLevel);
    const [view, setView] = useState('chart');
    const [width, setWidth] = useState(500);
    const [cursor, setCursor] = useState(null);
    const [hint, setHint] = useState(false);
    const escaped = useRef(false);
    const body = useRef(null);
    const format = FORMAT[unit] || FORMAT.number;
    const show = value => (value === null || value === undefined ? UNKNOWN : (format(value) || UNKNOWN));
    const spoken = value => (value === null || value === undefined ? translate('Ui.notAvailable') : isolate(format(value) || translate('Ui.notAvailable')));
    const items = Array.isArray(series) ? series : [];
    const model = useMemo(
        () => chartModel({ series: Array.isArray(series) ? series : [], startTime, endTime, step, range, width, unit, limit }),
        [series, startTime, endTime, step, range, width, unit, limit],
    );
    const drawn = view === 'chart' && Boolean(model);

    // The SVG is drawn for the width of its box: text in it keeps its size, and nothing scales.
    useLayoutEffect(() => {
        const node = body.current;
        if (!node) {
            return undefined;
        }
        const measure = () => {
            const box = node.getBoundingClientRect();
            if (box.width > 0) {
                setWidth(Math.round(box.width));
            }
        };
        measure();
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
        if (observer) {
            observer.observe(node);
        }
        window.addEventListener('resize', measure);
        return () => {
            if (observer) {
                observer.disconnect();
            }
            window.removeEventListener('resize', measure);
        };
    }, [drawn]);

    const points = model ? model.points : [];
    // The cursor keeps its time: each poll slides the window, and the index of that time with it.
    const found = cursor ? points.findIndex(candidate => candidate.time === cursor.time) : -1;
    const index = found === -1 ? null : found;
    const point = index === null ? null : points[index];
    const latest = points.length ? points[points.length - 1] : null;
    const place = at => (at !== null && points[at] ? { time: points[at].time } : null);
    const labelOf = item => item.label || title;
    const detailTime = time => chartTime(time, { range, detail: true }) || UNKNOWN;
    const valueText = point ? translate('Chart.point', {
        time: detailTime(point.time),
        values: items.length > 1
            ? list(point.entries.map(entry => translate('Chart.pointValue', { label: labelOf(entry), value: spoken(entry.value) })))
            : spoken(point.entries[0] ? point.entries[0].value : null),
    }) : translate('Chart.keyboard');

    const pointAt = event => {
        const box = event.currentTarget.getBoundingClientRect();
        const scale = box.width > 0 ? model.width / box.width : 1;
        return nearestPoint(points, (event.clientX - box.left) * scale);
    };
    const onPointer = event => {
        if (!model || (event.pointerType === 'mouse' && event.type === 'pointerdown' && event.button !== 0)) {
            return;
        }
        if (event.type === 'pointerdown') {
            setHint(false);
        }
        const at = place(pointAt(event));
        if (at) {
            setCursor({ ...at, source: 'pointer' });
        }
    };
    const onKeyDown = event => {
        if (event.altKey || event.ctrlKey || event.metaKey) {
            return;
        }
        if (event.key === 'Escape') {
            if (index !== null) {
                // The library's Overlay (every Drawer) closes on the keyup of Escape: onKeyUp keeps that one too.
                event.preventDefault();
                event.stopPropagation();
                escaped.current = true;
                setCursor(null);
            }
            return;
        }
        const next = moveCursor(index, event.key, points.length);
        if (next === undefined) {
            return;
        }
        event.preventDefault();
        setHint(true);
        setCursor({ ...place(next), source: 'key' });
    };
    const onKeyUp = event => {
        if (event.key === 'Escape' && escaped.current) {
            escaped.current = false;
            event.preventDefault();
            event.stopPropagation();
        }
    };

    const summaries = model ? model.summaries : {};
    const keyOf = (item, at) => String(item.key || at);
    const legend = (
        <ul className="rw-chart__legend">
            {items.map((item, at) => {
                const summary = summaries[keyOf(item, at)] || { current: Number.isFinite(item.latestValue) ? item.latestValue : null };
                return (
                    <li key={keyOf(item, at)} className="rw-chart__key" data-rw-chart-series={keyOf(item, at)}>
                        {item.label || items.length > 1 ? <LineMark color={item.color} dashed={at > 0} /> : null}
                        {item.label ? <span className="rw-chart__key-label">{item.label}</span> : null}
                        <span className="rw-chart__now"><bdi dir="ltr">{show(summary.current)}</bdi></span>
                    </li>
                );
            })}
            {model && model.limit ? (
                <li className="rw-chart__key" data-rw-chart-limit={model.limit.drawn ? 'line' : 'legend'}>
                    <LineMark limit />
                    <span className="rw-chart__key-label"><Translate content="Chart.limit" /></span>
                    <span className="rw-chart__now"><bdi dir="ltr">{show(model.limit.value)}</bdi></span>
                </li>
            ) : null}
        </ul>
    );
    const stats = model ? (
        <div className="rw-chart__stats">
            {items.map((item, at) => {
                const summary = summaries[keyOf(item, at)];
                return (
                    <span key={keyOf(item, at)} className="rw-cluster rw-chart__stat">
                        {items.length > 1 && item.label ? <span className="rw-chart__stat-name">{item.label}</span> : null}
                        <span className="rw-fact">
                            <span className="rw-fact__label"><Translate content="Domain.metricsAvg" /></span>
                            <span className="rw-fact__value"><bdi dir="ltr">{show(summary.average)}</bdi></span>
                        </span>
                        <span className="rw-fact">
                            <span className="rw-fact__label"><Translate content="Domain.metricsPeak" /></span>
                            <span className="rw-fact__value"><bdi dir="ltr">{show(summary.peak)}</bdi></span>
                        </span>
                    </span>
                );
            })}
        </div>
    ) : null;
    // One sentence per series for assistive technology, and the limit: what the picture shows.
    const description = model ? (
        <div className="rw-visually-hidden" id={summaryId}>
            {items.map((item, at) => {
                const summary = summaries[keyOf(item, at)];
                return (
                    <span key={keyOf(item, at)} className="rw-chart__sentence">
                        {translate('Chart.summary', { label: labelOf(item), current: spoken(summary.current), average: spoken(summary.average), peak: spoken(summary.peak) })}
                    </span>
                );
            })}
            {model.limit ? <span className="rw-chart__sentence">{translate('Chart.limitValue', { value: spoken(model.limit.value) })}</span> : null}
        </div>
    ) : null;

    const plot = model ? (
        <Fragment>
            <svg
                className="rw-chart__svg"
                width={model.width}
                height={model.height}
                viewBox={'0 0 ' + model.width + ' ' + model.height}
                role="img"
                aria-labelledby={titleId}
                aria-describedby={summaryId}
                focusable="false"
            >
                <defs>
                    <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={model.lines[0].color} stopOpacity="0.24" />
                        <stop offset="100%" stopColor={model.lines[0].color} stopOpacity="0.02" />
                    </linearGradient>
                </defs>
                <g aria-hidden="true">
                    {model.yTicks.map(tick => (
                        <line key={'grid-' + tick.value} className={tick.value === 0 ? 'rw-chart__baseline' : 'rw-chart__grid'} x1={model.plotLeft} x2={model.plotRight} y1={tick.y} y2={tick.y} />
                    ))}
                    {model.lines[0].area ? <path d={model.lines[0].area} fill={'url(#' + gradientId + ')'} /> : null}
                    {model.limit && model.limit.drawn ? (
                        <line className="rw-chart__limit" x1={model.plotLeft} x2={model.plotRight} y1={model.limit.y} y2={model.limit.y} strokeDasharray={LIMIT_DASH} data-rw-chart-limit-line="" />
                    ) : null}
                    {model.lines.map(line => (
                        <g key={line.key} data-rw-chart-line={line.key}>
                            {line.line ? (
                                <path className="rw-chart__line" d={line.line} stroke={line.color} strokeDasharray={line.dashed ? DASH : undefined} />
                            ) : null}
                            {line.singletons.map(single => <circle key={single.time} cx={single.x} cy={single.y} r="3" fill={line.color} />)}
                        </g>
                    ))}
                    {model.yTicks.filter(tick => tick.value > 0).map(tick => (
                        <text key={'tick-' + tick.value} className="rw-chart__tick rw-chart__tick--value" x={model.plotLeft + 2} y={tick.y - 4}>{show(tick.value)}</text>
                    ))}
                    {model.limit && model.limit.drawn ? (
                        <text className="rw-chart__tick rw-chart__tick--value" x={model.plotRight - 2} y={model.limit.y - 4} textAnchor="end">{show(model.limit.value)}</text>
                    ) : null}
                    {point ? (
                        <g data-rw-chart-at={point.time}>
                            <line className="rw-chart__cursor-line" x1={point.x} x2={point.x} y1={model.plotTop} y2={model.plotBottom} />
                            {point.entries.map(entry => (
                                <circle key={entry.key} className="rw-chart__cursor-dot" cx={point.x} cy={entry.y} r="4.5" fill={entry.color} />
                            ))}
                        </g>
                    ) : null}
                    {axisTimes(model).map((time, at) => (
                        <text
                            key={'time-' + at}
                            className="rw-chart__tick"
                            data-rw-axis="time"
                            x={[model.plotLeft, model.width / 2, model.plotRight][at]}
                            y={model.height - 5}
                            textAnchor={['start', 'middle', 'end'][at]}
                        >
                            {/* The ends of 24 hours carry their weekday: the start is yesterday at the same time. */}
                            {chartTime(time, { range, detail: range === '24h' && at !== 1 }) || ''}
                        </text>
                    ))}
                </g>
            </svg>
            <div
                className="rw-chart__scrub"
                tabIndex={0}
                role="slider"
                aria-labelledby={titleId}
                aria-orientation="horizontal"
                aria-valuemin={points[0].time}
                aria-valuemax={latest.time}
                aria-valuenow={point ? point.time : latest.time}
                aria-valuetext={valueText}
                onKeyDown={onKeyDown}
                onKeyUp={onKeyUp}
                onPointerDown={onPointer}
                onPointerMove={onPointer}
                onPointerLeave={event => {
                    if (event.pointerType === 'mouse' && cursor && cursor.source === 'pointer') {
                        setCursor(null);
                    }
                }}
                onFocus={event => setHint(keyboardFocus(event.currentTarget))}
                onBlur={() => {
                    setHint(false);
                    escaped.current = false;
                    setCursor(null);
                }}
                data-rw-chart-cursor={index === null ? '' : String(index)}
            />
        </Fragment>
    ) : null;

    return (
        <section className="rw-chart" aria-labelledby={titleId} data-rw-chart-card={id || ''} data-rw-chart-view={view}>
            <div className="rw-chart__head">
                <Heading className="rw-chart__title" id={titleId}>{title}</Heading>
                {model ? (
                    <Button className="rw-target" onClick={() => setView(view === 'chart' ? 'table' : 'chart')} data-rw-action="chart-view">
                        <Translate content={view === 'chart' ? 'Chart.asTable' : 'Chart.asChart'} />
                    </Button>
                ) : null}
            </div>
            {legend}
            {stats}
            {!model ? <p className="rw-secondary rw-chart__empty" data-rw-empty="chart"><Translate content="Ui.noDataRange" /></p> : null}
            {drawn ? (
                <Fragment>
                    <div className="rw-chart__body" dir="ltr" data-rw-chart="" ref={body}>{plot}</div>
                    <div className="rw-chart__readout" data-rw-chart-readout="">
                        {point ? (
                            <Fragment>
                                <span className="rw-chart__readout-time"><bdi dir="ltr">{detailTime(point.time)}</bdi></span>
                                {point.entries.map(entry => (
                                    <span key={entry.key} className="rw-chart__key">
                                        <LineMark color={entry.color} dashed={entry.dashed} />
                                        <span className="rw-chart__key-label">{labelOf(entry)}</span>
                                        <span className="rw-chart__now"><bdi dir="ltr">{show(entry.value)}</bdi></span>
                                    </span>
                                ))}
                            </Fragment>
                        ) : (hint ? <span className="rw-small" data-rw-chart-hint=""><Translate content="Chart.keyboard" /></span> : null)}
                    </div>
                    {description}
                </Fragment>
            ) : null}
            {model && view === 'table' ? (
                <div className="rw-chart__table-box" role="region" aria-labelledby={titleId} tabIndex={0} data-rw-chart-table="">
                    <table className="rw-chart__table">
                        <caption className="rw-visually-hidden">{title}</caption>
                        <thead>
                            <tr>
                                <th scope="col"><Translate content="Chart.time" /></th>
                                {items.map((item, at) => <th scope="col" key={keyOf(item, at)}>{labelOf(item)}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {points.map(row => (
                                <tr key={row.time}>
                                    <th scope="row"><bdi dir="ltr">{detailTime(row.time)}</bdi></th>
                                    {items.map((item, at) => {
                                        const entry = row.entries.find(candidate => candidate.key === keyOf(item, at));
                                        return <td key={keyOf(item, at)}>{entry ? <bdi dir="ltr">{show(entry.value)}</bdi> : <NotAvailable />}</td>;
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : null}
        </section>
    );
};

ChartCard.propTypes = {
    title: PropTypes.string.isRequired,
    series: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string.isRequired,
        label: PropTypes.string,
        color: PropTypes.string.isRequired,
        data: PropTypes.arrayOf(PropTypes.shape({ time: PropTypes.number, value: PropTypes.number, peak: PropTypes.number })),
        latestValue: PropTypes.number,
    })).isRequired,
    unit: PropTypes.oneOf(['percent', 'bytes', 'rate', 'number']),
    range: PropTypes.oneOf(['1h', '24h', '7d']),
    startTime: PropTypes.number,
    endTime: PropTypes.number,
    step: PropTypes.number,
    limit: PropTypes.number,
    headingLevel: PropTypes.oneOf([3, 4, 5]),
    id: PropTypes.string,
};

export default ChartCard;
