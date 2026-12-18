// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { advancedTarget, BUILT } from '../lib/actions';
import { ApiError } from '../lib/api';
import { cardById, cardEditable, cardVisible, featureGap, featureOptions } from '../lib/cards';
import { cardChecks } from '../lib/cardChecks';
import { CARD_REASONS } from '../lib/catalogue';
import { cardChanges, cardEdit, cardRequests, cardSave, formValuesOf, KEEP } from '../lib/cardSave';
import { list, number } from '../lib/fmt';
import { isObject, isolate } from '../lib/format';
import { isBusy, usePolling } from '../lib/hooks';
import { OPERATIONS_POLL_DEPLOY_MS, OPERATIONS_POLL_MS, SCHEDULES_POLL_MS, SCHEDULES_POLL_RUNNING_MS } from '../lib/intervals';
import { k } from '../lib/keys';
import { useRouter } from '../lib/router';
import { shortcutNeedsConfirmation } from '../lib/saveModel';
import { removedTasks, scheduleErrorPaths } from '../lib/schedules';
import { useNotify } from '../lib/useNotify';
import { URL_PARAMS, useUrlState } from '../lib/useUrlState';
import AlsoChanges from '../ui/AlsoChanges';
import CardDrawer, { useCardParam } from '../ui/CardDrawer';
import ConfirmAction from '../ui/ConfirmAction';
import EffectLine from '../ui/EffectLine';
import { formOf } from './cards';
import { useFormCtx } from './formCtx';
import DangerForm from './cards/DangerForm';
import ScheduleList from './views/ScheduleList';
import { EFFECT_TEXT, isolationQuestion, NOTE_TEXT, PRIMARY_TEXT, SAVE_REASON_TEXT, SECONDARY_TEXT } from './saveTexts';
import { CHECK_TEXT } from './texts';
import { targetChanges } from './useHeroActions';

/** The label of a field another card's drawer proposes to change ("Also changes"). */
const FIELD_LABEL = {
    listen: k('Domain.form.listen'),
    buildCmd: k('Domain.form.buildCmd'),
    startCmd: k('Domain.form.startCmd'),
    staticPaths: k('Domain.form.staticPaths'),
    healthPath: k('Domain.form.healthPath'),
};
/** Values of a proposal that are a choice, not code. */
const LISTEN_TEXT = { tcp: k('Domain.form.listenTcp'), unix: k('Domain.form.listenUnix') };

const text = value => (value === null || value === undefined ? '' : String(value));

/**
 * The element that takes the focus after a drawer closed whose card went with what it did (the
 * danger zone after "Remove": the page has no application): the question of the wizard, which
 * simple mode shows there since WP4.1, else the hero's first action ("Use the guided setup" above the
 * manual form in Advanced).
 */
const heroAction = () => document.querySelector('[data-rw-wizard-question]') || document.querySelector('[data-rw-hero-actions] button');

/**
 * The cards whose drawer shows what the operations answer keeps changing (the deployments, the
 * releases, the last delivery), with the option that has to be on: while such a drawer is open the
 * answer is read again (section 3.1, today's condition of the old panel).
 */
const POLLED_CARDS = { history: 'history', releases: 'releases', notifications: 'notifications' };

/** The values a card's form starts with (lib/cardSave.js formValuesOf(), shared with the console's sections). */
export const drawerValues = formValuesOf;

/**
 * The errors of a failed save of the scheduled tasks under the names of the rows: the server counts
 * the tasks it was sent ("tasks[1][name]"), and a row marked for removal was not sent.
 */
export const scheduleSaveError = (error, rows) => {
    if (!error || !error.fieldErrors) {
        return error;
    }
    return new ApiError(error.messages || [error.message], scheduleErrorPaths(error.fieldErrors, rows), error.status, error.code, error.params);
};

/** What a card this user may not edit shows in its read-only drawer: its own values as label and value. */
export const lockedItems = (card, ctx) => {
    const onOff = value => <Translate content={value ? 'State.on' : 'State.off'} />;
    if (card.id === 'zerodowntime') {
        const items = [{ key: 'zeroDowntime', label: <Translate content="Domain.form.zeroDowntime" />, value: onOff(ctx.config.zeroDowntime) }];
        if (ctx.config.zeroDowntime) {
            items.push({ key: 'readyTimeout', label: <Translate content="Domain.form.readyTimeout" />, value: number(Number(ctx.config.readyTimeout)) });
            items.push({ key: 'drainSeconds', label: <Translate content="Domain.form.drainSeconds" />, value: number(Number(ctx.config.drainSeconds)) });
        }
        return items;
    }
    if (card.id === 'isolation') {
        const options = isObject(ctx.isolation) && isObject(ctx.isolation.options) ? ctx.isolation.options : {};
        return [{ key: 'enabled', label: <Translate content="Isolation.enabled" />, value: onOff(options.enabled) }];
    }
    return [];
};

/** A proposal as AlsoChanges shows it: the field's label, the old and the new value. */
const shownProposal = (proposal, translate) => {
    const value = raw => {
        if (proposal.field === 'listen') {
            return { value: LISTEN_TEXT[raw] ? translate(LISTEN_TEXT[raw]) : text(raw), code: false };
        }
        return { value: Array.isArray(raw) ? raw.join(', ') : text(raw), code: true };
    };
    return {
        field: proposal.field,
        label: <Translate content={FIELD_LABEL[proposal.field] || proposal.field} />,
        from: value(proposal.from),
        to: value(proposal.to),
        required: proposal.kind === 'required',
        keep: Boolean(proposal.keep),
    };
};

/**
 * The drawers of the application's "Set up" cards in simple mode (docs/UI-REDESIGN.md sections
 * 3.1, 5.6 and 7.7): CardDrawer with the card's form (app/cards), fed by the save engine.
 *
 * - The card is the `card` parameter of the address (one history entry, Back closes it), for the
 *   cards whose form exists (lib/targets.js BUILT.cards; the page sends the others to the old form).
 * - The effect line, "Also changes" and the save buttons come from lib/cardSave.js: the card's own
 *   changed fields and the proposals the user accepts, the effect for the application as it is
 *   now, "Save, restart later" where every waiting change may wait, the deployment gate.
 * - A save sends one request with `apply` (lib/saveModel.js); while a deployment runs a save that
 *   does not touch the process is queued (`queue`, app/useSaveQueue.js) and sent when it ends, any
 *   other waits with its reason. A card whose save waits opens on the waiting values (CardDrawer
 *   `pending`): a second queued save of the card carries the first one's changes too, since the
 *   queue keeps one save per card. The answer reloads the page's data: the card shows its new state,
 *   a job the save started shows in the hero, a deferred change brings the pending banner.
 * - Ctrl+S of a save that restarts or rebuilds the running application with an interruption asks
 *   the restart question first, with "Do not ask again" (section 8.6; the click needs none).
 * - "Open in Advanced" leads to the card's place in the console (lib/targets.js advancedTarget()),
 *   in place of the drawer's entry.
 * - WP3.3: a card that is hidden for this application (Health check of a background worker, the
 *   administrator's cards for a customer) opens nothing. A card this user may not edit opens read
 *   only (the reason at the top, the values, "Close"); one whose feature answer is not there yet
 *   says so (or that it failed, with "Retry") instead of a form that would start from nothing. The
 *   answer is read again when the drawer opens and after its save. The isolation save always asks
 *   first ("Save and rebuild", section 8.6), by click, Ctrl+S and "Open in Advanced" alike. The
 *   danger zone holds its two confirmed actions instead of a form (app/cards/DangerForm.js).
 * - WP3.5: the scheduled tasks are a list of rows (app/views/ScheduleList.js); one save sends the
 *   whole list, and a save that deletes tasks asks first ("Delete scheduled tasks of example.com?",
 *   with their names: their last run and output go too). The answer of the tasks is read again every
 *   30 s while the drawer is open (3 s while a task runs); "Run now" hands its answer to the page.
 * - WP3.4: the forms get, besides the card context, the application's description, its domain, the
 *   reload of the operations answer, `openTask(id, params)` (a task of the card opens its drawer in
 *   place of the card's: "Run diagnostics", "Roll back", "Restore recovery settings") and the hero's
 *   "Stop" (`stopAction`, `runAction`). The client checks see the context (the ranges of
 *   fieldLimits). While the drawer of the history, the releases or the notifications is open and the
 *   feature is on, the operations answer is read again every 15 s (6 s during a deployment).
 */
const CardDrawers = ({ app, queue, busy = false, actions = null, onAction = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const router = useRouter();
    const drawer = useCardParam(URL_PARAMS.domain);
    const [url, setUrl] = useUrlState(URL_PARAMS.domain);
    const { ctx, describe, status, siteId, api, prefs } = app;
    const domain = app.data && isObject(app.data.domain) ? text(app.data.domain.displayName || app.data.domain.name) : '';
    // The card whose drawer is open, kept while the drawer closes (the library animates it out).
    const [last, setLast] = useState(null);
    const named = drawer.card && BUILT.cards.indexOf(drawer.card) !== -1 && app.configured ? cardById(drawer.card) : null;
    const asked = named && cardVisible(named, ctx) ? named : null;
    if (asked && asked.id !== last) {
        setLast(asked.id);
    }
    const card = asked || (last ? cardById(last) : null);
    const isOpen = Boolean(asked);
    // The restart question of Ctrl+S: {level, resolve} while it is open.
    const [ask, setAsk] = useState(null);
    const asking = useRef(null);
    asking.current = ask;
    // The question of the isolation save (always asked): {resolve, off, line} while it is open.
    const [rebuild, setRebuild] = useState(null);
    const rebuilding = useRef(null);
    rebuilding.current = rebuild;
    // The question of a save that deletes scheduled tasks: {resolve, names} while it is open.
    const [deleting, setDeleting] = useState(null);
    const deletingRef = useRef(null);
    deletingRef.current = deleting;
    // A card that reads a feature answer reads it again when its drawer opens (section 3.1).
    const askedId = asked ? asked.id : null;
    useEffect(() => {
        const needs = askedId ? cardById(askedId).needs : null;
        if (needs && app.features && app.features[needs] && typeof app.features[needs].reload === 'function') {
            app.features[needs].reload();
        }
    }, [askedId]); // eslint-disable-line react-hooks/exhaustive-deps

    const cardId = card ? card.id : null;
    const initial = useMemo(() => (card ? drawerValues(card, ctx) : {}), [cardId, ctx]); // eslint-disable-line react-hooks/exhaustive-deps
    const changed = useMemo(() => (card ? cardChanges(card, ctx) : undefined), [cardId, ctx]); // eslint-disable-line react-hooks/exhaustive-deps
    const drawerCtx = useFormCtx({ app, mode: 'simple', url, setUrl, router, actions, onAction });
    // The operations answer of an open drawer that lists what keeps changing (POLLED_CARDS).
    const polled = Boolean(asked && POLLED_CARDS[asked.id] && featureOptions(ctx)[POLLED_CARDS[asked.id]]);
    usePolling(
        () => (app.features && app.features.operations ? app.features.operations.reload() : null),
        isBusy(isObject(status) ? status.deploy : null) ? OPERATIONS_POLL_DEPLOY_MS : OPERATIONS_POLL_MS,
        polled,
    );
    // The scheduled tasks while their drawer is open: a timer may have run one; fast while one runs.
    const tasksRunning = Boolean(isObject(ctx.schedules) && Array.isArray(ctx.schedules.running) && ctx.schedules.running.some(Boolean));
    usePolling(
        () => (app.features && app.features.schedules ? app.features.schedules.reload() : null),
        tasksRunning ? SCHEDULES_POLL_RUNNING_MS : SCHEDULES_POLL_MS,
        Boolean(asked && asked.id === 'schedules'),
    );
    if (!card) {
        return null;
    }
    const entry = typeof queue.entryOf === 'function' ? queue.entryOf(card.id) : null;
    const pending = entry && entry.state === 'queued' && isObject(entry.values) ? entry.values : null;
    const describeFor = state => cardSave(card, ctx, state.values, { base: state.initial, describe, status, valid: state.valid, busy });

    const effect = state => {
        const save = state.dirty ? describeFor(state) : null;
        const key = save ? EFFECT_TEXT[save.line.id] : null;
        const shown = key ? { level: save.level, intent: save.line.intent, text: <Translate content={key} />, spoken: translate(key) } : null;
        const notes = save ? save.notes.filter(note => NOTE_TEXT[note] && !(note === 'deployRunning' && save.line.id === 'deployRunning'))
            .map(note => <Translate key={note} content={NOTE_TEXT[note]} />) : [];
        return <EffectLine effect={shown} notes={notes} id={state.effectId} />;
    };
    const alsoChanges = state => {
        if (!state.dirty) {
            return null;
        }
        const keep = Array.isArray(state.values[KEEP]) ? state.values[KEEP] : [];
        const proposals = cardEdit(card, ctx, state.values, state.initial).proposals.map(proposal => shownProposal(proposal, translate));
        return (
            <AlsoChanges
                proposals={proposals}
                onKeepChange={(field, kept) => state.set(KEEP, kept ? keep.filter(item => item !== field).concat(field) : keep.filter(item => item !== field))}
            />
        );
    };
    const apply = state => {
        const save = describeFor(state);
        const { primary, secondary } = save;
        const closed = Boolean(isObject(status) && status.deploy && ['queued', 'running'].indexOf(status.deploy.state) !== -1);
        return {
            label: PRIMARY_TEXT[primary.id] ? <Translate content={PRIMARY_TEXT[primary.id]} /> : null,
            mode: primary.mode || 'auto',
            gate: closed ? { open: false, queue: primary.id === 'queue' } : null,
            canDefer: Boolean(secondary),
            deferLabel: secondary ? <Translate content={SECONDARY_TEXT[secondary.id]} /> : null,
            deferMode: 'defer',
            disabledReason: SAVE_REASON_TEXT[primary.disabled] ? <Translate content={SAVE_REASON_TEXT[primary.disabled]} /> : null,
        };
    };
    // Ctrl+S never passed the button and its effect line: a restart with an interruption asks first.
    const beforeShortcut = state => {
        const save = describeFor(state);
        if (!shortcutNeedsConfirmation(save, { status, prefs: prefs.values, view: 'simple' }) || asking.current) {
            return !asking.current;
        }
        return new Promise(resolve => setAsk({ level: save.level, primary: save.primary.id, resolve }));
    };
    const answer = (go, dontAskAgain = false) => {
        const open = asking.current;
        if (!open) {
            return;
        }
        if (go && dontAskAgain) {
            prefs.set('confirmRestart', false);
        }
        setAsk(null);
        open.resolve(go);
    };

    const save = async ({ values, initial: base, mode }) => {
        const requests = cardRequests(card, ctx, values, { base, mode, siteId });
        if (mode === 'queue') {
            queue.enqueue({ card: card.id, requests, values });
            return { message: translate('Ui.saveQueued'), queued: true };
        }
        let result = null;
        for (const request of requests) {
            try {
                result = await api.post(request.endpoint, request.body);
            } catch (error) {
                throw card.id === 'schedules' ? scheduleSaveError(error, values.schedules) : error;
            }
        }
        return result;
    };
    const saved = result => {
        if (result && result.queued) {
            return;
        }
        queue.cancel(card.id);
        // The API names the job a save started ("deploy-12" or the record): the hero shows it at once.
        const named = result && typeof result.job === 'string' && result.job !== '' ? { job: result.job, state: 'queued' } : null;
        const job = result && isObject(result.job) ? result.job : named;
        if (job || (result && result.pending !== undefined)) {
            app.setStatus(prev => ({
                ...(prev || {}),
                ...(job ? { deploy: job } : {}),
                ...(result && result.pending !== undefined ? { pending: result.pending } : {}),
            }));
        }
        app.page.reload();
        app.refreshStatus();
        // The card's feature answer shows its new state (the isolation policy as the helper stored it).
        if (card.needs && app.features && app.features[card.needs]) {
            app.features[card.needs].reload();
        }
    };
    // The client checks of the card (lib/cardChecks.js), as the texts under the fields.
    const validate = values => {
        const found = cardChecks(card.id, values, ctx);
        const messages = {};
        Object.keys(found).forEach(field => {
            const key = CHECK_TEXT[found[field].id];
            if (!key) {
                return;
            }
            // Numbers in the panel's format, names as isolated text (section 11.4).
            const params = {};
            Object.keys(found[field].params || {}).forEach(name => {
                const value = found[field].params[name];
                params[name] = typeof value === 'number' ? number(value) : isolate(String(value));
            });
            messages[field] = translate(key, params);
        });
        return messages;
    };
    // A save that deletes scheduled tasks asks first, with their names (section 8.6): their run record and output go too.
    const beforeDelete = state => {
        const gone = removedTasks(state.values.schedules);
        if (!gone.length) {
            return true;
        }
        if (deletingRef.current) {
            return false;
        }
        return new Promise(resolve => setDeleting({ resolve, names: gone.map(row => text(row.name)) }));
    };
    const answerDelete = go => {
        const open = deletingRef.current;
        if (!open) {
            return;
        }
        setDeleting(null);
        open.resolve(go);
    };
    // The isolation save stops the application and builds it again: it always asks first (section 8.6).
    const beforeSave = card.id === 'schedules' ? beforeDelete : (card.id === 'isolation' ? state => {
        if (rebuilding.current) {
            return false;
        }
        const save = describeFor(state);
        const off = Boolean(initial.enabled) && !state.values.enabled;
        return new Promise(resolve => setRebuild({ resolve, off, line: save.line.id, primary: save.primary.id }));
    } : null);
    const answerRebuild = go => {
        const open = rebuilding.current;
        if (!open) {
            return;
        }
        setRebuild(null);
        open.resolve(go);
    };
    // A card that cannot show a form: read only with its reason (locked), its answer still loading or failed, or the danger zone's actions.
    let readOnly = null;
    let view = null;
    const gap = card.needs ? featureGap(ctx, card.needs) : null;
    if (!cardEditable(card, ctx)) {
        readOnly = { reason: <Translate content={CARD_REASONS[card.lockedReason] || CARD_REASONS.managedByAdmin} />, items: lockedItems(card, ctx) };
        if (card.id === 'schedules' && !gap) {
            // The tasks as text: what runs when, the last and the next run; nothing to change.
            view = <ScheduleList rows={initial.schedules || []} onChange={() => null} answer={ctx.schedules} readOnly />;
        }
    } else if (gap) {
        const reload = () => (app.features && app.features[card.needs] ? app.features[card.needs].reload() : null);
        readOnly = gap.state === 'loading' ? { reason: <Translate content="Common.loading" /> } : {
            reason: <Translate content="State.loadFailed" />,
            actions: (
                <Button className="rw-target" onClick={reload} data-rw-action="retry">
                    <Translate content="Common.retry" />
                </Button>
            ),
        };
    } else if (card.id === 'danger') {
        readOnly = {};
        view = (
            <DangerForm
                ctx={drawerCtx}
                describe={describe}
                domain={domain}
                busy={busy}
                onDone={(kind, result) => {
                    notify.success((result && result.message) || translate(kind === 'remove' ? 'Domain.messages.removed' : 'Domain.messages.saved'));
                    queue.cancel(card.id);
                    drawer.close({ force: true });
                    if (kind === 'remove') {
                        app.setStatus(null);
                    }
                    app.page.reload();
                    app.refreshStatus();
                    app.reloadFeatures();
                }}
            />
        );
    }
    const openAdvanced = () => {
        const target = advancedTarget(card.id, { siteId });
        if (target) {
            setUrl({ ...targetChanges(target, url), card: null }, { history: 'replace', force: true });
        }
    };
    const restart = ask && ask.level === 'build' ? 'Confirm.deploy.title' : 'Confirm.restart.title';
    const rebuildWords = isolationQuestion(rebuild);
    return [
        <CardDrawer
            key="drawer"
            card={{ ...card, Form: formOf(card.id) }}
            ctx={drawerCtx}
            isOpen={isOpen}
            onClose={drawer.close}
            onSave={save}
            onSaved={saved}
            initial={initial}
            changed={changed}
            effect={effect}
            alsoChanges={alsoChanges}
            apply={apply}
            beforeShortcut={beforeShortcut}
            beforeSave={beforeSave}
            validate={validate}
            readOnly={readOnly}
            onOpenAdvanced={openAdvanced}
            draftScope={siteId || ''}
            savedKey={card.id === 'isolation' ? 'Isolation.saved' : 'Domain.messages.saved'}
            pending={pending}
            focusAfterClose={heroAction}
        >
            {view}
        </CardDrawer>,
        <ConfirmAction
            key="restart"
            isOpen={Boolean(ask)}
            title={<Translate content={restart} params={{ domain: isolate(domain) }} />}
            consequences={<Translate content="Confirm.restart.body" />}
            confirmLabel={<Translate content={ask && PRIMARY_TEXT[ask.primary] ? PRIMARY_TEXT[ask.primary] : 'Save.action.restart'} />}
            dontAskAgain
            onConfirm={({ dontAskAgain = false } = {}) => answer(true, dontAskAgain)}
            onClose={() => answer(false)}
        />,
        <ConfirmAction
            key="delete-tasks"
            isOpen={Boolean(deleting)}
            intent="danger"
            title={<Translate content="Confirm.tasksDelete.title" params={{ domain: isolate(domain) }} />}
            target={deleting ? <bdi data-rw-delete-names="">{list(deleting.names)}</bdi> : null}
            consequences={<Translate content="Confirm.tasksDelete.body" />}
            confirmLabel={<Translate content="Confirm.tasksDelete.action" />}
            onConfirm={() => answerDelete(true)}
            onClose={() => answerDelete(false)}
            focusAfterClose={() => document.querySelector('[data-rw-drawer="schedules"] [data-rw-action="save"]')}
        />,
        <ConfirmAction
            key="rebuild"
            isOpen={Boolean(rebuild)}
            title={<Translate content={rebuildWords.title} params={{ domain: isolate(domain) }} />}
            consequences={<Translate content={rebuildWords.body} />}
            confirmLabel={<Translate content={rebuildWords.confirm} />}
            onConfirm={() => answerRebuild(true)}
            onClose={() => answerRebuild(false)}
            focusAfterClose={() => document.querySelector(`[data-rw-drawer="${card.id}"] [data-rw-action="save"]`)}
        />,
    ];
};

CardDrawers.propTypes = {
    app: PropTypes.object.isRequired,
    queue: PropTypes.shape({ enqueue: PropTypes.func.isRequired, cancel: PropTypes.func.isRequired, entryOf: PropTypes.func }).isRequired,
    busy: PropTypes.bool,
    actions: PropTypes.object,
    onAction: PropTypes.func,
};

export default CardDrawers;
