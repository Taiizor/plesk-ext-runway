// Copyright 2026 Taiizor. Licensed under the MIT License.

import { k } from './keys';

/**
 * The words that every card shares, whichever registry it comes from (docs/UI-REDESIGN.md
 * sections 3.1 and 9.3): the badge of each state, the label of each button, the texts of the
 * reasons that the shared rules give (cardState() of lib/cards.js and serverCardState() of
 * lib/serverCards.js: an answer that failed to load, a change that is not applied yet, a locked
 * card), and the plain facts "On" and "Off". The names of the cards and tasks are in their
 * registries (lib/cardRegistry.js, lib/serverCardRegistry.js, lib/tasks.js); a reason or a fact
 * that only one card has is named by the package that builds the card's screen (app/texts.js,
 * the Server page). The home of simple mode, the Server page and the Advanced console all draw
 * their cards from here, so a state reads the same everywhere.
 */

/** The badge of a state: the library Status intent (section 9.3) and the state's own text, where it has one. */
export const CARD_BADGES = {
    notSetUp: { intent: 'inactive', text: k('State.notSetUp') },
    on: { intent: 'success', text: k('State.on') },
    attention: { intent: 'warning', text: null },
    error: { intent: 'danger', text: null },
};

/** The button of a card (cardAction() of lib/cards.js): its label and its data-rw-action. */
export const CARD_ACTIONS = {
    setUp: { label: k('Overview.setUp'), action: 'set-up' },
    manage: { label: k('Overview.manage'), action: 'manage' },
    retry: { label: k('Common.retry'), action: 'retry' },
    view: { label: k('Ui.view'), action: 'view' },
};

/**
 * The reasons of the shared rules, and the one card reason the catalogue carries (an additional
 * process that does not run, with the names as one placeholder: lib/fmt.js joins them).
 */
export const CARD_REASONS = {
    loadFailed: k('State.loadFailed'),
    notApplied: k('Save.notApplied'),
    managedByAdmin: k('Ui.managedByAdmin'),
    readOnly: k('Ui.managedByAdmin'),
    adminOnly: k('Isolation.adminOnly'),
    zeroDowntimeAdminOnly: k('Domain.form.zeroDowntimeAdminOnly'),
    processes: k('State.cause.processes'),
};

/**
 * The reasons a rule of the registries can give that the catalogue does not name: the screen that
 * shows the card names them (TaskCard's faceProps() `reasonText`: `app/texts.js` of phase 3 for
 * the application cards, the Server page of phase 2 for the server cards). Until it does, the
 * badge of such a card has a colour and no words, so this list is the to-do of those packages;
 * tests/frontend/catalogue.test.js keeps it equal to what the rules return.
 */
export const CONSUMER_REASONS = {
    cards: [
        'inspectFailed', 'toolchainMissing', 'folderMissing', 'inDocumentRoot', 'buildFailed', 'envUnavailable', 'notReachable', 'offPending',
        'standbyForeign', 'notActiveYet', 'deployFailed', 'unhealthy', 'watchPaused', 'scheduleFailed', 'deliveryFailed', 'backendUnavailable', 'toolsMissing',
    ],
    serverCards: ['missing', 'unusable', 'updateFailed', 'updateAvailable', 'selinux', 'deliveryFailed'],
};

/** The plain facts of a summary ({id: "on"}, {id: "off"}). */
export const CARD_FACTS = {
    on: k('State.on'),
    off: k('State.off'),
};

const own = (table, key) => (typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null);

/**
 * What a card shows for its state ({state, reason, params} of cardState() or serverCardState())
 * and its button (cardAction(): "setUp", "manage", "retry", "view" or null):
 * {state, loading, badge, reason, locked, action}. `title` is the card's title key: a reason that
 * says the same as the title (the card "Managed by your administrator") is not said twice.
 *
 * - badge: {intent, text, params} of the library Status: the state's own text for "not set up"
 *   and "on", the reason's text for "needs attention" and "error" (null where the catalogue does
 *   not know the reason: the consumer names it), and null for a locked card (no badge: its reason
 *   is text) and while the card loads (a skeleton stands in its place).
 * - reason: {id, text, params} of the reason, or null.
 * - locked: the reason of a locked card as {id, text, params}, to be shown as text; else null.
 * - action: {id, label, action} of the button, or null (a loading card has none).
 */
export const cardFace = (result, button = null, title = null) => {
    const state = result && typeof result.state === 'string' ? result.state : 'error';
    const reasonId = result && typeof result.reason === 'string' ? result.reason : null;
    const params = result && result.params && typeof result.params === 'object' ? result.params : {};
    const reason = reasonId ? { id: reasonId, text: own(CARD_REASONS, reasonId), params } : null;
    const badge = own(CARD_BADGES, state);
    const action = state === 'loading' ? null : own(CARD_ACTIONS, button);
    return {
        state,
        loading: state === 'loading',
        badge: badge ? { intent: badge.intent, text: badge.text || (reason ? reason.text : null), params: badge.text ? {} : params } : null,
        reason,
        locked: state === 'locked' ? (reason && reason.text !== title ? reason : { id: reason ? reason.id : null, text: null, params: {} }) : null,
        action: action ? { id: button, label: action.label, action: action.action } : null,
    };
};
