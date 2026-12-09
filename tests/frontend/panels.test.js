// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';

// The extracted panels of the Toolchains, Settings and domain pages without the SDK's providers.
mock.module('@plesk/plesk-ext-sdk', () => sdkMock());
const { default: DependencyPanels } = await import('../../src/frontend/toolchains/DependencyPanels');
const { default: RuntimeCards } = await import('../../src/frontend/toolchains/RuntimeCards');
const { default: NotificationsSection } = await import('../../src/frontend/domain/NotificationsSection');
const { default: ServerWebhookSection, useServerWebhookTest } = await import('../../src/frontend/settings/ServerWebhookSection');

const original = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
});

const render = async (component, props) => {
    await act(async () => root.render(createElement(component, props)));
    return document.getElementById('root');
};
const buttons = (scope, text) => Array.from(scope.querySelectorAll('button')).filter(button => button.textContent === text);
const checkbox = (scope, text) => Array.from(scope.querySelectorAll('label')).find(label => label.textContent === text).querySelector('input');
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};

const upgradeJob = { state: 'failed', code: 'dependency_upgrade_required', title_key: 'isolation_deps',
    upgrades: [{ name: 'libc6', from: '2.39-0ubuntu8.12', to: '2.39-0ubuntu8.13' }] };

test('dependency panels confirm an install before starting the job', async () => {
    const onInstall = mock(() => null);
    const page = await render(DependencyPanels, { buildDeps: { gcc: true, make: false }, isolationDeps: { available: false }, onInstall });
    expect(page.querySelectorAll('section')).toHaveLength(2);
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.textContent).toContain('make: Toolchains.depMissing');
    await click(buttons(page, 'Toolchains.installBuildDeps')[0]);
    const dialog = page.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('Toolchains.confirmBuildDeps');
    await click(buttons(dialog, 'Toolchains.installBuildDepsConfirm')[0]);
    expect(onInstall).toHaveBeenCalledWith('build-deps', null);
    expect(page.querySelector('[role="dialog"]')).toBeNull();
    await click(buttons(page, 'Toolchains.installIsolationDeps')[0]);
    await click(buttons(page.querySelector('[role="dialog"]'), 'Toolchains.installBuildDepsConfirm')[0]);
    expect(onInstall).toHaveBeenLastCalledWith('isolation-deps', null);
});

test('a job that needs package updates shows them under its panel and retries with the approved names', async () => {
    const onInstall = mock(() => null);
    let page = await render(DependencyPanels, { job: upgradeJob, jobBusy: true, onInstall });
    expect(page.querySelector('[role="alert"]')).toBeNull();
    page = await render(DependencyPanels, { job: upgradeJob, jobBusy: false, onInstall });
    const panels = page.querySelectorAll('section');
    expect(panels[0].querySelector('[role="alert"]')).toBeNull();
    const notice = panels[1].querySelector('[role="alert"]');
    expect(notice.textContent).toContain('Toolchains.upgradeRequired');
    expect(notice.textContent).toContain('libc6 2.39-0ubuntu8.12 → 2.39-0ubuntu8.13');
    await click(buttons(notice, 'Toolchains.approveUpgrades')[0]);
    const dialog = page.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('libc6 2.39-0ubuntu8.12 → 2.39-0ubuntu8.13');
    await click(buttons(dialog, 'Toolchains.approveUpgrades')[0]);
    expect(onInstall).toHaveBeenCalledWith('isolation-deps', ['libc6']);
    expect(page.querySelector('[role="dialog"]')).toBeNull();
});

test('runtime cards count versions and applications and select a runtime by click or keyboard', async () => {
    const onSelect = mock(() => null);
    const runtimes = [{ key: 'go', label: 'Go' }, { key: 'rust', label: 'Rust' }];
    const entries = { go: { installed: [{ id: '1.27.4' }, { id: '1.26.9' }], inUse: { '1.27.4': ['a.example', 'b.example'] } } };
    const page = await render(RuntimeCards, { runtimes, entries, activeKey: 'go', onSelect });
    const cards = page.querySelectorAll('[data-runtime-card]');
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain('Toolchains.cardInstalled {"count":2}');
    expect(cards[0].textContent).toContain('Toolchains.activeAppMany {"count":2}');
    expect(cards[1].textContent).toContain('Toolchains.cardNone');
    expect(cards[1].textContent).toContain('Toolchains.noAppsUsing');
    await click(cards[1]);
    expect(onSelect).toHaveBeenLastCalledWith('rust');
    await act(async () => cards[0].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(onSelect).toHaveBeenLastCalledWith('go');
});

test('domain webhook section: secret, test button, result and events', async () => {
    const onTest = mock(() => null);
    const onChange = mock(() => null);
    const values = { notifications: true, notification_format: 'generic', notification_url: '', notification_events: ['deploy_failed'] };
    let page = await render(NotificationsSection, { values, hasSecret: true, onTest, onChange });
    expect(page.querySelector('input[name="clear_notification_secret"]')).not.toBeNull();
    expect(buttons(page, 'Operations.testNotification')[0].disabled).toBe(true);
    expect(page.querySelector('output')).toBeNull();
    page = await render(NotificationsSection, { values: { ...values, notification_url: 'https://example.com/hook' }, onTest, onChange,
        testResult: { ok: false, error: 'HTTP 404' } });
    expect(page.querySelector('input[name="clear_notification_secret"]')).toBeNull();
    expect(page.querySelector('output').textContent).toBe('Operations.testNotificationFailed: HTTP 404');
    await click(buttons(page, 'Operations.testNotification')[0]);
    expect(onTest).toHaveBeenCalled();
    expect(checkbox(page, 'Operations.events.deploy_failed').checked).toBe(true);
    await click(checkbox(page, 'Operations.events.deploy_started'));
    expect(onChange).toHaveBeenLastCalledWith('notification_events', ['deploy_failed', 'deploy_started']);
    await click(checkbox(page, 'Operations.events.deploy_failed'));
    expect(onChange).toHaveBeenLastCalledWith('notification_events', []);
    expect(page.textContent).not.toContain('Operations.events.disk_low');
    page = await render(NotificationsSection, { values: { ...values, notifications: false }, onTest, onChange });
    expect(page.querySelector('select')).toBeNull();
    expect(page.querySelector('input[name="notifications"]')).not.toBeNull();
});

test('server webhook section: stored secret, server events, last delivery and the test state', async () => {
    const onTest = mock(() => null);
    const onChange = mock(() => null);
    const values = { srv_notifications: true, srv_notification_format: 'telegram', srv_notification_url: 'https://example.com/hook',
        srv_notification_events: ['disk_low'] };
    const serverNotifications = { options: { has_notification_secret: true },
        last: { state: 'succeeded', status: 204, event: 'disk_low', domain: 'gotest.local' } };
    let page = await render(ServerWebhookSection, { values, serverNotifications, onTest, onChange, testResult: { ok: true, text: 'Delivered' } });
    expect(page.querySelector('input[name="srv_clear_notification_secret"]')).not.toBeNull();
    expect(page.querySelector('input[name="srv_notification_url"]').getAttribute('placeholder')).toContain('api.telegram.org');
    expect(page.querySelector('output').textContent).toBe('Delivered');
    expect(page.textContent).toContain('gotest.local — Operations.events.disk_low — Operations.testNotificationOk {"status":"204"}');
    expect(checkbox(page, 'Operations.events.disk_low').checked).toBe(true);
    await click(checkbox(page, 'Operations.events.app_crashed'));
    expect(onChange).toHaveBeenLastCalledWith('srv_notification_events', ['disk_low', 'app_crashed']);
    await click(buttons(page, 'Operations.testNotification')[0]);
    expect(onTest).toHaveBeenCalledTimes(1);
    page = await render(ServerWebhookSection, { values, serverNotifications, onTest, onChange, saving: true });
    expect(buttons(page, 'Operations.testNotification')[0].disabled).toBe(true);
    page = await render(ServerWebhookSection, { values: { ...values, srv_notifications: false }, serverNotifications: { options: {} }, onTest, onChange });
    expect(page.querySelector('select')).toBeNull();
    expect(page.textContent).not.toContain('Operations.lastNotification');
});

test('the server webhook test posts the typed settings and keeps the outcome', async () => {
    let model;
    const Probe = ({ api }) => {
        model = useServerWebhookTest(api);
        return null;
    };
    const api = { post: mock(() => Promise.resolve({ result: { status: 204 } })) };
    await render(Probe, { api });
    const values = { srv_notification_format: 'slack', srv_notification_url: ' https://hooks.slack.com/x ', srv_notification_secret: 'new' };
    await act(async () => { model.test(values); });
    expect(api.post).toHaveBeenCalledWith('settings/test-notification', { options: {
        notification_url: 'https://hooks.slack.com/x', notification_format: 'slack', notification_secret: 'new', clear_notification_secret: false,
    } });
    expect(model.testing).toBe(false);
    expect(model.testResult).toEqual({ ok: true, text: 'Operations.testNotificationOk {"status":"204"}' });
    api.post = mock(() => Promise.reject(new Error('HTTP 500')));
    await render(Probe, { api });
    await act(async () => { model.test(values); });
    expect(model.testResult).toEqual({ ok: false, text: 'Operations.testNotificationFailed: HTTP 500' });
});
