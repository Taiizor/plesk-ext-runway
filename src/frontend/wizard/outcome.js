// Copyright 2026 Taiizor. Licensed under the MIT License.

import { wizardTarget } from '../lib/wizard';
import { targetHref } from '../home/Home';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Where the application page goes after the wizard (docs/UI-REDESIGN.md section 4.6), and what it
 * has to know on arrival (the router's state of the entry, read by app/AppPage.js with
 * wizardArrival()): the progress after "Deploy application" (`task=progress`), the page alone after
 * "Save without starting" and after a failed download (`fetchFailed`: "The download failed. The
 * application is not running."), and `plainStart` when the deployment started no job (no build
 * command: the progress says "The application was started. There was nothing to build.").
 * outcome: {siteId, action, job, built, fetchError} of the wizard's onFinished.
 */
export const afterWizard = ({ siteId, action, job = null, built = false, fetchError = null }) => {
    const failed = Boolean(fetchError);
    const target = wizardTarget({ siteId }, failed ? 'save' : action);
    return {
        href: targetHref({ ...target, place: 'page' }),
        state: { rw: { wizard: arrivalOf({ action, job, built, fetchError }) } },
    };
};

/**
 * What the application page has to know after the wizard: {fetchFailed: {message, code} | null,
 * plainStart}. `built`: the answer said that a build started (the sample's answer names no job).
 */
export const arrivalOf = ({ action, job = null, built = false, fetchError = null }) => ({
    fetchFailed: fetchError ? { message: String(fetchError.message || ''), code: fetchError.code || null } : null,
    plainStart: action === 'deploy' && !fetchError && !job && !built,
});

/** The arrival of the wizard in a history entry's state, or null. */
export const wizardArrival = historyState => {
    const rw = isObject(historyState) && isObject(historyState.rw) ? historyState.rw : null;
    const wizard = rw && isObject(rw.wizard) ? rw.wizard : null;
    if (!wizard) {
        return null;
    }
    const failed = isObject(wizard.fetchFailed) ? { message: String(wizard.fetchFailed.message || ''), code: wizard.fetchFailed.code || null } : null;
    return { fetchFailed: failed, plainStart: wizard.plainStart === true };
};
