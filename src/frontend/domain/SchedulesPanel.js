// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import {
    Alert, Button, Form, FormFieldCheckbox, FormFieldSelect, FormFieldText, Panel, Paragraph, Section, SelectOption, Status, Text,
    Translate, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { formatTime, isolate } from '../lib/format';
import { useApiData, useLatest, usePolling } from '../lib/hooks';
import {
    CUSTOM, MAX_SCHEDULES, SCHEDULE_PRESETS, changeTaskField, newTask, runSummary, scheduleErrors, scheduleValues, schedulesBody,
} from '../lib/schedules';
import ErrorAlert from '../components/ErrorAlert';
import LogOutput from '../components/LogOutput';

// i18n-keys: Schedules.title Schedules.intro Schedules.empty Schedules.add Schedules.remove Schedules.task Schedules.name Schedules.schedule Schedules.expression Schedules.expressionHint Schedules.command Schedules.commandHint Schedules.timeout Schedules.timeoutHint Schedules.enabled Schedules.saved Schedules.runNow Schedules.started Schedules.viewOutput Schedules.running Schedules.lastRun Schedules.nextRun Schedules.notRun Schedules.exitCode Schedules.timedOut Schedules.startFailed Schedules.skipped Schedules.manual Schedules.noOutput Schedules.truncated Schedules.limit
// i18n-keys: Schedules.presets.every5 Schedules.presets.hourly Schedules.presets.daily Schedules.presets.weekly Schedules.presets.custom
// i18n-keys: Schedules.skip.disabled Schedules.skip.suspended Schedules.skip.stopped Schedules.skip.deployment
const tr = (key, params) => <Translate content={`Schedules.${key}`} params={params} />;
const monoStyle = { fontFamily: 'Menlo, Consolas, "Liberation Mono", monospace', fontSize: '12px' };
const codeInput = { dir: 'ltr', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none', style: monoStyle };
const numberInput = { dir: 'ltr', spellCheck: false, inputMode: 'numeric' };
const rowStyle = { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', margin: '8px 0' };

/**
 * Scheduled tasks of an application: commands that systemd timers run with the application's
 * environment, toolchain and isolation (helper "schedules"). Saved separately from the
 * application settings; saving never restarts the application.
 */
const SchedulesPanel = ({ api, siteId }) => {
    const translate = useTranslate();
    const status = useApiData(() => api.get('app/schedules', { site_id: siteId }), [api, siteId]);
    const [edited, setEdited] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(null);
    const [notice, setNotice] = useState(null);
    const [output, setOutput] = useState(null);
    const begin = useLatest();
    const data = status.data;
    const saved = data && Array.isArray(data.schedules) ? data.schedules : [];
    const values = data ? (edited || scheduleValues(saved)) : null;
    const canEdit = Boolean(data && data.canEdit);
    const limit = data && Number.isInteger(data.limit) ? data.limit : MAX_SCHEDULES;
    const running = Boolean(data && Array.isArray(data.running) && data.running.some(Boolean));
    // Fast while a task runs (its record appears when it ends), slow otherwise (timer runs).
    usePolling(() => status.reload(), running ? 3000 : 30000, Boolean(saved.length && !busy));

    const post = async (action, body, done) => {
        const current = begin();
        setBusy(action);
        if (action !== 'output') {
            // Viewing an output keeps the messages (and field errors) of the last save or run.
            setError(null);
            setNotice(null);
        }
        try {
            const result = await api.post('app/schedules', { site_id: siteId, action, ...body });
            if (!current()) {
                return;
            }
            if (result && Array.isArray(result.schedules)) {
                status.setData(result);
            }
            if (done) {
                done(result);
            }
        } catch (err) {
            if (current()) {
                setError(err);
            }
        } finally {
            if (current()) {
                setBusy(null);
            }
        }
    };

    const errors = scheduleErrors(error && error.fieldErrors, values);
    const generalError = error && !error.fieldErrors ? error : null;
    const tasks = values ? values.tasks : [];

    const removeTask = index => setEdited({ ...values, tasks: tasks.filter((_task, position) => position !== index) });

    const renderRun = task => {
        const position = saved.findIndex(item => item.id === task.id);
        if (position < 0) {
            return null;
        }
        const run = data.runs && data.runs[position];
        const isRunning = Boolean(data.running && data.running[position]);
        const next = data.next && data.next[position];
        const summary = runSummary(run);
        const showing = output && output.id === task.id;
        return (
            <div>
                <div style={rowStyle}>
                    {isRunning && <Status intent="info" progress>{tr('running')}</Status>}
                    {summary ? (
                        <span>
                            <Text intent="muted">{tr('lastRun')}: </Text>
                            <Text>{formatTime(run.started_at)}</Text>{' '}
                            <Status intent={summary.intent}>{tr(summary.key, summary.params)}</Status>
                            {summary.reason && <Text intent="muted"> {tr(summary.reason)}</Text>}
                            {summary.message && <Text intent="muted"> {summary.message}</Text>}
                            {run.trigger === 'manual' && run.actor && (
                                <Text intent="muted" fontSize="sm"> ({tr('manual', { actor: isolate(run.actor) })})</Text>
                            )}
                        </span>
                    ) : (!isRunning && <Text intent="muted">{tr('notRun')}</Text>)}
                    {next && (
                        <span>
                            <Text intent="muted">{tr('nextRun')}: </Text>
                            <Text>{formatTime(next)}</Text>
                        </span>
                    )}
                </div>
                <div style={rowStyle}>
                    {canEdit && (
                        <Button
                            size="small"
                            icon="start"
                            disabled={Boolean(busy) || isRunning}
                            state={busy === `run-${task.id}` ? 'loading' : undefined}
                            onClick={() => post('run', { index: position, id: task.id }, () => {
                                setNotice(translate('Schedules.started'));
                                setOutput(null);
                            })}
                        >
                            {tr('runNow')}
                        </Button>
                    )}
                    <Button
                        size="small"
                        ghost
                        disabled={Boolean(busy) || !run || Boolean(run.skipped)}
                        state={busy === 'output' && showing ? 'loading' : undefined}
                        onClick={() => {
                            if (showing) {
                                setOutput(null);
                                return;
                            }
                            setOutput({ id: task.id, text: null });
                            post('output', { index: position, id: task.id }, result => setOutput({
                                id: task.id, text: result && typeof result.output === 'string' ? result.output : '',
                            }));
                        }}
                    >
                        {tr('viewOutput')}
                    </Button>
                </div>
                {showing && output.text !== null && (
                    <div style={{ marginBottom: '8px' }}>
                        {run && run.truncated && (
                            <Paragraph><Text intent="muted" fontSize="sm">{tr('truncated')}</Text></Paragraph>
                        )}
                        <LogOutput text={output.text} empty={tr('noOutput')} />
                    </div>
                )}
            </div>
        );
    };

    return (
        <Panel title={tr('title')}>
            <Paragraph>{tr('intro')}</Paragraph>
            <ErrorAlert error={generalError || status.error} />
            {error && error.fieldErrors && (
                <Alert intent="danger">
                    <Translate content="Common.fixErrors" />
                    {errors.other.map(message => <div key={message}>{message}</div>)}
                </Alert>
            )}
            {notice && <Alert intent="success">{notice}</Alert>}
            {values && (
                <Form
                    values={values}
                    errors={errors.form}
                    state={busy === 'save' ? 'submit' : undefined}
                    onFieldChange={(name, value) => setEdited(changeTaskField(values, name, value))}
                    onSubmit={() => post('save', { schedules: schedulesBody(values) }, () => {
                        setEdited(null);
                        setNotice(translate('Schedules.saved'));
                    })}
                    submitButton={canEdit ? { children: <Translate content="Common.save" />, disabled: Boolean(busy) || !edited } : false}
                    applyButton={false}
                    cancelButton={canEdit && edited ? {
                        children: <Translate content="Common.cancel" />,
                        onClick: () => {
                            setEdited(null);
                            setError(null);
                        },
                    } : false}
                >
                    {!tasks.length && <Paragraph><Text intent="muted">{tr('empty')}</Text></Paragraph>}
                    {tasks.map((task, index) => {
                        const prefix = `tasks[${index}]`;
                        return (
                            <Section key={task.id || `new-${index}`} title={task.name || translate('Schedules.task', { number: String(index + 1) })}>
                                <FormFieldText name={`${prefix}[name]`} label={tr('name')} size="md" required />
                                <FormFieldSelect name={`${prefix}[preset]`} label={tr('schedule')} size="md">
                                    {SCHEDULE_PRESETS.map(preset => (
                                        <SelectOption key={preset.value} value={preset.value}>{translate(`Schedules.presets.${preset.key}`)}</SelectOption>
                                    ))}
                                    <SelectOption value={CUSTOM}>{translate('Schedules.presets.custom')}</SelectOption>
                                </FormFieldSelect>
                                {task.preset === CUSTOM && (
                                    <FormFieldText
                                        name={`${prefix}[schedule]`}
                                        label={tr('expression')}
                                        description={tr('expressionHint')}
                                        size="md"
                                        placeholder="*-*-* 03:30"
                                        inputProps={codeInput}
                                        required
                                    />
                                )}
                                <FormFieldText
                                    name={`${prefix}[command]`}
                                    label={tr('command')}
                                    description={tr('commandHint')}
                                    size="fill"
                                    placeholder="date >> tmp/schedule.log"
                                    inputProps={codeInput}
                                    required
                                />
                                <FormFieldText
                                    name={`${prefix}[timeout]`}
                                    label={tr('timeout')}
                                    description={tr('timeoutHint')}
                                    size="sm"
                                    inputProps={numberInput}
                                />
                                <FormFieldCheckbox name={`${prefix}[enabled]`} label={tr('enabled')} />
                                {renderRun(task)}
                                {canEdit && (
                                    <Button ghost intent="danger" size="small" icon="recycle" disabled={Boolean(busy)} onClick={() => removeTask(index)}>
                                        {tr('remove')}
                                    </Button>
                                )}
                            </Section>
                        );
                    })}
                    {canEdit && (
                        <div style={rowStyle}>
                            <Button
                                icon="plus"
                                disabled={Boolean(busy) || tasks.length >= limit}
                                onClick={() => setEdited({ ...values, tasks: [...tasks, newTask()] })}
                            >
                                {tr('add')}
                            </Button>
                            {tasks.length >= limit && <Text intent="muted" fontSize="sm">{tr('limit', { max: String(limit) })}</Text>}
                        </div>
                    )}
                </Form>
            )}
        </Panel>
    );
};

SchedulesPanel.propTypes = {
    api: PropTypes.object.isRequired,
    siteId: PropTypes.string.isRequired,
};

export default SchedulesPanel;
