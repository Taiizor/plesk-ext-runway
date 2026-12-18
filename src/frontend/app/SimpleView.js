// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { ACTIONS, deployRunning, restartNeedsConfirmation, taskState, TASKS } from '../lib/actions';
import { cardAction, cardById, cardLayout, cardState, cardSummary } from '../lib/cards';
import { cardFace } from '../lib/catalogue';
import { number } from '../lib/fmt';
import { isObject } from '../lib/format';
import ActionMenu from '../ui/ActionMenu';
import CardGrid from '../ui/CardGrid';
import Checklist from '../ui/Checklist';
import DisabledReason from '../ui/DisabledReason';
import KeyValueList from '../ui/KeyValueList';
import Quantity from '../ui/Quantity';
import TaskCard, { faceProps, textParams } from '../ui/TaskCard';
import { useUid } from '../ui/uid';
import CardFact, { limitValue } from './CardFacts';
import { toolchainLabel } from './labels';
import { QUEUE_FAILED_TEXT } from './saveTexts';
import { CARD_REASON_TEXT, FACT_TEXT, FIELD_TEXT, GROUP_TEXT, NEEDS_TEXT, REASON_TEXT, TASK_CARD_TEXT } from './texts';

/** The task cards of the Tasks group, in their order (section 3.2), and what waits behind "More tasks". */
export const ROW_TASKS = ['deploy', 'logs', 'command', 'rollback', 'usage'];
export const MORE_TASKS = ['fetch', 'sample', 'diagnostics', 'help'];

const taskTitle = id => (TASKS.filter(task => task.id === id)[0] || { title: '' }).title;

/** The hero action behind a task card (Deploy, Restart): the one the action table offers now, with its question. */
const heroAction = (actions, id) => [actions.primary].concat(actions.secondary, actions.more).filter(action => action && action.id === id)[0] || null;

/**
 * The action of the card "Deploy a new version" (section 3.2): the hero's own where the action table
 * offers it (with its question), otherwise a deployment as the card's own action, which also runs
 * without a build command (it restarts then: "Restart" is its label) and in the states whose hero
 * has no such button (a failed or stopped application). Disabled with the reason of the task.
 */
export const deployCardAction = (describe, actions, { prefs = null, busy = false } = {}) => {
    const offered = heroAction(actions, describe.builds ? 'deploy' : 'restart');
    if (offered) {
        return offered;
    }
    let disabled = null;
    if (busy) {
        disabled = 'busy';
    } else if (deployRunning(describe)) {
        disabled = 'deployRunning';
    }
    return {
        id: 'deploy',
        label: describe.builds ? 'deploy' : 'restart',
        ...ACTIONS.deploy,
        params: null,
        disabled,
        confirm: restartNeedsConfirmation({ running: describe.state === 'running', canSwitch: describe.canSwitch, prefs, view: 'simple' }) ? 'restart' : null,
    };
};

/** The words of a card reason that the catalogue does not name (CONSUMER_REASONS of lib/catalogue.js), or null. */
export const reasonText = (state, ctx, translate) => {
    const key = state && state.reason ? CARD_REASON_TEXT[state.reason] : null;
    if (!key) {
        return null;
    }
    const params = isObject(state.params) ? state.params : {};
    if (state.reason === 'toolchainMissing') {
        return <Translate content={key} params={{ toolchain: toolchainLabel(translate, { runtimes: ctx.runtimes, toolchains: ctx.toolchains, runtime: params.runtime, toolchain: params.toolchain }) }} />;
    }
    return <Translate content={key} params={textParams(params)} />;
};

/** The fact of a summary that words the same as the badge of a card reason (left out of the card's lines). */
export const BADGE_FACT = { scheduleFailed: 'failing', processes: 'processesDown', unhealthy: 'health' };

/** The values of the customers' read-only card ("Managed by your administrator") as label and value. */
export const managedItems = facts => facts.map(fact => ({
    key: fact.id,
    label: <Translate content={FIELD_TEXT[fact.id]} />,
    value: fact.id === 'isolation' ? <Translate content={fact.value === 'on' ? FACT_TEXT.on : FACT_TEXT.off} /> : limitValue(fact.value, fact.id),
}));

/**
 * One "Set up" card of the registry with its state, its facts and its button (sections 3.1 and
 * 3.3): the face of lib/catalogue.js, the reasons of app/texts.js, at most two facts of its
 * summary; a card that is not set up shows its benefit line. Customers' "Managed by your
 * administrator" shows its values as text and has no button.
 */
const RegistryCard = ({ card, ctx, saved = null, restart = null, onOpen, onRetry, onCancelSave = null, onAction = null }) => {
    const translate = useTranslate();
    const cancelId = useUid('card-cancel');
    const restartId = useUid('card-restart');
    const titleId = useUid('card-name');
    // A save that waited for a deployment and then failed: the card is in error until it is saved again or discarded.
    const state = saved && saved.state === 'failed' ? { state: 'error', reason: 'saveFailed', params: {}, under: null } : cardState(card, ctx);
    const face = cardFace(state, cardAction(card, ctx), card.title);
    const named = state.reason === 'saveFailed' ? <Translate content={QUEUE_FAILED_TEXT} /> : reasonText(state, ctx, translate);
    const shown = faceProps(face, { reasonText: named });
    const off = state.state === 'notSetUp' || (state.state === 'locked' && state.under === 'notSetUp');
    let lines = [];
    if (card.id !== 'managed' && (off || card.badge === false)) {
        lines = card.benefit ? [<Translate key="benefit" content={card.benefit} />] : [];
    } else if (card.id !== 'managed') {
        // A fact that says again what the badge says is left out: "On", "Failing: 1", the processes
        // that do not run, "Unhealthy".
        lines = cardSummary(card, ctx).filter(fact => !(fact.id === 'on' && state.state === 'on') && BADGE_FACT[state.reason] !== fact.id).slice(0, 2)
            .map((fact, index) => <CardFact key={`${fact.id}-${index}`} fact={fact} ctx={ctx} />);
    }
    const action = face.action ? {
        id: face.action.action,
        label: shown.actionLabel,
        onClick: () => (face.action.id === 'retry' ? onRetry(card) : onOpen(card.id)),
    } : null;
    // Zero-downtime that is on but not switched yet: the restart that makes the switch (section 7.7), the hero's own action with its question.
    const restartNow = card.id === 'zerodowntime' && state.reason === 'notActiveYet' && restart && onAction ? restart : null;
    return (
        <TaskCard
            cardId={card.id}
            title={<Translate content={card.title} />}
            badge={card.badge === false ? null : shown.badge}
            loading={shown.loading}
            locked={card.id === 'managed' ? null : shown.locked}
            intent={card.intent === 'danger' ? 'danger' : null}
            lines={lines}
            action={action}
        >
            {card.id === 'managed' ? <KeyValueList items={managedItems(cardSummary(card, ctx))} /> : null}
            {restartNow || (saved && onCancelSave) ? <span hidden id={titleId}><Translate content={card.title} /></span> : null}
            {restartNow ? (
                <div className="rw-cluster rw-task-card__queued" data-rw-restart-now="">
                    <DisabledReason reason={restartNow.disabled ? <Translate content={REASON_TEXT[restartNow.disabled] || REASON_TEXT.busy} /> : null}>
                        <Button
                            ghost
                            className="rw-target"
                            id={restartId}
                            aria-labelledby={`${restartId} ${titleId}`}
                            onClick={() => onAction(restartNow)}
                            data-rw-action="restart-now"
                        >
                            <Translate content="Save.pending.restartNow" />
                        </Button>
                    </DisabledReason>
                </div>
            ) : null}
            {saved && onCancelSave ? (
                <div className="rw-cluster rw-task-card__queued" data-rw-queued={saved.state}>
                    {saved.state === 'queued' ? <span><Translate content="Ui.saveQueued" /></span> : null}
                    <Button ghost className="rw-target" id={cancelId} aria-labelledby={`${cancelId} ${titleId}`} onClick={() => onCancelSave(card.id)} data-rw-action="cancel-save">
                        <Translate content={saved.state === 'queued' ? 'Common.cancel' : 'Ui.discard'} />
                    </Button>
                </div>
            ) : null}
        </TaskCard>
    );
};

RegistryCard.propTypes = {
    card: PropTypes.object.isRequired,
    ctx: PropTypes.object.isRequired,
    saved: PropTypes.shape({ state: PropTypes.oneOf(['queued', 'failed']) }),
    restart: PropTypes.object,
    onOpen: PropTypes.func.isRequired,
    onRetry: PropTypes.func.isRequired,
    onCancelSave: PropTypes.func,
    onAction: PropTypes.func,
};

/** Why a task cannot start now, as visible words (lib/tasks.js taskState()). */
const taskReason = (id, state) => {
    if (state.available) {
        return null;
    }
    if (state.reason === 'needsCard' && NEEDS_TEXT[id]) {
        return <Translate content={NEEDS_TEXT[id]} />;
    }
    return <Translate content={REASON_TEXT[state.reason] || REASON_TEXT.loading} />;
};

/** The application's own memory for the card "Resource usage" (the same fact the console's processes table shows). */
const memoryOf = status => {
    const service = isObject(status) && isObject(status.service) ? status.service : {};
    const used = typeof service.memory_used_bytes === 'number' ? service.memory_used_bytes : service.memory_bytes;
    return typeof used === 'number' ? used : null;
};

/**
 * The lines of the card "Resource usage" (section 3.2: the card itself shows CPU and memory now):
 * the processor usage of the latest sample of api/app/metrics (`usage`, polled by the page while
 * the application runs) and the memory of the status, each a label and its value (a Quantity: in a
 * right-to-left page the number is not split from its unit), under the titles of the two charts
 * the card opens.
 */
export const usageLines = (status, usage) => {
    const cpu = isObject(usage) && typeof usage.cpu_percent === 'number' ? usage.cpu_percent : null;
    const memory = memoryOf(status);
    return [
        cpu === null ? null : (
            <span key="cpu" className="rw-fact" data-rw-fact="cpu">
                <span className="rw-fact__label"><Translate content="Domain.metricsCpu" /></span>
                <span className="rw-fact__value"><Quantity value={cpu} unit="percent" /></span>
            </span>
        ),
        memory === null ? null : (
            <span key="memory" className="rw-fact" data-rw-fact="memory">
                <span className="rw-fact__label"><Translate content="Domain.metricsMemory" /></span>
                <span className="rw-fact__value"><Quantity value={memory} unit="bytes" /></span>
            </span>
        ),
    ].filter(Boolean);
};

/**
 * The Tasks group (sections 2.4 and 3.2): Deploy a new version, View logs, Run a command, Roll back
 * (while releases are on) and Resource usage as cards; Download a binary, the sample, diagnostics,
 * the help (and Roll back while releases are off, with what it needs) behind "More tasks". Deploy
 * is the hero's action with its question; the others open where taskTarget() puts them.
 */
const TasksGroup = ({ describe, ctx, actions, status, usage = null, prefs = null, busy = false, onAction, onTask, onCard }) => {
    const states = {};
    ROW_TASKS.concat(MORE_TASKS).forEach(id => {
        states[id] = taskState(id, describe, ctx);
    });
    const cards = ROW_TASKS.filter(id => states[id].place === 'row').map(id => {
        const state = states[id];
        if (id === 'deploy') {
            const action = deployCardAction(describe, actions, { prefs, busy });
            let reason = null;
            if (!state.available) {
                reason = taskReason(id, state);
            } else if (action.disabled) {
                reason = <Translate content={REASON_TEXT[action.disabled] || REASON_TEXT.busy} />;
            }
            return (
                <TaskCard
                    key={id}
                    cardId={`task-${id}`}
                    title={<Translate content={taskTitle(id)} />}
                    action={{ id: `task-${id}`, label: <Translate content={describe.builds ? 'Domain.actions.deploy' : 'Domain.actions.restart'} />, onClick: () => onAction(action), disabledReason: reason }}
                />
            );
        }
        const texts = TASK_CARD_TEXT[id];
        let lines = texts.line ? [<Translate key="line" content={texts.line} />] : [];
        if (id === 'usage') {
            lines = usageLines(status, usage);
        }
        return (
            <TaskCard
                key={id}
                cardId={`task-${id}`}
                title={<Translate content={taskTitle(id)} />}
                lines={lines}
                action={{ id: `task-${id}`, label: <Translate content={texts.button} />, onClick: () => onTask(id), disabledReason: taskReason(id, state) }}
            />
        );
    });
    const moreIds = MORE_TASKS.concat(ROW_TASKS.filter(id => states[id].place === 'more'));
    const more = moreIds.map(id => {
        const state = states[id];
        if (state.reason === 'needsCard' && state.needs) {
            // Not set up yet: the item says what it needs and opens that card.
            return {
                key: `task-${id}`,
                label: (
                    <span className="rw-menu-item__stack">
                        <span className="rw-menu-item__label"><Translate content={taskTitle(id)} /></span>
                        <span className="rw-secondary rw-menu-item__reason">{taskReason(id, state)}</span>
                    </span>
                ),
                onClick: () => onCard(state.needs),
            };
        }
        return { key: `task-${id}`, label: <Translate content={taskTitle(id)} />, onClick: () => onTask(id), disabledReason: taskReason(id, state) };
    });
    return (
        <CardGrid
            id="tasks"
            title={<Translate content={GROUP_TEXT.tasks} />}
            more={<ActionMenu actions={more} label={<Translate content="App.tasks.more" />} action="more-tasks" />}
        >
            {cards}
        </CardGrid>
    );
};

TasksGroup.propTypes = {
    describe: PropTypes.object.isRequired,
    ctx: PropTypes.object.isRequired,
    actions: PropTypes.object.isRequired,
    status: PropTypes.object,
    usage: PropTypes.object,
    prefs: PropTypes.object,
    busy: PropTypes.bool,
    onAction: PropTypes.func.isRequired,
    onTask: PropTypes.func.isRequired,
    onCard: PropTypes.func.isRequired,
};

/**
 * The simple mode of the application page below its hero (docs/UI-REDESIGN.md sections 2.4 and
 * 5.1): the pending changes, the recommended next steps, the tasks, "Your application" (the four
 * essential cards), "Features" (the optional cards that are on or need attention; the others behind
 * "Show all features (N)"), the administrator's cards (customers: the one read-only card) and the
 * danger zone. Every card and its state come from the registry of lib/cards.js. A domain without an
 * application has the hero only (the wizard of WP4.1 comes here).
 */
const SimpleView = ({
    describe, ctx, actions, status = null, usage = null, prefs = null, busy = false, checklist = null, checklistShown = false, pending = null, hero, actionBar = null,
    saves = null, onAction, onTask, onCard, onRetryCard, onHideChecklist,
}) => {
    const [allFeatures, setAllFeatures] = useState(false);
    const configured = describe.state !== 'notConfigured';
    const layout = configured ? cardLayout(ctx) : null;
    const registryCard = card => (
        <RegistryCard
            key={card.id}
            card={card}
            ctx={ctx}
            saved={saves ? saves.entryOf(card.id) : null}
            restart={card.id === 'zerodowntime' ? heroAction(actions, 'restart') : null}
            onOpen={onCard}
            onRetry={onRetryCard}
            onCancelSave={saves ? saves.cancel : null}
            onAction={onAction}
        />
    );
    const grid = (id, title, cards) => (cards.length ? (
        <CardGrid id={id} title={title}>
            {cards.map(registryCard)}
        </CardGrid>
    ) : null);
    const features = layout ? layout.features.concat(allFeatures ? layout.hidden : []) : [];
    const items = checklist ? checklist.items.map(item => ({
        ...item,
        title: <Translate content={item.card ? cardById(item.card).title : 'App.checklist.running'} />,
    })) : [];
    return (
        <div className="rw-app-simple" data-rw-view="simple">
            {hero}
            {pending}
            {configured && checklist && checklistShown && items.length > 1 ? (
                <Checklist items={items} done={checklist.done} total={checklist.total} complete={checklist.complete} onSetUp={onCard} onHide={onHideChecklist} />
            ) : null}
            {configured ? <TasksGroup describe={describe} ctx={ctx} actions={actions} status={status} usage={usage} prefs={prefs} busy={busy} onAction={onAction} onTask={onTask} onCard={onCard} /> : null}
            {layout ? grid('essentials', <Translate content={GROUP_TEXT.essentials} />, layout.essentials) : null}
            {layout && (features.length || layout.hidden.length) ? (
                <CardGrid
                    id="features"
                    title={<Translate content={GROUP_TEXT.features} />}
                    more={layout.hidden.length ? (
                        <Button
                            ghost
                            className="rw-target"
                            aria-expanded={allFeatures ? 'true' : 'false'}
                            onClick={() => setAllFeatures(!allFeatures)}
                            data-rw-action="show-all-features"
                        >
                            {allFeatures
                                ? <Translate content="Ui.showLess" />
                                : <Translate content="App.features.showAll" params={{ count: number(layout.hidden.length) }} />}
                        </Button>
                    ) : null}
                >
                    {features.map(registryCard)}
                </CardGrid>
            ) : null}
            {layout ? grid('admin', ctx.isAdmin ? <Translate content={GROUP_TEXT.admin} /> : null, layout.admin) : null}
            {layout ? grid('danger', <Translate content={GROUP_TEXT.danger} />, layout.danger) : null}
            {actionBar}
        </div>
    );
};

SimpleView.propTypes = {
    describe: PropTypes.object.isRequired,
    ctx: PropTypes.object.isRequired,
    actions: PropTypes.object.isRequired,
    status: PropTypes.object,
    usage: PropTypes.object,
    prefs: PropTypes.object,
    busy: PropTypes.bool,
    checklist: PropTypes.object,
    checklistShown: PropTypes.bool,
    pending: PropTypes.node,
    hero: PropTypes.node.isRequired,
    actionBar: PropTypes.node,
    saves: PropTypes.shape({ entryOf: PropTypes.func.isRequired, cancel: PropTypes.func.isRequired }),
    onAction: PropTypes.func.isRequired,
    onTask: PropTypes.func.isRequired,
    onCard: PropTypes.func.isRequired,
    onRetryCard: PropTypes.func.isRequired,
    onHideChecklist: PropTypes.func.isRequired,
};

export default SimpleView;
