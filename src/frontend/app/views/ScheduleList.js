// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, FormFieldText, Switch, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number } from '../../lib/fmt';
import { isObject } from '../../lib/format';
import { MAX_SCHEDULES, newScheduleRow, scheduleList, TASK_LIMITS } from '../../lib/schedules';
import { useNotify } from '../../lib/useNotify';
import CodeField from '../../ui/CodeField';
import DisabledReason from '../../ui/DisabledReason';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import LogViewer from '../../ui/LogViewer';
import NumberField from '../../ui/NumberField';
import ScheduleBuilder from '../../ui/ScheduleBuilder';
import StatusBadge from '../../ui/StatusBadge';
import Time from '../../ui/Time';
import { useUid } from '../../ui/uid';
import { Fact, LastRun, ScheduleCells } from './scheduleParts';

const text = value => (value === null || value === undefined ? '' : String(value));
/** The first message of a field's errors (the library Form's shape: {e0: "..."}). */
const messageOf = errors => (isObject(errors) ? Object.keys(errors).map(key => errors[key]).filter(item => typeof item === 'string')[0] || null : null);
/** Whether a row holds changes of its stored task that are not saved (what a save would send differs). */
const changedRow = (row, task) => JSON.stringify(scheduleList([row])) !== JSON.stringify(scheduleList([task]));

/**
 * The scheduled tasks of an application (docs/UI-REDESIGN.md sections 3.3, 6.2 and 8.6), one body
 * for the drawer of the card "Scheduled tasks" and the Tasks tab of the console. One row per task:
 * its name, the schedule as cells, the last run and the next run ("Your time"), whether it is on
 * (a switch), and the visible buttons "Run now" and "View output", which act at once ("Run now"
 * runs the stored task: it waits, with its reason, while the row holds unsaved changes). "Edit" opens
 * the row in place (the name, the schedule builder, the command, the time limit); several rows can
 * be open and changed, and the host saves them all with one request. "Remove" marks a stored row
 * ("Will be deleted when you save." with "Undo"); the host asks before that save, which deletes
 * the run record and the output with the task. A new row that was never saved goes at once.
 *
 * The rows are the form's `schedules` (lib/schedules.js scheduleRows()): the fields of a row are
 * named "schedules[<row>][<field>]" for the host's library Form, which also shows their errors;
 * `onChange(name, value)` changes a field or the whole list. `answer` is api/app/schedules (the
 * runs, the next runs, whether a task runs, the limit), `onAnswer` takes a new one (after "Run
 * now"). `item`: the id of a task whose row opens (the `item` of an address).
 */
const ScheduleList = ({ rows, errors = {}, onChange, answer = null, onAnswer = null, api = null, siteId = null, readOnly = false, item = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const id = useUid('schedules');
    const host = useRef(null);
    const focusNext = useRef(null);
    const [open, setOpen] = useState(() => new Set(item ? [`task-${item}`] : []));
    const [outputs, setOutputs] = useState({});
    const [busy, setBusy] = useState(null);
    const [failure, setFailure] = useState(null);
    const data = isObject(answer) ? answer : {};
    const stored = Array.isArray(data.schedules) ? data.schedules : [];
    const limit = Number.isInteger(data.limit) ? data.limit : MAX_SCHEDULES;
    const list = Array.isArray(rows) ? rows : [];
    const kept = list.filter(row => !row.removed).length;
    const full = kept >= limit;
    const rowErrors = isObject(errors) && isObject(errors.schedules) ? errors.schedules : {};
    const listMessages = Object.keys(rowErrors).filter(key => !/^\d+$/.test(key)).map(key => rowErrors[key]).filter(item => typeof item === 'string');

    useEffect(() => {
        const wanted = focusNext.current;
        if (!wanted || !host.current) {
            return;
        }
        focusNext.current = null;
        const target = host.current.querySelector(wanted);
        if (target && typeof target.focus === 'function') {
            target.focus();
        }
    });

    const toggle = key => setOpen(prev => {
        const next = new Set(prev);
        if (next.has(key)) {
            next.delete(key);
        } else {
            next.add(key);
        }
        return next;
    });
    const setRows = next => onChange('schedules', next);
    const add = () => {
        if (readOnly || full) {
            return;
        }
        const row = newScheduleRow();
        setOpen(prev => new Set(prev).add(row.key));
        focusNext.current = `[name="schedules[${list.length}][name]"]`;
        setRows(list.concat(row));
    };
    const remove = index => {
        const row = list[index];
        if (readOnly || !row) {
            return;
        }
        if (!Number.isInteger(row.id)) {
            // Never saved: nothing to delete on the server, the row goes.
            const next = list.filter((_item, position) => position !== index);
            focusNext.current = next[index] ? `[data-rw-row="${next[index].key}"] [data-rw-action="edit-task"]` : '[data-rw-action="add-task"]';
            setRows(next);
            return;
        }
        focusNext.current = `[data-rw-row="${row.key}"] [data-rw-action="undo-remove"]`;
        onChange(`schedules[${index}][removed]`, true);
    };
    const undo = index => {
        focusNext.current = `[data-rw-row="${list[index].key}"] [data-rw-action="edit-task"]`;
        onChange(`schedules[${index}][removed]`, false);
    };
    // Run now and the output name the stored task by its place in the stored list and its id.
    const position = row => stored.findIndex(task => isObject(task) && task.id === row.id);
    const request = (action, row) => api.post('app/schedules', { site_id: siteId, action, index: position(row), id: row.id });
    const runNow = row => {
        setBusy(`run-${row.key}`);
        setFailure(null);
        request('run', row).then(result => {
            setBusy(null);
            if (onAnswer && isObject(result) && Array.isArray(result.schedules)) {
                onAnswer(result);
            }
            notify.success(translate('Schedules.started'));
        }, error => {
            setBusy(null);
            setFailure(error);
        });
    };
    const showOutput = row => {
        if (outputs[row.key]) {
            setOutputs(prev => ({ ...prev, [row.key]: null }));
            return;
        }
        setOutputs(prev => ({ ...prev, [row.key]: { state: 'loading' } }));
        request('output', row).then(result => {
            setOutputs(prev => ({ ...prev, [row.key]: { state: 'ready', text: text(isObject(result) ? result.output : ''), run: isObject(result) ? result.run : null } }));
        }, error => setOutputs(prev => ({ ...prev, [row.key]: { state: 'error', error } })));
    };

    const renderRow = (row, index) => {
        const rowId = `${id}-${row.key}`;
        const titleId = `${rowId}-title`;
        const at = position(row);
        const storedRow = Number.isInteger(row.id) && at !== -1;
        const run = storedRow && Array.isArray(data.runs) ? data.runs[at] : null;
        const running = storedRow && Array.isArray(data.running) && Boolean(data.running[at]);
        const next = storedRow && Array.isArray(data.next) ? data.next[at] : null;
        const unsaved = storedRow && changedRow(row, stored[at]);
        let runReason = null;
        if (running) {
            runReason = <Translate content="Schedules.running" />;
        } else if (unsaved) {
            runReason = <Translate content="Card.schedules.runSaved" />;
        }
        const mine = isObject(rowErrors[index]) ? rowErrors[index] : {};
        const hasErrors = Object.keys(mine).length > 0;
        const isOpen = !row.removed && (open.has(row.key) || hasErrors);
        const output = outputs[row.key];
        const named = button => `${rowId}-${button} ${titleId}`;
        const title = row.name ? <bdi>{row.name}</bdi> : <Translate content="Schedules.task" params={{ number: number(index + 1) }} />;
        if (row.removed) {
            return (
                <li key={row.key} className="rw-ops-row rw-schedule rw-schedule--removed" data-rw-row={row.key} data-rw-removed="true">
                    <div className="rw-ops-row__head">
                        <span className="rw-ops-row__title" id={titleId}><del>{title}</del></span>
                    </div>
                    <div className="rw-cluster">
                        <span className="rw-reason" data-rw-removed-note=""><Translate content="Card.schedules.deleted" /></span>
                        <Button ghost className="rw-target" id={`${rowId}-undo`} aria-labelledby={named('undo')} onClick={() => undo(index)} disabled={readOnly} data-rw-action="undo-remove">
                            <Translate content="Ui.undo" />
                        </Button>
                    </div>
                </li>
            );
        }
        return (
            <li key={row.key} className="rw-ops-row rw-schedule" data-rw-row={row.key} data-rw-task-id={row.id === null ? '' : String(row.id)}>
                <div className="rw-schedule__head">
                    <span className="rw-schedule__name">
                        <span className="rw-ops-row__title" id={titleId}>{title}</span>
                        {running ? <StatusBadge intent="info" progress><Translate content="Schedules.running" /></StatusBadge> : null}
                        {row.added ? <span className="rw-secondary"><Translate content="Ui.unsaved" /></span> : null}
                    </span>
                    <div className="rw-cluster rw-schedule__actions">
                        <span className="rw-schedule__switch">
                            <Switch checked={row.enabled !== false} disabled={readOnly} onChange={value => onChange(`schedules[${index}][enabled]`, Boolean(value))} data-rw-action="toggle-task">
                                <Translate content="Schedules.enabled" />
                                <span className="rw-visually-hidden"> {title}</span>
                            </Switch>
                        </span>
                        {storedRow && !readOnly ? (
                            <DisabledReason reason={runReason}>
                                <Button ghost className="rw-target" id={`${rowId}-run`} aria-labelledby={named('run')} icon={icon('start')} state={busy === `run-${row.key}` ? 'loading' : undefined}
                                    onClick={() => runNow(row)} data-rw-action="run-task">
                                    <Translate content="Schedules.runNow" />
                                </Button>
                            </DisabledReason>
                        ) : null}
                        {storedRow && run && !run.skipped && api && !readOnly ? (
                            <Button ghost className="rw-target" id={`${rowId}-output`} aria-labelledby={named('output')} aria-expanded={output ? 'true' : 'false'}
                                onClick={() => showOutput(row)} data-rw-action="task-output">
                                <Translate content="Schedules.viewOutput" />
                            </Button>
                        ) : null}
                        {readOnly ? null : (
                            <Button ghost className="rw-target" id={`${rowId}-edit`} aria-labelledby={named('edit')} icon={icon('edit')} aria-expanded={isOpen ? 'true' : 'false'}
                                onClick={() => toggle(row.key)} data-rw-action="edit-task">
                                <Translate content="Ui.edit" />
                            </Button>
                        )}
                        {readOnly ? null : (
                            <Button ghost intent="danger" className="rw-target" id={`${rowId}-remove`} aria-labelledby={named('remove')} icon={icon('remove')}
                                onClick={() => remove(index)} data-rw-action="remove-task">
                                <Translate content="Schedules.remove" />
                            </Button>
                        )}
                    </div>
                </div>
                <div className="rw-ops-row__facts rw-schedule__facts">
                    <ScheduleCells expression={row.schedule} />
                    {storedRow ? <LastRun run={run} /> : null}
                    {storedRow && row.enabled && next ? <Fact label="Schedules.nextRun"><Time value={next} zoneLabel={<Translate content="Ui.yourTime" />} /></Fact> : null}
                </div>
                {isOpen ? (
                    <fieldset className="rw-stack rw-schedule__form" aria-labelledby={titleId} data-rw-task-form={row.key}>
                        <FormFieldText name={`schedules[${index}][name]`} label={<Translate content="Schedules.name" />} size="fill" required vertical />
                        <ScheduleBuilder
                            expression={row.schedule}
                            frequency={row.frequency || null}
                            disabled={readOnly}
                            error={messageOf(mine.schedule)}
                            onChange={({ expression, frequency }) => onChange(`schedules[${index}]`, { ...row, schedule: expression, frequency })}
                        />
                        <CodeField
                            name={`schedules[${index}][command]`}
                            label={<Translate content="Schedules.command" />}
                            description={<Translate content="Schedules.commandHint" />}
                            placeholder="php artisan schedule:cleanup"
                            required
                            vertical
                        />
                        <NumberField
                            name={`schedules[${index}][timeout]`}
                            label={<Translate content="Schedules.timeout" />}
                            min={TASK_LIMITS.timeoutMin}
                            max={TASK_LIMITS.timeoutMax}
                            vertical
                        />
                    </fieldset>
                ) : null}
                {output ? (
                    <div className="rw-stack rw-ops-row__detail" data-rw-task-output={row.key}>
                        {output.state === 'loading' ? <p className="rw-secondary" role="status"><Translate content="Common.loading" /></p> : null}
                        {output.state === 'error' ? <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} error={output.error} onRetry={() => {
                            setOutputs(prev => ({ ...prev, [row.key]: null }));
                            showOutput(row);
                        }} /> : null}
                        {output.state === 'ready' && output.run && output.run.truncated ? <p className="rw-secondary"><Translate content="Schedules.truncated" /></p> : null}
                        {output.state === 'ready' ? (
                            <LogViewer text={output.text} height="md" label={<Translate content="Schedules.viewOutput" />} empty={<Translate content="Schedules.noOutput" />} />
                        ) : null}
                    </div>
                ) : null}
            </li>
        );
    };

    return (
        <div className="rw-stack" ref={host} data-rw-view="schedules">
            <p className="rw-secondary rw-schedules-note" data-rw-zone-note=""><Translate content="Card.schedules.zoneNote" /></p>
            {failure ? <InlineNotice intent="danger" error={failure} onClose={() => setFailure(null)} /> : null}
            {list.length ? (
                <ul className="rw-ops-list rw-schedules" role="list" aria-labelledby={`${id}-title`}>
                    {list.map(renderRow)}
                </ul>
            ) : <p className="rw-secondary" data-rw-empty="schedules"><Translate content="Schedules.empty" /></p>}
            <span hidden id={`${id}-title`}><Translate content="Schedules.title" /></span>
            {listMessages.length ? (
                <div className="rw-choices__error" role="alert" data-rw-list-error="">
                    {listMessages.map((message, index) => <div key={index}>{message}</div>)}
                </div>
            ) : null}
            {readOnly ? null : (
                <div className="rw-cluster">
                    <DisabledReason reason={full ? <Translate content="Schedules.limit" params={{ max: number(limit) }} /> : null} visible>
                        <Button className="rw-target" icon={icon('add')} onClick={add} data-rw-action="add-task">
                            <Translate content="Schedules.add" />
                        </Button>
                    </DisabledReason>
                </div>
            )}
        </div>
    );
};

ScheduleList.propTypes = {
    rows: PropTypes.array.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    answer: PropTypes.object,
    onAnswer: PropTypes.func,
    api: PropTypes.object,
    siteId: PropTypes.string,
    readOnly: PropTypes.bool,
    item: PropTypes.string,
};

export default ScheduleList;
