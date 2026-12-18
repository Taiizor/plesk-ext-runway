// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminRole } from '../lib/adminJob';
import { useApiData } from '../lib/hooks';
import { HOME_SERVER_MS } from '../lib/intervals';
import { pollInterval } from '../lib/overview';
import { useAdminJob } from '../lib/useAdminJob';
import { usePolledResource } from '../lib/usePolledResource';
import { usePrefs } from '../lib/usePrefs';
import { URL_PARAMS } from '../lib/useUrlState';

const NOTHING = () => Promise.resolve(null);

/**
 * The requests of the home (docs/UI-REDESIGN.md sections 2.3 and 3.4) and what follows from them:
 *
 * - context (api/context): the role, the runtimes, the preferences (usePrefs).
 * - overview (api/overview?server=0): the list, polled every 15 s, every 30 s above 200 rows; the
 *   poll never reads the server facts.
 * - server (api/overview?server_only=1) and update (api/update), administrators only: read once,
 *   on Refresh and every five minutes, and again when a run of the administrator's job ends.
 * - metrics (api/metrics?summary_only=1), administrators only: the CPU and memory of every
 *   application in the footer, polled with the list.
 * - toolchains (api/toolchains?available=0), administrators only: "Runtimes ready: N", loaded
 *   once per visit and after a run of the job ends, never polled.
 * - settings (api/settings), administrators only and only while the first-run "Server setup"
 *   list of the Server page is open (the preference serverSetup): its count in the Server shortcut.
 * - adminJob: the job indicator of the navigation and its drawer (lib/useAdminJob.js).
 *
 * refresh() is the Refresh button: the list and the server facts, at once.
 */
export const useHomeData = api => {
    const context = useApiData(() => api.get('context'), [api]);
    // Known from the first frame on the second page of a session (lib/adminJob.js).
    const isAdmin = adminRole(context.data);
    const prefs = usePrefs(context.data, api);
    // The interval follows the number of rows once it is known (30 s above 200 rows).
    const [count, setCount] = useState(0);
    const listInterval = pollInterval(count);
    const overview = usePolledResource(() => api.get('overview', { server: 0 }), [api], { interval: listInterval });
    useEffect(() => {
        setCount(overviewCount(overview.data));
    }, [overview.data]);
    const server = usePolledResource(() => (isAdmin ? api.get('overview', { server_only: 1 }) : NOTHING()), [api, isAdmin], { interval: HOME_SERVER_MS });
    const update = usePolledResource(() => (isAdmin ? api.get('update') : NOTHING()), [api, isAdmin], { interval: HOME_SERVER_MS });
    const metrics = usePolledResource(() => (isAdmin ? api.get('metrics', { range: '1h', summary_only: 1 }) : NOTHING()), [api, isAdmin], { interval: listInterval });
    const toolchains = useApiData(() => (isAdmin ? api.get('toolchains', { available: 0 }) : NOTHING()), [api, isAdmin]);
    // The first-run list of the Server page counts in the Server shortcut ("Server setup: 2 of 4"):
    // its profile step needs api/settings, read once while the account has not ended the list.
    const setupOpen = isAdmin && prefs.ready && prefs.values.serverSetup !== 'dismissed';
    const settings = useApiData(() => (setupOpen ? api.get('settings') : NOTHING()), [api, setupOpen]);
    // A run that ends can install a toolchain or update Runway itself.
    const onFinish = useCallback(() => {
        update.refresh();
        server.refresh();
        if (isAdmin) {
            toolchains.reload();
        }
    }, [update, server, toolchains, isAdmin]);
    const adminJob = useAdminJob(api, { enabled: isAdmin, params: URL_PARAMS.overview, onFinish });

    // Resolves when the list has its new answer.
    const refresh = useCallback(() => {
        const reloading = overview.reload();
        if (isAdmin) {
            server.refresh();
            update.refresh();
            metrics.refresh();
        }
        if (!context.data) {
            context.reload();
        }
        return reloading;
    }, [overview, server, update, metrics, context, isAdmin]);

    const apps = useMemo(() => (overview.data && Array.isArray(overview.data.apps) ? overview.data.apps : []), [overview.data]);
    const runtimes = useMemo(() => (context.data && Array.isArray(context.data.runtimes) ? context.data.runtimes : []), [context.data]);
    return {
        api, context, isAdmin, prefs, overview, apps, runtimes, server, update, metrics, toolchains, settings, adminJob, refresh,
        listInterval,
    };
};

/** The number of rows of an overview answer (0 while there is none). */
const overviewCount = data => (data && Array.isArray(data.apps) ? data.apps.length : 0);

export default useHomeData;
