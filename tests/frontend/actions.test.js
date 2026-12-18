// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import {
    ACTIONS, BUILT, BUILT_ALL, STAGE, STAGES, TASKS, actionSlots, advancedTarget, appActions, asksBeforeRestart, cardTarget, deployRunning, jobRunning, legacyTab, resolveTab,
    restartNeedsConfirmation, saveGate, taskById, taskState, taskTarget,
} from '../../src/frontend/lib/actions';
import * as appActionsModule from '../../src/frontend/lib/appActions';
import * as tasksModule from '../../src/frontend/lib/tasks';
import * as targetsModule from '../../src/frontend/lib/targets';
import { describeApp } from '../../src/frontend/lib/appStatus';
import { CARDS } from '../../src/frontend/lib/cards';
import { STATUS, answers, demo, processDown, variant } from './fixtures';

// lib/actions.js (docs/UI-REDESIGN.md sections 3.1, 3.2, 5.3, 6.4 and 12.7): the action table of
// the hero for both roles, what each action needs, the deployment gate, and where every task
// opens per mode and development stage.

const describeOf = (set, isAdmin = true, options = {}) => describeApp(set.app, set.status, null, isAdmin, { runtimes: demo.admin.context.runtimes, ...options });
const ids = actions => ({ primary: actions.primary ? actions.primary.id : null, secondary: actions.secondary.map(item => item.id), more: actions.more.map(item => item.id) });
const RUNNING_MORE = ['stop', 'open-site', 'command', 'logs', 'help', 'options'];

test('the action table: one row per state, for both roles', () => {
    for (const isAdmin of [true, false]) {
        const role = isAdmin ? 'admin' : 'customer';
        const slots = (key, status = null, app = null) => ids(appActions(describeOf(variant(key, { status, app, role }), isAdmin)));
        // Not set up: the wizard.
        expect(slots('notSetUp')).toEqual({ primary: 'wizard', secondary: [], more: [] });
        // Suspended: no action; Disabled: Enable the application.
        expect(slots('running', STATUS.suspended)).toEqual({ primary: null, secondary: [], more: ['advanced'] });
        expect(slots('running', STATUS.disabled)).toEqual({ primary: 'enable', secondary: [], more: ['advanced'] });
        // Deploying: View progress; Stop is there, disabled with its reason.
        expect(slots('running', STATUS.deploying)).toEqual({ primary: 'progress', secondary: [], more: ['stop'] });
        // Stopped for safety: Start again; administrators get Technical details, customers Copy details; no Stop.
        expect(slots('running', STATUS.tampered)).toEqual({ primary: 'start', secondary: [isAdmin ? 'details' : 'copy-details'], more: [] });
        // Starting, Stopping: no primary action (the badge shows progress), View logs.
        expect(slots('running', STATUS.starting)).toEqual({ primary: null, secondary: ['logs'], more: [] });
        expect(slots('running', STATUS.stopping)).toEqual({ primary: null, secondary: ['logs'], more: [] });
        // Failed: View logs, Start again and "Edit start command"; the worker has no build command.
        expect(slots('failed')).toEqual({ primary: 'logs', secondary: ['start', 'edit-start'], more: ['command', 'advanced'] });
        expect(slots('running', { service: { active_state: 'failed', result: 'exit-code' } }))
            .toEqual({ primary: 'logs', secondary: ['start', 'edit-start'], more: ['deploy', 'command', 'advanced'] });
        // Stopped: Start (the prebuilt binary does not build).
        expect(slots('stopped')).toEqual({ primary: 'start', secondary: [], more: ['command', 'logs'] });
        expect(slots('running', STATUS.stoppedByUser)).toEqual({ primary: 'start', secondary: [], more: ['deploy', 'command', 'logs'] });
        // Running: Build & restart, Restart, and the menu.
        expect(slots('running')).toEqual({ primary: 'deploy', secondary: ['restart'], more: RUNNING_MORE });
        // Running with a problem (rows 8, 9, 10 and 12): View logs, Restart; the displaced action stays in the menu.
        const problem = { primary: 'logs', secondary: ['restart'], more: ['deploy', 'stop', 'open-site', 'command', 'help', 'options'] };
        expect(slots('running', STATUS.notReachable)).toEqual(problem);
        expect(slots('running', STATUS.unhealthy)).toEqual(problem);
        expect(slots('running', STATUS.deployFailed)).toEqual(problem);
        expect(ids(appActions(describeOf(processDown(), isAdmin)))).toEqual(problem);
        // Running, pending changes: Restart now, or Deploy now.
        expect(slots('running', STATUS.pendingRestart)).toEqual({ primary: 'restart', secondary: [], more: ['deploy', ...RUNNING_MORE] });
        expect(slots('running', STATUS.pendingBuild)).toEqual({ primary: 'deploy', secondary: [], more: ['restart', ...RUNNING_MORE] });
        // A paused health watch is a warning, not a reason to take the actions away.
        expect(slots('running', STATUS.watchPaused)).toEqual({ primary: 'deploy', secondary: ['restart'], more: RUNNING_MORE });
    }
});

test('the action table: what an application cannot have is left out', () => {
    // No build command: the primary action is "Restart", and no second "Restart" stands next to it.
    const noBuild = describeOf(variant('running', { app: { config: { buildCmd: '' } } }));
    expect(ids(appActions(noBuild))).toEqual({ primary: 'restart', secondary: [], more: RUNNING_MORE });
    expect(ids(appActions(describeOf(variant('running', { app: { config: { buildCmd: '   ' } } })))).primary).toBe('restart');
    // "Restart in place" only while a zero-downtime instance can be switched.
    const zd = describeOf(variant('running', { status: STATUS.switchable }));
    expect(ids(appActions(zd)).more).toEqual(['restart-plain', ...RUNNING_MORE]);
    // A background worker has no site to open.
    const worker = describeOf(variant('failed', { status: { service: { active_state: 'active', result: 'success', restarts: 0 } } }));
    expect(ids(appActions(worker))).toEqual({ primary: 'restart', secondary: [], more: ['stop', 'command', 'logs', 'help', 'options'] });
    // "Deploy now" for pending build-level changes also runs without a build command.
    const pending = describeOf(variant('running', { status: STATUS.pendingBuild, app: { config: { buildCmd: '' } } }));
    expect(ids(appActions(pending))).toEqual({ primary: 'deploy', secondary: [], more: ['restart', ...RUNNING_MORE] });
    // In the Advanced console "Open in Advanced" is not offered.
    expect(ids(appActions(describeOf(variant('running', { status: STATUS.disabled })), { view: 'advanced' })).more).toEqual([]);
    expect(ids(appActions(describeOf(answers('failed')), { view: 'advanced' })).more).toEqual(['command']);
    expect(actionSlots(null)).toEqual({ primary: null, secondary: [], more: [] });
    expect(actionSlots({ state: 'nonsense' })).toEqual({ primary: null, secondary: [], more: [] });
    // The description carries the same ids.
    const d = describeOf(answers('running'));
    expect({ primary: d.primary, secondary: d.secondary, more: d.more }).toEqual({ primary: 'deploy', secondary: ['restart'], more: RUNNING_MORE });
});

test('labels, requests and parameters of the actions', () => {
    const running = appActions(describeOf(answers('running')));
    expect(running.primary).toMatchObject({ id: 'deploy', label: 'deploy', kind: 'control', op: 'deploy', disabled: null });
    expect(running.secondary[0]).toMatchObject({ id: 'restart', label: 'restart', kind: 'control', op: 'restart' });
    const zd = appActions(describeOf(variant('running', { status: STATUS.switchable })));
    expect(zd.more[0]).toMatchObject({ id: 'restart-plain', kind: 'control', op: 'restart', plain: true });
    // Failed and stopped for safety say "Start again"; pending changes say "Restart now" and "Deploy now".
    expect(appActions(describeOf(answers('failed'))).secondary.map(item => [item.id, item.label, item.kind])).toEqual([['start', 'startAgain', 'control'], ['edit-start', 'edit-start', 'card']]);
    expect(appActions(describeOf(answers('failed'))).secondary[1].card).toBe('commands');
    expect(appActions(describeOf(variant('running', { status: STATUS.tampered }))).primary.label).toBe('startAgain');
    expect(appActions(describeOf(answers('stopped'))).primary.label).toBe('start');
    expect(appActions(describeOf(variant('running', { status: STATUS.pendingRestart }))).primary).toMatchObject({ id: 'restart', label: 'restartNow' });
    expect(appActions(describeOf(variant('running', { status: STATUS.pendingBuild }))).primary).toMatchObject({ id: 'deploy', label: 'deployNow' });
    expect(appActions(describeOf(variant('running', { status: STATUS.pendingBuild }))).more[0]).toMatchObject({ id: 'restart', label: 'restart' });
    // Enable saves; the tasks and the site link carry no request.
    expect(appActions(describeOf(variant('running', { status: STATUS.disabled }))).primary).toMatchObject({ id: 'enable', kind: 'save', body: { enabled: true } });
    expect(appActions(describeOf(variant('running', { status: STATUS.deploying }))).primary).toMatchObject({ id: 'progress', kind: 'task', task: 'progress' });
    // "View logs" opens the build log after a failed deployment and the process's log when one process is down.
    expect(appActions(describeOf(answers('failed'))).primary).toMatchObject({ id: 'logs', kind: 'task', task: 'logs', params: null });
    expect(appActions(describeOf(variant('failed', { status: STATUS.restartFailed }))).primary.params).toEqual({ source: 'deploy' });
    expect(appActions(describeOf(variant('running', { status: STATUS.deployFailed }))).primary.params).toEqual({ source: 'deploy' });
    expect(appActions(describeOf(processDown())).primary.params).toEqual({ process: 'queue' });
    // Every id the table uses is a known action.
    const used = new Set();
    Object.values(STATUS).forEach(status => {
        const d = describeOf(variant('running', { status }));
        [d.primary, ...d.secondary, ...d.more].filter(Boolean).forEach(id => used.add(id));
    });
    expect(Array.from(used).filter(id => !ACTIONS[id])).toEqual([]);
});

test('a disabled action always carries its reason', () => {
    // A deployment runs: Stop is shown, disabled, with "A deployment is running.".
    const deploying = appActions(describeOf(variant('running', { status: STATUS.deploying })));
    expect(deploying.more[0]).toMatchObject({ id: 'stop', disabled: 'deployRunning' });
    expect(deploying.primary.disabled).toBe(null);
    // While a save or an action of this application is in flight the buttons that write are
    // disabled; opening the logs, the site or the help is not.
    const busy = appActions(describeOf(answers('running')), { busy: true });
    expect([busy.primary, ...busy.secondary, ...busy.more].map(item => [item.id, item.disabled])).toEqual([
        ['deploy', 'busy'], ['restart', 'busy'], ['stop', 'busy'], ['open-site', null], ['command', null], ['logs', null], ['help', null], ['options', null],
    ]);
    expect(appActions(describeOf(variant('running', { status: STATUS.disabled })), { busy: true }).primary.disabled).toBe('busy');
    expect(appActions(describeOf(answers('running'))).primary.disabled).toBe(null);
});

test('confirmations: Stop always, Restart by mode and preference, never where it can switch', () => {
    const confirmOf = (set, options, pickId = 'restart') => {
        const actions = appActions(describeOf(set), options);
        return [actions.primary, ...actions.secondary, ...actions.more].filter(item => item && item.id === pickId)[0].confirm;
    };
    const running = answers('running');
    expect(confirmOf(running, {}, 'stop')).toBe('stop');
    // Unset preference: asked in Simple, not asked in Advanced (decision D4).
    expect(confirmOf(running, { view: 'simple' })).toBe('restart');
    expect(confirmOf(running, { view: 'simple' }, 'deploy')).toBe('restart');
    expect(confirmOf(running, { view: 'advanced' })).toBe(null);
    expect(confirmOf(running, { view: 'advanced' }, 'deploy')).toBe(null);
    expect(confirmOf(running, { prefs: { confirmRestart: null } })).toBe('restart');
    // The account's choice wins in both modes ("Do not ask again", "View options").
    expect(confirmOf(running, { view: 'simple', prefs: { confirmRestart: false } })).toBe(null);
    expect(confirmOf(running, { view: 'advanced', prefs: { confirmRestart: true } })).toBe('restart');
    // Where zero-downtime can switch there is no dialog; "Restart in place" interrupts and asks.
    const zd = variant('running', { status: STATUS.switchable });
    expect(confirmOf(zd, { view: 'simple' })).toBe(null);
    expect(confirmOf(zd, { view: 'simple' }, 'deploy')).toBe(null);
    expect(confirmOf(zd, { view: 'simple' }, 'restart-plain')).toBe('restart');
    expect(confirmOf(zd, { view: 'advanced' }, 'restart-plain')).toBe(null);
    // The next restart of this instance is a plain one: it asks again.
    expect(confirmOf(variant('running', { status: STATUS.plainRestart }), { view: 'simple' })).toBe('restart');
    // Nothing runs: nothing is interrupted.
    expect(confirmOf(variant('running', { status: STATUS.stoppedByUser }), {}, 'deploy')).toBe(null);
    expect(confirmOf(answers('failed'), {}, 'start')).toBe(null);
    // Stopped for safety: "Start again" repeats the cause first.
    expect(confirmOf(variant('running', { status: STATUS.tampered }), {}, 'start')).toBe('tampered');
    expect(asksBeforeRestart(null, 'simple')).toBe(true);
    expect(asksBeforeRestart({}, 'advanced')).toBe(false);
    expect(asksBeforeRestart({ confirmRestart: 'yes' }, 'advanced')).toBe(false);
    expect(restartNeedsConfirmation()).toBe(false);
    expect(restartNeedsConfirmation({ running: true })).toBe(true);
    expect(restartNeedsConfirmation({ running: true, canSwitch: true })).toBe(false);
    expect(restartNeedsConfirmation({ running: true, canSwitch: true, plain: true })).toBe(true);
});

test('saveGate: a running deployment closes every writer, as a state of the page', () => {
    expect(saveGate(answers('running').status)).toEqual({ open: true, reason: null });
    expect(saveGate(variant('running', { status: STATUS.deploying }).status)).toEqual({ open: false, reason: 'deployRunning' });
    expect(saveGate(variant('running', { status: STATUS.queued }).status)).toEqual({ open: false, reason: 'deployRunning' });
    // The job is over, whether it succeeded or failed.
    expect(saveGate(variant('running', { status: STATUS.deployFailed }).status).open).toBe(true);
    expect(saveGate(answers('stopped').status).open).toBe(true);
    expect(saveGate(null)).toEqual({ open: true, reason: null });
    expect([{ state: 'queued' }, { state: 'running' }, { state: 'succeeded' }, { state: 'failed' }, { state: 'none' }, null, 'running'].map(jobRunning))
        .toEqual([true, true, false, false, false, false, false]);
});

test('taskState: what a task needs before it can start', () => {
    const ctxOf = set => ({ operations: set.operations });
    const state = (id, set, ctx) => taskState(id, describeOf(set), ctx === undefined ? ctxOf(set) : ctx);
    const running = answers('running');
    const deploying = variant('running', { status: STATUS.deploying });
    expect(state('deploy', running)).toEqual({ available: true, reason: null, needs: null, place: 'row' });
    // Deploy: disabled with a reason while a deployment runs, while disabled or suspended.
    expect(state('deploy', deploying)).toMatchObject({ available: false, reason: 'deployRunning' });
    expect(state('deploy', variant('running', { status: STATUS.disabled }))).toMatchObject({ available: false, reason: 'appDisabled' });
    expect(state('deploy', variant('running', { status: STATUS.suspended }))).toMatchObject({ available: false, reason: 'suspended' });
    expect(state('deploy', answers('notSetUp'), null)).toMatchObject({ available: false, reason: 'notConfigured' });
    // Run a command and Download a binary need a set-up application and no running deployment.
    expect(state('command', running).available).toBe(true);
    expect(state('command', deploying)).toMatchObject({ available: false, reason: 'deployRunning' });
    expect(state('command', answers('notSetUp'), null)).toMatchObject({ available: false, reason: 'notConfigured' });
    expect(state('fetch', deploying)).toMatchObject({ available: false, reason: 'deployRunning', place: 'more' });
    // Roll back needs the releases card; without it the task waits under "More tasks" with "Set up".
    expect(state('rollback', running)).toEqual({ available: true, reason: null, needs: null, place: 'row' });
    const off = { operations: { options: { releases: false, diagnostics: false, backup: false } } };
    expect(state('rollback', running, off)).toEqual({ available: false, reason: 'needsCard', needs: 'releases', place: 'more' });
    expect(state('rollback', deploying)).toMatchObject({ available: false, reason: 'deployRunning' });
    // Until the operations answer is there nobody knows.
    expect(state('rollback', running, {})).toMatchObject({ available: false, reason: 'loading' });
    // Run diagnostics needs Preflight checks; Export needs Backup and recovery.
    expect(state('diagnostics', running).available).toBe(true);
    expect(state('diagnostics', running, off)).toEqual({ available: false, reason: 'needsCard', needs: 'preflight', place: 'more' });
    expect(state('export', running)).toEqual({ available: false, reason: 'needsCard', needs: 'backup', place: 'card:backup' });
    expect(state('export', running, { operations: { options: { backup: true } } }).available).toBe(true);
    // Restore: needs Backup and recovery (the helper restores only while it is on, WP3.4), and only while
    // the application is stopped; the task then offers "Stop".
    const backupOn = set => ({ operations: { options: { ...set.operations.options, backup: true } } });
    expect(state('import', running)).toEqual({ available: false, reason: 'needsCard', needs: 'backup', place: 'card:backup' });
    expect(state('import', running, backupOn(running))).toMatchObject({ available: false, reason: 'mustBeStopped', place: 'card:backup' });
    expect(state('import', answers('stopped'), backupOn(answers('stopped'))).available).toBe(true);
    expect(state('import', answers('failed'), backupOn(answers('failed'))).available).toBe(true);
    expect(state('import', deploying, backupOn(deploying))).toMatchObject({ available: false, reason: 'deployRunning' });
    // Remove is refused while a deployment runs, and so is the sample (it writes the folder and
    // saves the settings); logs, charts, progress and help always open.
    expect(state('remove', deploying)).toMatchObject({ available: false, reason: 'deployRunning', place: 'card:danger' });
    expect(state('sample', deploying)).toMatchObject({ available: false, reason: 'deployRunning', place: 'more' });
    expect(['logs', 'usage', 'help', 'progress'].map(id => state(id, deploying).available)).toEqual([true, true, true, true]);
    expect(state('open-site', answers('failed'))).toMatchObject({ available: false, reason: 'worker' });
    expect(state('open-site', running).available).toBe(true);
    expect(state('stop', deploying)).toMatchObject({ available: false, reason: 'deployRunning' });
    expect(state('start', variant('running', { status: STATUS.disabled }))).toMatchObject({ available: false, reason: 'appDisabled' });
    expect(taskState('nonsense', describeOf(running))).toEqual({ available: false, reason: 'unknown', needs: null, place: 'none' });
    // Every task of section 3.2 is known, each once.
    expect(TASKS.map(task => task.id).sort()).toEqual(['command', 'deploy', 'diagnostics', 'disable', 'enable', 'export', 'fetch', 'help', 'import', 'logs',
        'open-site', 'progress', 'remove', 'restart', 'restart-plain', 'rollback', 'sample', 'start', 'stop', 'usage']);
    expect(taskById('logs').body).toBe('LogsView');
});

test('a running deployment closes every writer, also under a state that hides the job', () => {
    const ctx = { operations: { options: { releases: true, diagnostics: true, backup: true } } };
    const reasons = (d, list) => list.map(id => [id, taskState(id, d, ctx).reason]);
    const all = (list, reason) => list.map(id => [id, reason]);
    // The usual case: the state itself says "deploying". Every task that writes waits.
    const deploying = describeOf(variant('running', { status: STATUS.deploying }));
    expect([deploying.state, deploying.deployRunning, deployRunning(deploying)]).toEqual(['deploying', true, true]);
    const writers = ['deploy', 'command', 'rollback', 'fetch', 'sample', 'import', 'start', 'restart', 'restart-plain', 'stop', 'enable', 'disable', 'remove'];
    expect(TASKS.map(task => task.id).filter(id => taskState(id, deploying, ctx).reason === 'deployRunning')).toEqual(writers);
    expect(TASKS.map(task => task.id).filter(id => taskState(id, deploying, ctx).available)).toEqual(['progress', 'logs', 'usage', 'diagnostics', 'export', 'help', 'open-site']);
    // "Save disabled, download, enable on success" (section 4.6): the job works under the state
    // "disabled". The gate is closed, and the hero does not lead into the refusal.
    const set = variant('running', { status: { ...STATUS.disabled, ...STATUS.deploying } });
    const disabled = describeOf(set);
    expect([disabled.state, disabled.deployRunning, deployRunning(disabled), saveGate(set.status).open]).toEqual(['disabled', true, true, false]);
    expect(appActions(disabled).primary).toMatchObject({ id: 'enable', kind: 'save', disabled: 'deployRunning' });
    expect(appActions(disabled, { busy: true }).primary.disabled).toBe('busy');
    // The tasks agree with the hero and with the gate: what only the job blocks names the job.
    expect(reasons(disabled, ['enable', 'command', 'sample', 'rollback', 'import', 'remove'])).toEqual(all(['enable', 'command', 'sample', 'rollback', 'import', 'remove'], 'deployRunning'));
    expect(reasons(disabled, ['deploy', 'fetch', 'start', 'restart', 'restart-plain', 'stop', 'disable']))
        .toEqual(all(['deploy', 'fetch', 'start', 'restart', 'restart-plain', 'stop', 'disable'], 'appDisabled'));
    expect(reasons(disabled, ['logs', 'usage', 'help', 'progress', 'diagnostics', 'export', 'open-site'])).toEqual(all(['logs', 'usage', 'help', 'progress', 'diagnostics', 'export', 'open-site'], null));
    // The same under "suspended".
    const suspended = describeOf(variant('running', { status: { ...STATUS.suspended, ...STATUS.deploying } }));
    expect([suspended.state, suspended.deployRunning]).toEqual(['suspended', true]);
    expect(reasons(suspended, ['disable', 'remove', 'sample', 'rollback', 'import'])).toEqual(all(['disable', 'remove', 'sample', 'rollback', 'import'], 'deployRunning'));
    expect(reasons(suspended, ['deploy', 'fetch', 'command', 'start', 'stop'])).toEqual(all(['deploy', 'fetch', 'command', 'start', 'stop'], 'suspended'));
    // Without a job nothing of this holds; a row of the list knows no job.
    expect([deployRunning(describeOf(answers('running'))), deployRunning(describeOf(variant('running', { status: STATUS.deployFailed }))), deployRunning(null), deployRunning({ state: 'deploying' })])
        .toEqual([false, false, false, true]);
    expect(appActions(describeOf(variant('running', { status: STATUS.disabled }))).primary.disabled).toBe(null);
});

test('taskState: the hero actions follow the action table', () => {
    const ctx = { operations: { options: { releases: true, diagnostics: true, backup: true } } };
    const hero = ['start', 'restart', 'restart-plain', 'stop', 'enable'];
    const reasons = (set, list = hero) => list.map(id => taskState(id, describeOf(set), ctx).reason);
    // Running: Restart and Stop. There is nothing to start, "Restart in place" needs a switchable
    // zero-downtime instance, and the application is enabled already.
    expect(reasons(answers('running'))).toEqual(['alreadyRunning', null, 'noZeroDowntime', null, 'alreadyEnabled']);
    expect(reasons(variant('running', { status: STATUS.switchable }))).toEqual(['alreadyRunning', null, null, null, 'alreadyEnabled']);
    expect(reasons(variant('running', { status: STATUS.unhealthy }))).toEqual(['alreadyRunning', null, 'noZeroDowntime', null, 'alreadyEnabled']);
    expect(reasons(variant('running', { status: STATUS.pendingBuild }))).toEqual(['alreadyRunning', null, 'noZeroDowntime', null, 'alreadyEnabled']);
    expect(reasons(variant('running', { app: { config: { buildCmd: '' } } }))).toEqual(['alreadyRunning', null, 'noZeroDowntime', null, 'alreadyEnabled']);
    // Stopped, failed, stopped for safety, not running: Start; nothing to stop or to restart.
    for (const set of [answers('stopped'), answers('failed'), variant('running', { status: STATUS.tampered }), variant('running', { status: STATUS.inactive })]) {
        expect(reasons(set)).toEqual([null, 'notRunning', 'notRunning', 'notRunning', 'alreadyEnabled']);
    }
    // Starting, stopping: the hero offers nothing until the state settles.
    expect(reasons(variant('running', { status: STATUS.starting }))).toEqual(['changingState', 'changingState', 'changingState', 'changingState', 'alreadyEnabled']);
    expect(reasons(variant('running', { status: STATUS.stopping }))).toEqual(['changingState', 'changingState', 'changingState', 'changingState', 'alreadyEnabled']);
    // Disabled: only Enable. Suspended: nothing.
    const disabled = variant('running', { status: STATUS.disabled });
    const suspended = variant('running', { status: STATUS.suspended });
    expect(reasons(disabled)).toEqual(['appDisabled', 'appDisabled', 'appDisabled', 'appDisabled', null]);
    expect(reasons(suspended)).toEqual(['suspended', 'suspended', 'suspended', 'suspended', 'alreadyEnabled']);
    // The rule behind the rows: a hero task is available exactly when the hero offers the action, enabled.
    const sets = Object.keys(STATUS).map(key => variant('running', { status: STATUS[key] }))
        .concat([answers('running'), answers('stopped'), answers('failed'), answers('notSetUp'), variant('running', { status: { ...STATUS.disabled, ...STATUS.deploying } })]);
    sets.forEach((set, index) => {
        const d = describeOf(set);
        const actions = appActions(d);
        const offered = [actions.primary, ...actions.secondary, ...actions.more].filter(item => item && !item.disabled).map(item => item.id);
        hero.forEach(id => {
            expect([index, d.state, id, taskState(id, d, ctx).available]).toEqual([index, d.state, id, offered.indexOf(id) !== -1]);
        });
    });
    // What the helper refuses besides: a build and a download need an enabled application on an
    // active domain, a command the active domain; an application that is off cannot be disabled again.
    expect(reasons(disabled, ['deploy', 'fetch', 'command', 'disable', 'remove'])).toEqual(['appDisabled', 'appDisabled', null, 'appDisabled', null]);
    expect(reasons(suspended, ['deploy', 'fetch', 'command', 'disable', 'remove'])).toEqual(['suspended', 'suspended', 'suspended', null, null]);
    // Restore: accepted whenever nothing runs, also on a suspended domain.
    expect([suspended, disabled, variant('running', { status: STATUS.tampered })].map(set => reasons(set, ['import'])[0])).toEqual([null, null, null]);
    expect([variant('running', { status: STATUS.starting }), variant('running', { status: STATUS.unhealthy })].map(set => reasons(set, ['import'])[0])).toEqual(['mustBeStopped', 'mustBeStopped']);
});

test('taskState: a domain without an application has the help and the sample, nothing else', () => {
    const none = describeOf(answers('notSetUp'));
    expect(none.state).toBe('notConfigured');
    for (const ctx of [null, {}, { operations: { options: { releases: true, diagnostics: true, backup: true } } }]) {
        expect(TASKS.map(task => task.id).filter(id => taskState(id, none, ctx).available)).toEqual(['sample', 'help']);
        expect(TASKS.map(task => task.id).filter(id => taskState(id, none, ctx).reason !== 'notConfigured')).toEqual(['sample', 'help']);
    }
    // No description at all (the page has not loaded): the same.
    expect(taskState('logs', null)).toEqual({ available: false, reason: 'notConfigured', needs: null, place: 'row' });
    expect(taskState('help', null).available).toBe(true);
});

test('lib/actions.js is its three parts, exported as one', () => {
    const parts = { ...appActionsModule, ...tasksModule, ...targetsModule };
    const whole = { ACTIONS, BUILT, BUILT_ALL, STAGE, STAGES, TASKS, actionSlots, advancedTarget, appActions, asksBeforeRestart, cardTarget, deployRunning, jobRunning,
        legacyTab, resolveTab, restartNeedsConfirmation, saveGate, taskById, taskState, taskTarget };
    expect(Object.keys(parts).sort()).toEqual(Object.keys(whole).sort());
    Object.keys(whole).forEach(name => expect([name, parts[name] === whole[name]]).toEqual([name, true]));
    // No name is exported by two parts.
    expect(Object.keys(appActionsModule).length + Object.keys(tasksModule).length + Object.keys(targetsModule).length).toBe(Object.keys(parts).length);
});

test('taskTarget: every task of the final table, in both modes', () => {
    const stage = 'console';
    const at = (task, view, params) => taskTarget(task, view, { stage, siteId: 7, params });
    const site = query => ({ site_id: 7, ...query });
    // Hero actions: the hero in Simple, the header in Advanced.
    ['deploy', 'start', 'restart', 'restart-plain', 'stop', 'enable'].forEach(task => {
        expect([task, at(task, 'simple')]).toEqual([task, { place: 'hero', path: '/domain', query: site({}), body: null }]);
        expect([task, at(task, 'advanced')]).toEqual([task, { place: 'header', path: '/domain', query: site({}), body: null }]);
    });
    // Deployment progress: the drawer in Simple; inline in the header in Advanced, nothing opens by itself.
    expect(at('progress', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: site({ task: 'progress' }), body: 'ProgressDrawer' });
    expect(at('progress', 'advanced')).toEqual({ place: 'header', path: '/domain', query: site({}), body: 'ProgressDrawer' });
    // Tasks with a body: a drawer in Simple, a tab in Advanced.
    expect(at('logs', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: site({ task: 'logs' }), body: 'LogsView' });
    // The Logs tab clears the log options the link does not name (a record or a process of an earlier visit).
    expect(at('logs', 'advanced')).toEqual({ place: 'tab', path: '/domain', query: site({ tab: 'logs', source: null, deployment: null, process: null, q: null }), body: 'LogsView' });
    expect(at('command', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: site({ task: 'command' }), body: 'CommandRunner' });
    expect(at('command', 'advanced')).toEqual({ place: 'tab', path: '/domain', query: site({ tab: 'tasks' }), body: 'CommandRunner' });
    expect(at('rollback', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: site({ task: 'rollback' }), body: 'ReleaseHistory' });
    expect(at('rollback', 'advanced')).toEqual({ place: 'tab', path: '/domain', query: site({ tab: 'deployments', list: 'history' }), body: 'ReleaseHistory' });
    expect(at('usage', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: site({ task: 'usage' }), body: 'MetricsView' });
    expect(at('usage', 'advanced')).toEqual({ place: 'tab', path: '/domain', query: site({ tab: 'overview' }), body: 'MetricsView' });
    expect(at('diagnostics', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: site({ task: 'diagnostics' }), body: 'DiagnosticsView' });
    expect(at('diagnostics', 'advanced')).toEqual({ place: 'tab', path: '/domain', query: site({ tab: 'deployments' }), body: 'DiagnosticsView' });
    // The same drawer in both modes; Advanced opens it from Deployments or from Backup and recovery.
    expect(at('fetch', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: site({ task: 'fetch' }), body: null });
    expect(at('fetch', 'advanced')).toEqual({ place: 'drawer', path: '/domain', query: site({ tab: 'deployments', task: 'fetch' }), body: null });
    expect(at('sample', 'advanced').query).toEqual(site({ tab: 'deployments', task: 'sample' }));
    expect(at('import', 'simple').query).toEqual(site({ task: 'import' }));
    expect(at('import', 'advanced')).toEqual({ place: 'drawer', path: '/domain', query: site({ tab: 'settings', section: 'backup', task: 'import' }), body: null });
    expect(at('help', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: site({ task: 'help' }), body: 'HelpDrawer' });
    expect(at('help', 'advanced')).toEqual({ place: 'drawer', path: '/domain', query: site({ task: 'help' }), body: 'HelpDrawer' });
    // Tasks that live in a card.
    expect(at('export', 'simple')).toEqual({ place: 'card', path: '/domain', query: site({ card: 'backup' }), body: null });
    expect(at('export', 'advanced')).toEqual({ place: 'section', path: '/domain', query: site({ tab: 'settings', section: 'backup' }), body: null });
    ['disable', 'remove'].forEach(task => {
        expect(at(task, 'simple').query).toEqual(site({ card: 'danger' }));
        expect(at(task, 'advanced').query).toEqual(site({ tab: 'settings', section: 'danger' }));
    });
    expect(at('open-site', 'simple')).toEqual({ place: 'external', path: null, query: {}, body: null });
    // Parameters of the logs travel with the link; anything else is dropped.
    expect(at('logs', 'simple', { source: 'deploy', process: 'queue', junk: 1, q: '' }).query).toEqual(site({ task: 'logs', source: 'deploy', process: 'queue' }));
    expect(at('logs', 'advanced', { source: 'deployment', deployment: 'abc' }).query).toEqual(site({ tab: 'logs', source: 'deployment', deployment: 'abc', process: null, q: null }));
    expect(at('command', 'simple', { source: 'deploy' }).query).toEqual(site({ task: 'command' }));
    // No link writes the mode: a link lands where the account's mode puts the task.
    TASKS.forEach(task => ['simple', 'advanced'].forEach(view => {
        const target = at(task.id, view);
        expect([task.id, view, target !== null && !Object.prototype.hasOwnProperty.call(target.query, 'view')]).toEqual([task.id, view, true]);
    }));
    // The home's own elements.
    expect(at('add', 'simple')).toEqual({ place: 'page', path: '/add', query: { site_id: 7 }, body: null });
    expect(taskTarget('add', 'advanced', { stage })).toEqual({ place: 'page', path: '/add', query: {}, body: null });
    expect(at('setup', 'simple')).toEqual({ place: 'page', path: '/add', query: { site_id: 7 }, body: null });
    // An account that prefers Advanced gets the manual form on the application page.
    expect(at('setup', 'advanced')).toEqual({ place: 'page', path: '/domain', query: site({}), body: null });
    expect(at('open', 'simple')).toEqual({ place: 'page', path: '/domain', query: site({}), body: null });
    expect(at('open', 'advanced')).toEqual({ place: 'page', path: '/domain', query: site({}), body: null });
    expect(at('nonsense', 'simple')).toBe(null);
    expect(taskTarget('logs', 'simple', { stage: 'later' })).toBe(null);
    expect(taskTarget(null)).toBe(null);
    expect(taskTarget('logs', 'simple', { stage }).query).toEqual({ task: 'logs' });
});

test('taskTarget: the stage table of the development stages', () => {
    // Stage "simple" as the table of section 12.7 describes it: every drawer, form and the wizard built.
    const at = (task, view, stage) => taskTarget(task, view, { stage, siteId: 7, built: BUILT_ALL });
    // "Add application": the list of domains without an application until the wizard exists.
    expect(at('add', 'simple', 'foundation')).toEqual({ place: 'home', path: '/overview', query: { state: 'notsetup' }, body: null });
    expect(at('add', 'simple', 'simple').path).toBe('/add');
    expect(at('add', 'advanced', 'console').path).toBe('/add');
    // Row "Set up": the old page, then the wizard, then the wizard or the manual form.
    expect(at('setup', 'simple', 'foundation')).toEqual({ place: 'page', path: '/domain', query: { site_id: 7 }, body: null });
    expect(at('setup', 'advanced', 'foundation').path).toBe('/domain');
    expect(at('setup', 'simple', 'simple').path).toBe('/add');
    expect(at('setup', 'advanced', 'simple').path).toBe('/add');
    expect(at('setup', 'advanced', 'console').path).toBe('/domain');
    // Row name, "Open application": the page, in the account's mode.
    STAGES.forEach(stage => expect(at('open', 'advanced', stage)).toEqual({ place: 'page', path: '/domain', query: { site_id: 7 }, body: null }));
    // "View logs": the old Logs tab; then the drawer in Simple and the old tab in Advanced; then drawer or tab=logs.
    expect(at('logs', 'simple', 'foundation')).toEqual({ place: 'tab', path: '/domain', query: { site_id: 7, tab: 'logs' }, body: null });
    expect(at('logs', 'advanced', 'foundation').query).toEqual({ site_id: 7, tab: 'logs' });
    expect(at('logs', 'simple', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: { site_id: 7, task: 'logs' }, body: 'LogsView' });
    expect(at('logs', 'advanced', 'simple')).toEqual({ place: 'tab', path: '/domain', query: { site_id: 7, tab: 'logs' }, body: null });
    expect(at('logs', 'advanced', 'console').body).toBe('LogsView');
    expect(taskTarget('logs', 'simple', { stage: 'foundation', siteId: 7, params: { source: 'deploy' } }).query).toEqual({ site_id: 7, tab: 'logs', source: 'deploy' });
    // While the page is the old one, every task lands on the tab that holds it (the progress: the header of stage "simple").
    const legacy = { progress: 'overview', usage: 'overview', command: 'project', fetch: 'project', sample: 'project', rollback: 'operations',
        diagnostics: 'operations', export: 'operations', import: 'operations', help: 'help', disable: 'settings', remove: 'help' };
    Object.keys(legacy).forEach(task => {
        expect([task, at(task, 'simple', 'foundation').query.tab, legacyTab({ task })]).toEqual([task, legacy[task], legacy[task]]);
        expect(at(task, 'simple', 'foundation').place).toBe('tab');
        if (task !== 'progress') {
            expect([task, at(task, 'advanced', 'simple').query.tab]).toEqual([task, legacy[task]]);
        }
    });
    expect(at('progress', 'advanced', 'simple')).toEqual({ place: 'header', path: '/domain', query: { site_id: 7 }, body: 'ProgressDrawer' });
    expect(at('progress', 'simple', 'simple')).toEqual({ place: 'drawer', path: '/domain', query: { site_id: 7, task: 'progress' }, body: 'ProgressDrawer' });
    // The hero's actions: the old page, then the hero (simple) and its compact form above the old console (Advanced).
    expect(at('deploy', 'simple', 'foundation')).toEqual({ place: 'page', path: '/domain', query: { site_id: 7 }, body: null });
    expect(at('deploy', 'advanced', 'simple').place).toBe('header');
    expect(at('deploy', 'simple', 'simple').place).toBe('hero');
    expect(STAGES).toEqual(['foundation', 'simple', 'console']);
});

test('taskTarget: stage "simple" as it was built (WP3.1 to WP4.1)', () => {
    // WP3.1: simple mode with the hero and its drawers for the progress, the logs, a command, the usage and the help; no
    // wizard. WP3.2: the forms of the four cards of "Your application". WP3.3: health check to the danger zone. WP3.4: the
    // five cards of the operations with the drawers of "Roll back", "Run diagnostics" and "Restore recovery settings".
    // WP3.5: the drawers of "Download a binary" and "Create a sample application", and the scheduled tasks.
    // What is not built lands where it is today: the old tab of the Advanced mode, the list.
    // WP5.1 put stage "console" in force (the next test); this one passes stage "simple" itself.
    expect(BUILT).toEqual({
        tasks: ['progress', 'logs', 'command', 'usage', 'help', 'rollback', 'diagnostics', 'import', 'fetch', 'sample'],
        cards: ['source', 'commands', 'env', 'web', 'health', 'triggers', 'zerodowntime', 'history', 'preflight', 'releases', 'processes',
            'schedules', 'notifications', 'backup', 'limits', 'isolation', 'danger'],
        wizard: true,
    });
    const at = (task, view = 'simple', params = null) => taskTarget(task, view, { stage: 'simple', siteId: 7, params });
    ['progress', 'logs', 'command', 'usage', 'help', 'rollback', 'diagnostics', 'import', 'fetch', 'sample'].forEach(task => expect([task, at(task).place]).toEqual([task, 'drawer']));
    expect(at('logs', 'simple', { source: 'deploy', process: 'queue' }).query).toEqual({ site_id: 7, task: 'logs', source: 'deploy', process: 'queue' });
    // The stored log of a deployment record opens in the logs view (WP3.5).
    expect(at('logs', 'simple', { source: 'deployment', deployment: 'd-12', q: 'error' }).query)
        .toEqual({ site_id: 7, task: 'logs', source: 'deployment', deployment: 'd-12', q: 'error' });
    expect(at('fetch')).toEqual({ place: 'drawer', path: '/domain', query: { site_id: 7, task: 'fetch' }, body: null });
    expect(at('sample').query).toEqual({ site_id: 7, task: 'sample' });
    // Without the drawers (a stage before WP3.5) they land on the old Project tab.
    expect(taskTarget('fetch', 'simple', { stage: 'simple', siteId: 7, built: { ...BUILT, tasks: [] } }).query).toEqual({ site_id: 7, tab: 'project' });
    expect([at('fetch', 'advanced').query, at('sample', 'advanced').query]).toEqual([{ site_id: 7, tab: 'project' }, { site_id: 7, tab: 'project' }]);
    // The scheduled tasks are a card drawer in simple mode, the old tab in Advanced.
    expect(cardTarget('schedules', 'simple', { stage: 'simple', siteId: 7 })).toEqual({ place: 'card', path: '/domain', query: { site_id: 7, card: 'schedules' }, body: null });
    expect(cardTarget('schedules', 'advanced', { stage: 'simple', siteId: 7 }).query).toEqual({ site_id: 7, tab: 'schedules' });
    // The rollback takes its release along (the question for it opens at once); the old tab keeps none.
    expect(at('rollback', 'simple', { release: '20261210T164411-e5cbdedbd20d' })).toEqual({
        place: 'drawer', path: '/domain', query: { site_id: 7, task: 'rollback', release: '20261210T164411-e5cbdedbd20d' }, body: 'ReleaseHistory',
    });
    expect(at('diagnostics')).toEqual({ place: 'drawer', path: '/domain', query: { site_id: 7, task: 'diagnostics' }, body: 'DiagnosticsView' });
    expect(at('import')).toEqual({ place: 'drawer', path: '/domain', query: { site_id: 7, task: 'import' }, body: null });
    expect([at('rollback', 'advanced').query, at('diagnostics', 'advanced').query, at('import', 'advanced').query])
        .toEqual([{ site_id: 7, tab: 'operations' }, { site_id: 7, tab: 'operations' }, { site_id: 7, tab: 'operations' }]);
    // The tasks that live in a card follow the card: its drawer once it exists (the danger zone, WP3.3; Backup and
    // recovery, WP3.4), the old tab before.
    expect(at('export')).toEqual({ place: 'card', path: '/domain', query: { site_id: 7, card: 'backup' }, body: null });
    expect(at('export', 'simple', null)).toEqual(taskTarget('export', 'simple', { stage: 'simple', siteId: 7, built: { ...BUILT, cards: ['backup'] } }));
    expect(taskTarget('export', 'simple', { stage: 'simple', siteId: 7, built: { ...BUILT, cards: [] } }).query).toEqual({ site_id: 7, tab: 'operations' });
    expect(at('disable')).toEqual({ place: 'card', path: '/domain', query: { site_id: 7, card: 'danger' }, body: null });
    expect(at('remove')).toEqual({ place: 'card', path: '/domain', query: { site_id: 7, card: 'danger' }, body: null });
    // In Advanced the old tabs hold them (Remove on Help, the "enabled" box in Settings).
    expect([at('disable', 'advanced').query, at('remove', 'advanced').query]).toEqual([{ site_id: 7, tab: 'settings' }, { site_id: 7, tab: 'help' }]);
    expect(at('deploy').place).toBe('hero');
    expect(at('deploy', 'advanced').place).toBe('header');
    // No link writes the mode.
    TASKS.forEach(task => ['simple', 'advanced'].forEach(view => expect([task.id, view, Object.prototype.hasOwnProperty.call(at(task.id, view).query, 'view')])
        .toEqual([task.id, view, false])));
    // WP4.1: "Add application" and a row's "Set up" open the wizard, with the domain given where there is one,
    // in either mode (the table of section 12.7: the manual form of an account that prefers Advanced comes
    // with the console of phase 5).
    expect(taskTarget('add', 'simple', { stage: 'simple' })).toEqual({ place: 'page', path: '/add', query: {}, body: null });
    expect(taskTarget('add', 'simple', { stage: 'simple', siteId: 7 })).toEqual({ place: 'page', path: '/add', query: { site_id: 7 }, body: null });
    ['simple', 'advanced'].forEach(view => expect(taskTarget('setup', view, { stage: 'simple', siteId: 7 }))
        .toEqual({ place: 'page', path: '/add', query: { site_id: 7 }, body: null }));
    // Before the wizard (the stage as WP3.1 to WP3.5 left it): the list of the domains without an application, and
    // the form that sets an application up (the old console's), not the simple page's "Not set up" with a second "Set up".
    const noWizard = { ...BUILT, wizard: false };
    expect(taskTarget('add', 'simple', { stage: 'simple', built: noWizard })).toEqual({ place: 'home', path: '/overview', query: { state: 'notsetup' }, body: null });
    ['simple', 'advanced'].forEach(view => expect(taskTarget('setup', view, { stage: 'simple', siteId: 7, built: noWizard }))
        .toEqual({ place: 'tab', path: '/domain', query: { site_id: 7, tab: 'settings', section: 'source' }, body: null }));
    expect(taskTarget('setup', 'simple', { stage: 'simple', siteId: 7, built: noWizard })).toEqual(advancedTarget('source', { stage: 'simple', siteId: 7 }));
    expect(taskTarget('logs', 'simple', { stage: 'simple', siteId: 7 })).toEqual(at('logs'));
    // A card without its form: the old form that holds its fields; legacyTab() answers the same for a card.
    expect(cardTarget('health', 'simple', { stage: 'simple', siteId: 7, built: { ...BUILT, cards: [] } })).toEqual({ place: 'tab', path: '/domain', query: { site_id: 7, tab: 'settings', section: 'health' }, body: null });
    expect(cardTarget('schedules', 'simple', { stage: 'simple', siteId: 7, built: { ...BUILT, cards: [] } })).toEqual({ place: 'tab', path: '/domain', query: { site_id: 7, tab: 'schedules' }, body: null });
    // The cards whose form exists open their drawer (WP3.2, WP3.3, WP3.4, and the scheduled tasks of WP3.5): all of them.
    ['source', 'commands', 'env', 'web', 'health', 'triggers', 'zerodowntime', 'history', 'preflight', 'releases', 'processes', 'schedules',
        'notifications', 'backup', 'limits', 'isolation', 'danger']
        .forEach(card => expect(cardTarget(card, 'simple', { stage: 'simple', siteId: 7 })).toEqual({ place: 'card', path: '/domain', query: { site_id: 7, card }, body: null }));
    expect(cardTarget('history', 'simple', { stage: 'simple', siteId: 7, built: { ...BUILT, cards: [] } }).query).toEqual({ site_id: 7, tab: 'operations' });
    expect([legacyTab({ card: 'env' }), legacyTab({ card: 'history' }), legacyTab({ card: 'schedules' }), legacyTab({}), legacyTab({ task: 'nope' })])
        .toEqual(['settings', 'operations', 'schedules', null, null]);
    // A form that a later package builds opens its drawer.
    expect(cardTarget('history', 'simple', { stage: 'simple', siteId: 7, built: { ...BUILT, cards: ['history'] } }).place).toBe('card');
});

test('taskTarget: stage "console" is in force (WP5.1): the tabs of the new console', () => {
    expect(STAGE).toBe('console');
    const params = { source: 'deploy', process: 'queue', release: 'r1', range: '24h' };
    const at = (task, view = 'simple') => taskTarget(task, view, { siteId: 7, params });
    // Simple mode keeps its drawers.
    ['logs', 'command', 'usage', 'rollback', 'diagnostics', 'fetch', 'sample', 'import', 'help', 'progress']
        .forEach(task => expect([task, at(task).place]).toEqual([task, 'drawer']));
    // Advanced: the tab (with the options of the address it names), the header, or a drawer opened over a tab.
    expect(at('logs', 'advanced')).toEqual({
        place: 'tab', path: '/domain', query: { site_id: 7, tab: 'logs', source: 'deploy', process: 'queue', deployment: null, q: null }, body: 'LogsView',
    });
    expect(at('usage', 'advanced')).toEqual({ place: 'tab', path: '/domain', query: { site_id: 7, tab: 'overview', range: '24h' }, body: 'MetricsView' });
    expect(at('command', 'advanced').query).toEqual({ site_id: 7, tab: 'tasks' });
    expect(at('rollback', 'advanced').query).toEqual({ site_id: 7, tab: 'deployments', list: 'history', release: 'r1' });
    expect(at('diagnostics', 'advanced').query).toEqual({ site_id: 7, tab: 'deployments' });
    expect([at('fetch', 'advanced'), at('sample', 'advanced')].map(target => [target.place, target.query]))
        .toEqual([['drawer', { site_id: 7, tab: 'deployments', task: 'fetch' }], ['drawer', { site_id: 7, tab: 'deployments', task: 'sample' }]]);
    expect(at('import', 'advanced').query).toEqual({ site_id: 7, tab: 'settings', section: 'backup', task: 'import' });
    expect(at('help', 'advanced')).toEqual({ place: 'drawer', path: '/domain', query: { site_id: 7, task: 'help' }, body: 'HelpDrawer' });
    expect([at('progress', 'advanced').place, at('deploy', 'advanced').place, at('deploy').place]).toEqual(['header', 'header', 'hero']);
    expect([at('export', 'advanced').query, at('disable', 'advanced').query, at('remove', 'advanced').query]).toEqual([
        { site_id: 7, tab: 'settings', section: 'backup' }, { site_id: 7, tab: 'settings', section: 'danger' }, { site_id: 7, tab: 'settings', section: 'danger' },
    ]);
    // A card: its drawer in simple mode, its section of the Settings tab in Advanced (Scheduled tasks: the Tasks tab);
    // "Open in Advanced" leads there too and writes no mode.
    expect(cardTarget('env', 'simple', { siteId: 7 })).toEqual({ place: 'card', path: '/domain', query: { site_id: 7, card: 'env' }, body: null });
    ['env', 'history', 'isolation', 'danger'].forEach(card => {
        expect(cardTarget(card, 'advanced', { siteId: 7 })).toEqual({ place: 'section', path: '/domain', query: { site_id: 7, tab: 'settings', section: card }, body: null });
        expect(advancedTarget(card, { siteId: 7 })).toEqual(cardTarget(card, 'advanced', { siteId: 7 }));
    });
    expect(advancedTarget('schedules', { siteId: 7 })).toEqual({ place: 'tab', path: '/domain', query: { site_id: 7, tab: 'tasks' }, body: 'ScheduleList' });
    // "Set up": the wizard in simple mode, the manual form of the page in Advanced; "Add application" the wizard.
    expect([at('setup').path, at('setup', 'advanced').path, at('add', 'advanced').path]).toEqual(['/add', '/domain', '/add']);
    // The new names answer, the old ids are mapped ("help" is the Overview tab with the help drawer).
    expect(['overview', 'deployments', 'logs', 'tasks', 'settings'].map(name => resolveTab(name).tab)).toEqual(['overview', 'deployments', 'logs', 'tasks', 'settings']);
    expect(['status', 'project', 'operations', 'schedules', 'help', 'nope'].map(name => resolveTab(name)))
        .toEqual([{ tab: 'overview', task: null }, { tab: 'deployments', task: null }, { tab: 'deployments', task: null }, { tab: 'tasks', task: null },
            { tab: 'overview', task: 'help' }, { tab: null, task: null }]);
});

test('cardTarget and "Open in Advanced": every card, in both modes and at every stage', () => {
    const cards = CARDS.filter(card => card.endpoint).map(card => card.id);
    expect(cards.length).toBe(17);
    const operations = ['history', 'preflight', 'releases', 'notifications', 'backup'];
    cards.forEach(card => {
        const oldTab = operations.indexOf(card) !== -1 ? 'operations' : (card === 'schedules' ? 'schedules' : (card === 'danger' ? 'help' : 'settings'));
        // From phase 5 on: the drawer, or the section (Scheduled tasks: the Tasks tab).
        expect([card, cardTarget(card, 'simple', { stage: 'console', siteId: 3 })]).toEqual([card, { place: 'card', path: '/domain', query: { site_id: 3, card }, body: null }]);
        const section = card === 'schedules'
            ? { place: 'tab', path: '/domain', query: { site_id: 3, tab: 'tasks' }, body: 'ScheduleList' }
            : { place: 'section', path: '/domain', query: { site_id: 3, tab: 'settings', section: card }, body: null };
        expect([card, cardTarget(card, 'advanced', { stage: 'console', siteId: 3 })]).toEqual([card, section]);
        expect([card, advancedTarget(card, { stage: 'console', siteId: 3 })]).toEqual([card, section]);
        // After phases 3 and 4: the drawer in Simple; in Advanced the old tab that holds the fields.
        expect(cardTarget(card, 'simple', { stage: 'simple', built: BUILT_ALL }).query).toEqual({ card });
        expect([card, cardTarget(card, 'advanced', { stage: 'simple' }).query]).toEqual([card, { tab: oldTab }]);
        // "Open in Advanced": the old tab; the section is carried for the day the form knows it.
        expect([card, advancedTarget(card, { stage: 'simple' }).query]).toEqual([card, oldTab === 'settings' ? { tab: 'settings', section: card } : { tab: oldTab }]);
        // After phases 1 and 2 there are no cards: a card id lands on the old tab; "Open in Advanced" does not exist.
        expect([card, cardTarget(card, 'simple', { stage: 'foundation' }).query]).toEqual([card, { tab: oldTab }]);
        expect(advancedTarget(card, { stage: 'foundation' })).toBe(null);
        expect(Object.prototype.hasOwnProperty.call(advancedTarget(card, { stage: 'console' }).query, 'view')).toBe(false);
    });
    expect(cardTarget('', 'simple')).toBe(null);
    expect(cardTarget('health', 'simple', { stage: 'later' })).toBe(null);
    expect(advancedTarget('', { stage: 'console' })).toBe(null);
});

test('resolveTab: new names on the old page, old names on the new console', () => {
    // Before the console exists: the old tabs answer to their own ids and to the new names.
    expect(['overview', 'settings', 'project', 'operations', 'schedules', 'logs', 'help'].map(tab => resolveTab(tab, 'foundation').tab))
        .toEqual(['overview', 'settings', 'project', 'operations', 'schedules', 'logs', 'help']);
    expect(['deployments', 'tasks', 'status'].map(tab => resolveTab(tab, 'simple').tab)).toEqual(['operations', 'schedules', 'overview']);
    expect(resolveTab('nonsense', 'foundation')).toEqual({ tab: null, task: null });
    // The console: its five tabs, and the old ids for robustness ("help" is the Overview tab with the help drawer).
    expect(['overview', 'deployments', 'logs', 'tasks', 'settings'].map(tab => resolveTab(tab, 'console').tab)).toEqual(['overview', 'deployments', 'logs', 'tasks', 'settings']);
    expect(resolveTab('status', 'console')).toEqual({ tab: 'overview', task: null });
    expect(resolveTab('project', 'console')).toEqual({ tab: 'deployments', task: null });
    expect(resolveTab('operations', 'console')).toEqual({ tab: 'deployments', task: null });
    expect(resolveTab('schedules', 'console')).toEqual({ tab: 'tasks', task: null });
    expect(resolveTab('help', 'console')).toEqual({ tab: 'overview', task: 'help' });
    expect(resolveTab('constructor', 'console')).toEqual({ tab: null, task: null });
    expect(resolveTab(null)).toEqual({ tab: null, task: null });
});

test('a domain without an application: the wizard in simple mode, "Use the guided setup" above the manual form (WP4.1)', () => {
    const d = { state: 'notConfigured' };
    expect(appActions(d, { view: 'simple' }).primary).toMatchObject({ id: 'wizard', kind: 'ui', label: 'wizard' });
    // In Advanced the compact header of the old console names the way to the wizard (section 6.1).
    expect(appActions(d, { view: 'advanced' }).primary).toMatchObject({ id: 'wizard', kind: 'ui', label: 'guided' });
    expect(BUILT.wizard).toBe(true);
});
