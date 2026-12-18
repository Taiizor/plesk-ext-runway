// Copyright 2026 Taiizor. Licensed under the MIT License.

import { resolveTab } from '../lib/targets';

/**
 * The mode of the application page (docs/UI-REDESIGN.md section 6.1), first match: the `view` of
 * the address; Advanced when the address names a `tab` (a tab only the console has); the account's
 * preference once api/context answered; Simple when the context failed (nothing else is known).
 * null while the context still loads: the page keeps its skeleton, so a new browser never draws
 * Simple first and then jumps to Advanced. `tab` is the raw value of the address (null without one).
 */
export const resolveMode = ({ view = null, tab = null, prefsReady = false, prefView = null, contextFailed = false } = {}) => {
    if (view === 'simple' || view === 'advanced') {
        return view;
    }
    if (typeof tab === 'string' && resolveTab(tab).tab !== null) {
        return 'advanced';
    }
    if (prefsReady) {
        return prefView === 'advanced' ? 'advanced' : 'simple';
    }
    return contextFailed ? 'simple' : null;
};

/** The parameters that belong to one mode only: going to Simple takes the console's place away. */
const CONSOLE_PARAMS = ['tab', 'section', 'list', 'type', 'item', 'release', 'deployment'];

/**
 * What the mode switch writes into the address (section 6.1: switching keeps the place, not the
 * edits): the mode, and towards Simple the console's tab and section go (the simple page opens no
 * drawer by itself), as do the drawers and dialogs of the page.
 */
export const modeChanges = next => {
    const changes = { view: next, card: null, task: null };
    if (next === 'simple') {
        CONSOLE_PARAMS.forEach(name => {
            changes[name] = null;
        });
    }
    return changes;
};

/** The raw `tab` of an address ("?site_id=1&tab=logs"), or null. */
export const rawTab = search => new URLSearchParams(typeof search === 'string' ? search : '').get('tab');
