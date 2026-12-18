// Copyright 2026 Taiizor. Licensed under the MIT License.

import { CHECKLIST, LIMIT_FIELDS, featureGap, featureOptions } from './cardContext';
import { CARDS, cardById } from './cardRegistry';

/**
 * The rules every card of the registry shares (docs/UI-REDESIGN.md sections 3.1, 5.4 and 5.5):
 * who sees a card and who may edit it, its state and summary with what all cards have in common
 * (loading, a failed answer, locked, a pending change), its button, the values its form starts
 * with, the layout of the simple page and the checklist. lib/cards.js exports them together with
 * the context (lib/cardContext.js) and the registry (lib/cardRegistry.js).
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));
const options = featureOptions;
const LIMITS = LIMIT_FIELDS;

/** The value of a resource limit that follows the server default (api/app/save, A12). */
export const LIMIT_DEFAULT = 'default';

/**
 * Whether a resource limit of this domain follows the server default (API addition A12: api/app
 * limitOverrides, administrators only). False without A12: every limit is then a number of its own.
 */
export const limitFollowsDefault = (ctx, field) => Boolean(ctx && isObject(ctx.app) && isObject(ctx.app.limitOverrides)
    && isObject(ctx.app.limitDefaults) && ctx.app.limitOverrides[field] === false);

/** Whether a card is rendered for this context (Health check is not, for a background worker). */
export const cardVisible = (card, ctx) => Boolean(card) && (typeof card.visible !== 'function' || Boolean(card.visible(ctx)));

/** Whether this user may edit a card (false: a read-only summary with the reason). */
export const cardEditable = (card, ctx) => Boolean(card) && (typeof card.editable !== 'function' || Boolean(card.editable(ctx)));

/**
 * The state of a card: {state, reason, params, under}.
 *
 * - "loading" while the answer the card needs is not there, "error" with the reason
 *   "loadFailed" when it could not be loaded (the card offers "Retry");
 * - "locked" with the card's reason when this user may not edit it (the values are then text);
 *   `under` is the state the card would have otherwise (a locked card that is off stays
 *   behind "Show all features");
 * - otherwise the card's own rule; and a card that works but holds a field whose saved change
 *   is not applied yet needs attention ("notApplied").
 */
export const cardState = (card, ctx) => {
    const done = (state, reason = null, params = {}, under = null) => ({ state, reason, params, under });
    if (!card) {
        return done('error', 'unknown');
    }
    if (card.needs) {
        const gap = featureGap(ctx, card.needs);
        if (gap) {
            return done(gap.state, gap.reason || null);
        }
    }
    const own = card.state(ctx);
    const result = typeof own === 'string' ? done(own) : done(own.state, own.reason || null, own.params || {});
    if (!cardEditable(card, ctx)) {
        return done('locked', card.lockedReason || 'managedByAdmin', {}, result.state);
    }
    const waiting = ctx.pending && Array.isArray(ctx.pending.fields) ? ctx.pending.fields : [];
    if ((result.state === 'on' || result.state === 'notSetUp') && card.endpoint === 'app/save' && card.fields.some(field => waiting.indexOf(field) !== -1)) {
        return done('attention', 'notApplied', { level: ctx.pending.level });
    }
    return result;
};

/** The facts of the collapsed card (at most two for a card with a badge), [] while its data is missing. */
export const cardSummary = (card, ctx) => {
    if (!card || (card.needs && featureGap(ctx, card.needs))) {
        return [];
    }
    return card.summary(ctx);
};

/** The button of a card: "setUp", "manage", "retry", "view" (a locked card whose values need the drawer) or null. */
export const cardAction = (card, ctx) => {
    const { state, reason } = cardState(card, ctx);
    if (state === 'loading') {
        return null;
    }
    if (state === 'locked') {
        // The managed card shows its values on the card; other locked cards open read-only.
        return card.endpoint ? 'view' : null;
    }
    if (state === 'error' && reason === 'loadFailed') {
        return 'retry';
    }
    return state === 'notSetUp' ? 'setUp' : 'manage';
};

/**
 * The stored values of a card's own fields, as the form starts with them: fields of
 * api/app/save from the configuration, the limits, the variables and the domain's document
 * root; options of the operations answer; the task list; the isolation policy.
 */
export const cardValues = (card, ctx) => {
    const values = {};
    if (!card) {
        return values;
    }
    if (card.endpoint === 'app/operations') {
        card.fields.forEach(key => {
            if (key === 'notification_secret') {
                // Write-only: the stored secret is never returned; empty keeps it.
                values[key] = '';
            } else if (key === 'clear_notification_secret') {
                values[key] = false;
            } else {
                values[key] = options(ctx)[key];
            }
        });
        return values;
    }
    if (card.endpoint === 'app/schedules') {
        values.schedules = isObject(ctx.schedules) && Array.isArray(ctx.schedules.schedules) ? ctx.schedules.schedules : [];
        return values;
    }
    if (card.endpoint === 'app/isolation') {
        const opts = isObject(ctx.isolation) && isObject(ctx.isolation.options) ? ctx.isolation.options : {};
        return {
            enabled: Boolean(opts.enabled),
            network: opts.network === 'offline' ? 'offline' : 'shared',
            writable_paths: Array.isArray(opts.writable_paths) ? opts.writable_paths : [],
            socket_paths: Array.isArray(opts.socket_paths) ? opts.socket_paths : [],
        };
    }
    card.fields.forEach(field => {
        if (field === 'env') {
            values.env = ctx.env;
        } else if (field === 'documentRoot') {
            values.documentRoot = isObject(ctx.app.domain) ? text(ctx.app.domain.documentRoot) : '';
        } else if (LIMITS.indexOf(field) !== -1) {
            // A limit the domain does not set itself follows the server default (A12): the word that removes an override.
            values[field] = limitFollowsDefault(ctx, field) ? LIMIT_DEFAULT : Number(ctx.limits[field]) || 0;
        } else {
            values[field] = ctx.config[field];
        }
    });
    return values;
};

/** Every stored value of api/app/save, for the snapshots lib/follow.js compares. */
export const storedValues = ctx => {
    const values = {};
    CARDS.filter(card => card.endpoint === 'app/save').forEach(card => Object.assign(values, cardValues(card, ctx)));
    return values;
};

/** The card that owns a field of api/app/save, or null. */
export const cardOfField = field => CARDS.filter(card => card.endpoint === 'app/save' && card.fields.indexOf(field) !== -1)[0] || null;

/**
 * The cards of the simple page by place: {essentials, features, hidden, admin, danger}.
 * "Your application" always shows its four cards. "Features" shows the optional cards that are
 * on, need attention, are in error or still load; the ones that are not set up wait behind
 * "Show all features (N)" (`hidden`). Administrator cards (for customers: the one read-only
 * card) and the danger zone come last.
 */
export const cardLayout = ctx => {
    const visible = CARDS.filter(card => cardVisible(card, ctx));
    const optional = visible.filter(card => card.group === 'deployments' || card.group === 'reliability');
    const off = card => {
        const state = cardState(card, ctx);
        return state.state === 'notSetUp' || (state.state === 'locked' && state.under === 'notSetUp');
    };
    return {
        essentials: visible.filter(card => card.group === 'essentials'),
        features: optional.filter(card => !off(card)),
        hidden: optional.filter(off),
        admin: visible.filter(card => card.group === 'admin'),
        danger: visible.filter(card => card.group === 'danger'),
    };
};

/**
 * "Recommended next steps" (section 5.4): {items, done, total, next, complete}. The items are
 * "Application is running" and the recommended cards, in the order of the checklist; an item is
 * done when its card is on (or needs attention: it is set up). `done` is null while the card's
 * data is not there. next: the first open card, for the "Next step" of the hero; complete: every
 * item is done (the block then shrinks to one line).
 */
export const checklist = (ctx, running) => {
    const items = [{ id: 'running', card: null, done: Boolean(running) }];
    CHECKLIST.map(cardById).forEach(card => {
        if (!cardVisible(card, ctx) || typeof card.recommended !== 'function' || !card.recommended(ctx)) {
            return;
        }
        const state = cardState(card, ctx).state;
        // An error means the state is unknown or the feature cannot work: neither done nor "set it up".
        const known = state === 'loading' || state === 'error' ? null : (state === 'on' || state === 'attention');
        items.push({ id: card.id, card: card.id, done: known });
    });
    const open = items.filter(item => item.card && item.done === false);
    return {
        items,
        done: items.filter(item => item.done === true).length,
        total: items.length,
        next: open.length ? open[0].card : null,
        complete: items.every(item => item.done === true),
    };
};
