// Copyright 2026 Taiizor. Licensed under the MIT License.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import {
    FACTORY_LIMITS, PROFILE_FIELDS, RESOURCE_PROFILES, SERVER_CARDS, SERVER_GROUPS, buildServerCtx, buildTools, matchingProfile, profileChanges,
    resourceProfile, runtimeShortcut, runtimesReady, serverCardBody, serverCardById, serverCardState, serverCardSummary,
    serverSetup, serverShortcut,
} from '../../src/frontend/lib/serverCards';
import * as serverCardsModule from '../../src/frontend/lib/serverCards';
import * as serverProfilesModule from '../../src/frontend/lib/serverProfiles';
import * as serverRegistryModule from '../../src/frontend/lib/serverCardRegistry';
import * as serverRulesModule from '../../src/frontend/lib/serverCardRules';
import { clone, demo, merge } from './fixtures';

// The registry of the Server page (docs/UI-REDESIGN.md section 3.5), the first-run list and the
// administrator shortcuts of the home (section 3.4), against the captured answers.

const parts = (edit = {}) => merge({
    server: demo.admin.serverOnly.server, toolchains: demo.admin.toolchains, settings: demo.admin.settings, update: demo.admin.update, metrics: demo.admin.metrics,
}, edit);
const ctxOf = (edit = {}, prefs = null) => buildServerCtx({ ...parts(edit), prefs });
const brief = (id, ctx) => {
    const state = serverCardState(serverCardById(id), ctx);
    return state.reason ? [state.state, state.reason] : [state.state];
};
const summary = (id, ctx) => serverCardSummary(serverCardById(id), ctx);
/** The stored values of a policy card in the shape of api/settings: its keys, the server webhook's options. */
const storedValues = (card, ctx) => {
    const values = {};
    (card.endpoint === 'settings' ? card.fields : []).forEach(field => {
        values[field] = field === 'serverNotifications' ? ctx.settings.serverNotifications.options : ctx.settings[field];
    });
    return values;
};

test('the registry: two groups, twelve cards', () => {
    expect(SERVER_GROUPS.map(group => SERVER_CARDS.filter(card => card.group === group).map(card => card.id))).toEqual([
        ['build-tools', 'isolation-tools', 'runway', 'system', 'load'],
        ['limits', 'ports', 'plans', 'zerodowntime', 'defaults', 'webhook', 'updates'],
    ]);
    // Every policy field is a key of api/settings, and no key belongs to two cards.
    const fields = SERVER_CARDS.filter(card => card.endpoint === 'settings').reduce((list, card) => list.concat(card.fields), []);
    expect(fields.filter(field => !(field in demo.admin.settings))).toEqual([]);
    expect(new Set(fields).size).toBe(fields.length);
    // And every key of api/settings has a card.
    expect(Object.keys(demo.admin.settings).filter(key => fields.indexOf(key) === -1)).toEqual([]);
    // The catalogue (WP1.7): every card has a title as a locale key (catalogue.test.js checks that it exists).
    expect(SERVER_CARDS.filter(card => typeof card.title !== 'string' || !card.title)).toEqual([]);
    expect(serverCardById('nonsense')).toBe(null);
});

test('lib/serverCards.js is its three parts, exported as one', () => {
    const parts = { ...serverProfilesModule, ...serverRegistryModule, ...serverRulesModule };
    expect(Object.keys(parts).sort()).toEqual(Object.keys(serverCardsModule).sort());
    Object.keys(serverCardsModule).forEach(name => expect([name, parts[name] === serverCardsModule[name]]).toEqual([name, true]));
    expect(Object.keys(serverProfilesModule).length + Object.keys(serverRegistryModule).length + Object.keys(serverRulesModule).length).toBe(Object.keys(parts).length);
    expect(Object.keys(serverCardsModule)).toEqual(expect.arrayContaining(['SERVER_CARDS', 'RESOURCE_PROFILES', 'serverCardState', 'serverSetup', 'serverShortcut']));
});

test('the demo server: the state of every card', () => {
    const ctx = ctxOf();
    expect(SERVER_CARDS.map(card => [card.id, ...brief(card.id, ctx)])).toEqual([
        ['build-tools', 'on'], ['isolation-tools', 'on'], ['runway', 'on'], ['system', 'on'], ['load', 'on'],
        ['limits', 'on'], ['ports', 'on'], ['plans', 'on'], ['zerodowntime', 'on'], ['defaults', 'on'], ['webhook', 'attention', 'deliveryFailed'], ['updates', 'on'],
    ]);
    const tools = buildTools(ctx);
    expect(summary('build-tools', ctx)).toEqual([{ id: 'found', found: tools.total, total: tools.total }]);
    expect(tools.total).toBeGreaterThan(5);
    expect(summary('isolation-tools', ctx)).toEqual([{ id: 'bubblewrap', value: true }, { id: 'libseccomp', value: true }]);
    expect(summary('runway', ctx)).toEqual([{ id: 'version', value: demo.admin.update.installed, code: true }, { id: 'upToDate' }]);
    expect(summary('system', ctx)).toEqual([{ id: 'os', value: demo.admin.serverOnly.server.os, arch: demo.admin.serverOnly.server.arch }, { id: 'systemd', value: demo.admin.serverOnly.server.systemd }]);
    expect(summary('load', ctx).map(fact => [fact.id, typeof fact.value])).toEqual([['serverCpu', 'number'], ['appsCpu', 'number']]);
    expect(serverCardById('load').badge).toBe(false);
    expect(summary('ports', ctx)).toEqual([{ id: 'range', min: 20000, max: 29999 }, { id: 'ports', count: 10000 }]);
    expect(summary('plans', ctx)).toEqual([{ id: 'planPolicies', value: false }, { id: 'maxApps', value: 0 }]);
    expect(summary('zerodowntime', ctx)).toEqual([{ id: 'customers', value: false }]);
    expect(summary('defaults', ctx)).toEqual([{ id: 'features', names: ['history', 'diagnostics', 'releases', 'backup'] }]);
    expect(summary('webhook', ctx)[0]).toEqual({ id: 'format', value: 'generic' });
    expect(summary('webhook', ctx)[1]).toMatchObject({ id: 'lastDelivery', value: 'failed' });
    expect(summary('updates', ctx)).toEqual([{ id: 'checks' }, { id: 'auto', value: false }]);
});

test('the state rules of the health cards', () => {
    // Build tools: attention when something is missing, by name.
    const missing = ctxOf({ toolchains: { buildDeps: { cmake: false, git: false } } });
    expect(serverCardState(serverCardById('build-tools'), missing)).toEqual({ state: 'attention', reason: 'missing', params: { names: ['cmake', 'git'] } });
    expect(summary('build-tools', missing)[1]).toEqual({ id: 'missing', names: ['cmake', 'git'] });
    // Isolation tools: optional, so missing is "not set up"; present but unusable is an error.
    expect(brief('isolation-tools', ctxOf({ toolchains: { isolationDeps: { available: false, bubblewrap: false, libseccomp: true } } }))).toEqual(['notSetUp']);
    expect(serverCardState(serverCardById('isolation-tools'), ctxOf({ toolchains: { isolationDeps: { available: false, reason: 'user namespaces are disabled' } } })))
        .toEqual({ state: 'error', reason: 'unusable', params: { reason: 'user namespaces are disabled' } });
    // Runway: an update is available, or the last update failed.
    const available = ctxOf({ update: { available: true, latest: { version: '1.7.0', full: '1.7.0-1' } } });
    expect(serverCardState(serverCardById('runway'), available)).toEqual({ state: 'attention', reason: 'updateAvailable', params: { version: '1.7.0-1' } });
    expect(summary('runway', available)[1]).toEqual({ id: 'available', value: '1.7.0-1', code: true });
    expect(brief('runway', ctxOf({ update: { lastFailedVersion: '1.7.0-1' } }))).toEqual(['attention', 'updateFailed']);
    // System: SELinux enforcing needs a look.
    expect(brief('system', ctxOf({ server: { selinux: 'enforcing' } }))).toEqual(['attention', 'selinux']);
    expect(brief('system', ctxOf({ server: { selinux: 'permissive' } }))).toEqual(['on']);
});

test('the state rules of the policy cards', () => {
    expect(brief('defaults', ctxOf({ settings: { opsDefaults: { history: false, diagnostics: false, preflight: false, releases: false, notifications: false, backup: false } } }))).toEqual(['notSetUp']);
    expect(summary('defaults', ctxOf({ settings: { opsDefaults: { history: false, diagnostics: false, releases: false, backup: false } } }))).toEqual([]);
    expect(brief('webhook', ctxOf({ settings: { serverNotifications: { options: { notifications: false } } } }))).toEqual(['notSetUp']);
    expect(brief('webhook', ctxOf({ settings: { serverNotifications: { last: { state: 'succeeded' } } } }))).toEqual(['on']);
    const never = parts();
    never.settings.serverNotifications.last = null;
    expect(brief('webhook', buildServerCtx(never))).toEqual(['on']);
    expect(brief('updates', ctxOf({ settings: { updateCheck: false } }))).toEqual(['notSetUp']);
    expect(summary('updates', ctxOf({ settings: { updateCheck: false } }))).toEqual([]);
    expect(summary('plans', ctxOf({ settings: { planPolicies: true, maxAppsPerSubscription: 5 } }))).toEqual([{ id: 'planPolicies', value: true }, { id: 'maxApps', value: 5 }]);
});

test('while an answer loads, and when it fails', () => {
    const early = buildServerCtx({ server: demo.admin.serverOnly.server });
    expect(SERVER_CARDS.map(card => brief(card.id, early)[0])).toEqual(['loading', 'loading', 'loading', 'on', 'loading', 'loading', 'loading', 'loading', 'loading', 'loading', 'loading', 'loading']);
    expect(summary('limits', early)).toEqual([]);
    const failed = buildServerCtx({ ...parts(), settings: undefined, errors: { settings: new Error('no') } });
    expect(brief('ports', failed)).toEqual(['error', 'loadFailed']);
    expect(brief('runway', failed)).toEqual(['on']);
    expect(serverCardState(null, failed).state).toBe('error');
});

test('resource profiles: the matching one, and what choosing one changes', () => {
    expect(Object.keys(RESOURCE_PROFILES)).toEqual(['vps', 'standard', 'high']);
    Object.keys(RESOURCE_PROFILES).forEach(id => {
        expect(Object.keys(RESOURCE_PROFILES[id]).sort()).toEqual([...PROFILE_FIELDS].sort());
        expect(matchingProfile({ ...demo.admin.settings, ...RESOURCE_PROFILES[id] })).toBe(id);
        expect(profileChanges({ ...demo.admin.settings, ...RESOURCE_PROFILES[id] }, id)).toEqual([]);
    });
    // The demo server still has the factory limits: no profile.
    expect(matchingProfile(demo.admin.settings)).toBe('custom');
    expect(summary('limits', ctxOf())).toEqual([{ id: 'profile', value: 'custom' }]);
    expect(matchingProfile({ ...RESOURCE_PROFILES.standard, memoryMb: '512' })).toBe('standard');
    expect(matchingProfile(null)).toBe('custom');
    // "These values change:" before applying.
    const changes = profileChanges({ ...demo.admin.settings, ...RESOURCE_PROFILES.standard }, 'high');
    expect(changes.map(item => item.field)).toEqual(PROFILE_FIELDS);
    expect(changes[0]).toEqual({ field: 'memoryMb', from: 512, to: 2048 });
    expect(profileChanges({ ...demo.admin.settings, ...RESOURCE_PROFILES.standard, memoryMb: 2048 }, 'high').map(item => item.field)).toEqual(PROFILE_FIELDS.slice(1));
    expect(profileChanges(demo.admin.settings, 'custom')).toEqual([]);
    expect(resourceProfile('standard')).toBe(RESOURCE_PROFILES.standard);
    expect(resourceProfile('constructor')).toBe(null);
});

test('the factory limits are the server\'s defaults', () => {
    const php = readFileSync(join(import.meta.dir, '..', '..', 'src', 'plib', 'library', 'Settings.php'), 'utf-8');
    const block = php.slice(php.indexOf('private static $defaults = ['), php.indexOf('];', php.indexOf('private static $defaults = [')));
    PROFILE_FIELDS.forEach(field => {
        const match = new RegExp(`'${field}' => (\\d+),`).exec(block);
        expect([field, match ? Number(match[1]) : null]).toEqual([field, FACTORY_LIMITS[field]]);
    });
});

test('the body of a policy card: only the keys that changed', () => {
    const ctx = ctxOf();
    const limits = serverCardById('limits');
    const before = storedValues(limits, ctx);
    expect(Object.keys(before)).toEqual(PROFILE_FIELDS);
    expect(serverCardBody(limits, before, before)).toBe(null);
    expect(serverCardBody(limits, before, { ...before, memoryMb: 512, tasks: 64 })).toEqual({ memoryMb: 512, tasks: 64 });
    // The operations defaults and the server-wide webhook as partial objects.
    const defaults = serverCardById('defaults');
    const ops = storedValues(defaults, ctx);
    expect(serverCardBody(defaults, ops, { opsDefaults: { ...ops.opsDefaults, backup: false, history_limit: 50 } })).toEqual({ opsDefaults: { backup: false, history_limit: 50 } });
    expect(serverCardBody(defaults, ops, clone(ops))).toBe(null);
    const hook = serverCardById('webhook');
    const stored = storedValues(hook, ctx);
    expect(stored.serverNotifications.notification_url).toBe('https://localhost/runway-demo-server-hook');
    expect(serverCardBody(hook, stored, { serverNotifications: { ...stored.serverNotifications, notification_events: ['disk_low'] } }))
        .toEqual({ serverNotifications: { notification_events: ['disk_low'] } });
    // A form holds a number field as the text of its input: the same number is no change, and a
    // changed one is sent as a number.
    const typed = {};
    PROFILE_FIELDS.forEach(key => {
        typed[key] = String(before[key]);
    });
    expect(before.memoryMb).toBe(0);
    expect(serverCardBody(limits, before, typed)).toBe(null);
    expect(serverCardBody(limits, before, { ...typed, memoryMb: ' 0 ', tasks: '064' })).toEqual({ tasks: 64 });
    expect(serverCardBody(limits, before, { ...typed, memoryMb: '512' })).toEqual({ memoryMb: 512 });
    expect(serverCardBody(limits, typed, { ...before, cpuPercent: 50 })).toEqual({ cpuPercent: 50 });
    // What is not a whole number is sent as typed: the server says what is wrong with it.
    expect(serverCardBody(limits, before, { ...typed, memoryMb: '', cpuPercent: '1.5', tasks: '-1' })).toEqual({ memoryMb: '', cpuPercent: '1.5', tasks: '-1' });
    const ports = serverCardById('ports');
    const range = storedValues(ports, ctx);
    expect(serverCardBody(ports, range, { portMin: String(range.portMin), portMax: String(range.portMax) })).toBe(null);
    expect(serverCardBody(ports, range, { portMin: String(range.portMin), portMax: '30999' })).toEqual({ portMax: 30999 });
    // The numbers inside the operations defaults too; texts stay texts, also when they are digits.
    expect(serverCardBody(defaults, ops, { opsDefaults: { ...ops.opsDefaults, history_limit: String(ops.opsDefaults.history_limit), min_free_mb: String(ops.opsDefaults.min_free_mb) } })).toBe(null);
    expect(serverCardBody(defaults, ops, { opsDefaults: { ...ops.opsDefaults, release_limit: '7' } })).toEqual({ opsDefaults: { release_limit: 7 } });
    expect(serverCardBody(hook, stored, { serverNotifications: { ...stored.serverNotifications, notification_secret: '12345678901234567890' } }))
        .toEqual({ serverNotifications: { notification_secret: '12345678901234567890' } });
    // Every number field of the settings answer is known as one (a new one would be compared as text).
    const numeric = Object.keys(demo.admin.settings).filter(key => typeof demo.admin.settings[key] === 'number').sort();
    const fields = SERVER_CARDS.filter(card => card.endpoint === 'settings').reduce((list, card) => list.concat(card.fields), []);
    numeric.filter(key => fields.indexOf(key) !== -1).forEach(key => {
        const card = SERVER_CARDS.filter(item => item.fields.indexOf(key) !== -1)[0];
        const values = storedValues(card, ctx);
        expect([key, serverCardBody(card, values, { ...values, [key]: String(values[key]) })]).toEqual([key, null]);
    });
    const opsNumbers = Object.keys(ops.opsDefaults).filter(key => typeof ops.opsDefaults[key] === 'number');
    expect(opsNumbers.length).toBeGreaterThan(0);
    opsNumbers.forEach(key => {
        expect([key, serverCardBody(defaults, ops, { opsDefaults: { ...ops.opsDefaults, [key]: String(ops.opsDefaults[key]) } })]).toEqual([key, null]);
    });
    // A health card has nothing to save through api/settings.
    expect(serverCardBody(serverCardById('runway'), {}, { anything: 1 })).toBe(null);
});

test('runtimes ready, and the "Install a runtime" shortcut', () => {
    // Go (managed) and PHP (detected) have a version; a prebuilt binary needs none and is not counted.
    expect(runtimesReady(demo.admin.toolchains)).toBe(2);
    expect(runtimeShortcut(ctxOf())).toEqual({ ready: 2, intent: 'success' });
    const none = clone(demo.admin.toolchains);
    Object.keys(none.runtimes).forEach(key => {
        none.runtimes[key].installed = [];
    });
    // A warning while no toolchain is installed.
    expect(runtimeShortcut(buildServerCtx({ toolchains: none }))).toEqual({ ready: 0, intent: 'warning' });
    expect(runtimeShortcut(buildServerCtx())).toEqual({ ready: null, intent: 'inactive' });
    expect(runtimesReady(null)).toBe(null);
});

test('the first-run "Server setup" list', () => {
    // The demo server: tools and a runtime are there, the limits are the factory ones, nobody clicked "Got it".
    const setup = serverSetup(ctxOf());
    expect(setup.items).toEqual([{ id: 'buildTools', done: true }, { id: 'runtime', done: true }, { id: 'profile', done: false }, { id: 'customers', done: false }]);
    expect(setup).toMatchObject({ done: 2, total: 4, complete: false, show: true });
    // A fresh server.
    const none = clone(demo.admin.toolchains);
    Object.keys(none.runtimes).forEach(key => {
        none.runtimes[key].installed = [];
    });
    none.buildDeps.git = false;
    const fresh = serverSetup(buildServerCtx({ ...parts(), toolchains: none }));
    expect(fresh.items.map(item => item.done)).toEqual([false, false, false, false]);
    expect(fresh).toMatchObject({ done: 0, total: 4, show: true });
    // A profile was chosen, or the limits were saved as something else.
    expect(serverSetup(ctxOf({ settings: RESOURCE_PROFILES.vps })).items[2].done).toBe(true);
    expect(serverSetup(ctxOf({ settings: { memoryMb: 300 } })).items[2].done).toBe(true);
    // "Got it" dismisses the list (the account preference); "View options" brings it back.
    const dismissed = serverSetup(ctxOf({}, { serverSetup: 'dismissed' }));
    expect(dismissed.items.map(item => item.done)).toEqual([true, true, true, true]);
    expect(dismissed).toMatchObject({ complete: true, show: false });
    expect(serverSetup(ctxOf({}, { serverSetup: 'open' })).show).toBe(true);
    // Dismissed, but a tool went missing: the list stays away; the Server shortcut reports it.
    const broken = ctxOf({ toolchains: { buildDeps: { git: false } } }, { serverSetup: 'dismissed' });
    expect(serverSetup(broken)).toMatchObject({ complete: false, show: false });
    // While the answers load nothing is claimed.
    expect(serverSetup(buildServerCtx()).items.map(item => item.done)).toEqual([null, null, null, false]);
});

test('the "Server" shortcut of the home', () => {
    const dismissed = { serverSetup: 'dismissed' };
    const version = demo.admin.update.installed;
    // While the first-run list is open: "Server setup: 2 of 4".
    expect(serverShortcut(ctxOf())).toEqual({ state: 'setup', intent: 'info', issue: null, params: { version }, setup: { done: 2, total: 4 } });
    // "Server is OK" with the Runway version.
    expect(serverShortcut(ctxOf({}, dismissed))).toEqual({ state: 'ok', intent: 'success', issue: null, params: { version }, setup: null });
    // Or the first open issue: missing build tools, update available, SELinux enforcing, update failed.
    const all = { toolchains: { buildDeps: { git: false } }, update: { available: true, latest: { full: '1.7.0-1' }, lastFailedVersion: '1.6.5-1' }, server: { selinux: 'enforcing' } };
    expect(serverShortcut(ctxOf(all, dismissed))).toMatchObject({ state: 'issue', intent: 'warning', issue: 'buildToolsMissing', params: { names: ['git'] } });
    expect(serverShortcut(ctxOf({ ...all, toolchains: {} }, dismissed))).toMatchObject({ state: 'issue', intent: 'info', issue: 'updateAvailable', params: { version: '1.7.0-1' } });
    expect(serverShortcut(ctxOf({ server: all.server, update: { lastFailedVersion: '1.6.5-1' } }, dismissed))).toMatchObject({ state: 'issue', intent: 'warning', issue: 'selinux' });
    expect(serverShortcut(ctxOf({ update: { lastFailedVersion: '1.6.5-1' } }, dismissed))).toMatchObject({ state: 'issue', intent: 'danger', issue: 'updateFailed', params: { version: '1.6.5-1' } });
    expect(serverShortcut(buildServerCtx())).toEqual({ state: 'loading', intent: 'inactive', issue: null, params: {}, setup: null });
});

test('the "Server" shortcut with the first-run list open: an update, SELinux or a failed update is the state, the count stays (review of WP2.3)', () => {
    const count = { done: 2, total: 4 };
    // Every administrator starts with the list open: an available update is not hidden behind it.
    expect(serverShortcut(ctxOf({ update: { available: true, latest: { full: '1.7.0-1' } } })))
        .toEqual({ state: 'issue', intent: 'info', issue: 'updateAvailable', params: { version: '1.7.0-1' }, setup: count });
    expect(serverShortcut(ctxOf({ update: { lastFailedVersion: '1.7.0-1' } })))
        .toEqual({ state: 'issue', intent: 'danger', issue: 'updateFailed', params: { version: '1.7.0-1' }, setup: count });
    expect(serverShortcut(ctxOf({ server: { selinux: 'enforcing' } })))
        .toMatchObject({ state: 'issue', intent: 'warning', issue: 'selinux', setup: count });
    // The same order as without the list.
    expect(serverShortcut(ctxOf({ server: { selinux: 'enforcing' }, update: { available: true, latest: { full: '1.7.0-1' }, lastFailedVersion: '1.6.5-1' } })))
        .toMatchObject({ issue: 'updateAvailable', setup: count });
    // Missing build tools are the list's first item: the list says so ("Server setup: 1 of 4").
    expect(serverShortcut(ctxOf({ toolchains: { buildDeps: { git: false } } })))
        .toEqual({ state: 'setup', intent: 'info', issue: null, params: { version: demo.admin.update.installed }, setup: { done: 1, total: 4 } });
    // ... unless something else needs the administrator: then that, with the count.
    expect(serverShortcut(ctxOf({ toolchains: { buildDeps: { git: false } }, update: { available: true, latest: { full: '1.7.0-1' } } })))
        .toMatchObject({ state: 'issue', issue: 'updateAvailable', setup: { done: 1, total: 4 } });
    // Dismissed: no count.
    expect(serverShortcut(ctxOf({ update: { available: true, latest: { full: '1.7.0-1' } } }, { serverSetup: 'dismissed' })).setup).toBe(null);
});

// --- the faces of the Server page (server/faces.js, WP2.3) ------------------------------------------

const { serverFace, cardValueItems } = await import('../../src/frontend/server/faces');
const { SERVER_REASON_TEXT } = await import('../../src/frontend/server/texts');
const { CONSUMER_REASONS } = await import('../../src/frontend/lib/catalogue');
const face = (id, ctx) => serverFace(serverCardById(id), ctx);

test('the Server page names every reason of the server rules that the catalogue leaves to it', () => {
    expect(Object.keys(SERVER_REASON_TEXT).sort()).toEqual(CONSUMER_REASONS.serverCards.slice().sort());
});

test('the health cards name their state with their main fact and offer what fixes it', () => {
    const ctx = ctxOf();
    expect(face('build-tools', ctx)).toMatchObject({ badge: { intent: 'success', key: 'Server.found', params: { found: '13', total: '13' } }, lines: [], action: { id: 'view' } });
    const missing = ctxOf({ toolchains: { buildDeps: { git: false, cmake: false } } });
    expect(face('build-tools', missing)).toMatchObject({
        badge: { intent: 'warning', key: 'Server.missing', params: { names: ['cmake', 'git'] } },
        lines: [{ key: 'Server.found', params: { found: '11', total: '13' } }],
        action: { id: 'install-missing', label: 'Server.installMissing', primary: true },
    });
    expect(face('isolation-tools', ctx)).toMatchObject({ badge: { intent: 'success', key: 'Server.found' }, lines: [{ text: 'bubblewrap 0.13.1' }] });
    const noIsolation = ctxOf({ toolchains: { isolationDeps: { available: false, bubblewrap: false, libseccomp: true } } });
    expect(face('isolation-tools', noIsolation)).toMatchObject({ badge: { intent: 'inactive', key: 'Server.missing', params: { names: ['bubblewrap'] } }, action: { id: 'install' } });
    const unusable = ctxOf({ toolchains: { isolationDeps: { available: false, bubblewrap: true, libseccomp: true, reason: 'user namespaces are disabled' } } });
    expect(face('isolation-tools', unusable)).toMatchObject({ badge: { intent: 'danger', key: 'Server.isolation.unusable' }, action: { id: 'view' } });
    expect(face('runway', ctx)).toMatchObject({ badge: { key: 'Overview.updateCurrent' }, lines: [{ key: 'Home.server.version', params: { version: '1.6.0-1' } }, { label: 'Overview.serverUpdateCheck' }] });
    expect(face('runway', ctxOf({ update: { available: true, latest: { full: '1.7.0-1' } } })).badge).toEqual({ intent: 'info', key: 'Overview.updateFound', params: { version: '1.7.0-1' } });
    expect(face('system', ctx)).toMatchObject({ badge: null, lines: [{ text: 'Ubuntu 24.04.5 LTS, amd64' }, { text: 'systemd 255' }] });
    expect(face('system', ctxOf({ server: { selinux: 'enforcing' } })).badge).toMatchObject({ intent: 'warning', key: 'Home.server.selinux' });
    expect(face('load', ctx)).toMatchObject({ badge: null, lines: [{ key: 'Server.load.server' }, { key: 'Server.load.apps' }], action: { id: 'view' } });
    // Loading: a skeleton and no button; a part that failed: the error with Retry.
    expect(face('build-tools', buildServerCtx())).toMatchObject({ loading: true, badge: null, lines: [], action: null });
    expect(face('load', buildServerCtx({ errors: { metrics: true } }))).toMatchObject({ badge: { intent: 'danger', key: 'State.loadFailed' }, action: { id: 'retry' } });
});

test('the policy cards: the badges of the catalogue, their facts as lines, "Set up" or "Manage"', () => {
    const ctx = ctxOf();
    expect(face('limits', ctx)).toMatchObject({ badge: { intent: 'success', key: 'State.on' }, lines: [{ key: 'Server.profile.custom' }], action: { id: 'manage' } });
    expect(face('limits', ctxOf({ settings: RESOURCE_PROFILES.standard })).lines).toEqual([{ key: 'Settings.presetStandard', params: {} }]);
    // Port numbers are names: no grouping in the range; the count is an amount.
    expect(face('ports', ctx).lines).toEqual([
        { key: 'Ui.rangeBetween', params: { min: '20000', max: '29999' } },
        { key: 'Server.ports.count', params: { count: '10,000' } },
    ]);
    expect(face('plans', ctx).lines).toEqual([{ key: 'Server.plans.off', params: {} }]);
    expect(face('plans', ctxOf({ settings: { planPolicies: true, maxAppsPerSubscription: 5 } })).lines)
        .toEqual([{ key: 'Server.plans.on', params: {} }, { key: 'Server.plans.maxApps', params: { count: '5' } }]);
    expect(face('zerodowntime', ctx).lines).toEqual([{ key: 'Server.zeroDowntime.adminsOnly', params: {} }]);
    expect(face('defaults', ctx).lines).toEqual([{ key: 'Server.defaults.on', list: { names: ['Card.history.title', 'Card.preflight.title', 'Card.releases.title', 'Operations.backupTitle'] } }]);
    const none = ctxOf({ settings: { opsDefaults: { history: false, diagnostics: false, releases: false, backup: false } } });
    expect(face('defaults', none)).toMatchObject({ badge: { intent: 'inactive', key: 'State.notSetUp' }, lines: [{ key: 'Server.defaults.none' }], action: { id: 'set-up' } });
    // The demo's server webhook failed its last delivery.
    expect(face('webhook', ctx)).toMatchObject({ badge: { intent: 'warning', key: 'Server.webhook.deliveryFailed' }, lines: [{ key: 'Operations.formats.generic' }, { label: 'Operations.lastNotification' }] });
    // The helper did not answer for the webhook: its card cannot be edited.
    expect(face('webhook', ctxOf({ settings: { serverNotifications: null } }))).toMatchObject({ state: 'error', badge: { key: 'State.loadFailed' }, action: { id: 'retry' } });
    expect(face('updates', ctx).lines).toEqual([{ key: 'Server.updates.checks', params: {} }]);
    expect(face('updates', ctxOf({ settings: { updateCheck: false } }))).toMatchObject({ badge: { key: 'State.notSetUp' }, lines: [], action: { id: 'set-up' } });
    expect(face('ports', buildServerCtx({ errors: { settings: true } }))).toMatchObject({ badge: { key: 'State.loadFailed' }, lines: [], action: { id: 'retry' } });
});

test('"Show all values": every value of a policy card, the write-only secret never', () => {
    const items = cardValueItems('webhook', demo.admin.settings);
    expect(items.map(item => item.key)).toEqual(['srv_notifications', 'srv_notification_format', 'srv_notification_url', 'srv_notification_events']);
    expect(items[0].value).toEqual({ key: 'State.on', params: {} });
    expect(items[3].value).toEqual({ events: ['deploy_failed', 'health_paused', 'app_crashed', 'schedule_failed', 'disk_low'] });
    expect(cardValueItems('ports', demo.admin.settings).map(item => item.value)).toEqual([{ text: '20000' }, { text: '29999' }]);
    expect(cardValueItems('limits', demo.admin.settings).find(item => item.key === 'buildTasks').value).toEqual({ text: '4,096' });
    expect(cardValueItems('defaults', demo.admin.settings)).toHaveLength(14);
    expect(cardValueItems('defaults', demo.admin.settings).find(item => item.key === 'ops_notification_url').value).toBeNull();
    // The automatic installation needs the checks: with the checks off it is "Off", as its switch in the drawer (review of WP2.3).
    const updates = settings => cardValueItems('updates', { ...demo.admin.settings, ...settings }).map(item => [item.key, item.value.key]);
    expect(updates({ updateCheck: true, updateAuto: true })).toEqual([['updateCheck', 'State.on'], ['updateAuto', 'State.on']]);
    expect(updates({ updateCheck: false, updateAuto: true })).toEqual([['updateCheck', 'State.off'], ['updateAuto', 'State.off']]);
    expect(updates({ updateCheck: true, updateAuto: false })).toEqual([['updateCheck', 'State.on'], ['updateAuto', 'State.off']]);
});
