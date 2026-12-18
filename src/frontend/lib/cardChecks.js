// Copyright 2026 Taiizor. Licensed under the MIT License.

import { fieldRange } from './cardContext';
import { scheduleChecks } from './schedules';
import { validateWorkers } from './workers';

/**
 * The client checks of the card drawers of an application (docs/UI-REDESIGN.md sections 4.5 and
 * 5.6): what the server would refuse and the drawer can say next to the field before a round trip.
 * Keyed by the field names of the drawer's form: {field: {id, params}}; the texts are attached by
 * the page (app/texts.js CHECK_TEXT). The server stays the authority; a card without checks
 * returns {}.
 *
 * - health: "Restart when the health check keeps failing" and the expected response content need
 *   a health check path ("needsPath"; the server's errorHealthWatchPath and errorHealthMatchPath).
 * - processes: the rows of the additional processes (validateWorkers() of lib/workers.js).
 * - the operations cards: a number outside its range ("range", with the bounds of api/context
 *   fieldLimits, group "operations"; the server's errorSettingRange and the helper's own check;
 *   without the ranges the server checks alone), checked while its field shows; a webhook that is on needs its HTTPS endpoint ("needsUrl", the
 *   helper's "Notifications need an HTTPS endpoint").
 * - schedules: the rows of the scheduled tasks (scheduleChecks() of lib/schedules.js: a name, a
 *   one-line command, the timeout's range, an expression), keyed by their path in the list.
 */

/** The number fields of the operations cards, each with the switch that shows it. */
const OPERATION_NUMBERS = {
    history: [['history_limit', 'history']],
    preflight: [['min_free_mb', null]],
    releases: [['release_limit', 'releases'], ['release_max_mb', 'releases']],
};

const text = value => (value === null || value === undefined ? '' : String(value));

/** A number of an operations card outside the range the server takes, or null. */
const rangeError = (ctx, field, value) => {
    const range = fieldRange(ctx, field, 'operations');
    const raw = text(value).trim();
    if (typeof range.min !== 'number' || typeof range.max !== 'number') {
        // An older answer without the ranges: the server checks alone.
        return null;
    }
    const number = /^\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
    return number >= range.min && number <= range.max ? null : { id: 'range', params: { min: range.min, max: range.max } };
};

export const cardChecks = (cardId, values, ctx = null) => {
    const v = values && typeof values === 'object' ? values : {};
    if (Object.prototype.hasOwnProperty.call(OPERATION_NUMBERS, cardId)) {
        const errors = {};
        OPERATION_NUMBERS[cardId].forEach(([field, shownBy]) => {
            const error = (shownBy === null || v[shownBy]) && Object.prototype.hasOwnProperty.call(v, field) ? rangeError(ctx, field, v[field]) : null;
            if (error) {
                errors[field] = error;
            }
        });
        return errors;
    }
    if (cardId === 'notifications') {
        return v.notifications && text(v.notification_url).trim() === '' ? { notification_url: { id: 'needsUrl', params: {} } } : {};
    }
    if (cardId === 'health') {
        const errors = {};
        if (text(v.healthPath).trim() === '') {
            if (v.healthWatch) {
                errors.healthWatch = { id: 'needsPath', params: {} };
            }
            if (text(v.healthMatch).trim() !== '') {
                errors.healthMatch = { id: 'needsPath', params: {} };
            }
        }
        return errors;
    }
    if (cardId === 'processes') {
        return validateWorkers(v.workers);
    }
    if (cardId === 'schedules') {
        return scheduleChecks(v.schedules);
    }
    return {};
};

export default cardChecks;
