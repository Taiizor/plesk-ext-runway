// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useMemo } from 'react';
import { adminRole } from '../lib/adminJob';
import { useApiData } from '../lib/hooks';
import { HOME_SERVER_MS, METRICS_POLL_MS } from '../lib/intervals';
import { buildServerCtx } from '../lib/serverCards';
import { useAdminJob } from '../lib/useAdminJob';
import { usePolledResource } from '../lib/usePolledResource';
import { usePrefs } from '../lib/usePrefs';
import { URL_PARAMS } from '../lib/useUrlState';

const NOTHING = () => Promise.resolve(null);

/**
 * The requests of the Server page (docs/UI-REDESIGN.md section 3.5) and the context of its cards:
 *
 * - context (api/context): the role, the locale, the preferences ("Got it" of the setup list) and
 *   the ranges of the number fields (fieldLimits.settings and .operations).
 * - settings (api/settings): the policy cards. Requested for everybody, as before: the refusal a
 *   customer gets is the page's "for administrators" state once the context says who is asking.
 * - server (api/overview?server_only=1, without the domains) and update (api/update): read once,
 *   on "Check again" and every five minutes, and again when a run of the job ends.
 * - toolchains (api/toolchains?available=0): the build and isolation tools and the installed
 *   runtimes of the setup list; loaded once and when a run of the job ends.
 * - metrics (api/metrics?summary_only=1): the load card, polled every 15 s.
 * - adminJob: the job indicator of the navigation, its drawer (?job=1) and the one toast.
 *
 * ctx is buildServerCtx() of lib/serverCards.js over the answers (a part that failed is an error
 * of its own cards only). checkAgain() reads every fact of the health cards at once.
 */
export const useServerData = api => {
    const context = useApiData(() => api.get('context'), [api]);
    // Known from the first frame on the second page of a session (lib/adminJob.js).
    const isAdmin = adminRole(context.data);
    const prefs = usePrefs(context.data, api);
    const settings = useApiData(() => api.get('settings'), [api]);
    const server = usePolledResource(() => (isAdmin ? api.get('overview', { server_only: 1 }) : NOTHING()), [api, isAdmin], { interval: HOME_SERVER_MS });
    const update = usePolledResource(() => (isAdmin ? api.get('update') : NOTHING()), [api, isAdmin], { interval: HOME_SERVER_MS });
    const metrics = usePolledResource(() => (isAdmin ? api.get('metrics', { range: '1h', summary_only: 1 }) : NOTHING()), [api, isAdmin], { interval: METRICS_POLL_MS });
    const toolchains = useApiData(() => (isAdmin ? api.get('toolchains', { available: 0 }) : NOTHING()), [api, isAdmin]);
    // A run that ends can install build or isolation tools, a runtime, or Runway itself.
    const onFinish = useCallback(() => {
        update.refresh();
        server.refresh();
        if (isAdmin) {
            toolchains.reload();
        }
    }, [update, server, toolchains, isAdmin]);
    const adminJob = useAdminJob(api, { enabled: isAdmin, params: URL_PARAMS.settings, onFinish });

    const checkAgain = useCallback(() => {
        const reloading = server.reload();
        update.reload();
        metrics.reload();
        toolchains.reload();
        return reloading;
    }, [server, update, metrics, toolchains]);

    const ctx = useMemo(() => buildServerCtx({
        server: server.data && server.data.server ? server.data.server : undefined,
        toolchains: toolchains.data || undefined,
        settings: settings.data || undefined,
        update: update.data || undefined,
        metrics: metrics.data || undefined,
        prefs: prefs.values,
        errors: {
            // A part counts as failed only while it has nothing to show.
            server: Boolean(server.error && !server.data) || Boolean(server.data && !server.data.server && !server.isLoading),
            toolchains: Boolean(toolchains.error && !toolchains.data),
            settings: Boolean(settings.error && !settings.data),
            update: Boolean(update.error && !update.data),
            metrics: Boolean(metrics.error && !metrics.data),
        },
    }), [server.data, server.error, server.isLoading, toolchains.data, toolchains.error, settings.data, settings.error,
        update.data, update.error, metrics.data, metrics.error, prefs.values]);

    return { api, context, isAdmin, prefs, settings, server, update, metrics, toolchains, adminJob, checkAgain, ctx };
};

export default useServerData;
