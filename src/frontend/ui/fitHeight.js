// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect } from 'react';

/** Room kept below the content for the vertical margins that the sum of the boxes does not count, in px. */
const MARGIN_PX = 8;

const styleOf = element => window.getComputedStyle(element);

/** Whether an element scrolls its content vertically (the panel's content area does: .pul-layout__content). */
const scrolls = element => {
    const overflow = styleOf(element).overflowY;
    return overflow === 'auto' || overflow === 'scroll';
};

/** The element whose scrolling moves `node`: the nearest ancestor that scrolls, or null for the document. */
export const scrollerOf = node => {
    if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
        return null;
    }
    for (let parent = node ? node.parentElement : null; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
        if (scrolls(parent)) {
            return parent;
        }
    }
    return null;
};

/** The padding and the border at the bottom of a box. */
const bottomEdge = element => {
    const style = styleOf(element);
    return (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0);
};

const inFlow = element => {
    const position = styleOf(element).position;
    return position !== 'fixed' && position !== 'absolute';
};

/**
 * How much of the scrolling content follows `target`, in px: the boxes after it at every level up to
 * `scroller` (the body for the document) and the bottom padding around it (the rest of the tab, the
 * panel's footer). Measured from the boxes, not from where they stand: a footer pushed to the bottom
 * of a short page does not count the free space above it.
 */
export const contentAfter = (target, scroller = null) => {
    const stop = scroller || document.body;
    let total = 0;
    for (let node = target; node && node !== stop && node.parentElement; node = node.parentElement) {
        for (let next = node.nextElementSibling; next; next = next.nextElementSibling) {
            if (inFlow(next)) {
                total += next.getBoundingClientRect().height;
            }
        }
        total += bottomEdge(node.parentElement);
    }
    return total;
};

/**
 * The height that lets `target` end where the content that follows it still fits into the visible
 * part of its scrolling area (the panel's content area, or the window; never below the window's
 * first screen), in px (at least 0), whatever stands above it (banners of the page and of the panel)
 * and wherever the area or the page is scrolled now.
 */
export const fittingHeight = (target, scroller = scrollerOf(target)) => {
    const box = target.getBoundingClientRect();
    // In the coordinates of the page scrolled to its start: the first screen.
    const page = window.pageYOffset || 0;
    let bottom = window.innerHeight;
    let top = box.top + page;
    if (scroller) {
        // An area that grows with its content (a narrow window, where the page scrolls) ends at the window's bottom.
        bottom = Math.min(bottom, scroller.getBoundingClientRect().top + page + scroller.clientTop + scroller.clientHeight);
        top += scroller.scrollTop;
    }
    return Math.max(0, Math.floor(bottom - top - contentAfter(target, scroller) - MARGIN_PX));
};

/**
 * Keeps the CSS property `property` of the element of `ref` at the height that lets its descendant
 * `selector` fill the visible area (fittingHeight()): measured when it shows and again when the
 * window, the scrolling area or anything around the element changes size (a banner above it that
 * comes or goes). The stylesheet uses the property with its own minimum and a fallback.
 */
export const useFitHeight = (ref, selector, property) => {
    useEffect(() => {
        const node = ref.current;
        if (!node || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
            return undefined;
        }
        const raf = typeof window.requestAnimationFrame === 'function' && typeof window.cancelAnimationFrame === 'function';
        let frame = null;
        const fit = () => {
            frame = null;
            const target = node.querySelector(selector);
            if (target && target.isConnected) {
                node.style.setProperty(property, `${fittingHeight(target)}px`);
            }
        };
        const later = () => {
            if (frame === null) {
                frame = raf ? window.requestAnimationFrame(fit) : setTimeout(fit, 16);
            }
        };
        fit();
        window.addEventListener('resize', later);
        let observer = null;
        if (typeof window.ResizeObserver === 'function') {
            observer = new window.ResizeObserver(later);
            const scroller = scrollerOf(node);
            for (let parent = node.parentElement; parent && parent !== scroller && parent !== document.body; parent = parent.parentElement) {
                observer.observe(parent);
            }
            observer.observe(scroller || document.body);
        }
        return () => {
            window.removeEventListener('resize', later);
            if (observer) {
                observer.disconnect();
            }
            if (frame !== null && raf) {
                window.cancelAnimationFrame(frame);
            } else if (frame !== null) {
                clearTimeout(frame);
            }
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
};
