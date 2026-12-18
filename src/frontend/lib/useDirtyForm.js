// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useMemo, useRef, useState } from 'react';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** A text that is equal for equal values, whatever the order of an object's keys. */
const stable = value => {
    if (Array.isArray(value)) {
        return `[${value.map(stable).join(',')}]`;
    }
    if (isObject(value)) {
        return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
    }
    return value === undefined ? 'null' : JSON.stringify(value);
};

/** The path of a field name as the library Form reads it: "workers[0][name]" is ["workers", "0", "name"]. */
export const namePath = name => String(name).replace(/]/g, '').split('[');

/**
 * The values with one field changed, where the field may be a path into a list or an object
 * ("workers[0][name]", the names the library Form gives fields of a list). Nothing is changed in
 * place: every list and object on the way is copied; a step that does not exist yet is created (a
 * list for a numeric step, an object otherwise).
 */
export const setPath = (values, name, value) => {
    const path = namePath(name);
    const step = (current, index) => {
        if (index === path.length) {
            return value;
        }
        const key = path[index];
        const numeric = /^\d+$/.test(key);
        let copy;
        if (Array.isArray(current)) {
            copy = current.slice();
        } else if (isObject(current)) {
            copy = { ...current };
        } else {
            copy = numeric ? [] : {};
        }
        const slot = numeric && Array.isArray(copy) ? Number(key) : key;
        copy[slot] = step(copy[slot], index + 1);
        return copy;
    };
    return step(values, 0);
};

/** Whether two sets of values hold the same (compared by content). */
export const sameValues = (a, b) => a === b || stable(a) === stable(b);

/**
 * The fields whose value differs between two sets of values, by content, in the order of
 * `after` (then the fields only `before` has). The default of useDirtyForm; a host of card forms
 * passes changedFields() of lib/saveModel.js instead, which compares the way the server does.
 */
export const changedNames = (before, after) => {
    const prev = isObject(before) ? before : {};
    const next = isObject(after) ? after : {};
    const names = Object.keys(next).concat(Object.keys(prev).filter(name => !Object.prototype.hasOwnProperty.call(next, name)));
    return names.filter(name => stable(prev[name]) !== stable(next[name]));
};

/** The groups (cards, sections) that own at least one changed field: `groups` is {id: [field, ...]}, the result keeps its order. */
export const dirtyGroups = (changed, groups) => (isObject(groups)
    ? Object.keys(groups).filter(id => (groups[id] || []).some(field => changed.indexOf(field) !== -1)) : []);

/**
 * The state of the form after the page brought new server values (a poll, a reload): a clean
 * form follows them, a dirty form keeps what the user typed and is compared against the new
 * values from then on (docs/UI-REDESIGN.md section 8.5). `state` and the result:
 * {seen, base, values}: `seen` is the server's values as the page last passed them, `base` what
 * the form is compared with (the same, until commit() moves it ahead of the page after a save).
 */
export const followInitial = (state, initial, changed = changedNames) => {
    const seen = state.seen === undefined ? state.base : state.seen;
    if (sameValues(seen, initial)) {
        return state;
    }
    return changed(state.base, state.values).length === 0
        ? { seen: initial, base: initial, values: initial }
        : { seen: initial, base: initial, values: state.values };
};

/**
 * Initial against current values of a form and the list of changed fields
 * (docs/UI-REDESIGN.md section 9.5). One instance per host: the page level of the console, or a
 * single card in a drawer.
 *
 *   const form = useDirtyForm(initial, { changed: changedFields, groups: { env: ['env'], health: [...] } });
 *
 * - initial: the values the server has. They may be a new object on every render: only their
 *   content counts. When it changes, followInitial() decides.
 * - changed(before, after): the names of the fields that differ (default: changedNames()).
 * - groups: {id: [field, ...]}: which card or section a field belongs to.
 * - follow(state, initial, changed): what new server values do to the state (default:
 *   followInitial(); the console's page-level form keeps only the user's changed fields on top of
 *   them, lib/consoleForm.js followConsole()).
 *
 * Returns {values, initial, changed, dirty, dirtyGroups, set(name, value), patch(values),
 * replace(values or function), reset(), commit(values), rebase(base)}: reset() is "Discard" (back
 * to the server's values), commit() makes values the new baseline after a save (the given ones,
 * the server's answer, or the current ones), without waiting for the next poll; rebase() moves only
 * the baseline (the bar of the console after a save of some of its sections: the others stay
 * changed).
 */
export const useDirtyForm = (initial, { changed = changedNames, groups = null, follow = followInitial } = {}) => {
    const [state, setState] = useState(() => ({ seen: initial, base: initial, values: initial }));
    const compare = useRef(changed);
    compare.current = changed;

    // New server values: derived during render, so that no frame shows the old comparison.
    const followed = follow(state, initial, changed);
    if (followed !== state) {
        setState(followed);
    }
    const current = followed;

    const replace = useCallback(update => setState(prev => {
        const values = typeof update === 'function' ? update(prev.values) : update;
        return values === prev.values ? prev : { ...prev, values };
    }), []);
    const set = useCallback((name, value) => replace(values => ({ ...values, [name]: value })), [replace]);
    const patch = useCallback(more => replace(values => ({ ...values, ...more })), [replace]);
    const reset = useCallback(() => setState(prev => ({ ...prev, values: prev.base })), []);
    const commit = useCallback(saved => setState(prev => {
        const values = saved === undefined ? prev.values : saved;
        return { ...prev, base: values, values };
    }), []);
    const rebase = useCallback(update => setState(prev => {
        const base = typeof update === 'function' ? update(prev.base) : update;
        return base === prev.base ? prev : { ...prev, base };
    }), []);

    const names = useMemo(() => compare.current(current.base, current.values), [current.base, current.values]);
    const groupIds = useMemo(() => dirtyGroups(names, groups), [names, groups]);

    return {
        values: current.values,
        initial: current.base,
        changed: names,
        dirty: names.length > 0,
        dirtyGroups: groupIds,
        set,
        patch,
        replace,
        reset,
        commit,
        rebase,
    };
};

export default useDirtyForm;
