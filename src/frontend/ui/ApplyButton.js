// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import DisabledReason from './DisabledReason';

/**
 * The mode the primary button sends: "queue" while the deployment gate queues the save ("Save when
 * the deployment finishes", section 7.7), otherwise `mode` ("auto" by default). The host's
 * keyboard shortcut sends the same (ui/CardDrawer.js), so Ctrl+S and the button never differ.
 */
export const primaryMode = (mode = 'auto', gate = null) => (gate && gate.open === false && gate.queue ? 'queue' : (mode || 'auto'));

/**
 * The save buttons of a card drawer and of the save bar (docs/UI-REDESIGN.md sections 5.6, 7.7
 * and 9.4): two plain library buttons, never a SplitButton (its main button takes no intent, no
 * disabled state, no loading state and no description, and its caret has no name).
 *
 * - The primary one carries the effect in its label ("Save", "Save and restart", "Save and
 *   deploy": `label`, default "Save") and sends `mode`.
 * - The second one ("Save, restart later": `deferLabel`) shows when `canDefer` and sends
 *   `deferMode`.
 * - Both are described by the effect line (`describedBy`). The library replaces that description
 *   with the tooltip of a disabled button while the tooltip is ready (appendix C, WP1.7); the
 *   reason of the primary button is then visible text next to it.
 * - `gate` is the deployment gate of section 7.7 (saveGate() of lib/actions.js and the effect of
 *   the save): while a deployment runs, a save that does not touch the process waits in the
 *   queue ({open: false, queue: true}: "Save when the deployment finishes", mode "queue"); any
 *   other waits with the visible reason "A deployment is running." and enables itself when the
 *   job ends.
 * - `disabledReason`: why the save cannot be sent now (nothing changed, a field is invalid). A
 *   disabled button stays focusable and says why (DisabledReason); for the primary button the
 *   reason is also visible text (section 8.8).
 * - `busy`: a save of this host is on its way: the clicked button shows the library's loading
 *   state and neither sends again. A save that no button started (Ctrl+S) shows it on the primary
 *   one: the click is forgotten when the save is over.
 * - `className` is given to each button (the library Form adds its class to additional buttons).
 * - `onRefused`: a click (or Enter, Space) on the primary button while it cannot be used for its
 *   reason, not while a save runs. The library swallows the click of a disabled button; the host
 *   learns of it here and can show what is wrong (CardDrawer shows the errors of every field, as a
 *   tried Ctrl+S does: section 4.5).
 */
const ApplyButton = ({
    label = null, mode = 'auto', deferLabel = null, deferMode = 'defer', canDefer = false, gate = null, disabledReason = null, busy = false,
    describedBy = null, onSave, onRefused = null, className = null,
}) => {
    const [clicked, setClicked] = useState(null);
    const closed = Boolean(gate && gate.open === false);
    const queue = closed && Boolean(gate.queue);
    const reason = closed && !queue ? <Translate content="Ui.deployRunning" /> : (disabledReason || null);
    useEffect(() => {
        if (!busy) {
            setClicked(null);
        }
    }, [busy]);
    const send = which => {
        if (busy || reason) {
            return;
        }
        setClicked(which);
        onSave(which === 'defer' ? deferMode : primaryMode(mode, gate));
    };
    const classes = ['rw-target', 'rw-apply__button', className].filter(Boolean).join(' ');
    const deferred = canDefer && deferLabel && !closed;
    return (
        <Fragment>
            <DisabledReason reason={reason} visible>
                <Button
                    intent="primary"
                    className={classes}
                    state={busy && clicked !== 'defer' ? 'loading' : undefined}
                    aria-describedby={describedBy || undefined}
                    onClick={() => send('primary')}
                    onClickCapture={reason && !busy && onRefused ? () => onRefused() : undefined}
                    data-rw-action={queue ? 'save-queue' : 'save'}
                >
                    {queue ? <Translate content="Ui.saveAfterDeploy" /> : (label || <Translate content="Common.save" />)}
                </Button>
            </DisabledReason>
            {deferred ? (
                <DisabledReason reason={disabledReason || null}>
                    <Button
                        className={classes}
                        state={busy && clicked === 'defer' ? 'loading' : undefined}
                        aria-describedby={describedBy || undefined}
                        onClick={() => send('defer')}
                        data-rw-action="save-later"
                    >
                        {deferLabel}
                    </Button>
                </DisabledReason>
            ) : null}
        </Fragment>
    );
};

ApplyButton.propTypes = {
    label: PropTypes.node,
    mode: PropTypes.string,
    deferLabel: PropTypes.node,
    deferMode: PropTypes.string,
    canDefer: PropTypes.bool,
    gate: PropTypes.shape({ open: PropTypes.bool, queue: PropTypes.bool }),
    disabledReason: PropTypes.node,
    busy: PropTypes.bool,
    describedBy: PropTypes.string,
    onSave: PropTypes.func.isRequired,
    onRefused: PropTypes.func,
    className: PropTypes.string,
};

export default ApplyButton;
