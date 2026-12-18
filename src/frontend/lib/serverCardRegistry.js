// Copyright 2026 Taiizor. Licensed under the MIT License.

import { k } from './keys';
import { matchingProfile, PROFILE_FIELDS } from './serverProfiles';

/**
 * The registry of the Server page's cards (docs/UI-REDESIGN.md section 3.5): one entry per card
 * with its id (also the URL value of ?card=), group, title (a locale key marked with k(): the
 * catalogue of WP1.7; the existing section titles where they name the same thing), the endpoint
 * it saves to, its fields and the pure rules of its state and summary, which read a context
 * (buildServerCtx()) and return ids. The forms are attached by the Server page (WP2.3).
 * lib/serverCards.js exports it together with the resource profiles (lib/serverProfiles.js) and
 * the rules (lib/serverCardRules.js).
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

export const SERVER_GROUPS = ['health', 'policies'];

/** The operations groups that can be on by default for new applications. */
const DEFAULT_FEATURES = ['history', 'diagnostics', 'preflight', 'releases', 'notifications', 'backup'];

/**
 * The context of the server rules. Every part is the answer of one request and may be missing
 * (`undefined`: not there yet; errors.<name>: it failed): server (the "server" block of
 * api/overview?server_only=1), toolchains (api/toolchains?available=0), settings (api/settings),
 * update (api/update), metrics (api/metrics?summary_only=1) and prefs (api/context).
 */
export const buildServerCtx = ({ server, toolchains, settings, update, metrics, prefs = null, errors = null } = {}) => ({
    server, toolchains, settings, update, metrics, prefs: isObject(prefs) ? prefs : {}, errors: isObject(errors) ? errors : {},
});

/** The build tools the server reports: {found, total, missing}. */
export const buildTools = ctx => {
    const deps = isObject(ctx.toolchains) && isObject(ctx.toolchains.buildDeps) ? ctx.toolchains.buildDeps
        : (isObject(ctx.server) && isObject(ctx.server.build_deps) ? ctx.server.build_deps : null);
    if (!deps) {
        return null;
    }
    const names = Object.keys(deps);
    const missing = names.filter(name => deps[name] === false);
    return { found: names.length - missing.length, total: names.length, missing };
};

const isolationDeps = ctx => (isObject(ctx.toolchains) && isObject(ctx.toolchains.isolationDeps) ? ctx.toolchains.isolationDeps
    : (isObject(ctx.server) && isObject(ctx.server.isolationDeps) ? ctx.server.isolationDeps : null));

/**
 * How many runtimes have a toolchain installed ("Runtimes ready: N" of the home), or null while
 * api/toolchains has not answered. A runtime that needs no toolchain (a prebuilt binary) is
 * always usable and is not counted.
 */
export const runtimesReady = toolchains => {
    if (!isObject(toolchains) || !isObject(toolchains.runtimes)) {
        return null;
    }
    return Object.keys(toolchains.runtimes).filter(key => {
        const entry = toolchains.runtimes[key];
        return isObject(entry) && entry.toolchainKind !== 'none' && Array.isArray(entry.installed) && entry.installed.length > 0;
    }).length;
};

const settingsOf = ctx => (isObject(ctx.settings) ? ctx.settings : {});
const webhook = ctx => (isObject(settingsOf(ctx).serverNotifications) ? settingsOf(ctx).serverNotifications : {});

export const SERVER_CARDS = [
    {
        id: 'build-tools',
        title: k('Overview.serverBuildDeps'),
        group: 'health',
        endpoint: 'build-deps',
        fields: [],
        needs: 'toolchains',
        state: ctx => {
            const tools = buildTools(ctx);
            return tools && tools.missing.length ? { state: 'attention', reason: 'missing', params: { names: tools.missing } } : 'on';
        },
        summary: ctx => {
            const tools = buildTools(ctx);
            if (!tools) {
                return [];
            }
            const facts = [{ id: 'found', found: tools.found, total: tools.total }];
            if (tools.missing.length) {
                facts.push({ id: 'missing', names: tools.missing });
            }
            return facts;
        },
    },
    {
        id: 'isolation-tools',
        title: k('Overview.serverIsolationDeps'),
        group: 'health',
        endpoint: 'isolation-deps',
        fields: [],
        needs: 'toolchains',
        // Isolation is optional: missing tools are "not set up", tools that are there but cannot be used are an error.
        state: ctx => {
            const deps = isolationDeps(ctx) || {};
            if (deps.available) {
                return 'on';
            }
            return deps.bubblewrap && deps.libseccomp ? { state: 'error', reason: 'unusable', params: { reason: text(deps.reason) } } : 'notSetUp';
        },
        summary: ctx => {
            const deps = isolationDeps(ctx) || {};
            return [{ id: 'bubblewrap', value: Boolean(deps.bubblewrap) }, { id: 'libseccomp', value: Boolean(deps.libseccomp) }];
        },
    },
    {
        id: 'runway',
        title: k('Overview.title'),
        group: 'health',
        endpoint: 'update',
        fields: [],
        needs: 'update',
        state: ctx => {
            const latest = isObject(ctx.update.latest) ? ctx.update.latest : {};
            if (ctx.update.lastFailedVersion) {
                return { state: 'attention', reason: 'updateFailed', params: { version: text(ctx.update.lastFailedVersion) } };
            }
            return ctx.update.available ? { state: 'attention', reason: 'updateAvailable', params: { version: text(latest.full || latest.version) } } : 'on';
        },
        summary: ctx => {
            const latest = isObject(ctx.update.latest) ? ctx.update.latest : {};
            return [
                { id: 'version', value: text(ctx.update.installed), code: true },
                ctx.update.available ? { id: 'available', value: text(latest.full || latest.version), code: true } : { id: 'upToDate' },
            ];
        },
    },
    {
        id: 'system',
        title: k('Server.system.title'),
        group: 'health',
        endpoint: null,
        fields: [],
        needs: 'server',
        state: ctx => (ctx.server.selinux === 'enforcing' ? { state: 'attention', reason: 'selinux' } : 'on'),
        summary: ctx => [
            { id: 'os', value: text(ctx.server.os), arch: text(ctx.server.arch) },
            { id: 'systemd', value: Number(ctx.server.systemd) || 0 },
        ],
    },
    {
        id: 'load',
        title: k('Server.load.title'),
        group: 'health',
        endpoint: null,
        fields: [],
        needs: 'metrics',
        // Read-only figures: no badge.
        badge: false,
        state: () => 'on',
        summary: ctx => {
            const latest = isObject(ctx.metrics.latest) ? ctx.metrics.latest : {};
            const apps = isObject(ctx.metrics.project_summary) ? ctx.metrics.project_summary : {};
            return [
                { id: 'serverCpu', value: typeof latest.cpu_percent === 'number' ? latest.cpu_percent : null },
                { id: 'appsCpu', value: typeof apps.cpu_percent === 'number' ? apps.cpu_percent : null },
            ];
        },
    },
    {
        id: 'limits',
        title: k('Card.limits.title'),
        group: 'policies',
        endpoint: 'settings',
        fields: PROFILE_FIELDS,
        needs: 'settings',
        state: () => 'on',
        summary: ctx => [{ id: 'profile', value: matchingProfile(ctx.settings) }],
    },
    {
        id: 'ports',
        title: k('Settings.sectionPorts'),
        group: 'policies',
        endpoint: 'settings',
        fields: ['portMin', 'portMax'],
        needs: 'settings',
        state: () => 'on',
        summary: ctx => {
            const min = Number(ctx.settings.portMin) || 0;
            const max = Number(ctx.settings.portMax) || 0;
            return [{ id: 'range', min, max }, { id: 'ports', count: Math.max(0, max - min + 1) }];
        },
    },
    {
        id: 'plans',
        title: k('Settings.sectionSubscriptions'),
        group: 'policies',
        endpoint: 'settings',
        fields: ['planPolicies', 'maxAppsPerSubscription'],
        needs: 'settings',
        state: () => 'on',
        summary: ctx => [
            { id: 'planPolicies', value: Boolean(ctx.settings.planPolicies) },
            { id: 'maxApps', value: Number(ctx.settings.maxAppsPerSubscription) || 0 },
        ],
    },
    {
        id: 'zerodowntime',
        title: k('Settings.sectionZeroDowntime'),
        group: 'policies',
        endpoint: 'settings',
        fields: ['zeroDowntimeCustomers', 'zeroDowntimeMaxReady', 'zeroDowntimeMaxDrain'],
        needs: 'settings',
        state: () => 'on',
        summary: ctx => [{ id: 'customers', value: Boolean(ctx.settings.zeroDowntimeCustomers) }],
    },
    {
        id: 'defaults',
        title: k('Server.defaults.title'),
        group: 'policies',
        endpoint: 'settings',
        fields: ['opsDefaults'],
        needs: 'settings',
        state: ctx => {
            const ops = isObject(ctx.settings.opsDefaults) ? ctx.settings.opsDefaults : {};
            return DEFAULT_FEATURES.some(key => Boolean(ops[key])) ? 'on' : 'notSetUp';
        },
        summary: ctx => {
            const ops = isObject(ctx.settings.opsDefaults) ? ctx.settings.opsDefaults : {};
            const on = DEFAULT_FEATURES.filter(key => Boolean(ops[key]));
            return on.length ? [{ id: 'features', names: on }] : [];
        },
    },
    {
        id: 'webhook',
        title: k('Settings.sectionServerNotifications'),
        group: 'policies',
        endpoint: 'settings',
        fields: ['serverNotifications'],
        needs: 'settings',
        state: ctx => {
            const options = isObject(webhook(ctx).options) ? webhook(ctx).options : {};
            if (!options.notifications) {
                return 'notSetUp';
            }
            const last = isObject(webhook(ctx).last) ? webhook(ctx).last : null;
            return last && last.state === 'failed' ? { state: 'attention', reason: 'deliveryFailed' } : 'on';
        },
        summary: ctx => {
            const options = isObject(webhook(ctx).options) ? webhook(ctx).options : {};
            if (!options.notifications) {
                return [];
            }
            const facts = [{ id: 'format', value: text(options.notification_format || 'generic') }];
            const last = isObject(webhook(ctx).last) ? webhook(ctx).last : null;
            if (last) {
                facts.push({ id: 'lastDelivery', value: last.state === 'succeeded' ? 'succeeded' : 'failed', time: last.time || null });
            }
            return facts;
        },
    },
    {
        id: 'updates',
        title: k('Settings.sectionUpdates'),
        group: 'policies',
        endpoint: 'settings',
        fields: ['updateCheck', 'updateAuto'],
        needs: 'settings',
        state: ctx => (ctx.settings.updateCheck ? 'on' : 'notSetUp'),
        summary: ctx => (ctx.settings.updateCheck ? [{ id: 'checks' }, { id: 'auto', value: Boolean(ctx.settings.updateAuto) }] : []),
    },
];

export const serverCardById = id => SERVER_CARDS.filter(card => card.id === id)[0] || null;
