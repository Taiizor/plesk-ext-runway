// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The context of the card rules (docs/UI-REDESIGN.md section 3.1), shared by the two other parts
 * of lib/cards.js: the registry (lib/cardRegistry.js) and its rules (lib/cardRules.js). It holds
 * the order of the groups and of the checklist, the context object built from the page's answers,
 * and the helpers that read a feature answer. Pure functions that return ids.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

/** The group headings of simple mode, in their order. */
export const GROUPS = ['essentials', 'deployments', 'reliability', 'admin', 'danger'];
/** The cards of "Recommended next steps", in the order of the checklist (section 5.4). */
export const CHECKLIST = ['health', 'history', 'notifications', 'backup'];
/** The resource limits of an application (api/app "limits"): the limits card and the card of customers. */
export const LIMIT_FIELDS = ['memoryMb', 'cpuPercent', 'tasks'];

/**
 * The context of the card rules: one object built from api/context, api/app, api/app/status and
 * the three feature answers (api/app/operations, api/app/schedules, api/app/isolation). The
 * feature answers arrive after the first paint: `undefined` means "not there yet" (the cards
 * that need it show a skeleton badge), and `errors.<name>` holds the error of one that failed
 * (the card offers "Retry").
 */
export const buildCtx = ({ context = null, app = null, status = null, operations, schedules, isolation, errors = null, inspected = null } = {}) => {
    const page = isObject(app) ? app : {};
    const current = isObject(status) ? status : (isObject(page.status) ? page.status : {});
    const pending = isObject(current.pending) ? current.pending : (isObject(page.pending) ? page.pending : null);
    const config = isObject(page.config) ? page.config : {};
    return {
        context: isObject(context) ? context : {},
        runtimes: isObject(context) && Array.isArray(context.runtimes) ? context.runtimes : [],
        saveModel: isObject(context) && isObject(context.saveModel) ? context.saveModel : null,
        isAdmin: page.isAdmin === true || (page.isAdmin === undefined && isObject(context) && context.isAdmin === true),
        app: page,
        configured: page.configured === true,
        config,
        limits: isObject(page.limits) ? page.limits : {},
        env: typeof page.env === 'string' ? page.env : null,
        inspect: isObject(page.inspect) ? page.inspect : null,
        defaults: isObject(page.defaults) ? page.defaults : {},
        toolchains: isObject(page.toolchains) ? page.toolchains : {},
        status: current,
        pending,
        worker: config.mode === 'worker' || config.listen === 'none',
        operations,
        schedules,
        isolation,
        errors: isObject(errors) ? errors : {},
        // The inspection of a typed application root (api/app?app_root=, API addition A5).
        inspected: isObject(inspected) ? inspected : null,
        storedAppRoot: text(config.appRoot),
    };
};

/** The state of a card whose data comes from a feature answer that is not there (yet); null once it is there. */
export const featureGap = (ctx, name) => {
    if (ctx.errors[name]) {
        return { state: 'error', reason: 'loadFailed' };
    }
    return isObject(ctx[name]) ? null : { state: 'loading' };
};

/**
 * The smallest and largest value of a number field (api/context fieldLimits, API addition A13), by
 * endpoint group ("app" for the fields of api/app/save, "operations", "schedules", "task"):
 * {min, max}, or {} where the context has no range for it (an older answer). The ranges under the
 * number fields of the drawers come from here, so a changed bound on the server shows without a
 * change of the interface.
 */
export const fieldRange = (ctx, field, group = 'app') => {
    const context = isObject(ctx) && isObject(ctx.context) ? ctx.context : {};
    const groups = isObject(context.fieldLimits) && isObject(context.fieldLimits[group]) ? context.fieldLimits[group] : {};
    const range = isObject(groups[field]) ? groups[field] : null;
    return range && typeof range.min === 'number' && typeof range.max === 'number' ? { min: range.min, max: range.max } : {};
};

/** The options of the operations answer ({} while it is not there). */
export const featureOptions = ctx => (isObject(ctx.operations) && isObject(ctx.operations.options) ? ctx.operations.options : {});
