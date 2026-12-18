// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useRef } from 'react';
import { clearedQuery, forgetListMemory, hasListParams, readListMemory, writeListMemory } from '../lib/home';
import { useRouter } from '../lib/router';
import { URL_PARAMS, useUrlState } from '../lib/useUrlState';

/** The browser's session storage, or null where it cannot be used. */
const sessionStore = () => {
    try {
        return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
    } catch (_error) {
        return null;
    }
};

/**
 * The query of the home list in the address (docs/UI-REDESIGN.md section 2.2): filters, search,
 * sort and page replace the entry, a page change pushes one. The home remembers its last query
 * for the page session (`sessionStorage` under the account: runway.<userKey>.list); a bare
 * /overview, which is what the Plesk breadcrumb and the navigation link to, restores it, once,
 * when the account is known. "Clear filters" forgets it.
 *
 * Returns {url, change(changes), page(n), clear()}. change() goes back to page 1, except when it
 * names the page itself; page() is a new entry of the history.
 */
export const useListQuery = ({ userKey = null } = {}) => {
    const [url, setUrl] = useUrlState(URL_PARAMS.overview);
    const router = useRouter();
    const restored = useRef(false);
    const search = router ? router.location.search : '';

    useEffect(() => {
        if (restored.current || !userKey) {
            return;
        }
        restored.current = true;
        if (hasListParams(search)) {
            return;
        }
        const memory = readListMemory(sessionStore(), userKey);
        if (memory) {
            setUrl(memory, { history: 'replace' });
        }
    }, [userKey, search, setUrl]);

    useEffect(() => {
        if (restored.current && userKey) {
            writeListMemory(sessionStore(), userKey, url);
        }
    }, [url, userKey]);

    const change = useCallback(changes => setUrl({ page: null, ...changes }, { history: 'replace' }), [setUrl]);
    const page = useCallback(number => setUrl({ page: number }), [setUrl]);
    const clear = useCallback(() => {
        forgetListMemory(sessionStore(), userKey);
        setUrl(clearedQuery(), { history: 'replace' });
    }, [setUrl, userKey]);
    return { url, change, page, clear };
};

export default useListQuery;
