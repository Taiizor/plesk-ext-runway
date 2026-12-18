// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createContext, useContext } from 'react';

/** An announcement is taken out of its live region after this long: what was said is not left to be found later. */
export const ANNOUNCE_CLEAR_MS = 5000;

/**
 * The one voice of a page (docs/UI-REDESIGN.md section 8.8): announce(text) says something
 * without moving the focus (a page that loads, a copied text, the result of an action, a
 * finished job). Nothing else on the page is a live region: StatusBadge carries no role and
 * lib/useNotify takes the role off its toasts.
 *
 * The text goes to a live region that ui/LiveRegion.js renders. PageShell has one; an open
 * dialog or drawer renders its own, because an overlay is modal for assistive technology and
 * what is said outside of it is not heard. The innermost region that is mounted gets the text.
 * announce() returns the function that takes the text back before its time is up ("Loading..."
 * of a page that is there now). Something said before a region exists is said by the first one.
 */
export const createAnnouncer = () => {
    const regions = [];
    let count = 0;
    let waiting = null;
    const announce = text => {
        count += 1;
        const id = count;
        const value = text ? String(text) : '';
        const region = regions[regions.length - 1];
        if (region) {
            region.say(id, value);
        } else {
            waiting = { id, text: value };
        }
        return () => {
            if (waiting && waiting.id === id) {
                waiting = null;
            }
            regions.forEach(item => item.clear(id));
        };
    };
    /** A mounted live region: {say(id, text), clear(id)}. Returns the function that takes it out again. */
    const register = region => {
        regions.push(region);
        if (waiting) {
            region.say(waiting.id, waiting.text);
            waiting = null;
        }
        return () => {
            const at = regions.indexOf(region);
            if (at !== -1) {
                regions.splice(at, 1);
            }
        };
    };
    return { announce, register };
};

/** The announcer of the page: provided by withPage() around the route component, or by a PageShell that stands alone. */
export const AnnounceContext = createContext(null);

/** The announcer itself ({announce, register}), for ui/LiveRegion.js and PageShell. */
export const useAnnouncer = () => useContext(AnnounceContext);

/** announce(text) of the page, or null outside of one. */
export const useAnnounce = () => {
    const announcer = useContext(AnnounceContext);
    return announcer ? announcer.announce : null;
};
