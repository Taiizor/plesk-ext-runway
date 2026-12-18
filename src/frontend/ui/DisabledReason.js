// Copyright 2026 Taiizor. Licensed under the MIT License.

import { cloneElement, createElement, Fragment } from 'react';
import PropTypes from 'prop-types';

/**
 * A control that cannot be used says why, to everybody (docs/UI-REDESIGN.md section 8.8). The
 * one child, a library Button, gets `disabled` and the reason as its `tooltip`: the library then
 * renders aria-disabled="true" instead of the native attribute, so the button stays focusable,
 * the tooltip opens on keyboard focus and describes the button. `visible` also puts the reason
 * as text next to the button: for primary actions, and below 768 px, where there is no hover.
 * Without a reason the button is returned unchanged. No wrapper element around the button: a
 * natively disabled button inside a wrapper with a tooltip cannot be focused.
 */
const DisabledReason = ({ reason = null, visible = false, children }) => {
    if (!reason) {
        return children;
    }
    const button = cloneElement(children, { disabled: true, tooltip: reason });
    if (!visible) {
        return button;
    }
    return (
        <Fragment>
            {button}
            <span className="rw-reason">{reason}</span>
        </Fragment>
    );
};

DisabledReason.propTypes = {
    reason: PropTypes.node,
    visible: PropTypes.bool,
    children: PropTypes.element.isRequired,
};

export default DisabledReason;
