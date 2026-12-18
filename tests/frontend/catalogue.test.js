// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { localeStrings, ROOT } from '../../scripts/ui-checks';
import { CARD_ACTIONS, CARD_BADGES, CARD_FACTS, CARD_REASONS, CONSUMER_REASONS, cardFace } from '../../src/frontend/lib/catalogue';
import { CARDS, buildCtx, cardAction, cardById, cardState } from '../../src/frontend/lib/cards';
import { SERVER_CARDS } from '../../src/frontend/lib/serverCards';
import { TASKS } from '../../src/frontend/lib/tasks';
import { demo, variant } from './fixtures';

// The catalogue of WP1.7 (docs/UI-REDESIGN.md sections 3.1 to 3.5 and appendix B): the names of
// all cards and tasks, attached to their registries as locale keys, and the words every card shares.
const english = localeStrings('en-US');
const turkish = localeStrings('tr-TR');

test('every card and every task has a name, and every name is a key of every locale', () => {
    const named = [
        ...CARDS.map(card => ['card', card.id, card.title, card.benefit]),
        ...SERVER_CARDS.map(card => ['server', card.id, card.title, null]),
        ...TASKS.map(task => ['task', task.id, task.title, null]),
    ];
    expect(named.length).toBe(CARDS.length + SERVER_CARDS.length + TASKS.length);
    const missing = [];
    named.forEach(([kind, id, title, benefit]) => {
        [title, benefit].filter(Boolean).forEach(key => {
            if (!english[key] || !turkish[key]) {
                missing.push(`${kind}:${id} ${key}`);
            }
        });
        if (!title) {
            missing.push(`${kind}:${id} has no title`);
        }
    });
    expect(missing).toEqual([]);
    // The texts the specification gives (section 3.3, 3.5 and appendix B), and the existing labels it reuses.
    const app = Object.fromEntries(CARDS.map(card => [card.id, english[card.title]]));
    expect(app).toEqual({
        source: 'Code and runtime', commands: 'Build and start commands', env: 'Environment variables', web: 'Web access', triggers: 'Deploy triggers',
        zerodowntime: 'Zero-downtime deployments', history: 'Deployment history', preflight: 'Preflight checks', releases: 'Releases and rollback',
        health: 'Health check', processes: 'Additional processes', schedules: 'Scheduled tasks', notifications: 'Notifications', backup: 'Backup and recovery',
        limits: 'Resource limits', isolation: 'Application isolation', managed: 'Managed by your administrator', danger: 'Disable or remove',
    });
    expect(english[cardById('health').benefit]).toBe('Runway asks this address to learn whether the application works.');
    expect(Object.fromEntries(SERVER_CARDS.map(card => [card.id, english[card.title]]))).toEqual({
        'build-tools': 'Build tools', 'isolation-tools': 'Isolation tools', runway: 'Runway', system: 'System', load: 'Load', limits: 'Resource limits',
        ports: 'Application ports', plans: 'Subscriptions', zerodowntime: 'Zero-downtime deployments', defaults: 'Defaults for new applications',
        webhook: 'Server-wide webhook', updates: 'Updates',
    });
    expect(Object.fromEntries(TASKS.map(task => [task.id, english[task.title]]))).toEqual({
        deploy: 'Deploy a new version', progress: 'Deployment progress', logs: 'View logs', command: 'Run a command', rollback: 'Roll back', usage: 'Resource usage',
        fetch: 'Download a binary', sample: 'Create a sample application', diagnostics: 'Run diagnostics', export: 'Export recovery settings',
        import: 'Restore recovery settings', help: 'How deployment works', start: 'Start', restart: 'Restart', 'restart-plain': 'Restart in place', stop: 'Stop',
        enable: 'Enable the application', disable: 'Disable application', remove: 'Remove the application', 'open-site': 'Open site',
    });
});

test('the registries mark their keys with k(), so tests/check_locales.py sees every one', () => {
    const sources = ['cardRegistry.js', 'serverCardRegistry.js', 'tasks.js', 'catalogue.js'].map(name => readFileSync(join(ROOT, 'src', 'frontend', 'lib', name), 'utf8')).join('\n');
    const keys = [
        ...CARDS.flatMap(card => [card.title, card.benefit]), ...SERVER_CARDS.map(card => card.title), ...TASKS.map(task => task.title),
        ...Object.values(CARD_BADGES).map(badge => badge.text), ...Object.values(CARD_ACTIONS).map(action => action.label),
        ...Object.values(CARD_REASONS), ...Object.values(CARD_FACTS),
    ].filter(Boolean);
    expect(keys.filter(key => sources.indexOf(`k('${key}')`) === -1)).toEqual([]);
    expect(keys.filter(key => !english[key])).toEqual([]);
});

test('the words every card shares: badges, buttons, reasons', () => {
    expect(Object.fromEntries(Object.entries(CARD_BADGES).map(([state, badge]) => [state, [badge.intent, badge.text ? english[badge.text] : null]]))).toEqual({
        notSetUp: ['inactive', 'Not set up'], on: ['success', 'On'], attention: ['warning', null], error: ['danger', null],
    });
    expect(Object.fromEntries(Object.entries(CARD_ACTIONS).map(([id, action]) => [id, [english[action.label], action.action]]))).toEqual({
        setUp: ['Set up', 'set-up'], manage: ['Manage', 'manage'], retry: ['Retry', 'retry'], view: ['View', 'view'],
    });
    expect(english[CARD_REASONS.processes]).toBe('Processes not running: %%names%%');
    expect(english[CARD_REASONS.notApplied]).toBe('Not applied yet');
    expect(english[CARD_REASONS.loadFailed]).toBe('This information could not be loaded.');
    expect([english[CARD_FACTS.on], english[CARD_FACTS.off]]).toEqual(['On', 'Off']);
});

test('every reason a rule can give has words: the catalogue\'s, or the consuming screen\'s (CONSUMER_REASONS, its to-do)', () => {
    // The reasons the rules return, read from their source: a reason added to a rule without a text anywhere fails here.
    const given = file => {
        const source = readFileSync(join(ROOT, 'src', 'frontend', 'lib', file), 'utf8');
        return Array.from(new Set(Array.from(source.matchAll(/\b(?:reason|lockedReason): '(\w+)'/g)).map(match => match[1]))).sort();
    };
    const shared = ['cardContext.js', 'cardRules.js', 'serverCardRules.js'].flatMap(given);
    const cards = given('cardRegistry.js');
    const server = given('serverCardRegistry.js');
    const named = name => Object.prototype.hasOwnProperty.call(CARD_REASONS, name);
    expect(shared.filter(name => !named(name))).toEqual([]);
    expect(cards.filter(name => !named(name)).sort()).toEqual([...CONSUMER_REASONS.cards].sort());
    expect(server.filter(name => !named(name)).sort()).toEqual([...CONSUMER_REASONS.serverCards].sort());
    // A reason the catalogue names is not on the to-do, and every named reason is a key of every locale.
    expect([...CONSUMER_REASONS.cards, ...CONSUMER_REASONS.serverCards].filter(named)).toEqual([]);
    expect(Object.values(CARD_REASONS).filter(key => !english[key] || !turkish[key])).toEqual([]);
});

test('cardFace: what a card shows in each of the five states of section 3.1, and while it loads', () => {
    // Not set up: the badge with its own text, "Set up".
    expect(cardFace({ state: 'notSetUp', reason: null, params: {} }, 'setUp')).toEqual({
        state: 'notSetUp', loading: false, badge: { intent: 'inactive', text: 'State.notSetUp', params: {} }, reason: null, locked: null,
        action: { id: 'setUp', label: 'Overview.setUp', action: 'set-up' },
    });
    // On: "On" and "Manage".
    expect(cardFace({ state: 'on' }, 'manage')).toMatchObject({ badge: { intent: 'success', text: 'State.on' }, action: { label: 'Overview.manage' } });
    // Needs attention: the reason is the badge's text, with its placeholders.
    expect(cardFace({ state: 'attention', reason: 'processes', params: { names: ['queue'] } }, 'manage')).toMatchObject({
        badge: { intent: 'warning', text: 'State.cause.processes', params: { names: ['queue'] } }, reason: { id: 'processes', text: 'State.cause.processes' },
    });
    // A reason the catalogue does not name: the consumer names it.
    expect(cardFace({ state: 'attention', reason: 'unhealthy' }, 'manage').badge).toEqual({ intent: 'warning', text: null, params: {} });
    // Error: an answer that failed offers "Retry".
    expect(cardFace({ state: 'error', reason: 'loadFailed' }, 'retry')).toMatchObject({
        badge: { intent: 'danger', text: 'State.loadFailed' }, action: { id: 'retry', label: 'Common.retry', action: 'retry' },
    });
    // Locked: no badge, the reason as text, "View" or nothing.
    expect(cardFace({ state: 'locked', reason: 'zeroDowntimeAdminOnly' }, 'view')).toMatchObject({
        badge: null, locked: { id: 'zeroDowntimeAdminOnly', text: 'Domain.form.zeroDowntimeAdminOnly' }, action: { label: 'Ui.view' },
    });
    expect(cardFace({ state: 'locked', reason: 'managedByAdmin' }, null)).toMatchObject({ badge: null, action: null, locked: { text: 'Ui.managedByAdmin' } });
    // The card whose title is its reason ("Managed by your administrator") does not say it twice.
    expect(cardFace({ state: 'locked', reason: 'managedByAdmin' }, null, 'Ui.managedByAdmin').locked).toEqual({ id: 'managedByAdmin', text: null, params: {} });
    // Loading: a skeleton, no button.
    expect(cardFace({ state: 'loading' }, 'manage')).toMatchObject({ loading: true, badge: null, action: null });
    // Nothing usable: an error without a reason.
    expect(cardFace(null).state).toBe('error');
});

test('cardFace on the registry: the demo applications for both roles', () => {
    const face = (id, ctx) => {
        const card = cardById(id);
        return cardFace(cardState(card, ctx), cardAction(card, ctx), card.title);
    };
    const admin = buildCtx({ context: demo.admin.context, ...variant('running') });
    const customer = buildCtx({ context: demo.customer.context, ...variant('running', { role: 'customer' }) });
    const withVariables = buildCtx({ context: demo.admin.context, ...variant('running', { app: { env: 'A=1' } }) });
    expect(face('env', withVariables)).toMatchObject({ badge: { intent: 'success', text: 'State.on' }, action: { action: 'manage' } });
    expect(face('env', buildCtx({ context: demo.admin.context, ...variant('running', { app: { env: '' } }) }))).toMatchObject({
        badge: { intent: 'inactive', text: 'State.notSetUp' }, action: { action: 'set-up' },
    });
    expect(face('env', buildCtx({ context: demo.admin.context, ...variant('running', { app: { env: null } }) }))).toMatchObject({ badge: { intent: 'danger' } });
    expect(face('source', admin).state).toBe('on');
    expect(face('managed', customer)).toMatchObject({ state: 'locked', badge: null, action: null, locked: { id: 'managedByAdmin', text: null } });
    expect(face('zerodowntime', buildCtx({ context: demo.customer.context, ...variant('running', { role: 'customer', app: { zeroDowntimeAllowed: false, config: { zeroDowntime: false } } }) })))
        .toMatchObject({ state: 'locked', locked: { text: 'Domain.form.zeroDowntimeAdminOnly' }, action: { action: 'view' } });
    expect(face('history', buildCtx({ context: demo.admin.context, app: demo.admin.apps.running.app }))).toMatchObject({ loading: true, action: null });
});
