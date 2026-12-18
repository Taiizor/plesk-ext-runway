// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';

/** The bars that stick at the end of each scroll container, with the room each one takes. */
const rooms = new Map();

const apply = scroller => {
    const own = rooms.get(scroller);
    const most = own ? Math.max(0, ...own.values()) : 0;
    scroller.style.scrollPaddingBlockEnd = most ? `${most}px` : '';
    if (own && !own.size) {
        rooms.delete(scroller);
    }
};

/**
 * Keeps room at the end of a scroll container for a bar that sticks there (docs/UI-REDESIGN.md
 * section 9.2, WCAG 2.4.11): its scroll-padding-block-end is the height of the tallest such bar,
 * so a field that takes the focus is scrolled above the bars, never under them. `key` names the
 * bar (one entry each: the console's save bar and the action bar of a narrow window can stick at
 * the same time); `height` 0 takes its room back. Returns the function that removes the entry.
 */
export const padEnd = (scroller, key, height) => {
    if (!scroller || !scroller.style) {
        return () => null;
    }
    if (!rooms.has(scroller)) {
        rooms.set(scroller, new Map());
    }
    rooms.get(scroller).set(key, Math.max(0, Math.ceil(height || 0)));
    apply(scroller);
    return () => {
        const own = rooms.get(scroller);
        if (own) {
            own.delete(key);
            apply(scroller);
        }
    };
};

/** The element the page scrolls in around an element: the first ancestor that scrolls, else the document's (the save bar's too). */
export const scrollerOf = element => {
    if (!element || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
        return null;
    }
    let node = element.parentElement;
    while (node && node !== document.body && node !== document.documentElement && !/(auto|scroll)/.test(window.getComputedStyle(node).overflowY || '')) {
        node = node.parentElement;
    }
    return node && node !== document.body ? node : (document.scrollingElement || document.documentElement);
};

/**
 * The action bar of the application page below 768 px (the hero's actions, docs/UI-REDESIGN.md
 * sections 5.3 and 9.2): it sticks at the end of the window and keeps its room there while it
 * sticks (padEnd()); in a window lower than 480 px it is the last element of the page instead.
 * Measured after every render, on every resize of the window (a rotation, a zoom: the bar may
 * stick or not, wrap or not) and of the bar itself.
 */
const ActionBar = ({ children }) => {
    const node = useRef(null);
    const key = useRef({});
    const measure = useRef(null);
    useEffect(() => {
        const bar = node.current;
        if (!bar || typeof window === 'undefined') {
            return undefined;
        }
        let scroller = null;
        let drop = () => null;
        measure.current = () => {
            const next = scrollerOf(bar);
            if (next !== scroller) {
                drop();
                drop = () => null;
                scroller = next;
            }
            if (scroller) {
                const sticky = window.getComputedStyle(bar).position === 'sticky' && bar.getClientRects().length > 0;
                drop = padEnd(scroller, key.current, sticky ? bar.getBoundingClientRect().height : 0);
            }
        };
        const run = () => measure.current && measure.current();
        run();
        window.addEventListener('resize', run);
        const Observer = window.ResizeObserver;
        const observer = typeof Observer === 'function' ? new Observer(run) : null;
        if (observer) {
            observer.observe(bar);
        }
        return () => {
            window.removeEventListener('resize', run);
            if (observer) {
                observer.disconnect();
            }
            measure.current = null;
            drop();
        };
    }, []);
    // A new label or another number of buttons: measured again after the render.
    useEffect(() => {
        if (measure.current) {
            measure.current();
        }
    });
    return <div className="rw-app__actionbar" data-rw-actionbar="" ref={node}>{children}</div>;
};

ActionBar.propTypes = {
    children: PropTypes.node,
};

export default ActionBar;
