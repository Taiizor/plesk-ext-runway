// Copyright 2026 Taiizor. Licensed under the MIT License.

import { actionSlots, deployRunning } from './appActions';
import { k } from './keys';

/**
 * The tasks of an application as data (docs/UI-REDESIGN.md section 3.2): where each shows in
 * simple mode, which card has to be on first, and whether it can start right now and why not.
 * Pure functions that return ids; where a task opens is decided by lib/targets.js.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The tasks of an application. title: the name of the task (a locale key: the catalogue of
 * WP1.7, which references the existing label where the meaning is the same; the hero actions
 * keep their button labels). simple: where the task shows in simple mode ("row": the Tasks
 * row; "more": behind "More tasks"; "hero"; "card:<id>": inside that card; "none": no card).
 * needs: the set-up card that has to be on first (the task then shows under "More tasks" with a
 * "Set up" button for that card). body: the component both its drawer and its tab render.
 */
export const TASKS = [
    { id: 'deploy', title: k('Task.deploy.title'), simple: 'row' },
    { id: 'progress', title: k('Task.progress.title'), simple: 'hero', body: 'ProgressDrawer' },
    { id: 'logs', title: k('Task.logs.title'), simple: 'row', body: 'LogsView' },
    { id: 'command', title: k('Task.command.title'), simple: 'row', body: 'CommandRunner' },
    { id: 'rollback', title: k('Operations.rollback'), simple: 'row', needs: 'releases', body: 'ReleaseHistory' },
    { id: 'usage', title: k('Task.usage.title'), simple: 'row', body: 'MetricsView' },
    { id: 'fetch', title: k('Task.fetch.title'), simple: 'more' },
    { id: 'sample', title: k('Domain.project.sampleTitle'), simple: 'more' },
    { id: 'diagnostics', title: k('Operations.runDiagnostics'), simple: 'more', needs: 'preflight', body: 'DiagnosticsView' },
    { id: 'export', title: k('Task.export.title'), simple: 'card:backup', needs: 'backup' },
    // The helper restores only while backup and recovery is on (ops_import()), as it exports only then.
    { id: 'import', title: k('Operations.importBackup'), simple: 'card:backup', needs: 'backup' },
    { id: 'help', title: k('Task.help.title'), simple: 'more', body: 'HelpDrawer' },
    { id: 'start', title: k('Domain.actions.start'), simple: 'hero' },
    { id: 'restart', title: k('Domain.actions.restart'), simple: 'hero' },
    { id: 'restart-plain', title: k('Domain.actions.restartPlain'), simple: 'hero' },
    { id: 'stop', title: k('Domain.actions.stop'), simple: 'hero' },
    { id: 'enable', title: k('Domain.form.enabled'), simple: 'hero' },
    { id: 'disable', title: k('Card.danger.disable'), simple: 'card:danger' },
    { id: 'remove', title: k('Domain.confirm.removeTitle'), simple: 'card:danger' },
    { id: 'open-site', title: k('Domain.status.openSite'), simple: 'hero' },
];

export const taskById = id => TASKS.filter(task => task.id === id)[0] || null;

/** What a card of the operations answer needs to count as "on" for a task that depends on it. */
const FEATURE_OPTION = { releases: 'releases', preflight: 'diagnostics', backup: 'backup' };

const featureOn = (card, ctx) => {
    const operations = isObject(ctx) && isObject(ctx.operations) ? ctx.operations : null;
    const options = operations && isObject(operations.options) ? operations.options : null;
    return options ? Boolean(options[FEATURE_OPTION[card]]) : null;
};

/** The tasks that are an action of the hero: the action table of section 5.3 decides them. */
const HERO_TASKS = ['start', 'restart', 'restart-plain', 'stop', 'enable'];
/**
 * The tasks a running deployment refuses: the helper holds the deploy lock for every writer
 * (app-save, app-action, app-deploy, app-task, operations save, rollback and import; the sample
 * and "Remove" go through a save). "Stop" would get through, and the interface holds it back
 * (section 5.3). Reading tasks stay open: the logs, the charts, the diagnostics, the export.
 */
const WRITERS = [...HERO_TASKS, 'deploy', 'command', 'fetch', 'sample', 'rollback', 'import', 'disable', 'remove'];
/** The tasks that need no application: the help, and the sample, which creates one. */
const WITHOUT_APP = ['help', 'sample'];
/** What the helper refuses for a disabled application, and for one whose domain is suspended. */
const NEEDS_ENABLED = ['deploy', 'fetch', 'start', 'restart', 'restart-plain', 'stop'];
const NEEDS_ACTIVE_DOMAIN = [...NEEDS_ENABLED, 'command'];
/** The states in which a restore is accepted: no unit of the application is active. */
const RESTORABLE = ['stopped', 'failed', 'disabled', 'suspended', 'tampered'];

/** Why the hero does not offer an action in the state of a description (null: it does). */
const heroReason = (id, d) => {
    const slots = actionSlots(d);
    if (slots.primary === id || slots.secondary.indexOf(id) !== -1 || slots.more.indexOf(id) !== -1) {
        return null;
    }
    if (id === 'enable') {
        return 'alreadyEnabled';
    }
    if (d.state === 'starting' || d.state === 'stopping') {
        return 'changingState';
    }
    if (id === 'start') {
        return 'alreadyRunning';
    }
    return id === 'restart-plain' && d.state === 'running' ? 'noZeroDowntime' : 'notRunning';
};

/**
 * Whether a task can start now: {available, reason, needs, place}. `describe` is the description
 * of lib/appStatus.js (describeApp()); the answer never contradicts the hero (appActions()) or
 * the save model (describeSave()), so a card button, a hero button and a `?task=` link agree.
 *
 * - reason (when not available), the first that holds: "notConfigured" (the application is not
 *   set up; only the help and the sample work without one), "loading" (the answer that decides
 *   is not there yet), "needsCard" (with `needs`: the card to set up first), "appDisabled",
 *   "suspended", "deployRunning" (every task that writes), then what the task itself needs:
 *   "mustBeStopped" (restore: the application has to be stopped; the task offers "Stop"),
 *   "worker" (a background worker has no site), and for the hero actions the reason the action
 *   table does not offer them: "alreadyRunning" (Start), "notRunning" (Stop, Restart),
 *   "changingState" (while the application starts or stops), "noZeroDowntime" (Restart in place
 *   without a switchable zero-downtime instance), "alreadyEnabled" (Enable).
 * - place: where simple mode shows it; a task whose card is off moves to "more".
 */
export const taskState = (id, describe, ctx = null) => {
    const task = taskById(id);
    const d = isObject(describe) ? describe : {};
    if (!task) {
        return { available: false, reason: 'unknown', needs: null, place: 'none' };
    }
    const result = { available: true, reason: null, needs: null, place: task.simple };
    const refuse = reason => ({ ...result, available: false, reason });
    const configured = Boolean(d.state) && d.state !== 'notConfigured';
    if (!configured && WITHOUT_APP.indexOf(id) === -1) {
        return refuse('notConfigured');
    }
    if (task.needs) {
        const on = featureOn(task.needs, ctx);
        if (on === null) {
            return refuse('loading');
        }
        if (!on) {
            return { available: false, reason: 'needsCard', needs: task.needs, place: task.simple === 'row' ? 'more' : task.simple };
        }
    }
    if (d.state === 'disabled' && (NEEDS_ENABLED.indexOf(id) !== -1 || id === 'disable')) {
        return refuse('appDisabled');
    }
    if (d.state === 'suspended' && NEEDS_ACTIVE_DOMAIN.indexOf(id) !== -1) {
        return refuse('suspended');
    }
    if (deployRunning(d) && WRITERS.indexOf(id) !== -1) {
        return refuse('deployRunning');
    }
    if (HERO_TASKS.indexOf(id) !== -1) {
        const reason = heroReason(id, d);
        return reason ? refuse(reason) : result;
    }
    if (id === 'import' && RESTORABLE.indexOf(d.state) === -1) {
        // Restoring replaces the configuration: only while nothing runs.
        return refuse('mustBeStopped');
    }
    if (id === 'open-site' && d.worker) {
        return refuse('worker');
    }
    return result;
};
