// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { LOG_TAIL_LINES, STATES, attentionOf, describeApp, describeRow, processesDown, rowActions, stateIntent, uiState } from '../../src/frontend/lib/appStatus';
import { STATUS, answers, demo, processDown, rows, variant } from './fixtures';

// The status model (docs/UI-REDESIGN.md section 5.2): state, health, cause, who can fix it and
// the next step, row by row of its tables and for both roles.

const describeOf = (set, isAdmin = true, options = {}) => describeApp(set.app, set.status, null, isAdmin, { runtimes: demo.admin.context.runtimes, ...options });
const causes = d => d.causes.map(item => item.id);

/** The page, status and list row of one of the shared state rows. */
const fromRow = row => {
    const configured = row.config !== null;
    const helper = row.helper || {};
    const status = row.helper === null && !row.deploy ? null : {
        configured,
        enabled: configured ? Boolean(row.config.enabled) : undefined,
        suspended: Boolean(helper.suspended),
        tampered: Boolean(helper.tampered),
        stopped: Boolean(helper.stopped),
        service: { active_state: helper.active_state, result: helper.result },
        processes: helper.processes || [],
        deploy: row.deploy ? { state: row.deploy } : { state: 'none' },
    };
    return {
        page: { configured, config: row.config || {} },
        status,
        listRow: { configured, enabled: Boolean(row.config && row.config.enabled), state: row.state, result: helper.result || null, stopped: Boolean(helper.stopped) },
    };
};

test('the shared state rows: the same state on the server, in the list and on the page', () => {
    expect(rows.length).toBeGreaterThanOrEqual(30);
    rows.forEach(row => {
        const { page, status, listRow } = fromRow(row);
        // Modules_Runway_App::uiState() is tested against the same rows (tests/php/saveapply.php).
        expect([row.name, uiState(row.config, row.helper)]).toEqual([row.name, row.state]);
        expect([row.name, describeRow(listRow).state]).toEqual([row.name, row.state]);
        expect([row.name, describeApp(page, status, null, true).state]).toEqual([row.name, row.pageState || row.state]);
        expect([row.name, describeApp(page, status, null, false).state]).toEqual([row.name, row.pageState || row.state]);
    });
    // Every state of the model occurs, and "deploying" is the one the client adds.
    const seen = new Set(rows.map(row => row.pageState || row.state));
    expect(STATES.filter(state => !seen.has(state))).toEqual([]);
    expect(rows.some(row => row.state === 'deploying')).toBe(false);
});

test('the demo applications: running and healthy, stopped by the user, failed', () => {
    for (const isAdmin of [true, false]) {
        const role = isAdmin ? 'admin' : 'customer';
        const running = describeOf(answers('running', role), isAdmin);
        expect(running).toMatchObject({ state: 'running', intent: 'success', progress: false, health: 'healthy', problem: false, cause: null, causes: [], adminOnly: false, logTail: null, isAdmin });
        const stopped = describeOf(answers('stopped', role), isAdmin);
        expect(stopped).toMatchObject({ state: 'stopped', intent: 'inactive', health: null, cause: 'stoppedByUser', fixableBy: 'user' });
        expect(stopped.nextStep).toEqual({ id: 'stopped', fixableBy: 'user' });
        const failed = describeOf(answers('failed', role), isAdmin);
        expect(failed).toMatchObject({ state: 'failed', intent: 'danger', health: null, cause: 'exitCode', worker: true });
        // "Restart attempts: 10. Runway stopped trying." is the second sentence.
        expect(failed.causes.map(item => item.id)).toEqual(['exitCode', 'restartAttempts']);
        expect(failed.causes[1].params.count).toBeGreaterThanOrEqual(10);
        expect(failed.nextStep).toEqual({ id: 'failed', fixableBy: 'user', task: 'logs' });
        // The hero shows the last lines of the application log while failed.
        expect(failed.logTail).toEqual({ source: 'app', lines: LOG_TAIL_LINES });
        const unset = describeOf(answers('notSetUp', role), isAdmin);
        expect(unset).toMatchObject({ state: 'notConfigured', intent: 'muted', cause: null, nextStep: null, primary: 'wizard' });
    }
});

test('the state table: badge intent and progress per state', () => {
    const cases = [
        ['running', {}, 'running', 'success', false],
        ['running', STATUS.deploying, 'deploying', 'info', true],
        ['running', STATUS.queued, 'deploying', 'info', true],
        ['running', STATUS.starting, 'starting', 'info', true],
        ['running', STATUS.stopping, 'stopping', 'info', true],
        ['running', STATUS.tampered, 'tampered', 'danger', false],
        ['running', STATUS.suspended, 'suspended', 'warning', false],
        ['running', STATUS.disabled, 'disabled', 'muted', false],
        ['running', STATUS.stoppedByUser, 'stopped', 'inactive', false],
        ['running', STATUS.inactive, 'stopped', 'inactive', false],
        ['failed', {}, 'failed', 'danger', false],
    ];
    cases.forEach(([key, status, state, intent, progress]) => {
        const d = describeOf(variant(key, { status }));
        expect([state, d.state, d.intent, d.progress]).toEqual([state, state, intent, progress]);
    });
    // The domain is inactive in Plesk: suspended, whatever the helper says.
    expect(describeOf(variant('running', { app: { domain: { active: false } } })).state).toBe('suspended');
    // A disabled application on a suspended domain is "Disabled" in the list and on its page alike.
    expect(describeOf(variant('running', { status: { ...STATUS.disabled, suspended: true } })).state).toBe('disabled');
    expect(describeOf(variant('running', { app: { config: { enabled: false } } })).state).toBe('disabled');
    // The intents of section 9.3; "stopped" is neutral, no longer a warning.
    expect(STATES.map(state => stateIntent(state))).toEqual(['muted', 'muted', 'warning', 'info', 'danger', 'info', 'info', 'danger', 'inactive', 'success']);
    expect(stateIntent('running', true)).toBe('warning');
    expect(stateIntent('nonsense')).toBe('inactive');
});

test('the health table: the second half of the badge, only while running', () => {
    const health = status => describeOf(variant('running', { status }));
    expect(health({})).toMatchObject({ health: 'healthy', intent: 'success', problem: false });
    expect(health(STATUS.unhealthy)).toMatchObject({ health: 'unhealthy', intent: 'warning', problem: true });
    expect(health(STATUS.notReachable)).toMatchObject({ health: 'notReachable', intent: 'warning', problem: true });
    expect(health(STATUS.foreign)).toMatchObject({ health: 'notReachable', intent: 'warning' });
    expect(health({ listener: 'tampered', listener_code: 'tampered' })).toMatchObject({ health: 'notReachable' });
    expect(health(STATUS.watchPaused)).toMatchObject({ health: 'watchPaused', intent: 'warning', problem: true });
    // An enabled additional process is down: "Running" as a warning, the cause says which.
    expect(describeOf(processDown())).toMatchObject({ health: 'processes', intent: 'warning', problem: true, processesDown: ['queue'] });
    // No check: no health check path, an unknown result, or a worker.
    expect(health({ health: 'unknown', health_code: 'no_path' })).toMatchObject({ health: 'none', intent: 'success', problem: false });
    const worker = variant('failed', { status: { service: { active_state: 'active', result: 'success', restarts: 0 }, health: 'unhealthy', listener: 'none' } });
    expect(describeOf(worker)).toMatchObject({ state: 'running', health: 'none', problem: false, worker: true });
    // Not reachable wins over unhealthy (nothing listens, so the check fails too); a state that is not running has no health.
    expect(health({ ...STATUS.notReachable, ...STATUS.watchPaused }).health).toBe('notReachable');
    expect(health({ ...STATUS.unhealthy, ...STATUS.watchPaused }).health).toBe('unhealthy');
    expect(health({ ...STATUS.unhealthy, ...STATUS.stoppedByUser }).health).toBe(null);
    expect(health({ ...STATUS.unhealthy, ...STATUS.deploying }).health).toBe(null);
});

test('the cause table: what failed, by systemd result', () => {
    const failedWith = (result, extra = {}) => describeOf(variant('failed', { status: { service: { result, restarts: 0, ...extra } } }));
    expect(causes(failedWith('exit-code'))).toEqual(['exitCode']);
    expect(causes(failedWith('signal'))).toEqual(['signal']);
    expect(causes(failedWith('core-dump'))).toEqual(['crash']);
    expect(causes(failedWith('timeout'))).toEqual(['timeout']);
    expect(causes(failedWith('oom-kill'))).toEqual(['oom']);
    // Any other result: "The application failed."; the raw value goes to "Technical details".
    expect(failedWith('watchdog').causes).toEqual([{ id: 'failed', params: { result: 'watchdog' }, fixableBy: 'user', link: null }]);
    expect(failedWith('').causes[0]).toMatchObject({ id: 'failed', params: {} });
    // systemd gave up: its own result, or ten and more restarts.
    expect(causes(failedWith('start-limit-hit', { restarts: 5 }))).toEqual(['failed', 'restartAttempts']);
    expect(failedWith('exit-code', { restarts: 12 }).causes[1]).toEqual({ id: 'restartAttempts', params: { count: 12 }, fixableBy: 'user', link: null });
    expect(causes(failedWith('exit-code', { restarts: 9 }))).toEqual(['exitCode']);
    // Out of memory: the user's to fix; an administrator also gets the link to the limits card.
    expect(failedWith('oom-kill').causes[0].link).toEqual({ card: 'limits' });
    expect(describeOf(variant('failed', { status: { service: { result: 'oom-kill', restarts: 0 } }, role: 'customer' }), false).causes[0])
        .toEqual({ id: 'oom', params: {}, fixableBy: 'user', link: null });
});

test('the cause table: deployments, toolchain, build tools, isolation', () => {
    // The last deployment failed and the previous version is still running.
    const previous = describeOf(variant('running', { status: STATUS.deployFailed }));
    expect(causes(previous)).toEqual(['deployFailed', 'previousRunning']);
    expect(previous.causes[0].params).toEqual({ message: 'The build command failed with exit status 1' });
    expect(previous).toMatchObject({ state: 'running', health: 'healthy', deployFailed: true });
    // A job message with a code is shown as a translated sentence.
    const coded = describeOf(variant('running', { status: { deploy: { state: 'failed', message: 'Not enough free disk space', code: 'preflight_failed' } } }));
    expect(coded.causes[0].params).toEqual({ code: 'preflight_failed', message: 'Not enough free disk space' });
    // Failed after a failed deployment: both sentences, no "previous version".
    expect(causes(describeOf(variant('failed', { status: STATUS.restartFailed })))).toEqual(['exitCode', 'restartAttempts', 'deployFailed']);
    // The configured toolchain is not installed: only an administrator can fix it.
    const missing = variant('running', { app: { config: { toolchain: '1.99.0' } } });
    expect(describeOf(missing).causes).toEqual([{ id: 'toolchainMissing', params: { runtime: 'go', toolchain: '1.99.0' }, fixableBy: 'admin', link: { page: 'toolchains', runtime: 'go' } }]);
    expect(describeOf(missing)).toMatchObject({ cause: 'toolchainMissing', fixableBy: 'admin', adminOnly: true });
    // No version chosen and none installed (a managed runtime), but never for a runtime that needs none.
    expect(causes(describeOf(variant('running', { app: { config: { runtime: 'rust', toolchain: '' } } })))).toEqual(['toolchainMissing']);
    expect(causes(describeOf(answers('stopped')))).toEqual(['stoppedByUser']);
    // Without the runtime list only a named version can be judged.
    expect(describeApp(missing.app, missing.status, null, true).cause).toBe('toolchainMissing');
    const rust = variant('running', { app: { config: { runtime: 'rust', toolchain: '' } } });
    expect(describeApp(rust.app, rust.status, null, true).cause).toBe(null);
    // Missing build tools explain a failed build, and are no news while everything works.
    const tools = { buildDeps: { cc: false, git: true, cmake: false } };
    expect(causes(describeOf(variant('running', { app: tools })))).toEqual([]);
    const broken = describeOf(variant('running', { app: tools, status: STATUS.deployFailed }));
    expect(broken.causes.map(item => [item.id, item.fixableBy])).toEqual([['deployFailed', 'user'], ['previousRunning', 'user'], ['buildToolsMissing', 'admin']]);
    expect(broken.causes[2]).toMatchObject({ params: { names: ['cc', 'cmake'] }, link: { page: 'server', card: 'build-tools' } });
    // Isolation is on, but its backend is not available.
    const isolation = { available: false, reason: 'bubblewrap is not installed', options: { enabled: true } };
    expect(describeOf(answers('running'), true, { isolation }).causes).toEqual([
        { id: 'isolationUnavailable', params: { reason: 'bubblewrap is not installed' }, fixableBy: 'admin', link: { page: 'server', card: 'isolation-tools' } },
    ]);
    expect(describeOf(answers('running'), true, { isolation: answers('running').isolation }).causes).toEqual([]);
});

test('the cause table: stopped for safety, stopped, disabled, suspended', () => {
    const tampered = describeOf(variant('running', { status: STATUS.tampered }));
    expect(tampered.causes).toEqual([{ id: 'tampered', params: { detail: '/run/runway/1/app.sock is a symbolic link' }, fixableBy: 'user', link: null }]);
    expect(describeOf(variant('running', { status: STATUS.stoppedByUser })).causes.map(item => item.id)).toEqual(['stoppedByUser']);
    // Not running and nobody stopped it: nothing to explain.
    expect(describeOf(variant('running', { status: STATUS.inactive })).causes).toEqual([]);
    expect(describeOf(variant('running', { status: STATUS.disabled }))).toMatchObject({ cause: 'disabled', fixableBy: 'user', adminOnly: false });
    // A customer cannot lift a suspension of the provider.
    expect(describeOf(variant('running', { status: STATUS.suspended }))).toMatchObject({ cause: 'suspended', fixableBy: 'admin', adminOnly: true });
    // A deployment explains itself: no cause while it runs, and none for a domain without an application.
    expect(describeOf(variant('running', { status: { ...STATUS.deploying, ...STATUS.unhealthy } })).causes).toEqual([]);
    expect(describeOf(answers('notSetUp')).causes).toEqual([]);
});

test('the cause table: not reachable, unhealthy, processes, pending changes', () => {
    const unreachable = describeOf(variant('running', { status: STATUS.notReachable }));
    // Nothing listens, so the health check fails as well: one sentence, the listener's.
    expect(unreachable.causes).toEqual([{ id: 'notReachable', params: { code: 'none', params: { endpoint: '127.0.0.1:20002' }, detail: 'Nothing listens on 127.0.0.1:20002' }, fixableBy: 'user', link: null }]);
    // Another system user holds the port: the administrator's.
    const foreign = describeOf(variant('running', { status: STATUS.foreign }));
    expect(foreign.causes[0]).toMatchObject({ id: 'notReachable', fixableBy: 'admin', params: { code: 'foreign', params: { port: 20002, uids: '10001' } } });
    expect(foreign.adminOnly).toBe(true);
    expect(describeOf(variant('running', { status: STATUS.unhealthy })).causes).toEqual([
        { id: 'unhealthy', params: { code: 'http', params: { code: 500, path: '/' }, detail: 'HTTP 500 from /' }, fixableBy: 'user', link: null },
    ]);
    expect(describeOf(variant('running', { status: STATUS.watchPaused })).causes).toEqual([{ id: 'watchPaused', params: { count: 3 }, fixableBy: 'user', link: null }]);
    expect(describeOf(processDown()).causes).toEqual([{ id: 'processes', params: { names: ['queue'] }, fixableBy: 'user', link: null }]);
    expect(causes(describeOf(variant('running', { status: STATUS.pendingRestart })))).toEqual(['pendingRestart']);
    expect(causes(describeOf(variant('running', { status: STATUS.pendingBuild })))).toEqual(['pendingBuild']);
    // The marker can be handed in, and the one of the page answer counts when the status does not carry the key.
    const page = answers('running');
    expect(describeApp(page.app, page.status, { level: 'restart', since: 'x', fields: ['env'] }, true).pending).toBe('restart');
    const withoutKey = { ...page.status };
    delete withoutKey.pending;
    expect(describeApp({ ...page.app, pending: { level: 'build', fields: ['buildCmd'] } }, withoutKey, null, true).pending).toBe('build');
    // A status that reports no marker (a restart applied it) wins over an older page answer that still had one (WP3.2).
    expect(describeApp({ ...page.app, pending: { level: 'restart', fields: ['env'] } }, { ...page.status, pending: null }, null, true).pending).toBe(null);
    expect(describeApp({ ...page.app, pending: null }, { ...page.status, pending: { level: 'restart', fields: ['env'] } }, null, true).pending).toBe('restart');
    expect(describeOf(page).pending).toBe(null);
    // A stopped application keeps its marker, but nothing "waits for a restart" there.
    expect(causes(describeOf(variant('stopped', { status: STATUS.pendingRestart })))).toEqual(['stoppedByUser']);
});

test('processesDown: the rule of the overview rows', () => {
    const list = [
        { name: 'ok', enabled: true, active_state: 'active' },
        { name: 'off', enabled: false, active_state: 'inactive' },
        { name: 'dead', enabled: true, active_state: 'failed' },
        { name: 'idle', enabled: true, active_state: 'inactive' },
        { name: 'waiting', enabled: true, active_state: 'activating', sub_state: 'auto-restart' },
        { name: 'starting', enabled: true, active_state: 'activating', sub_state: 'start' },
        { name: 'stopping', enabled: true, active_state: 'deactivating' },
        null,
        { enabled: true, active_state: 'failed' },
    ];
    expect(processesDown(list)).toEqual(['dead', 'idle', 'waiting']);
    expect(processesDown(null)).toEqual([]);
});

test('the next-step table: the first rule that matches', () => {
    const next = (key, status, options = {}, app = null) => describeOf(variant(key, { status, app }), true, options).nextStep;
    // 1 Deploying
    expect(next('running', STATUS.deploying)).toEqual({ id: 'deploying', fixableBy: 'user', task: 'progress' });
    expect(next('failed', STATUS.deploying).id).toBe('deploying');
    // 2 Suspended (only an administrator can activate the domain)
    expect(next('running', STATUS.suspended)).toEqual({ id: 'suspended', fixableBy: 'admin' });
    // 3 Stopped for safety
    expect(next('running', STATUS.tampered)).toEqual({ id: 'tampered', fixableBy: 'user' });
    // 4 Failed, the last deployment failed: the build log
    expect(next('failed', STATUS.restartFailed)).toEqual({ id: 'deployFailed', fixableBy: 'user', task: 'logs', params: { source: 'deploy' } });
    // 5 Failed
    expect(next('failed', {})).toEqual({ id: 'failed', fixableBy: 'user', task: 'logs' });
    // 6 Disabled
    expect(next('running', STATUS.disabled)).toEqual({ id: 'disabled', fixableBy: 'user' });
    // 7 Stopped
    expect(next('stopped', {})).toEqual({ id: 'stopped', fixableBy: 'user' });
    // 8 Running, not reachable: opens the Web access card
    expect(next('running', STATUS.notReachable)).toEqual({ id: 'notReachable', fixableBy: 'user', card: 'web' });
    // 9 Running, unhealthy
    expect(next('running', STATUS.unhealthy)).toEqual({ id: 'unhealthy', fixableBy: 'user', task: 'logs' });
    // 10 Running, a process is not running: the log filtered by that process
    expect(describeOf(processDown()).nextStep).toEqual({ id: 'processes', fixableBy: 'user', task: 'logs', params: { process: 'queue' } });
    // 11 Running, pending changes
    expect(next('running', STATUS.pendingRestart)).toEqual({ id: 'pendingRestart', fixableBy: 'user' });
    expect(next('running', STATUS.pendingBuild)).toEqual({ id: 'pendingBuild', fixableBy: 'user' });
    // 12 Running, the previous version
    expect(next('running', STATUS.deployFailed)).toEqual({ id: 'deployFailed', fixableBy: 'user', task: 'logs', params: { source: 'deploy' } });
    // 13 Running, a recommended card is not set up and the checklist is not hidden
    expect(next('running', {}, { recommendedCard: 'history' })).toEqual({ id: 'card', fixableBy: 'user', card: 'history' });
    expect(next('running', {}, { recommendedCard: 'history', checklistHidden: true })).toBe(null);
    // 14 Otherwise: no next-step block
    expect(next('running', {})).toBe(null);
    expect(next('running', STATUS.starting, { recommendedCard: 'history' })).toBe(null);
    // The order between the rules: 8 before 9 before 10 before 11 before 12 before 13.
    expect(next('running', { ...STATUS.notReachable, ...STATUS.pendingRestart, ...STATUS.deployFailed }).id).toBe('notReachable');
    expect(next('running', { ...STATUS.unhealthy, ...STATUS.pendingRestart }).id).toBe('unhealthy');
    expect(next('running', { ...STATUS.pendingRestart, ...STATUS.deployFailed }, { recommendedCard: 'history' }).id).toBe('pendingRestart');
    expect(next('running', STATUS.deployFailed, { recommendedCard: 'history' }).id).toBe('deployFailed');
    // A paused health watch has no rule of its own: the next one decides.
    expect(next('running', STATUS.watchPaused, { recommendedCard: 'backup' })).toEqual({ id: 'card', fixableBy: 'user', card: 'backup' });
});

test('what a customer sees when only an administrator can fix it', () => {
    // The same cause and the same marker for both roles: the customer gets the cause, one generic
    // line and "Copy details"; the administrator gets the link.
    for (const isAdmin of [true, false]) {
        const role = isAdmin ? 'admin' : 'customer';
        const d = describeOf(variant('running', { app: { config: { toolchain: '1.99.0' } }, role }), isAdmin);
        expect(d).toMatchObject({ cause: 'toolchainMissing', fixableBy: 'admin', adminOnly: true, isAdmin });
        expect(describeOf(variant('running', { status: STATUS.suspended, role }), isAdmin).nextStep).toEqual({ id: 'suspended', fixableBy: 'admin' });
        expect(describeOf(answers('failed', role), isAdmin).adminOnly).toBe(false);
    }
});

test('a list row is described with the same rules and the data the list has', () => {
    const [stopped, running, failed, unset] = ['api.gotest.local', 'gotest.local', 'worker.gotest.local', 'fresh.gotest.local']
        .map(name => demo.admin.overview.apps.filter(row => row.domain === name)[0]);
    expect(describeRow(running)).toMatchObject({ state: 'running', intent: 'success', health: 'none', cause: null, list: true, logTail: null });
    expect(describeRow(stopped)).toMatchObject({ state: 'stopped', intent: 'inactive', cause: 'stoppedByUser' });
    // The list has no restart counter (A15), so no "Restart attempts" sentence.
    expect(describeRow(failed)).toMatchObject({ state: 'failed', cause: 'exitCode', worker: true });
    expect(describeRow(failed).causes.map(item => item.id)).toEqual(['exitCode']);
    expect(describeRow({ ...failed, restarts: 11 }).causes.map(item => [item.id, item.params])).toEqual([['exitCode', {}], ['restartAttempts', { count: 11 }]]);
    expect(describeRow(unset)).toMatchObject({ state: 'notConfigured', intent: 'muted' });
    // The list knows no "deploying" state; a switching row shows progress.
    expect(describeRow({ ...running, switching: true })).toMatchObject({ state: 'running', progress: true });
    // Needs attention: failed, stopped for safety, suspended, a process down, unhealthy (A15).
    const down = { ...running, processesFailed: { count: 2, names: ['queue', 'mailer'] } };
    expect(describeRow(down)).toMatchObject({ health: 'processes', intent: 'warning', problem: true, cause: 'processes', causeParams: { names: ['queue', 'mailer'] } });
    expect(describeRow({ ...running, health: 'unhealthy' })).toMatchObject({ health: 'unhealthy', problem: true });
    expect(describeRow({ ...running, health: 'healthy' })).toMatchObject({ health: 'healthy', problem: false });
    expect([running, stopped, failed, unset, down, { ...running, state: 'tampered' }, { ...running, state: 'suspended' }, { ...running, state: 'disabled', enabled: false },
        { ...running, health: 'unhealthy' }, { ...running, pending: 'restart' }].map(row => attentionOf(describeRow(row))))
        .toEqual([false, false, true, false, true, true, true, false, true, false]);
    expect(attentionOf(null)).toBe(false);
    // Pending changes are a hint in the list, never an action.
    expect(describeRow({ ...running, pending: 'build' })).toMatchObject({ pending: 'build', cause: 'pendingBuild' });
    // An unknown state of a row is shown as stopped, a row without an application as not set up.
    expect(describeRow({ configured: true, state: 'degraded' }).state).toBe('stopped');
    expect(describeRow(null).state).toBe('notConfigured');
});

test('the next step of a list row', () => {
    const running = demo.admin.overview.apps.filter(row => row.state === 'running')[0];
    // Running: the icon buttons Restart and Logs (the name is the link, there is no "Open").
    expect(rowActions(running)).toEqual(['restart', 'logs']);
    expect(rowActions({ ...running, state: 'stopped', stopped: true })).toEqual(['start']);
    expect(rowActions({ ...running, state: 'failed', result: 'exit-code' })).toEqual(['logs']);
    expect(rowActions({ ...running, state: 'tampered' })).toEqual(['logs']);
    expect(rowActions({ ...running, processesFailed: { count: 1, names: ['queue'] } })).toEqual(['logs']);
    expect(rowActions({ ...running, health: 'unhealthy' })).toEqual(['logs']);
    // Disabled and suspended: none (the name opens the page). Starting, stopping, switching: the badge shows progress.
    expect(rowActions({ ...running, state: 'disabled', enabled: false })).toEqual([]);
    expect(rowActions({ ...running, state: 'suspended' })).toEqual([]);
    expect(rowActions({ ...running, state: 'starting' })).toEqual([]);
    expect(rowActions({ ...running, state: 'stopping' })).toEqual([]);
    expect(rowActions({ ...running, switching: true })).toEqual([]);
    expect(rowActions({ ...running, configured: false, state: 'notConfigured' })).toEqual(['setup']);
});

test('a job under a state that hides it, and a suspended domain under "disabled"', () => {
    // The state "deploying" shows the job; "disabled" and "suspended" keep their state, and the
    // description still says that a deploy job works (every writer is refused meanwhile).
    const running = describeOf(answers('running'));
    expect([running.state, running.deployRunning, running.domainSuspended]).toEqual(['running', false, false]);
    for (const job of [STATUS.deploying, STATUS.queued, STATUS.triggered]) {
        expect([describeOf(variant('running', { status: job })).state, describeOf(variant('running', { status: job })).deployRunning]).toEqual(['deploying', true]);
        const disabled = describeOf(variant('running', { status: { ...STATUS.disabled, ...job } }));
        expect([disabled.state, disabled.deployRunning, disabled.serviceState]).toEqual(['disabled', true, 'disabled']);
        const suspended = describeOf(variant('running', { status: { ...STATUS.suspended, ...job } }));
        expect([suspended.state, suspended.deployRunning, suspended.domainSuspended]).toEqual(['suspended', true, true]);
    }
    // A job that ended is no job.
    expect(describeOf(variant('running', { status: STATUS.deployFailed })).deployRunning).toBe(false);
    expect(describeOf(variant('running', { status: { ...STATUS.disabled, ...STATUS.deployFailed } })).deployRunning).toBe(false);
    // "disabled" is tested before "suspended": the suspension stays a fact of its own, from the
    // helper's status or from the domain of the page answer.
    const off = describeOf(variant('running', { status: { ...STATUS.disabled, ...STATUS.suspended } }));
    expect([off.state, off.domainSuspended]).toEqual(['disabled', true]);
    expect(describeOf(variant('running', { status: STATUS.disabled, app: { domain: { active: false } } })).domainSuspended).toBe(true);
    expect(describeOf(variant('running', { status: STATUS.disabled })).domainSuspended).toBe(false);
    // The list knows no job, and a suspension only as the state of the row.
    const row = demo.admin.overview.apps.filter(item => item.configured)[0];
    expect([describeRow({ ...row, state: 'suspended' }).domainSuspended, describeRow({ ...row, state: 'disabled' }).domainSuspended, describeRow(row).deployRunning]).toEqual([true, false, false]);
});

test('the model tolerates missing answers', () => {
    expect(describeApp(null).state).toBe('notConfigured');
    expect(describeApp({ configured: true, config: { enabled: true } }, null, null, false)).toMatchObject({ state: 'stopped', health: null, causes: [] });
    // The page's own status is used until the poll answers.
    const page = answers('running').app;
    expect(describeApp(page, null, null, true)).toMatchObject({ state: 'running', health: 'healthy' });
    expect(describeApp({ ...page, status: null }, null, null, true).state).toBe('stopped');
});
