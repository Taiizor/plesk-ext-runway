// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Dialog, Paragraph, SegmentedControl, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { k } from '../lib/keys';
import LiveRegion from './LiveRegion';

/** The two modes of the application page (docs/UI-REDESIGN.md sections 2.4, 2.5 and 6.1). */
export const MODES = [
    { value: 'simple', label: k('App.mode.simple') },
    { value: 'advanced', label: k('App.mode.advanced') },
];

/**
 * "( Simple | Advanced )" at the end of the application page's top row (section 6.1): the library's
 * SegmentedControl, named "Mode". Choosing the other mode calls `onChange(mode)`; the page decides
 * what that does to the address, the preference and unsaved work. The mode in force is
 * `value`; nothing is chosen while it is not known yet (null).
 *
 * The library's control keeps the clicked button selected by itself and follows `selected` only when
 * the prop changes, so the switch passes the mode that was asked for while the page decides, and the
 * mode in force again when `resetKey` changes: the page changes it when the switch did not happen
 * ("Stay", a failed save, "Cancel" of the leave question). The control is never remounted, so the
 * focus stays on the button the user chose.
 */
const ModeSwitch = ({ value = null, onChange, resetKey = 0 }) => {
    const translate = useTranslate();
    // The mode that was chosen and is not in force (yet): {mode, value, resetKey} of the moment it was chosen.
    const [asked, setAsked] = useState(null);
    const pending = asked && asked.value === value && asked.resetKey === resetKey ? asked.mode : null;
    return (
        <div className="rw-mode-switch" data-rw-mode-switch={value || ''}>
            <SegmentedControl
                aria-label={translate('App.mode.label')}
                selected={pending || value}
                onChange={next => {
                    if (next && next !== value) {
                        setAsked({ mode: next, value, resetKey });
                        onChange(next);
                    }
                }}
                buttons={MODES.map(mode => ({
                    value: mode.value,
                    title: <Translate content={mode.label} />,
                    'data-rw-mode': mode.value,
                }))}
            />
        </div>
    );
};

ModeSwitch.propTypes = {
    value: PropTypes.oneOf(['simple', 'advanced']),
    onChange: PropTypes.func.isRequired,
    resetKey: PropTypes.number,
};

/**
 * The question before the mode changes while something is unsaved (section 6.1): "Save your changes
 * before switching?" with Save, Discard and Stay. "Stay" comes first and has the focus; Esc stays.
 * Without `onSave` (nothing here can save the unsaved work) there is no Save button. While the save
 * runs (`busy`) the dialog stays and answers nothing else. It holds the page's live region while
 * it is open, as every question does (ui/ConfirmAction.js).
 */
export const ModeQuestion = ({ isOpen, busy = false, onSave = null, onDiscard, onStay }) => (
    <Dialog
        isOpen={isOpen}
        size="sm"
        title={<Translate content="Confirm.mode.title" />}
        onClose={busy ? undefined : onStay}
        cancelButton={false}
        buttons={[
            <Button key="stay" autoFocus disabled={busy} onClick={() => !busy && onStay()} data-rw-confirm="stay">
                <Translate content="Ui.stay" />
            </Button>,
            <Button key="discard" disabled={busy} onClick={() => !busy && onDiscard()} data-rw-confirm="discard">
                <Translate content="Ui.discard" />
            </Button>,
            onSave ? (
                <Button key="save" intent="primary" state={busy ? 'loading' : undefined} aria-disabled={busy ? 'true' : undefined} onClick={() => !busy && onSave()} data-rw-confirm="save">
                    <Translate content="Common.save" />
                </Button>
            ) : null,
        ].filter(Boolean)}
    >
        <div className="rw-confirm" data-rw-mode-question="">
            <Paragraph><Translate content="Confirm.mode.body" /></Paragraph>
            {isOpen ? <LiveRegion /> : null}
        </div>
    </Dialog>
);

ModeQuestion.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    busy: PropTypes.bool,
    onSave: PropTypes.func,
    onDiscard: PropTypes.func.isRequired,
    onStay: PropTypes.func.isRequired,
};

export default ModeSwitch;
