// Copyright 2026 Taiizor. Licensed under the MIT License.

import { saveGate } from './appActions';
import { cardEdit, ownValues, quietFields } from './cardSave';
import { storedValues } from './cards';
import { FOLLOWED } from './consoleForm';
import { apiValue, changedFields, describeSave, envVariables, hasModel, saveFields, saveRequests } from './saveModel';

/**
 * The save of the Advanced console's bar (docs/UI-REDESIGN.md sections 6.3 and 7.7): the dirty cards
 * of the page-level form (lib/consoleForm.js) as the edits of the save engine, what their save does
 * (describeSave() over the union of their fields), the requests (at most one per endpoint,
 * operations first: saveRequests()), and what "Review changes" lists. A card drawer is the same
 * engine with exactly one card: the contract test holds the two to the same request bodies. Pure.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The fields of the manual form of a domain without an application (section 6.1) that its first save
 * always sends, as the wizard does: what the application is, where it lies, how it is served and
 * started. "Save and deploy" enables it (`enabled: true`).
 */
export const MANUAL_FIELDS = ['runtime', 'toolchain', 'appRoot', 'mode', 'listen', 'mountPath', 'buildCmd', 'startCmd'];

/**
 * The dirty cards as edits of the save engine: [{card, before, after, accepted, kept}]. The linked
 * fields are changes of their own cards here (the page-level form applied them), so nothing is
 * "accepted"; a proposal whose field holds its stored value is "kept" (the user put it back), which
 * is what a drawer sends for a command kept on a change of the runtime (lib/saveRequests.js).
 */
export const consoleEdits = (ctx, cards, base, values) => (Array.isArray(cards) ? cards : [])
    .filter(card => changedFields(base, values, card.fields).length > 0)
    .map(card => {
        const kept = {};
        if (typeof card.linked === 'function') {
            cardEdit(card, ctx, values, base).proposals.forEach(proposal => {
                if (Object.prototype.hasOwnProperty.call(values, proposal.field) && changedFields(base, values, [proposal.field]).length === 0) {
                    kept[proposal.field] = values[proposal.field];
                }
            });
        }
        return { card, before: ownValues(card, base), after: ownValues(card, values), accepted: [], kept };
    });

/**
 * What the bar says and offers (describeSave() of lib/saveModel.js for all dirty cards):
 * {dirty, edits, fields, level, line, notes, primary, secondary, situation, changed}.
 *
 * - The effect is the one of the fields that api/app/save gets, quiet limits (A12) included as in a
 *   drawer; cards of api/app/operations only do not touch the process ("Does not restart").
 * - The manual form (`manual`) always saves and enables: "Save and deploy".
 * - While a deployment runs the bar waits (section 6.3): a save that a drawer would queue is
 *   disabled with the job's sentence as well, and enables itself when the job ends.
 */
export const consoleSave = (ctx, cards, base, values, { describe = null, status = null, valid = true, busy = false, manual = false } = {}) => {
    const edits = consoleEdits(ctx, cards, base, values);
    const fields = saveFields(edits);
    const stored = storedValues(ctx);
    const after = { ...stored };
    fields.forEach(field => {
        after[field] = values[field];
    });
    let changed = fields;
    if (manual) {
        changed = fields.indexOf('enabled') === -1 ? fields.concat('enabled') : fields;
        after.enabled = true;
    }
    const operations = edits.filter(edit => edit.card.endpoint === 'app/operations');
    const applies = changed.length > 0;
    const save = describeSave({
        endpoint: applies ? 'app/save' : 'app/operations',
        changed: applies ? changed : [].concat(...operations.map(edit => changedFields(edit.before, edit.after, edit.card.fields))),
        before: stored,
        after,
        saveModel: ctx ? ctx.saveModel : null,
        describe,
        status,
        gate: saveGate(status),
        policyDrift: Boolean(ctx && isObject(ctx.app) && ctx.app.policyDrift === true),
        valid,
        busy,
        quiet: quietFields(ctx, { fields: changed, before: stored, after }),
    });
    let { primary } = save;
    if (primary.id === 'queue') {
        primary = { ...primary, id: 'save', mode: null, disabled: 'deployRunning' };
    }
    return {
        ...save,
        primary,
        notes: save.notes.filter(note => note !== 'deployRunning'),
        dirty: edits.length > 0 || manual,
        edits,
        fields,
    };
};

/**
 * The requests of the bar's save, in the order they are sent: [{endpoint, body, cards}], at most
 * one per endpoint, api/app/operations before api/app/save (the store-only one can never be refused
 * because of the other). `mode`: "auto" or "defer" ("Save, restart later"). The manual form's save
 * also carries MANUAL_FIELDS and `enabled: true`.
 */
export const consoleRequests = (ctx, cards, base, values, { mode = 'auto', siteId = null, manual = false } = {}) => {
    const requests = saveRequests(consoleEdits(ctx, cards, base, values), { siteId, saveModel: ctx ? ctx.saveModel : null, mode });
    if (!manual) {
        return requests;
    }
    let save = requests.filter(request => request.endpoint === 'app/save')[0];
    if (!save) {
        save = { endpoint: 'app/save', body: { site_id: siteId }, cards: (Array.isArray(cards) ? cards : []).filter(card => card.endpoint === 'app/save').map(card => card.id) };
        requests.push(save);
    }
    const body = { ...save.body, enabled: true };
    MANUAL_FIELDS.forEach(field => {
        if (!Object.prototype.hasOwnProperty.call(body, field) && Object.prototype.hasOwnProperty.call(values, field)) {
            body[field] = apiValue(field, values[field]);
        }
    });
    if (hasModel(ctx ? ctx.saveModel : null)) {
        body.apply = 'auto';
    }
    save.body = body;
    return requests;
};

/** Fields whose values are secrets: the review shows that they change, never what they are. */
const SECRETS = ['notification_secret'];

/**
 * What "Review changes" lists, field by field, in the order of the sections and cards:
 * [{section, card, field, name, before, after, along, secret}]. The variables are one row each
 * (`name`; their values are secrets); `along`: the linked-field rule changed the field with
 * another one (section 3.1).
 */
export const reviewRows = (sections, cards, base, values) => {
    const marks = isObject(values) && isObject(values[FOLLOWED]) ? values[FOLLOWED] : {};
    const byId = {};
    (Array.isArray(cards) ? cards : []).forEach(card => {
        byId[card.id] = card;
    });
    const rows = [];
    (Array.isArray(sections) ? sections : []).forEach(section => section.cards.forEach(id => {
        const card = byId[id];
        if (!card) {
            return;
        }
        changedFields(base, values, card.fields).forEach(field => {
            const row = { section: section.id, card: id, field, name: null, along: Boolean(marks[field]), secret: SECRETS.indexOf(field) !== -1 };
            if (field !== 'env') {
                rows.push({ ...row, before: base[field], after: values[field] });
                return;
            }
            const was = envVariables(base.env);
            const now = envVariables(values.env);
            Object.keys(was).concat(Object.keys(now).filter(name => !(name in was))).forEach(name => {
                const before = name in was ? was[name] : null;
                const after = name in now ? now[name] : null;
                if (before !== after) {
                    rows.push({ ...row, name, before, after, secret: true });
                }
            });
        });
    }));
    return rows;
};
