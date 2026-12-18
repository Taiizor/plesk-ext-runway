// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect, useState } from 'react';

/** The width below which the layouts of section 9.2 turn into their narrow form (cards as rows, the sticky action bar). */
export const NARROW_QUERY = '(max-width: 767px)';

const matches = query => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

/**
 * Whether the window is narrow (docs/UI-REDESIGN.md section 9.2), following a resize: for what a
 * stylesheet cannot do alone, such as moving the hero's actions into the sticky bar at the end of
 * the page (section 5.1). Without matchMedia (a test page) it is wide.
 */
export const useNarrow = (query = NARROW_QUERY) => {
    const [narrow, setNarrow] = useState(() => matches(query));
    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return undefined;
        }
        const list = window.matchMedia(query);
        const follow = () => setNarrow(list.matches);
        follow();
        if (typeof list.addEventListener === 'function') {
            list.addEventListener('change', follow);
            return () => list.removeEventListener('change', follow);
        }
        if (typeof list.addListener === 'function') {
            list.addListener(follow);
            return () => list.removeListener(follow);
        }
        return undefined;
    }, [query]);
    return narrow;
};

export default useNarrow;
