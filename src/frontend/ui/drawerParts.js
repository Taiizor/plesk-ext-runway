// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useLeaveGuard } from '../lib/useLeaveGuard';
import { useUrlState } from '../lib/useUrlState';
import { pageAnchor, returnFocus } from './focus';

/**
 * The pieces of ui/CardDrawer.js that have no markup of their own (docs/UI-REDESIGN.md sections
 * 2.2 and 5.6): the `card` parameter, the registration with the leave guard, the focus contract,
 * the keyboard shortcut and the split of a failed save's errors.
 */

/**
 * The `card` parameter of a page as a drawer: {card, open(id), close({force})}. Opening pushes
 * exactly one history entry; closing goes back over it, or replaces the entry of a deep link, so
 * Back closes the drawer and nothing else. `params` is the page's table of URL_PARAMS (domain or
 * settings). `force` is for a close the user has decided already (saved, or "Leave" in the
 * library's question): the leave guard lets it through.
 */
export const useCardParam = params => {
    const [url, setUrl] = useUrlState(params);
    const open = useCallback(id => setUrl({ card: id }), [setUrl]);
    const close = useCallback(({ force = false } = {}) => setUrl({ card: null }, { force }), [setUrl]);
    return { card: url.card, open, close };
};

/** The parameter whose change takes a card drawer off the screen, for the leave guard. */
const CARD_PARAMS = ['card'];

/**
 * The open drawer's registration with the leave guard (lib/useLeaveGuard.js), mounted exactly
 * while the drawer is open: Back with unsaved changes asks "Leave without saving?", and a drawer
 * that goes away dirty without anybody choosing to leave keeps its values as a draft, which comes
 * back by itself after a Back the guard took back, or is offered when the drawer opens again.
 * `handle` receives the guard ({settle, restoreDraft, discardDraft}), `onDraft` whether a draft is
 * offered.
 */
export const DrawerGuard = ({ handle, dirty, draftKey, values, restore, onDraft }) => {
    const guard = useLeaveGuard(dirty, { params: CARD_PARAMS, draft: { key: draftKey, values, restore } });
    useEffect(() => {
        handle.current = guard;
    });
    useEffect(() => {
        onDraft(guard.draft);
    }, [guard.draft, onDraft]);
    useEffect(() => () => {
        handle.current = null;
        onDraft(false);
    }, [handle, onDraft]);
    return null;
};

DrawerGuard.propTypes = {
    handle: PropTypes.shape({ current: PropTypes.any }).isRequired,
    dirty: PropTypes.bool.isRequired,
    draftKey: PropTypes.string.isRequired,
    values: PropTypes.object,
    restore: PropTypes.func.isRequired,
    onDraft: PropTypes.func.isRequired,
};

/** The form controls a drawer can open on: no hidden inputs, not the library's hidden submit image. */
const FIELDS = 'input:not([type="hidden"]):not([type="image"]):not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled])';
const TRIES = 40;
const STEP_MS = 25;

/**
 * Puts the focus on the first field of an opening drawer, once the library has moved it into the
 * drawer (it focuses the dialog itself). Nothing happens when the focus is on a field already.
 * `content` returns the element inside the drawer's body. Returns the cleanup of the timer.
 */
export const focusFirstField = content => {
    let timer = null;
    let tries = 0;
    const step = () => {
        tries += 1;
        const inside = content();
        const dialog = inside && typeof inside.closest === 'function' ? inside.closest('[role="dialog"]') : null;
        const active = document.activeElement;
        const ready = Boolean(inside) && (!dialog || dialog === active || dialog.contains(active));
        if (!ready) {
            timer = tries < TRIES ? setTimeout(step, STEP_MS) : null;
            return;
        }
        if (active && active !== dialog && (dialog || inside).contains(active) && typeof active.matches === 'function' && active.matches(FIELDS)) {
            return;
        }
        const field = (dialog || inside).querySelector(FIELDS);
        if (field) {
            field.focus();
        }
    };
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
};

/**
 * After a drawer closed: the library has returned the focus to the element that opened it. Where
 * that element is gone (the checklist item that was done, a button the save replaced) or never
 * existed (a drawer opened by its address), the card's own button takes the focus: the element
 * with data-rw-card="<id>" (returnFocus() of ui/focus.js: watched for three seconds, a focus the
 * user moved elsewhere is left alone). Where the card went too (the danger zone of an application
 * that was removed), the element `fallback()` returns takes it, else the page's content area.
 * `closing` is the drawer's own dialog: a focus that is still inside it while it animates closed is
 * a focus without a place.
 */
export const focusCardButton = (id, closing = null, fallback = null) => returnFocus(
    () => (id ? Array.from(document.querySelectorAll('[data-rw-card]')).filter(node => node.getAttribute('data-rw-card') === id)[0] || null : null)
        || (typeof fallback === 'function' ? fallback() : null) || pageAnchor(),
    { closing },
);

/**
 * Keeps a focused field out from under the sticky effect line (WCAG 2.4.11, docs/UI-REDESIGN.md
 * section 9.2): the scroll container around `bar` (the first ancestor that scrolls) gets the bar's
 * height as its scroll-padding at the end, so focusing or scrolling to a field leaves room for
 * it. A bar that is not sticky (a low window, ui/styles.js) needs none.
 */
export const padScroll = bar => {
    const scroller = scrollerOf(bar);
    if (!scroller) {
        return;
    }
    const sticky = window.getComputedStyle(bar).position === 'sticky';
    scroller.style.scrollPaddingBlockEnd = sticky ? `${Math.ceil(bar.getBoundingClientRect().height)}px` : '';
};

/**
 * The sticky effect line covers what scrolls under it, so it has a background of its own, and it
 * must be the drawer's: the panel's dark theme gives the drawer a colour that no variable exposes
 * (Plesk 18.0.83: a filter over the page, and a grey drawer under it), so the line in --rw-surface
 * stood out as a dark band. The line takes the computed background of the first element around it
 * that has one; without one, the stylesheet's stays.
 */
export const matchBackground = bar => {
    if (!bar || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
        return;
    }
    let node = bar.parentElement;
    while (node) {
        const colour = window.getComputedStyle(node).backgroundColor || '';
        if (colour && colour !== 'transparent' && !/^rgba\([^)]*,\s*0\)$/.test(colour)) {
            bar.style.backgroundColor = colour;
            return;
        }
        node = node.parentElement;
    }
    bar.style.backgroundColor = '';
};

/**
 * The first ancestor of an element that scrolls: the body of the drawer (found by its style, not by
 * the library's class names). `stop` ends the search before it: the drawer's own box (its dialog),
 * which holds the body and is sized by the library, is never the body.
 */
const scrollerOf = (element, stop = null) => {
    if (!element || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
        return null;
    }
    let node = element.parentElement;
    while (node && node !== stop && !/(auto|scroll)/.test(window.getComputedStyle(node).overflowY || '')) {
        node = node.parentElement;
    }
    return node === stop ? null : node;
};

/** How far below the quarter the bars must shrink before flat bars stick again: no flicker at the edge. */
export const BAR_SLACK = 8;

/** The library's footer of the drawer around `content` (the form's buttons), or null. */
export const footerOf = content => {
    const dialog = content && typeof content.closest === 'function' ? content.closest('[role="dialog"]') : null;
    return dialog ? dialog.querySelector('footer') : null;
};

/**
 * Whether the drawer's bars have to scroll with its content (the bar rule of section 9.2): in a
 * window lower than 480 px, or when the footer and the sticky effect line together would take
 * more than a quarter of the window. `flat`: whether they scroll now; they stick again only once
 * they are BAR_SLACK px under the quarter, so that a change of a pixel does not switch back and
 * forth.
 */
export const barsTooTall = (content, bar, flat = false) => {
    if (typeof window === 'undefined' || !content || typeof content.closest !== 'function') {
        return false;
    }
    const height = window.innerHeight || 0;
    if (height && height < 480) {
        return true;
    }
    const footer = footerOf(content);
    const taken = (footer ? footer.getBoundingClientRect().height : 0) + (bar ? bar.getBoundingClientRect().height : 0);
    return Boolean(height) && taken > height / 4 - (flat ? BAR_SLACK : 0);
};

/**
 * Lets the whole drawer scroll as one, with the effect line and the footer as its last elements
 * (`on`), or gives the library's own layout back: the drawer's body stops being a scroll
 * container of its own, and the drawer's box around it (which scrolls) holds everything.
 *
 * Called after every render: the body made static before is the one that stays static. Looking
 * for a scroller again would find the next one out, the drawer's box itself, which is a flex item
 * of the overlay's row: `flex: none` there took its width from the library (510 or 640 px, shrunk
 * to the window) and sized it to its widest line, wider than a low or narrow window, with nothing
 * left to scroll it (the review of WP2.3). The search therefore stops at the dialog.
 */
export const staticBars = (content, on) => {
    const marked = content && typeof content.closest === 'function' ? content.closest('[data-rw-static-scroller]') : null;
    const dialog = content && typeof content.closest === 'function' ? content.closest('[role="dialog"]') : null;
    const scroller = on ? (marked || scrollerOf(content, dialog)) : marked;
    if (!scroller) {
        return;
    }
    scroller.style.overflow = on ? 'visible' : '';
    scroller.style.flex = on ? 'none' : '';
    if (on) {
        scroller.setAttribute('data-rw-static-scroller', '');
    } else {
        scroller.removeAttribute('data-rw-static-scroller');
    }
    if (scroller.parentElement) {
        scroller.parentElement.style.maxBlockSize = on ? 'none' : '';
    }
};

/**
 * Names the library's own controls inside a drawer with their context (the review of WP3.2): the
 * "Show description" icon of a field with a full description says which field
 * ("Show description Static paths"), and the collapse button of a collapsible Section is named by
 * the section's title ("More options", its state is aria-expanded) instead of a bare "Expand".
 * The library takes no props for either: their ids and aria-labelledby are set on its elements
 * (React leaves attributes it does not manage alone). `prefix`: a unique id prefix of the drawer.
 */
let named = 0;
export const nameLibraryControls = (root, prefix) => {
    if (!root || typeof root.querySelectorAll !== 'function') {
        return;
    }
    const idOf = (element, kind) => {
        if (!element.id) {
            named += 1;
            element.id = `${prefix}-${kind}-${named}`;
        }
        return element.id;
    };
    Array.from(root.querySelectorAll('.pul-form-field__full-description')).forEach(holder => {
        const control = holder.querySelector('[aria-label]');
        const label = holder.parentElement ? holder.parentElement.querySelector('label') : null;
        if (control && label && label.textContent.trim()) {
            control.setAttribute('aria-labelledby', `${idOf(control, 'info')} ${idOf(label, 'label')}`);
        }
    });
    Array.from(root.querySelectorAll('.pul-section__control-button--collapse')).forEach(control => {
        const header = typeof control.closest === 'function' ? control.closest('.pul-section__header') : null;
        const title = header ? header.querySelector('.pul-section__title') : null;
        if (title && title.textContent.trim()) {
            control.setAttribute('aria-labelledby', idOf(title, 'section'));
        }
    });
};

/** Ctrl+S, or Cmd+S on a Mac (the letter, or the key where a layout puts another letter there). */
export const isShortcut = event => Boolean(event) && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
    && (event.key === 's' || event.key === 'S' || event.code === 'KeyS');

/** The field a name of the library Form belongs to: "workers" for "workers[0][name]". */
export const baseName = name => String(name).replace(/\[.*$/, '');

/** The value of a field by its name as the library Form names it ("workers[0][name]"), or undefined. */
export const valueAt = (values, name) => String(name).replace(/]/g, '').split('[')
    .reduce((current, key) => (current !== null && typeof current === 'object' ? current[key] : undefined), values);

/**
 * The fields whose client errors (`validate` of CardDrawer) a drawer shows, after the change of the
 * field `name` from the values `before` to `after` (docs/UI-REDESIGN.md section 4.5: on blur, and
 * as the user types; never on a field the user has not reached yet): the fields of `prev`, the
 * changed field itself, and a field that was there before and whose check this change broke (the
 * health check's switch when its path is emptied). The fields of a row that a change of the whole
 * list adds ("Add process") are not among them: their checks show once they are typed in or left,
 * or after a save was tried. A list that lost or moved rows takes its rows' fields along by row
 * (a row keeps its identity in the list), so the next row does not inherit a removed row's state.
 */
export const touchedAfter = (prev, name, before, after, validate = null) => {
    const key = String(name);
    const prefix = `${key}[`;
    const was = valueAt(before, key);
    const now = valueAt(after, key);
    let touched = Array.isArray(prev) ? prev : [];
    if (Array.isArray(was) && Array.isArray(now)) {
        touched = [];
        (Array.isArray(prev) ? prev : []).forEach(field => {
            if (field.indexOf(prefix) !== 0) {
                touched.push(field);
                return;
            }
            const rest = field.slice(prefix.length);
            const close = rest.indexOf(']');
            const index = close > 0 ? Number(rest.slice(0, close)) : NaN;
            const moved = Number.isInteger(index) && index < was.length ? now.indexOf(was[index]) : -1;
            if (moved !== -1) {
                touched.push(`${prefix}${moved}${rest.slice(close)}`);
            }
        });
    }
    const add = [key];
    if (typeof validate === 'function') {
        const old = validate(before) || {};
        const fresh = validate(after) || {};
        Object.keys(fresh).forEach(field => {
            if (!Object.prototype.hasOwnProperty.call(old, field) && field.indexOf(prefix) !== 0 && valueAt(before, field) !== undefined) {
                add.push(field);
            }
        });
    }
    add.forEach(field => {
        if (touched.indexOf(field) === -1) {
            touched = touched.concat(field);
        }
    });
    return touched;
};

/**
 * Field errors keyed by field name ({"workers[0][name]": {e0: "..."}}) in the shape the library Form
 * looks them up in, a path into an object ({workers: {0: {name: {e0: "..."}}}}); a plain name stays
 * as it is. The errors of a list itself ("workers") and of its rows go into the same object: the
 * rows under their index, the list's own messages under their keys.
 */
export const nestErrors = errors => {
    const result = {};
    Object.keys(errors || {}).forEach(name => {
        const path = String(name).replace(/]/g, '').split('[');
        let node = result;
        path.forEach((key, index) => {
            if (index === path.length - 1) {
                node[key] = { ...(node[key] && typeof node[key] === 'object' ? node[key] : {}), ...errors[name] };
                return;
            }
            node[key] = node[key] && typeof node[key] === 'object' ? node[key] : {};
            node = node[key];
        });
    });
    return result;
};

/**
 * The `errors` of a library Form as one object per failure (docs/UI-REDESIGN.md section 8.3). The
 * library puts the focus on the first field with an error whenever its `errors` object is another
 * one, so an object made anew on every render takes the focus away from the field the user types in,
 * also in another section (the review of WP5.2). `keys` name the failure (a counter, the error,
 * whether a save was tried): while they stay the same the object keeps its identity and its content
 * follows `nested` in place (an error goes when its field changes); new keys make a new object, and
 * the library takes the focus to the first field with an error once.
 */
export const useErrorBox = (keys, nested) => {
    const box = useRef({ keys: null, value: {} });
    const before = box.current.keys;
    const same = Array.isArray(before) && before.length === keys.length && keys.every((key, index) => key === before[index]);
    if (!same) {
        box.current = { keys, value: nested };
    } else {
        Object.keys(box.current.value).forEach(name => {
            delete box.current.value[name];
        });
        Object.assign(box.current.value, nested);
    }
    return box.current.value;
};

/**
 * Where the errors of a failed save go: {fields, inForm, notice, title}. Field errors of the
 * card's own fields go under the fields (the library Form's format, `toForm`); every other one,
 * and a failure without field errors, is a notice at the top of the drawer. `title` is the locale
 * key of the notice's own sentence: "Please correct the highlighted fields." while a field of the
 * drawer shows an error, the generic "Runway could not complete the request." for a message
 * without a code (its text is folded under "Technical details"), none for a coded message, which
 * is a sentence of its own, and none for the errors of fields outside the drawer, which are
 * sentences of the server's (section 8.3).
 *
 * `cleared`: the fields the user changed since the failure. A field's error clears when the field
 * changes (section 8.3); once no field of the drawer has one left, the notice keeps only what
 * belongs to no field here, and goes when there is nothing.
 */
export const splitErrors = (error, fields, toForm, cleared = []) => {
    const none = { fields: {}, inForm: false, notice: null, title: null };
    if (!error) {
        return none;
    }
    const all = toForm(error);
    const names = Object.keys(all);
    if (!names.length) {
        return { fields: {}, inForm: false, notice: { error, text: null }, title: error.code ? null : 'Ui.helperError' };
    }
    const own = Array.isArray(fields) ? fields : [];
    const changed = Array.isArray(cleared) ? cleared : [];
    const inForm = {};
    const elsewhere = [];
    names.forEach(name => {
        // A field of a list ("workers[0][name]") belongs to the list's field; a change of the whole list clears it too.
        const base = baseName(name);
        if (own.indexOf(base) === -1) {
            Object.keys(all[name]).forEach(key => elsewhere.push(all[name][key]));
        } else if (changed.indexOf(name) === -1 && changed.indexOf(base) === -1) {
            inForm[name] = all[name];
        }
    });
    const highlighted = Object.keys(inForm).length > 0;
    if (!highlighted && !elsewhere.length) {
        return none;
    }
    return {
        fields: inForm,
        inForm: highlighted,
        notice: { error: null, text: elsewhere.length ? elsewhere.join(' ') : null },
        title: highlighted ? 'Common.fixErrors' : null,
    };
};
