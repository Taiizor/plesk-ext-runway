// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';

// The primitives of WP1.8 on the real Plesk UI Library, where the library's own behaviour is the
// risk (docs/UI-REDESIGN.md section 9.7): the plain Drawer that stays open when the job ends, a
// ProgressStep whose status says nothing by itself, ConsoleOutput's attributes, the Switch's name
// and description, the form fields' descriptions, unit and password options inside a real Form.
const library = await loadLibrary();
const real = {};
['Button', 'Checkbox', 'ConsoleOutput', 'Drawer', 'Form', 'FormFieldCheckbox', 'FormFieldPassword', 'FormFieldSelect', 'FormFieldText', 'ProgressStep',
    'SelectOption', 'Status', 'Switch', 'Tooltip'].forEach(name => {
    real[name] = library[name];
});
// Texts as "key" or "key {params}", so that a test reads what was translated with what.
real.Translate = ({ content, params }) => createElement('span', null, params ? `${content} ${JSON.stringify(params)}` : content);
mock.module('@plesk/plesk-ext-sdk', () => sdkMock(real));
const { default: CodeField } = await import('../../src/frontend/ui/CodeField');
const { default: LogViewer } = await import('../../src/frontend/ui/LogViewer');
const { default: NumberField } = await import('../../src/frontend/ui/NumberField');
const { default: ProgressDrawer } = await import('../../src/frontend/ui/ProgressDrawer');
const { default: SwitchRow } = await import('../../src/frontend/ui/SwitchRow');
const { default: WebhookFields } = await import('../../src/frontend/ui/WebhookFields');

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
let opened;
let root;

beforeEach(() => {
    opened = openPage('<div id="root"></div>');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    await new Promise(resolve => setTimeout(resolve, 30));
    opened.close();
    globalThis.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
});

const render = async element => {
    await act(async () => root.render(element));
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
    });
    return document.body;
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};
const wait = ms => act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
});
const inForm = (values, ...children) => createElement(library.Form, { values, submitButton: false, applyButton: false, cancelButton: false }, ...children);

const RUNNING = { state: 'running', started_at: new Date(Date.now() - 3000).toISOString() };

test('the progress drawer is a plain library drawer that stays open when the job ends; its steps do not speak', async () => {
    const onClose = mock(() => null);
    const props = { isOpen: true, title: 'Deployment progress', stepTitle: 'Build & restart', log: 'step 1', onClose };
    await render(createElement(ProgressDrawer, { ...props, job: RUNNING }));
    const dialog = () => document.querySelector('[role="dialog"]');
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    // At the end of the page (the RTL stylesheet mirrors it), with Runway's class for the reduced-motion rule.
    const overlay = dialog().closest('.pul-overlay');
    expect(overlay.className.split(' ')).toEqual(expect.arrayContaining(['pul-drawer', 'pul-overlay--right', 'rw-overlay']));
    const step = dialog().querySelector('.pul-progress-step');
    expect(step.getAttribute('role')).toBe('listitem');
    expect(step.querySelector('.pul-progress-step__title').textContent).toBe('Build & restart');
    // The state is a Status of the library without a role, taken as it is (not wrapped in a second one).
    const status = step.querySelector('.pul-progress-step__status .pul-status');
    expect([status.textContent, status.getAttribute('role')]).toEqual(['Common.job.running', null]);
    expect(step.querySelectorAll('.pul-status')).toHaveLength(1);
    // Nothing in the drawer is a live region but Runway's own.
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(Array.from(dialog().querySelectorAll('[role="status"], [aria-live]')).map(node => node.hasAttribute('data-rw-live'))).toEqual([true]);
    // The job ends; long after the library's auto-close time of its progress mode the drawer is still there.
    await render(createElement(ProgressDrawer, { ...props, job: { ...RUNNING, state: 'succeeded', finished_at: new Date().toISOString() } }));
    await wait(1200);
    expect(dialog()).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog().querySelector('.pul-progress-step').className).toContain('pul-progress-step--success');
    // The library's own way out is there: the header's close button, and Esc.
    const close = dialog().querySelector('.pul-drawer-header__button--close');
    expect(close).not.toBeNull();
    await click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => dialog().dispatchEvent(new window.KeyboardEvent('keyup', { key: 'Escape', bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(2);
});

test('the progress drawer does not drop the focus when it closes: where the opener cannot take it back, focusAfterClose() or the page\'s content area does', async () => {
    const Host = ({ open, disabled = false, target = null }) => createElement('div', { 'data-rw-focus-anchor': '', tabIndex: -1 },
        createElement('button', { type: 'button', 'data-opener': '', disabled }, 'Install'),
        createElement('button', { type: 'button', 'data-indicator': '' }, 'Indicator'),
        createElement(ProgressDrawer, { isOpen: open, title: 'Background job', job: RUNNING, onClose: () => null, focusAfterClose: target }));
    const indicator = () => document.querySelector('[data-indicator]');
    const opener = () => document.querySelector('[data-opener]');
    const inDialog = () => Boolean(document.querySelector('[role="dialog"]')) && document.querySelector('[role="dialog"]').contains(document.activeElement);
    // The button that started the job opened the drawer and is disabled while the job runs: the
    // library's attempt to give the focus back to it fails, and the indicator takes it.
    await render(createElement(Host, { open: false }));
    opener().focus();
    await render(createElement(Host, { open: true }));
    await render(createElement(Host, { open: true, disabled: true }));
    expect(inDialog()).toBe(true);
    await render(createElement(Host, { open: false, disabled: true, target: indicator }));
    await wait(450);
    expect(document.activeElement).toBe(indicator());
    // The opener can take it back: the library does, and nothing moves it afterwards.
    opener().focus();
    await render(createElement(Host, { open: false, disabled: false, target: indicator }));
    opener().focus();
    await render(createElement(Host, { open: true, target: indicator }));
    expect(inDialog()).toBe(true);
    await render(createElement(Host, { open: false, target: indicator }));
    await wait(450);
    expect(document.activeElement).toBe(opener());
    // Opened by its address (nothing had the focus) and no element of its own to go to: the page's content area.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    document.body.focus();
    await render(createElement(Host, { open: true }));
    expect(inDialog()).toBe(true);
    await render(createElement(Host, { open: false }));
    await wait(450);
    expect(document.activeElement).toBe(document.querySelector('[data-rw-focus-anchor]'));
});

test('the progress drawer without a job says that nothing was built', async () => {
    await render(createElement(ProgressDrawer, { isOpen: true, title: 'Restart', job: null, onClose: () => null }));
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.querySelector('[data-rw-result="none"]').textContent).toBe('Task.progress.noJob');
    expect(dialog.querySelector('.pul-progress-step')).toBeNull();
    expect(dialog.querySelector('.pul-console-output')).toBeNull();
});

test('the log viewer is the library\'s ConsoleOutput with Runway\'s classes and attributes', async () => {
    await render(createElement(LogViewer, { text: 'a\nb', live: true }));
    const out = document.querySelector('pre');
    expect(out.className.split(' ')).toEqual(expect.arrayContaining(['pul-console-output', 'pul-console-output--wide', 'rw-log__output', 'rw-focusable']));
    expect([out.getAttribute('dir'), out.getAttribute('lang'), out.getAttribute('translate'), out.getAttribute('tabindex'), out.getAttribute('role')])
        .toEqual(['ltr', 'en', 'no', '0', 'region']);
    expect(document.getElementById(out.getAttribute('aria-labelledby')).textContent).toBe('Domain.logs.title');
    expect(out.querySelector('.pul-console-output__cursor')).not.toBeNull();
    // The wrap box is the library's checkbox, labelled.
    const box = document.querySelector('.rw-log__bar input[type="checkbox"]');
    expect(box.checked).toBe(true);
    expect(box.closest('label').textContent).toBe('Task.logs.wrap');
    await click(box);
    expect(document.querySelector('.rw-log').className).toContain('rw-log--nowrap');
});

test('the switch row: the library switch is named by the title and described by the description', async () => {
    const calls = [];
    const Row = () => {
        const [on, setOn] = useState(false);
        return createElement(SwitchRow, {
            title: 'Releases and rollback', description: 'Keep earlier builds.', checked: on, onChange: next => {
                calls.push(next);
                setOn(next);
            },
        }, createElement('span', { 'data-sub': '' }, 'Releases to keep'));
    };
    await render(createElement(Row));
    const input = document.querySelector('.pul-switch input[type="checkbox"]');
    expect(document.getElementById(input.getAttribute('aria-labelledby')).textContent).toBe('Releases and rollback');
    expect(document.getElementById(input.getAttribute('aria-describedby')).textContent).toBe('Keep earlier builds.');
    expect(document.querySelector('[data-sub]')).toBeNull();
    await click(input);
    expect(calls).toEqual([true]);
    expect(document.querySelector('.rw-switch-row__fields [data-sub]')).not.toBeNull();
    // The description is still tied after the library rendered the switch again.
    expect(document.getElementById(document.querySelector('.pul-switch input').getAttribute('aria-describedby')).textContent).toBe('Keep earlier builds.');
    await render(createElement(SwitchRow, { title: 'Install automatically', checked: false, onChange: () => null, disabledReason: 'Turn on the update check first.' }));
    expect(document.querySelector('.pul-switch input').disabled).toBe(true);
});

test('number and code fields in a library form: range tied to the input, the unit after it, code left to right', async () => {
    await render(inForm({ proxyTimeout: '60', startCmd: './bin/app' },
        createElement(NumberField, { name: 'proxyTimeout', label: 'Proxy timeout', unit: 's', min: 10, max: 3600 }),
        createElement(CodeField, { name: 'startCmd', label: 'Start command' })));
    const number = document.querySelector('input[name="proxyTimeout"]');
    expect(number.value).toBe('60');
    expect(number.getAttribute('inputmode')).toBe('numeric');
    expect(document.getElementById(number.getAttribute('aria-describedby')).textContent).toBe('Ui.rangeBetween {"min":"10","max":"3,600"}');
    expect(number.closest('.pul-input').textContent).toContain('s');
    expect(document.querySelector('label[for="proxyTimeout"]').textContent).toBe('Proxy timeout');
    const code = document.querySelector('input[name="startCmd"]');
    expect([code.value, code.getAttribute('dir'), code.getAttribute('spellcheck')]).toEqual(['./bin/app', 'ltr', 'false']);
    expect(code.closest('.rw-code-field')).not.toBeNull();
});

test('the webhook fields in a library form: the password field without generator and meter, the test with its reason', async () => {
    const changes = [];
    await render(inForm({ notifications: true, notification_format: 'slack', notification_url: '', clear_notification_secret: false },
        createElement(WebhookFields, {
            values: { notifications: true, notification_format: 'slack', notification_url: '' }, hasSecret: true,
            onChange: (name, value) => changes.push([name, value]), onTest: () => null,
        })));
    // (Each library checkbox has a hidden input of the same name before it.)
    expect(document.querySelector('input[type="checkbox"][name="notifications"]').checked).toBe(true);
    const secret = document.querySelector('input[name="notification_secret"]');
    expect([secret.type, secret.getAttribute('autocomplete')]).toEqual(['password', 'new-password']);
    const field = secret.closest('.pul-form-field-password');
    expect(field.querySelector('.pul-form-field-password__button--generate')).toBeNull();
    expect(field.querySelector('.pul-form-field-password__button--show')).not.toBeNull();
    expect(document.getElementById(secret.getAttribute('aria-describedby')).textContent).toBe('Operations.secretKept');
    // No endpoint: the test is unavailable but focusable, with its reason as text.
    const test = Array.from(document.querySelectorAll('.pul-button')).find(button => button.textContent.startsWith('Operations.testNotification'));
    expect([test.getAttribute('aria-disabled'), test.hasAttribute('disabled')]).toEqual(['true', false]);
    expect(test.nextElementSibling.textContent).toBe('Ui.webhook.needsUrl');
    // Removing the stored secret empties a typed one.
    await click(document.querySelector('input[type="checkbox"][name="clear_notification_secret"]'));
    expect(changes).toEqual([['notification_secret', '']]);
});
