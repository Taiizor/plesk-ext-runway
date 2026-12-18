// Copyright 2026 Taiizor. Licensed under the MIT License.

import { Children, createElement, isValidElement } from 'react';
import PropTypes from 'prop-types';
import { Heading } from '@plesk/plesk-ext-sdk';
import { useUid } from './uid';

/**
 * A titled group of cards (docs/UI-REDESIGN.md sections 3.1, 9.2 and 9.4): a heading (h2), an
 * optional control at the end of the heading row ("More tasks", "Show all features"), and the
 * cards as a list: `repeat(auto-fill, minmax(260px, 1fr))`, gap 16 px, so the width of the list
 * decides the columns (three from 812 px, four from 1088 px). In the panel that is four columns
 * at 1440 px and two at 1024 px, where the panel's navigation leaves the list about 750 px; below
 * 768 px the cards become rows of one bordered list. A native list, so a screen reader says how
 * many cards a group has; the section is named by its heading. A card whose element carries
 * `data-rw-extra="true"` is an extra one: its list item gets the class `rw-card-grid__item--extra`,
 * which the caller's stylesheet may hide in a narrow layout (without :has(), which older browsers
 * lack).
 *
 * Built on the rw- classes, not on the library's ItemList: ItemList lays its items out in a grid
 * of divs without list semantics, measures its width in script to choose the columns, and cannot
 * turn its cards into rows (the spike of WP1.7, appendix C).
 */
const CardGrid = ({ title = null, headingLevel = 2, more = null, id = null, children = null }) => {
    const headingId = useUid('grid');
    const items = Children.toArray(children).filter(child => isValidElement(child));
    return (
        <section className="rw-card-grid" aria-labelledby={title ? headingId : undefined} data-rw-grid={id || undefined}>
            {title || more ? (
                <div className="rw-card-grid__head">
                    {title ? <Heading level={headingLevel} className="rw-card-grid__title" id={headingId}>{title}</Heading> : null}
                    {more ? <div className="rw-card-grid__more">{more}</div> : null}
                </div>
            ) : null}
            {items.length ? (
                <ul className="rw-card-grid__list" role="list">
                    {items.map(child => (
                        <li key={child.key} className={child.props['data-rw-extra'] === 'true' ? 'rw-card-grid__item rw-card-grid__item--extra' : 'rw-card-grid__item'}>{child}</li>
                    ))}
                </ul>
            ) : null}
        </section>
    );
};

CardGrid.propTypes = {
    title: PropTypes.node,
    headingLevel: PropTypes.oneOf([2, 3]),
    more: PropTypes.node,
    id: PropTypes.string,
    children: PropTypes.node,
};

export default CardGrid;
