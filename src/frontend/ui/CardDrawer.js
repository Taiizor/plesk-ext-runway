// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Drawer, Translate } from '@plesk/plesk-ext-sdk';
import { formErrors } from '../lib/api';
import { draftKey } from '../lib/draftStore';
import { changedNames, setPath, useDirtyForm } from '../lib/useDirtyForm';
import ApplyButton, { primaryMode } from './ApplyButton';
import DraftNotice from './DraftNotice';
import { useDrawerBars, useDrawerFocus, useSaveShortcut } from './drawerHooks';
import { DrawerGuard, nameLibraryControls, nestErrors, splitErrors, touchedAfter } from './drawerParts';
import { useDrawerSave } from './drawerSave';
import InlineNotice from './InlineNotice';
import KeyValueList from './KeyValueList';
import LiveRegion from './LiveRegion';
import { useOpenAdvanced } from './drawerAdvanced';
import { useUid } from './uid';

export { useCardParam } from './drawerParts';

const ignoreSubmit = () => null;

/**
 * The drawer of a "Set up" card (docs/UI-REDESIGN.md sections 5.6 and 9.4): the library Drawer
 * at the end of the reading direction with the card's title and benefit line, the card's form in
 * a library Form, and Runway's buttons in the form's footer before the library's Cancel. The host
 * of one card on useDirtyForm:
 *
 * - closing a changed drawer asks (the library's dialog: closingConfirmation follows the dirty
 *   state, so a clean drawer closes at once; its texts are the words of Runway's leave question,
 *   lib/libraryTexts.js OWN_WORDING); Back asks the leave guard's question, which the drawer
 *   registers for the `card` parameter, with an in-memory draft as its net;
 * - Enter in a field never saves (the library Form submits on Enter: that submit is ignored);
 *   Ctrl+S (Cmd+S) saves what the primary button would send (the queue of the deployment gate
 *   included), through `beforeShortcut` first (the restart confirmation of WP3.2); where nothing
 *   can be sent it says why through the live region, and in a read-only drawer it does nothing
 *   (the browser's "Save page" never opens);
 * - Save is enabled only when something changed and `validate` finds nothing; the errors of
 *   `validate` show under a field once it was typed in or left, once a change of another field
 *   made it wrong, or after a save was tried (drawerParts.js touchedAfter()), never on a drawer
 *   that was only opened nor on the empty row that "Add" just made (section 4.5: on blur); a
 *   restored draft shows its errors at once; one save at a time; a failure
 *   keeps the drawer open with the field errors under the fields and anything else as a notice at
 *   the top, which scrolls into view and is said by the library's alert; a field's error goes when
 *   the field changes (section 8.3); success settles the form, says the server's message as a
 *   toast and closes the drawer;
 * - while a save is on its way the drawer stays open and nothing asks whether to lose changes that
 *   are being saved: Cancel says why it cannot be used, Esc and the close button say it through
 *   the live region; Back closes it without a question (ui/drawerSave.js: the answer then comes
 *   as a toast, and `onClose` is not called for a drawer that is gone);
 * - the library's "Show description" icons and section toggles are named with their field or
 *   section (drawerParts.js nameLibraryControls());
 * - the focus contract: the drawer opens on its first field; on close the library returns the
 *   focus to the element that opened it, and where that is gone or never existed (a deep link)
 *   the card's own button (data-rw-card) takes it; where the card went too (the danger zone after
 *   "Remove"), `focusAfterClose()` names the element, else the page's content area takes it;
 * - another card in an open drawer (?card=a to ?card=b) starts from that card's stored values;
 * - `pending`: the values of the card's save that waits for a running deployment (the queue of
 *   app/useSaveQueue.js, section 7.7). The drawer opens on them, compared with the stored values,
 *   and says "Saves when the deployment finishes." at the top: a change made now is queued
 *   together with them, in place of the waiting save. Closing asks only when the form holds more
 *   than the waiting save (nothing else is lost; "Cancel" on the card drops the waiting save);
 * - a locked card opens read-only (`readOnly`: the reason at the top, the values, "Close"); a
 *   card that only shows facts and starts its own actions (the health cards of the Server page)
 *   opens the same way with its view as `children` after the values; `readOnly.actions` stand
 *   before "Close" (the "Retry" of a card whose values could not be loaded).
 *
 * - "Open in Advanced" (`onOpenAdvanced`, every card drawer, also a read-only one): with unsaved
 *   changes it asks first, "Save your changes before switching?" (ui/ModeSwitch.js ModeQuestion,
 *   section 6.1): "Save" sends what the primary button would and switches once the save went
 *   through (a failure keeps the drawer open with its errors), "Discard" switches without them,
 *   "Stay" keeps the drawer as it is. `onOpenAdvanced({dirty, saved, discarded})` then leaves the
 *   drawer: nothing unsaved is left behind, so the page goes without the leave guard's question.
 *
 * - `beforeSave(state, mode)`: a question that every save of this card asks first, by click,
 *   Ctrl+S and "Save" of "Open in Advanced" alike (the isolation policy, section 8.6: always
 *   confirmed); it resolves true to send, anything else sends nothing and keeps the drawer as it is.
 * - A field of a list is named by its path, as the library Form names it ("workers[0][name]"): its
 *   change goes into the list, and its errors (of `validate` and of the server) are looked up there.
 *
 * The effect line, the "Also changes" block and what the save buttons say are slots that the
 * save engine fills (WP3.2, app/CardDrawers.js): `effect`, `alsoChanges` and `apply` are
 * functions of the form's state {values, initial, changed, dirty, valid, busy, effectId, set}
 * (`initial` is the baseline the form compares with, `set(name, value)` changes a value as a
 * field would: the ticks of "Also changes"); `apply` returns the props of ApplyButton.
 * `onSave({values, changed, initial, mode})` sends the request and resolves with the answer.
 */
const CardDrawer = ({
    card, ctx = null, isOpen, onClose, onSaved = null, onSave = null, initial = null, changed = changedNames, validate = null, readOnly = null,
    effect = null, alsoChanges = null, apply = null, beforeShortcut = null, beforeSave = null, onOpenAdvanced = null, draftScope = '',
    savedKey = 'Domain.messages.saved', size = null, children = null, pending = null, focusAfterClose = null,
}) => {
    const form = useDirtyForm(initial || {}, { changed });
    // What closing would lose: the changes beyond the save that waits (which stays queued).
    const unsaved = form.dirty && !(pending && changed(pending, form.values).length === 0);
    // Where the errors of `validate` show: fields that were typed in or left (touchedAfter()), and every field after a save was tried.
    const [touched, setTouched] = useState([]);
    const [attempted, setAttempted] = useState(false);
    const shownId = isOpen && card ? card.id : null;
    // null: the first render that shows a card is an opening too (it may have a save that waits).
    const [shown, setShown] = useState(null);
    const [draftOffered, setDraftOffered] = useState(false);
    const guard = useRef(null);
    const content = useRef(null);
    const notice = useRef(null);
    const sticky = useRef(null);
    // Saved, or left with "Leave": what the form still holds is no unsaved work any more. React can
    // render the drawer once more with the state from before the save before it closes; the leave
    // guard must not take that render for unsaved work (and keep a draft of it).
    const settled = useRef(false);
    // The errors the library Form gets: one object per failure (see below).
    const errorBox = useRef({ error: undefined, attempted: false, value: {} });
    const effectId = useUid('effect');
    const libraryId = useUid('drawer');
    const ownDraft = card ? draftKey('', draftScope, `card:${card.id}`) : null;
    const saving = useDrawerSave({ form, unsaved, isOpen, draft: ownDraft, guard, settled, content, onSave, onSaved, onClose, savedKey });
    const { busy } = saving;
    if (shownId !== shown) {
        // Every opening, and another card in the open drawer, starts from the stored values, with the
        // values of a save that waits on top (a draft restores itself after this).
        setShown(shownId);
        if (shownId !== null) {
            saving.opened();
            form.reset();
            if (pending) {
                form.replace(pending);
            }
            setTouched([]);
            setAttempted(false);
            settled.current = false;
        }
    }
    if (!form.dirty) {
        settled.current = false;
    }

    const clientErrors = validate ? (validate(form.values) || {}) : {};
    const valid = Object.keys(clientErrors).length === 0;
    const onChange = (name, value) => {
        const before = form.values;
        const nested = String(name).indexOf('[') !== -1;
        if (nested) {
            form.replace(values => setPath(values, name, value));
        } else {
            form.set(name, value);
        }
        saving.changedField(name);
        const after = nested ? setPath(before, name, value) : { ...before, [name]: value };
        setTouched(prev => touchedAfter(prev, name, before, after, validate));
    };
    // A restored draft is the user's own work: its checks show at once.
    const restoreDraft = values => {
        const restored = typeof values === 'function' ? values(form.values) : values;
        form.replace(restored);
        setTouched(Object.keys((validate && validate(restored)) || {}));
    };
    const state = { values: form.values, initial: form.initial, changed: form.changed, dirty: form.dirty, valid, busy, effectId, set: onChange };
    const options = apply ? (apply(state) || {}) : {};
    let reason = options.disabledReason || null;
    if (!reason && !form.dirty) {
        reason = <Translate content="Save.unchanged" />;
    } else if (!reason && !valid) {
        reason = <Translate content="Common.fixErrors" />;
    }
    const waiting = Boolean(options.gate && options.gate.open === false && !options.gate.queue);
    const canSend = Boolean(onSave) && !reason && !busy && !waiting;
    // A save that asks first (beforeSave) is sent only after a "yes"; a failing question counts as "no".
    const send = (mode, more = undefined) => {
        if (!beforeSave) {
            return saving.save(mode, more);
        }
        return Promise.resolve()
            .then(() => beforeSave(state, mode))
            .then(go => (go === true ? saving.save(mode, more) : undefined), () => undefined);
    };
    const save = mode => (canSend ? send(mode) : undefined);
    const attempt = () => {
        if (!saving.sending() && form.dirty && !valid) {
            setAttempted(true);
        }
    };
    const explain = () => {
        attempt();
        saving.explain();
    };
    const latestSave = useRef(null);
    latestSave.current = readOnly ? null : { save, mode: primaryMode(options.mode, options.gate), canSend, state, explain };

    const { button: advancedButton, question } = useOpenAdvanced({
        onOpenAdvanced, readOnly: Boolean(readOnly), dirty: unsaved, busy, canSend, asksFirst: Boolean(beforeSave), explain, guard, settled,
        save: onDone => send(primaryMode(options.mode, options.gate), { onDone }),
    });

    useDrawerFocus(isOpen, card ? card.id : null, content, focusAfterClose);
    // The library's "Show description" and section toggles say which field or section they belong to:
    // after every render, and while the drawer is open whenever the library adds elements of its own
    // (its body mounts after the drawer's first render, without one of ours).
    useLayoutEffect(() => {
        nameLibraryControls(content.current, libraryId);
    });
    useEffect(() => {
        if (!isOpen) {
            return undefined;
        }
        let observer = null;
        let timer = null;
        const attach = (tries = 0) => {
            const root = content.current;
            if (!root) {
                timer = tries < 40 ? setTimeout(() => attach(tries + 1), 50) : null;
                return;
            }
            nameLibraryControls(root, libraryId);
            if (typeof MutationObserver === 'function') {
                observer = new MutationObserver(() => nameLibraryControls(root, libraryId));
                observer.observe(root, { childList: true, subtree: true });
            }
        };
        attach();
        return () => {
            clearTimeout(timer);
            if (observer) {
                observer.disconnect();
            }
        };
    }, [isOpen, libraryId]);
    useSaveShortcut(isOpen, content, latestSave, beforeShortcut);
    const flat = useDrawerBars(isOpen, content, sticky);

    const errors = splitErrors(saving.error, card ? card.fields : [], formErrors, saving.cleared);
    // A failure whose errors are not all under the fields: the notice comes into view (once per failure, not while the user types).
    const scrollNotice = useRef(false);
    scrollNotice.current = Boolean(errors.notice) && !errors.inForm;
    useEffect(() => {
        if (saving.error && scrollNotice.current && notice.current && typeof notice.current.scrollIntoView === 'function') {
            notice.current.scrollIntoView({ block: 'nearest' });
        }
    }, [saving.error]);

    if (!card) {
        return null;
    }
    const title = <Translate content={card.title} />;
    const subtitle = card.benefit ? <Translate content={card.benefit} /> : undefined;
    const drawerSize = size || card.size || 'xs';
    if (readOnly) {
        return (
            <Drawer isOpen={isOpen} title={title} subtitle={subtitle} placement="right" size={drawerSize} onClose={() => onClose({ force: false })}
                className="rw-overlay rw-card-drawer" data-rw-drawer={card.id}>
                <div className="rw-card-drawer__content rw-stack" ref={content} data-rw-readonly="">
                    {readOnly.reason ? <div className="rw-card-drawer__reason">{readOnly.reason}</div> : null}
                    {Array.isArray(readOnly.items) && readOnly.items.length ? <KeyValueList items={readOnly.items} /> : null}
                    {children}
                    {advancedButton}
                    <div className="rw-cluster">
                        {readOnly.actions || null}
                        <Button className="rw-target" onClick={() => onClose({ force: false })} data-rw-action="close">
                            <Translate content="Common.close" />
                        </Button>
                    </div>
                    {isOpen ? <LiveRegion /> : null}
                </div>
            </Drawer>
        );
    }

    const Body = card.Form || null;
    const flatErrors = { ...errors.fields };
    Object.keys(clientErrors).forEach(name => {
        if (attempted || touched.indexOf(name) !== -1) {
            flatErrors[name] = { client: String(clientErrors[name]) };
        }
    });
    // The library Form finds the error of "workers[0][name]" at that path. It also puts the focus on
    // the first field with an error whenever its `errors` object is another one: right after a
    // failed save or a tried save (Ctrl+S, or a click on the unavailable Save), but not while the user types (a client check that appears or
    // goes would take the focus away from the field being typed in, and a poll of the page would
    // move it each time). So the object is a new one only for a new failure or a new attempt; in
    // between, its content follows the checks in place.
    const nested = nestErrors(flatErrors);
    if (errorBox.current.error !== saving.error || errorBox.current.attempted !== attempted) {
        errorBox.current = { error: saving.error, attempted, value: nested };
    } else {
        const box = errorBox.current.value;
        Object.keys(box).forEach(name => {
            delete box[name];
        });
        Object.assign(box, nested);
    }
    const fieldErrors = errorBox.current.value;
    // A field that was left shows what `validate` finds wrong with it (section 4.5: on blur).
    const onLeaveField = event => {
        const target = event && event.target;
        const name = target && typeof target.getAttribute === 'function' ? target.getAttribute('name') : null;
        if (name && Object.prototype.hasOwnProperty.call(clientErrors, name)) {
            setTouched(prev => (prev.indexOf(name) === -1 ? prev.concat(name) : prev));
        }
    };
    const cancel = { 'data-rw-action': 'cancel', className: 'rw-target rw-card-drawer__cancel' };
    if (busy) {
        cancel.disabled = true;
        cancel.tooltip = <Translate content="Save.inProgress" />;
    }
    return (
        <Drawer
            isOpen={isOpen}
            title={title}
            subtitle={subtitle}
            placement="right"
            size={drawerSize}
            closingConfirmation={unsaved && !busy}
            onClose={saving.close}
            className={flat ? 'rw-overlay rw-card-drawer rw-card-drawer--flat' : 'rw-overlay rw-card-drawer'}
            data-rw-drawer={card.id}
            form={{
                values: form.values,
                errors: fieldErrors,
                onFieldChange: onChange,
                onSubmit: ignoreSubmit,
                submitButton: false,
                applyButton: false,
                cancelButton: cancel,
                className: 'rw-card-drawer__form',
                footerClassName: 'rw-card-drawer__footer',
                additionalButtons: [
                    <ApplyButton key="apply" {...options} disabledReason={reason} busy={busy} describedBy={effectId} onSave={save} onRefused={attempt} />,
                ],
            }}
        >
            <div className="rw-card-drawer__content" ref={content} data-rw-card-form={card.id} onBlur={onLeaveField}>
                {isOpen ? (
                    <DrawerGuard
                        key={card.id}
                        handle={guard}
                        dirty={unsaved && !settled.current && !busy}
                        draftKey={ownDraft}
                        values={form.values}
                        restore={restoreDraft}
                        onDraft={setDraftOffered}
                    />
                ) : null}
                {pending ? (
                    <div className="rw-card-drawer__queued" data-rw-queued-save="">
                        <InlineNotice intent="info"><Translate content="Ui.saveQueued" /></InlineNotice>
                    </div>
                ) : null}
                {draftOffered && guard.current ? <DraftNotice onRestore={() => guard.current.restoreDraft()} onDiscard={() => guard.current.discardDraft()} /> : null}
                {errors.notice ? (
                    <div className="rw-card-drawer__notice" ref={notice} data-rw-error="">
                        <InlineNotice intent="danger" title={errors.title ? <Translate content={errors.title} /> : null} error={errors.notice.error}>
                            {errors.notice.text}
                        </InlineNotice>
                    </div>
                ) : null}
                {Body ? <Body values={form.values} errors={fieldErrors} onChange={onChange} ctx={ctx} readOnly={false} /> : children}
                {alsoChanges ? alsoChanges(state) : null}
                {advancedButton}
            </div>
            {effect ? <div className="rw-card-drawer__effect" ref={sticky}>{effect(state)}</div> : null}
            {isOpen ? <LiveRegion /> : null}
            {question}
        </Drawer>
    );
};

CardDrawer.propTypes = {
    card: PropTypes.shape({
        id: PropTypes.string.isRequired,
        title: PropTypes.string.isRequired,
        benefit: PropTypes.string,
        fields: PropTypes.arrayOf(PropTypes.string),
        size: PropTypes.oneOf(['xs', 'sm', 'md']),
        Form: PropTypes.elementType,
    }),
    ctx: PropTypes.object,
    isOpen: PropTypes.bool.isRequired,
    onClose: PropTypes.func.isRequired,
    onSaved: PropTypes.func,
    onSave: PropTypes.func,
    initial: PropTypes.object,
    changed: PropTypes.func,
    validate: PropTypes.func,
    readOnly: PropTypes.shape({ reason: PropTypes.node, items: PropTypes.array, actions: PropTypes.node }),
    effect: PropTypes.func,
    alsoChanges: PropTypes.func,
    apply: PropTypes.func,
    beforeShortcut: PropTypes.func,
    beforeSave: PropTypes.func,
    onOpenAdvanced: PropTypes.func,
    draftScope: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    savedKey: PropTypes.string,
    size: PropTypes.oneOf(['xs', 'sm', 'md']),
    children: PropTypes.node,
    pending: PropTypes.object,
    focusAfterClose: PropTypes.func,
};

export default CardDrawer;
