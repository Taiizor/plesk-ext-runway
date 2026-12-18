// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { icon } from './icons';
import { ModeQuestion } from './ModeSwitch';

/**
 * "Open in Advanced" of a card drawer (docs/UI-REDESIGN.md sections 5.6 and 6.1) as a hook of
 * ui/CardDrawer.js: {button, question}. A clean or read-only drawer switches at once; with unsaved
 * changes the drawer asks "Save your changes before switching?": "Save" sends what the primary button
 * would (`save(onDone)`) and switches once the save went through; the question stays, busy, until
 * the save ends (Save shows its spinner, Discard, Stay and Esc do nothing), and after a failure it
 * closes and the drawer shows its errors. "Discard" settles the form (no draft, no second question)
 * and switches, "Stay" closes the question. Without anything that can be sent the question has no
 * "Save". While a save runs the button does nothing. `onOpenAdvanced({dirty, saved, discarded})`
 * leaves the drawer.
 *
 * `asksFirst`: the drawer's save asks a question of its own before it is sent (CardDrawer
 * `beforeSave`, the isolation policy). "Save" then closes this question first and starts the save
 * only once it is gone and the library has given the focus back to "Open in Advanced": the next
 * question opens with the focus on its "Cancel", and its "Cancel" returns the focus to "Open in
 * Advanced" (section 8.6), instead of two questions open at once.
 */
export const useOpenAdvanced = ({
    onOpenAdvanced = null, readOnly = false, dirty = false, busy = false, canSend = false, asksFirst = false, explain, guard, settled, save,
}) => {
    const [asking, setAsking] = useState(false);
    // "Save" was chosen: the question waits for the save (`busy` of the drawer) and then goes.
    const [saving, setSaving] = useState(false);
    // "Save" of a save that asks first: sent once the question has closed (an effect of this host
    // runs after the library's dialog, a child, has returned the focus).
    const [deferred, setDeferred] = useState(false);
    const latest = useRef(null);
    latest.current = { save, onOpenAdvanced };
    useEffect(() => {
        if (!dirty && !saving) {
            setAsking(false);
        }
    }, [dirty, saving]);
    useEffect(() => {
        if (saving && !busy) {
            setSaving(false);
            setAsking(false);
        }
    }, [saving, busy]);
    useEffect(() => {
        if (deferred && !asking) {
            setDeferred(false);
            const current = latest.current;
            current.save(() => current.onOpenAdvanced({ dirty: true, saved: true, discarded: false }));
        }
    }, [deferred, asking]);
    if (!onOpenAdvanced) {
        return { button: null, question: null };
    }
    const open = () => {
        if (busy) {
            return;
        }
        if (readOnly || !dirty) {
            onOpenAdvanced({ dirty: false, saved: false, discarded: false });
            return;
        }
        setAsking(true);
    };
    const discard = () => {
        settled.current = true;
        if (guard.current) {
            guard.current.settle();
        }
        setAsking(false);
        onOpenAdvanced({ dirty: true, saved: false, discarded: true });
    };
    const saveFirst = () => {
        if (!canSend) {
            setAsking(false);
            explain();
            return;
        }
        if (asksFirst) {
            setAsking(false);
            setDeferred(true);
            return;
        }
        setSaving(true);
        save(() => onOpenAdvanced({ dirty: true, saved: true, discarded: false }));
    };
    return {
        button: (
            <div className="rw-card-drawer__advanced">
                <Button ghost icon={icon('forward')} className="rw-target" onClick={open} data-rw-action="open-advanced">
                    <Translate content="App.openAdvanced" />
                </Button>
            </div>
        ),
        question: readOnly ? null : (
            <ModeQuestion isOpen={asking} busy={saving} onSave={canSend || saving ? saveFirst : null} onDiscard={discard} onStay={() => setAsking(false)} />
        ),
    };
};

export default useOpenAdvanced;
