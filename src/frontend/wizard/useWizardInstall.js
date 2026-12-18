// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useMemo, useRef, useState } from 'react';
import { runtimeRows } from '../lib/toolchains';
import { useAdminJob } from '../lib/useAdminJob';
import { useUrlState } from '../lib/useUrlState';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * "Install" next to a runtime of the wizard (docs/UI-REDESIGN.md sections 3.6 and 4.3, the
 * interface the record of WP2.4 gave the wizard): the install drawer of Toolchains
 * (toolchains/InstallDrawer.js) in place, so that the typed answers stay, and the administrator's
 * background job with its drawer (lib/useAdminJob.js; `params` must have `job`).
 *
 * - rows: runtimeRows() of lib/toolchains.js from the page's own answer (api/app `toolchains`):
 *   what is installed already is known without another request.
 * - versions, loadVersions(key, force): the installable versions of a runtime, read when the drawer
 *   needs them (api/toolchains?runtime=), as on the Toolchains page.
 * - install(key, version, started): the request; the job's drawer then takes the place of the
 *   install drawer. When the job ends, onFinished(job, key) (key: the runtime whose installation
 *   this wizard started, null for another run of the job).
 * - The job is polled only once an installation was asked for here (or the address names the
 *   job's drawer): a wizard opened by an administrator asks nothing it does not need.
 */
export const useWizardInstall = ({ api, enabled, runtimes, toolchains, params, onFinished }) => {
    const [url] = useUrlState(params);
    const [used, setUsed] = useState(false);
    const [runtime, setRuntime] = useState(null);
    const [versions, setVersions] = useState({});
    const startedKey = useRef(null);
    const latest = useRef(onFinished);
    latest.current = onFinished;
    const adminJob = useAdminJob(api, {
        enabled: Boolean(enabled && (used || url.job)),
        params,
        onFinish: job => {
            const key = startedKey.current;
            startedKey.current = null;
            latest.current(job, key);
        },
    });
    const rows = useMemo(() => {
        const entries = {};
        Object.keys(isObject(toolchains) ? toolchains : {}).forEach(key => {
            entries[key] = { installed: Array.isArray(toolchains[key]) ? toolchains[key] : [] };
        });
        return runtimeRows(runtimes, { runtimes: entries });
    }, [runtimes, toolchains]);

    const loadVersions = useCallback((key, force = false) => {
        setVersions(prev => ({ ...prev, [key]: { list: (prev[key] && prev[key].list) || [], error: null, loading: true } }));
        return api.get('toolchains', { runtime: key, force: force ? 1 : undefined }).then(result => {
            const entry = isObject(result) && isObject(result.runtimes) && isObject(result.runtimes[key]) ? result.runtimes[key] : {};
            setVersions(prev => ({
                ...prev,
                [key]: {
                    list: Array.isArray(entry.available) ? entry.available : [],
                    error: entry.availableError ? { message: String(entry.availableError), english: true } : null,
                    loading: false,
                },
            }));
        }, error => {
            setVersions(prev => ({ ...prev, [key]: { list: (prev[key] && prev[key].list) || [], error, loading: false } }));
        });
    }, [api]);

    const install = (key, version, started = null) => {
        adminJob.poke();
        return api.post('toolchain', { runtime: key, op: 'install', version }).then(result => {
            if (started) {
                started();
            }
            startedKey.current = key;
            setRuntime(null);
            adminJob.started(result && isObject(result.job) ? result.job : null);
        });
    };

    return {
        runtime,
        open: key => {
            setUsed(true);
            setRuntime(key);
        },
        close: () => setRuntime(null),
        rows,
        versions,
        loadVersions,
        install,
        adminJob,
    };
};

export default useWizardInstall;
