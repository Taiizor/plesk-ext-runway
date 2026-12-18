// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Alert, Translate } from '@plesk/plesk-ext-sdk';

/**
 * The summary of the fields a save could not take (docs/UI-REDESIGN.md sections 6.3, 8.3 and 9.4),
 * for a page whose fields are in several sections: "Some fields need your attention:" and one link
 * per field, "Web access › URL path: the message" (`items`: [{key, section, field, message}], the
 * field may be null for an error of a section), which opens the field's section and puts the focus
 * on it (`onJump(item)`). The library's alert: it is said when it appears. The page puts the focus on
 * the box around its notices once per failure (a counter of the failures, never the items, which are
 * made anew on every render: the summary took the focus at each key stroke, the review of WP5.2), so a
 * keyboard user starts from it.
 */
const FormErrorSummary = ({ items, onJump }) => {
    if (!items.length) {
        return null;
    }
    return (
        <div className="rw-error-summary" data-rw-error-summary={items.length}>
            <Alert intent="danger">
                <p className="rw-error-summary__title"><Translate content="Console.errors.title" /></p>
                <ul className="rw-error-summary__list">
                    {items.map(item => (
                        <li key={item.key}>
                            <button type="button" className="rw-error-summary__link" onClick={() => onJump(item)} data-rw-error-link={item.key}>
                                <span>{item.section}</span>
                                {item.field ? <span aria-hidden="true">{' \u203a '}</span> : null}
                                {item.field ? <span>{item.field}</span> : null}
                            </button>
                            <span className="rw-error-summary__message">{item.message}</span>
                        </li>
                    ))}
                </ul>
            </Alert>
        </div>
    );
};

FormErrorSummary.propTypes = {
    items: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string.isRequired,
        section: PropTypes.node,
        field: PropTypes.node,
        message: PropTypes.node,
    })).isRequired,
    onJump: PropTypes.func.isRequired,
};

export default FormErrorSummary;
