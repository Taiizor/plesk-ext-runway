// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { bytes, duration, percent, rate } from '../lib/fmt';
import NotAvailable from './NotAvailable';

const FORMAT = { bytes, rate, percent, seconds: duration };

/**
 * A number with its unit as one isolated run, also for "used / total" (docs/UI-REDESIGN.md
 * sections 8.7 and 11.2): in a right-to-left page the number is never split from its unit.
 * Sizes, rates and percentages are left to right in every locale (Latin digits, fixed unit
 * labels); a duration takes the direction of its own text, because Intl writes its units in the
 * locale's script.
 */
const Quantity = ({ value = null, unit = 'bytes', total = null }) => {
    const format = FORMAT[unit];
    const text = format(value);
    if (text === null) {
        return <NotAvailable />;
    }
    const whole = total === null || total === undefined ? null : format(total);
    return (
        <bdi className="rw-quantity" dir={unit === 'seconds' ? 'auto' : 'ltr'}>
            {whole === null ? text : `${text} / ${whole}`}
        </bdi>
    );
};

Quantity.propTypes = {
    value: PropTypes.number,
    unit: PropTypes.oneOf(['bytes', 'rate', 'percent', 'seconds']),
    total: PropTypes.number,
};

export default Quantity;
