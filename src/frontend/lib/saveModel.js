// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The save/apply model on the client (docs/UI-REDESIGN.md section 7.7), in three parts that this
 * module exports as one:
 *
 * - lib/saveValues.js: which fields a save changes (changedFields(), with the server's
 *   normalization) and each value as the API takes it;
 * - lib/saveEffect.js: what that does to the running application (the effect line) and which
 *   buttons the save has (describeSave());
 * - lib/saveRequests.js: the request bodies (saveRequests(), saveFields()).
 *
 * A card drawer of simple mode and the save bar of the Advanced console both use it: a drawer
 * is this engine with exactly one dirty card. Pure functions that return ids; the texts are
 * attached by the components.
 */

export * from './saveValues';
export * from './saveEffect';
export * from './saveRequests';
