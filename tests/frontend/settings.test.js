// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { demo } from './fixtures';
import { SERVER_CARDS, profileChanges, RESOURCE_PROFILES } from '../../src/frontend/lib/serverCards';
import {
    CARD_FIELDS, cardBody, cardChanges, cardFields, cardFormValues, serverTestOptions,
} from '../../src/frontend/lib/settings';

// The forms of the Server page's policy cards (docs/UI-REDESIGN.md section 3.5, lib/settings.js):
// each card edits its own fields and its save sends only its own keys that changed.
const settings = demo.admin.settings;
const POLICY_CARDS = SERVER_CARDS.filter(card => card.group === 'policies').map(card => card.id);

/** The keys of api/settings a card may send ("opsDefaults" and "serverNotifications" as objects). */
const OWN_KEYS = {
    limits: ['memoryMb', 'cpuPercent', 'tasks', 'buildTimeout', 'buildMemoryMb', 'buildCpuPercent', 'buildTasks'],
    ports: ['portMin', 'portMax'],
    plans: ['planPolicies', 'maxAppsPerSubscription'],
    zerodowntime: ['zeroDowntimeCustomers', 'zeroDowntimeMaxReady', 'zeroDowntimeMaxDrain'],
    defaults: ['opsDefaults'],
    webhook: ['serverNotifications'],
    updates: ['updateCheck', 'updateAuto'],
};

/** Every field of a card with another value than the stored one. */
const changeAll = (id, values) => {
    const next = { ...values };
    cardFields(id).forEach(field => {
        const value = values[field];
        if (typeof value === 'boolean') {
            next[field] = !value;
        } else if (Array.isArray(value)) {
            next[field] = value.length ? value.slice(1) : ['deploy_failed'];
        } else if (/_format$/.test(field)) {
            next[field] = value === 'slack' ? 'generic' : 'slack';
        } else if (/_url$/.test(field)) {
            next[field] = 'https://example.com/other';
        } else if (/_secret$/.test(field)) {
            next[field] = 'a-new-secret-of-twenty';
        } else {
            next[field] = String(Number(value || 0) + 1);
        }
    });
    return next;
};

test('every policy card of the registry has its fields, and only those cards have them', () => {
    expect(Object.keys(CARD_FIELDS).sort()).toEqual(POLICY_CARDS.slice().sort());
    expect(cardFields('runway')).toEqual([]);
    expect(cardFields('nonsense')).toEqual([]);
    expect(cardFields('defaults').every(field => field.indexOf('ops_') === 0)).toBe(true);
    expect(cardFields('webhook').every(field => field.indexOf('srv_') === 0)).toBe(true);
});

test('a card\'s form starts from api/settings: numbers as the text of their inputs, switches, the write-only secret empty', () => {
    expect(cardFormValues('ports', settings)).toEqual({ portMin: '20000', portMax: '29999' });
    expect(cardFormValues('updates', settings)).toEqual({ updateCheck: true, updateAuto: false });
    expect(cardFormValues('defaults', settings)).toMatchObject({ ops_history: true, ops_history_limit: '30', ops_preflight: false, ops_notification_format: 'generic' });
    expect(cardFormValues('webhook', settings)).toEqual({
        srv_notifications: true, srv_notification_format: 'generic', srv_notification_url: 'https://localhost/runway-demo-server-hook', srv_notification_secret: '',
        srv_clear_notification_secret: false, srv_notification_events: ['deploy_failed', 'health_paused', 'app_crashed', 'schedule_failed', 'disk_low'],
    });
    // Without an answer: empty fields and the default events, never an error.
    expect(cardFormValues('webhook', null)).toMatchObject({ srv_notifications: false, srv_notification_events: ['deploy_failed', 'health_paused', 'app_crashed', 'app_tampered'] });
    expect(cardFormValues('defaults', {}).ops_notification_events).toEqual(['deploy_failed', 'health_restart', 'health_paused']);
});

test('the request body of every card contains only that card\'s keys, and only the ones that changed', () => {
    POLICY_CARDS.forEach(id => {
        const before = cardFormValues(id, settings);
        expect([id, cardBody(id, before, before)]).toEqual([id, null]);
        const body = cardBody(id, before, changeAll(id, before));
        expect([id, Object.keys(body).every(key => OWN_KEYS[id].indexOf(key) !== -1)]).toEqual([id, true]);
        expect([id, Object.keys(body).length > 0]).toEqual([id, true]);
    });
    const ports = cardFormValues('ports', settings);
    expect(cardBody('ports', ports, { ...ports, portMax: ' 21000 ' })).toEqual({ portMax: 21000 });
    // What the server must judge is sent as typed.
    expect(cardBody('ports', ports, { ...ports, portMin: '2.5' })).toEqual({ portMin: '2.5' });
    const defaults = cardFormValues('defaults', settings);
    expect(cardBody('defaults', defaults, { ...defaults, ops_history_limit: '40', ops_backup: false }))
        .toEqual({ opsDefaults: { history_limit: 40, backup: false } });
    const webhook = cardFormValues('webhook', settings);
    expect(cardBody('webhook', webhook, { ...webhook, srv_notification_secret: 'a-new-secret-of-twenty' }))
        .toEqual({ serverNotifications: { notification_secret: 'a-new-secret-of-twenty' } });
    expect(cardBody('webhook', webhook, { ...webhook, srv_clear_notification_secret: true })).toEqual({ serverNotifications: { clear_notification_secret: true } });
    expect(cardBody('webhook', webhook, { ...webhook, srv_notification_url: ' https://localhost/runway-demo-server-hook ' })).toBeNull();
});

test('a picked event list is a set: unticking and ticking an event again changes nothing', () => {
    const webhook = cardFormValues('webhook', settings);
    const events = webhook.srv_notification_events;
    // Unticked and ticked again, as EventPicker does it: the event moves to the end of the list.
    const again = [...events.filter(event => event !== 'deploy_failed'), 'deploy_failed'];
    expect(again).not.toEqual(events);
    expect(cardChanges('webhook')(webhook, { ...webhook, srv_notification_events: again })).toEqual([]);
    expect(cardChanges('webhook')(webhook, { ...webhook, srv_notification_events: [...events, 'cpu_high'] }))
        .toEqual(['srv_notification_events']);
});

test('the changed fields of a form are the form names of what a save would send', () => {
    const limits = cardFormValues('limits', settings);
    expect(cardChanges('limits')(limits, { ...limits, memoryMb: '0' })).toEqual([]);
    expect(cardChanges('limits')(limits, { ...limits, memoryMb: '512', buildTasks: '2048' })).toEqual(['memoryMb', 'buildTasks']);
    const defaults = cardFormValues('defaults', settings);
    expect(cardChanges('defaults')(defaults, { ...defaults, ops_history_limit: ' 30 ' })).toEqual([]);
    expect(cardChanges('defaults')(defaults, { ...defaults, ops_release_limit: '6' })).toEqual(['ops_release_limit']);
});

test('the resource profile preview lists exactly the values that differ, from the text of the inputs', () => {
    const limits = cardFormValues('limits', settings);
    // The demo server has the factory limits: the standard profile changes six of seven values.
    expect(profileChanges(limits, 'standard')).toEqual([
        { field: 'memoryMb', from: '0', to: 512 },
        { field: 'cpuPercent', from: '0', to: 100 },
        { field: 'tasks', from: '0', to: 512 },
        { field: 'buildMemoryMb', from: '0', to: 2048 },
        { field: 'buildCpuPercent', from: '0', to: 100 },
        { field: 'buildTasks', from: '4096', to: 2048 },
    ]);
    const standard = {};
    Object.keys(RESOURCE_PROFILES.standard).forEach(key => {
        standard[key] = String(RESOURCE_PROFILES.standard[key]);
    });
    expect(profileChanges(standard, 'standard')).toEqual([]);
    expect(profileChanges({ ...standard, memoryMb: ' 512 ' }, 'high').map(change => change.field)).toEqual(['memoryMb', 'cpuPercent', 'tasks', 'buildTimeout', 'buildMemoryMb', 'buildCpuPercent', 'buildTasks']);
});

test('the test of the server webhook sends the typed endpoint and secret', () => {
    const values = { srv_notification_format: 'slack', srv_notification_url: ' https://hooks.slack.com/x ', srv_notification_secret: 'new' };
    expect(serverTestOptions(values)).toEqual({
        notification_url: 'https://hooks.slack.com/x', notification_format: 'slack', notification_secret: 'new', clear_notification_secret: false,
    });});
