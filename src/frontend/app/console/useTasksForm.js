// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useMemo, useState } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { formErrors } from '../../lib/api';
import { cardById, cardEditable, featureGap } from '../../lib/cards';
import { cardChanges, cardRequests, formValuesOf } from '../../lib/cardSave';
import { draftKey } from '../../lib/draftStore';
import { isObject } from '../../lib/format';
import { removedTasks } from '../../lib/schedules';
import { setPath, useDirtyForm } from '../../lib/useDirtyForm';
import { useLeaveGuard } from '../../lib/useLeaveGuard';
import { useNotify } from '../../lib/useNotify';
import { splitErrors } from '../../ui/drawerParts';
import { scheduleSaveError } from '../CardDrawers';

/** A change of the mode takes the Tasks tab's list off the screen: the leave guard asks there, as for the save bar (section 6.3). */
const GUARD_PARAMS = ['view'];
const NONE = { schedules: [] };

/** The names a change of the list touches: a row's field, a row (its schedule, which the builder writes), or the whole list. */
export const touchedNames = name => {
    const key = String(name);
    return /^schedules\[\d+\]$/.test(key) ? [key, `${key}[schedule]`] : [key];
};

/**
 * The scheduled tasks of the console's Tasks tab as one form at the level of the application page
 * (docs/UI-REDESIGN.md sections 6.2, 6.3 and 8.5), so that a change of tab keeps them: the rows of
 * the card `schedules` (lib/cardSave.js formValuesOf()), compared as a save would send them. Their
 * own save, one request with the whole list (api/app/schedules: the list is on another endpoint, not
 * fields of the bar's form), and their own leave guard: leaving the page asks, and so does a change of
 * the mode (`view`); a tab, a filter or a drawer does not. A page left without "Leave" keeps them as a
 * draft in memory (lib/draftStore.js, `tasks` of the domain), offered when the tab shows again; after
 * "Leave" (a change of the mode) the rows are the stored ones again.
 *
 * - `change(name, value)`: a field of a row ("schedules[0][name]"), a row, or the whole list; the
 *   error of what changed goes (section 8.3).
 * - `save()`: resolves {ok}; the rows of the server's answer are the baseline after it (a new task
 *   has its id then), a refusal stays with its errors under the fields of its rows (`errors`, the
 *   tasks the server counted mapped to the rows) or as a notice (`notice`).
 * - `removed`: the stored tasks the save deletes (the page asks before it).
 * - `open`: whether there is a list to edit (an application, the answer of the tasks, a user who
 *   may change them).
 */
export const useTasksForm = app => {
    const translate = useTranslate();
    const notify = useNotify();
    const { ctx, siteId, api } = app;
    const card = cardById('schedules');
    const open = Boolean(app.configured) && !featureGap(ctx, 'schedules') && cardEditable(card, ctx);
    const initial = useMemo(() => (open ? formValuesOf(card, ctx) : NONE), [open, ctx.schedules]); // eslint-disable-line react-hooks/exhaustive-deps
    const changed = useMemo(() => cardChanges(card, ctx), [ctx]); // eslint-disable-line react-hooks/exhaustive-deps
    const form = useDirtyForm(initial, { changed });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [failedAt, setFailedAt] = useState(0);
    // The names changed since the last refusal (their errors are gone), and the ones touched since the list was clean (their checks show).
    const [cleared, setCleared] = useState([]);
    const [touched, setTouched] = useState([]);

    const guard = useLeaveGuard(form.dirty && !busy, {
        params: GUARD_PARAMS,
        draft: siteId ? {
            key: draftKey('', siteId, 'tasks'),
            values: form.values,
            restore: kept => {
                if (isObject(kept) && Array.isArray(kept.schedules)) {
                    form.replace(kept);
                }
            },
        } : null,
        // "Leave" (a change of the mode): the rows are the stored ones again, nothing is asked a second time.
        onLeave: () => form.reset(),
    });

    const change = useCallback((name, value) => {
        form.replace(values => setPath(values, name, value));
        const names = touchedNames(name);
        setCleared(prev => prev.concat(names.filter(item => prev.indexOf(item) === -1)));
        setTouched(prev => prev.concat(names.filter(item => prev.indexOf(item) === -1)));
    }, [form]);

    const discard = useCallback(() => {
        form.reset();
        setError(null);
        setCleared([]);
        setTouched([]);
        guard.settle();
    }, [form, guard]);

    const save = async () => {
        if (busy || !form.dirty) {
            return { ok: false };
        }
        const sent = form.values;
        const [request] = cardRequests(card, ctx, sent, { base: form.initial, siteId });
        if (!request) {
            return { ok: true };
        }
        app.poke();
        setBusy(true);
        setError(null);
        setCleared([]);
        try {
            const result = await api.post(request.endpoint, request.body);
            const answer = isObject(result) && Array.isArray(result.schedules) ? result : null;
            // The rows as the server keeps them now (a new task has its id): the baseline from here on.
            form.commit(answer ? formValuesOf(card, { ...ctx, schedules: answer }) : sent);
            guard.settle();
            setTouched([]);
            const feature = app.features && app.features.schedules ? app.features.schedules : null;
            if (feature && answer && typeof feature.setData === 'function') {
                feature.setData(answer);
            } else if (feature && typeof feature.reload === 'function') {
                feature.reload();
            }
            notify.success((result && typeof result.message === 'string' && result.message) || translate('Schedules.saved'));
            return { ok: true };
        } catch (failure) {
            setError(scheduleSaveError(failure || new Error('Save failed'), sent.schedules));
            setFailedAt(Date.now());
            return { ok: false };
        } finally {
            setBusy(false);
        }
    };

    const split = splitErrors(error, card.fields, formErrors, cleared);
    return {
        open,
        card,
        values: form.values,
        base: form.initial,
        dirty: form.dirty,
        change,
        discard,
        save,
        busy,
        failedAt,
        touched,
        errors: split.fields,
        notice: split.notice,
        noticeTitle: split.title,
        removed: removedTasks(form.values.schedules),
        draft: { offered: guard.draft, restore: guard.restoreDraft, discard: guard.discardDraft },
    };
};

export default useTasksForm;
