// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useMemo, useState } from 'react';
import { adminRole } from '../lib/adminJob';
import { useApiData } from '../lib/hooks';
import { runtimeRows } from '../lib/toolchains';
import { useAdminJob } from '../lib/useAdminJob';
import { URL_PARAMS } from '../lib/useUrlState';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The requests of the Toolchains page (docs/UI-REDESIGN.md section 3.6):
 *
 * - context (api/context): the role, the locale and the runtimes, one row each, in their order.
 * - toolchains (api/toolchains?available=0): the installed and detected versions of every runtime,
 *   who uses them, and the build tools (the one line while one is missing). Requested for
 *   everybody, as before: the refusal a customer gets is the page's "for administrators" state
 *   once the context says who is asking. Loaded again when a run of the job ends and on Refresh.
 * - versions: the installable versions of one runtime (api/toolchains?runtime=<key>), read when
 *   the install drawer needs them, kept for the page session (the helper asks the network for
 *   them) and read again with "Reload list" (force=1): {list, error, loading} per runtime key; a
 *   list the helper could not read comes with its message as `error` ({message, english}: the
 *   helper's English, shown under "Technical details").
 * - adminJob: the job indicator of the navigation, its drawer (?job=1) and the one toast.
 *
 * rows: runtimeRows() of lib/toolchains.js, one per runtime of the context.
 */
export const useToolchainsData = api => {
    const context = useApiData(() => api.get('context'), [api]);
    // Known from the first frame on the second page of a session (lib/adminJob.js).
    const isAdmin = adminRole(context.data);
    const toolchains = useApiData(() => api.get('toolchains', { available: 0 }), [api]);
    const reloadToolchains = toolchains.reload;
    const adminJob = useAdminJob(api, { enabled: isAdmin, params: URL_PARAMS.toolchains, onFinish: () => reloadToolchains() });
    const [versions, setVersions] = useState({});

    const loadVersions = useCallback((key, force = false) => {
        setVersions(prev => ({ ...prev, [key]: { list: (prev[key] && prev[key].list) || [], error: null, loading: true } }));
        return api.get('toolchains', { runtime: key, force: force ? 1 : undefined }).then(result => {
            const entry = isObject(result) && isObject(result.runtimes) && isObject(result.runtimes[key]) ? result.runtimes[key] : {};
            setVersions(prev => ({
                ...prev,
                [key]: {
                    list: Array.isArray(entry.available) ? entry.available : [],
                    // The helper's own text, always English (lang="en" under "Technical details").
                    error: entry.availableError ? { message: String(entry.availableError), english: true } : null,
                    loading: false,
                },
            }));
        }, error => {
            setVersions(prev => ({ ...prev, [key]: { list: (prev[key] && prev[key].list) || [], error, loading: false } }));
        });
    }, [api]);

    const runtimes = context.data && Array.isArray(context.data.runtimes) ? context.data.runtimes : null;
    const rows = useMemo(() => runtimeRows(runtimes || [], toolchains.data), [runtimes, toolchains.data]);
    const refreshJob = adminJob.refresh;
    const refresh = useCallback(() => {
        reloadToolchains();
        refreshJob();
    }, [reloadToolchains, refreshJob]);

    return { api, context, isAdmin, toolchains, adminJob, rows, versions, loadVersions, refresh };
};

export default useToolchainsData;
