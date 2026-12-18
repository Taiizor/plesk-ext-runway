// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Checkbox, Dialog, Paragraph, Translate } from '@plesk/plesk-ext-sdk';
import { pageAnchor, returnFocus } from './focus';
import LiveRegion from './LiveRegion';

/**
 * The confirmation of an interrupting or destructive action (docs/UI-REDESIGN.md section 8.6;
 * never window.confirm). `title` is a question with verb and target; `consequences` say what
 * happens and what does not (one node, or a list of them): phrasing content, each in a paragraph
 * or a list item; `target` names the objects when the title cannot (several domains); `details`
 * is block content of the caller's own, rendered as it is after the consequences (a count, a
 * sentence and a list of names: nothing that may not stand inside a paragraph is put in one). The buttons are "Cancel" first, which has the focus, and then
 * the verb (`confirmLabel`), never "OK" or "Continue"; Esc cancels.
 *   requireTick   "I understand" has to be ticked before the verb can be used.
 *   dontAskAgain  offers "Do not ask again"; onConfirm({dontAskAgain}) says whether it was ticked.
 *   busy          the request runs: the verb shows a spinner and confirming again does nothing
 *                 (the library's loading state only stops the mouse), and the dialog stays open.
 *   focusAfterClose  the element that takes the focus when the dialog has closed and the library
 *                 could not give it back to the element that opened it (gone with what the
 *                 answer changed, or disabled): returnFocus() of ui/focus.js, section 11.1; the
 *                 page's content area when it returns nothing. Without it the library alone
 *                 returns the focus.
 * While it is open the dialog holds the page's live region (ui/LiveRegion.js): it is modal for
 * assistive technology, so what the page announces meanwhile has to be said inside of it. Only
 * while it is open: the library keeps the content during its closing animation, and what is said
 * then (the result of the confirmed action) belongs to the page's region, which stays.
 */
const ConfirmAction = ({
    isOpen, title, consequences = null, target = null, details = null, confirmLabel, intent = 'primary', requireTick = false,
    dontAskAgain = false, busy = false, focusAfterClose = null, onConfirm, onClose,
}) => {
    const [ticked, setTicked] = useState(false);
    const [silence, setSilence] = useState(false);
    // Every opening starts unticked.
    useEffect(() => {
        if (isOpen) {
            setTicked(false);
            setSilence(false);
        }
    }, [isOpen]);
    // After it closed: a focus without a place goes to the caller's element (watched for a
    // while: the library gives the focus back when its closing ends).
    const after = useRef(focusAfterClose);
    after.current = focusAfterClose;
    const wasOpen = useRef(isOpen);
    useEffect(() => {
        const closed = wasOpen.current && !isOpen;
        wasOpen.current = isOpen;
        if (!closed || !after.current) {
            return undefined;
        }
        return returnFocus(() => (after.current && after.current()) || pageAnchor());
    }, [isOpen]);

    const blocked = requireTick && !ticked;
    const understand = <Translate content="Ui.understand" />;
    const list = [].concat(consequences).filter(Boolean);
    const confirm = () => {
        if (!busy && !blocked) {
            onConfirm({ dontAskAgain: dontAskAgain && silence });
        }
    };
    const cancel = busy ? undefined : onClose;
    // Only what applies is set: the library spreads the caller's props over its own, and an
    // explicit undefined would remove the aria-disabled it sets for a disabled button with a tooltip.
    const verb = { intent, onClick: confirm };
    if (busy) {
        // Not `disabled`: the button keeps the keyboard focus while the request runs.
        verb.state = 'loading';
        verb['aria-disabled'] = 'true';
    } else if (blocked) {
        // Disabled with the tick as its reason: the library keeps it focusable and describes it.
        verb.disabled = true;
        verb.tooltip = understand;
    }
    return (
        <Dialog
            isOpen={isOpen}
            size="sm"
            title={title}
            onClose={cancel}
            cancelButton={false}
            buttons={[
                <Button key="cancel" autoFocus disabled={busy} onClick={() => cancel && cancel()} data-rw-confirm="cancel">
                    <Translate content="Common.cancel" />
                </Button>,
                <Button key="confirm" data-rw-confirm="confirm" {...verb}>{confirmLabel}</Button>,
            ]}
        >
            <div className="rw-confirm">
                {target ? <div className="rw-confirm__target">{target}</div> : null}
                {list.length === 1 ? <Paragraph>{list[0]}</Paragraph> : null}
                {list.length > 1 ? (
                    <ul className="rw-confirm__list">
                        {list.map((item, index) => <li key={index}>{item}</li>)}
                    </ul>
                ) : null}
                {details}
                {requireTick ? (
                    <Checkbox checked={ticked} disabled={busy} onChange={setTicked}>{understand}</Checkbox>
                ) : null}
                {dontAskAgain ? (
                    <Checkbox checked={silence} disabled={busy} onChange={setSilence}>
                        <Translate content="Ui.dontAskAgain" />
                    </Checkbox>
                ) : null}
                {isOpen ? <LiveRegion /> : null}
            </div>
        </Dialog>
    );
};

ConfirmAction.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    title: PropTypes.node.isRequired,
    consequences: PropTypes.oneOfType([PropTypes.node, PropTypes.arrayOf(PropTypes.node)]),
    target: PropTypes.node,
    details: PropTypes.node,
    confirmLabel: PropTypes.node.isRequired,
    intent: PropTypes.oneOf(['primary', 'danger']),
    requireTick: PropTypes.bool,
    dontAskAgain: PropTypes.bool,
    busy: PropTypes.bool,
    focusAfterClose: PropTypes.func,
    onConfirm: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
};

export default ConfirmAction;
