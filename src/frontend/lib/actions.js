// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The actions and tasks of an application as data (docs/UI-REDESIGN.md sections 3.1, 3.2, 5.3, 6.4
 * and 12.7), in three parts that this module exports as one:
 *
 * - lib/appActions.js: which action the hero offers in which place, whether it is possible right
 *   now and why not, what it asks before it runs, and whether a save may be sent while a
 *   deployment runs (appActions(), saveGate(), the restart confirmation);
 * - lib/tasks.js: the task list and whether a task can start (taskState());
 * - lib/targets.js: where a task or a card opens in each mode and stage (taskTarget(),
 *   cardTarget(), advancedTarget(), resolveTab()).
 *
 * Pure functions that return ids; the texts are attached by the components that render them
 * (app/texts.js). Nothing else enables or disables an application action.
 */

export * from './appActions';
export * from './tasks';
export * from './targets';
