// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Form, Icon, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { saveGate } from '../../lib/actions';
import { cardEditable, featureGap } from '../../lib/cards';
import { cardChecks } from '../../lib/cardChecks';
import { CARD_REASONS } from '../../lib/catalogue';
import { cardSave, formValuesOf } from '../../lib/cardSave';
import { list, number } from '../../lib/fmt';
import { isObject, isolate } from '../../lib/format';
import { usePolling } from '../../lib/hooks';
import { SCHEDULES_POLL_MS, SCHEDULES_POLL_RUNNING_MS } from '../../lib/intervals';
import { useNotify } from '../../lib/useNotify';
import ConfirmAction from '../../ui/ConfirmAction';
import DraftNotice from '../../ui/DraftNotice';
import { isShortcut, nestErrors, useErrorBox } from '../../ui/drawerParts';
import { focusWhenSettled } from '../../ui/focus';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import SaveBar from '../../ui/SaveBar';
import { useUid } from '../../ui/uid';
import { commandDisabledReason } from '../tasks/CommandTask';
import { CHECK_TEXT } from '../texts';
import { FEATURE_FRESH_MS } from '../useAppData';
import CommandRunner from '../views/CommandRunner';
import ScheduleList from '../views/ScheduleList';
import { applyProps, effectOf } from './saveParts';

const ignoreSubmit = () => null;
const ignoreChange = () => null;

/** The client checks of the rows (lib/cardChecks.js) as the texts under their fields: {name: message}. */
const checkTexts = (found, translate) => {
    const messages = {};
    Object.keys(found).forEach(name => {
        const key = CHECK_TEXT[found[name].id];
        if (!key) {
            return;
        }
        const params = {};
        Object.keys(found[name].params || {}).forEach(param => {
            const value = found[name].params[param];
            params[param] = typeof value === 'number' ? number(value) : isolate(String(value));
        });
        messages[name] = translate(key, params);
    });
    return messages;
};

/**
 * The Tasks tab of the Advanced console (docs/UI-REDESIGN.md sections 6.2, 6.3 and 6.4): "Run a
 * command" (CommandRunner, the body of the drawer of simple mode; its heading is the button that
 * opens it, so the scheduled tasks are in the first screen, and `?task=command` opens it with the
 * focus on that heading) above the scheduled tasks (ScheduleList, the body of the card's drawer): one
 * row per task with its schedule as cells, the last and the next run, "Run now" and "View output";
 * "Edit" opens rows in place, several at once, and one save sends every changed, added and removed
 * task in one request.
 *
 * The rows are the page's form (`tasks`, app/console/useTasksForm.js): a change of tab keeps them, and
 * the tab is marked while they hold unsaved changes. Their save bar is ui/SaveBar.js with the effect
 * of the card (nothing restarts), "Discard", and the deployment gate of section 7.7; a save that
 * deletes tasks asks first, with their names (their last run and output go too). Ctrl+S (Cmd+S)
 * saves while the bar shows. The client checks of a row show once its field was changed, all of them
 * after a save was tried; the server's refusals under the fields of their rows. The answer of the
 * tasks is read when the tab opens and polled while it is open (30 s, 3 s while a task runs).
 * `item` of the address opens its row. A user who may not change the tasks sees them read only.
 */
const TasksTab = ({ app, tasks, url, focus = null, onFocused = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const id = useUid('tasks');
    const effectId = useUid('tasks-effect');
    const root = useRef(null);
    const { ctx, describe, status } = app;
    const card = tasks.card;
    const [commandOpen, setCommandOpen] = useState(() => focus === 'command');
    const [deleting, setDeleting] = useState(false);
    const [attempted, setAttempted] = useState(false);
    const config = app.data && isObject(app.data.config) ? app.data.config : {};
    const domain = app.data && isObject(app.data.domain) ? String(app.data.domain.displayName || app.data.domain.name || '') : '';
    const feature = app.features && app.features.schedules ? app.features.schedules : null;
    const gap = app.configured ? featureGap(ctx, 'schedules') : null;
    const running = Boolean(isObject(ctx.schedules) && Array.isArray(ctx.schedules.running) && ctx.schedules.running.some(Boolean));

    // "Run a command" of the address: opened, its heading focused once the page stands still.
    useEffect(() => {
        if (focus !== 'command') {
            return undefined;
        }
        setCommandOpen(true);
        return focusWhenSettled(() => (root.current ? root.current.querySelector('[data-rw-console-part="command"] [data-rw-part-title]') : null), {
            tries: 20,
            onDone: () => {
                if (onFocused) {
                    onFocused();
                }
            },
        });
    }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
    // The tasks when the tab opens (a timer may have run one; not when the page asked a moment ago), and
    // while it is open: fast while one runs.
    useEffect(() => {
        const fresh = feature && typeof feature.recent === 'function' && feature.recent(FEATURE_FRESH_MS);
        if (feature && typeof feature.reload === 'function' && app.configured && !fresh) {
            feature.reload();
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    usePolling(() => (feature ? feature.reload() : null), running ? SCHEDULES_POLL_RUNNING_MS : SCHEDULES_POLL_MS, Boolean(app.configured && !tasks.busy));

    const found = tasks.open ? cardChecks(card.id, tasks.values, ctx) : {};
    const messages = checkTexts(found, translate);
    const shown = {};
    Object.keys(messages).forEach(name => {
        if (attempted || tasks.touched.indexOf(name) !== -1) {
            shown[name] = { check: messages[name] };
        }
    });
    const errors = useErrorBox([tasks.failedAt, attempted], nestErrors({ ...shown, ...tasks.errors }));
    const save = cardSave(card, ctx, tasks.values, { base: tasks.base, describe, status, valid: Object.keys(found).length === 0, busy: tasks.busy });
    const closed = !saveGate(status).open;
    const sent = () => tasks.save().then(result => {
        if (result && result.ok) {
            setAttempted(false);
        }
        return result;
    });
    const send = () => {
        if (tasks.removed.length) {
            setDeleting(true);
            return;
        }
        sent();
    };

    // Ctrl+S (Cmd+S) while the bar shows, outside any dialog; where nothing can be sent the checks show and the reason is said.
    const latest = useRef(null);
    latest.current = { shown: tasks.dirty, canSend: !save.primary.disabled && !closed, send };
    useEffect(() => {
        const onKey = event => {
            const now = latest.current;
            if (!isShortcut(event) || !now.shown) {
                return;
            }
            if (event.target && typeof event.target.closest === 'function' && event.target.closest('[role="dialog"]')) {
                return;
            }
            event.preventDefault();
            if (!now.canSend) {
                setAttempted(true);
                const reason = root.current ? root.current.querySelector('[data-rw-save-bar] .rw-reason') : null;
                if (reason && reason.textContent.trim()) {
                    notify.announce(reason.textContent.trim());
                }
                return;
            }
            now.send();
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    let schedules = null;
    if (gap && gap.state === 'loading') {
        schedules = <p className="rw-secondary" role="status" data-rw-part-loading=""><Translate content="Common.loading" /></p>;
    } else if (gap) {
        schedules = <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} onRetry={() => (feature ? feature.reload() : null)} />;
    } else if (app.configured && !cardEditable(card, ctx)) {
        // The tasks as text: what runs when, the last and the next run; nothing to change.
        schedules = (
            <div className="rw-stack" data-rw-tasks-locked="">
                <p className="rw-secondary"><Translate content={CARD_REASONS[card.lockedReason] || CARD_REASONS.managedByAdmin} /></p>
                <ScheduleList rows={formValuesOf(card, ctx).schedules || []} onChange={ignoreChange} answer={ctx.schedules} readOnly />
            </div>
        );
    } else if (tasks.open) {
        schedules = (
            <div className="rw-stack">
                {tasks.draft.offered ? <DraftNotice onRestore={tasks.draft.restore} onDiscard={tasks.draft.discard} /> : null}
                {tasks.notice ? (
                    <div data-rw-tasks-failed="">
                        <InlineNotice
                            intent="danger"
                            title={tasks.noticeTitle ? <Translate content={tasks.noticeTitle} /> : null}
                            error={tasks.notice.error}
                            details={tasks.notice.text}
                        />
                    </div>
                ) : null}
                <Form
                    values={tasks.values}
                    errors={errors}
                    onFieldChange={tasks.change}
                    onSubmit={ignoreSubmit}
                    submitButton={false}
                    applyButton={false}
                    cancelButton={false}
                    vertical
                    className="rw-console-tasks__form"
                    footerClassName="rw-settings-section__footer"
                >
                    <ScheduleList
                        rows={Array.isArray(tasks.values.schedules) ? tasks.values.schedules : []}
                        errors={errors}
                        onChange={tasks.change}
                        answer={ctx.schedules || null}
                        onAnswer={answer => (feature && typeof feature.setData === 'function' ? feature.setData(answer) : null)}
                        api={app.api}
                        siteId={app.siteId}
                        item={url.item || null}
                    />
                </Form>
            </div>
        );
    }

    return (
        <div className="rw-stack rw-stack--loose rw-console-tasks" ref={root} data-rw-console-tab="tasks">
            {app.configured ? (
                <section className="rw-stack" aria-labelledby={`${id}-command`} data-rw-console-part="command" data-rw-open={commandOpen ? 'true' : 'false'}>
                    <h3 className="rw-console__heading" id={`${id}-command`}>
                        <button
                            type="button"
                            className="rw-console__heading-toggle"
                            aria-expanded={commandOpen ? 'true' : 'false'}
                            aria-controls={commandOpen ? `${id}-command-body` : undefined}
                            onClick={() => setCommandOpen(!commandOpen)}
                            data-rw-part-title=""
                            data-rw-action="toggle-command"
                        >
                            <span><Translate content="Task.command.title" /></span>
                            <Icon name={icon(commandOpen ? 'collapse' : 'expand')} size="16" aria-hidden="true" />
                        </button>
                    </h3>
                    {commandOpen ? (
                        <div className="rw-stack" id={`${id}-command-body`}>
                            <p className="rw-secondary"><Translate content="Domain.project.taskSubtitle" /></p>
                            <CommandRunner api={app.api} siteId={app.siteId} runtime={String(config.runtime || '')} disabledReason={commandDisabledReason(app)} onDone={() => app.refreshStatus()} />
                        </div>
                    ) : null}
                </section>
            ) : null}
            <section className="rw-stack" aria-labelledby={`${id}-schedules`} data-rw-console-part="schedules">
                <h3 className="rw-console__heading" id={`${id}-schedules`} tabIndex={-1} data-rw-part-heading="">
                    <Translate content="Schedules.title" />
                </h3>
                {schedules}
            </section>
            {tasks.open && tasks.dirty ? (
                <SaveBar
                    title={<Translate content="Console.saveBar.unsaved" params={{ sections: list([translate('Schedules.title')]) }} />}
                    label={translate('Schedules.title')}
                    effect={effectOf(save, translate, effectId)}
                    apply={applyProps(save, { closed, describedBy: effectId, onSave: send, onRefused: () => setAttempted(true) })}
                    busy={tasks.busy}
                    onDiscard={() => {
                        tasks.discard();
                        setAttempted(false);
                    }}
                />
            ) : null}
            <ConfirmAction
                isOpen={deleting}
                intent="danger"
                title={<Translate content="Confirm.tasksDelete.title" params={{ domain: isolate(domain) }} />}
                target={deleting ? <bdi data-rw-delete-names="">{list(tasks.removed.map(row => String(row.name || '')))}</bdi> : null}
                consequences={<Translate content="Confirm.tasksDelete.body" />}
                confirmLabel={<Translate content="Confirm.tasksDelete.action" />}
                busy={tasks.busy}
                onConfirm={() => sent().then(() => setDeleting(false))}
                onClose={() => (tasks.busy ? null : setDeleting(false))}
                focusAfterClose={() => (root.current ? root.current.querySelector('[data-rw-save-bar] [data-rw-action="save"]') || root.current.querySelector('[data-rw-console-part="schedules"] [data-rw-part-heading]') : null)}
            />
        </div>
    );
};

TasksTab.propTypes = {
    app: PropTypes.object.isRequired,
    tasks: PropTypes.object.isRequired,
    url: PropTypes.object.isRequired,
    focus: PropTypes.string,
    onFocused: PropTypes.func,
};

export default TasksTab;
