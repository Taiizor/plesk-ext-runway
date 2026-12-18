// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { isObject } from '../../lib/format';
import { isBusy } from '../../lib/hooks';
import { useFitHeight } from '../../ui/fitHeight';
import { focusWhenSettled } from '../../ui/focus';
import { workerNames } from '../tasks/LogsTask';
import LogsView from '../views/LogsView';

/**
 * The Logs tab of the Advanced console (docs/UI-REDESIGN.md sections 6.2 and 6.4): the body of the
 * drawer "View logs" (app/views/LogsView.js) as the whole tab. Its viewer fills the visible part of
 * the page below whatever stands above it (the header, a pending or error notice, the panel's own
 * banners: ui/fitHeight.js, measured again when they come or go), never shorter than about 16 lines.
 * Its options are the address's (`source`, `process`, `lines`, `q`, `deployment`, which belong to
 * this tab: a change of tab drops them, lib/urlState.js scopedChanges()): the "Logs" of a process on
 * the Overview tab filters by the process (a filter of the server), "View log" of the Deployments tab
 * opens a deployment record's stored log. `focus` "logs" (those two links, "View logs" of the header,
 * `?task=logs`) gives the log the focus once the page stands still; `onFocused()` says it is done.
 * The log is read and polled only while this tab is open (it is not rendered otherwise); the page's
 * live region says "New lines: N".
 */
const LogsTab = ({ app, url, setUrl, baseUrl, focus = null, onFocused = null }) => {
    const { api, siteId, status, data } = app;
    const root = useRef(null);
    const domain = data && isObject(data.domain) ? String(data.domain.name || '') : '';
    useFitHeight(root, '[data-rw-log]', '--rw-logs-height');
    useEffect(() => {
        if (focus !== 'logs') {
            return undefined;
        }
        return focusWhenSettled(() => (root.current ? root.current.querySelector('[data-rw-log]') : null), {
            tries: 20,
            onDone: () => {
                if (onFocused) {
                    onFocused();
                }
            },
        });
    }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <div className="rw-console-logs" ref={root} data-rw-console-tab="logs">
            {siteId ? (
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
                    active
                />
            ) : null}
        </div>
    );
};

LogsTab.propTypes = {
    app: PropTypes.object.isRequired,
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    baseUrl: PropTypes.string.isRequired,
    focus: PropTypes.string,
    onFocused: PropTypes.func,
};

export default LogsTab;
