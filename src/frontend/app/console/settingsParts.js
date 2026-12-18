// Copyright 2026 Taiizor. Licensed under the MIT License.

import { cardChecks } from '../../lib/cardChecks';
import { cardById } from '../../lib/cards';
import { FIELD_LABELS, ISOLATION_LABELS, sectionOfCard } from '../../lib/consoleForm';
import { number } from '../../lib/fmt';
import { isolate } from '../../lib/format';
import { k } from '../../lib/keys';
import { changedFields } from '../../lib/saveModel';
import { CHECK_TEXT } from '../texts';

/**
 * The pure parts of the console's Settings tab (app/console/SettingsTab.js, docs/UI-REDESIGN.md
 * sections 6.2 and 6.3): what "Find a setting" searches, where a field is in the page, and the
 * entries of the error summary. Texts are attached through `translate`.
 */

/** Elements of a field that has no control of its own name (a choice of radio buttons, an editor, a list). */
const FIELD_TARGETS = {
    mode: 'input[name="rw-web-mode"]:checked, input[name="rw-web-mode"]',
    listen: 'input[name="rw-web-listen"]:checked, input[name="rw-web-listen"]',
    env: '[data-rw-form="env"] input, [data-rw-form="env"] textarea, [data-rw-form="env"] button',
    workers: '[name^="workers["], [data-rw-action="add-worker"]',
    notification_events: '[data-rw-form="notifications"] fieldset input',
    runtime: '[data-rw-form="source"] [id="runtime"], [data-rw-form="source"] button, [data-rw-form="source"] input',
    remove: '[data-rw-action="remove"]',
};

/** The selector of a field's control in the page (the first that exists is focused). */
export const fieldTarget = field => FIELD_TARGETS[field] || `[name="${field}"]:not([type="hidden"])`;

/** The label key of a field of a card. */
export const labelOf = (cardId, field) => (cardId === 'isolation' ? ISOLATION_LABELS[field] : FIELD_LABELS[field]) || null;

/**
 * The values of the customers' read-only card "Managed by your administrator" (no field of its own):
 * the labels its lines show (app/SimpleView.js managedItems()), so "Find a setting" finds the limits there.
 */
const MANAGED_LABELS = [
    ['memoryMb', FIELD_LABELS.memoryMb],
    ['cpuPercent', FIELD_LABELS.cpuPercent],
    ['tasks', FIELD_LABELS.tasks],
    ['isolation', k('Isolation.title')],
];

/**
 * The entries of "Find a setting": for every shown section, its own entry (its title and the
 * titles of its cards), one per card of a section with several, and one per field with a label;
 * the danger zone also has "Remove the application". `text` is what is searched: the translated
 * label, the card's and the section's titles. A read-only card of what the administrator manages has
 * an entry per value it shows, which leads to its section. [{key, section, card, field, selector, text, labelKey}]
 */
export const findEntries = (sections, translate) => {
    const entries = [];
    (Array.isArray(sections) ? sections : []).forEach(section => {
        const sectionText = translate(section.title);
        const cards = section.cards.map(cardById).filter(Boolean);
        entries.push({ key: section.id, section: section.id, card: null, field: null, labelKey: null, text: [sectionText].concat(cards.map(card => translate(card.title))).join(' ') });
        cards.forEach(card => {
            if (cards.length > 1) {
                entries.push({ key: `${section.id}:${card.id}`, section: section.id, card: card.id, field: null, labelKey: card.title, text: `${translate(card.title)} ${sectionText}` });
            }
            card.fields.forEach(field => {
                const label = labelOf(card.id, field);
                if (label) {
                    entries.push({ key: `${section.id}:${card.id}:${field}`, section: section.id, card: card.id, field, labelKey: label, text: `${translate(label)} ${translate(card.title)} ${sectionText}` });
                }
            });
            if (card.id === 'managed') {
                MANAGED_LABELS.forEach(([id, label]) => {
                    entries.push({ key: `${section.id}:${card.id}:${id}`, section: section.id, card: card.id, field: null, labelKey: label, text: `${translate(label)} ${translate(card.title)} ${sectionText}` });
                });
            }
            if (card.id === 'danger') {
                const remove = k('Domain.confirm.removeTitle');
                entries.push({ key: `${section.id}:remove`, section: section.id, card: card.id, field: 'remove', labelKey: remove, text: `${translate(remove)} ${sectionText}` });
            }
        });
    });
    return entries;
};

/** The field a name of the library Form belongs to: "workers" for "workers[0][name]". */
const baseName = name => String(name).replace(/\[.*$/, '');

/**
 * The items of the error summary: the server's field errors of the bar's failed requests and,
 * after a save was tried, the client checks: [{key, section, card, field, name, messages}] in the
 * order of the sections. `fieldErrors` and `clientErrors` are {name: {key: message}}; `cards`
 * the bar's cards.
 */
export const errorEntries = (sections, cards, fieldErrors, clientErrors = {}) => {
    const all = { ...clientErrors };
    Object.keys(fieldErrors || {}).forEach(name => {
        all[name] = { ...(all[name] || {}), ...fieldErrors[name] };
    });
    const owner = name => (Array.isArray(cards) ? cards : []).filter(card => card.fields.indexOf(baseName(name)) !== -1)[0] || null;
    const order = (Array.isArray(sections) ? sections : []).map(section => section.id);
    return Object.keys(all).map(name => {
        const card = owner(name);
        const section = card ? sectionOfCard(card.id) : null;
        return {
            key: name,
            name,
            field: baseName(name),
            card: card ? card.id : null,
            section: section ? section.id : null,
            messages: Object.keys(all[name]).map(key => all[name][key]).filter(Boolean),
        };
    }).filter(item => item.section && item.messages.length)
        .sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
};

/** The number of errors per section ({section: count}) of the entries. */
export const errorCounts = entries => {
    const counts = {};
    entries.forEach(entry => {
        counts[entry.section] = (counts[entry.section] || 0) + 1;
    });
    return counts;
};

/** The client errors of an error box ({name: {client: message}}) from cardChecks() texts ({name: message}). */
export const clientBox = messages => {
    const box = {};
    Object.keys(messages || {}).forEach(name => {
        box[name] = { client: String(messages[name]) };
    });
    return box;
};

/**
 * The client checks of the changed cards (lib/cardChecks.js) as the texts under the fields:
 * {checks: every message by field name, shown: those of the fields the user changed, or all of them
 * once a save was tried (`attempted`)}.
 */
export const formChecks = (form, ctx, attempted, translate) => {
    const changedNames = changedFields(form.base, form.values, [].concat(...form.cards.map(card => card.fields)));
    const checks = {};
    form.dirtyCards.forEach(id => {
        const found = cardChecks(id, form.values, ctx);
        Object.keys(found).forEach(name => {
            const key = CHECK_TEXT[found[name].id];
            const params = {};
            Object.keys(found[name].params || {}).forEach(param => {
                const value = found[name].params[param];
                params[param] = typeof value === 'number' ? number(value) : isolate(String(value));
            });
            if (key) {
                checks[name] = translate(key, params);
            }
        });
    });
    const shown = {};
    Object.keys(checks).forEach(name => {
        if (attempted || changedNames.indexOf(name.replace(/\[.*$/, '')) !== -1) {
            shown[name] = checks[name];
        }
    });
    return { checks, shown };
};
