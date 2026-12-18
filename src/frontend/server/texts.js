// Copyright 2026 Taiizor. Licensed under the MIT License.

import { k } from '../lib/keys';

// i18n-keys: Operations.formats.generic Operations.formats.slack Operations.formats.discord Operations.formats.telegram Operations.formats.teams Operations.formats.google_chat Operations.formats.ntfy

/**
 * The texts of the Server page (docs/UI-REDESIGN.md section 3.5) by the ids of lib/serverCards.js:
 * the reasons its rules give that the catalogue does not name (CONSUMER_REASONS.serverCards of
 * lib/catalogue.js), the names of the resource profiles and of the features a new application
 * starts with, and the items of the "Server setup" list. Every value is a locale key; a
 * placeholder of a reason is a parameter of the rule (ui/TaskCard.js textParams()).
 */

/** The reasons of the server cards' states. */
export const SERVER_REASON_TEXT = {
    missing: k('Server.missing'),
    unusable: k('Server.isolation.unusable'),
    updateFailed: k('Home.server.updateFailed'),
    updateAvailable: k('Overview.updateFound'),
    selinux: k('Home.server.selinux'),
    deliveryFailed: k('Server.webhook.deliveryFailed'),
};

/** The resource profiles of the limits card, and "Custom" for limits that match none. */
export const PROFILE_TEXT = {
    vps: k('Settings.presetVps'),
    standard: k('Settings.presetStandard'),
    high: k('Settings.presetHigh'),
    custom: k('Server.profile.custom'),
};

/**
 * The features that new applications can start with, by the operations groups of the defaults
 * card (diagnostics and the preflight block are one group, as on the application page).
 */
export const FEATURE_TEXT = {
    history: k('Card.history.title'),
    diagnostics: k('Card.preflight.title'),
    preflight: k('Card.preflight.title'),
    releases: k('Card.releases.title'),
    notifications: k('Card.notifications.title'),
    backup: k('Operations.backupTitle'),
};

/** The items of the first-run "Server setup" list (lib/serverCards.js serverSetup()). */
export const SETUP_TEXT = {
    buildTools: k('Server.setup.buildTools'),
    runtime: k('Home.runtime.title'),
    profile: k('Server.setup.profile'),
    customers: k('Server.setup.customers'),
};

/** The labels of the limits card's fields (the existing labels of the settings form). */
export const LIMIT_LABELS = {
    memoryMb: k('Settings.memoryMb'),
    cpuPercent: k('Settings.cpuPercent'),
    tasks: k('Settings.tasks'),
    buildTimeout: k('Settings.buildTimeout'),
    buildMemoryMb: k('Settings.buildMemoryMb'),
    buildCpuPercent: k('Settings.buildCpuPercent'),
    buildTasks: k('Settings.buildTasks'),
};

/** The format of a webhook's payload. */
export const formatText = format => `Operations.formats.${format || 'generic'}`;

/** The names of the features that are on, once each, in the order of the card. */
export const featureNames = names => (Array.isArray(names) ? names : [])
    .map(name => FEATURE_TEXT[name])
    .filter((key, index, all) => key && all.indexOf(key) === index);
