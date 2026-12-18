// Copyright 2026 Taiizor. Licensed under the MIT License.

import { unixSupported } from './format';
import { followChanges, pickToolchain } from './follow';
import { frameworkPreset } from './presets';
import { SOURCES } from './wizardChecks';
import { preselectRuntime, runtimeCards, runtimeChoice, sourceOf } from './wizardRuntimes';

/**
 * The answers of the "Add application" wizard (docs/UI-REDESIGN.md sections 4.3 and 4.4), one part
 * of lib/wizard.js: the answers a new wizard starts with, the answers after one of them changed
 * (the later ones recomputed, every later value that is still valid kept) and a stored draft
 * checked against the current answers of the server. Pure functions.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

/** The answers that decide the preselected runtime: the source and the folder with its inspection. */
const PRESELECT_AFTER = ['source', 'otherFolder', 'appRoot', 'inspected'];

/**
 * The runtime after the source or the folder changed. Not picked by the user: the preselection of
 * section 4.4 for the new answers. Picked: the pick while it can be chosen (for the binary source
 * one that does not build); else the current runtime while it can be chosen (after a change of
 * the source: one that fits it); else the preselection.
 */
const followRuntime = (cards, values, sourceChanged) => {
    const cardOf = key => cards.filter(card => card.key === key)[0] || null;
    const ready = key => Boolean(cardOf(key) && cardOf(key).available);
    const fits = key => ready(key) && !(values.source === 'binary' && cardOf(key).supportsBuild);
    const chosen = text(values.runtimeChosen);
    if (chosen !== '' && fits(chosen)) {
        return chosen;
    }
    if (chosen !== '' && (sourceChanged ? fits(values.runtime) : ready(values.runtime))) {
        return values.runtime;
    }
    return preselectRuntime(cards, values.source) || values.runtime;
};

/**
 * The answers a new wizard starts with for a domain: the source "my own code", the default
 * folder, the preselected runtime with an installed version, its default listen mode and
 * commands, the whole website.
 */
export const initialValues = (context, app, extra = {}) => {
    const page = isObject(app) ? app : {};
    const base = {
        siteId: isObject(page.domain) ? page.domain.id : null,
        source: 'own',
        appRoot: text(page.defaultAppRoot),
        otherFolder: false,
        inspected: null,
        force: false,
        url: '',
        sha256: '',
        extract: false,
        runtime: '',
        toolchain: '',
        listen: 'tcp',
        mode: 'web',
        mountPath: '',
        buildCmd: '',
        startCmd: '',
        preset: '',
        staticPaths: [],
        healthPath: '',
        documentRoot: '',
        // The runtime the user picked on the Runtime step ('' while the wizard's preselection stands).
        runtimeChosen: '',
        ...extra,
    };
    const cards = runtimeCards(context, page, base);
    base.runtime = preselectRuntime(cards, base.source);
    base.toolchain = pickToolchain(page.toolchains, base.runtime, '');
    const choice = runtimeChoice(context, page, base);
    base.listen = choice.defaultListen;
    const commands = runtimeChoice(context, page, base);
    base.buildCmd = commands.buildCmd;
    base.startCmd = commands.startCmd;
    return base;
};

/**
 * The answers after one of them changed. Later answers are recomputed and every later value
 * that is still valid is kept: a new runtime picks an installed version and leaves a Unix
 * socket the runtime cannot serve; a background worker has no listener; the commands follow
 * while they still are the defaults (lib/follow.js, the same rule as the cards); a framework preset
 * writes the commands, the static paths and the health check path; the sample always uses the
 * default folder; the document root chosen from a suggestion goes with another runtime and with a
 * background worker.
 *
 * The runtime: until the user picks one on the Runtime step (`runtimeChosen`), it is the
 * preselection of section 4.4 for the current source and folder (the first runtime that is
 * detected, ready and allowed; for the binary source the first ready one that does not build), so
 * that exploring the sources and coming back never leaves the binary's runtime behind. A runtime
 * the user picked stays while it can be chosen; only the binary source replaces one that builds
 * (and the user's pick comes back with another source).
 */
export const changeValues = (context, app, values, name, value) => {
    const page = isObject(app) ? app : {};
    const prev = isObject(values) ? values : initialValues(context, page);
    const next = { ...prev, [name]: value };
    if (name === 'buildCmd' || name === 'startCmd') {
        return next;
    }
    if (name === 'runtime') {
        next.runtimeChosen = text(value);
    }
    if (name === 'source' && value === 'sample') {
        // api/app/sample writes into the default folder only.
        next.appRoot = text(page.defaultAppRoot);
        next.otherFolder = false;
    }
    if (name === 'otherFolder' && !value) {
        next.appRoot = text(page.defaultAppRoot);
    }
    if (PRESELECT_AFTER.indexOf(name) !== -1) {
        next.runtime = followRuntime(runtimeCards(context, page, next), next, name === 'source');
    }
    if (next.runtime !== prev.runtime) {
        next.toolchain = pickToolchain(page.toolchains, next.runtime, prev.toolchain);
        next.preset = '';
    }
    if (next.mode === 'worker') {
        next.listen = 'none';
    } else if (next.listen !== 'tcp' && next.listen !== 'unix') {
        next.listen = runtimeChoice(context, page, { ...next, listen: 'tcp' }).defaultListen;
    }
    if (next.mode !== 'path') {
        next.mountPath = name === 'mountPath' ? next.mountPath : '';
    }
    // The suggested document root belongs to a runtime and to a mode that serves the domain.
    if (next.mode === 'worker' || next.runtime !== prev.runtime) {
        next.documentRoot = name === 'documentRoot' && next.mode !== 'worker' ? next.documentRoot : '';
    }
    const src = sourceOf(page, next);
    if (next.listen === 'unix' && !unixSupported(src.defaults, next.runtime, next.toolchain)) {
        next.listen = 'tcp';
    }
    if (name === 'preset') {
        const preset = frameworkPreset(next.runtime, value);
        if (preset) {
            const choice = runtimeChoice(context, page, next);
            if (choice.supportsBuild) {
                next.buildCmd = preset.buildCmd;
            }
            if (preset.startCmd) {
                next.startCmd = preset.startCmd;
            } else if (!text(next.startCmd).trim()) {
                next.startCmd = choice.startCmd;
            }
        }
    }
    // The commands follow the new choice while they still are the defaults of the old one (the
    // rule of the cards, lib/follow.js); a preset also fills the static paths and the health check path.
    const prevSrc = sourceOf(page, prev);
    const proposals = followChanges(
        { defaults: prevSrc.defaults, inspected: src.unknownFolder ? null : { appRoot: next.appRoot, defaults: src.defaults }, storedAppRoot: prev.appRoot },
        prev,
        next,
        { preset: name === 'preset' ? value : null, emptyStart: true },
    );
    proposals.forEach(item => {
        if (item.field !== 'listen') {
            next[item.field] = item.to;
        }
    });
    if (!runtimeChoice(context, page, next).supportsBuild) {
        next.buildCmd = '';
    }
    return next;
};

/**
 * A stored draft checked against the current answers of the server: a runtime that is no longer
 * ready or allowed and a version that is no longer installed are replaced, everything else is
 * kept. Returns {values, changed}.
 */
export const restoreDraft = (context, app, draft) => {
    const page = isObject(app) ? app : {};
    const base = initialValues(context, page);
    let values = { ...base, ...(isObject(draft) ? draft : {}), siteId: base.siteId, inspected: null };
    let changed = false;
    if (SOURCES.indexOf(values.source) === -1) {
        values.source = 'own';
        changed = true;
    }
    const cards = runtimeCards(context, page, values);
    const card = cards.filter(item => item.key === values.runtime)[0] || null;
    if (!card || !card.available) {
        // The preselection takes over: no longer the user's pick.
        values = { ...changeValues(context, page, values, 'runtime', preselectRuntime(cards, values.source)), runtimeChosen: '' };
        changed = true;
    } else if (card.kind !== 'none' && !card.versions.some(item => item.id === values.toolchain)) {
        values = changeValues(context, page, values, 'toolchain', pickToolchain(page.toolchains, values.runtime, ''));
        changed = true;
    }
    return { values, changed };
};
