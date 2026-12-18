// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The safety net under the leave guard (docs/UI-REDESIGN.md sections 2.2 and 8.5): the unsaved
 * values of a form, kept while the page session lasts. When a form goes away dirty and nobody
 * chose "Leave" (a way out that no guard covers, a part of the page that failed to render, a
 * Back that the browser does not let the page stop), coming back to it offers "Restore unsaved
 * changes" or "Discard".
 *
 * In memory only, on purpose: the values hold environment variables and webhook secrets, which
 * must not reach localStorage or sessionStorage. A reload of the document empties the store.
 * Keys carry the account and the domain, so that nothing is ever offered to another account or
 * on another application.
 */

const drafts = new Map();

const part = value => (value === null || value === undefined ? '' : String(value));

/**
 * The key of a form's draft: the account (`userKey` of api/context, or ''; the forms pass '':
 * in memory one page session is one account, since another login loads a new document), the
 * domain id (or a name such as "server" for a page without one) and the form.
 */
export const draftKey = (userKey, scope, form) => [part(userKey), part(scope), part(form)].map(encodeURIComponent).join('/');

/** Keeps the unsaved values of a form (replacing an older draft of the same form). */
export const saveDraft = (key, values) => {
    if (typeof key === 'string' && key && values !== null && values !== undefined) {
        drafts.set(key, { values, savedAt: Date.now() });
    }
};

/** The kept values of a form, or null. */
export const readDraft = key => (drafts.has(key) ? drafts.get(key).values : null);

/** Whether a draft is kept for the form. */
export const hasDraft = key => drafts.has(key);

/** Forgets the draft of a form (restored, discarded, or left on purpose). */
export const clearDraft = key => {
    drafts.delete(key);
};

/** Forgets every draft (the tests; an account that logs out reloads the document anyway). */
export const clearDrafts = () => {
    drafts.clear();
};

/** How many drafts are kept. */
export const draftCount = () => drafts.size;
