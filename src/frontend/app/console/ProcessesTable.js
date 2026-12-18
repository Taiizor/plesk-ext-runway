// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, List, Translate } from '@plesk/plesk-ext-sdk';
import { bytes, number, UNKNOWN } from '../../lib/fmt';
import { isolate } from '../../lib/format';
import { LIST_WIDTHS } from '../../lib/home';
import { k } from '../../lib/keys';
import { processTable } from '../../lib/workers';
import CodeText from '../../ui/CodeText';
import { icon } from '../../ui/icons';
import StatusBadge from '../../ui/StatusBadge';
import { useUid } from '../../ui/uid';

/** The badge of a row's state (lib/workers.js processTable()). */
export const PROCESS_STATE = {
    running: { intent: 'success', text: k('Overview.state.running') },
    starting: { intent: 'info', text: k('Overview.state.starting'), progress: true },
    stopping: { intent: 'info', text: k('Overview.state.stopping'), progress: true },
    failed: { intent: 'danger', text: k('Overview.state.failed') },
    stopped: { intent: 'inactive', text: k('Overview.state.stopped') },
    disabled: { intent: 'inactive', text: k('Domain.workers.disabled') },
};

/** A number with its unit, kept together in every direction (section 11.2); "–" when unknown. */
const Figure = ({ children = null }) => <bdi dir="ltr">{children === null || children === '' ? UNKNOWN : children}</bdi>;

Figure.propTypes = {
    children: PropTypes.node,
};

/**
 * The processes of the console's Overview tab (docs/UI-REDESIGN.md section 6.2) on the library's
 * List: the application's own process first (one row per zero-downtime instance, the one that
 * serves marked "Serving"), then the additional processes, each with its state, its memory, its
 * automatic restarts and, for administrators, its PID. "Logs" opens the Logs tab filtered to the
 * process (`onLogs(process)`: `tab=logs&process=<name>`, a filter of the server); a process that is
 * turned off has "Settings" instead, which opens its section (`onSettings()`). Each button is named
 * with its row. Below 560 px of width the library shows the rows as cards. The unit names are
 * never shown here (a customer does not see them anywhere; "Technical details" lists them for
 * administrators).
 */
const ProcessesTable = ({ status = null, isAdmin = false, onLogs, onSettings }) => {
    const id = useUid('processes');
    const rows = processTable(status);
    if (!rows.length) {
        return null;
    }
    const nameId = row => `${id}-${row.key}-name`;
    const columns = [
        {
            key: 'name',
            type: 'title',
            title: <Translate content="Domain.workers.name" />,
            render: row => (
                <span className="rw-processes__name" id={nameId(row)} data-rw-process={row.process}>
                    {row.main ? <span><Translate content="Task.logs.mainProcess" /></span> : <CodeText>{row.process}</CodeText>}
                    {row.main && row.slot !== null ? (
                        <span className="rw-secondary">
                            {row.slot ? <Translate content="Domain.status.slotName" params={{ slot: isolate(row.slot) }} /> : <Translate content="Domain.status.slotClassic" />}
                        </span>
                    ) : null}
                    {row.serving ? (
                        <span className="rw-processes__serving" data-rw-serving=""><StatusBadge intent="info"><Translate content="Console.processes.serving" /></StatusBadge></span>
                    ) : null}
                </span>
            ),
        },
        {
            key: 'state',
            title: <Translate content="Overview.columnStatus" />,
            render: row => {
                const state = PROCESS_STATE[row.state] || PROCESS_STATE.stopped;
                return <span data-rw-process-state={row.state}><StatusBadge intent={state.intent} progress={Boolean(state.progress)}><Translate content={state.text} /></StatusBadge></span>;
            },
        },
        {
            key: 'memory',
            title: <Translate content="Domain.status.memory" />,
            render: row => <Figure>{row.memory === null ? null : bytes(row.memory)}</Figure>,
        },
        {
            key: 'restarts',
            title: <Translate content="Domain.status.restarts" />,
            render: row => <Figure>{row.restarts === null ? null : number(row.restarts)}</Figure>,
        },
        isAdmin ? {
            key: 'pid',
            title: <Translate content="Domain.status.pid" />,
            render: row => <Figure>{row.pid === null ? null : String(row.pid)}</Figure>,
        } : null,
        {
            key: 'actions',
            render: row => {
                const buttonId = `${id}-${row.key}-action`;
                return row.enabled ? (
                    <Button
                        ghost
                        className="rw-target"
                        icon={icon('logs')}
                        id={buttonId}
                        aria-labelledby={`${buttonId} ${nameId(row)}`}
                        onClick={() => onLogs(row.process)}
                        data-rw-action="process-logs"
                    >
                        <Translate content="Domain.logs.title" />
                    </Button>
                ) : (
                    <Button
                        ghost
                        className="rw-target"
                        icon={icon('settings')}
                        id={buttonId}
                        aria-labelledby={`${buttonId} ${nameId(row)}`}
                        onClick={() => onSettings()}
                        data-rw-action="process-settings"
                    >
                        <Translate content="Domain.form.title" />
                    </Button>
                );
            },
        },
    ].filter(Boolean);
    return (
        <div className="rw-processes" data-rw-processes="">
            <List columns={columns} data={rows} rowKey="key" vertical={LIST_WIDTHS.narrow} rowProps={row => ({ 'data-row': row.key })} />
        </div>
    );
};

ProcessesTable.propTypes = {
    status: PropTypes.object,
    isAdmin: PropTypes.bool,
    onLogs: PropTypes.func.isRequired,
    onSettings: PropTypes.func.isRequired,
};

export default ProcessesTable;
