// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, RouterLink, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { runtimeName } from '../lib/format';
import { rowCause } from '../lib/home';
import { textParams } from '../ui/TaskCard';
import { icon } from '../ui/icons';
import NotAvailable from '../ui/NotAvailable';
import Quantity from '../ui/Quantity';
import StatusBadge from '../ui/StatusBadge';
import { CAUSE_TEXT, STATE_TEXT } from './texts';

/**
 * The cells of a row of the home list (docs/UI-REDESIGN.md section 2.3). Every control of a row is
 * named with the row's domain, so 25 rows do not sound alike and no sentence is put together from
 * parts: the buttons and the menu through aria-labelledby (their own name first, then the name cell,
 * `nameId()`), the checkbox with the existing "Select %%domain%%" (home/AppList.js; the library's
 * own "Select row" would say nothing of the row).
 */

/** The id of the name cell of a row, and of a control of the row. */
export const nameId = row => `rw-row-${row.domainId}-name`;
export const controlId = (row, control) => `rw-row-${row.domainId}-${control}`;

const isWorker = row => row.mode === 'worker' || row.listen === 'none';

/** The runtime as a readable name and its version ("Go 1.27.4"); null without one. */
export const RuntimeText = ({ row, runtimes }) => {
    const translate = useTranslate();
    if (!row.configured || !row.runtime) {
        return null;
    }
    const meta = (Array.isArray(runtimes) ? runtimes : []).filter(item => item && item.key === row.runtime)[0] || null;
    return (
        <span className="rw-home-runtime">
            <span>{meta ? runtimeName(translate, meta) : row.runtime}</span>
            {row.toolchain ? <bdi dir="ltr" className="rw-home-runtime__version">{row.toolchain}</bdi> : null}
        </span>
    );
};

RuntimeText.propTypes = {
    row: PropTypes.object.isRequired,
    runtimes: PropTypes.array,
};

/**
 * The name of the application: a link to its page, the site address below it (a background
 * worker has none: it says so), and the runtime under it when the list is too narrow for its column.
 */
export const NameCell = ({ row, to, runtimes = [], withRuntime = false }) => (
    <div className="rw-home-name">
        <RouterLink id={nameId(row)} className="rw-home-name__link" to={to} data-rw-row={String(row.domainId)}>
            {row.displayName || row.domain}
        </RouterLink>
        {row.configured && isWorker(row) ? (
            <div className="rw-secondary"><Translate content="Overview.endpointWorker" /></div>
        ) : (row.appUrl || row.url ? <div className="rw-secondary rw-home-name__url"><bdi dir="ltr">{row.appUrl || row.url}</bdi></div> : null)}
        {withRuntime && row.configured ? <div className="rw-secondary"><RuntimeText row={row} runtimes={runtimes} /></div> : null}
    </div>
);

NameCell.propTypes = {
    row: PropTypes.object.isRequired,
    to: PropTypes.string.isRequired,
    runtimes: PropTypes.array,
    withRuntime: PropTypes.bool,
};

/**
 * The state of a row: the badge (no live region, section 9.3) and under it, as text that may wrap,
 * the cause or the health, the hint that saved changes are not applied yet (never an "Apply"
 * button: the list's copy of the marker can be stale), and the error of the row's last action.
 */
export const StatusCell = ({ row, describe, busy = false, error = null }) => {
    const cause = rowCause(describe);
    return (
        <div className="rw-home-status">
            <span className="rw-home-status__badge">
                <StatusBadge intent={describe.intent} progress={Boolean(describe.progress || busy)}>
                    <Translate content={STATE_TEXT[describe.state] || STATE_TEXT.stopped} />
                </StatusBadge>
            </span>
            {cause ? (
                <div className="rw-home-status__line">
                    <Translate content={CAUSE_TEXT[cause.id]} params={textParams(cause.params)} />
                </div>
            ) : null}
            {row.configured && (row.pending === 'restart' || row.pending === 'build') ? (
                <div className="rw-home-status__line rw-secondary" data-rw-pending="">
                    <Translate content="Save.notApplied" />
                </div>
            ) : null}
            {error ? <RowError error={error} /> : null}
        </div>
    );
};

/**
 * The error of a row's last action, which stays until its next one (section 8.3): the server's
 * sentence when the error has a code, else the generic sentence with the helper's English text
 * under it (`details`).
 */
export const RowError = ({ error }) => (
    <div className="rw-home-status__error" data-rw-row-error="">
        <span dir="auto">{error.message}</span>
        {error.details ? <span className="rw-home-status__details" lang="en" dir="auto">{error.details}</span> : null}
    </div>
);

RowError.propTypes = {
    error: PropTypes.shape({ message: PropTypes.node, details: PropTypes.string, code: PropTypes.string }).isRequired,
};

StatusCell.propTypes = {
    row: PropTypes.object.isRequired,
    describe: PropTypes.object.isRequired,
    busy: PropTypes.bool,
    error: PropTypes.object,
};

/** The memory of a running application (its own, else systemd's MemoryCurrent); a dash otherwise. */
export const MemoryCell = ({ row, describe }) => {
    const value = typeof row.memoryUsedBytes === 'number' ? row.memoryUsedBytes : row.memoryBytes;
    if (describe.state !== 'running' || typeof value !== 'number') {
        return <NotAvailable />;
    }
    return <Quantity value={value} unit="bytes" />;
};

MemoryCell.propTypes = {
    row: PropTypes.object.isRequired,
    describe: PropTypes.object.isRequired,
};

/**
 * The next step of a row (section 2.3): Restart and View logs as icon buttons with their name as
 * tooltip on a running row, Start on a stopped one, View logs where something needs attention, Set
 * up for a domain without an application, nothing while it starts or stops. `actions` are the ids
 * of lib/appStatus.js rowActions(). While an action of this page runs on the row (`busy`: its own,
 * or the chunk of a bulk action in flight) Start and Restart stay where they are with a spinner and
 * do nothing (aria-disabled, not disabled): the button that was pressed keeps the keyboard focus
 * (docs/UI-REDESIGN.md section 11.1), and the row cannot be started twice.
 */
export const NextStep = ({ row, actions, links, onAction, busy = false }) => {
    const translate = useTranslate();
    const named = control => ({ id: controlId(row, control), 'aria-labelledby': `${controlId(row, control)} ${nameId(row)}` });
    // Only what applies is set (an explicit undefined would replace what the library sets itself).
    const run = op => (busy ? { state: 'loading', 'aria-disabled': 'true' } : { onClick: () => onAction(op, row) });
    return (
        <span className="rw-home-next">
            {actions.map(action => {
                if (action === 'restart') {
                    return (
                        <Button
                            key={action}
                            ghost
                            icon={icon('restart')}
                            className="rw-target-icon"
                            tooltip={translate('Domain.actions.restart')}
                            aria-label={translate('Domain.actions.restart')}
                            data-rw-action="restart"
                            {...run('restart')}
                            {...named('restart')}
                        />
                    );
                }
                if (action === 'logs' && actions.length > 1) {
                    return (
                        <Button
                            key={action}
                            ghost
                            icon={icon('logs')}
                            className="rw-target-icon"
                            component={RouterLink}
                            to={links.logs(row)}
                            tooltip={translate('Task.logs.title')}
                            aria-label={translate('Task.logs.title')}
                            data-rw-action="logs"
                            {...named('logs')}
                        />
                    );
                }
                if (action === 'logs') {
                    return (
                        <Button key={action} className="rw-target" component={RouterLink} to={links.logs(row)} data-rw-action="logs" {...named('logs')}>
                            <Translate content="Task.logs.title" />
                        </Button>
                    );
                }
                if (action === 'start') {
                    return (
                        <Button key={action} className="rw-target" icon={icon('start')} data-rw-action="start" {...run('start')} {...named('start')}>
                            <Translate content="Domain.actions.start" />
                        </Button>
                    );
                }
                if (action === 'setup') {
                    return (
                        <Button key={action} className="rw-target" component={RouterLink} to={links.page(row)} data-rw-action="set-up" {...named('setup')}>
                            <Translate content="Overview.setUp" />
                        </Button>
                    );
                }
                return null;
            })}
        </span>
    );
};

NextStep.propTypes = {
    row: PropTypes.object.isRequired,
    actions: PropTypes.arrayOf(PropTypes.string).isRequired,
    links: PropTypes.shape({ page: PropTypes.func.isRequired, logs: PropTypes.func.isRequired }).isRequired,
    onAction: PropTypes.func.isRequired,
    busy: PropTypes.bool,
};
