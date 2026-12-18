// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';
import * as fmt from '../../src/frontend/lib/fmt';

// The overlay and form primitives of WP1.8 (docs/UI-REDESIGN.md section 9.4) on the stand-ins of
// sdk-mock.js: ProgressDrawer, LogViewer, ChoiceCards, NumberField, SwitchRow, WebhookFields,
// EventPicker and CodeField. What depends on the real library (the drawer that stays open, the
// step's status without a role, the switch's name, the form fields' descriptions) is in
// primitivesLibrary.test.js.
const passed = (props, names) => Object.fromEntries(names.filter(name => props[name] !== undefined).map(name => [name, props[name]]));
const DOM_PROPS = ['className', 'dir', 'lang', 'translate', 'tabIndex', 'role', 'aria-labelledby', 'aria-describedby', 'id', 'data-rw-log'];
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    Translate: ({ content, params }) => createElement('span', null, params ? `${content} ${JSON.stringify(params)}` : content),
    Text: ({ children, component = 'span', className, dir, lang, translate }) => createElement(component, { className, dir, lang, translate }, children),
    Status: ({ children, intent, role }) => createElement('span', { 'data-status': intent || '', role }, children),
    Button: ({ children, onClick, disabled, tooltip, icon, state, className, 'aria-label': label, 'data-rw-close': close }) => createElement('button', {
        onClick, disabled, className, 'aria-label': label, 'data-icon': icon, 'data-state': state, 'data-rw-close': close,
        'aria-disabled': tooltip && disabled ? 'true' : undefined,
    }, children, tooltip ? createElement('span', { 'data-tooltip-text': '' }, tooltip) : null),
    ConsoleOutput: ({ children, cursor, autoscroll, wide, ...props }) => createElement('pre', {
        ...passed(props, DOM_PROPS), 'data-cursor': String(Boolean(cursor)), 'data-autoscroll': String(Boolean(autoscroll)), 'data-wide': String(Boolean(wide)),
    }, children),
    // As the library: the drawer's close button calls onClose; `progress` would take the body over.
    Drawer: ({ isOpen, title, children, placement, size, onClose, progress, className, 'data-rw-progress': phase }) => (isOpen ? createElement('aside', {
        'data-placement': placement, 'data-size': size, 'data-progress-mode': String(progress !== undefined), className, 'data-rw-progress': phase,
    }, createElement('h2', null, title), createElement('button', { 'data-drawer-close': '', onClick: () => onClose && onClose() }), children) : null),
    ProgressStep: ({ title, status, statusText, role }) => createElement('div', { 'data-step': status, role }, createElement('span', { 'data-step-title': '' }, title), statusText),
    FormFieldText: ({ name, label, description, fullDescription, multiline, placeholder, inputProps = {}, size, className, required }) => {
        const { suffix, ...input } = inputProps;
        return createElement('div', { 'data-field': name, 'data-size': size, className, 'data-required': required ? '' : undefined },
            createElement('label', { htmlFor: name }, label),
            createElement(multiline ? 'textarea' : 'input', { id: name, name, placeholder, 'aria-describedby': description ? `${name}-description` : undefined, ...input }),
            suffix ? createElement('span', { 'data-suffix': '' }, suffix) : null,
            description ? createElement('div', { id: `${name}-description` }, description) : null,
            fullDescription ? createElement('div', { 'data-full-description': '' }, fullDescription) : null);
    },
    FormFieldCheckbox: ({ name, label, description, onChange }) => createElement('label', { 'data-field': name },
        createElement('input', { type: 'checkbox', name, onChange: event => onChange && onChange(event.target.checked) }), label, description),
    FormFieldPassword: ({ name, label, description, hideGenerateButton, hidePasswordMeter, autoComplete }) => createElement('div', {
        'data-field': name, 'data-generate': String(!hideGenerateButton), 'data-meter': String(!hidePasswordMeter),
    }, label, createElement('input', { type: 'password', name, autoComplete }), description),
    FormFieldSelect: ({ name, label, children }) => createElement('div', { 'data-field': name }, label, createElement('select', { name }, children)),
}));
const { default: ChoiceCards } = await import('../../src/frontend/ui/ChoiceCards');
const { default: CodeField } = await import('../../src/frontend/ui/CodeField');
const { default: EventPicker, groupEvents, pickEvent } = await import('../../src/frontend/ui/EventPicker');
const { default: LogViewer } = await import('../../src/frontend/ui/LogViewer');
const { default: NumberField } = await import('../../src/frontend/ui/NumberField');
const { default: PageShell } = await import('../../src/frontend/ui/PageShell');
const { default: ProgressDrawer, elapsedSeconds, jobPhase, progressSteps } = await import('../../src/frontend/ui/ProgressDrawer');
const { default: SwitchRow } = await import('../../src/frontend/ui/SwitchRow');
const { default: WebhookFields, testResultText } = await import('../../src/frontend/ui/WebhookFields');
const { Button } = await import('@plesk/plesk-ext-sdk');

const original = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'http://localhost/modules/runway/index.php/domain' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
    fmt.setLocale('en-US');
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
    fmt.setLocale(null);
});

const render = async element => {
    await act(async () => root.render(element));
    return document.getElementById('root');
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};
const wait = ms => act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
});
const live = scope => scope.querySelector('[data-rw-live]');
const byText = (scope, selector, text) => Array.from(scope.querySelectorAll(selector)).find(node => node.textContent === text);

// ChoiceCards ---------------------------------------------------------------------------------

const RUNTIMES = [
    { value: 'go', title: 'Go', lines: ['Detected', 'Ready: 1.27.4'] },
    { value: 'rust', title: 'Rust', lines: 'Not installed', unavailableReason: 'Install Rust first.', sibling: createElement(Button, { onClick: () => null }, 'Install') },
    { value: 'bun', title: 'Bun', lines: ['Ready: 1.3.2'] },
];
/** The group as a page holds it: the value in state, onChange records every call. */
const Choice = ({ calls, initial = 'go', options = RUNTIMES }) => {
    const [value, setValue] = useState(initial);
    return createElement(ChoiceCards, {
        legend: 'What runs your application?', name: 'runtime', value, options, onChange: next => {
            calls.push(next);
            setValue(next);
        },
    });
};
const radios = page => Array.from(page.querySelectorAll('input[type="radio"]'));
/**
 * What the browser does for an arrow key in a radio group: the next (or previous) radio button of
 * the group gets the focus and is checked, with a click event (Chrome's simulated click; React
 * reads the change of a radio button from it). Space on a focused radio button is the same click.
 */
const arrow = async (page, step) => {
    const list = radios(page);
    const next = list[(list.indexOf(document.activeElement) + step + list.length) % list.length];
    await act(async () => {
        next.focus();
        next.click();
    });
    return next;
};
const space = async () => {
    await act(async () => document.activeElement.click());
};

test('ChoiceCards is a fieldset of native radio buttons, each card a label named by its title', async () => {
    const page = await render(createElement(Choice, { calls: [] }));
    const fieldset = page.querySelector('fieldset.rw-choices');
    expect(fieldset.querySelector('legend').textContent).toBe('What runs your application?');
    const list = radios(page);
    expect(list.map(radio => [radio.name, radio.value, radio.checked])).toEqual([['runtime', 'go', true], ['runtime', 'rust', false], ['runtime', 'bun', false]]);
    // The card is the label of its radio button; the name is the title, the lines and the reason describe it.
    list.forEach(radio => expect(radio.closest('label').getAttribute('for')).toBe(radio.id));
    const named = radio => document.getElementById(radio.getAttribute('aria-labelledby')).textContent;
    const described = radio => radio.getAttribute('aria-describedby').split(' ').map(id => document.getElementById(id).textContent);
    expect(list.map(named)).toEqual(['Go', 'Rust', 'Bun']);
    expect(described(list[0])).toEqual(['DetectedReady: 1.27.4']);
    expect(described(list[1])).toEqual(['Not installed', 'Install Rust first.']);
    // The unavailable option is not disabled: it stays focusable and says why.
    expect([list[1].disabled, list[1].getAttribute('aria-disabled')]).toEqual([false, 'true']);
    expect(list[0].hasAttribute('aria-disabled')).toBe(false);
    // "Install" is a sibling after the card, never inside its label.
    const install = byText(page, 'button', 'Install');
    expect(install.closest('label')).toBeNull();
    expect(install.closest('.rw-choice')).toBe(list[1].closest('.rw-choice'));
    expect(list[1].closest('label').nextElementSibling.contains(install)).toBe(true);
    expect(page.querySelector('[data-rw-choice="rust"]').className).toBe('rw-choice rw-choice--unavailable');
    expect(page.querySelector('[data-rw-choice="go"]').className).toBe('rw-choice rw-choice--checked');
    // No role of its own: the native elements carry the semantics.
    expect(page.querySelectorAll('[role]')).toHaveLength(0);
});

test('ChoiceCards by keyboard: arrows select, an unavailable option keeps the focus and is not selected, Space too', async () => {
    const calls = [];
    const page = await render(createElement(Choice, { calls }));
    await act(async () => radios(page)[0].focus());
    // Down to Rust: the browser checks it, the group puts Go back, the focus stays on Rust.
    let focused = await arrow(page, 1);
    expect(focused.value).toBe('rust');
    expect(document.activeElement).toBe(focused);
    expect(calls).toEqual([]);
    expect(radios(page).map(radio => radio.checked)).toEqual([true, false, false]);
    // Its reason is what it is described by.
    expect(document.getElementById(focused.getAttribute('aria-describedby').split(' ')[1]).textContent).toBe('Install Rust first.');
    // Space on it: the same.
    await space();
    expect(calls).toEqual([]);
    expect(radios(page).map(radio => radio.checked)).toEqual([true, false, false]);
    expect(document.activeElement).toBe(focused);
    // Down again: Bun is available and selected.
    focused = await arrow(page, 1);
    expect(focused.value).toBe('bun');
    expect(calls).toEqual(['bun']);
    expect(radios(page).map(radio => radio.checked)).toEqual([false, false, true]);
    // Up skips nothing: back on Rust, still not selected; up again selects Go.
    await arrow(page, -1);
    expect(calls).toEqual(['bun']);
    expect(radios(page).map(radio => radio.checked)).toEqual([false, false, true]);
    await arrow(page, -1);
    expect(calls).toEqual(['bun', 'go']);
    // Space on the checked option changes nothing.
    await space();
    expect(calls).toEqual(['bun', 'go']);
    // A click on the unavailable card (its label) does not select it either.
    await click(page.querySelector('[data-rw-choice="rust"] label'));
    expect(calls).toEqual(['bun', 'go']);
    expect(radios(page).map(radio => radio.checked)).toEqual([true, false, false]);
});

test('ChoiceCards: a stored value that is unavailable shows as chosen, with its reason; description and error describe the group', async () => {
    const page = await render(createElement(ChoiceCards, {
        legend: 'Runtime', name: 'rt', value: 'rust', options: RUNTIMES, onChange: () => null, description: 'Detected runtimes come first.', error: 'Choose a runtime.',
    }));
    expect(radios(page).map(radio => radio.checked)).toEqual([false, true, false]);
    expect(page.querySelector('[data-rw-choice="rust"]').className).toBe('rw-choice rw-choice--checked rw-choice--unavailable');
    const fieldset = page.querySelector('fieldset');
    expect(fieldset.getAttribute('aria-describedby').split(' ').map(id => document.getElementById(id).textContent)).toEqual(['Detected runtimes come first.', 'Choose a runtime.']);
    // A value no option has: nothing is checked, and nothing breaks.
    await render(createElement(ChoiceCards, { legend: 'Runtime', name: 'rt', value: 'zig', options: RUNTIMES, onChange: () => null }));
    expect(radios(page).some(radio => radio.checked)).toBe(false);
});

// NumberField and CodeField -------------------------------------------------------------------

test('NumberField shows its range, what 0 means and its help, tied to the input; the unit only when given', async () => {
    let page = await render(createElement(NumberField, {
        name: 'proxyTimeout', label: 'Proxy timeout', unit: 's', min: 10, max: 3600, zeroLabel: true, description: 'How long nginx waits.', fullDescription: 'The long help.',
    }));
    const input = page.querySelector('input');
    expect([input.getAttribute('inputmode'), input.getAttribute('autocomplete'), input.getAttribute('spellcheck')]).toEqual(['numeric', 'off', 'false']);
    // Number fields follow the direction of the form (no dir of their own).
    expect(input.hasAttribute('dir')).toBe(false);
    const help = document.getElementById(input.getAttribute('aria-describedby'));
    expect(Array.from(help.querySelectorAll('.rw-field-help__part')).map(part => part.textContent)).toEqual([
        'Ui.rangeBetween {"min":"10","max":"3,600"}', 'Ui.zeroUnlimited', 'How long nginx waits.',
    ]);
    expect(page.querySelector('[data-suffix]').textContent).toBe('s');
    expect(page.querySelector('[data-full-description]').textContent).toBe('The long help.');
    expect(page.querySelector('[data-field]').getAttribute('data-size')).toBe('md');
    // A label that names the unit already gets none; without both bounds there is no range; a zero text of its own.
    page = await render(createElement(NumberField, { name: 'interval', label: 'Check interval (seconds)', min: 5, zeroLabel: '0 = off' }));
    expect(page.querySelector('[data-suffix]')).toBeNull();
    expect(Array.from(page.querySelectorAll('.rw-field-help__part')).map(part => part.textContent)).toEqual(['0 = off']);
    page = await render(createElement(NumberField, { name: 'tasks', label: 'Processes' }));
    expect(page.querySelector('input').hasAttribute('aria-describedby')).toBe(false);
    // The numbers of the range are in the panel's language.
    fmt.setLocale('de-DE');
    page = await render(createElement(NumberField, { name: 'm', label: 'Memory', min: 0, max: 65536 }));
    expect(page.querySelector('.rw-field-help__part').textContent).toBe('Ui.rangeBetween {"min":"0","max":"65.536"}');
});

test('CodeField is monospace, left to right, without spell check or translation, also as a text area', async () => {
    let page = await render(createElement(CodeField, { name: 'startCmd', label: 'Start command', placeholder: './bin/app', description: 'Runs in the application root.' }));
    const input = page.querySelector('input');
    expect([input.getAttribute('dir'), input.getAttribute('spellcheck'), input.getAttribute('autocorrect'), input.getAttribute('autocapitalize'), input.getAttribute('translate')])
        .toEqual(['ltr', 'false', 'off', 'none', 'no']);
    expect(input.getAttribute('placeholder')).toBe('./bin/app');
    expect(page.querySelector('[data-field]').className).toBe('rw-code-field');
    expect(page.querySelector('[data-field]').getAttribute('data-size')).toBe('fill');
    page = await render(createElement(CodeField, { name: 'staticPaths', label: 'Static paths', multiline: true, className: 'rw-extra', inputProps: { rows: 3 } }));
    const area = page.querySelector('textarea');
    expect([area.getAttribute('dir'), area.getAttribute('rows')]).toEqual(['ltr', '3']);
    expect(page.querySelector('[data-field]').className).toBe('rw-code-field rw-extra');
});

// SwitchRow -----------------------------------------------------------------------------------

test('SwitchRow: the title names the switch, the description describes it, the fields show while it is on', async () => {
    const calls = [];
    const Row = () => {
        const [on, setOn] = useState(false);
        return createElement(SwitchRow, {
            title: 'Deployment history', description: 'Keep a record of every deployment.', checked: on, onChange: next => {
                calls.push(next);
                setOn(next);
            },
        }, createElement('input', { name: 'history_limit' }));
    };
    const page = await render(createElement(Row));
    const box = page.querySelector('input[type="checkbox"]');
    expect(box.closest('label').textContent).toBe('Deployment history');
    expect(document.getElementById(box.getAttribute('aria-describedby')).textContent).toBe('Keep a record of every deployment.');
    expect(page.querySelector('[name="history_limit"]')).toBeNull();
    await click(box);
    expect(calls).toEqual([true]);
    expect(page.querySelector('.rw-switch-row__fields [name="history_limit"]')).not.toBeNull();
    await click(page.querySelector('input[type="checkbox"]'));
    expect(calls).toEqual([true, false]);
    expect(page.querySelector('[name="history_limit"]')).toBeNull();
});

test('SwitchRow with a reason is off for input and says why as text, which also describes it', async () => {
    const page = await render(createElement(SwitchRow, {
        title: 'Install automatically', checked: false, onChange: () => null, disabledReason: 'Turn on the update check first.',
    }));
    const box = page.querySelector('input[type="checkbox"]');
    expect(box.disabled).toBe(true);
    expect(page.querySelector('.rw-reason').textContent).toBe('Turn on the update check first.');
    expect(box.getAttribute('aria-describedby').split(' ').map(id => document.getElementById(id).textContent)).toEqual(['Turn on the update check first.']);
    // Without description and reason the switch is described by nothing.
    await render(createElement(SwitchRow, { title: 'Backups', checked: true, onChange: () => null }));
    expect(page.querySelector('input[type="checkbox"]').hasAttribute('aria-describedby')).toBe(false);
});

// EventPicker ---------------------------------------------------------------------------------

const EVENTS = ['deploy_started', 'deploy_succeeded', 'deploy_failed', 'health_restart', 'app_crashed', 'memory_high', 'disk_low'];
const GROUPS = [
    { key: 'deploy', title: 'Deployments', events: ['deploy_started', 'deploy_succeeded', 'deploy_failed'] },
    { key: 'health', title: 'Health check', events: ['health_restart', 'health_recovered'] },
    { key: 'none', title: 'Nothing offered', events: ['schedule_failed'] },
];

test('pickEvent keeps what the picker does not offer; groupEvents keeps the order and puts the rest last', () => {
    expect(pickEvent(['deploy_failed', 'app_task'], 'cpu_high', true)).toEqual(['deploy_failed', 'app_task', 'cpu_high']);
    expect(pickEvent(['deploy_failed', 'app_task'], 'deploy_failed', false)).toEqual(['app_task']);
    expect(pickEvent(['deploy_failed'], 'deploy_failed', true)).toEqual(['deploy_failed']);
    expect(pickEvent(null, 'deploy_failed', true)).toEqual(['deploy_failed']);
    expect(groupEvents(EVENTS, GROUPS)).toEqual([
        { key: 'deploy', title: 'Deployments', events: ['deploy_started', 'deploy_succeeded', 'deploy_failed'] },
        { key: 'health', title: 'Health check', events: ['health_restart'] },
        { key: 'other', title: null, events: ['app_crashed', 'memory_high', 'disk_low'] },
    ]);
    expect(groupEvents(EVENTS)).toEqual([{ key: 'all', title: null, events: EVENTS }]);
    expect(groupEvents([], GROUPS)).toEqual([]);
    // An event that two groups name is in the first one only.
    expect(groupEvents(['deploy_failed'], [{ key: 'a', title: 'A', events: ['deploy_failed'] }, { key: 'b', title: 'B', events: ['deploy_failed'] }]))
        .toEqual([{ key: 'a', title: 'A', events: ['deploy_failed'] }]);
});

test('EventPicker is a fieldset of checkboxes in groups of their own, with shortcuts that select exactly their events', async () => {
    const calls = [];
    const Picker = () => {
        const [value, setValue] = useState(['deploy_failed', 'app_task']);
        return createElement(EventPicker, {
            value, events: EVENTS, groups: GROUPS, onChange: next => {
                calls.push(next);
                setValue(next);
            },
            shortcuts: [{ key: 'failures', label: 'Failures only', events: ['deploy_failed', 'app_crashed', 'schedule_failed'] }],
        });
    };
    const page = await render(createElement(Picker));
    const outer = page.querySelector('fieldset.rw-events');
    expect(outer.querySelector('legend').textContent).toBe('Ui.webhook.events');
    expect(Array.from(outer.querySelectorAll('fieldset.rw-events__group > legend')).map(legend => legend.textContent)).toEqual(['Deployments', 'Health check']);
    const boxes = () => Array.from(page.querySelectorAll('input[type="checkbox"]'));
    expect(boxes().map(box => [box.closest('label').textContent, box.checked])).toEqual([
        ['Operations.events.deploy_started', false], ['Operations.events.deploy_succeeded', false], ['Operations.events.deploy_failed', true],
        ['Operations.events.health_restart', false],
        ['Operations.events.app_crashed', false], ['Operations.events.memory_high', false], ['Operations.events.disk_low', false],
    ]);
    // The group without a title is not a fieldset.
    expect(page.querySelectorAll('fieldset')).toHaveLength(3);
    await click(boxes()[3]);
    expect(calls[0]).toEqual(['deploy_failed', 'app_task', 'health_restart']);
    await click(boxes()[2]);
    expect(calls[1]).toEqual(['app_task', 'health_restart']);
    await click(byText(page, 'button', 'Failures only'));
    // Only offered events: schedule_failed is not offered here.
    expect(calls[2]).toEqual(['deploy_failed', 'app_crashed']);
    expect(boxes().filter(box => box.checked).map(box => box.closest('label').textContent)).toEqual(['Operations.events.deploy_failed', 'Operations.events.app_crashed']);
});

test('EventPicker without groups is one list under its own legend; disabled turns every box off', async () => {
    const page = await render(createElement(EventPicker, { value: [], events: ['deploy_failed', 'disk_low'], legend: 'Server events', onChange: () => null, disabled: true }));
    expect(page.querySelector('legend').textContent).toBe('Server events');
    expect(page.querySelectorAll('fieldset')).toHaveLength(1);
    expect(Array.from(page.querySelectorAll('input[type="checkbox"]')).map(box => box.disabled)).toEqual([true, true]);
});

// WebhookFields -------------------------------------------------------------------------------

test('testResultText words a delivery and a failure with the existing texts', () => {
    const translate = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);
    expect(testResultText(translate, { ok: true, status: 204 })).toBe('Operations.testNotificationOk {"status":"204"}');
    expect(testResultText(translate, { ok: true })).toBe('Operations.testNotificationOk {"status":"200"}');
    expect(testResultText(translate, { ok: false, error: 'HTTP 404' })).toBe('Operations.testNotificationFailed: HTTP 404');
    expect(testResultText(translate, { ok: false })).toBe('Operations.testNotificationFailed');
    expect(testResultText(translate, null)).toBe('');
});

test('WebhookFields: off shows the switch only; on: format, endpoint, test, secret; names follow the prefix', async () => {
    const onTest = mock(() => null);
    let page = await render(createElement(WebhookFields, { values: { notifications: false }, onChange: () => null, onTest }));
    expect(Array.from(page.querySelectorAll('[data-field]')).map(field => field.getAttribute('data-field'))).toEqual(['notifications']);
    expect(page.textContent).toBe('Operations.notificationsOperations.notificationsHint');

    page = await render(createElement(WebhookFields, {
        values: { srv_notifications: true, srv_notification_format: 'telegram', srv_notification_url: '' }, prefix: 'srv_', onChange: () => null, onTest,
        enableLabel: 'Settings.serverNotifications', enableHint: null,
    }));
    expect(Array.from(page.querySelectorAll('[data-field]')).map(field => field.getAttribute('data-field'))).toEqual([
        'srv_notifications', 'srv_notification_format', 'srv_notification_url', 'srv_notification_secret',
    ]);
    expect(page.querySelector('[data-field="srv_notifications"]').textContent).toBe('Settings.serverNotifications');
    expect(Array.from(page.querySelectorAll('option')).map(option => option.textContent)).toEqual([
        'Operations.formats.generic', 'Operations.formats.slack', 'Operations.formats.discord', 'Operations.formats.telegram',
        'Operations.formats.teams', 'Operations.formats.google_chat', 'Operations.formats.ntfy',
    ]);
    // The endpoint is a code field, with the Telegram hint and the format's example.
    const url = page.querySelector('[data-field="srv_notification_url"]');
    expect(url.className).toBe('rw-code-field');
    expect(url.getAttribute('data-required')).toBe('');
    expect(url.querySelector('input').getAttribute('dir')).toBe('ltr');
    expect(url.querySelector('input').getAttribute('inputmode')).toBe('url');
    expect(url.querySelector('input').getAttribute('placeholder')).toContain('api.telegram.org');
    expect(url.textContent).toContain('Operations.telegramUrlHint');
    // Without an endpoint the test says why, as text next to the button.
    const test = byText(page, 'button', 'Operations.testNotificationUi.webhook.needsUrl');
    expect([test.disabled, test.getAttribute('aria-disabled'), test.getAttribute('data-icon')]).toEqual([true, 'true', 'send']);
    expect(page.querySelector('.rw-reason').textContent).toBe('Ui.webhook.needsUrl');
    // The secret: no generator, no strength meter, never filled in by the browser; no stored one to keep or remove.
    const secret = page.querySelector('[data-field="srv_notification_secret"]');
    expect([secret.getAttribute('data-generate'), secret.getAttribute('data-meter'), secret.querySelector('input').getAttribute('autocomplete')]).toEqual(['false', 'false', 'new-password']);
    expect(secret.textContent).toContain('Operations.secretHint');
    expect(page.querySelector('[data-field="srv_clear_notification_secret"]')).toBeNull();
});

test('WebhookFields: the test runs with an endpoint, its result is a badge without a role and is said once', async () => {
    const onTest = mock(() => null);
    const props = { values: { notifications: true, notification_format: 'generic', notification_url: 'https://hooks.example.com/x' }, onChange: () => null, onTest };
    const page = await render(createElement(PageShell, null, createElement(WebhookFields, props)));
    const test = () => page.querySelector('[data-icon="send"]');
    expect(test().disabled).toBeFalsy();
    expect(page.querySelector('.rw-reason')).toBeNull();
    await click(test());
    expect(onTest).toHaveBeenCalledTimes(1);
    // While it runs: loading, and a second press does nothing.
    await render(createElement(PageShell, null, createElement(WebhookFields, { ...props, testing: true })));
    expect(test().getAttribute('data-state')).toBe('loading');
    await click(test());
    expect(onTest).toHaveBeenCalledTimes(1);
    const result = { ok: false, error: 'HTTP 404' };
    await render(createElement(PageShell, null, createElement(WebhookFields, { ...props, testResult: result })));
    const badge = page.querySelector('[data-status]');
    expect([badge.getAttribute('data-status'), badge.textContent, badge.getAttribute('role')]).toEqual(['danger', 'Operations.testNotificationFailed: HTTP 404', null]);
    expect(live(page).textContent).toBe('Operations.testNotificationFailed: HTTP 404');
    // The same result again is not said again; a new one is.
    await render(createElement(PageShell, null, createElement(WebhookFields, { ...props, testResult: result, hasSecret: true })));
    await wait(0);
    const said = live(page).textContent;
    await render(createElement(PageShell, null, createElement(WebhookFields, { ...props, testResult: { ok: true, status: 204 } })));
    expect(live(page).textContent).toBe('Operations.testNotificationOk {"status":"204"}');
    expect(said).toBe('Operations.testNotificationFailed: HTTP 404');
    // Blocked: the reason of the caller.
    await render(createElement(PageShell, null, createElement(WebhookFields, { ...props, blockedReason: 'Save first.' })));
    expect(page.querySelector('.rw-reason').textContent).toBe('Save first.');
});

test('WebhookFields with a stored secret: kept while empty, replaced when typed, removed with the box, which empties the field', async () => {
    const changes = [];
    const values = { notifications: true, notification_url: 'https://hooks.example.com/x', clear_notification_secret: false };
    let page = await render(createElement(WebhookFields, { values, hasSecret: true, onChange: (name, value) => changes.push([name, value]), onTest: () => null }));
    expect(page.querySelector('[data-field="notification_secret"]').textContent).toContain('Operations.secretKept');
    const remove = page.querySelector('[data-field="clear_notification_secret"] input');
    expect(remove.closest('label').textContent).toBe('Operations.clear_notification_secret');
    await click(remove);
    expect(changes).toEqual([['notification_secret', '']]);
    page = await render(createElement(WebhookFields, { values: { ...values, clear_notification_secret: true }, hasSecret: true, onChange: () => null, onTest: () => null }));
    expect(page.querySelector('[data-field="notification_secret"]')).toBeNull();
    expect(page.querySelector('[data-field="clear_notification_secret"]')).not.toBeNull();
    // A removal that is ticked without a stored secret means nothing.
    page = await render(createElement(WebhookFields, { values: { ...values, clear_notification_secret: true }, onChange: () => null, onTest: () => null }));
    expect(page.querySelector('[data-field="notification_secret"]')).not.toBeNull();
    // The event picker goes inside the "on" part.
    page = await render(createElement(WebhookFields, { values, onChange: () => null, onTest: () => null }, createElement('div', { 'data-picker': '' })));
    expect(page.querySelector('.rw-webhook__fields [data-picker]')).not.toBeNull();
});

// LogViewer -----------------------------------------------------------------------------------

test('LogViewer: English technical text in a focusable, named region that follows the end; wrap, copy and download', async () => {
    const onDownload = mock(() => null);
    const page = await render(createElement(LogViewer, { text: 'line 1\nline 2', live: true, onDownload }));
    const out = page.querySelector('pre');
    expect(out.textContent).toBe('line 1\nline 2');
    expect([out.getAttribute('dir'), out.getAttribute('lang'), out.getAttribute('translate'), out.getAttribute('tabindex'), out.getAttribute('role')])
        .toEqual(['ltr', 'en', 'no', '0', 'region']);
    expect(document.getElementById(out.getAttribute('aria-labelledby')).textContent).toBe('Domain.logs.title');
    expect([out.getAttribute('data-autoscroll'), out.getAttribute('data-cursor'), out.getAttribute('data-wide')]).toEqual(['true', 'true', 'true']);
    expect(out.className).toBe('rw-log__output rw-focusable');
    const viewer = page.querySelector('.rw-log');
    expect(viewer.className).toBe('rw-log rw-log--md');
    // Wrap lines: on by default, off with the box.
    const wrap = page.querySelector('input[type="checkbox"]');
    expect([wrap.checked, wrap.closest('label').textContent]).toEqual([true, 'Task.logs.wrap']);
    await click(wrap);
    expect(viewer.className).toBe('rw-log rw-log--md rw-log--nowrap');
    expect(byText(page, 'button', 'Ui.copy')).not.toBeUndefined();
    await click(byText(page, 'button', 'Domain.logs.download'));
    expect(onDownload).toHaveBeenCalledTimes(1);
});

test('LogViewer without text says so in the page language, offers nothing to copy; wrap can be the caller\'s', async () => {
    const changes = [];
    const page = await render(createElement(LogViewer, { text: '', wrap: false, onWrapChange: next => changes.push(next), height: 'sm', label: 'Build log' }));
    const out = page.querySelector('pre');
    expect(out.textContent).toBe('Common.logEmpty');
    expect([out.getAttribute('lang'), out.getAttribute('dir'), out.getAttribute('translate'), out.getAttribute('data-cursor')]).toEqual([null, 'auto', null, 'false']);
    expect(document.getElementById(out.getAttribute('aria-labelledby')).textContent).toBe('Build log');
    expect(byText(page, 'button', 'Ui.copy')).toBeUndefined();
    expect(page.querySelector('.rw-log').className).toBe('rw-log rw-log--sm rw-log--nowrap');
    await click(page.querySelector('input[type="checkbox"]'));
    expect(changes).toEqual([true]);
    // Controlled: the caller decides.
    expect(page.querySelector('.rw-log').className).toBe('rw-log rw-log--sm rw-log--nowrap');
});

// ProgressDrawer ------------------------------------------------------------------------------

const RUNNING = { state: 'running', queued_at: '2026-12-15T10:00:00Z', started_at: '2026-12-15T10:00:05Z', finished_at: null, message: null };
const DONE = { ...RUNNING, state: 'succeeded', finished_at: '2026-12-15T10:02:15Z' };
const FAILED = { ...RUNNING, state: 'failed', finished_at: '2026-12-15T10:00:47Z', message: 'go: cannot find main module' };

test('jobPhase, progressSteps and elapsedSeconds', () => {
    expect([null, {}, { state: '' }, { state: 'none' }, { state: 'queued' }, RUNNING, DONE, FAILED, { state: 'paused' }].map(jobPhase))
        .toEqual(['none', 'none', 'none', 'none', 'queued', 'running', 'succeeded', 'failed', 'unknown']);
    expect(progressSteps(null, { title: 'Build & restart' })).toEqual([]);
    expect(progressSteps(RUNNING, { title: 'Build & restart' })).toEqual([{ key: 'job', title: 'Build & restart', status: 'running', textKey: 'Common.job.running' }]);
    expect(progressSteps({ state: 'queued' }, { title: 'T' })[0]).toEqual({ key: 'job', title: 'T', status: 'not_started', textKey: 'Common.job.queued' });
    expect(progressSteps(DONE, { title: 'T' })[0].status).toBe('done');
    expect(progressSteps(FAILED, { title: 'T' })[0].status).toBe('error');
    expect(progressSteps({ state: 'paused' }, { title: 'T' })[0]).toEqual({ key: 'job', title: 'T', status: 'warning', textKey: null });
    const phases = [{ key: 'build', title: 'Build', status: 'done' }, { key: 'switch', title: 'Switch', status: 'running' }];
    expect(progressSteps(RUNNING, { steps: phases, title: 'T' })).toBe(phases);
    // From the start (or the queueing) to the end, or to now while it runs.
    expect(elapsedSeconds(DONE)).toBe(130);
    expect(elapsedSeconds(FAILED)).toBe(42);
    expect(elapsedSeconds(RUNNING, Date.parse('2026-12-15T10:01:05Z'))).toBe(60);
    expect(elapsedSeconds({ state: 'queued', queued_at: '2026-12-15T10:00:00Z' }, Date.parse('2026-12-15T10:00:03Z'))).toBe(3);
    expect(elapsedSeconds({ ...DONE, finished_at: null })).toBeNull();
    expect(elapsedSeconds({ state: 'running' })).toBeNull();
    expect(elapsedSeconds(null)).toBeNull();
    // A clock behind the server is not a negative time.
    expect(elapsedSeconds(RUNNING, Date.parse('2026-12-15T10:00:00Z'))).toBe(0);
});

test('ProgressDrawer shows the steps, the time and the log of a running job, says that closing does not stop it, and holds the live region', async () => {
    const onClose = mock(() => null);
    const page = await render(createElement(PageShell, null, createElement(ProgressDrawer, {
        isOpen: true, title: 'Deployment progress', stepTitle: 'Build & restart', job: { ...RUNNING, started_at: new Date(Date.now() - 5000).toISOString() }, log: 'go build ./...', onClose,
    })));
    const drawer = page.querySelector('aside');
    // A plain drawer at the end of the page, not the library's progress mode.
    expect([drawer.getAttribute('data-placement'), drawer.getAttribute('data-progress-mode'), drawer.className, drawer.getAttribute('data-rw-progress')])
        .toEqual(['right', 'false', 'rw-overlay', 'running']);
    expect(drawer.querySelector('h2').textContent).toBe('Deployment progress');
    const steps = drawer.querySelectorAll('[data-step]');
    expect(Array.from(steps).map(step => [step.getAttribute('data-step'), step.getAttribute('role'), step.textContent])).toEqual([['running', 'listitem', 'Build & restartCommon.job.running']]);
    expect(steps[0].parentNode.getAttribute('role')).toBe('list');
    // The step's status text is a Status without a role: it does not speak by itself.
    expect(steps[0].querySelector('[data-status]').hasAttribute('role')).toBe(false);
    expect(drawer.textContent).toContain('Task.progress.keepsRunning');
    expect(drawer.querySelector('[data-rw-elapsed]').textContent).toMatch(/^Task\.progress\.elapsed \{"time":"\u2068\d(\.\d)? sec\u2069"\}$/);
    const out = drawer.querySelector('pre');
    expect([out.textContent, out.getAttribute('data-cursor')]).toEqual(['go build ./...', 'true']);
    // The drawer holds the live region while it is open: the page's own is not the one that speaks.
    expect(drawer.querySelector('[data-rw-live]')).not.toBeNull();
    expect(page.querySelectorAll('[data-rw-live]')).toHaveLength(2);
    // The elapsed time ticks while the job runs.
    const before = drawer.querySelector('[data-rw-elapsed]').textContent;
    await wait(1100);
    expect(drawer.querySelector('[data-rw-elapsed]').textContent).not.toBe(before);
    // No "View full log" without a target; Close is the drawer's own.
    expect(byText(drawer, 'button', 'Task.progress.viewLog')).toBeUndefined();
    await click(drawer.querySelector('[data-rw-close]'));
    expect(onClose).toHaveBeenCalledTimes(1);
});

test('ProgressDrawer does not close by itself when the job ends, and ends with the result and its actions', async () => {
    const onClose = mock(() => null);
    const onViewLog = mock(() => null);
    const props = {
        isOpen: true, title: 'Deployment progress', stepTitle: 'Build & restart', log: 'ok', onClose, onViewLog,
        succeeded: 'The build finished and the application was restarted.', actions: createElement(Button, { onClick: () => null }, 'Open site'),
    };
    const page = await render(createElement(ProgressDrawer, { ...props, job: RUNNING }));
    await render(createElement(ProgressDrawer, { ...props, job: DONE }));
    await wait(50);
    const drawer = page.querySelector('aside');
    expect(drawer).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(drawer.getAttribute('data-rw-progress')).toBe('succeeded');
    expect(drawer.querySelector('[data-step]').getAttribute('data-step')).toBe('done');
    expect(drawer.textContent).not.toContain('Task.progress.keepsRunning');
    expect(drawer.querySelector('[data-rw-result="succeeded"] [data-status="success"]').textContent).toBe('The build finished and the application was restarted.');
    expect(drawer.querySelector('[data-rw-elapsed]').textContent).toBe('Task.progress.elapsed {"time":"\u20682 min 10 sec\u2069"}');
    expect(drawer.querySelector('pre').getAttribute('data-cursor')).toBe('false');
    // The closing actions: View full log, the caller's, Close last.
    expect(Array.from(drawer.querySelectorAll('.rw-progress__actions button')).map(button => button.textContent)).toEqual(['Task.progress.viewLog', 'Open site', 'Common.close']);
    await click(byText(drawer, 'button', 'Task.progress.viewLog'));
    expect(onViewLog).toHaveBeenCalledTimes(1);
    // Failed: the failure and the job's message, of unknown language.
    await render(createElement(ProgressDrawer, { ...props, job: FAILED }));
    const failed = page.querySelector('[data-rw-result="failed"]');
    expect(failed.querySelector('[data-status="danger"]').textContent).toBe('Task.progress.failed');
    const message = failed.querySelector('pre');
    expect([message.textContent, message.getAttribute('dir'), message.getAttribute('lang')]).toEqual(['go: cannot find main module', 'auto', null]);
    expect(page.querySelector('[data-rw-result="succeeded"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    // Closed by its owner: gone, and no live region is left behind.
    await render(createElement(ProgressDrawer, { ...props, job: FAILED, isOpen: false }));
    expect(page.querySelector('aside')).toBeNull();
    expect(page.querySelector('[data-rw-live]')).toBeNull();
});

test('ProgressDrawer shows the "no job" text when the action started no job, without steps, time or log', async () => {
    const onClose = mock(() => null);
    const page = await render(createElement(ProgressDrawer, { isOpen: true, title: 'Restart', job: null, log: '', onClose, onViewLog: () => null }));
    const drawer = page.querySelector('aside');
    expect(drawer.getAttribute('data-rw-progress')).toBe('none');
    expect(drawer.querySelector('[data-rw-result="none"]').textContent).toBe('Task.progress.noJob');
    expect(drawer.querySelector('[data-step]')).toBeNull();
    expect(drawer.querySelector('[data-rw-elapsed]')).toBeNull();
    expect(drawer.querySelector('pre')).toBeNull();
    // Nothing to read: no "View full log"; Close stays.
    expect(Array.from(drawer.querySelectorAll('.rw-progress__actions button')).map(button => button.textContent)).toEqual(['Common.close']);
    // The same for a job object that says "none"; and the text can be the caller's.
    await render(createElement(ProgressDrawer, { isOpen: true, title: 'Restart', job: { state: 'none' }, onClose, noJob: 'Nothing ran.' }));
    expect(page.querySelector('[data-rw-result="none"]').textContent).toBe('Nothing ran.');
    // Reported phases replace the one step.
    await render(createElement(ProgressDrawer, {
        isOpen: true, title: 'Switch', job: RUNNING, onClose, steps: [
            { key: 'build', title: 'Build', status: 'done', text: 'Done' }, { key: 'switch', title: 'Switch', status: 'running' },
        ],
    }));
    expect(Array.from(page.querySelectorAll('[data-step]')).map(step => [step.getAttribute('data-step'), step.textContent])).toEqual([['done', 'BuildDone'], ['running', 'Switch']]);
    expect(onClose).not.toHaveBeenCalled();
});
