// Copyright 2026 Taiizor. Licensed under the MIT License.

import { apiValue } from './saveValues';
import { STEPS, errorSteps, stepOfField, urlPath, validate } from './wizardChecks';
import { detection, normalRoot, preflight, runtimeCards, runtimeChoice, sourceOf } from './wizardRuntimes';
import { initialValues } from './wizardValues';

/**
 * The model of the "Add application" wizard (docs/UI-REDESIGN.md section 4): its steps, the
 * runtime options, the default commands, what stands in the way of "Continue", the validation
 * of the typed values and the requests of the last step. Everything is driven by the two
 * answers the wizard reads, api/context (runtimes) and api/app of the chosen domain (defaults,
 * inspection, installed toolchains, plan policy, application limit): no element is keyed on a
 * runtime name, so a runtime the helper adds later gets its option, its readiness, its default
 * commands and its plan state without a change here. Pure functions that return ids.
 *
 * In four parts that this module exports as one (section 9.6: the modules of the redesign stay
 * near 250 lines): lib/wizardRuntimes.js (the runtimes and the preflight), lib/wizardChecks.js
 * (the steps, the server's rules and validate()), lib/wizardValues.js (the answers: initial,
 * changed, restored) and this file (the model, the way through the steps, the draft and the
 * requests).
 */

export * from './wizardRuntimes';
export * from './wizardChecks';
export * from './wizardValues';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

/**
 * The wizard for the current answers:
 * {steps, runtimeCards, defaults, canContinue, errors, preflight, detected, review}.
 *
 * - steps: [{id, number, done, errors}] of the steps that show: "domain" only when the domain
 *   was not given (`options.chooseDomain`), "run" not for the sample (it brings its commands).
 *   done: the step's answers pass its checks; errors: it holds a field with an error.
 * - canContinue: {step id: {ok, reason}}. Continue is never disabled without a reason that is
 *   shown next to it: "chooseDomain", "chooseRuntime", "runtimeUnavailable", "fixErrors",
 *   "limitReached" (the Review step then offers only "Save without starting").
 * - errors: validate(); with `options.fieldErrors` (the server's answer) those fields are
 *   marked too.
 * - detected: the runtimes found in the folder with their facts (the sentence names the first).
 * - review: {effect, actions}: effect "deploy", "save" or "binary" (the sentence above the
 *   buttons), "deploy" and "binary" with "Path" or "Worker" appended for a URL path and a
 *   background worker; actions: "deploy" and "save" in the order they show, the first one primary.
 */
export const wizardModel = (context, app, values, options = {}) => {
    const page = isObject(app) ? app : {};
    const v = isObject(values) ? values : initialValues(context, page);
    const src = sourceOf(page, v);
    const cards = runtimeCards(context, page, v);
    const checks = preflight(context, page);
    const errors = validate(context, page, v);
    const serverSteps = errorSteps(options.fieldErrors);
    const chosen = cards.filter(card => card.key === v.runtime)[0] || null;
    const shown = STEPS.filter(step => (step !== 'domain' || Boolean(options.chooseDomain)) && (step !== 'run' || v.source !== 'sample'));
    const fieldsOf = step => Object.keys(errors).filter(field => stepOfField(field) === step);
    const canContinue = {};
    const reasonOf = step => {
        if (step === 'domain') {
            return v.siteId === null || v.siteId === undefined || v.siteId === '' ? 'chooseDomain' : null;
        }
        if (step === 'runtime') {
            if (!chosen) {
                return 'chooseRuntime';
            }
            return chosen.available ? null : 'runtimeUnavailable';
        }
        return fieldsOf(step).length ? 'fixErrors' : null;
    };
    shown.forEach(step => {
        const reason = reasonOf(step);
        canContinue[step] = { ok: reason === null, reason };
    });
    const empty = v.source === 'own' && !src.unknownFolder && (!src.inspect || src.inspect.exists === false || Number(src.inspect.entry_count) === 0);
    // What the domain serves afterwards decides the second half of the sentence (WP4.1): a URL path
    // only there, a background worker not at all (and the download's gap is no error page then).
    const serves = v.source === 'sample' || v.mode === 'web' || !v.mode ? '' : (v.mode === 'path' ? 'Path' : 'Worker');
    let review = { effect: `deploy${serves}`, actions: ['deploy', 'save'] };
    if (checks.limitReached) {
        review = { effect: 'save', actions: ['save'] };
    } else if (v.source === 'binary') {
        review = { effect: `binary${serves}`, actions: ['deploy', 'save'] };
    } else if (empty) {
        // Nothing to build yet: saving is the sensible first step.
        review = { effect: 'save', actions: ['save', 'deploy'] };
    }
    return {
        steps: shown.map((step, index) => ({
            id: step,
            number: index + 1,
            done: canContinue[step].ok,
            errors: fieldsOf(step).length > 0 || serverSteps.indexOf(step) !== -1,
        })),
        runtimeCards: cards,
        defaults: runtimeChoice(context, page, v),
        canContinue,
        errors,
        preflight: checks,
        detected: src.unknownFolder ? [] : detection(src.inspect, isObject(context) ? context.runtimes : []),
        folder: { exists: Boolean(src.inspect && src.inspect.exists), empty, entries: src.inspect && Array.isArray(src.inspect.entries) ? src.inspect.entries : [], unknown: src.unknownFolder },
        review,
    };
};

/**
 * The step the wizard opens on (section 2.2: `step` of the address, else the first open step). A
 * step counts as answered when the user continued from it (`visited`, kept with the draft) and it
 * still passes its checks: a new wizard opens on its first step although its defaults would pass
 * every check. The step of the address is taken when it shows and every step before it is
 * answered; otherwise the first step that is not.
 */
export const openingStep = (model, visited = [], requested = null) => {
    const seen = Array.isArray(visited) ? visited : [];
    const answered = step => seen.indexOf(step.id) !== -1 && step.done && !step.errors;
    const ids = model.steps.map(step => step.id);
    const open = model.steps.filter(step => !answered(step))[0];
    const first = open ? open.id : ids[ids.length - 1];
    const at = ids.indexOf(requested);
    if (at === -1) {
        return first;
    }
    return model.steps.slice(0, at).every(answered) ? requested : first;
};

/** Where a step stands among the shown ones: {index, total, previous, next} (null at either end; index -1 for a step that does not show). */
export const stepPlace = (model, id) => {
    const ids = model.steps.map(step => step.id);
    const index = ids.indexOf(id);
    return {
        index,
        total: ids.length,
        previous: index > 0 ? ids[index - 1] : null,
        next: index !== -1 && index < ids.length - 1 ? ids[index + 1] : null,
    };
};

/**
 * Which steps of the step list can be opened (the done ones are links back, section 4.7): a step
 * before the current one, and a later one while every step before it is answered.
 */
export const reachableSteps = (model, visited = [], current = null) => {
    const seen = Array.isArray(visited) ? visited : [];
    const reach = [];
    let open = true;
    model.steps.forEach(step => {
        if (open && step.id !== current) {
            reach.push(step.id);
        }
        if (seen.indexOf(step.id) === -1 || !step.done) {
            open = false;
        }
    });
    return reach;
};

/**
 * The draft kept in the browser (section 4.1): the answers without what the server said about a
 * typed folder (asked again after a reload), the steps the user continued from and when.
 */
export const draftOf = (values, visited = []) => {
    const kept = { ...(isObject(values) ? values : {}) };
    delete kept.inspected;
    return { values: kept, visited: (Array.isArray(visited) ? visited : []).filter(step => STEPS.indexOf(step) !== -1), savedAt: Date.now() };
};

/** A stored draft read back (the text of the browser's storage), or null when it is not one of this domain. */
export const parseDraft = (raw, siteId) => {
    let parsed;
    try {
        parsed = typeof raw === 'string' && raw ? JSON.parse(raw) : null;
    } catch (_error) {
        return null;
    }
    if (!isObject(parsed) || !isObject(parsed.values) || String(parsed.values.siteId) !== String(siteId)) {
        return null;
    }
    return { values: parsed.values, visited: Array.isArray(parsed.visited) ? parsed.visited.filter(step => STEPS.indexOf(step) !== -1) : [] };
};

/** Whether the answers differ from the ones a new wizard starts with (leaving then asks, section 4.1). */
export const answersChanged = (context, app, values) => {
    if (!isObject(values)) {
        return false;
    }
    const base = draftOf(initialValues(context, app)).values;
    const now = draftOf(values).values;
    // Whether the runtime was picked or preselected is bookkeeping: the runtime itself is compared.
    return Object.keys({ ...base, ...now }).some(name => name !== 'runtimeChosen' && JSON.stringify(now[name]) !== JSON.stringify(base[name]));
};

/**
 * The requests of the last step (section 4.6): [{endpoint, body}], sent in this order; the
 * second one only after the first succeeded. action: "deploy" or "save" ("Save without
 * starting").
 *
 * - My own code: api/app/save with the settings; enabled true builds and starts (no `apply`:
 *   the first save is a full apply), enabled false only stores.
 * - Sample: api/app/sample; the helper picks an installed version and the sample's commands.
 * - Prebuilt binary: api/app/save with enabled and apply "defer" (stored and rendered, not
 *   started: there is no binary yet), then api/app/fetch. "Save without starting" stores the
 *   settings only; the download is started later from the application page. The order was
 *   decided by WP4.1: the helper's download job refuses a disabled application ("The application
 *   is disabled", app-deploy), so "save disabled, download, enable" is not possible, and the
 *   domain shows an error page until the download has started the application (the Review step
 *   says so).
 *
 * options.defer: the server knows apply modes (api/context has "saveModel"); without it the
 * first request carries no `apply`.
 */
export const wizardRequests = (values, action = 'deploy', options = {}) => {
    const v = isObject(values) ? values : {};
    const enable = action === 'deploy';
    const siteId = v.siteId;
    if (v.source === 'sample') {
        return [{ endpoint: 'app/sample', body: { site_id: siteId, runtime: v.runtime, listen: v.listen === 'unix' ? 'unix' : 'tcp', enable, force: Boolean(v.force) } }];
    }
    const worker = v.mode === 'worker';
    const body = {
        site_id: siteId,
        enabled: enable,
        runtime: v.runtime,
        toolchain: text(v.toolchain),
        appRoot: normalRoot(v.appRoot),
        mode: v.mode,
        listen: worker ? 'none' : v.listen,
        mountPath: v.mode === 'path' ? urlPath(v.mountPath) : '',
        buildCmd: text(v.buildCmd),
        startCmd: text(v.startCmd),
    };
    const paths = apiValue('staticPaths', v.staticPaths);
    if (paths.length && !worker) {
        body.staticPaths = paths;
    }
    if (text(v.healthPath).trim() && !worker) {
        body.healthPath = text(v.healthPath).trim();
    }
    if (text(v.documentRoot).trim() && !worker) {
        // The suggestion of the Run step (Plesk's setting; the server changes it before it saves).
        body.documentRoot = text(v.documentRoot).trim();
    }
    if (v.source !== 'binary') {
        return [{ endpoint: 'app/save', body }];
    }
    if (!enable) {
        return [{ endpoint: 'app/save', body }];
    }
    if (options.defer !== false) {
        body.apply = 'defer';
    }
    const fetch = { site_id: siteId, url: text(v.url).trim(), extract: Boolean(v.extract) };
    if (text(v.sha256).trim()) {
        fetch.sha256 = text(v.sha256).trim().toLowerCase();
    }
    return [{ endpoint: 'app/save', body }, { endpoint: 'app/fetch', body: fetch }];
};

/** Where the wizard goes when it is done: the application page, with the deployment progress after "Deploy application". */
export const wizardTarget = (values, action = 'deploy') => ({
    path: '/domain',
    query: action === 'deploy' ? { site_id: values.siteId, task: 'progress' } : { site_id: values.siteId },
});

/** The domains the Domain step offers: the ones without an application; a single one is preselected. */
export const domainOptions = overview => {
    const rows = (isObject(overview) && Array.isArray(overview.apps) ? overview.apps : []).filter(row => isObject(row) && !row.configured);
    return {
        options: rows.map(row => ({ id: row.domainId, name: text(row.displayName || row.domain) })),
        preselected: rows.length === 1 ? rows[0].domainId : null,
    };
};
