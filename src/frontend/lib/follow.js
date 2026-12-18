// Copyright 2026 Taiizor. Licensed under the MIT License.

import { runtimeDefaults, unixSupported } from './format';
import { frameworkPreset } from './presets';

/**
 * Linked fields (docs/UI-REDESIGN.md section 3.1). The single settings form resolved couplings
 * between fields that now live on different cards: the default commands follow the runtime, the
 * toolchain, the listen mode and the serve mode unless the user edited them; a runtime without a
 * Unix socket falls back to TCP; a framework preset also writes the static paths and the health
 * check path. The server resolves only a small part of this, so a card that sent only its own
 * fields would break applications (a start command that still listens on TCP behind a Unix
 * socket). The rule of the form lives here once, for the card drawers ("Also changes"), the
 * page-level form of the Advanced console and the wizard.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

/** The card that owns a field another card may propose. */
const OWNER = { listen: 'web', buildCmd: 'commands', startCmd: 'commands', staticPaths: 'web', healthPath: 'health' };

/** Static paths as a list, whether they are held as the API's list or as the text of a field. */
export const pathList = value => (Array.isArray(value) ? value : text(value).split(/[\r\n,]+/))
    .map(item => text(item).trim()).filter(Boolean);

const sameList = (a, b) => a.length === b.length && a.every((item, index) => item === b[index]);

/**
 * The toolchain a runtime gets when it is chosen: the current one when that runtime has it
 * installed, else its first installed one, else none ("").
 */
export const pickToolchain = (toolchains, runtime, current = '') => {
    const list = isObject(toolchains) && Array.isArray(toolchains[runtime]) ? toolchains[runtime] : [];
    if (current && list.some(item => isObject(item) && String(item.id) === String(current))) {
        return String(current);
    }
    return list.length && isObject(list[0]) ? String(list[0].id) : '';
};

/**
 * The listen mode that fits a serve mode: a background worker has no listener, anything else
 * has one (TCP, or the runtime's default when the worker becomes a web application), and a Unix
 * socket only where the runtime's default start command can use one.
 */
export const listenFor = (ctx, values, previousListen = null) => {
    const defaults = isObject(ctx) ? ctx.defaults : null;
    if (values.mode === 'worker') {
        return 'none';
    }
    let listen = values.listen;
    if (listen !== 'tcp' && listen !== 'unix') {
        const base = isObject(defaults) && isObject(defaults[values.runtime]) ? defaults[values.runtime] : null;
        listen = previousListen === 'unix' || (base && base.listen === 'unix') ? 'unix' : 'tcp';
    }
    return listen === 'unix' && !unixSupported(defaults, values.runtime, values.toolchain) ? 'tcp' : listen;
};

/**
 * The defaults that describe a set of values: the page's own (the stored application root), or
 * the ones of an inspected folder (API addition A5: api/app?app_root=) when the values name it.
 * null when the values name a folder nobody inspected yet: nothing can be proposed for it.
 */
const defaultsFor = (ctx, values, stored) => {
    const root = text(values.appRoot).trim();
    const inspected = isObject(ctx) && isObject(ctx.inspected) ? ctx.inspected : null;
    if (inspected && text(inspected.appRoot).trim() === root && isObject(inspected.defaults)) {
        return inspected.defaults;
    }
    return root === text(stored).trim() ? (isObject(ctx) ? ctx.defaults : null) : null;
};

/**
 * What a change proposes for fields it did not touch: [{field, owner, kind, from, to, reason}].
 *
 * - before and after are two snapshots of all fields: in a drawer the stored values and the
 *   stored values with the card's edits; in a page-level form the values before and after one
 *   field changed. Only the fields named below are ever proposed, and only when the new value
 *   differs from the one `after` holds.
 * - kind "required": the save cannot work without it (a runtime without a Unix socket);
 *   "optional": the user may keep the current value.
 * - reason: "noUnixSocket", "defaultCommand" or "preset".
 *
 * ctx: {defaults, inspected: {appRoot, defaults}, storedAppRoot}. options.preset: the id of the
 * framework preset the user just chose (its commands are the commands card's own fields; this
 * function proposes what the preset means for the other cards). options.emptyStart: true lets a
 * runtime without a known start command empty the field (the wizard, where nothing is stored
 * yet); otherwise the current start command is kept, because an empty one cannot be saved.
 */
export const followChanges = (ctx, before, after, options = {}) => {
    const proposals = [];
    const prev = isObject(before) ? before : {};
    const next = isObject(after) ? after : {};
    const defaults = isObject(ctx) ? ctx.defaults : null;
    const storedRoot = isObject(ctx) && ctx.storedAppRoot !== undefined ? ctx.storedAppRoot : prev.appRoot;
    const changed = name => text(prev[name]).trim() !== text(next[name]).trim();
    const propose = (field, to, kind, reason) => proposals.push({ field, owner: OWNER[field], kind, from: next[field], to, reason });

    // A runtime (or toolchain) whose default start command cannot listen on a Unix socket.
    // Only a change of the choice brings it up: a card that edits something else never does.
    let listen = next.listen;
    if (['runtime', 'toolchain', 'listen'].some(changed) && next.mode !== 'worker' && listen === 'unix'
        && !unixSupported(defaults, next.runtime, next.toolchain)) {
        propose('listen', 'tcp', 'required', 'noUnixSocket');
        listen = 'tcp';
    }

    // The default commands follow runtime, toolchain, listen mode, serve mode and the folder,
    // while the command still is the default of the old choice or is empty.
    const inputsChanged = ['runtime', 'toolchain', 'listen', 'mode', 'appRoot'].some(changed) || listen !== next.listen;
    if (inputsChanged) {
        const oldDefaults = runtimeDefaults(defaultsFor(ctx, prev, storedRoot), prev.runtime, prev.listen, prev.toolchain) || {};
        const table = defaultsFor(ctx, next, storedRoot);
        const newDefaults = table ? runtimeDefaults(table, next.runtime, listen, next.toolchain) : null;
        if (newDefaults) {
            [['buildCmd', 'build_cmd'], ['startCmd', 'start_cmd']].forEach(([field, key]) => {
                const current = text(prev[field]);
                const follows = !current.trim() || current === text(oldDefaults[key]);
                const to = text(newDefaults[key]);
                // The user edited the command in this very change: it is theirs.
                if (!follows || changed(field) || to === text(next[field])) {
                    return;
                }
                if (field === 'startCmd' && !to.trim() && !options.emptyStart) {
                    return;
                }
                propose(field, to, 'optional', 'defaultCommand');
            });
        }
    }

    // A framework preset: its static paths, and its health check path unless this is a worker.
    const preset = options.preset ? frameworkPreset(next.runtime, options.preset) : null;
    if (preset) {
        const paths = pathList(preset.staticPaths);
        if (paths.length && !sameList(paths, pathList(next.staticPaths))) {
            propose('staticPaths', paths, 'optional', 'preset');
        }
        if (preset.healthPath && next.mode !== 'worker' && preset.healthPath !== text(next.healthPath).trim()) {
            propose('healthPath', preset.healthPath, 'optional', 'preset');
        }
    }
    return proposals;
};

/** The proposals a card shows under "Also changes": those for fields the card does not hold itself. */
export const foreignProposals = (proposals, ownFields) => (Array.isArray(proposals) ? proposals : [])
    .filter(item => (Array.isArray(ownFields) ? ownFields : []).indexOf(item.field) === -1);

/**
 * The commands card after a framework preset was chosen (its own fields): the preset's build
 * command where the runtime builds, its start command, or the runtime's default start command
 * when the preset has none and the field is empty.
 */
export const applyPreset = (ctx, values, presetId, supportsBuild = true) => {
    const preset = frameworkPreset(values.runtime, presetId);
    if (!preset) {
        return values;
    }
    const result = { ...values };
    if (supportsBuild && preset.buildCmd !== undefined) {
        result.buildCmd = preset.buildCmd;
    }
    if (preset.startCmd) {
        result.startCmd = preset.startCmd;
    } else if (!text(values.startCmd).trim()) {
        const current = runtimeDefaults(isObject(ctx) ? ctx.defaults : null, values.runtime, values.listen, values.toolchain) || {};
        if (text(current.start_cmd).trim()) {
            result.startCmd = text(current.start_cmd);
        }
    }
    return result;
};
