// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Drawer, Translate } from '@plesk/plesk-ext-sdk';
import { isObject } from '../../lib/format';
import DiagnosticsView from '../views/DiagnosticsView';

/**
 * "Run diagnostics" (task `diagnostics`, docs/UI-REDESIGN.md sections 3.2 and 6.4): the drawer of
 * simple mode around DiagnosticsView, which runs the checks each time the drawer opens.
 */
const DiagnosticsTask = ({ app, open, onClose }) => {
    const name = app.data && isObject(app.data.domain) ? String(app.data.domain.name || '') : '';
    return (
        <Drawer
            isOpen={open}
            title={<Translate content="Operations.runDiagnostics" />}
            subtitle={<Translate content="Operations.preflightHint" />}
            placement="right"
            size="xs"
            onClose={onClose}
            className="rw-overlay"
            data-rw-drawer="task-diagnostics"
        >
            {open && app.siteId ? <DiagnosticsView api={app.api} siteId={app.siteId} fileName={name || null} /> : null}
        </Drawer>
    );
};

DiagnosticsTask.propTypes = {
    app: PropTypes.object.isRequired,
    open: PropTypes.bool.isRequired,
    onClose: PropTypes.func.isRequired,
};

export default DiagnosticsTask;
