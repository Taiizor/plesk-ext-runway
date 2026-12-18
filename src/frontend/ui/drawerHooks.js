// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { barsTooTall, focusCardButton, focusFirstField, footerOf, isShortcut, matchBackground, padScroll, staticBars } from './drawerParts';

/**
 * The behaviour of ui/CardDrawer.js that lives outside its markup (docs/UI-REDESIGN.md sections
 * 5.6 and 9.2), as hooks: the focus contract, the keyboard shortcut and the bar rule. `content`
 * is a ref to an element inside the drawer's body.
 */

/**
 * The first field when the drawer opens; after it closed, the card's own button where the opener is
 * gone, and `fallback()` (then the page's content area) where the card went too.
 */
export const useDrawerFocus = (isOpen, cardId, content, fallback = null) => {
    const shown = useRef(false);
    const latest = useRef(fallback);
    latest.current = fallback;
    useEffect(() => {
        if (isOpen) {
            shown.current = true;
            return focusFirstField(() => content.current);
        }
        const closing = content.current && typeof content.current.closest === 'function' ? content.current.closest('[role="dialog"]') : null;
        return shown.current ? focusCardButton(cardId, closing, () => (latest.current ? latest.current() : null)) : undefined;
    }, [isOpen, cardId, content]);
};

/**
 * Ctrl+S / Cmd+S inside the open drawer: the browser's "Save page" never opens, in a read-only
 * drawer neither; the save goes through `beforeShortcut(state)` first (the restart confirmation)
 * when there is one, and a confirmation that fails counts as "no". `latest` is a ref to {save,
 * mode, canSend, state, explain} of the drawer's last render: `mode` is what the primary button
 * sends (primaryMode() of ui/ApplyButton.js), `explain()` says why nothing can be sent now
 * (nothing changed, a field is invalid, a save is on its way, a deployment runs); a read-only
 * drawer passes null.
 */
export const useSaveShortcut = (active, content, latest, beforeShortcut) => {
    useEffect(() => {
        if (!active) {
            return undefined;
        }
        const onKey = event => {
            const dialog = content.current ? content.current.closest('[role="dialog"]') : null;
            if (!isShortcut(event) || !dialog || !dialog.contains(event.target)) {
                return;
            }
            event.preventDefault();
            const current = latest.current;
            if (!current) {
                return;
            }
            if (!current.canSend) {
                current.explain();
                return;
            }
            Promise.resolve()
                .then(() => (beforeShortcut ? beforeShortcut(current.state) : true))
                .then(go => {
                    if (go) {
                        current.save(current.mode);
                    }
                }, () => null);
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, [active, content, latest, beforeShortcut]);
};

/**
 * The bar rule (section 9.2): the effect line sticks to the bottom of the drawer's scrolled body
 * and a focused field is never under it; where the footer and the line would take too much of a
 * low window, both scroll with the content. Returns whether they do ("flat").
 *
 * Measured whenever the bars can have grown or shrunk: after every render of the drawer (the
 * first change brings the effect line and "Save, restart later"), when the footer or the line
 * changes its size for another reason (a ResizeObserver: wrapping, a font that arrives), and when
 * the window changes. Before the browser paints, so a too tall bar is never shown sticking. The
 * effect line takes the drawer's own background (matchBackground(): the panel's dark theme).
 */
export const useDrawerBars = (isOpen, content, bar) => {
    const [flat, setFlat] = useState(false);
    const latest = useRef(null);
    latest.current = { flat, isOpen };
    const watch = useRef(null);
    if (!watch.current) {
        watch.current = {
            observer: null,
            watched: [],
            measure: () => {
                if (latest.current.isOpen && typeof window !== 'undefined') {
                    setFlat(barsTooTall(content.current, bar.current, latest.current.flat));
                }
            },
            // The footer and the effect line of now (the library may render its footer anew).
            observe: () => {
                const { observer } = watch.current;
                const now = [footerOf(content.current), bar.current].filter(Boolean);
                if (!observer || (now.length === watch.current.watched.length && now.every((element, index) => element === watch.current.watched[index]))) {
                    return;
                }
                observer.disconnect();
                now.forEach(element => observer.observe(element));
                watch.current.watched = now;
            },
        };
    }
    // Before the browser paints: the effect line that a render just added is measured before it is shown sticking.
    useLayoutEffect(() => {
        if (!isOpen || typeof window === 'undefined') {
            return undefined;
        }
        const current = watch.current;
        const onChange = () => current.measure();
        const Observer = window.ResizeObserver;
        current.observer = typeof Observer === 'function' ? new Observer(onChange) : null;
        current.watched = [];
        window.addEventListener('resize', onChange);
        // Once more after the library has laid out what it renders after opening.
        const timer = setTimeout(() => {
            current.observe();
            current.measure();
        }, 0);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('resize', onChange);
            if (current.observer) {
                current.observer.disconnect();
            }
            current.observer = null;
            current.watched = [];
        };
    }, [isOpen]);
    useLayoutEffect(() => {
        if (isOpen) {
            watch.current.observe();
            watch.current.measure();
        }
    });
    useEffect(() => {
        if (isOpen) {
            staticBars(content.current, flat);
            padScroll(bar.current);
            matchBackground(bar.current);
        }
    });
    return flat;
};
