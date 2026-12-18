// Copyright 2026 Taiizor. Licensed under the MIT License.

import { cardById, cardEditable, cardOfField, cardVisible, featureGap } from './cards';
import { formValuesOf, INSPECTED, PATH_LISTS, PRESET } from './cardSave';
import { pickToolchain } from './follow';
import { k } from './keys';
import { changedFields } from './saveValues';
import { sameValues, setPath } from './useDirtyForm';

/**
 * The page-level form of the Advanced console's Settings tab (docs/UI-REDESIGN.md sections 3.1,
 * 6.2 and 6.3): its sections, the values it starts with, a change with the linked fields of
 * lib/follow.js applied directly (the other section becomes dirty, as the single form of before
 * did), and which cards and sections are dirty. The save of these values (the bar's effect, its
 * requests, the review) is lib/consoleSave.js. Pure functions that return ids.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The sections of the Settings tab (section 6.2), in their order; a section's title is its card's title. */
export const CONSOLE_SECTIONS = [
    { id: 'source', title: k('Card.source.title'), cards: ['source'] },
    { id: 'commands', title: k('Card.commands.title'), cards: ['commands'] },
    { id: 'env', title: k('Domain.form.env'), cards: ['env'] },
    { id: 'web', title: k('Card.web.title'), cards: ['web'] },
    { id: 'health', title: k('Domain.status.health'), cards: ['health'] },
    { id: 'deployments', title: k('Card.notifications.deployments'), cards: ['triggers', 'zerodowntime', 'history', 'preflight', 'releases'] },
    { id: 'processes', title: k('Domain.workers.title'), cards: ['processes'] },
    { id: 'notifications', title: k('Card.notifications.title'), cards: ['notifications'] },
    { id: 'backup', title: k('Operations.backupTitle'), cards: ['backup'] },
    // A customer has the read-only card of what the administrator manages here instead.
    { id: 'limits', title: k('Card.limits.title'), cards: ['limits', 'managed'] },
    { id: 'isolation', title: k('Isolation.title'), cards: ['isolation'] },
    { id: 'danger', title: k('Domain.danger.title'), cards: ['danger'] },
];

/** The sections of the manual form of a domain without an application (section 6.1). */
export const ESSENTIAL_SECTIONS = ['source', 'commands', 'env', 'web'];

/** The endpoints whose saves the bar sends; isolation keeps its own button (section 6.3). */
const BAR_ENDPOINTS = ['app/save', 'app/operations'];

/** The fields the linked-field rule changed along with another one ({field: true}): the review marks them. */
export const FOLLOWED = '@followed';

/** Names in the values that are no field of any card: never compared, never sent. */
export const EXTRAS = [PRESET, INSPECTED, FOLLOWED];

/**
 * The label of each field of the cards (locale keys), for "Find a setting", the review and the
 * error summary. The isolation policy has its own (its "enabled" is not the application's).
 */
export const FIELD_LABELS = {
    runtime: k('Domain.form.runtime'),
    toolchain: k('Domain.form.toolchain'),
    appRoot: k('Domain.form.appRoot'),
    buildCmd: k('Domain.form.buildCmd'),
    startCmd: k('Domain.form.startCmd'),
    env: k('Domain.form.env'),
    mode: k('Domain.form.mode'),
    mountPath: k('Domain.form.mountPath'),
    listen: k('Domain.form.listen'),
    documentRoot: k('Domain.form.documentRoot'),
    staticPaths: k('Domain.form.staticPaths'),
    proxyTimeout: k('Domain.form.proxyTimeout'),
    proxyBuffering: k('Domain.form.proxyBuffering'),
    healthPath: k('Domain.form.healthPath'),
    healthMatch: k('Domain.form.healthMatch'),
    healthWatch: k('Domain.form.healthWatch'),
    healthWatchInterval: k('Domain.form.healthWatchInterval'),
    healthWatchFailures: k('Domain.form.healthWatchFailures'),
    autoDeploy: k('Domain.form.autoDeploy'),
    zeroDowntime: k('Domain.form.zeroDowntime'),
    readyTimeout: k('Domain.form.readyTimeout'),
    drainSeconds: k('Domain.form.drainSeconds'),
    history: k('Operations.history'),
    history_limit: k('Card.history.limit'),
    diagnostics: k('Operations.diagnostics'),
    preflight: k('Operations.preflight'),
    min_free_mb: k('Operations.min_free_mb'),
    releases: k('Operations.releases'),
    shared_paths: k('Operations.shared_paths'),
    exclude_paths: k('Operations.exclude_paths'),
    release_limit: k('Card.releases.limit'),
    release_max_mb: k('Operations.release_max_mb'),
    workers: k('Domain.workers.title'),
    notifications: k('Operations.notifications'),
    notification_format: k('Operations.notification_format'),
    notification_url: k('Operations.notification_url'),
    notification_secret: k('Operations.notification_secret'),
    clear_notification_secret: k('Operations.clear_notification_secret'),
    notification_events: k('Ui.webhook.events'),
    backup: k('Operations.backup'),
    backup_secrets: k('Operations.backup_secrets'),
    restore_start: k('Operations.restore_start'),
    memoryMb: k('Domain.form.memoryMb'),
    cpuPercent: k('Domain.form.cpuPercent'),
    tasks: k('Domain.form.tasks'),
    enabled: k('Domain.form.enabled'),
};

/** The labels of the isolation policy's fields. */
export const ISOLATION_LABELS = {
    enabled: k('Isolation.enabled'),
    network: k('Isolation.offline'),
    writable_paths: k('Isolation.writable'),
    socket_paths: k('Isolation.sockets'),
};

/** A section by its id, or null. */
export const sectionById = id => CONSOLE_SECTIONS.filter(section => section.id === id)[0] || null;

/** The section that holds a card, or null. */
export const sectionOfCard = cardId => CONSOLE_SECTIONS.filter(section => section.cards.indexOf(cardId) !== -1)[0] || null;

/**
 * The sections a page shows: [{id, title, cards}] with the cards this application shows (Health
 * check not for a background worker, the administrator's cards not for a customer); a section
 * without a card is left out. A domain without an application has the essential sections only.
 */
export const consoleSections = ctx => {
    const ids = ctx && ctx.configured ? null : ESSENTIAL_SECTIONS;
    return CONSOLE_SECTIONS.filter(section => !ids || ids.indexOf(section.id) !== -1)
        .map(section => ({ ...section, cards: section.cards.filter(id => cardVisible(cardById(id), ctx)) }))
        .filter(section => section.cards.length > 0);
};

/**
 * What `section` of the address selects: {section, card}. A section id selects that section; the id
 * of a card selects the section that holds it and names the card ("Open in Advanced" of the history
 * card lands on Deployments with the history's part in view). Anything else: the first section.
 */
export const resolveSection = (value, sections) => {
    const list = Array.isArray(sections) ? sections : [];
    const direct = list.filter(section => section.id === value)[0];
    if (direct) {
        return { section: direct.id, card: direct.cards.length === 1 ? direct.cards[0] : null };
    }
    const holder = list.filter(section => section.cards.indexOf(value) !== -1)[0];
    if (holder) {
        return { section: holder.id, card: value };
    }
    return { section: list.length ? list[0].id : null, card: null };
};

/**
 * The cards whose values the bar saves, in the order of the sections: shown, editable by this user,
 * with their answer loaded, and saved through api/app/save or api/app/operations.
 */
export const barCards = (ctx, sections) => {
    const cards = [];
    (Array.isArray(sections) ? sections : []).forEach(section => section.cards.forEach(id => {
        const card = cardById(id);
        if (card && BAR_ENDPOINTS.indexOf(card.endpoint) !== -1 && cardEditable(card, ctx) && !(card.needs && featureGap(ctx, card.needs))) {
            cards.push(card);
        }
    }));
    return cards;
};

/**
 * The values the bar's cards start with: one flat set (no two of them share a field name). The manual
 * form of a domain without an application starts on an installed toolchain of the runtime, as the
 * wizard does (the stored default names none, and a build without one finds no compiler).
 */
export const consoleInitial = (ctx, cards) => {
    const values = { [PRESET]: '' };
    (Array.isArray(cards) ? cards : []).forEach(card => {
        const own = formValuesOf(card, ctx);
        card.fields.forEach(field => {
            values[field] = own[field];
        });
    });
    if (ctx && !ctx.configured && values.toolchain === '' && typeof values.runtime === 'string' && values.runtime) {
        values.toolchain = pickToolchain(ctx.toolchains, values.runtime, '');
    }
    return values;
};

/** The fields of the bar's cards that differ between two sets of values, compared as the server compares. */
export const consoleChanges = cards => (before, after) => {
    const names = [];
    (Array.isArray(cards) ? cards : []).forEach(card => changedFields(before, after, card.fields).forEach(field => {
        if (names.indexOf(field) === -1) {
            names.push(field);
        }
    }));
    return names;
};

/** The cards with a changed field ([card ids], in their order). */
export const dirtyCards = (cards, before, after) => (Array.isArray(cards) ? cards : [])
    .filter(card => changedFields(before, after, card.fields).length > 0).map(card => card.id);

/** The sections with a changed card ([section ids], in their order). */
export const dirtySections = (sections, cards, before, after) => {
    const dirty = dirtyCards(cards, before, after);
    return (Array.isArray(sections) ? sections : []).filter(section => section.cards.some(id => dirty.indexOf(id) !== -1)).map(section => section.id);
};

/** The context of the linked-field rule: the inspection of a typed folder laid over the page's own. */
const followCtxOf = (ctx, values) => {
    const inspected = isObject(values) && isObject(values[INSPECTED]) ? values[INSPECTED] : null;
    return inspected && isObject(inspected.defaults) ? { ...ctx, inspected: { appRoot: inspected.appRoot, defaults: inspected.defaults } } : ctx;
};

/** The card whose edit a changed name is: the field's owner, or the card of an engine name. */
const editedCard = name => {
    if (name === PRESET) {
        return cardById('commands');
    }
    if (name === INSPECTED) {
        return cardById('source');
    }
    return cardOfField(String(name).replace(/\[.*$/, ''));
};

/**
 * The values after one field changed (a path such as "workers[0][name]" changes the list): the
 * proposals of the changed card's linked rule (section 3.1) are applied directly, required and
 * optional ones alike, to the fields of the other cards that the form holds, and marked under
 * FOLLOWED; a field the user changes himself loses its mark. Before and after are the values around
 * this one change, so a command the user edited keeps his text. The inspection of a typed folder
 * (INSPECTED) arrives after its change: it is compared with the stored folder, as a drawer does.
 */
export const consoleChange = (ctx, values, name, value) => {
    const prev = isObject(values) ? values : {};
    const key = String(name);
    const nested = key.indexOf('[') !== -1;
    const next = nested ? setPath(prev, key, value) : { ...prev, [key]: value };
    const marks = { ...(isObject(prev[FOLLOWED]) ? prev[FOLLOWED] : {}) };
    delete marks[key.replace(/\[.*$/, '')];
    const card = editedCard(key);
    if (card && card.endpoint === 'app/save' && typeof card.linked === 'function') {
        const before = key === INSPECTED ? { ...prev, appRoot: ctx ? ctx.storedAppRoot : prev.appRoot } : prev;
        const preset = key === PRESET && typeof value === 'string' && value !== '' ? value : null;
        card.linked(followCtxOf(ctx, next), before, next, { preset }).forEach(proposal => {
            if (!Object.prototype.hasOwnProperty.call(next, proposal.field)) {
                return;
            }
            const to = PATH_LISTS.indexOf(proposal.field) !== -1 && Array.isArray(proposal.to) ? proposal.to.join('\n') : proposal.to;
            next[proposal.field] = to;
            marks[proposal.field] = true;
        });
    }
    next[FOLLOWED] = marks;
    return next;
};

/**
 * The state of the page-level form after the page brought new server values (the `follow` of
 * lib/useDirtyForm.js): a clean form follows them; a dirty one takes them too and keeps only what
 * the user changed (and the engine's own names) on top, so a card whose answer arrived later (the
 * operations) or a section saved on its own (a partial failure of the bar) shows the server's values.
 */
export const followConsole = (state, initial, changed) => {
    const seen = state.seen === undefined ? state.base : state.seen;
    if (sameValues(seen, initial)) {
        return state;
    }
    const mine = changed(state.base, state.values);
    if (mine.length === 0) {
        return { seen: initial, base: initial, values: initial };
    }
    const values = { ...initial };
    mine.concat(EXTRAS).forEach(field => {
        if (Object.prototype.hasOwnProperty.call(state.values, field)) {
            values[field] = state.values[field];
        }
    });
    return { seen: initial, base: initial, values };
};

/**
 * "Find a setting" (section 6.2): the entries whose words contain the query, case and accents
 * ignored. `entries`: [{section, card, field, text}] with the translated words (the field's label,
 * its card's and its section's title); the query is the trimmed text of the box.
 */
export const findSettings = (entries, query) => {
    // Accents go (NFD), and the letters without a decomposed form are written as their base letter (Turkish dotless i, German sharp s).
    const fold = value => String(value === null || value === undefined ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/\u0131/g, 'i').replace(/\u00df/g, 'ss');
    const wanted = fold(query).trim();
    if (!wanted) {
        return [];
    }
    return (Array.isArray(entries) ? entries : []).filter(entry => fold(entry.text).indexOf(wanted) !== -1);
};
