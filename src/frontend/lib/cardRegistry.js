// Copyright 2026 Taiizor. Licensed under the MIT License.

import { jobRunning } from './appActions';
import { processesDown } from './appStatus';
import { LIMIT_FIELDS, featureOptions } from './cardContext';
import { followChanges, foreignProposals } from './follow';
import { k } from './keys';
import { OPERATION_CARDS } from './operations';
import { envVariables } from './saveValues';

/**
 * The registry of the "Set up" cards of an application (docs/UI-REDESIGN.md sections 3.1 and
 * 3.3): one entry per feature with its id (also the URL value of ?card= and ?section=), its
 * group, its title and benefit line (locale keys, marked with k(): the catalogue of WP1.7, which
 * references an existing text where the meaning is the same), the endpoint it saves to, the
 * fields it owns, the fields of other cards it may propose (`linked`), and the pure rules for who
 * sees it, who may edit it, its state and its summary. The home of simple mode, the Settings
 * sections of the Advanced console and the checklist are all generated from it; the form
 * components are attached by the packages that build them. lib/cards.js exports it together with
 * the context (lib/cardContext.js) and the rules (lib/cardRules.js).
 *
 * Rules read a context object (buildCtx()) and return ids:
 *
 * - state: notSetUp | on | attention | error | locked | loading, with `reason` (why it needs
 *   attention, what failed, why it is locked) and `params`;
 * - summary: up to two facts as {id, ...}: a count ({id, count}), a value ({id, value}; `code`
 *   marks a technical string), or a bare fact ({id}).
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));
const options = featureOptions;
const LIMITS = LIMIT_FIELDS;

/** Deploy jobs that build (helper deploy_title()): only their failure is "the last build failed". */
const BUILD_JOBS = ['deploy_build', 'deploy_build_only'];
const UNREACHABLE = ['none', 'foreign', 'tampered'];

const runtimeMeta = ctx => ctx.runtimes.filter(item => isObject(item) && item.key === ctx.config.runtime)[0] || null;

/** Whether the configured toolchain is installed (true while it cannot be told). */
const toolchainInstalled = ctx => {
    const meta = runtimeMeta(ctx);
    if (meta && meta.toolchain === 'none') {
        return true;
    }
    const installed = Array.isArray(ctx.toolchains[ctx.config.runtime]) ? ctx.toolchains[ctx.config.runtime] : [];
    const wanted = text(ctx.config.toolchain);
    return wanted ? installed.some(item => isObject(item) && String(item.id) === wanted) : !(meta && installed.length === 0);
};

/** The document root (an entry of api/app documentRoots) an application root lies in, compared as text, or null. */
export const documentRootOf = (appRoot, roots) => {
    const path = text(appRoot).split('\\').join('/').replace(/^[ /]+|[ /]+$/g, '');
    if (!path || !Array.isArray(roots)) {
        return null;
    }
    return roots.filter(root => isObject(root) && typeof root.path === 'string' && root.path !== ''
        && (path === root.path || path.indexOf(`${root.path}/`) === 0))[0] || null;
};

const proposalsOf = fields => (ctx, before, after, extra = {}) => foreignProposals(followChanges(ctx, before, after, extra), fields);

const SOURCE = ['runtime', 'toolchain', 'appRoot'];
const COMMANDS = ['buildCmd', 'startCmd'];
const WEB = ['mode', 'mountPath', 'listen', 'documentRoot', 'staticPaths', 'proxyTimeout', 'proxyBuffering'];
const HEALTH = ['healthPath', 'healthMatch', 'healthWatch', 'healthWatchInterval', 'healthWatchFailures'];
const ZERO = ['zeroDowntime', 'readyTimeout', 'drainSeconds'];

/** The task scheduled last run records that count as a failure. */
const runFailed = run => isObject(run) && !run.skipped && (Boolean(run.error) || Boolean(run.timed_out) || run.ok === false);

export const CARDS = [
    {
        id: 'source',
        title: k('Card.source.title'),
        benefit: k('Card.source.benefit'),
        group: 'essentials',
        endpoint: 'app/save',
        fields: SOURCE,
        linked: proposalsOf(SOURCE),
        state: ctx => {
            if (!ctx.inspect) {
                return { state: 'error', reason: 'inspectFailed' };
            }
            if (!toolchainInstalled(ctx)) {
                return { state: 'attention', reason: 'toolchainMissing', params: { runtime: ctx.config.runtime, toolchain: text(ctx.config.toolchain) } };
            }
            if (ctx.inspect.exists === false) {
                return { state: 'attention', reason: 'folderMissing' };
            }
            // The web server serves every file below a document root: the server resolves symbolic
            // links for the stored root, the text comparison covers the rest.
            const exposed = isObject(ctx.app.appRootDocumentRoot) ? ctx.app.appRootDocumentRoot : documentRootOf(ctx.config.appRoot, ctx.app.documentRoots);
            if (exposed) {
                return { state: 'attention', reason: 'inDocumentRoot', params: { path: text(exposed.path) } };
            }
            return 'on';
        },
        summary: ctx => [
            { id: 'runtime', runtime: text(ctx.config.runtime), toolchain: text(ctx.config.toolchain) },
            { id: 'appRoot', value: text(ctx.config.appRoot), code: true },
        ],
    },
    {
        id: 'commands',
        title: k('Card.commands.title'),
        benefit: k('Card.commands.benefit'),
        group: 'essentials',
        endpoint: 'app/save',
        fields: COMMANDS,
        linked: proposalsOf(COMMANDS),
        state: ctx => {
            const deploy = isObject(ctx.status.deploy) ? ctx.status.deploy : null;
            return deploy && deploy.state === 'failed' && BUILD_JOBS.indexOf(deploy.title_key) !== -1
                ? { state: 'attention', reason: 'buildFailed' } : 'on';
        },
        summary: ctx => [{ id: 'startCmd', value: text(ctx.config.startCmd), code: true }],
    },
    {
        id: 'env',
        title: k('Domain.form.env'),
        benefit: k('Card.env.benefit'),
        group: 'essentials',
        endpoint: 'app/save',
        fields: ['env'],
        // The stored variables could not be loaded: the editor is read-only and nothing is sent.
        state: ctx => {
            if (ctx.env === null) {
                return { state: 'error', reason: 'envUnavailable' };
            }
            return Object.keys(envVariables(ctx.env)).length ? 'on' : 'notSetUp';
        },
        summary: ctx => (ctx.env === null ? [] : [{ id: 'variables', count: Object.keys(envVariables(ctx.env)).length }]),
    },
    {
        id: 'web',
        title: k('Card.web.title'),
        benefit: k('Card.web.benefit'),
        group: 'essentials',
        endpoint: 'app/save',
        fields: WEB,
        linked: proposalsOf(WEB),
        state: ctx => {
            const running = isObject(ctx.status.service) && ctx.status.service.active_state === 'active';
            if (!ctx.worker && running && UNREACHABLE.indexOf(ctx.status.listener) !== -1) {
                return {
                    state: 'attention',
                    reason: 'notReachable',
                    params: { code: ctx.status.listener_code || ctx.status.listener, params: isObject(ctx.status.listener_params) ? ctx.status.listener_params : {} },
                };
            }
            return 'on';
        },
        summary: ctx => {
            if (ctx.worker) {
                return [{ id: 'serve', value: 'worker' }];
            }
            const serve = ctx.config.mode === 'path' ? { id: 'serve', value: 'path', path: text(ctx.config.mountPath) } : { id: 'serve', value: 'web' };
            return [serve, { id: 'listen', value: ctx.config.listen === 'unix' ? 'unix' : 'tcp' }];
        },
    },
    {
        id: 'triggers',
        title: k('Card.triggers.title'),
        benefit: k('Card.triggers.benefit'),
        group: 'deployments',
        endpoint: 'app/save',
        fields: ['autoDeploy'],
        state: ctx => (ctx.config.autoDeploy === false ? 'notSetUp' : 'on'),
        summary: ctx => {
            if (ctx.config.autoDeploy === false) {
                return [];
            }
            const facts = [{ id: 'on' }];
            const deploy = isObject(ctx.status.deploy) ? ctx.status.deploy : null;
            // The API reports no pending trigger: a job that a trigger file started is the nearest fact.
            if (jobRunning(deploy) && deploy.source === 'trigger file') {
                facts.push({ id: BUILD_JOBS.indexOf(deploy.title_key) !== -1 ? 'deployPending' : 'restartPending' });
            }
            return facts;
        },
    },
    {
        id: 'zerodowntime',
        title: k('Domain.form.zeroDowntime'),
        benefit: k('Card.zerodowntime.benefit'),
        group: 'deployments',
        endpoint: 'app/save',
        fields: ZERO,
        visible: ctx => !ctx.worker,
        // Customers may turn it on only where the administrator allows it; anybody may turn it off.
        editable: ctx => ctx.app.zeroDowntimeAllowed !== false || Boolean(ctx.config.zeroDowntime),
        lockedReason: 'zeroDowntimeAdminOnly',
        state: ctx => {
            if (!ctx.config.zeroDowntime) {
                // Turned off, but the zero-downtime instance still runs until the next restart.
                return ctx.status.slot ? { state: 'attention', reason: 'offPending', params: { slot: text(ctx.status.slot) } } : 'notSetUp';
            }
            if (ctx.status.standby_listener === 'foreign') {
                return { state: 'attention', reason: 'standbyForeign', params: isObject(ctx.status.standby_params) ? ctx.status.standby_params : {} };
            }
            // Stored, but the running instance is still the classic one: the switch happens with the next restart.
            if (ctx.status.zero_downtime !== undefined && (!ctx.status.zero_downtime || !ctx.status.slot)) {
                return { state: 'attention', reason: 'notActiveYet' };
            }
            return 'on';
        },
        summary: ctx => (ctx.config.zeroDowntime ? [{ id: 'on' }] : []),
    },
    {
        id: 'history',
        title: k('Card.history.title'),
        benefit: k('Card.history.benefit'),
        group: 'deployments',
        endpoint: 'app/operations',
        fields: OPERATION_CARDS.history,
        needs: 'operations',
        // A form with the lists of the deployments and the activity below it (section 5.6).
        size: 'sm',
        recommended: () => true,
        state: ctx => {
            if (!options(ctx).history) {
                return 'notSetUp';
            }
            const last = Array.isArray(ctx.operations.history) ? ctx.operations.history[0] : null;
            return isObject(last) && last.state === 'failed' ? { state: 'attention', reason: 'deployFailed' } : 'on';
        },
        summary: ctx => {
            if (!options(ctx).history) {
                return [];
            }
            const facts = [{ id: 'records', count: Number(options(ctx).history_limit) || 0 }];
            const last = Array.isArray(ctx.operations.history) ? ctx.operations.history[0] : null;
            if (isObject(last)) {
                facts.push({ id: 'lastDeployment', value: text(last.state), time: last.finished_at || last.started_at || null });
            }
            return facts;
        },
    },
    {
        id: 'preflight',
        title: k('Card.preflight.title'),
        benefit: k('Card.preflight.benefit'),
        group: 'deployments',
        endpoint: 'app/operations',
        fields: OPERATION_CARDS.preflight,
        needs: 'operations',
        state: ctx => (options(ctx).diagnostics ? 'on' : 'notSetUp'),
        summary: ctx => (options(ctx).diagnostics ? [{ id: options(ctx).preflight ? 'blocks' : 'onDemand' }] : []),
    },
    {
        id: 'releases',
        title: k('Card.releases.title'),
        benefit: k('Card.releases.benefit'),
        group: 'deployments',
        endpoint: 'app/operations',
        fields: OPERATION_CARDS.releases,
        needs: 'operations',
        // A form with the list of the releases below it.
        size: 'sm',
        state: ctx => (options(ctx).releases ? 'on' : 'notSetUp'),
        summary: ctx => {
            if (!options(ctx).releases) {
                return [];
            }
            const facts = [{ id: 'releases', count: Number(options(ctx).release_limit) || 0 }];
            const active = (Array.isArray(ctx.operations.releases) ? ctx.operations.releases : []).filter(item => isObject(item) && item.active)[0] || null;
            if (active) {
                facts.push({ id: 'activeRelease', time: active.created_at || null });
            }
            return facts;
        },
    },
    {
        id: 'health',
        title: k('Domain.status.health'),
        benefit: k('Card.health.benefit'),
        group: 'reliability',
        endpoint: 'app/save',
        fields: HEALTH,
        visible: ctx => !ctx.worker,
        recommended: ctx => !ctx.worker,
        state: ctx => {
            if (!text(ctx.config.healthPath).trim()) {
                return 'notSetUp';
            }
            const watch = isObject(ctx.status.health_watch) ? ctx.status.health_watch : null;
            if (ctx.status.health === 'unhealthy') {
                return {
                    state: 'attention',
                    reason: 'unhealthy',
                    params: { code: ctx.status.health_code || null, params: isObject(ctx.status.health_params) ? ctx.status.health_params : {} },
                };
            }
            return watch && watch.paused ? { state: 'attention', reason: 'watchPaused', params: { count: Number(watch.restarts_last_hour) || 0 } } : 'on';
        },
        summary: ctx => {
            if (!text(ctx.config.healthPath).trim()) {
                return [];
            }
            const facts = [{ id: 'healthPath', value: text(ctx.config.healthPath), code: true }];
            if (ctx.status.health === 'healthy' || ctx.status.health === 'unhealthy') {
                facts.push({ id: 'health', value: ctx.status.health });
            }
            return facts;
        },
    },
    {
        id: 'processes',
        title: k('Domain.workers.title'),
        benefit: k('Card.processes.benefit'),
        group: 'reliability',
        endpoint: 'app/save',
        fields: ['workers'],
        state: ctx => {
            const list = Array.isArray(ctx.config.workers) ? ctx.config.workers : [];
            if (!list.length) {
                return 'notSetUp';
            }
            const running = isObject(ctx.status.service) && ctx.status.service.active_state === 'active';
            const down = running ? processesDown(ctx.status.processes) : [];
            return down.length ? { state: 'attention', reason: 'processes', params: { names: down } } : 'on';
        },
        summary: ctx => {
            const list = Array.isArray(ctx.config.workers) ? ctx.config.workers : [];
            if (!list.length) {
                return [];
            }
            const facts = [{ id: 'processes', count: list.length }];
            const running = isObject(ctx.status.service) && ctx.status.service.active_state === 'active';
            const down = running ? processesDown(ctx.status.processes) : [];
            if (down.length) {
                facts.push({ id: 'processesDown', names: down });
            }
            return facts;
        },
    },
    {
        id: 'schedules',
        title: k('Schedules.title'),
        benefit: k('Card.schedules.benefit'),
        group: 'reliability',
        endpoint: 'app/schedules',
        fields: ['schedules'],
        needs: 'schedules',
        // A list of rows with their facts and buttons, edited in place (app/views/ScheduleList.js).
        size: 'md',
        // The API's canEdit equals the permission that opens the page; the form still honours the flag.
        editable: ctx => !isObject(ctx.schedules) || ctx.schedules.canEdit !== false,
        lockedReason: 'readOnly',
        state: ctx => {
            const tasks = Array.isArray(ctx.schedules.schedules) ? ctx.schedules.schedules : [];
            if (!tasks.length) {
                return 'notSetUp';
            }
            const failing = (Array.isArray(ctx.schedules.runs) ? ctx.schedules.runs : []).filter(runFailed).length;
            return failing ? { state: 'attention', reason: 'scheduleFailed', params: { count: failing } } : 'on';
        },
        summary: ctx => {
            const tasks = Array.isArray(ctx.schedules.schedules) ? ctx.schedules.schedules : [];
            if (!tasks.length) {
                return [];
            }
            const facts = [{ id: 'tasks', count: tasks.length }];
            const failing = (Array.isArray(ctx.schedules.runs) ? ctx.schedules.runs : []).filter(runFailed).length;
            if (failing) {
                facts.push({ id: 'failing', count: failing });
            }
            return facts;
        },
    },
    {
        id: 'notifications',
        title: k('Card.notifications.title'),
        benefit: k('Card.notifications.benefit'),
        group: 'reliability',
        endpoint: 'app/operations',
        fields: OPERATION_CARDS.notifications,
        needs: 'operations',
        // Not while the server-wide webhook is on: the application is already covered.
        recommended: ctx => ctx.app.serverWebhook !== true,
        state: ctx => {
            if (!options(ctx).notifications) {
                return 'notSetUp';
            }
            const last = isObject(ctx.operations.notification) ? ctx.operations.notification : null;
            return last && last.state === 'failed' ? { state: 'attention', reason: 'deliveryFailed' } : 'on';
        },
        summary: ctx => {
            if (!options(ctx).notifications) {
                return [];
            }
            const facts = [{ id: 'format', value: text(options(ctx).notification_format || 'generic') }];
            const last = isObject(ctx.operations.notification) ? ctx.operations.notification : null;
            if (last) {
                facts.push({ id: 'lastDelivery', value: last.state === 'succeeded' ? 'succeeded' : 'failed', time: last.time || null });
            }
            return facts;
        },
    },
    {
        id: 'backup',
        title: k('Operations.backupTitle'),
        benefit: k('Card.backup.benefit'),
        group: 'reliability',
        endpoint: 'app/operations',
        fields: OPERATION_CARDS.backup,
        needs: 'operations',
        recommended: () => true,
        state: ctx => (options(ctx).backup ? 'on' : 'notSetUp'),
        summary: ctx => (options(ctx).backup ? [{ id: 'inBackups' }] : []),
    },
    {
        id: 'limits',
        title: k('Card.limits.title'),
        benefit: k('Card.limits.benefit'),
        group: 'admin',
        endpoint: 'app/save',
        fields: LIMITS,
        // Customers and resellers have no card of their own: the values are in "managed".
        visible: ctx => ctx.isAdmin,
        state: () => 'on',
        summary: ctx => LIMITS.map(key => ({ id: key, value: Number(ctx.limits[key]) || 0 })),
    },
    {
        id: 'isolation',
        title: k('Isolation.title'),
        benefit: k('Card.isolation.benefit'),
        group: 'admin',
        endpoint: 'app/isolation',
        fields: ['enabled', 'network', 'writable_paths', 'socket_paths'],
        needs: 'isolation',
        visible: ctx => ctx.isAdmin,
        editable: ctx => !isObject(ctx.isolation) || ctx.isolation.canEdit !== false,
        lockedReason: 'adminOnly',
        state: ctx => {
            const on = isObject(ctx.isolation.options) && Boolean(ctx.isolation.options.enabled);
            if (on) {
                return ctx.isolation.available === false
                    ? { state: 'error', reason: 'backendUnavailable', params: { reason: text(ctx.isolation.reason) } } : 'on';
            }
            // Off and the tools are missing: an administrator can install them on the Server page.
            return ctx.isolation.available === false ? { state: 'attention', reason: 'toolsMissing', params: { reason: text(ctx.isolation.reason) } } : 'notSetUp';
        },
        summary: ctx => {
            const opts = isObject(ctx.isolation.options) ? ctx.isolation.options : {};
            return opts.enabled ? [{ id: 'on' }, { id: 'network', value: opts.network === 'offline' ? 'offline' : 'shared' }] : [{ id: 'off' }];
        },
    },
    {
        // What customers get instead of the two administrator cards: the effective limits and
        // whether isolation is on, as text. No button, no drawer, no form.
        id: 'managed',
        title: k('Ui.managedByAdmin'),
        benefit: null,
        group: 'admin',
        endpoint: null,
        fields: [],
        visible: ctx => !ctx.isAdmin,
        editable: () => false,
        lockedReason: 'managedByAdmin',
        state: () => 'on',
        summary: ctx => {
            const facts = LIMITS.map(key => ({ id: key, value: Number(ctx.limits[key]) || 0 }));
            if (isObject(ctx.isolation) && isObject(ctx.isolation.options)) {
                facts.push({ id: 'isolation', value: ctx.isolation.options.enabled ? 'on' : 'off' });
            }
            return facts;
        },
    },
    {
        id: 'danger',
        title: k('Card.danger.title'),
        benefit: k('Card.danger.benefit'),
        group: 'danger',
        endpoint: 'app/save',
        fields: ['enabled'],
        // No badge; the card uses the danger intent.
        badge: false,
        intent: 'danger',
        state: () => 'on',
        summary: () => [],
    },
];

export const cardById = id => CARDS.filter(card => card.id === id)[0] || null;
