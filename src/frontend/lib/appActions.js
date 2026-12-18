// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The actions of an application as data (docs/UI-REDESIGN.md sections 3.1 and 5.3): which action
 * the hero offers in which place, whether it is possible right now and why not, what it asks
 * before it runs, and whether a save may be sent while a deployment runs. Pure functions that
 * return ids; the texts are attached by the components that render them (app/texts.js).
 *
 * This is the only place that enables or disables an application action. lib/actions.js exports
 * it together with the tasks (lib/tasks.js) and the link targets (lib/targets.js).
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** A background job that still works (the deploy job of an application, a toolchain job). */
export const jobRunning = job => Boolean(isObject(job) && (job.state === 'queued' || job.state === 'running'));

/**
 * Whether a writer of an application can be sent now. While a deployment runs (builds, downloads,
 * rollbacks and zero-downtime switches all hold the deploy lock) the helper refuses every writer
 * at once, so the interface treats it as a state of the page instead of an error after the click:
 * {open, reason}. What a closed gate means for one save (queue it, or wait) is decided by
 * lib/saveModel.js from the effect of that save.
 */
export const saveGate = status => {
    const deploying = jobRunning(isObject(status) ? status.deploy : null);
    return { open: !deploying, reason: deploying ? 'deployRunning' : null };
};

/**
 * Whether a deploy job works on the application of a description (lib/appStatus.js): the state
 * "deploying", or the job under a state that hides it (a disabled or suspended application keeps
 * its state). Every action and task that writes depends on it, so no two functions of the model
 * can disagree about a running deployment.
 */
export const deployRunning = describe => Boolean(isObject(describe) && (describe.state === 'deploying' || describe.deployRunning));

/**
 * Whether Restart and "Build & restart" ask first: the account's choice when it made one ("Do not
 * ask again", "View options"), otherwise the mode decides (asked in Simple, not in Advanced).
 * `view` is the mode of the page the action starts from; the home has none and passes the
 * account's remembered mode.
 */
export const asksBeforeRestart = (prefs, view) => {
    const choice = isObject(prefs) ? prefs.confirmRestart : null;
    if (choice === true || choice === false) {
        return choice;
    }
    return view !== 'advanced';
};

/**
 * Whether a restart of this application needs the confirmation: only while it runs, cannot be
 * replaced without an interruption, and the account is asked. `plain` is "Restart in place",
 * which never switches.
 */
export const restartNeedsConfirmation = ({ running = false, canSwitch = false, plain = false, prefs = null, view = 'simple' } = {}) => (
    Boolean(running) && (plain || !canSwitch) && asksBeforeRestart(prefs, view)
);

/**
 * Every action of the hero and of the Advanced header. kind: "control" posts app/control with
 * `op` (`plain` for a restart in place), "save" posts app/save with `body`, "task" and "card"
 * open through taskTarget() and cardTarget(), "link" opens the site, "ui" is handled by the page.
 */
export const ACTIONS = {
    wizard: { kind: 'ui' },
    enable: { kind: 'save', body: { enabled: true } },
    start: { kind: 'control', op: 'start' },
    restart: { kind: 'control', op: 'restart' },
    'restart-plain': { kind: 'control', op: 'restart', plain: true },
    stop: { kind: 'control', op: 'stop' },
    deploy: { kind: 'control', op: 'deploy' },
    progress: { kind: 'task', task: 'progress' },
    logs: { kind: 'task', task: 'logs' },
    command: { kind: 'task', task: 'command' },
    help: { kind: 'task', task: 'help' },
    'edit-start': { kind: 'card', card: 'commands' },
    'open-site': { kind: 'link' },
    advanced: { kind: 'ui' },
    options: { kind: 'ui' },
    details: { kind: 'ui' },
    'copy-details': { kind: 'ui' },
};

/** The "More" menu of a running application, in its order. */
const RUNNING_MORE = ['restart-plain', 'stop', 'open-site', 'command', 'logs', 'help', 'options'];

const slots = (primary, secondary = [], more = []) => ({ primary, secondary, more });

/** Rows 8, 9, 10 and 12 of the next-step table: running, but something wants a look at the log. */
const runningProblem = describe => ['notReachable', 'unhealthy', 'processes'].indexOf(describe.health) !== -1 || Boolean(describe.deployFailed);

/**
 * The actions a state offers, as ids: {primary, secondary, more} (the table of section 5.3).
 * An action the application cannot have is left out: "Restart in place" without a switchable
 * zero-downtime instance, "Open site" for a background worker, "Build & restart" without a build
 * command (the primary action is "Restart" then, and no second "Restart" stands next to it).
 * An action that the primary place displaced stays reachable in the menu.
 */
export const actionSlots = describe => {
    const d = isObject(describe) ? describe : {};
    const offered = id => (id !== 'restart-plain' || Boolean(d.switchable)) && (id !== 'open-site' || !d.worker)
        && (id !== 'deploy' || Boolean(d.builds));
    const menu = (ids, taken) => ids.filter(id => offered(id) && taken.indexOf(id) === -1);
    switch (d.state) {
        case 'notConfigured':
            return slots('wizard');
        case 'suspended':
            return slots(null, [], ['advanced']);
        case 'disabled':
            return slots('enable', [], ['advanced']);
        case 'deploying':
            return slots('progress', [], ['stop']);
        case 'tampered':
            // Stop is not offered: Runway stopped the application already.
            return slots('start', [d.isAdmin ? 'details' : 'copy-details'], []);
        case 'starting':
        case 'stopping':
            return slots(null, ['logs'], []);
        case 'failed':
            return slots('logs', ['start', 'edit-start'], menu(['deploy', 'command', 'advanced'], []));
        case 'stopped':
            return slots('start', [], menu(['deploy', 'command', 'logs'], []));
        case 'running': {
            if (runningProblem(d)) {
                return slots('logs', ['restart'], menu(['deploy', ...RUNNING_MORE], ['logs', 'restart']));
            }
            if (d.pending === 'restart' || d.pending === 'build') {
                // "Deploy now" also runs without a build command: the deployment restarts then.
                const primary = d.pending === 'build' ? 'deploy' : 'restart';
                const other = primary === 'deploy' ? ['restart'] : ['deploy'];
                return slots(primary, [], menu([...other, ...RUNNING_MORE], [primary]));
            }
            return d.builds
                ? slots('deploy', ['restart'], menu(RUNNING_MORE, []))
                : slots('restart', [], menu(RUNNING_MORE, []));
        }
        default:
            return slots(null);
    }
};

/** The label of an action where it is not the action's own name. */
const labelOf = (id, place, d) => {
    if (id === 'start' && (d.state === 'tampered' || d.state === 'failed')) {
        return 'startAgain';
    }
    if (place === 'primary' && d.state === 'running' && !runningProblem(d) && d.pending) {
        return id === 'deploy' ? 'deployNow' : 'restartNow';
    }
    return id;
};

/**
 * The actions of the hero with what each needs: {primary, secondary, more}, every action as
 * {id, label, kind, op, plain, body, task, card, params, disabled, confirm}.
 *
 * - disabled: null, or the id of the reason ("busy": another action of this application is in
 *   flight; "deployRunning": a deploy job works, which makes the helper refuse every action that
 *   writes, also under a state that does not show the job: "Enable the application" of a
 *   disabled application whose download is still running). A disabled action always carries its
 *   reason.
 * - confirm: null, or the id of the confirmation that comes first ("stop", "restart", "tampered").
 * - params: for "View logs", the log source ("deploy" after a failed deployment) and, when one
 *   additional process is down, its name.
 *
 * options: view (the mode of the page: "simple" or "advanced"), prefs (api/context prefs),
 * busy (true while a save or an action of this application is in flight).
 */
export const appActions = (describe, options = {}) => {
    const d = isObject(describe) ? describe : {};
    const { view = 'simple', prefs = null, busy = false } = options;
    const ids = actionSlots(d);
    const build = (id, place) => {
        const spec = ACTIONS[id];
        if (!spec || (id === 'advanced' && view === 'advanced')) {
            return null;
        }
        const action = { id, label: labelOf(id, place, d), ...spec, params: null, disabled: null, confirm: null };
        if (id === 'wizard' && view === 'advanced') {
            // Above the manual form of the console: the way to the wizard (section 6.1, "Use the guided setup").
            action.label = 'guided';
        }
        const writes = spec.kind === 'control' || spec.kind === 'save';
        if (writes && busy) {
            action.disabled = 'busy';
        } else if (writes && deployRunning(d)) {
            action.disabled = 'deployRunning';
        }
        if (id === 'stop') {
            action.confirm = 'stop';
        } else if (id === 'start' && d.state === 'tampered') {
            action.confirm = 'tampered';
        } else if ((id === 'restart' || id === 'restart-plain' || id === 'deploy')
            && restartNeedsConfirmation({ running: d.state === 'running', canSwitch: d.canSwitch, plain: id === 'restart-plain', prefs, view })) {
            action.confirm = 'restart';
        }
        if (id === 'logs') {
            const params = {};
            if (d.deployFailed) {
                params.source = 'deploy';
            } else if (d.health === 'processes' && Array.isArray(d.processesDown) && d.processesDown.length === 1) {
                params.process = d.processesDown[0];
            }
            action.params = Object.keys(params).length ? params : null;
        }
        return action;
    };
    return {
        primary: ids.primary ? build(ids.primary, 'primary') : null,
        secondary: ids.secondary.map(id => build(id, 'secondary')).filter(Boolean),
        more: ids.more.map(id => build(id, 'more')).filter(Boolean),
    };
};
