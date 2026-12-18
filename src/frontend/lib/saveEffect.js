// Copyright 2026 Taiizor. Licensed under the MIT License.

import { asksBeforeRestart } from './appActions';

/**
 * The effect of a save (docs/UI-REDESIGN.md section 7.7): what the changed fields do to the
 * running application (the effect line), and which buttons the save has. The field table comes
 * from the server (api/context "saveModel"), so both sides decide from one source; without it
 * every save of api/app/save is announced as a build and sent without "apply", as before.
 * Pure functions that return ids; the texts are attached by the components.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The effect levels, ordered: the effect of a save is the highest level among its changed fields. */
export const LEVELS = ['none', 'live', 'restart', 'build'];

/** Whether the server's field table is known (api/context "saveModel"). */
export const hasModel = saveModel => isObject(saveModel) && isObject(saveModel.effects);

/**
 * The level a changed field needs. "mode" is live between "web" and "path" and a restart when
 * either side is a worker (the "mode:worker" entry of the server's table). A field the table
 * does not know needs the highest level, and so does every field without a table.
 */
export const fieldEffect = (saveModel, field, before = {}, after = {}) => {
    if (!hasModel(saveModel) || !Object.prototype.hasOwnProperty.call(saveModel.effects, field)) {
        return 'build';
    }
    if (field === 'mode' && ((isObject(before) && before.mode === 'worker') || (isObject(after) && after.mode === 'worker'))
        && saveModel.effects['mode:worker']) {
        return saveModel.effects['mode:worker'];
    }
    const level = saveModel.effects[field];
    return LEVELS.indexOf(level) !== -1 ? level : 'build';
};

/** The effect of a save: the highest level among the changed fields ("none" without any). */
export const effectOf = (saveModel, changed, before = {}, after = {}) => {
    let level = 0;
    (Array.isArray(changed) ? changed : []).forEach(field => {
        level = Math.max(level, LEVELS.indexOf(fieldEffect(saveModel, field, before, after)));
    });
    return LEVELS[level];
};

/**
 * Whether every change that touches the process may wait ("Save, restart later"): the rule the
 * server applies to apply: "defer". False when nothing would wait.
 */
export const mayWait = (saveModel, changed, before = {}, after = {}) => {
    if (!hasModel(saveModel) || !Array.isArray(saveModel.deferrable)) {
        return false;
    }
    const waiting = (Array.isArray(changed) ? changed : [])
        .filter(field => ['restart', 'build'].indexOf(fieldEffect(saveModel, field, before, after)) !== -1);
    return waiting.length > 0 && waiting.every(field => saveModel.deferrable.indexOf(field) !== -1);
};

/**
 * What the application is doing, as far as a save cares: "running" (also while it starts or
 * stops), "down" (failed, or not running without anybody having stopped it: a restart-level save
 * starts it again), "stopped" (stopped by the user or for safety: it stays stopped) or "off"
 * (disabled, suspended or not set up). Under a running deployment it is the state below the job.
 */
export const situationOf = describe => {
    const d = isObject(describe) ? describe : {};
    const state = d.state === 'deploying' ? d.serviceState : d.state;
    if (state === 'running' || state === 'starting' || state === 'stopping') {
        return 'running';
    }
    if (state === 'failed') {
        return 'down';
    }
    if (state === 'tampered') {
        return 'stopped';
    }
    if (state === 'stopped') {
        return d.stoppedByUser ? 'stopped' : 'down';
    }
    return 'off';
};

/**
 * Whether the helper replaces the process without an interruption: a switchable zero-downtime
 * instance, no pending plain restart, and neither the listen mode nor the application root
 * among the changed fields.
 */
export const canSwitch = (status, changed = []) => Boolean(isObject(status) && status.switchable && !status.restart_plain
    && changed.indexOf('listen') === -1 && changed.indexOf('appRoot') === -1);

const line = (id, intent) => ({ id, intent });

/**
 * The effect line of a level and a situation (the rows of the table in section 7.7). An isolation
 * save stops the processes and builds the application again inside the sandbox (or, turning it off,
 * outside of it); one that was stopped by the user is built and stays stopped, and a disabled or
 * suspended one is not built at all (the helper's cmd_isolation()): it uses the policy when it starts.
 */
const effectLine = (level, situation, switches, isolationOff = false) => {
    if (level === 'isolation') {
        if (situation === 'off') {
            return line('off', 'info');
        }
        if (situation === 'stopped') {
            return line('buildStopped', 'info');
        }
        return line(isolationOff ? 'isolationOff' : 'isolation', 'warning');
    }
    if (level === 'none') {
        return line('none', 'info');
    }
    if (level === 'live') {
        return line(situation === 'running' ? 'live' : 'liveOff', 'info');
    }
    if (situation === 'off' || (situation === 'stopped' && level === 'restart')) {
        return line('off', 'info');
    }
    if (level === 'restart') {
        if (situation === 'down') {
            return line('restartDown', 'info');
        }
        return switches ? line('restartZd', 'info') : line('restart', 'warning');
    }
    if (situation === 'down') {
        return line('buildDown', 'info');
    }
    return situation === 'stopped' ? line('buildStopped', 'info') : line('build', 'warning');
};

/**
 * What a save says and offers before it is sent:
 * {level, changed, situation, line: {id, intent}, notes, primary, secondary}.
 *
 * - level: none | live | restart | build | isolation.
 * - line.id: none, live, liveOff, restartZd, restart, restartDown, off, build, buildDown,
 *   buildStopped, isolation or isolationOff (the save turns isolation off: rebuilt outside the
 *   sandbox; a stopped application is built and stays stopped, a disabled one is not built); "deployRunning" in place of a restart, build or isolation line
 *   while a deployment runs; "disable" when the save turns the application off. intent: info
 *   or warning. A save that enables the application is announced as a build of an application
 *   that is down, or as "off" while the domain is suspended (nothing starts there).
 * - notes: further sentences under the line, in this order: "defer" (what already uses the new
 *   values when the restart waits), "policy" (the save also applies changed server limits),
 *   "deployRunning" (a deployment is running; next to the line of a save that can be queued).
 * - primary: {id, mode, disabled, confirm}. id: save | restart | deploy | rebuild | queue |
 *   disable (the save turns the application off: its own button, never "Save and deploy");
 *   an isolation save is "rebuild", or "save" for a disabled or suspended application, which is
 *   not built (its line is "off");
 *   mode: what is sent ("auto"; "queue": held on the client until the deployment ends; "send":
 *   an endpoint without apply modes; null while disabled); disabled: null or the reason
 *   ("unchanged", "invalid", "busy", "deployRunning", "otherDirty"); confirm: the confirmation
 *   that always comes first: "isolation", or "disable" (section 8.6).
 * - secondary: null or {id: "deferRestart" | "deferBuild", mode: "defer", disabled}.
 *
 * input: endpoint (of the card, or "app/save" for the bar), changed (field names, linked ones
 * included), before, after, saveModel (api/context), describe (lib/appStatus.js), status (the
 * raw status, for the zero-downtime facts), gate (lib/actions.js saveGate()), policyDrift,
 * valid (the client-side checks pass), busy (a save or an action of this application is in
 * flight), otherDirty (isolation only: other sections have unsaved changes), quiet (changed fields
 * whose value in effect stays: a resource limit that starts or stops following the server default
 * of the same value, API addition A12; the server compares the values in effect and does nothing
 * for them, so they count as a change of the save but not for its effect).
 */
export const describeSave = input => {
    const {
        endpoint = 'app/save', changed = [], before = {}, after = {}, saveModel = null, describe = null, status = null,
        gate = null, policyDrift = false, valid = true, busy = false, otherDirty = false, quiet = [],
    } = isObject(input) ? input : {};
    // What changes in effect: the level, the switch and the deferral are computed from these.
    const acting = changed.filter(field => !Array.isArray(quiet) || quiet.indexOf(field) === -1);
    const closed = isObject(gate) && gate.open === false;
    const toggles = endpoint === 'app/save' && changed.indexOf('enabled') !== -1;
    const enabling = toggles && Boolean(isObject(after) && after.enabled);
    const disabling = toggles && !enabling;
    // Enabling builds and starts the application, whatever it does now; on a suspended domain
    // nothing starts, so the save only stores.
    const suspended = Boolean(isObject(describe) && describe.domainSuspended);
    let situation = situationOf(describe);
    if (enabling) {
        situation = suspended ? 'off' : 'down';
    }
    const isolation = endpoint === 'app/isolation';
    const applies = endpoint === 'app/save';
    // Only the document root: Plesk's setting, changed on its own path, never a restart.
    const documentRootOnly = applies && changed.length === 1 && changed[0] === 'documentRoot';
    let level = 'none';
    if (isolation) {
        level = 'isolation';
    } else if (applies) {
        level = documentRootOnly ? 'live' : effectOf(saveModel, acting, before, after);
    }
    const switches = canSwitch(status, acting);
    const notes = [];
    const interrupts = level === 'restart' || level === 'build' || level === 'isolation';
    const acts = situation === 'running' || situation === 'down';
    let primaryId = 'save';
    let confirm = null;
    if (isolation) {
        // A disabled or suspended application is not built (cmd_isolation()): the save only stores
        // the policy, so its button is "Save"; the question still comes first.
        primaryId = situation === 'off' ? 'save' : 'rebuild';
        confirm = 'isolation';
    } else if (disabling) {
        // Not "Save and deploy": the application stops, and the confirmation of "Disable" comes first.
        primaryId = 'disable';
        confirm = 'disable';
    } else if (level === 'restart' && acts) {
        primaryId = 'restart';
    } else if (level === 'build' && acts) {
        primaryId = 'deploy';
    }
    let primary = { id: primaryId, mode: applies && hasModel(saveModel) && !documentRootOnly ? 'auto' : 'send', disabled: null, confirm };
    let secondary = null;
    if (applies && !disabling && situation === 'running' && (level === 'restart' || level === 'build') && mayWait(saveModel, acting, before, after)) {
        secondary = { id: level === 'build' ? 'deferBuild' : 'deferRestart', mode: 'defer', disabled: null };
    }
    const unchanged = changed.length === 0;
    if (closed) {
        if (interrupts) {
            // Computed for a state the running deployment is about to change: it waits, visibly.
            primary = { ...primary, mode: null, disabled: 'deployRunning' };
            secondary = null;
        } else {
            primary = { ...primary, id: 'queue', mode: 'queue' };
        }
    }
    if (isolation && otherDirty && !primary.disabled) {
        primary = { ...primary, mode: null, disabled: 'otherDirty' };
    }
    const blocked = unchanged ? 'unchanged' : (!valid ? 'invalid' : (busy ? 'busy' : null));
    if (blocked) {
        primary = { ...primary, mode: null, disabled: blocked };
        if (secondary) {
            secondary = { ...secondary, disabled: blocked };
        }
    }
    if (secondary) {
        notes.push('defer');
    }
    if (applies && policyDrift && !documentRootOnly && hasModel(saveModel)) {
        notes.push('policy');
    }
    if (closed && !interrupts) {
        notes.push('deployRunning');
    }
    const isolationOff = isolation && Boolean(isObject(before) && before.enabled) && !(isObject(after) && after.enabled);
    let shown = effectLine(level, situation, switches, isolationOff);
    if (closed && interrupts) {
        // The effect was computed for a state that the running deployment is about to change.
        shown = line('deployRunning', 'info');
    } else if (disabling) {
        // The application stops; the confirmation of "Disable" (section 8.6) says the rest.
        shown = line('disable', 'warning');
    }
    return { level, changed, situation, line: shown, notes, primary, secondary };
};

/**
 * Whether Ctrl+S has to pass the restart confirmation: the keyboard never passed the button
 * and its effect line, so a save that restarts or rebuilds a running application with an
 * interruption asks first (unless the account chose not to be asked).
 */
export const shortcutNeedsConfirmation = (save, { status = null, prefs = null, view = 'simple' } = {}) => (
    isObject(save) && (save.level === 'restart' || save.level === 'build') && save.situation === 'running'
    && !canSwitch(status, save.changed) && asksBeforeRestart(prefs, view)
);
