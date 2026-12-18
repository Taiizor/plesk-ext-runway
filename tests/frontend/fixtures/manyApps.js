// Copyright 2026 Taiizor. Licensed under the MIT License.

import admin from './demo-admin.json';

/**
 * The home of a large server: the answer of api/overview with `count` domains (500 by default),
 * made from the rows of the demo capture, so that a row has every field the API sends. The UI
 * smoke test (scripts/ui-smoke.ts) answers the home with it; uiSmoke.test.js keeps it honest.
 *
 * Deterministic: row n always has the same domain, id, runtime and state. The states repeat in a
 * fixed mix (most applications run; some are stopped, failed, disabled or starting; some domains
 * have no application yet); every 50th domain has a long name, to find a layout that does not wrap.
 * Ids start at 100000, far from the ids of the test panel, so nothing can open a real domain.
 */
export const MANY_APPS = 500;
export const FIRST_ID = 100000;

const RUNTIMES = [
    { runtime: 'go', toolchain: '1.27.4', listen: 'tcp', mode: 'web' },
    { runtime: 'php', toolchain: 'plesk-php83', listen: 'tcp', mode: 'web' },
    { runtime: 'python', toolchain: '3.13', listen: 'unix', mode: 'web' },
    { runtime: 'bun', toolchain: 'latest', listen: 'tcp', mode: 'web' },
    { runtime: 'rust', toolchain: 'stable', listen: 'tcp', mode: 'web' },
    { runtime: 'java', toolchain: '21', listen: 'tcp', mode: 'web' },
    { runtime: 'dotnet', toolchain: '9.0', listen: 'tcp', mode: 'web' },
    { runtime: 'ruby', toolchain: '3.4', listen: 'tcp', mode: 'web' },
    { runtime: 'binary', toolchain: null, listen: 'tcp', mode: 'web' },
    { runtime: 'php', toolchain: 'plesk-php83', listen: 'none', mode: 'worker' },
];

/** The mix of states, one entry per row in turn (20 rows). */
const STATES = [
    'running', 'running', 'running', 'running', 'stopped', 'running', 'running', 'failed', 'running', 'notConfigured',
    'running', 'running', 'disabled', 'running', 'running', 'starting', 'running', 'stopped', 'running', 'notConfigured',
];

const template = state => {
    const rows = admin.overview.apps;
    const pick = predicate => rows.find(predicate) || rows[0];
    if (state === 'notConfigured') {
        return pick(row => !row.configured);
    }
    if (state === 'failed') {
        return pick(row => row.state === 'failed');
    }
    if (state === 'stopped') {
        return pick(row => row.state === 'stopped');
    }
    return pick(row => row.state === 'running');
};

const pad = number => String(number).padStart(3, '0');

/** The domain name of row `index` (0-based). */
export const manyDomain = index => (index % 50 === 49
    ? `a-really-long-subdomain-name-for-the-layout-check-${pad(index + 1)}.customer-with-a-long-name.example.test`
    : `app-${pad(index + 1)}.example.test`);

/** One row of api/overview. */
export const manyRow = index => {
    const state = STATES[index % STATES.length];
    const base = template(state);
    const domain = manyDomain(index);
    const row = { ...JSON.parse(JSON.stringify(base)), domainId: FIRST_ID + index, domain, displayName: domain, url: `https://${domain}/` };
    if (state === 'notConfigured') {
        return { ...row, configured: false, state, runtime: null, toolchain: null, listen: null, mode: null, port: null, enabled: false, appUrl: null };
    }
    const runtime = RUNTIMES[index % RUNTIMES.length];
    const running = state === 'running' || state === 'starting';
    return {
        ...row,
        ...runtime,
        configured: true,
        state,
        enabled: state !== 'disabled',
        port: runtime.listen === 'tcp' ? 30000 + index : null,
        stopped: state === 'stopped',
        result: state === 'failed' ? 'exit-code' : 'success',
        startLimitHit: state === 'failed',
        memoryBytes: running ? (8 + (index % 40)) * 1048576 : null,
        memoryUsedBytes: running ? (6 + (index % 40)) * 1048576 : null,
        memoryCacheBytes: running ? 2097152 : null,
        appUrl: runtime.mode === 'worker' ? null : `https://${domain}/`,
    };
};

/** The answer of api/overview (its `data`) with `count` domains and the server facts of the capture. */
export const manyApps = (count = MANY_APPS) => ({
    ...JSON.parse(JSON.stringify(admin.overview)),
    apps: Array.from({ length: count }, (_, index) => manyRow(index)),
    errors: [],
});
