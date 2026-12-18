// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { Switch } from '@plesk/plesk-ext-sdk';
import { useUid } from './uid';

/**
 * A feature that is on or off, with what it does and the fields that belong to it
 * (docs/UI-REDESIGN.md section 9.4): the operations groups of "Defaults for new applications",
 * "Check for updates". The library's Switch, its title as the switch's own label (the accessible
 * name), the description under it as the switch's description, and `children` (the sub-fields)
 * under both while it is on. `disabledReason` turns it off for input and says why as visible
 * text: a disabled switch cannot take the focus, so a tooltip would never be read.
 *
 * Not the library's SwitchesPanelItem, which the specification named first: its item is a tile of
 * 220 px whose description is cut after three lines without a way to read the rest, its title is
 * an h5 that does not name the switch, and its sub-fields sit next to the switch. This row is
 * built on the same Switch.
 */
const SwitchRow = ({ title, description = null, checked, onChange, disabled = false, disabledReason = null, children = null }) => {
    const id = useUid('switch');
    const host = useRef(null);
    const describedBy = [description ? `${id}-description` : null, disabledReason ? `${id}-reason` : null].filter(Boolean).join(' ');
    // The library's Switch takes no props for its input: the description is tied to it here.
    useLayoutEffect(() => {
        const input = host.current ? host.current.querySelector('input[type="checkbox"]') : null;
        if (!input) {
            return;
        }
        if (describedBy) {
            input.setAttribute('aria-describedby', describedBy);
        } else {
            input.removeAttribute('aria-describedby');
        }
    });
    return (
        <div className="rw-switch-row" ref={host}>
            <Switch className="rw-switch-row__switch" checked={Boolean(checked)} onChange={onChange} disabled={disabled || Boolean(disabledReason)}>
                <span className="rw-switch-row__title">{title}</span>
            </Switch>
            {description ? <div id={`${id}-description`} className="rw-secondary rw-switch-row__text">{description}</div> : null}
            {disabledReason ? <div id={`${id}-reason`} className="rw-reason rw-switch-row__text">{disabledReason}</div> : null}
            {checked && children ? <div className="rw-switch-row__fields">{children}</div> : null}
        </div>
    );
};

SwitchRow.propTypes = {
    title: PropTypes.node.isRequired,
    description: PropTypes.node,
    checked: PropTypes.bool.isRequired,
    onChange: PropTypes.func.isRequired,
    disabled: PropTypes.bool,
    disabledReason: PropTypes.node,
    children: PropTypes.node,
};

export default SwitchRow;
