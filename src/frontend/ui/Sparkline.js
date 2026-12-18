// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';

/** The box the line is drawn in (the SVG scales to its element). */
const WIDTH = 100;
const HEIGHT = 24;
const PAD = 2;

/**
 * The points of a sparkline: the values spread evenly from start to end, scaled between 0 (or the
 * lowest value, when it is below 0) and the highest. Coordinates of an SVG, not text anybody reads.
 */
export const sparkPoints = values => {
    const list = (Array.isArray(values) ? values : []).filter(value => typeof value === 'number' && isFinite(value));
    if (list.length < 2) {
        return '';
    }
    const low = Math.min(0, ...list);
    const high = Math.max(...list);
    const span = high - low || 1;
    const step = (WIDTH - PAD * 2) / (list.length - 1);
    return list.map((value, index) => {
        const x = PAD + index * step;
        const y = HEIGHT - PAD - ((value - low) / span) * (HEIGHT - PAD * 2);
        return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
    }).join(' ');
};

/**
 * A small line of the values of a range (docs/UI-REDESIGN.md section 9.4): decoration next to a
 * value that is said in words, so it is hidden from assistive technology. Left to right in every
 * locale, like every chart body (section 11.2, rule 3). Nothing is drawn for fewer than two values.
 * `color`: the colour of the series (lib/chartColors.js).
 */
const Sparkline = ({ values = [], color = 'currentColor' }) => {
    const points = sparkPoints(values);
    return (
        <svg className="rw-sparkline" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true" focusable="false" dir="ltr" data-rw-sparkline={points ? 'line' : 'empty'}>
            {points ? <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
        </svg>
    );
};

Sparkline.propTypes = {
    values: PropTypes.arrayOf(PropTypes.number),
    color: PropTypes.string,
};

export default Sparkline;
