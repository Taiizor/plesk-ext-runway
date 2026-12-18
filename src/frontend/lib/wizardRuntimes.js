// Copyright 2026 Taiizor. Licensed under the MIT License.

import { runtimeDefaults, unixPossible, unixSupported } from './format';
import { frameworkPresets } from './presets';

/**
 * The runtimes of the "Add application" wizard (docs/UI-REDESIGN.md section 4.3), one part of
 * lib/wizard.js: what the inspected folder holds (detection()), one option per runtime of
 * api/context with its readiness and plan state (runtimeCards()), the runtime the Runtime step
 * opens with, what stops the wizard before its first step (preflight()) and what the chosen runtime
 * offers (runtimeChoice()). Everything comes from api/context and api/app of the chosen domain: no
 * element is keyed on a runtime name. Pure functions that return ids.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

/** A folder as the server stores it: forward slashes, no leading or trailing slash or space. */
export const normalRoot = value => text(value).split('\\').join('/').replace(/^[ /]+|[ /]+$/g, '');

/** The runtime keys the helper recognised in the inspected folder, with their facts as untranslated chips. */
export const detection = (inspect, runtimes) => {
    if (!isObject(inspect)) {
        return [];
    }
    const extra = [].concat(inspect.detected || []).map(String);
    return (Array.isArray(runtimes) ? runtimes : []).filter(meta => isObject(meta) && (isObject(inspect[meta.key]) || extra.indexOf(meta.key) !== -1)).map(meta => {
        const found = isObject(inspect[meta.key]) ? inspect[meta.key] : {};
        const facts = Object.keys(found).filter(key => {
            const value = found[key];
            return value !== null && value !== undefined && value !== false && value !== '' && !isObject(value);
        }).map(key => (found[key] === true ? key : `${key}: ${Array.isArray(found[key]) ? found[key].join(', ') : String(found[key])}`));
        return { key: meta.key, facts };
    });
};

/** The part of the answers the model reads, with the inspection of a typed folder (A5) laid over the page's own. */
export const sourceOf = (app, values) => {
    const page = isObject(app) ? app : {};
    const inspected = isObject(values) && isObject(values.inspected) ? values.inspected : null;
    const typed = isObject(values) && values.source !== 'sample' && values.otherFolder ? normalRoot(values.appRoot) : '';
    const useInspected = Boolean(inspected && typed && normalRoot(inspected.appRoot) === typed);
    return {
        page,
        defaults: useInspected && isObject(inspected.defaults) ? inspected.defaults : (isObject(page.defaults) ? page.defaults : {}),
        inspect: useInspected ? (isObject(inspected.inspect) ? inspected.inspect : null) : (isObject(page.inspect) ? page.inspect : null),
        // A typed folder nobody inspected yet: what the page says about the default one does not apply.
        unknownFolder: Boolean(typed && typed !== normalRoot(page.defaultAppRoot) && !useInspected),
        toolchains: isObject(page.toolchains) ? page.toolchains : {},
        isAdmin: page.isAdmin === true,
        allowed: isObject(page.planPolicy) && Array.isArray(page.planPolicy.allowedRuntimes) ? page.planPolicy.allowedRuntimes : null,
    };
};

/**
 * One option of the Runtime step per runtime of api/context:
 * {key, label, hint, hintKey, docsUrl, kind, supportsBuild, detected, facts, versions, ready,
 * allowed, status, available, reason, canInstall, installHelp, installHelpKey, unix}.
 *
 * - status: "ready" (a toolchain is installed, or the runtime needs none), "notInstalled" (a
 *   managed runtime without a toolchain), "noVersion" (a detected runtime the server does not
 *   have) or "notInPlan" (outside the customer's plan).
 * - available: the option can be chosen; reason says why not ("notInPlan", "notInstalled",
 *   "noVersion"). An option that cannot be chosen stays focusable with its reason.
 * - canInstall: an administrator can install the missing toolchain in place ("Install").
 * - Order: detected and ready runtimes first, otherwise the order of the metadata.
 */
export const runtimeCards = (context, app, values = {}) => {
    const src = sourceOf(app, values);
    const found = src.unknownFolder ? [] : detection(src.inspect, isObject(context) ? context.runtimes : []);
    const list = (isObject(context) && Array.isArray(context.runtimes) ? context.runtimes : []).filter(meta => isObject(meta) && typeof meta.key === 'string');
    const cards = list.map((meta, index) => {
        const kind = meta.toolchain || 'managed';
        const versions = (Array.isArray(src.toolchains[meta.key]) ? src.toolchains[meta.key] : []).filter(isObject)
            .map(item => ({ id: String(item.id), label: text(item.label || item.id) }));
        const ready = kind === 'none' || versions.length > 0;
        const allowed = src.isAdmin || src.allowed === null || src.allowed.indexOf(meta.key) !== -1;
        const hit = found.filter(item => item.key === meta.key)[0] || null;
        let status = 'ready';
        if (!allowed) {
            status = 'notInPlan';
        } else if (!ready) {
            status = kind === 'detected' ? 'noVersion' : 'notInstalled';
        }
        return {
            key: meta.key,
            label: text(meta.label || meta.key),
            hint: text(meta.hint),
            hintKey: text(meta.hint_key),
            docsUrl: text(meta.docs_url),
            kind,
            supportsBuild: meta.supports_build !== false,
            detected: Boolean(hit),
            facts: hit ? hit.facts : [],
            versions,
            ready,
            allowed,
            status,
            available: status === 'ready',
            reason: status === 'ready' ? null : status,
            canInstall: src.isAdmin && allowed && !ready && kind === 'managed',
            installHelp: kind === 'detected' && !ready ? text(meta.install_help) : '',
            installHelpKey: kind === 'detected' && !ready ? text(meta.install_help_key) : '',
            unix: unixPossible(src.defaults, meta.key, src.toolchains[meta.key]),
            index,
        };
    });
    const rank = card => (card.detected && card.available ? 0 : 1);
    return cards.sort((a, b) => rank(a) - rank(b) || a.index - b.index).map(card => {
        const option = { ...card };
        delete option.index;
        return option;
    });
};

/**
 * The runtime the step opens with: the first that is detected, ready and allowed; for the binary
 * source the first ready one that does not build; else the first ready one; else none ("").
 */
export const preselectRuntime = (cards, source = 'own') => {
    const ready = (Array.isArray(cards) ? cards : []).filter(card => card.available);
    const noBuild = ready.filter(card => !card.supportsBuild)[0];
    if (source === 'binary' && noBuild) {
        return noBuild.key;
    }
    const detected = ready.filter(card => card.detected)[0];
    return detected ? detected.key : (ready.length ? ready[0].key : '');
};

/** What stops the wizard before its first step (section 4.1): {configured, limitReached, limit, noRuntime}. */
export const preflight = (context, app) => {
    const page = isObject(app) ? app : {};
    const limit = isObject(page.appLimit) ? page.appLimit : {};
    const max = Number.isInteger(limit.max) ? limit.max : null;
    const cards = runtimeCards(context, page);
    return {
        // The domain already has an application: its page opens instead.
        configured: page.configured === true,
        // The subscription has reached its application limit: only "Save without starting" is left.
        limitReached: max !== null && (max === 0 || (Number.isInteger(limit.used) && limit.used >= max)),
        limit: max,
        // No runtime that needs a toolchain is ready and allowed (a prebuilt binary may still work).
        noRuntime: !cards.some(card => card.available && card.kind !== 'none'),
        binaryOnly: !cards.some(card => card.available && card.kind !== 'none') && cards.some(card => card.available),
    };
};

/** The default commands and what the chosen runtime offers: {buildCmd, startCmd, supportsBuild, unix, defaultListen}. */
export const runtimeChoice = (context, app, values) => {
    const src = sourceOf(app, values);
    const meta = (isObject(context) && Array.isArray(context.runtimes) ? context.runtimes : []).filter(item => isObject(item) && item.key === values.runtime)[0] || null;
    const variant = (src.unknownFolder ? null : runtimeDefaults(src.defaults, values.runtime, values.listen, values.toolchain)) || {};
    const supportsBuild = !meta || meta.supports_build !== false;
    const base = isObject(src.defaults[values.runtime]) ? src.defaults[values.runtime] : {};
    const unix = unixSupported(src.defaults, values.runtime, values.toolchain);
    const wanted = base.listen || (meta && meta.default_listen) || 'tcp';
    return {
        buildCmd: supportsBuild ? text(variant.build_cmd) : '',
        startCmd: text(variant.start_cmd),
        supportsBuild,
        unix,
        defaultListen: wanted === 'unix' && unix ? 'unix' : 'tcp',
        presets: frameworkPresets(values.runtime),
        kind: meta ? (meta.toolchain || 'managed') : 'managed',
    };
};
