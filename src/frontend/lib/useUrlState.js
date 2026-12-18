// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useMemo, useRef } from 'react';
import { overlaysPush, useRouter } from './router';
import { planUrlChange, readUrlState } from './urlState';

export { URL_PARAMS } from './urlState';

/**
 * The state a page keeps in its address (docs/UI-REDESIGN.md section 2.2): one hook reads and
 * writes the optional query parameters, with the push and replace rules of lib/urlState.js.
 *
 *   const [url, setUrl] = useUrlState(URL_PARAMS.domain);
 *   url.tab                       // a valid value, or the parameter's fallback
 *   setUrl({ tab: 'logs' });      // a tab pushes an entry
 *   setUrl({ card: 'env' });      // a drawer pushes exactly one entry ...
 *   setUrl({ card: null });       // ... and closing it goes back when Runway pushed it
 *                                 // (on a page reached through a Runway link it opens and
 *                                 // closes in place: overlaysPush() of lib/router.js)
 *   setUrl({ q: 'api' });         // a filter replaces the entry
 *
 * `params` is one of URL_PARAMS or a table of the same shape; it has to be the same object on
 * every render. Parameters outside the table (site_id, dom_id, the panel's own) are never
 * touched. The change goes through the router of the page (never history.replaceState), and
 * with it through the leave guard: a step that would lose unsaved work asks first.
 * setUrl(changes, {history: 'replace' | 'push', force, optional}) forces the kind of entry,
 * skips the question (`force`: the caller has just saved or discarded) or drops a change the
 * page makes by itself when it would ask (`optional`, see go() of lib/router.js). Returns false
 * when the change waits for the answer to that question or was dropped, true otherwise (the
 * address is what was asked for, or is on its way there).
 */
export const useUrlState = params => {
    const router = useRouter();
    const location = router ? router.location : null;
    const search = location ? location.search : (typeof window === 'undefined' ? '' : window.location.search);
    const state = useMemo(() => readUrlState(params, search), [params, search]);
    const latest = useRef(router);
    latest.current = router;

    const set = useCallback((changes, { history = null, force = false, optional = false } = {}) => {
        const current = latest.current;
        if (!current) {
            return false;
        }
        // A drawer pushes its own entry only where a step back from it does not reload the page.
        const plan = planUrlChange(params, current.location, changes, { history, overlays: overlaysPush() ? 'push' : 'replace' });
        if (plan.action === 'none') {
            return true;
        }
        if (plan.action === 'back') {
            return current.go(plan.delta, { force, optional, landing: { search: plan.search } });
        }
        return current.go({ search: plan.search }, { replace: plan.action === 'replace', state: plan.state, force, optional });
    }, [params]);

    return [state, set];
};

export default useUrlState;
