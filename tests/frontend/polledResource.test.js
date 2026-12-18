// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseSync } from '@babel/core';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { sdkMock } from './sdk-mock';
import * as intervals from '../../src/frontend/lib/intervals';
import { DEPLOY_POLL_MS } from '../../src/frontend/lib/bulk';
import { POLL_MS, POLL_SLOW_MS, POLL_SLOW_ROWS } from '../../src/frontend/lib/overview';

mock.module('@plesk/plesk-ext-sdk', () => sdkMock());
const { POLL_BUSY_MS, POLL_GRACE_MS, POLL_IDLE_MS } = await import('../../src/frontend/lib/hooks');
const { usePolledResource } = await import('../../src/frontend/lib/usePolledResource');

// A resource that is loaded and then polled (docs/UI-REDESIGN.md sections 8.1 and 8.8): the
// first load and a requested reload show, a poll does not; a hidden tab pauses; requests never
// overlap; data on screen survives a failed refresh.
const original = { window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT };
const TICK = 25;
let dom;
let root;
let hidden;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
});

const wait = ms => act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
});
const setHidden = async value => {
    hidden = value;
    await act(async () => document.dispatchEvent(new window.Event('visibilitychange')));
};

let resource;
let renders;
const Probe = ({ load, id = 1, options }) => {
    resource = usePolledResource(load, [id], options);
    renders.push(`${resource.isLoading ? 'L' : '-'}${resource.isRefreshing ? 'R' : '-'}`);
    return createElement('output', null, String(resource.data));
};
const render = async props => {
    await act(async () => root.render(createElement(Probe, props)));
};
/** A loader whose requests the test answers one by one: calls[n].resolve(value) / .reject(error). */
const manual = () => {
    const calls = [];
    const load = () => new Promise((resolve, reject) => calls.push({ resolve, reject }));
    return { calls, load };
};
const settle = () => wait(0);

beforeEach(() => {
    renders = [];
    resource = null;
});

test('every polling interval comes from one file', () => {
    expect(intervals).toEqual({
        POLL_GRACE_MS: 120000, POLL_IDLE_MS: 6000, POLL_BUSY_MS: 2000,
        HOME_POLL_MS: 15000, HOME_POLL_SLOW_MS: 30000, HOME_SLOW_ROWS: 200, HOME_SERVER_MS: 300000, HOME_HOLD_CHECK_MS: 500, SEARCH_DELAY_MS: 250,
        OPERATIONS_POLL_MS: 15000, OPERATIONS_POLL_DEPLOY_MS: 6000,
        SCHEDULES_POLL_MS: 30000, SCHEDULES_POLL_RUNNING_MS: 3000,
        METRICS_POLL_MS: 15000, METRICS_POLL_SLOW_MS: 60000,
        BULK_DEPLOY_POLL_MS: 5000,
        ADMIN_JOB_POLL_MS: 15000,
    });
    // The names that existed before are the same values.
    expect([POLL_GRACE_MS, POLL_IDLE_MS, POLL_BUSY_MS]).toEqual([intervals.POLL_GRACE_MS, intervals.POLL_IDLE_MS, intervals.POLL_BUSY_MS]);
    expect([POLL_MS, POLL_SLOW_MS, POLL_SLOW_ROWS, DEPLOY_POLL_MS]).toEqual([15000, 30000, 200, 5000]);
});

test('no page writes a polling interval as a number: it takes a name of lib/intervals.js', () => {
    const FRONTEND = join(import.meta.dir, '..', '..', 'src', 'frontend');
    const sources = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);
        return entry.isDirectory() ? sources(path) : (entry.name.endsWith('.js') ? [path] : []);
    });
    const hasNumber = node => {
        if (!node || typeof node.type !== 'string') {
            return false;
        }
        if (node.type === 'NumericLiteral') {
            return true;
        }
        return Object.keys(node).some(key => (Array.isArray(node[key]) ? node[key].some(hasNumber)
            : (node[key] && typeof node[key].type === 'string' && hasNumber(node[key]))));
    };
    const walk = (node, visit) => {
        if (!node || typeof node.type !== 'string') {
            return;
        }
        visit(node);
        Object.keys(node).forEach(key => (Array.isArray(node[key]) ? node[key].forEach(child => walk(child, visit))
            : (node[key] && typeof node[key].type === 'string' ? walk(node[key], visit) : null)));
    };
    const found = [];
    const seen = [];
    sources(FRONTEND).filter(path => !path.endsWith(join('lib', 'intervals.js'))).forEach(path => {
        const ast = parseSync(readFileSync(path, 'utf8'), { babelrc: false, configFile: false, sourceType: 'module', parserOpts: { plugins: ['jsx'] } });
        walk(ast.program, node => {
            if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier') {
                return;
            }
            const name = node.callee.name;
            let interval = null;
            if (name === 'usePolling' || name === 'setInterval') {
                interval = node.arguments[1];
            } else if (name === 'usePolledResource' && node.arguments[2] && node.arguments[2].type === 'ObjectExpression') {
                const property = node.arguments[2].properties.find(item => item.key && item.key.name === 'interval');
                interval = property ? property.value : null;
            }
            if (interval) {
                const where = `${relative(FRONTEND, path).replace(/\\/g, '/')}:${node.loc.start.line} ${name}`;
                seen.push(where);
                if (hasNumber(interval)) {
                    found.push(where);
                }
            }
        });
    });
    // The scan sees the pages that poll.
    expect(seen.length).toBeGreaterThan(6);
    expect(found).toEqual([]);
});

test('the first load shows, a poll does not, and a reload somebody asked for shows as a refresh', async () => {
    const { calls, load } = manual();
    await render({ load, options: { interval: TICK } });
    expect([resource.isLoading, resource.isRefreshing, resource.data, resource.updatedAt]).toEqual([true, false, null, null]);
    await act(async () => calls[0].resolve('one'));
    expect([resource.isLoading, resource.isRefreshing, resource.data, resource.error]).toEqual([false, false, 'one', null]);
    expect(Date.parse(resource.updatedAt)).toBeGreaterThan(0);
    const loaded = resource.updatedAt;

    // The polls: new data, a newer time, and neither flag in any render in between.
    renders = [];
    await wait(TICK * 2);
    expect(calls.length).toBeGreaterThan(1);
    await act(async () => calls[1].resolve('two'));
    await settle();
    expect(resource.data).toBe('two');
    expect(Date.parse(resource.updatedAt)).toBeGreaterThanOrEqual(Date.parse(loaded));
    expect(renders.every(flags => flags === '--')).toBe(true);

    // "Refresh": the data stays on screen while it runs.
    renders = [];
    let reloaded;
    await act(async () => {
        reloaded = resource.reload();
    });
    expect([resource.isLoading, resource.isRefreshing, resource.data]).toEqual([false, true, 'two']);
    await act(async () => calls[calls.length - 1].resolve('three'));
    expect(await reloaded).toBe('three');
    expect([resource.isRefreshing, resource.data]).toEqual([false, 'three']);
    expect(renders).toContain('-R');

    // After an action: loaded again without a sign.
    renders = [];
    await act(async () => {
        resource.refresh();
    });
    await act(async () => calls[calls.length - 1].resolve('four'));
    expect(resource.data).toBe('four');
    expect(renders.every(flags => flags === '--')).toBe(true);
});

test('a slow request is never joined by a second one', async () => {
    const { calls, load } = manual();
    await render({ load, options: { interval: TICK } });
    await act(async () => calls[0].resolve('one'));
    await wait(TICK * 2);
    expect(calls).toHaveLength(2);
    // The poll is still in flight: many intervals later there is still one request.
    await wait(TICK * 6);
    expect(calls).toHaveLength(2);
    await act(async () => calls[1].resolve('two'));
    await wait(TICK * 2);
    expect(calls).toHaveLength(3);
    // A reload supersedes it: the answer of the older request is ignored when it arrives later.
    await act(async () => {
        resource.reload();
    });
    expect(calls).toHaveLength(4);
    await act(async () => calls[3].resolve('newest'));
    await act(async () => calls[2].resolve('late poll'));
    expect(resource.data).toBe('newest');
});

test('a failed refresh keeps the data on screen and says so; the next good answer clears the error', async () => {
    const { calls, load } = manual();
    await render({ load, options: { interval: TICK } });
    await act(async () => calls[0].resolve({ state: 'running' }));
    const loaded = resource.updatedAt;
    await wait(TICK * 2);
    await act(async () => calls[1].reject(new Error('The helper did not answer.')));
    await settle();
    expect(resource.data).toEqual({ state: 'running' });
    expect(resource.error.message).toBe('The helper did not answer.');
    expect([resource.isLoading, resource.isRefreshing, resource.updatedAt]).toEqual([false, false, loaded]);
    await wait(TICK * 2);
    await act(async () => calls[2].resolve({ state: 'stopped' }));
    await settle();
    expect([resource.data, resource.error]).toEqual([{ state: 'stopped' }, null]);

    // A first load that fails has nothing to keep: an error, no data, and no polling of an empty page.
    const failing = manual();
    await render({ load: failing.load, id: 2, options: { interval: TICK } });
    expect(resource.isLoading).toBe(true);
    await act(async () => failing.calls[0].reject(new Error('Access denied.')));
    expect([resource.data, resource.error.message, resource.isLoading]).toEqual([null, 'Access denied.', false]);
    await wait(TICK * 4);
    expect(failing.calls).toHaveLength(1);
    // "Retry" loads again; it is a first load, not a refresh.
    await act(async () => {
        resource.reload();
    });
    expect([resource.isLoading, resource.isRefreshing]).toEqual([true, false]);
    await act(async () => failing.calls[1].resolve('there'));
    expect([resource.data, resource.error]).toEqual(['there', null]);
});

test('a hidden browser tab pauses the polling, except shortly after a user action; coming back polls at once', async () => {
    const { calls, load } = manual();
    const answer = async value => {
        await act(async () => calls[calls.length - 1].resolve(value));
    };
    await render({ load, options: { interval: TICK } });
    await answer(1);
    await setHidden(true);
    await wait(TICK * 5);
    expect(calls).toHaveLength(1);
    // Visible again: no waiting for the next interval.
    await setHidden(false);
    expect(calls).toHaveLength(2);
    await answer(2);
    // A user action keeps it going for a while although the tab is hidden (a build that was just started).
    await setHidden(true);
    await act(async () => resource.poke());
    await wait(TICK * 3);
    expect(calls.length).toBeGreaterThan(2);
    await answer(3);
});

test('a consumer that is not on screen loads nothing; a new resource starts empty', async () => {
    const closed = manual();
    await render({ load: closed.load, options: { interval: TICK, enabled: false } });
    expect([resource.isLoading, resource.data]).toEqual([false, null]);
    await wait(TICK * 3);
    expect(closed.calls).toHaveLength(0);
    expect(await resource.reload()).toBeNull();
    // It comes on screen (a drawer opens, a tab is selected): loaded, then polled.
    await render({ load: closed.load, options: { interval: TICK, enabled: true } });
    expect(resource.isLoading).toBe(true);
    await act(async () => closed.calls[0].resolve('log'));
    await wait(TICK * 2);
    expect(closed.calls.length).toBeGreaterThan(1);
    await act(async () => closed.calls[1].resolve('log 2'));
    // Off screen again: what was loaded stays, nothing more is asked.
    await render({ load: closed.load, options: { interval: TICK, enabled: false } });
    const asked = closed.calls.length;
    await wait(TICK * 4);
    expect([closed.calls.length, resource.data]).toEqual([asked, 'log 2']);

    // Polling that is switched off ("Auto-refresh") still loads once and reloads on request.
    const quiet = manual();
    await render({ load: quiet.load, id: 2, options: { interval: TICK, poll: false } });
    // Another resource: the data of the old one is not shown under the new name.
    expect([resource.data, resource.isLoading]).toEqual([null, true]);
    await act(async () => quiet.calls[0].resolve('app log'));
    await wait(TICK * 4);
    expect(quiet.calls).toHaveLength(1);
    await act(async () => {
        resource.reload();
    });
    expect(quiet.calls).toHaveLength(2);
    await act(async () => quiet.calls[1].resolve('app log 2'));
    expect(resource.data).toBe('app log 2');
});

test('an answer that arrived another way is shown at once and supersedes a request in flight', async () => {
    const { calls, load } = manual();
    await render({ load, options: { interval: TICK } });
    await act(async () => calls[0].resolve({ limit: 10 }));
    await wait(TICK * 2);
    expect(calls).toHaveLength(2);
    // The response of a save, while a poll that was sent before the save is still on its way.
    await act(async () => resource.setData({ limit: 20 }));
    expect(resource.data).toEqual({ limit: 20 });
    await act(async () => calls[1].resolve({ limit: 10 }));
    expect(resource.data).toEqual({ limit: 20 });
    await act(async () => resource.setData(previous => ({ ...previous, extra: true })));
    expect(resource.data).toEqual({ limit: 20, extra: true });
    // An answer that came after unmounting is dropped without an error.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    calls.forEach(call => call.resolve('late'));
    await settle();
});
