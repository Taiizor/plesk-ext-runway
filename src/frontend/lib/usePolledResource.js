// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLatest, usePolling } from './hooks';
import { POLL_IDLE_MS } from './intervals';

const EMPTY = { data: null, error: null, isLoading: false, isRefreshing: false, updatedAt: null };

/**
 * A resource of the API that is loaded and then polled (docs/UI-REDESIGN.md sections 8.1, 8.8
 * and 9.5): useApiData plus usePolling, with the two kinds of "loading" kept apart.
 *
 *   const status = usePolledResource(() => api.get('app/status', { site_id }), [api, site_id], { interval: POLL_IDLE_MS });
 *
 * - isLoading: the first load of the resource (nothing to show yet): a skeleton.
 * - isRefreshing: a reload that somebody asked for with reload() (a click on "Refresh"). A poll
 *   sets neither flag: a background refresh moves nothing, only `updatedAt` changes.
 * - error: the error of the last request. Data that is on screen stays (a failed refresh says so
 *   next to it and never empties the page); the next good answer clears the error.
 * - updatedAt: when the data on screen was loaded (ISO time), for "Updated ...".
 *
 * Polling: every `interval` ms once the first load has succeeded, while `poll` is true; never
 * two requests at once (a tick that finds a request in flight waits for that one); paused in a
 * hidden browser tab except for two minutes after poke() (call it on a user action; reload()
 * does). `enabled: false` is a consumer that is not on screen (a closed drawer, another tab):
 * nothing is loaded or polled and what was loaded stays; becoming enabled loads again.
 * A change of `deps` is another resource: its data starts empty.
 *
 * Returns {data, error, isLoading, isRefreshing, updatedAt, reload, refresh, setData, poke}.
 * reload() is the user's "Refresh" or "Retry" (it shows); refresh() loads again without a
 * sign, after an action whose result the page wants to show (it supersedes a request in flight,
 * which was sent before the action). setData() takes an answer that arrived another way (the
 * response of a save) and supersedes a request in flight as well.
 */
export const usePolledResource = (load, deps = [], { interval = POLL_IDLE_MS, enabled = true, poll = true } = {}) => {
    const [state, setState] = useState(() => ({ ...EMPTY, isLoading: enabled }));
    const begin = useLatest();
    const loadRef = useRef(load);
    loadRef.current = load;
    const enabledRef = useRef(enabled);
    enabledRef.current = enabled;
    // The request in flight, so that a poll never starts a second one.
    const flight = useRef(null);

    const run = useCallback(mode => {
        if (!enabledRef.current) {
            return Promise.resolve(null);
        }
        if (mode === 'poll' && flight.current) {
            return flight.current;
        }
        const current = begin();
        if (mode === 'first' || mode === 'user') {
            setState(prev => ({ ...prev, isLoading: prev.data === null, isRefreshing: mode === 'user' && prev.data !== null }));
        }
        const request = Promise.resolve().then(() => loadRef.current()).then(
            data => {
                if (current()) {
                    setState({ data, error: null, isLoading: false, isRefreshing: false, updatedAt: new Date().toISOString() });
                }
                return data;
            },
            error => {
                if (current()) {
                    setState(prev => ({ ...prev, error, isLoading: false, isRefreshing: false }));
                }
                return null;
            },
        ).then(result => {
            if (flight.current === request) {
                flight.current = null;
            }
            return result;
        });
        flight.current = request;
        return request;
    // `load` changes on every render; `deps` says when it is another resource.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);

    // The first render, another resource, or a consumer that came on screen: load it (once,
    // whichever of them it is). The first render already says "loading"; a later change of the
    // resource empties what the old one showed.
    const before = useRef(null);
    useEffect(() => {
        const previous = before.current;
        before.current = { run, enabled };
        const another = previous !== null && previous.run !== run;
        if (another) {
            begin();
            flight.current = null;
            setState({ ...EMPTY, isLoading: enabled });
        }
        if (enabled && (previous === null || another || !previous.enabled)) {
            run('first');
        }
    }, [run, enabled, begin]);

    const poke = usePolling(() => run('poll'), interval, Boolean(enabled && poll && state.data !== null));

    const reload = useCallback(() => {
        poke();
        return run('user');
    }, [poke, run]);
    const refresh = useCallback(() => {
        poke();
        return run('silent');
    }, [poke, run]);

    const setData = useCallback(update => {
        begin();
        flight.current = null;
        setState(prev => ({
            data: typeof update === 'function' ? update(prev.data) : update,
            error: null,
            isLoading: false,
            isRefreshing: false,
            updatedAt: new Date().toISOString(),
        }));
    }, [begin]);

    return { ...state, reload, refresh, setData, poke };
};

export default usePolledResource;
