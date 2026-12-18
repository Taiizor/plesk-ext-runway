// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Drawer, Translate } from '@plesk/plesk-ext-sdk';
import LiveRegion from '../../ui/LiveRegion';
import MetricsView from '../views/MetricsView';

/**
 * "Resource usage" (task `usage`, docs/UI-REDESIGN.md sections 3.2 and 6.4): the drawer of simple
 * mode around MetricsView with its charts shown (the card's button says "Show charts"); the range
 * is the address's (`range`). The metrics are read and polled only while the drawer is open.
 */
const UsageTask = ({ app, open, url, setUrl, onClose }) => (
    <Drawer
        isOpen={open}
        title={<Translate content="Task.usage.title" />}
        placement="right"
        size="md"
        onClose={onClose}
        className="rw-overlay rw-task-drawer"
        data-rw-drawer="task-usage"
    >
        {open && app.siteId ? (
            <MetricsView api={app.api} siteId={app.siteId} range={url.range || '1h'} onRange={range => setUrl({ range })} active={open} charts="shown" limits={app.ctx ? app.ctx.limits : null} />
        ) : null}
        {open ? <LiveRegion /> : null}
    </Drawer>
);

UsageTask.propTypes = {
    app: PropTypes.object.isRequired,
    open: PropTypes.bool.isRequired,
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
};

export default UsageTask;
