// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import NotAvailable from './NotAvailable';
import Sparkline from './Sparkline';
import { useUid } from './uid';

/**
 * One figure of a resource (docs/UI-REDESIGN.md sections 6.2 and 9.4): its label, the current
 * value in large type, a sparkline of the range and a footer (the average and the peak, as label
 * and value). A `section` named by its label; the value is text, so the state is never colour
 * alone, and the sparkline is decoration. `intent` marks a value that needs attention (a warning
 * or danger border, with the words of the caller in the footer). An unknown value reads "Not
 * available". No click target of its own: a caller that opens more puts a button next to the tiles.
 */
const StatTile = ({ label, value = null, spark = [], color = undefined, footer = null, intent = null, id = null, headingLevel = 3 }) => {
    const own = useUid('stat');
    const titleId = `${id || own}-label`;
    const Heading = `h${[3, 4, 5].indexOf(headingLevel) === -1 ? 3 : headingLevel}`;
    return (
        <section className={intent ? `rw-stat rw-stat--${intent}` : 'rw-stat'} aria-labelledby={titleId} data-rw-stat={id || ''}>
            <Heading className="rw-stat__label" id={titleId}>{label}</Heading>
            <div className="rw-stat__value">{value === null || value === undefined ? <NotAvailable /> : <bdi dir="ltr">{value}</bdi>}</div>
            <Sparkline values={spark} color={color} />
            {footer ? <div className="rw-stat__footer">{footer}</div> : null}
        </section>
    );
};

StatTile.propTypes = {
    label: PropTypes.node.isRequired,
    value: PropTypes.node,
    spark: PropTypes.arrayOf(PropTypes.number),
    color: PropTypes.string,
    footer: PropTypes.node,
    intent: PropTypes.oneOf(['warning', 'danger']),
    id: PropTypes.string,
    headingLevel: PropTypes.oneOf([3, 4, 5]),
};

export default StatTile;
