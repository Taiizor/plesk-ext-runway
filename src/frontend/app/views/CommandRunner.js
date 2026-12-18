// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Select, SelectOption, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { duration, number } from '../../lib/fmt';
import { isObject } from '../../lib/format';
import { useLatest } from '../../lib/hooks';
import { GENERIC_COMMANDS, quickCommands } from '../../lib/presets';
import CodeField from '../../ui/CodeField';
import DisabledReason from '../../ui/DisabledReason';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import LogViewer from '../../ui/LogViewer';
import StatusBadge from '../../ui/StatusBadge';
import { useUid } from '../../ui/uid';

/** The time limits of a command, in seconds (the helper allows up to 300). */
export const COMMAND_TIMEOUTS = [30, 60, 120, 300];
export const DEFAULT_TIMEOUT = 60;

const text = value => (value === null || value === undefined ? '' : String(value));

/** What a command's answer says: {ok, exitCode, seconds, timedOut, truncated, output}. */
export const commandResult = answer => {
    const a = isObject(answer) ? answer : {};
    const exitCode = typeof a.exit_code === 'number' ? a.exit_code : null;
    const timedOut = a.timed_out === true;
    return {
        ok: exitCode === 0 && !timedOut,
        exitCode,
        seconds: typeof a.duration_seconds === 'number' ? a.duration_seconds : null,
        timedOut,
        truncated: a.truncated === true,
        output: text(a.output),
    };
};

/** A label and its value (a fact, never one sentence). */
const Fact = ({ label, children }) => (
    <span className="rw-fact">
        <span className="rw-fact__label"><Translate content={label} /></span>
        <span className="rw-fact__value">{children}</span>
    </span>
);

Fact.propTypes = {
    label: PropTypes.string.isRequired,
    children: PropTypes.node,
};

/**
 * "Run a command" (docs/UI-REDESIGN.md sections 3.2 and 6.4), one body for the drawer of simple mode
 * and the Tasks tab of the console: the quick commands of the runtime (lib/presets.js; a runtime
 * without its own gets the generic ones), the command, its time limit and "Run"; then whether it
 * succeeded, its exit code, how long it took and its output (with the notes of a time-out and of a
 * cut output). It runs in the application's folder with its variables and toolchain (POST
 * api/app/task). Enter in the command runs it, like a terminal. `disabledReason`: why it cannot run
 * now (a deployment runs, the domain is suspended), as visible text next to "Run". `onDone` after
 * every run (the page reads the status again).
 */
const CommandRunner = ({ api, siteId, runtime = '', disabledReason = null, onDone = null }) => {
    const translate = useTranslate();
    const id = useUid('command');
    const [command, setCommand] = useState('');
    const [timeout, setTimeoutValue] = useState(DEFAULT_TIMEOUT);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [result, setResult] = useState(null);
    const begin = useLatest();
    const presets = quickCommands(runtime).length ? quickCommands(runtime) : GENERIC_COMMANDS;
    const typed = command.trim();
    let reason = disabledReason;
    if (!reason && !typed) {
        reason = <Translate content="Task.command.enterCommand" />;
    }
    const run = () => {
        if (busy || reason) {
            return;
        }
        const current = begin();
        setBusy(true);
        setError(null);
        api.post('app/task', { site_id: siteId, command: typed, timeout }).then(answer => {
            if (!current()) {
                return;
            }
            setBusy(false);
            setResult(commandResult(answer));
            if (onDone) {
                onDone();
            }
        }, failure => {
            if (!current()) {
                return;
            }
            setBusy(false);
            setError(failure);
        });
    };
    return (
        <div className="rw-stack" data-rw-view="command">
            {error ? <InlineNotice intent="danger" error={error} /> : null}
            {presets.length ? (
                <div className="rw-stack rw-stack--tight" data-rw-quick-commands="">
                    <span className="rw-field__label" id={`${id}-quick`}><Translate content="Domain.project.taskPresets" /></span>
                    <div className="rw-cluster" role="group" aria-labelledby={`${id}-quick`}>
                        {presets.map(preset => (
                            <Button key={preset} ghost className="rw-target rw-command__preset" onClick={() => setCommand(preset)} data-rw-action="quick-command">
                                <bdi className="rw-code" dir="ltr" lang="en" translate="no">{preset}</bdi>
                            </Button>
                        ))}
                    </div>
                </div>
            ) : null}
            <CodeField
                name="command"
                vertical
                value={command}
                onChange={value => setCommand(text(value))}
                placeholder="php artisan migrate --force"
                label={<Translate content="Domain.project.taskCommand" />}
                description={<Translate content="Domain.project.taskCommandHint" />}
                inputProps={{
                    onKeyDown: event => {
                        if (event.key === 'Enter' && !event.isComposing) {
                            event.preventDefault();
                            run();
                        }
                    },
                    'data-rw-field': 'command',
                }}
            />
            <div className="rw-field">
                <span className="rw-field__label" id={`${id}-timeout`}><Translate content="Domain.project.taskTimeout" /></span>
                <Select aria-labelledby={`${id}-timeout`} value={String(timeout)} onChange={value => value && setTimeoutValue(Number(value))} data-rw-field="timeout">
                    {COMMAND_TIMEOUTS.map(seconds => (
                        <SelectOption key={seconds} value={String(seconds)}>{translate('Domain.project.taskTimeoutOption', { seconds: number(seconds) })}</SelectOption>
                    ))}
                </Select>
            </div>
            <div className="rw-cluster">
                <DisabledReason reason={busy ? null : reason} visible>
                    <Button intent="primary" className="rw-target" icon={icon('start')} state={busy ? 'loading' : undefined} onClick={run} data-rw-action="run-command">
                        <Translate content="Domain.project.taskSubmit" />
                    </Button>
                </DisabledReason>
            </div>
            {result ? (
                <section className="rw-stack rw-command__result" aria-labelledby={`${id}-result`} data-rw-command-result={result.ok ? 'ok' : 'failed'}>
                    <h3 className="rw-ops-section__title" id={`${id}-result`}><Translate content="Task.command.output" /></h3>
                    <div className="rw-cluster">
                        <StatusBadge intent={result.ok ? 'success' : 'danger'}>
                            <Translate content={result.ok ? 'Common.job.succeeded' : 'Common.job.failed'} />
                        </StatusBadge>
                        {result.exitCode === null ? null : <Fact label="Task.command.exitCode"><bdi dir="ltr">{number(result.exitCode)}</bdi></Fact>}
                        {result.seconds === null ? null : <Fact label="Card.history.duration">{duration(result.seconds)}</Fact>}
                    </div>
                    {result.timedOut ? <InlineNotice intent="warning"><Translate content="Domain.project.taskTimedOut" /></InlineNotice> : null}
                    {result.truncated ? <p className="rw-secondary"><Translate content="Domain.project.taskTruncated" /></p> : null}
                    <LogViewer text={result.output} height="md" label={<Translate content="Task.command.output" />} empty={<Translate content="Domain.project.taskNoOutput" />} search />
                </section>
            ) : null}
        </div>
    );
};

CommandRunner.propTypes = {
    api: PropTypes.object.isRequired,
    siteId: PropTypes.string.isRequired,
    runtime: PropTypes.string,
    disabledReason: PropTypes.node,
    onDone: PropTypes.func,
};

export default CommandRunner;
