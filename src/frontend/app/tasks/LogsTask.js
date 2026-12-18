// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Drawer, Translate } from '@plesk/plesk-ext-sdk';
import LiveRegion from '../../ui/LiveRegion';
import { isObject } from '../../lib/format';
import { isBusy } from '../../lib/hooks';
import LogsView from '../views/LogsView';

/** The names of the additional processes of a configuration (the process filter of the logs). */
export const workerNames = config => (isObject(config) && Array.isArray(config.workers) ? config.workers : [])
    .map(worker => (isObject(worker) ? String(worker.name || '') : ''))
    .filter(Boolean);

/**
 * "View logs" (task `logs`, docs/UI-REDESIGN.md sections 3.2 and 6.4): the large drawer of simple
 * mode around LogsView, with its options in the address (`source`, `process`, `lines`, `q`,
 * `deployment`). The log is read and polled only while the drawer is open. The drawer holds the page's live region
 * while it is open ("New lines: N", "Copied"): it is modal for assistive technology.
 */
const LogsTask = ({ app, open, url, setUrl, baseUrl, onClose }) => {
    const { api, siteId, status, data } = app;
    const domain = data && isObject(data.domain) ? String(data.domain.name || '') : '';
    return (
        <Drawer
            isOpen={open}
            title={<Translate content="Task.logs.title" />}
            subtitle={<Translate content="Task.logs.text" />}
            placement="right"
            size="lg"
            onClose={onClose}
            className="rw-overlay rw-task-drawer"
            data-rw-drawer="task-logs"
        >
            {open && siteId ? (
                <LogsView
                    api={api}
                    siteId={siteId}
                    baseUrl={baseUrl}
                    url={url}
                    setUrl={setUrl}
                    workers={workerNames(app.ctx ? app.ctx.config : null)}
                    switchable={Boolean(status && status.switchable)}
                    deploying={isBusy(status && status.deploy)}
                    fileName={domain}
                    active={open}
                />
            ) : null}
            {open ? <LiveRegion /> : null}
        </Drawer>
    );
};

LogsTask.propTypes = {
    app: PropTypes.object.isRequired,
    open: PropTypes.bool.isRequired,
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    baseUrl: PropTypes.string.isRequired,
    onClose: PropTypes.func.isRequired,
};

export default LogsTask;
