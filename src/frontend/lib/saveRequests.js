// Copyright 2026 Taiizor. Licensed under the MIT License.

import { hasModel } from './saveEffect';
import { apiValue, changedFields, policyPaths } from './saveValues';
import { scheduleList } from './schedules';

/**
 * The request bodies of a save (docs/UI-REDESIGN.md section 7.7): one dirty card of a drawer or
 * all dirty cards of the save bar become at most one request per endpoint, with the card's own
 * changed fields, its accepted linked fields and nothing else. Pure functions.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

/** Commands that App::update() changes by itself on a runtime change unless the request carries them. */
const SERVER_FOLLOWS = ['buildCmd', 'startCmd'];

const OPTION_NUMBERS = ['history_limit', 'min_free_mb', 'release_limit', 'release_max_mb'];
const OPTION_PATHS = ['shared_paths', 'exclude_paths'];

/** An option of api/app/operations as the helper takes it: numbers as numbers, path lists as lists. */
const optionValue = (key, value) => {
    if (OPTION_NUMBERS.indexOf(key) !== -1) {
        const raw = text(value).trim();
        return /^\d+$/.test(raw) ? parseInt(raw, 10) : raw;
    }
    if (OPTION_PATHS.indexOf(key) !== -1) {
        return (Array.isArray(value) ? value : text(value).split(/\r?\n/)).map(item => text(item).trim()).filter(Boolean);
    }
    return value;
};

/** The endpoints in the order the save bar sends them: the store-only one can never be refused because of the other. */
const ORDER = ['app/operations', 'app/save', 'app/schedules', 'app/isolation'];

/**
 * One dirty card as the engine takes it: {card: {id, endpoint, fields}, before, after, accepted,
 * kept}. before and after hold the card's own fields; accepted: the proposals of lib/follow.js
 * the user accepted ([{field, to}], for fields of other cards); kept: the fields of optional
 * proposals whose current value the user chose to keep ({field: current value}).
 */
const cardChanges = edit => {
    const card = isObject(edit.card) ? edit.card : {};
    const own = changedFields(edit.before, edit.after, card.fields);
    const values = {};
    own.forEach(field => {
        values[field] = edit.after[field];
    });
    (Array.isArray(edit.accepted) ? edit.accepted : []).forEach(item => {
        if (item && typeof item.field === 'string' && own.indexOf(item.field) === -1) {
            values[item.field] = item.to;
        }
    });
    if (card.endpoint === 'app/save') {
        // A value that must not be sent (variables nobody could read) is no change of the save.
        Object.keys(values).filter(field => apiValue(field, values[field]) === undefined).forEach(field => {
            delete values[field];
        });
    }
    return { card, own, values, kept: isObject(edit.kept) ? edit.kept : {} };
};

/**
 * The fields a set of dirty cards changes on api/app/save, linked fields included, in the order
 * they would be sent: what the effect line of a drawer (one card) or of the save bar (all of
 * them) is computed from.
 */
export const saveFields = edits => {
    const fields = [];
    (Array.isArray(edits) ? edits : []).forEach(edit => {
        const change = cardChanges(edit);
        if (change.card.endpoint !== 'app/save') {
            return;
        }
        Object.keys(change.values).forEach(field => {
            if (fields.indexOf(field) === -1) {
                fields.push(field);
            }
        });
    });
    return fields;
};

/**
 * The requests of a save: [{endpoint, body, cards}], at most one per endpoint, operations first.
 *
 * - api/app/save: the changed own fields of every card plus the accepted linked fields, and
 *   nothing else, so two cards never overwrite each other unseen. `apply` (mode: "auto" or
 *   "defer") is sent only when the server's field table is known. A body that changes only the
 *   document root carries only that (Plesk's setting has its own path on the server). Variables
 *   that could not be read (`env: null`) are never part of a body, alone or next to the fields
 *   of other cards: the server would read an empty text as "delete every variable". A command
 *   the user chose to keep while the runtime changes is sent with its current value: the server
 *   would otherwise replace it by the default of the new runtime.
 * - api/app/operations: {action: "save", options} with the changed option keys of the cards.
 * - api/app/schedules: {action: "save", schedules}, the whole list (the rows that are not marked
 *   for removal, as lib/schedules.js scheduleList() sends them).
 * - api/app/isolation: {options}, the whole policy: whether it is on, the network ("offline" or
 *   "shared") and the two path lists as lists (a drawer holds them as text, one path per line).
 *
 * Isolation never travels with other cards (its save stops the application and queues a
 * rebuild, and every other writer is refused meanwhile): asking for both throws.
 */
export const saveRequests = (edits, { siteId, saveModel = null, mode = 'auto' } = {}) => {
    const groups = {};
    (Array.isArray(edits) ? edits : []).forEach(edit => {
        const change = cardChanges(edit);
        const endpoint = change.card.endpoint;
        if (ORDER.indexOf(endpoint) === -1) {
            return;
        }
        const whole = endpoint === 'app/schedules' || endpoint === 'app/isolation';
        if (!whole && Object.keys(change.values).length === 0) {
            return;
        }
        if (whole && change.own.length === 0) {
            return;
        }
        groups[endpoint] = groups[endpoint] || { endpoint, values: {}, kept: {}, cards: [], after: {} };
        const group = groups[endpoint];
        Object.assign(group.values, change.values);
        Object.assign(group.kept, change.kept);
        Object.assign(group.after, edit.after);
        group.cards.push(change.card.id);
    });
    if (groups['app/isolation'] && Object.keys(groups).length > 1) {
        throw new Error('The isolation save is never combined with another save.');
    }
    return ORDER.filter(endpoint => groups[endpoint]).map(endpoint => {
        const group = groups[endpoint];
        const body = { site_id: siteId };
        if (endpoint === 'app/save') {
            const fields = Object.keys(group.values);
            fields.forEach(field => {
                const value = apiValue(field, group.values[field]);
                if (value !== undefined) {
                    body[field] = value;
                }
            });
            if (fields.indexOf('runtime') !== -1) {
                SERVER_FOLLOWS.forEach(field => {
                    if (fields.indexOf(field) === -1 && Object.prototype.hasOwnProperty.call(group.kept, field)) {
                        body[field] = apiValue(field, group.kept[field]);
                    }
                });
            }
            const documentRootOnly = fields.length === 1 && fields[0] === 'documentRoot';
            if (hasModel(saveModel) && !documentRootOnly) {
                body.apply = mode === 'defer' ? 'defer' : 'auto';
            }
        } else if (endpoint === 'app/operations') {
            body.action = 'save';
            body.options = {};
            Object.keys(group.values).forEach(key => {
                body.options[key] = optionValue(key, group.values[key]);
            });
        } else if (endpoint === 'app/schedules') {
            body.action = 'save';
            body.schedules = scheduleList(group.after.schedules);
        } else {
            const after = group.after;
            body.options = {
                enabled: Boolean(after.enabled),
                network: after.network === 'offline' ? 'offline' : 'shared',
                writable_paths: policyPaths(after.writable_paths),
                socket_paths: policyPaths(after.socket_paths),
            };
        }
        return { endpoint, body, cards: group.cards };
    });
};
