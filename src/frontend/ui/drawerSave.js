// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect, useRef, useState } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { clearDraft, saveDraft } from '../lib/draftStore';
import { useNotify } from '../lib/useNotify';
import { footerOf } from './drawerParts';

/**
 * The save of ui/CardDrawer.js (docs/UI-REDESIGN.md sections 5.6, 7.7 and 8.3) as a hook: one
 * save at a time, its failure and the fields changed since then (whose errors are gone), what a
 * close and Ctrl+S do while a save is on its way, and a save whose answer comes after the drawer
 * went away.
 *
 * - `form` is the drawer's useDirtyForm, `draft` the key of its draft, `guard` a ref to the leave
 *   guard of the open drawer ({settle}), `settled` the drawer's ref that says the form holds no
 *   unsaved work any more, `content` a ref to an element inside the drawer.
 * - While a save is on its way the drawer stays: close() and explain() say "The changes are being
 *   saved." through the drawer's live region instead (nothing is lost, the answer is a moment
 *   away). The drawer can still go (Back: the address changed); then the answer is a toast, a
 *   failure keeps the values as a draft that the next opening offers, and onClose is not called
 *   for a drawer that is gone. onSaved is, while the host is mounted: the page shows the saved
 *   state (section 8.4).
 *
 * - A save that `onSave` only queued ({queued: true}: the deployment gate of section 7.7) is not
 *   saved yet: the drawer closes and the draft goes as after a save (the queue holds the values
 *   now), but the form keeps the server's values as its baseline. The next opening starts from
 *   them, with the waiting values on top (ui/CardDrawer.js `pending`), so a second queued save
 *   carries both changes, a draft restored after the queued save was refused can be sent again,
 *   and a cancelled one is gone (the review of WP3.2).
 * - `unsaved`: whether closing loses anything (ui/CardDrawer.js: the form differs from what the
 *   server has and from the values of a save that waits).
 *
 * Returns {error, cleared, busy, sending(), opened(), changedField(name), close(), save(mode), explain()}.
 */
export const useDrawerSave = ({ form, unsaved = null, isOpen, draft, guard, settled, content, onSave, onSaved, onClose, savedKey }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [error, setError] = useState(null);
    const [cleared, setCleared] = useState([]);
    const [busy, setBusy] = useState(false);
    const alive = useRef(true);
    const sending = useRef(false);
    // Which opening of the drawer this is: a save whose answer comes in another one (or after the
    // drawer closed) neither closes the drawer nor writes into its form.
    const session = useRef(0);
    const openNow = useRef(isOpen);
    openNow.current = isOpen;
    useEffect(() => () => {
        alive.current = false;
    }, []);
    const sayBusy = () => notify.announce(translate('Save.inProgress'));

    /** An opening, or another card in the open drawer: no failure, and a save on its way belongs to the one before. */
    const opened = () => {
        session.current += 1;
        setError(null);
        setCleared([]);
    };
    /** A field of the drawer changed: its error of the failed save goes (section 8.3). */
    const changedField = name => {
        if (error) {
            setCleared(prev => (prev.indexOf(name) === -1 ? prev.concat(name) : prev));
        }
    };
    // The library calls this after its question when the drawer holds changes ("Leave"): a decision,
    // so nothing is kept as a draft and the leave guard does not ask a second time.
    const close = () => {
        if (sending.current) {
            sayBusy();
            return;
        }
        const losing = unsaved === null ? form.dirty : unsaved;
        if (losing) {
            settled.current = true;
            if (guard.current) {
                guard.current.settle();
            }
        }
        onClose({ force: losing });
    };
    /** `onDone`: what follows a save that went through instead of closing the drawer ("Open in Advanced" after "Save"). */
    const save = async (mode, { onDone = null } = {}) => {
        const started = session.current;
        const sent = { values: form.values, changed: form.changed, initial: form.initial, mode };
        sending.current = true;
        setBusy(true);
        setError(null);
        setCleared([]);
        try {
            const result = await onSave(sent);
            const mounted = alive.current;
            const same = mounted && session.current === started;
            const here = same && openNow.current;
            const queued = Boolean(result && result.queued);
            if (same) {
                settled.current = true;
                // Saved: what was sent is the baseline from now on. Queued: nothing is saved yet.
                if (!queued) {
                    form.commit(sent.values);
                }
            }
            if (here && guard.current) {
                guard.current.settle();
            } else if (draft && (same || !mounted)) {
                // The drawer went away during the save: a draft from before is older than what was saved.
                clearDraft(draft);
            }
            const message = result && typeof result.message === 'string' && result.message ? result.message : translate(savedKey);
            notify.success(message);
            if (onSaved && mounted) {
                onSaved(result, sent.values);
            }
            if (here) {
                if (onDone) {
                    onDone(result);
                } else {
                    onClose({ force: true });
                }
            }
        } catch (failure) {
            const problem = failure || new Error('Save failed');
            if (alive.current && session.current === started && openNow.current) {
                setError(problem);
            } else {
                // Nobody sees the drawer's notice any more: the failure is a toast, and the values wait as a draft.
                if (draft) {
                    saveDraft(draft, sent.values);
                }
                notify.error(problem);
            }
        } finally {
            sending.current = false;
            if (alive.current) {
                setBusy(false);
            }
        }
    };
    /** Ctrl+S that cannot send: says why, with the reason the primary button shows as visible text (section 8.8). */
    const explain = () => {
        if (sending.current) {
            sayBusy();
            return;
        }
        const footer = footerOf(content.current);
        const shown = footer ? footer.querySelector('.rw-reason') : null;
        const text = shown ? shown.textContent.trim() : '';
        if (text) {
            notify.announce(text);
        }
    };
    return { error, cleared, busy, sending: () => sending.current, opened, changedField, close, save, explain };
};

export default useDrawerSave;
