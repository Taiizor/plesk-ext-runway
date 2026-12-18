// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Attribute of an element that stays in the page whatever its content does, and that can take the
 * focus (tabindex="-1"): the content area of PageShell. Later overlays mark their own.
 */
export const FOCUS_ANCHOR = 'data-rw-focus-anchor';

const isNowhere = (doc, active) => !active || active === doc.body || active === doc.documentElement || !active.isConnected;

/** The page's focus anchor (the content area of PageShell), or null outside a page. */
export const pageAnchor = (doc = typeof document === 'undefined' ? null : document) => (doc ? doc.querySelector(`[${FOCUS_ANCHOR}]`) : null);

const canTakeFocus = element => Boolean(element) && element.isConnected && typeof element.focus === 'function' && !element.disabled;

/**
 * For a control that may remove itself from the page (the "Retry" of an error that turns into a
 * skeleton): call it with the control before the action, and call the function it returns once
 * the page has its next state. When the control is gone by then and nothing else took the focus,
 * the focus goes to the anchor around the control (or, when that went too, to the page's first
 * anchor) instead of falling back to the document: a keyboard or screen reader user stays in
 * Runway's content, and the next Tab continues from there.
 */
export const keepFocus = control => {
    const doc = control && control.ownerDocument;
    const around = control && typeof control.closest === 'function' ? control.closest(`[${FOCUS_ANCHOR}]`) : null;
    return () => {
        if (!doc || !doc.defaultView || control.isConnected || !isNowhere(doc, doc.activeElement)) {
            return false;
        }
        const anchor = around && around.isConnected ? around : pageAnchor(doc);
        if (!anchor || typeof anchor.focus !== 'function') {
            return false;
        }
        anchor.focus({ preventScroll: true });
        return true;
    };
};

/** The place of an element in the document, whatever is scrolled: the sum of its offsets. */
const documentOffset = element => {
    let top = 0;
    for (let node = element; node; node = node.offsetParent) {
        top += node.offsetTop || 0;
    }
    return top;
};

/**
 * A place that a link names (a task of the address in the console, docs/UI-REDESIGN.md section 6.4)
 * comes into view with the focus once the page around it stops moving: panels above it that read
 * their data after the first paint push it down. `find()` returns the element (null while it is not
 * there yet) and is asked every `stepMs` for up to `tries` steps; once it stood at the same place
 * `stable` times in a row (or at the last step) it is scrolled to the middle of the view and focused,
 * and `onDone(element)` is called (with null when it never came). A focus that the user moved to
 * something else meanwhile is left alone. Until the steps run out, the element that keeps the focus
 * is scrolled back into view when the page moves it again (a scroll of the user's own does not
 * move it in the document). Returns the cleanup.
 */
export const focusWhenSettled = (find, { onDone = null, tries = 30, stepMs = 100, stable = 2 } = {}) => {
    if (typeof document === 'undefined') {
        return () => undefined;
    }
    const before = document.activeElement;
    let timer = null;
    let count = 0;
    let last = null;
    let same = 0;
    let placed = null;
    const show = element => {
        if (typeof element.scrollIntoView === 'function') {
            element.scrollIntoView({ block: 'center' });
        }
    };
    const step = () => {
        if (typeof document === 'undefined' || !document) {
            return;
        }
        count += 1;
        if (placed) {
            // Placed: brought back into view while the page still moves it and it keeps the focus.
            if (document.activeElement !== placed || !placed.isConnected) {
                return;
            }
            const where = documentOffset(placed);
            if (where !== last) {
                last = where;
                show(placed);
            }
        } else {
            const element = find();
            const where = element ? documentOffset(element) : null;
            same = element && where === last ? same + 1 : 0;
            last = where;
            if ((element && same >= stable) || count >= tries) {
                const active = document.activeElement;
                const moved = active !== before && !isNowhere(document, active);
                if (element && !moved && typeof element.focus === 'function') {
                    show(element);
                    element.focus({ preventScroll: true });
                    placed = element;
                }
                if (onDone) {
                    onDone(element);
                }
                if (!placed) {
                    return;
                }
            }
        }
        timer = count < tries ? setTimeout(step, stepMs) : null;
    };
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
};

/** How long returnFocus() watches: TRIES steps of STEP_MS (three seconds). */
const RETURN_TRIES = 30;
const RETURN_STEP_MS = 100;

/**
 * After an overlay closed (docs/UI-REDESIGN.md section 11.1): the library has given the focus back
 * to the element that had it when the overlay opened. Where that went nowhere, because the element
 * is gone or disabled (the button that started a job and waits for it, a "View job" that went with
 * the job's end) or because there was none (an overlay opened by its address), the element that
 * `target()` returns takes the focus. Watched for three seconds, because the element that got the
 * focus back may go only when the page has its next state, and so may the element this gave it to
 * (a card's own button when "Remove" took the card away): then `target()` is asked again. A focus
 * that the user moved elsewhere is left alone. `closing` is the overlay's own dialog: a focus that is still inside it while it
 * animates closed has no place either. Returns the cleanup of the watch.
 */
export const returnFocus = (target, { closing = null, tries = RETURN_TRIES, stepMs = RETURN_STEP_MS } = {}) => {
    if (typeof document === 'undefined') {
        return () => undefined;
    }
    let timer = null;
    let count = 0;
    let held = null;
    const step = () => {
        // The document went away while it was watched (a test's page, a closed frame).
        if (typeof document === 'undefined' || !document) {
            return;
        }
        count += 1;
        const active = document.activeElement;
        const lost = isNowhere(document, active) || Boolean(closing && closing.isConnected && closing.contains(active));
        if (!lost) {
            held = active;
        } else if (held === null || !held.isConnected) {
            const element = target ? target() : null;
            if (canTakeFocus(element)) {
                element.focus();
                held = element;
            }
        }
        timer = count < tries ? setTimeout(step, stepMs) : null;
    };
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
};
