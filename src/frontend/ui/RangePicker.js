// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { SegmentedControl, useTranslate } from '@plesk/plesk-ext-sdk';
import { rangeLabel } from '../lib/fmt';

/** The ranges of the metrics (api/app/metrics `range`, `range` of the address). */
export const RANGES = ['1h', '24h', '7d'];

/**
 * The one range of the metrics view (docs/UI-REDESIGN.md sections 6.2 and 9.4): the library's
 * SegmentedControl, named "Time range", each range in the narrow unit form of the panel's locale
 * (en-US "1h", "24h", "7d"; lib/fmt.js rangeLabel()). The caller keeps the value (the address).
 */
const RangePicker = ({ value = '1h', onChange, ranges = RANGES }) => {
    const translate = useTranslate();
    return (
        <div className="rw-range-picker" data-rw-range-picker={value}>
            <SegmentedControl
                aria-label={translate('Task.usage.range')}
                selected={ranges.indexOf(value) === -1 ? ranges[0] : value}
                onChange={next => {
                    if (next && next !== value) {
                        onChange(next);
                    }
                }}
                buttons={ranges.map(range => ({ value: range, title: rangeLabel(range) || range, 'data-rw-range': range }))}
            />
        </div>
    );
};

RangePicker.propTypes = {
    value: PropTypes.string,
    onChange: PropTypes.func.isRequired,
    ranges: PropTypes.arrayOf(PropTypes.string),
};

export default RangePicker;
