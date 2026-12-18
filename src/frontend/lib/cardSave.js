// Copyright 2026 Taiizor. Licensed under the MIT License.

import { saveGate } from './appActions';
import { LIMIT_FIELDS } from './cardContext';
import { cardValues, LIMIT_DEFAULT, storedValues } from './cardRules';
import { describeSave, saveRequests } from './saveModel';
import { changedFields } from './saveValues';
import { scheduleRows } from './schedules';

/**
 * One card in a drawer as the save engine sees it (docs/UI-REDESIGN.md sections 3.1, 5.6 and
 * 7.7): which of its own fields changed, what that proposes for the fields of other cards ("Also
 * changes", lib/follow.js through the card's `linked` rule), which proposals are sent, what the
 * save does (describeSave()) and its request (saveRequests()). The drawer and, later, the save bar
 * decide through these functions; nothing here knows a component. Pure functions.
 *
 * The form of a drawer holds, besides the card's own fields, what the engine needs from it under
 * names that are no field of any card (they are never sent):
 *
 * - PRESET: the framework preset just chosen in "Build and start commands" (its static paths and
 *   health check path are proposals for other cards);
 * - KEEP: the fields of optional proposals whose current value stays ("Keep the current value");
 * - INSPECTED: the inspection of an application root typed in "Code and runtime" (API addition
 *   A5: {appRoot, defaults, inspect, error}), whose default commands the proposals follow.
 */

export const PRESET = '@preset';
export const KEEP = '@keep';
export const INSPECTED = '@inspected';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The context of the follow rules, with the inspection of a typed folder laid over the page's own. */
const followCtx = (ctx, values) => {
    const inspected = isObject(values) && isObject(values[INSPECTED]) ? values[INSPECTED] : null;
    if (!inspected || !isObject(inspected.defaults)) {
        return ctx;
    }
    return { ...ctx, inspected: { appRoot: inspected.appRoot, defaults: inspected.defaults } };
};

/** Lists of paths that a form holds as text, one path per line. */
export const PATH_LISTS = ['staticPaths', 'writable_paths', 'socket_paths', 'shared_paths', 'exclude_paths'];

const asText = value => (value === null || value === undefined ? '' : String(value));

/**
 * The values a card's form starts with, in a drawer and in a section of the Advanced console
 * alike: its stored values, a list of paths as one per line, the stored tasks as the rows of the
 * list, and the engine's own names (PRESET, KEEP) for a card with linked fields.
 */
export const formValuesOf = (card, ctx) => {
    const values = cardValues(card, ctx);
    PATH_LISTS.forEach(field => {
        if (Object.prototype.hasOwnProperty.call(values, field)) {
            values[field] = Array.isArray(values[field]) ? values[field].join('\n') : asText(values[field]);
        }
    });
    if (card && typeof card.linked === 'function') {
        values[PRESET] = '';
        values[KEEP] = [];
    }
    if (card && card.id === 'schedules') {
        // The stored tasks as rows of the list, with what the list needs besides (lib/schedules.js).
        values.schedules = scheduleRows(values.schedules);
    }
    return values;
};

/** The values of a card's own fields. */
export const ownValues = (card, values) => {
    const own = {};
    (card && Array.isArray(card.fields) ? card.fields : []).forEach(field => {
        if (isObject(values) && Object.prototype.hasOwnProperty.call(values, field)) {
            own[field] = values[field];
        }
    });
    return own;
};

/**
 * What a card's drawer changes: {own, proposals, accepted, kept, fields, before, after}.
 *
 * - own: the card's own fields whose value differs from `base` (the form's baseline; default the
 *   stored values), compared as the server compares (changedFields()).
 * - proposals: the fields of other cards that the change proposes ([{field, owner, kind, from,
 *   to, reason, keep}]); `keep` is true for an optional one whose current value stays. A drawer
 *   that changes nothing proposes nothing; a framework preset counts as a change while it is not
 *   the one of the baseline.
 * - accepted: [{field, to}], the proposals that are sent (required ones, and optional ones that
 *   are not kept); kept: {field: current value} of the kept ones (a command kept on a change of
 *   the runtime is sent with its current value: the server would follow the runtime otherwise).
 * - fields: what the save changes on its endpoint, the card's own fields and the accepted ones:
 *   the effect line and the buttons are computed from them.
 * - before: every stored value of api/app/save; after: the same with the card's values and the
 *   accepted proposals.
 */
export const cardEdit = (card, ctx, values, base = null) => {
    const stored = card && card.endpoint === 'app/save' ? storedValues(ctx) : cardValues(card, ctx);
    const baseline = isObject(base) ? base : cardValues(card, ctx);
    const current = isObject(values) ? values : {};
    const own = changedFields(baseline, current, card ? card.fields : []);
    const preset = typeof current[PRESET] === 'string' && current[PRESET] !== '' && current[PRESET] !== (isObject(base) ? base[PRESET] : undefined)
        ? current[PRESET] : null;
    const merged = { ...stored, ...ownValues(card, current) };
    const keep = Array.isArray(current[KEEP]) ? current[KEEP] : [];
    let proposals = [];
    if (card && typeof card.linked === 'function' && (own.length || preset)) {
        proposals = card.linked(followCtx(ctx, current), stored, merged, { preset })
            .map(item => ({ ...item, keep: item.kind !== 'required' && keep.indexOf(item.field) !== -1 }));
    }
    const accepted = proposals.filter(item => !item.keep).map(item => ({ field: item.field, to: item.to }));
    const kept = {};
    proposals.filter(item => item.keep).forEach(item => {
        kept[item.field] = item.from;
    });
    const after = { ...merged };
    accepted.forEach(item => {
        after[item.field] = item.to;
    });
    const fields = own.concat(accepted.map(item => item.field).filter(field => own.indexOf(field) === -1));
    return { own, proposals, accepted, kept, fields, before: stored, after };
};

/** The fields a drawer counts as changed (the `changed` of useDirtyForm): its own and the accepted proposals. */
export const cardChanges = (card, ctx) => (base, values) => cardEdit(card, ctx, values, base).fields;

/**
 * The changed resource limits whose value in effect stays (API addition A12): a limit that starts
 * to follow the server default of the same value, or takes that value as its own. The server
 * compares the values in effect and neither restarts nor calls the helper for them; they are the
 * `quiet` fields of describeSave().
 */
export const quietFields = (ctx, edit) => {
    const defaults = ctx && ctx.app && isObject(ctx.app.limitDefaults) ? ctx.app.limitDefaults : null;
    if (!defaults || !edit) {
        return [];
    }
    const inEffect = (field, value) => {
        if (value === LIMIT_DEFAULT) {
            return Number(defaults[field]) || 0;
        }
        const raw = String(value === null || value === undefined ? '' : value).trim();
        return /^\d+$/.test(raw) ? parseInt(raw, 10) : (raw === '' ? 0 : raw);
    };
    return edit.fields.filter(field => LIMIT_FIELDS.indexOf(field) !== -1
        && inEffect(field, edit.before[field]) === inEffect(field, edit.after[field]));
};

/**
 * What the save of a drawer says and offers (describeSave() of lib/saveModel.js) for the
 * application as it is: `describe` of lib/appStatus.js, the raw `status` (the zero-downtime facts
 * and the deployment gate), whether the client checks pass (`valid`) and whether a save or an
 * action of the application is in flight (`busy`).
 */
export const cardSave = (card, ctx, values, { base = null, describe = null, status = null, valid = true, busy = false } = {}) => {
    const edit = cardEdit(card, ctx, values, base);
    const save = describeSave({
        endpoint: card ? card.endpoint : null,
        changed: edit.fields,
        before: edit.before,
        after: edit.after,
        saveModel: ctx ? ctx.saveModel : null,
        describe,
        status,
        gate: saveGate(status),
        policyDrift: Boolean(ctx && ctx.app && ctx.app.policyDrift === true),
        valid,
        busy,
        quiet: quietFields(ctx, edit),
    });
    return { ...save, edit };
};

/**
 * The requests of a drawer's save: the card's own changed fields and the accepted proposals in
 * one request (saveRequests() of lib/saveModel.js), `apply` "auto" or "defer" (`mode`; a save
 * that waits for a deployment is sent with "auto" when it ends).
 */
export const cardRequests = (card, ctx, values, { base = null, mode = 'auto', siteId = null } = {}) => {
    const edit = cardEdit(card, ctx, values, base);
    const baseline = isObject(base) ? base : cardValues(card, ctx);
    return saveRequests([{
        card,
        before: ownValues(card, baseline),
        after: ownValues(card, values),
        accepted: edit.accepted,
        kept: edit.kept,
    }], { siteId, saveModel: ctx ? ctx.saveModel : null, mode: mode === 'defer' ? 'defer' : 'auto' });
};
