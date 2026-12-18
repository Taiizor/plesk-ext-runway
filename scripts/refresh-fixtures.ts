// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Refreshes the captured API answers that the frontend's pure models are tested against
 * (tests/frontend/fixtures/demo-admin.json and demo-customer.json) from a running Plesk test
 * container that holds the demo data: DOMAIN (a running Go application with a health check,
 * additional processes, scheduled tasks and the optional operations), api.DOMAIN (a prebuilt
 * binary, stopped by the user) and worker.DOMAIN (a PHP background worker whose start command
 * fails). The demo data is created by scripts/seed-demo.sh (docs/UI-REDESIGN.md section 13.2); without
 * it the script stops and writes nothing.
 *
 * The tests also need the answers of exactly one domain without an application (apps.notSetUp and
 * its row of api/overview: what the wizard starts from). The seed creates one (fresh.DOMAIN); an
 * older seed did not, so:
 *
 * - when the panel lists one, it is captured like everything else;
 * - when it lists none, the capture of the last refresh is carried over as a whole: the page
 *   answer and its row of api/overview (and of the administrator's api/overview?server=0), so
 *   the files stay consistent in themselves and the tests stay green. That is one command on the
 *   plain demo data, as often as needed;
 * - when there is nothing to carry (no earlier file, an earlier file without that capture or
 *   without its row), when the carried row would collide with a domain of the panel, or when the
 *   API has changed the fields of a row or of the page answer since (the carried answers would be
 *   out of date without anybody noticing), the script stops with exit code 1, writes nothing and
 *   says what to do: create a subdomain for this refresh and remove it afterwards
 *   (the two commands are printed).
 *
 * Whatever the way, the result is checked before anything is written (checkCapture()): the three
 * demo applications and the domain without one each have their row in the list, with the state
 * the tests rely on. Both files are written, or neither.
 *
 * Only GET requests are sent, so nothing on the server changes. The answers are stored as the
 * API gave them; times, PIDs and memory figures therefore differ after every refresh, and the
 * tests never assert them. The variants of other states are edited copies made by
 * tests/frontend/fixtures/index.js, which a refresh does not touch.
 *
 * Usage:
 *   bun scripts/refresh-fixtures.ts
 *   CONTAINER=runway-plesk PANEL_PORT=18880 DOMAIN=gotest.local CUSTOMER=cust1 bun scripts/refresh-fixtures.ts
 *   FIXTURES=/some/empty/folder bun scripts/refresh-fixtures.ts     (another folder: a trial run)
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONTAINER = process.env.CONTAINER || 'runway-plesk';
const PANEL_PORT = process.env.PANEL_PORT || '18880';
const DOMAIN = process.env.DOMAIN || 'gotest.local';
const CUSTOMER = process.env.CUSTOMER || 'cust1';
const BASE_URL = `http://localhost:${PANEL_PORT}`;
const API = `${BASE_URL}/modules/runway/index.php/api`;
const FIXTURES = process.env.FIXTURES || join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'frontend', 'fixtures');
/** The demo applications and the state each has to be in (the tests rely on these three). */
const DEMO = [
    { name: DOMAIN, key: 'running', state: 'running' },
    { name: `api.${DOMAIN}`, key: 'stopped', state: 'stopped' },
    { name: `worker.${DOMAIN}`, key: 'failed', state: 'failed' },
];

export type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value);

/** A panel session: the cookies of a one-time login link, kept for the API requests. */
class Session {
    private cookies = new Map<string, string>();

    constructor(private readonly label: string) {}

    private header(): string {
        return Array.from(this.cookies, ([name, value]) => `${name}=${value}`).join('; ');
    }

    private remember(response: Response) {
        for (const line of response.headers.getSetCookie()) {
            const pair = line.split(';')[0];
            const at = pair.indexOf('=');
            if (at > 0) {
                this.cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
            }
        }
    }

    /** Follows the redirects of the login link by hand, because every step may set a cookie. */
    async login(user: string | null) {
        const args = ['exec', CONTAINER, 'plesk', 'bin', 'admin', '--get-login-link'];
        if (user) {
            args.push('-user', user);
        }
        args.push('-relative-url');
        let url = `${BASE_URL}${execFileSync('docker', args, { encoding: 'utf-8' }).trim()}`;
        for (let step = 0; step < 10; step++) {
            const response = await fetch(url, { redirect: 'manual', headers: { Cookie: this.header() } });
            this.remember(response);
            const next = response.headers.get('location');
            if (response.status < 300 || response.status >= 400 || !next) {
                return;
            }
            url = new URL(next, url).toString();
        }
        throw new Error(`${this.label}: the login link redirects without an end`);
    }

    /** The "data" of an API answer; an error answer stops the refresh. */
    async get(path: string): Promise<Json> {
        const response = await fetch(`${API}/${path}`, {
            headers: { Cookie: this.header(), 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
        });
        const text = await response.text();
        let answer: Json;
        try {
            answer = JSON.parse(text) as Json;
        } catch (_error) {
            throw new Error(`${this.label}: api/${path} did not answer JSON (HTTP ${response.status}): ${text.slice(0, 200)}`);
        }
        if (answer.status !== 'success') {
            throw new Error(`${this.label}: api/${path} answered ${text.slice(0, 300)}`);
        }
        return answer.data as Json;
    }
}

type Row = { domainId: number, domain: string, configured: boolean, state: string };

/** The lists of a capture that hold one row per domain (the second one only for the administrator). */
const LISTS = ['overview', 'overviewPoll'];

const rowsOf = (data: Json, list: string): Row[] | null => {
    const part = data[list];
    return isObject(part) && Array.isArray(part.apps) ? part.apps as Row[] : null;
};
const keysOf = (value: unknown): string => (isObject(value) ? Object.keys(value).sort().join(' ') : '');
const pageOf = (data: Json, key: string): Json | null => {
    const apps = isObject(data.apps) ? data.apps : {};
    const set = apps[key];
    return isObject(set) && isObject(set.app) ? set.app : null;
};

/** What a refresh without a domain without an application says, with the way out. */
const howToCapture = (reason: string): string => [
    `the panel lists no domain without an application, and ${reason}.`,
    'The tests need the answers of one (apps.notSetUp and its row of api/overview). Create a subdomain for this refresh and remove it afterwards:',
    `  docker exec ${CONTAINER} plesk bin subdomain --create fresh -domain ${DOMAIN} -www-root /fresh.${DOMAIN}`,
    '  bun scripts/refresh-fixtures.ts',
    `  docker exec ${CONTAINER} plesk bin subdomain --remove fresh -domain ${DOMAIN}`,
].join('\n');

/**
 * A fresh capture with the domain without an application of the previous one, when the fresh one
 * has none: the page answer (apps.notSetUp) together with its row in every list, at the place it
 * had. Returns {data, carried}; `fresh` is not changed. Throws, with the way out, when the
 * previous capture cannot be carried over as a whole or would no longer match the API.
 */
export const carryNotSetUp = (fresh: Json, previous: Json | null): { data: Json, carried: string | null } => {
    if (pageOf(fresh, 'notSetUp')) {
        return { data: fresh, carried: null };
    }
    const kept = previous ? pageOf(previous, 'notSetUp') : null;
    const domain = kept && isObject(kept.domain) ? kept.domain : null;
    if (!previous || !kept || !domain || typeof domain.name !== 'string') {
        throw new Error(howToCapture('there is no earlier capture of one to keep'));
    }
    const reference = pageOf(fresh, DEMO[0].key);
    if (reference && keysOf(reference) !== keysOf(kept)) {
        throw new Error(howToCapture('the answer of api/app has other fields than the earlier capture of one'));
    }
    const data = JSON.parse(JSON.stringify(fresh)) as Json;
    for (const list of LISTS) {
        const rows = rowsOf(data, list);
        if (!rows) {
            continue;
        }
        const before = rowsOf(previous, list) || [];
        const at = before.findIndex(row => row.domain === domain.name && !row.configured);
        if (at === -1) {
            throw new Error(howToCapture(`the earlier capture has no row for ${domain.name} in ${list}.apps`));
        }
        const row = before[at];
        if (rows.some(item => item.domainId === row.domainId || item.domain === row.domain)) {
            throw new Error(howToCapture(`the earlier capture of one (${row.domain}, id ${row.domainId}) collides with a domain the panel has now`));
        }
        if (rows.length > 0 && keysOf(rows[0]) !== keysOf(row)) {
            throw new Error(howToCapture(`the rows of api/overview have other fields than the earlier capture of one (${list}.apps)`));
        }
        rows.splice(Math.min(at, rows.length), 0, JSON.parse(JSON.stringify(row)) as Row);
    }
    (data.apps as Json).notSetUp = JSON.parse(JSON.stringify((previous.apps as Json).notSetUp));
    return { data, carried: domain.name };
};

/**
 * What is wrong with a capture, as sentences ([] when it can be written): every list has one row
 * per domain, the three demo applications are listed in their states, and exactly one domain
 * without an application is listed, the one whose page answer the capture holds. The tests of
 * the pure models rely on these facts (tests/frontend/fixtures.test.js names them again).
 */
export const checkCapture = (data: Json): string[] => {
    const problems: string[] = [];
    if (!rowsOf(data, 'overview')) {
        return ['overview.apps is missing'];
    }
    const unset = pageOf(data, 'notSetUp');
    const unsetDomain = unset && isObject(unset.domain) ? unset.domain : null;
    if (!unset || !unsetDomain) {
        problems.push('apps.notSetUp (the page answer of a domain without an application) is missing');
    } else if (unset.configured !== false) {
        problems.push('apps.notSetUp is the answer of a domain that has an application');
    }
    for (const list of LISTS) {
        const rows = rowsOf(data, list);
        if (!rows) {
            continue;
        }
        const ids = rows.map(row => row.domainId);
        const names = rows.map(row => row.domain);
        if (new Set(ids).size !== ids.length || new Set(names).size !== names.length) {
            problems.push(`${list}.apps lists a domain twice`);
        }
        for (const demo of DEMO) {
            const page = pageOf(data, demo.key);
            const name = page && isObject(page.domain) ? page.domain.name : null;
            const row = rows.find(item => item.domain === name);
            if (!page || !row || !row.configured || row.state !== demo.state) {
                problems.push(`${list}.apps has no row in the state "${demo.state}" for apps.${demo.key} (${name || demo.name})`);
            }
        }
        const open = rows.filter(row => !row.configured);
        if (open.length !== 1) {
            problems.push(`${list}.apps lists ${open.length} domains without an application; the tests rely on exactly one`);
        } else if (unsetDomain && (open[0].domain !== unsetDomain.name || open[0].domainId !== unsetDomain.id)) {
            problems.push(`${list}.apps lists ${open[0].domain} as the domain without an application, apps.notSetUp is ${String(unsetDomain.name)}`);
        }
    }
    return problems;
};

/** The answers of one application: the page, its status and the three feature requests. */
const captureApp = async (session: Session, id: number, withIsolation: boolean): Promise<Json> => {
    const app: Json = {
        app: await session.get(`app?site_id=${id}`),
        status: await session.get(`app/status?site_id=${id}`),
        operations: await session.get(`app/operations?site_id=${id}`),
        schedules: await session.get(`app/schedules?site_id=${id}`),
    };
    if (withIsolation) {
        app.isolation = await session.get(`app/isolation?site_id=${id}`);
    }
    return app;
};

const capture = async (label: string, user: string | null): Promise<Json> => {
    const session = new Session(label);
    await session.login(user);
    const context = await session.get('context');
    const overview = await session.get('overview');
    const rows = (overview.apps || []) as Row[];
    const apps: Json = {};
    for (const demo of DEMO) {
        const row = rows.find(item => item.domain === demo.name);
        if (!row || !row.configured || row.state !== demo.state) {
            throw new Error(`${label}: ${demo.name} must be an application in the state "${demo.state}" `
                + `(found: ${row ? `${row.configured ? row.state : 'not set up'}` : 'no such domain'}). Seed the demo data first.`);
        }
        apps[demo.key] = await captureApp(session, row.domainId, true);
    }
    // A domain without an application: only the page answer exists for it.
    const unset = rows.find(item => !item.configured);
    if (unset) {
        apps.notSetUp = { app: await session.get(`app?site_id=${unset.domainId}`) };
    }
    const result: Json = { context, overview, apps };
    if (context.isAdmin === true) {
        // What the Server page and the home shortcuts of an administrator read.
        result.overviewPoll = await session.get('overview?server=0');
        result.serverOnly = await session.get('overview?server_only=1');
        result.toolchains = await session.get('toolchains?available=0');
        result.settings = await session.get('settings');
        result.update = await session.get('update');
        result.metrics = await session.get('metrics?range=1h&summary_only=1');
    }
    return result;
};

/** The capture of the last refresh (null: no file, or one that cannot be read). */
const previousOf = (path: string): Json | null => {
    if (!existsSync(path)) {
        return null;
    }
    try {
        const data = JSON.parse(readFileSync(path, 'utf-8')) as unknown;
        return isObject(data) ? data : null;
    } catch (_error) {
        return null;
    }
};

/** A capture as it will be written: completed from the last refresh where needed, and checked. */
const prepare = (name: string, about: string, fresh: Json): { path: string, text: string, carried: string | null } => {
    const path = join(FIXTURES, name);
    let result;
    try {
        result = carryNotSetUp(fresh, previousOf(path));
    } catch (error) {
        throw new Error(`${name}: ${(error as Error).message}`);
    }
    const problems = checkCapture(result.data);
    if (problems.length) {
        throw new Error(`${name}: the capture would break the tests:\n${problems.map(line => `  - ${line}`).join('\n')}`);
    }
    return { path, text: `${JSON.stringify({ about, ...result.data }, null, 2)}\n`, carried: result.carried };
};

const main = async () => {
    const note = 'Captured by scripts/refresh-fixtures.ts from the demo data of the Plesk test container; do not edit by hand. '
        + 'apps.running, apps.stopped and apps.failed are the three demo applications; apps.notSetUp and its row of the list are a domain '
        + 'without an application, carried over from the last refresh when the panel listed none. Volatile values (times, PIDs, memory) '
        + 'change with every refresh and are never asserted.';
    const admin = await capture('administrator', null);
    const customer = await capture(`customer ${CUSTOMER}`, CUSTOMER);
    // Both files are prepared and checked before the first one is written: both, or neither.
    const files = [
        prepare('demo-admin.json', `The API answers an administrator gets. ${note}`, admin),
        prepare('demo-customer.json', `The API answers the customer ${CUSTOMER} gets. ${note}`, customer),
    ];
    for (const item of files) {
        mkdirSync(dirname(item.path), { recursive: true });
        writeFileSync(item.path, item.text, 'utf-8');
        console.log(`wrote ${item.path}${item.carried ? ` (the panel lists no domain without an application: ${item.carried} and its row were carried over from the last refresh)` : ''}`);
    }
};

// Run as a script; imported (tests/frontend/refreshFixtures.test.js), it only offers its functions.
if (import.meta.main) {
    main().catch(error => {
        console.error(String(error && error.message ? error.message : error));
        process.exit(1);
    });
}
