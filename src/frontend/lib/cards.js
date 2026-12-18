// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The "Set up" cards of an application (docs/UI-REDESIGN.md sections 3.1, 3.3, 5.4 and 5.5), in
 * three parts that this module exports as one:
 *
 * - lib/cardContext.js: the context object of the rules (buildCtx()), the order of the groups and
 *   of the checklist, and the helpers that read a feature answer;
 * - lib/cardRegistry.js: the registry, one entry per card with its title and benefit line
 *   (locale keys), endpoint, fields, linked fields and its own state and summary rules;
 * - lib/cardRules.js: what every card shares: visibility, editability, the state with loading,
 *   failed answers, locked and pending changes, the button, the values a form starts with, the
 *   layout of the simple page and the checklist.
 *
 * Pure functions that return ids; the forms are attached by the packages that build them.
 */

export * from './cardContext';
export * from './cardRegistry';
export * from './cardRules';
