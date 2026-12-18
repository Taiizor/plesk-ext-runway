// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useMemo, useState } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { formErrors } from '../../lib/api';
import { cardById, cardEditable, featureGap } from '../../lib/cards';
import { cardRequests, formValuesOf } from '../../lib/cardSave';
import {
    barCards, consoleChange, consoleChanges, consoleInitial, consoleSections, dirtyCards, dirtySections, followConsole,
} from '../../lib/consoleForm';
import { saveGate } from '../../lib/actions';
import { consoleRequests, consoleSave } from '../../lib/consoleSave';
import { draftKey } from '../../lib/draftStore';
import { isObject } from '../../lib/format';
import { changedFields } from '../../lib/saveModel';
import { useDirtyForm } from '../../lib/useDirtyForm';
import { useLeaveGuard } from '../../lib/useLeaveGuard';
import { useNotify } from '../../lib/useNotify';
import { splitErrors } from '../../ui/drawerParts';

/** A change of the mode takes the console's form off the screen: the leave guard asks there (section 6.1). */
const GUARD_PARAMS = ['view'];
const ISOLATION = 'isolation';

/** The field a name of the library Form belongs to: "workers" for "workers[0][name]". */
const baseName = name => String(name).replace(/\[.*$/, '');

/** The card of the bar that owns a field, or null. */
const ownerOf = (cards, field) => cards.filter(card => card.fields.indexOf(baseName(field)) !== -1)[0] || null;

/**
 * The page-level form of the Advanced console (docs/UI-REDESIGN.md sections 2.2, 6.2, 6.3 and 8.5),
 * at the level of the application page (app/AppPage.js) so that a change of tab or section keeps it:
 *
 * - `form`: the bar's cards in one useDirtyForm (lib/consoleForm.js); `change(name, value)` applies
 *   the linked fields of lib/follow.js directly; new server values are followed as followConsole() says.
 * - `isolation`: the isolation policy in a form of its own (its save stops the application and
 *   rebuilds it, so it is never part of the bar, section 6.3), with its own "Discard" and its refusals
 *   split as a drawer splits them (`errors`, splitErrors() of ui/drawerParts.js): under the fields,
 *   the rest as a notice.
 * - The leave guard: one source for both forms. Leaving the page asks, and so does a change of the
 *   mode through the history (`view`); tabs, sections and drawers do not. The values are kept in
 *   memory as a draft when the page goes away without "Leave" (lib/draftStore.js): coming back
 *   offers "Restore unsaved changes".
 * - `quick`: whether the bar's save can be sent as it is ({ok, mode}: no question of its own, no
 *   running deployment, no isolation change), for the "Save" of "Save your changes before switching?".
 * - `save(mode)`: the bar's requests in order (operations first), each answered on its own: a toast
 *   for every success, the sections of a failed one stay dirty with its errors (`failures` by
 *   endpoint, `fieldErrors` by field); a field's error goes when the field changes (section 8.3).
 *   It resolves {ok, failed: [endpoints], cards: [ids]}: the cards of the failed requests, the card
 *   of the first refused field first (where the page takes the user after a failed save).
 *   The manual form of a domain without an application (`manual`) saves and enables it.
 */
export const useConsoleForm = app => {
    const translate = useTranslate();
    const notify = useNotify();
    const { ctx, siteId, api } = app;
    const manual = Boolean(app.data) && !app.configured;
    const sections = useMemo(() => consoleSections(ctx), [ctx]);
    const cards = useMemo(() => barCards(ctx, sections), [ctx, sections]);
    const initial = useMemo(() => consoleInitial(ctx, cards), [ctx, cards]);
    const changed = useMemo(() => consoleChanges(cards), [cards]);
    const form = useDirtyForm(initial, { changed, follow: followConsole });

    // The isolation policy: shown, editable and loaded.
    const isolationCard = cardById(ISOLATION);
    const isolationOpen = sections.some(section => section.id === ISOLATION) && cardEditable(isolationCard, ctx) && !featureGap(ctx, 'isolation');
    const isolationInitial = useMemo(() => (isolationOpen ? formValuesOf(isolationCard, ctx) : {}), [isolationOpen, ctx]); // eslint-disable-line react-hooks/exhaustive-deps
    const isolationChanged = useMemo(() => (before, after) => changedFields(before, after, isolationCard.fields), []); // eslint-disable-line react-hooks/exhaustive-deps
    const isolation = useDirtyForm(isolationInitial, { changed: isolationChanged });
    const [isolationBusy, setIsolationBusy] = useState(false);
    const [isolationError, setIsolationError] = useState(null);
    // The isolation fields changed since its last refusal: their errors are gone.
    const [isolationCleared, setIsolationCleared] = useState([]);

    const [busy, setBusy] = useState(false);
    // The failed requests of the last save, by endpoint: {error, cards}.
    const [failures, setFailures] = useState({});
    // The fields changed since that save: their errors are gone.
    const [cleared, setCleared] = useState([]);

    const dirty = form.dirty || isolation.dirty;
    const guard = useLeaveGuard(dirty && !busy && !isolationBusy, {
        params: GUARD_PARAMS,
        draft: siteId ? {
            key: draftKey('', siteId, 'console'),
            values: { console: form.values, isolation: isolation.values },
            restore: kept => {
                if (isObject(kept) && isObject(kept.console)) {
                    form.replace(kept.console);
                }
                if (isObject(kept) && isObject(kept.isolation) && Object.keys(kept.isolation).length) {
                    isolation.replace(kept.isolation);
                }
            },
        } : null,
    });

    const change = useCallback((name, value) => {
        form.replace(values => consoleChange(ctx, values, name, value));
        setCleared(prev => (prev.indexOf(baseName(name)) === -1 ? prev.concat(baseName(name)) : prev));
    }, [form, ctx]);

    /** "Discard" of the mode question: every unsaved change of the console, the isolation policy's too. */
    const discard = useCallback(() => {
        form.reset();
        isolation.reset();
        setFailures({});
        setCleared([]);
        setIsolationError(null);
        setIsolationCleared([]);
        guard.settle();
    }, [form, isolation, guard]);
    /** "Discard" of the isolation policy: its change only (the bar's sections keep theirs). */
    const discardIsolation = useCallback(() => {
        isolation.reset();
        setIsolationError(null);
        setIsolationCleared([]);
        if (!form.dirty) {
            guard.settle();
        }
    }, [form.dirty, isolation, guard]);
    /** "Discard" of the bar: its sections only (the isolation policy has its own button). */
    const discardBar = useCallback(() => {
        form.reset();
        setFailures({});
        setCleared([]);
        if (!isolation.dirty) {
            guard.settle();
        }
    }, [form, isolation.dirty, guard]);

    /** What the page shows after a save: the job it started, the pending marker, the new values. */
    const after = (result, endpoint) => {
        const named = result && typeof result.job === 'string' && result.job !== '' ? { job: result.job, state: 'queued' } : null;
        const job = result && isObject(result.job) ? result.job : named;
        if (job || (result && result.pending !== undefined)) {
            app.setStatus(prev => ({
                ...(prev || {}),
                ...(job ? { deploy: job } : {}),
                ...(result && result.pending !== undefined ? { pending: result.pending } : {}),
            }));
        }
        if (endpoint === 'app/operations' && app.features && app.features.operations) {
            app.features.operations.reload();
        }
    };

    /** The bar's save ("auto" or "defer"): resolves {ok, failed: [endpoints], cards: [ids]}. */
    const save = async (mode = 'auto') => {
        if (busy) {
            return { ok: false, failed: [], cards: [] };
        }
        const sent = form.values;
        const requests = consoleRequests(ctx, cards, form.initial, sent, { mode, siteId, manual });
        if (!requests.length) {
            return { ok: true, failed: [], cards: [] };
        }
        app.poke();
        setBusy(true);
        setFailures({});
        setCleared([]);
        const failed = {};
        const saved = [];
        for (const request of requests) {
            try {
                const result = await api.post(request.endpoint, request.body);
                notify.success((result && typeof result.message === 'string' && result.message) || translate('Domain.messages.saved'));
                request.cards.forEach(id => saved.push(...cardById(id).fields));
                after(result, request.endpoint);
            } catch (error) {
                failed[request.endpoint] = { error: error || new Error('Save failed'), cards: request.cards };
            }
        }
        // What went through is the baseline now; a failed group stays changed.
        if (saved.length) {
            form.rebase(base => {
                const next = { ...base };
                saved.forEach(field => {
                    if (Object.prototype.hasOwnProperty.call(sent, field)) {
                        next[field] = sent[field];
                    }
                });
                return next;
            });
        }
        const ok = Object.keys(failed).length === 0;
        if (ok && !isolation.dirty) {
            guard.settle();
        }
        setFailures(failed);
        setBusy(false);
        app.page.reload();
        app.refreshStatus();
        // The cards of the failures: the card of the first refused field first, then the cards of the requests.
        const failedCards = [];
        Object.keys(failed).forEach(endpoint => {
            Object.keys(formErrors(failed[endpoint].error)).forEach(name => {
                const owner = ownerOf(cards, name);
                if (owner && failedCards.indexOf(owner.id) === -1) {
                    failedCards.push(owner.id);
                }
            });
        });
        Object.keys(failed).forEach(endpoint => failed[endpoint].cards.forEach(id => {
            if (failedCards.indexOf(id) === -1) {
                failedCards.push(id);
            }
        }));
        return { ok, failed: Object.keys(failed), cards: failedCards };
    };

    /** The isolation policy's own save (always confirmed by the caller): the whole policy to api/app/isolation. */
    const saveIsolation = async () => {
        if (isolationBusy || !isolation.dirty) {
            return false;
        }
        const sent = isolation.values;
        const [request] = cardRequests(isolationCard, ctx, sent, { base: isolation.initial, siteId });
        app.poke();
        setIsolationBusy(true);
        setIsolationError(null);
        setIsolationCleared([]);
        try {
            const result = await api.post(request.endpoint, request.body);
            isolation.commit(sent);
            if (!form.dirty) {
                guard.settle();
            }
            notify.success((result && typeof result.message === 'string' && result.message) || translate('Isolation.saved'));
            after(result, request.endpoint);
            if (app.features && app.features.isolation) {
                app.features.isolation.reload();
            }
            app.refreshStatus();
            return true;
        } catch (error) {
            setIsolationError(error || new Error('Save failed'));
            return false;
        } finally {
            setIsolationBusy(false);
        }
    };

    // The field errors of the failed requests by field ({name: {key: message}}), without the fields changed since.
    const fieldErrors = useMemo(() => {
        const all = {};
        Object.keys(failures).forEach(endpoint => {
            const found = formErrors(failures[endpoint].error);
            Object.keys(found).forEach(name => {
                if (cleared.indexOf(baseName(name)) === -1 && ownerOf(cards, name)) {
                    all[name] = { ...(all[name] || {}), ...found[name] };
                }
            });
        });
        return all;
    }, [failures, cleared, cards]);

    /** The failures that no field of the form shows: {endpoint: {error, cards}} (a refusal, a field of nothing here). */
    const general = {};
    Object.keys(failures).forEach(endpoint => {
        const found = formErrors(failures[endpoint].error);
        const elsewhere = Object.keys(found).filter(name => !ownerOf(cards, name));
        if (!Object.keys(found).length || elsewhere.length) {
            general[endpoint] = { ...failures[endpoint], fields: elsewhere };
        }
    });

    // What a "Save" of the mode question sends: the primary button's save, where it needs no question of its own and can go now.
    const described = form.dirty ? consoleSave(ctx, cards, form.initial, form.values, { describe: app.describe, status: app.status, busy, manual }) : null;
    const quick = {
        ok: Boolean(described && !described.primary.disabled && !described.primary.confirm && saveGate(app.status).open && !isolation.dirty),
        mode: described && described.primary.mode ? described.primary.mode : 'auto',
    };

    return {
        sections,
        cards,
        manual,
        quick,
        values: form.values,
        base: form.initial,
        dirty,
        barDirty: form.dirty || manual,
        dirtyCards: dirtyCards(cards, form.initial, form.values),
        dirtySections: dirtySections(sections, cards, form.initial, form.values).concat(isolation.dirty ? [ISOLATION] : []),
        change,
        discard,
        discardBar,
        save,
        busy,
        failures,
        general,
        fieldErrors,
        draft: { offered: guard.draft, restore: guard.restoreDraft, discard: guard.discardDraft },
        isolation: {
            open: isolationOpen,
            values: isolation.values,
            base: isolation.initial,
            dirty: isolation.dirty,
            change: (name, value) => {
                isolation.set(name, value);
                setIsolationCleared(prev => (prev.indexOf(baseName(name)) === -1 ? prev.concat(baseName(name)) : prev));
            },
            discard: discardIsolation,
            save: saveIsolation,
            busy: isolationBusy,
            error: isolationError,
            errors: splitErrors(isolationError, isolationCard.fields, formErrors, isolationCleared),
        },
    };
};

export default useConsoleForm;
