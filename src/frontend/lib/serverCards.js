// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The cards of the Server page (docs/UI-REDESIGN.md section 3.5), the first-run "Server setup"
 * list and the two administrator shortcuts of the home (section 3.4), in three parts that this
 * module exports as one:
 *
 * - lib/serverProfiles.js: the three resource profiles of the limits card, which one the
 *   server's limits equal and what choosing one changes;
 * - lib/serverCardRegistry.js: the context of the rules (buildServerCtx()) and the registry, one
 *   entry per card with its title (a locale key), endpoint, fields, state and summary;
 * - lib/serverCardRules.js: what every server card shares (state, summary, the body of a policy
 *   card's save), the "Server setup" list and the shortcuts of the home.
 *
 * Like lib/cards.js it returns ids; the forms are attached by the Server page (WP2.3).
 */

export * from './serverProfiles';
export * from './serverCardRegistry';
export * from './serverCardRules';
