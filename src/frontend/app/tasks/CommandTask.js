// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Drawer, Translate } from '@plesk/plesk-ext-sdk';
import LiveRegion from '../../ui/LiveRegion';
import { taskState } from '../../lib/actions';
import { isObject } from '../../lib/format';
import { REASON_TEXT } from '../texts';
import CommandRunner from '../views/CommandRunner';

/**
 * Why a command cannot run now (taskState() of lib/tasks.js: a deployment runs, the domain is
 * suspended, ...) as the text next to "Run", or null while it can: the drawer of simple mode and the
 * console's Tasks tab say the same.
 */
export const commandDisabledReason = app => {
    const state = app && app.describe ? taskState('command', app.describe, app.ctx) : { available: false, reason: 'loading' };
    return state.available ? null : <Translate content={REASON_TEXT[state.reason] || REASON_TEXT.loading} />;
};

/**
 * "Run a command" (task `command`, docs/UI-REDESIGN.md sections 3.2 and 6.4): the drawer of simple
 * mode around CommandRunner. While the task cannot run (a deployment started meanwhile, the domain
 * was suspended) "Run" says why; the command and the last result stay.
 */
const CommandTask = ({ app, open, onClose }) => {
    const config = app.data && isObject(app.data.config) ? app.data.config : {};
    const reason = commandDisabledReason(app);
    return (
        <Drawer
            isOpen={open}
            title={<Translate content="Task.command.title" />}
            subtitle={<Translate content="Domain.project.taskSubtitle" />}
            placement="right"
            size="md"
            onClose={onClose}
            className="rw-overlay rw-task-drawer"
            data-rw-drawer="task-command"
        >
            {open && app.siteId ? (
                <CommandRunner api={app.api} siteId={app.siteId} runtime={String(config.runtime || '')} disabledReason={reason} onDone={() => app.refreshStatus()} />
            ) : null}
            {open ? <LiveRegion /> : null}
        </Drawer>
    );
};

CommandTask.propTypes = {
    app: PropTypes.object.isRequired,
    open: PropTypes.bool.isRequired,
    onClose: PropTypes.func.isRequired,
};

export default CommandTask;
