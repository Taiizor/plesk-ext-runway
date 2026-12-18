// Copyright 2026 Taiizor. Licensed under the MIT License.

import { actionSlots, jobRunning } from './appActions';

/**
 * The status model of an application (docs/UI-REDESIGN.md section 5.2): one state, its health,
 * the cause when something is wrong, who can fix it, and the next step. The hero, the Advanced
 * header, the home list and the attention queue all render from it (the list with the reduced
 * data it has), so they cannot disagree. Pure functions that return ids, never texts.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Every state, in the order the rules are tested (the first match wins). */
export const STATES = ['notConfigured', 'disabled', 'suspended', 'deploying', 'tampered', 'starting', 'stopping', 'failed', 'stopped', 'running'];

const SERVICE_STATES = { active: 'running', activating: 'starting', reloading: 'starting', deactivating: 'stopping', failed: 'failed' };

/** systemd's result of a failed unit and the cause it stands for; any other result is "failed". */
const RESULT_CAUSES = { 'exit-code': 'exitCode', signal: 'signal', 'core-dump': 'crash', timeout: 'timeout', 'oom-kill': 'oom' };
/** From this many automatic restarts on, systemd has given up (apps-list start_limit_hit). */
export const RESTART_LIMIT = 10;
/** Listener results that mean "the web server cannot reach the application". */
const UNREACHABLE = ['none', 'foreign', 'tampered'];
/** How many lines of the application log the hero shows while the application has failed. */
export const LOG_TAIL_LINES = 10;

/**
 * The display state from a stored configuration and the helper's view of the service, in the
 * order of Modules_Runway_App::uiState() (the home rows get the server's answer; both sides are
 * tested against tests/frontend/fixtures/stateRows.json). config: null without an application;
 * helper: {suspended, tampered, active_state} or null when the helper does not know the unit.
 */
export const uiState = (config, helper) => {
    if (!isObject(config)) {
        return 'notConfigured';
    }
    if (!config.enabled) {
        return 'disabled';
    }
    if (isObject(helper) && helper.suspended) {
        return 'suspended';
    }
    if (isObject(helper) && helper.tampered) {
        return 'tampered';
    }
    const active = isObject(helper) && typeof helper.active_state === 'string' ? helper.active_state : '';
    return Object.prototype.hasOwnProperty.call(SERVICE_STATES, active) ? SERVICE_STATES[active] : 'stopped';
};

/**
 * The intent of the state badge (the library's Status; section 9.3). A running application with
 * a problem is a warning; "stopped" is neutral. progress: the badge shows that something is going on.
 */
export const stateIntent = (state, problem = false) => {
    const intents = {
        running: problem ? 'warning' : 'success',
        starting: 'info',
        stopping: 'info',
        deploying: 'info',
        stopped: 'inactive',
        failed: 'danger',
        tampered: 'danger',
        suspended: 'warning',
        disabled: 'muted',
        notConfigured: 'muted',
    };
    return intents[state] || 'inactive';
};

/** The enabled additional processes that do not run (the rule of api/overview "processesFailed"). */
export const processesDown = processes => (Array.isArray(processes) ? processes : [])
    .filter(item => isObject(item) && item.enabled !== false && typeof item.name === 'string')
    .filter(item => {
        const active = item.active_state || '';
        const up = ['active', 'reloading', 'deactivating'].indexOf(active) !== -1 || (active === 'activating' && item.sub_state !== 'auto-restart');
        return !up;
    })
    .map(item => item.name);

/**
 * The facts of an application page that the rules read: api/app (page), api/app/status (status;
 * the page's own copy when the poll has not answered yet) and the pending marker.
 */
const pageFacts = (page, status, pending, options) => {
    const app = isObject(page) ? page : {};
    const config = isObject(app.config) ? app.config : {};
    const current = isObject(status) ? status : (isObject(app.status) ? app.status : null);
    const s = current || {};
    const service = isObject(s.service) ? s.service : {};
    const deploy = isObject(s.deploy) ? s.deploy : null;
    const domain = isObject(app.domain) ? app.domain : {};
    const configured = app.configured === true && s.configured !== false;
    // The status carries the marker as the server checked it against that very status (A3; null once a
    // restart or a deployment applied it): when it has the key, it wins over the page answer, which may be
    // older. The page answer's own copy counts only for a status without the key.
    const statusMarker = Object.prototype.hasOwnProperty.call(s, 'pending') ? (isObject(s.pending) ? s.pending : null) : undefined;
    let marker = statusMarker !== undefined ? statusMarker : (isObject(app.pending) ? app.pending : null);
    if (pending !== undefined && pending !== null) {
        marker = pending;
    }
    const worker = config.mode === 'worker' || config.listen === 'none' || s.listen_mode === 'none';
    const helper = current ? { suspended: Boolean(s.suspended) || domain.active === false, tampered: Boolean(s.tampered), active_state: service.active_state } : (domain.active === false ? { suspended: true } : null);
    const watch = isObject(s.health_watch) ? s.health_watch : null;
    const restarts = Number.isInteger(service.restarts) ? service.restarts : 0;
    return {
        list: false,
        isAdmin: Boolean(options.isAdmin),
        state: uiState(configured ? { enabled: config.enabled !== false && s.enabled !== false } : null, helper),
        // The state "disabled" is tested before "suspended": the suspension is kept as a fact of its own.
        domainSuspended: Boolean(helper && helper.suspended),
        deploying: jobRunning(deploy),
        deployFailed: Boolean(deploy && deploy.state === 'failed'),
        deployMessage: deploy && typeof deploy.message === 'string' ? deploy.message : '',
        deployCode: deploy && typeof deploy.code === 'string' ? deploy.code : null,
        result: typeof service.result === 'string' ? service.result : '',
        restarts,
        startLimitHit: Boolean(s.start_limit_hit) || service.result === 'start-limit-hit' || restarts >= RESTART_LIMIT,
        stoppedByUser: Boolean(s.stopped),
        tamperedDetail: typeof s.tampered_detail === 'string' ? s.tampered_detail : '',
        worker,
        health: worker ? null : (typeof s.health === 'string' ? s.health : null),
        healthCode: typeof s.health_code === 'string' ? s.health_code : null,
        healthParams: isObject(s.health_params) ? s.health_params : {},
        healthDetail: typeof s.health_detail === 'string' ? s.health_detail : '',
        listener: worker ? null : (typeof s.listener === 'string' ? s.listener : null),
        listenerCode: typeof s.listener_code === 'string' ? s.listener_code : null,
        listenerParams: isObject(s.listener_params) ? s.listener_params : {},
        listenerDetail: typeof s.listener_detail === 'string' ? s.listener_detail : '',
        watchPaused: Boolean(!worker && watch && watch.paused),
        watchRestarts: watch && Number.isInteger(watch.restarts_last_hour) ? watch.restarts_last_hour : 0,
        processesDown: processesDown(s.processes),
        pending: isObject(marker) && (marker.level === 'restart' || marker.level === 'build') ? marker.level : null,
        builds: String(config.buildCmd || '').trim() !== '',
        // Zero-downtime: Restart replaces the process without an interruption only while this holds.
        switchable: Boolean(s.switchable),
        canSwitch: Boolean(s.switchable) && !s.restart_plain,
        runtime: typeof config.runtime === 'string' ? config.runtime : '',
        toolchain: typeof config.toolchain === 'string' ? config.toolchain : '',
        toolchains: isObject(app.toolchains) ? app.toolchains : null,
        buildDeps: isObject(app.buildDeps) ? app.buildDeps : null,
    };
};

/** The same facts from a row of api/overview (no job state, no health unless A15 delivers it). */
const rowFacts = (row, options) => {
    const r = isObject(row) ? row : {};
    const failed = isObject(r.processesFailed) && Array.isArray(r.processesFailed.names) ? r.processesFailed.names : [];
    const state = r.configured ? (typeof r.state === 'string' && STATES.indexOf(r.state) !== -1 ? r.state : 'stopped') : 'notConfigured';
    const worker = r.mode === 'worker' || r.listen === 'none';
    const restarts = Number.isInteger(r.restarts) ? r.restarts : 0;
    return {
        list: true,
        isAdmin: Boolean(options.isAdmin),
        state,
        domainSuspended: state === 'suspended',
        deploying: false,
        deployFailed: false,
        deployMessage: '',
        deployCode: null,
        result: typeof r.result === 'string' ? r.result : '',
        restarts,
        startLimitHit: Boolean(r.startLimitHit),
        stoppedByUser: Boolean(r.stopped),
        tamperedDetail: '',
        worker,
        health: !worker && typeof r.health === 'string' ? r.health : null,
        healthCode: null,
        healthParams: {},
        healthDetail: '',
        listener: null,
        listenerCode: null,
        listenerParams: {},
        listenerDetail: '',
        watchPaused: false,
        watchRestarts: 0,
        processesDown: failed.filter(name => typeof name === 'string'),
        pending: r.pending === 'restart' || r.pending === 'build' ? r.pending : null,
        // The list does not know the build command: its row actions are Restart and Logs.
        builds: false,
        switchable: false,
        // A zero-downtime application that is not switching replaces its process without downtime;
        // the list cannot know more, so its Restart asks unless the row is known to switch.
        canSwitch: false,
        switching: Boolean(r.switching),
        runtime: typeof r.runtime === 'string' ? r.runtime : '',
        toolchain: typeof r.toolchain === 'string' ? r.toolchain : '',
        toolchains: null,
        buildDeps: null,
    };
};

/** Whether the configured toolchain is among the installed ones (null: cannot be told). */
const toolchainMissing = (facts, options) => {
    if (!facts.toolchains || !facts.runtime) {
        return false;
    }
    const meta = (Array.isArray(options.runtimes) ? options.runtimes : []).filter(item => isObject(item) && item.key === facts.runtime)[0] || null;
    if (meta && meta.toolchain === 'none') {
        return false;
    }
    const installed = Array.isArray(facts.toolchains[facts.runtime]) ? facts.toolchains[facts.runtime] : [];
    if (facts.toolchain) {
        return !installed.some(item => isObject(item) && String(item.id) === facts.toolchain);
    }
    // No version chosen: missing only when the runtime needs a toolchain and none is installed.
    return Boolean(meta) && installed.length === 0;
};

const describe = (facts, options) => {
    const deploying = !facts.list && facts.deploying && ['notConfigured', 'disabled', 'suspended'].indexOf(facts.state) === -1;
    const state = deploying ? 'deploying' : facts.state;
    const running = state === 'running';
    const causes = [];
    const add = (id, fixableBy = 'user', params = {}, link = null) => causes.push({ id, params, fixableBy, link });

    // Health: the second half of the badge, only while running.
    let health = null;
    if (running) {
        if (facts.listener && UNREACHABLE.indexOf(facts.listener) !== -1) {
            health = 'notReachable';
        } else if (facts.health === 'unhealthy') {
            health = 'unhealthy';
        } else if (facts.watchPaused) {
            health = 'watchPaused';
        } else if (facts.processesDown.length) {
            health = 'processes';
        } else {
            health = facts.health === 'healthy' ? 'healthy' : 'none';
        }
    }
    const problem = running && ['notReachable', 'unhealthy', 'watchPaused', 'processes'].indexOf(health) !== -1;

    // Causes: complete sentences under the badge, only when there is something to explain.
    if (state === 'disabled') {
        add('disabled');
    } else if (state === 'suspended') {
        // A customer cannot lift a suspension of the provider.
        add('suspended', 'admin');
    } else if (state === 'tampered') {
        add('tampered', 'user', facts.tamperedDetail ? { detail: facts.tamperedDetail } : {});
    } else if (state === 'failed') {
        const known = Object.prototype.hasOwnProperty.call(RESULT_CAUSES, facts.result) ? RESULT_CAUSES[facts.result] : null;
        if (known === 'oom') {
            add('oom', 'user', {}, facts.isAdmin ? { card: 'limits' } : null);
        } else if (known) {
            add(known);
        } else {
            // The raw value goes to "Technical details".
            add('failed', 'user', facts.result ? { result: facts.result } : {});
        }
        if (facts.startLimitHit && facts.restarts > 0) {
            add('restartAttempts', 'user', { count: facts.restarts });
        }
    } else if (state === 'stopped' && facts.stoppedByUser) {
        add('stoppedByUser');
    }
    if (state !== 'notConfigured' && state !== 'deploying') {
        if (facts.deployFailed) {
            const params = {};
            if (facts.deployCode) {
                params.code = facts.deployCode;
            }
            if (facts.deployMessage) {
                params.message = facts.deployMessage;
            }
            add('deployFailed', 'user', params);
            if (running) {
                add('previousRunning');
            }
        }
        if (toolchainMissing(facts, options)) {
            add('toolchainMissing', 'admin', { runtime: facts.runtime, toolchain: facts.toolchain }, { page: 'toolchains', runtime: facts.runtime });
        }
        // Missing build tools explain a failed build; they are no news while everything works.
        if (facts.deployFailed && facts.builds && facts.buildDeps && Object.keys(facts.buildDeps).some(name => facts.buildDeps[name] === false)) {
            const missing = Object.keys(facts.buildDeps).filter(name => facts.buildDeps[name] === false);
            add('buildToolsMissing', 'admin', { names: missing }, { page: 'server', card: 'build-tools' });
        }
        const isolation = isObject(options.isolation) ? options.isolation : null;
        if (isolation && isObject(isolation.options) && isolation.options.enabled && isolation.available === false) {
            add('isolationUnavailable', 'admin', isolation.reason ? { reason: String(isolation.reason) } : {}, { page: 'server', card: 'isolation-tools' });
        }
    }
    if (running) {
        if (health === 'notReachable') {
            // Another system user holds the port: only the administrator can find out who.
            const foreign = facts.listener === 'foreign' || facts.listenerCode === 'foreign';
            add('notReachable', foreign ? 'admin' : 'user', { code: facts.listenerCode || facts.listener, params: facts.listenerParams, detail: facts.listenerDetail });
        }
        if (facts.health === 'unhealthy' && health !== 'notReachable') {
            add('unhealthy', 'user', { code: facts.healthCode, params: facts.healthParams, detail: facts.healthDetail });
        }
        if (facts.watchPaused) {
            add('watchPaused', 'user', { count: facts.watchRestarts });
        }
        if (facts.processesDown.length) {
            add('processes', 'user', { names: facts.processesDown });
        }
        if (facts.pending) {
            add(facts.pending === 'build' ? 'pendingBuild' : 'pendingRestart');
        }
    }

    // Next step: the first rule that matches (the numbers of section 5.2).
    let nextStep = null;
    const next = (id, fixableBy = 'user', target = {}) => ({ id, fixableBy, ...target });
    if (state === 'deploying') {
        nextStep = next('deploying', 'user', { task: 'progress' });
    } else if (state === 'suspended') {
        nextStep = next('suspended', 'admin');
    } else if (state === 'tampered') {
        nextStep = next('tampered');
    } else if (state === 'failed') {
        nextStep = facts.deployFailed ? next('deployFailed', 'user', { task: 'logs', params: { source: 'deploy' } }) : next('failed', 'user', { task: 'logs' });
    } else if (state === 'disabled') {
        nextStep = next('disabled');
    } else if (state === 'stopped') {
        nextStep = next('stopped');
    } else if (running) {
        if (health === 'notReachable') {
            nextStep = next('notReachable', 'user', { card: 'web' });
        } else if (health === 'unhealthy') {
            nextStep = next('unhealthy', 'user', { task: 'logs' });
        } else if (facts.processesDown.length) {
            nextStep = next('processes', 'user', { task: 'logs', params: facts.processesDown.length === 1 ? { process: facts.processesDown[0] } : {} });
        } else if (facts.pending) {
            nextStep = next(facts.pending === 'build' ? 'pendingBuild' : 'pendingRestart');
        } else if (facts.deployFailed) {
            nextStep = next('deployFailed', 'user', { task: 'logs', params: { source: 'deploy' } });
        } else if (!facts.list && options.recommendedCard && !options.checklistHidden) {
            // The benefit line of the first open item of the checklist, unchanged.
            nextStep = next('card', 'user', { card: String(options.recommendedCard) });
        }
    }

    const first = causes[0] || null;
    const adminOnly = causes.some(item => item.fixableBy === 'admin') || Boolean(nextStep && nextStep.fixableBy === 'admin');
    const result = {
        state,
        intent: stateIntent(state, problem),
        progress: state === 'starting' || state === 'stopping' || state === 'deploying' || Boolean(facts.switching),
        health,
        problem,
        causes,
        cause: first ? first.id : null,
        causeParams: first ? first.params : {},
        fixableBy: first ? first.fixableBy : null,
        // Something here can only be fixed by an administrator: a customer gets the cause, one
        // generic line and "Copy details" instead of a link or an instruction.
        adminOnly,
        nextStep,
        // While failed, the hero shows the last lines of the application log (fetched once per failure).
        logTail: !facts.list && state === 'failed' ? { source: 'app', lines: LOG_TAIL_LINES } : null,
        pending: facts.pending,
        deployFailed: facts.deployFailed && state !== 'deploying' && state !== 'notConfigured',
        processesDown: facts.processesDown,
        isAdmin: facts.isAdmin,
        // The state under a running deployment, and whether the user stopped the application:
        // what a save does depends on them (lib/saveModel.js).
        serviceState: facts.state,
        stoppedByUser: facts.stoppedByUser,
        // A deploy job works, also under a state that does not show it (a disabled or suspended
        // application keeps its state): every writer is refused meanwhile (lib/appActions.js).
        deployRunning: !facts.list && facts.deploying,
        // The domain is suspended, also when the state says "disabled": enabling starts nothing.
        domainSuspended: facts.domainSuspended,
        worker: facts.worker,
        builds: facts.builds,
        switchable: facts.switchable,
        canSwitch: facts.canSwitch,
        list: facts.list,
    };
    return { ...result, ...actionSlots(result) };
};

/**
 * Describes an application for its page: {state, intent, progress, health, problem, causes,
 * cause, causeParams, fixableBy, adminOnly, nextStep, logTail, pending, primary, secondary, more}
 * plus the facts lib/actions.js and lib/saveModel.js need (deployFailed, deployRunning,
 * domainSuspended, processesDown, serviceState, stoppedByUser, worker, builds, switchable,
 * canSwitch, isAdmin).
 *
 * - page: the answer of api/app; status: the answer of api/app/status (null: the page's copy);
 *   pending: the pending marker (null: the one the status or the page carries).
 * - options.runtimes: api/context runtimes (which runtimes need a toolchain);
 *   options.isolation: the answer of api/app/isolation once it is there;
 *   options.recommendedCard: the first open card of the checklist (lib/cards.js);
 *   options.checklistHidden: the checklist is hidden, which also silences that next step.
 *
 * causes is the list of sentences under the badge ({id, params, fixableBy, link}); cause,
 * causeParams and fixableBy repeat the first one. primary, secondary and more are action ids
 * (lib/actions.js appActions() turns them into actions with their reasons and confirmations).
 */
export const describeApp = (page, status = null, pending = null, isAdmin = false, options = {}) => (
    describe(pageFacts(page, status, pending, { ...options, isAdmin }), { ...options, isAdmin })
);

/**
 * Describes a row of api/overview with the same rules and the reduced data the list has: no
 * "deploying" state (apps-list does not report jobs), no listener, and health only when the
 * optional field of API addition A15 is there.
 */
export const describeRow = (row, isAdmin = false) => describe(rowFacts(row, { isAdmin }), { isAdmin });

/**
 * What a list row offers as its next step (section 2.3), as action ids. Running: the icon
 * buttons Restart and Logs; stopped: Start; needs attention: View logs; not set up: Set up;
 * disabled, suspended, starting, stopping or switching: nothing (the name opens the page, the
 * badge shows progress). A row an action of this session runs on shows nothing either; the
 * list knows that, not the row.
 */
export const rowActions = row => {
    const d = describeRow(row);
    if (d.state === 'notConfigured') {
        return ['setup'];
    }
    if (d.progress || d.state === 'disabled' || d.state === 'suspended') {
        return [];
    }
    if (d.state === 'stopped') {
        return ['start'];
    }
    if (d.state === 'running' && !d.problem) {
        return ['restart', 'logs'];
    }
    return ['logs'];
};

/**
 * Whether a description belongs to "Needs attention" (the bucket of the home and the attention
 * queue): failed, stopped for safety, suspended, or running with a problem.
 */
export const attentionOf = d => Boolean(d) && (d.state === 'failed' || d.state === 'tampered' || d.state === 'suspended' || (d.state === 'running' && Boolean(d.problem)));