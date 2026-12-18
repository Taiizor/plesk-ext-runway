// Copyright 2026 Taiizor. Licensed under the MIT License.

import { isObject } from '../lib/format';
import { storageKey } from '../lib/usePrefs';
import { initialValues, parseDraft, restoreDraft } from '../lib/wizard';

/**
 * The wizard's draft in the browser (docs/UI-REDESIGN.md sections 4.1 and 7.6): the answers of a
 * domain and the steps answered, in sessionStorage under the account
 * (`runway.<userKey>.wizard.<site id>`), and on /add the domain chosen there
 * (`runway.<userKey>.wizard`), so that a reload or an installation loses nothing. The answers hold
 * no secrets (no environment variables), unlike the forms' drafts, which stay in memory
 * (lib/draftStore.js). Without an account key nothing is stored.
 */

/** The browser's session storage, or null (a page without it, a browser that refuses it). */
const session = () => {
    try {
        return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
    } catch (_error) {
        return null;
    }
};

/** The stored text under a key, or null. */
export const readStored = key => {
    const store = session();
    try {
        return store && key ? store.getItem(key) : null;
    } catch (_error) {
        return null;
    }
};

/** Stores a text under a key (null removes it); a full or refused storage keeps the answers for this page only. */
export const writeStored = (key, value) => {
    const store = session();
    try {
        if (store && key) {
            if (value === null) {
                store.removeItem(key);
            } else {
                store.setItem(key, value);
            }
        }
    } catch (_error) {
        // The answers last for this page.
    }
};

/** The key of a domain's draft. */
export const wizardDraftKey = (userKey, siteId) => (siteId === null || siteId === undefined || siteId === '' ? null : storageKey(userKey, `wizard.${siteId}`));

/** The key of the domain chosen on /add without a domain. */
export const wizardDomainKey = userKey => storageKey(userKey, 'wizard');

/** Forgets the draft of a domain and the domain chosen on /add (finish, "Cancel", leaving without saving). */
export const forgetDraft = (userKey, siteId) => {
    writeStored(wizardDraftKey(userKey, siteId), null);
    writeStored(wizardDomainKey(userKey), null);
};

/**
 * The answers a domain's wizard starts with: {values, visited, restored}. A draft of this domain,
 * checked against the current answers of the server (restoreDraft()), or the defaults. A draft
 * whose runtime had to be replaced opens on the Runtime step.
 */
export const draftStart = (context, app, key) => {
    const draft = parseDraft(readStored(key), isObject(app) && isObject(app.domain) ? app.domain.id : null);
    if (!draft) {
        return { values: initialValues(context, app), visited: [], restored: false };
    }
    const restored = restoreDraft(context, app, draft.values);
    // A runtime the plan or the server no longer offers was replaced: the wizard opens on the Runtime
    // step again (with the new choice) instead of behind it.
    const visited = restored.changed ? draft.visited.filter(step => step === 'domain' || step === 'code') : draft.visited;
    return { values: restored.values, visited, restored: true };
};
