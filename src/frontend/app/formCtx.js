// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useMemo } from 'react';
import { taskTarget } from '../lib/actions';
import { isObject } from '../lib/format';
import { targetChanges } from './useHeroActions';

const text = value => (value === null || value === undefined ? '' : String(value));

/** The hero action of an id that the action table offers now (Stop next to "Restore recovery settings"), or null. */
export const offeredAction = (actions, id) => (actions ? [actions.primary].concat(actions.secondary || [], actions.more || []) : [])
    .filter(action => action && action.id === id)[0] || null;

/**
 * What the card forms get as `ctx` besides the card context (docs/UI-REDESIGN.md sections 3.1 and
 * 9.5), in a drawer of simple mode (app/CardDrawers.js) and in a section of the console's Settings tab
 * (app/console/SettingsTab.js) alike: the API and the domain, the application's description and raw
 * status, a reload of the page and of the operations answer, the Server page's card for what only an
 * administrator fixes, `openTask(id, params)` (a task of a card opens where the mode puts it:
 * its drawer in simple mode, its tab or drawer in the console), the hero's "Stop" (`stopAction`,
 * `runAction`), the answer of "Run now" (`setSchedules`) and the task whose row opens (`item`).
 * `mode`: "simple" or "advanced".
 */
export const useFormCtx = ({ app, mode = 'simple', url, setUrl, router = null, actions = null, onAction = null }) => {
    const { ctx, api, siteId } = app;
    // The raw status, or the page answer's copy of it while the status itself has not answered yet (a section renders at once).
    const status = isObject(app.status) ? app.status : ctx.status;
    const domain = app.data && isObject(app.data.domain) ? text(app.data.domain.displayName || app.data.domain.name) : '';
    const stopAction = offeredAction(actions, 'stop');
    return useMemo(() => ({
        ...ctx,
        api,
        siteId,
        status,
        describe: app.describe,
        domain,
        fileName: app.data && isObject(app.data.domain) ? text(app.data.domain.name) : '',
        retry: () => app.page.reload(),
        // The place of the Server page that fixes something only an administrator can (the isolation tools).
        openServer: serverCard => (router ? router.go(`/settings?card=${encodeURIComponent(serverCard)}`) : null),
        reloadOperations: () => (app.features && app.features.operations ? app.features.operations.reload() : null),
        // A task of the card opens its own drawer in place of this one (no drawer inside a drawer); in
        // the console its tab, or its drawer over the section.
        openTask: (task, params = null) => {
            const target = taskTarget(task, mode, { siteId, params });
            if (target && target.path === '/domain') {
                setUrl({ ...targetChanges(target, url), card: null });
            }
        },
        stopAction,
        runAction: onAction,
        // The scheduled tasks: the answer of "Run now", and the task of the address whose row opens.
        setSchedules: answer => (app.features && app.features.schedules && app.features.schedules.setData ? app.features.schedules.setData(answer) : null),
        item: url.item || null,
    }), [ctx, api, siteId, status, router, app.describe, domain, url, stopAction, onAction, mode]); // eslint-disable-line react-hooks/exhaustive-deps
};

export default useFormCtx;
