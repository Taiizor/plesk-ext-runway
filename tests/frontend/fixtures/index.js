// Copyright 2026 Taiizor. Licensed under the MIT License.

import admin from './demo-admin.json';
import customer from './demo-customer.json';
import stateRows from './stateRows.json';

/**
 * The fixtures of the pure models. demo-admin.json and demo-customer.json are the API answers
 * of the demo data, captured by scripts/refresh-fixtures.ts (never edited by hand); the variants
 * of other states are edited copies made here, so a refresh keeps them. Nothing in a test may
 * depend on a volatile value of a capture (a time, a PID, a memory figure, a domain id).
 */

export const demo = { admin, customer };
export const rows = stateRows.rows;

export const clone = value => JSON.parse(JSON.stringify(value));

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** A deep copy of `base` with `patch` laid over it (objects are merged, everything else is replaced). */
export const merge = (base, patch) => {
    if (!isObject(base) || !isObject(patch)) {
        return clone(patch);
    }
    const result = clone(base);
    Object.keys(patch).forEach(key => {
        result[key] = isObject(result[key]) && isObject(patch[key]) ? merge(result[key], patch[key]) : clone(patch[key]);
    });
    return result;
};

/**
 * The answers of one demo application: {app, status, operations, schedules, isolation}.
 * key: "running" (the Go application), "stopped" (the prebuilt binary, stopped by the user),
 * "failed" (the PHP worker whose start command fails) or "notSetUp" (a domain without an
 * application: only `app`). role: "admin" or "customer".
 */
export const answers = (key = 'running', role = 'admin') => clone(demo[role].apps[key]);

/**
 * The answers of a demo application with an edited status and page: `status` is laid over the
 * status (and over the copy the page carries), `app` over the page answer.
 */
export const variant = (key, { status = null, app = null, role = 'admin' } = {}) => {
    const base = answers(key, role);
    if (status) {
        base.status = merge(base.status, status);
        base.app.status = merge(base.app.status, status);
    }
    if (app) {
        base.app = merge(base.app, app);
    }
    return base;
};

/** Status edits for the states and problems the demo data does not have. */
export const STATUS = {
    deploying: { deploy: { state: 'running', title_key: 'deploy_build', title: 'Build & restart', message: null, source: 'panel' } },
    queued: { deploy: { state: 'queued', title_key: 'deploy_build', title: 'Build & restart', message: null, source: 'panel' } },
    deployFailed: { deploy: { state: 'failed', title_key: 'deploy_build', title: 'Build & restart', message: 'The build command failed with exit status 1' } },
    restartFailed: { deploy: { state: 'failed', title_key: 'deploy_restart', title: 'Restart', message: 'The application did not start' } },
    triggered: { deploy: { state: 'running', title_key: 'deploy_build', title: 'Build & restart', message: null, source: 'trigger file' } },
    starting: { service: { active_state: 'activating', sub_state: 'start' } },
    stopping: { service: { active_state: 'deactivating', sub_state: 'stop-sigterm' } },
    inactive: { stopped: false, service: { active_state: 'inactive', sub_state: 'dead', main_pid: 0 }, listener: 'none', listener_code: 'none', health: 'unknown' },
    stoppedByUser: { stopped: true, service: { active_state: 'inactive', sub_state: 'dead', main_pid: 0 }, listener: 'none', listener_code: 'none', health: 'unknown' },
    tampered: { tampered: true, stopped: true, tampered_detail: '/run/runway/1/app.sock is a symbolic link', service: { active_state: 'inactive', sub_state: 'dead', main_pid: 0 } },
    suspended: { suspended: true, service: { active_state: 'inactive', sub_state: 'dead', main_pid: 0 } },
    disabled: { enabled: false, service: { active_state: 'inactive', sub_state: 'dead', main_pid: 0 } },
    unhealthy: { health: 'unhealthy', health_code: 'http', health_detail: 'HTTP 500 from /', health_params: { code: 500, path: '/' } },
    notReachable: {
        listener: 'none', listener_code: 'none', listener_detail: 'Nothing listens on 127.0.0.1:20002', listener_params: { endpoint: '127.0.0.1:20002' },
        listening: false, health: 'unhealthy', health_code: 'not_listening',
    },
    foreign: { listener: 'foreign', listener_code: 'foreign', listener_detail: 'Port 20002 is held by another user', listener_params: { port: 20002, uids: '10001' }, listening: false },
    watchPaused: { health_watch: { paused: true, restarts_last_hour: 3 } },
    switchable: { zero_downtime: true, switchable: true, slot: 'a', restart_plain: false },
    plainRestart: { zero_downtime: true, switchable: true, slot: 'a', restart_plain: true },
    pendingRestart: { pending: { level: 'restart', since: '2026-12-10T15:00:00+00:00', fields: ['env'] } },
    pendingBuild: { pending: { level: 'build', since: '2026-12-10T15:00:00+00:00', fields: ['buildCmd', 'env'] } },
};

/** The status of the running demo application with its first additional process down. */
export const processDown = () => {
    const base = answers('running');
    const processes = clone(base.status.processes);
    processes[0] = { ...processes[0], active_state: 'failed', sub_state: 'failed', pid: 0 };
    return variant('running', { status: { processes } });
};

/** An invented runtime, to prove that nothing is keyed on today's nine. */
export const ZIG = {
    default_listen: 'unix',
    detected_only: false,
    docs_url: 'https://ziglang.org/documentation/',
    hint: 'Official Zig release archives.',
    hint_key: 'Runtime.zig.hint',
    install_help: '',
    install_help_key: '',
    key: 'zig',
    label: 'Zig',
    supports_build: true,
    toolchain: 'managed',
    unix_toolchain_re: '',
    version_re: '^0\\.\\d{1,3}\\.\\d{1,3}$',
};

/** api/context and api/app of a demo application as if the helper also knew `zig`. */
export const withZig = (key = 'notSetUp', { installed = ['0.14.1'], role = 'admin', detected = false } = {}) => {
    const context = clone(demo[role].context);
    context.runtimes.push(clone(ZIG));
    const app = answers(key, role).app;
    app.toolchains.zig = installed.map(id => ({ id, label: `Zig ${id}`, path: `/opt/runway/zig/${id}` }));
    const commands = { build_cmd: 'zig build -Doptimize=ReleaseSafe', start_cmd: './zig-out/bin/app --port $PORT', unix_supported: true };
    app.defaults.zig = {
        ...commands,
        listen: 'unix',
        variants: {
            'tcp|': commands,
            'unix|': { ...commands, start_cmd: './zig-out/bin/app --socket $RUNWAY_SOCKET' },
        },
    };
    app.documentRootSuggestions.zig = [];
    if (app.inspect) {
        app.inspect.zig = detected ? { name: 'hello', build_zig: true } : null;
    }
    return { context, app };
};

const STATES = [
    { state: 'running', stopped: false, result: 'success' },
    { state: 'running', stopped: false, result: 'success' },
    { state: 'running', stopped: false, result: 'success' },
    { state: 'stopped', stopped: true, result: 'success' },
    { state: 'failed', stopped: false, result: 'exit-code', startLimitHit: true },
    { state: 'disabled', stopped: false, result: null, enabled: false },
    { state: 'running', stopped: false, result: 'success', processesFailed: { count: 1, names: ['queue'] } },
    { state: 'suspended', stopped: false, result: null },
    { state: 'starting', stopped: false, result: null },
    { state: 'tampered', stopped: true, result: null },
    { state: 'stopped', stopped: false, result: 'success' },
    { state: 'running', stopped: false, result: 'success', pending: 'restart' },
];
const RUNTIMES = [['go', '1.27.4'], ['php', 'plesk-8.4'], ['binary', ''], ['bun', '1.3.2'], ['python', '3.13.1']];

/**
 * `count` rows of api/overview with the shape of the captured ones: every fifth domain has no
 * application; the others cycle through the states the list knows, five runtimes, ports and
 * memory figures. Deterministic, so that counts can be asserted.
 */
export const overviewRows = (count = 500) => {
    const template = demo.admin.overview.apps.filter(row => row.configured)[0];
    const list = [];
    let apps = 0;
    for (let index = 0; index < count; index++) {
        const id = 1000 + index;
        const domain = `site-${String(index).padStart(3, '0')}.example`;
        if (index % 5 === 4) {
            list.push({
                ...clone(template), domainId: id, domain, displayName: domain, configured: false, runtime: null, toolchain: null, listen: null,
                mode: null, port: null, enabled: false, zeroDowntime: false, switching: false, state: 'notConfigured', result: null,
                startLimitHit: false, stopped: false, processesFailed: { count: 0, names: [] }, pending: null, memoryBytes: null,
                memoryUsedBytes: null, memoryCacheBytes: null, url: `https://${domain}/`, appUrl: null,
            });
            continue;
        }
        const kind = STATES[apps % STATES.length];
        const [runtime, toolchain] = RUNTIMES[apps % RUNTIMES.length];
        const running = kind.state === 'running';
        list.push({
            ...clone(template),
            domainId: id,
            domain,
            displayName: domain,
            configured: true,
            runtime,
            toolchain,
            listen: 'tcp',
            mode: 'web',
            port: 20000 + index,
            enabled: kind.enabled !== false,
            zeroDowntime: false,
            switching: false,
            state: kind.state,
            result: kind.result,
            startLimitHit: Boolean(kind.startLimitHit),
            stopped: kind.stopped,
            processesFailed: kind.processesFailed || { count: 0, names: [] },
            pending: kind.pending || null,
            memoryBytes: running ? (index + 1) * 1048576 : null,
            memoryUsedBytes: running ? (index + 1) * 1048576 : null,
            memoryCacheBytes: running ? 4096 : null,
            url: `https://${domain}/`,
            appUrl: `https://${domain}/`,
        });
        apps += 1;
    }
    return list;
};
