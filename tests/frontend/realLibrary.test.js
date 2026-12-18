// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';

// Runway's components on the real Plesk UI Library, where the library's own behaviour is the
// risk (docs/UI-REDESIGN.md section 9.7): which role Status sets, what a disabled Button with a
// tooltip renders, where a Dialog puts the focus and its buttons, what a menu item is.
const library = await loadLibrary();
const real = {};
['Alert', 'Button', 'Checkbox', 'Cuttable', 'Dialog', 'Dropdown', 'ListEmptyView', 'Menu', 'MenuItem', 'Paragraph', 'Section', 'SectionItem',
    'Skeleton', 'SkeletonTabs', 'SkeletonText', 'Status', 'StatusMessage', 'Text', 'Tooltip'].forEach(name => {
    real[name] = library[name];
});
mock.module('@plesk/plesk-ext-sdk', () => sdkMock(real));
const { default: ActionMenu } = await import('../../src/frontend/ui/ActionMenu');
const { default: CodeText } = await import('../../src/frontend/ui/CodeText');
const { default: InlineNotice } = await import('../../src/frontend/ui/InlineNotice');
const { default: ConfirmAction } = await import('../../src/frontend/ui/ConfirmAction');
const { default: DisabledReason } = await import('../../src/frontend/ui/DisabledReason');
const { default: EmptyState } = await import('../../src/frontend/ui/EmptyState');
const { default: KeyValueList } = await import('../../src/frontend/ui/KeyValueList');
const { default: PageState } = await import('../../src/frontend/ui/PageState');
const { default: StatusBadge } = await import('../../src/frontend/ui/StatusBadge');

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
    // Positioning code of the library may still have a frame scheduled: let it run on this page.
    await new Promise(resolve => setTimeout(resolve, 30));
    opened.close();
    globalThis.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
});

const render = async element => {
    await act(async () => root.render(element));
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
    });
    return document.getElementById('root');
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};
/** Focus by keyboard; the library's tooltip opens a moment later. */
const focus = async element => {
    await act(async () => {
        element.focus();
        await new Promise(resolve => setTimeout(resolve, 20));
    });
};
const INTENTS = ['success', 'warning', 'danger', 'info', 'inactive', 'muted'];

test('the tests run against the library that is installed', () => {
    expect(library.version).toMatch(/^3\.\d+\.\d+/);
    expect(typeof library.Status).toBe('function');
});

test('no badge has a role: the library\'s Status would be an alert or a status', async () => {
    // What the library does by itself, and why a page of badges would talk all the time.
    let page = await render(createElement('div', null, INTENTS.map(intent => createElement(library.Status, { key: intent, intent }, intent))));
    expect(Array.from(page.querySelectorAll('.pul-status')).map(badge => badge.getAttribute('role'))).toEqual(['status', 'alert', 'alert', 'status', 'status', 'status']);

    page = await render(createElement('div', null,
        INTENTS.map(intent => createElement(StatusBadge, { key: intent, intent }, intent)),
        createElement(StatusBadge, { intent: 'info', progress: true }, 'Deploying'),
        createElement(StatusBadge, null, 'Stopped')));
    const badges = Array.from(page.querySelectorAll('.pul-status'));
    expect(badges).toHaveLength(8);
    expect(badges.map(badge => badge.getAttribute('role'))).toEqual([null, null, null, null, null, null, null, null]);
    expect(page.querySelectorAll('[role], [aria-live]')).toHaveLength(0);
    // The intent still shows, as the library's class and its icon.
    expect(badges[2].className).toContain('pul-status--danger');
    expect(badges[2].textContent).toBe('danger');
});

test('a disabled button with a reason is focusable, announced as unavailable and does nothing', async () => {
    const onClick = mock(() => null);
    const page = await render(createElement('div', null,
        createElement(DisabledReason, { reason: 'Enter a health check path first.', visible: true }, createElement(library.Button, { onClick, 'data-test': 'with-reason' }, 'Test endpoint')),
        createElement(library.Button, { disabled: true, 'data-test': 'native' }, 'Native')));
    const button = page.querySelector('[data-test="with-reason"]');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    await focus(button);
    expect(document.activeElement).toBe(button);
    await click(button);
    expect(onClick).not.toHaveBeenCalled();
    // The reason is also text next to the button, for touch and for primary actions.
    expect(button.nextElementSibling.className).toBe('rw-reason');
    expect(button.nextElementSibling.textContent).toBe('Enter a health check path first.');
    // What the library renders without a tooltip, and what DisabledReason is there to avoid.
    const native = page.querySelector('[data-test="native"]');
    expect(native.hasAttribute('disabled')).toBe(true);
    await focus(native);
    expect(document.activeElement).not.toBe(native);
});

test('the confirmation dialog has Cancel first with the focus, then the verb, and no third button', async () => {
    const onConfirm = mock(() => null);
    const onClose = mock(() => null);
    await render(createElement(ConfirmAction, {
        isOpen: true, title: 'Remove the application', consequences: ['Stopped.', 'Files are kept.'], confirmLabel: 'Remove', intent: 'danger', requireTick: true, onConfirm, onClose,
    }));
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const footer = Array.from(dialog.querySelectorAll('.pul-dialog__buttons button'));
    expect(footer.map(button => button.getAttribute('data-rw-confirm'))).toEqual(['cancel', 'confirm']);
    expect(document.activeElement).toBe(footer[0]);
    // The verb waits for the tick: unavailable, but reachable by keyboard (not natively disabled).
    expect(footer[1].getAttribute('aria-disabled')).toBe('true');
    expect(footer[1].hasAttribute('disabled')).toBe(false);
    await click(footer[1]);
    expect(onConfirm).not.toHaveBeenCalled();
    await click(dialog.querySelector('input[type="checkbox"]'));
    const verb = dialog.querySelector('[data-rw-confirm="confirm"]');
    expect(verb.getAttribute('aria-disabled')).toBeNull();
    await click(verb);
    expect(onConfirm.mock.calls).toEqual([[{ dontAskAgain: false }]]);
    await click(dialog.querySelector('[data-rw-confirm="cancel"]'));
    expect(onClose).toHaveBeenCalledTimes(1);
});

test('a blocked action of the menu can be reached with the arrow keys and says why', async () => {
    const run = mock(() => null);
    const page = await render(createElement(ActionMenu, { actions: [
        { key: 'restart', label: 'Restart', onClick: run },
        { key: 'deploy', label: 'Build & restart', onClick: run, disabledReason: 'A deployment is running.' },
    ] }));
    const toggle = page.querySelector('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await click(toggle);
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // Inside a Dropdown the library's menu is a listbox and its items are options.
    const items = () => Array.from(document.querySelectorAll('[role="option"]'));
    expect(items()).toHaveLength(2);
    expect(items()[1].textContent).toBe('Build & restartA deployment is running.');
    // The library's arrow keys skip an item that is disabled or aria-disabled: the blocked action is neither.
    expect(items()[1].getAttribute('aria-disabled')).toBeNull();
    await focus(items()[0]);
    await act(async () => items()[0].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    expect(document.activeElement).toBe(items()[1]);
    await click(items()[1]);
    expect(run).not.toHaveBeenCalled();
});

test('the buttons of a notice are plain library buttons with the touch class; only the copy icon is a ghost', async () => {
    const page = await render(createElement('div', null,
        createElement(PageState, { state: 'error', error: new Error('The privileged helper failed: exit 1'), onRetry: () => null }),
        createElement(CodeText, { copy: true }, 'go build ./...')));
    const named = text => Array.from(page.querySelectorAll('.pul-button')).find(button => button.textContent === text);
    // The library keeps its own classes and adds Runway's: 44 px below 768 px (ui/styles.js).
    expect(named('Common.retry').className.split(' ')).toEqual(expect.arrayContaining(['pul-button', 'rw-target']));
    expect(named('Ui.copyDetails').className.split(' ')).toEqual(expect.arrayContaining(['pul-button', 'rw-target']));
    // A ghost button's label has the link colour, which fails on the coloured background of a notice.
    expect(page.querySelectorAll('[role="alert"] .pul-button--ghost')).toHaveLength(0);
    const icon = page.querySelector('.rw-code-copy .pul-button');
    expect(icon.className.split(' ')).toEqual(expect.arrayContaining(['pul-button--ghost', 'rw-target-icon']));
    expect(icon.getAttribute('aria-label')).toBe('Ui.copy');
    // The notice is the library's (an alert for a danger), the details a native element inside it.
    expect(page.querySelector('.pul-status-message[role="alert"] details.rw-details > summary').textContent).toBe('Ui.technicalDetails');
    // A long message is cut by the library's Cuttable around the code block; its "Show more" is a link of the
    // library, which ui/styles.js colours as text inside rw-details__body (it is the only "a" there).
    const body = page.querySelector('.rw-details__body');
    expect(body.firstElementChild.className).toContain('pul-cuttable');
    expect(body.querySelector('.pul-cuttable__content > pre.rw-code--block')).not.toBeNull();
    expect(readFileSync(join(import.meta.dir, '..', '..', 'node_modules', '@plesk', 'ui-library', 'esm', 'components', 'Cuttable', 'Cuttable.js'), 'utf8'))
        .toMatch(/__action`,\s*children: \/\*#__PURE__\*\/_jsx\(Link, \{\s*onClick: toggle/);
});

test('copying inside a dialog keeps the hidden field and the focus inside the dialog', async () => {
    // A panel over plain HTTP: no clipboard API, the copy command on a hidden field instead.
    const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
    try {
        const seen = [];
        document.execCommand = () => {
            const field = document.querySelector('textarea');
            seen.push({ inDialog: Boolean(field.closest('[role="dialog"]')), focused: document.activeElement === field });
            return true;
        };
        await render(createElement(real.Dialog, { isOpen: true, title: 'Details', onClose: () => null },
            createElement(InlineNotice, { intent: 'danger', title: 'Ui.partFailed', details: 'HelperError: exit 1', detailsLang: 'en' })));
        const dialog = document.querySelector('[role="dialog"]');
        const copy = Array.from(dialog.querySelectorAll('.pul-button')).find(button => button.textContent === 'Ui.copyDetails');
        await focus(copy);
        expect(document.activeElement).toBe(copy);
        await click(copy);
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 20));
        });
        // The field never left the dialog (its focus trap would not let a field outside it take the focus) ...
        expect(seen).toEqual([{ inDialog: true, focused: true }]);
        expect(dialog.querySelector('[data-rw-copy="copied"]').textContent).toBe('Ui.copied');
        // ... and the focus is on the button again, inside the dialog.
        expect(document.querySelector('textarea')).toBeNull();
        expect(document.activeElement).toBe(copy);
        expect(dialog.contains(document.activeElement)).toBe(true);
    } finally {
        if (before) {
            Object.defineProperty(globalThis, 'navigator', before);
        } else {
            delete globalThis.navigator;
        }
    }
});

test('the empty view has no picture, the skeleton is hidden from assistive technology, facts are a section', async () => {
    let page = await render(createElement(EmptyState, { title: 'No scheduled tasks yet.', text: 'A task runs a command on a timer.' }));
    expect(page.querySelector('img')).toBeNull();
    expect(page.querySelector('h3').textContent).toBe('No scheduled tasks yet.');
    page = await render(createElement(PageState, { state: 'loading', skeleton: 'app' }));
    const skeletons = Array.from(page.querySelectorAll('.pul-skeleton'));
    expect(skeletons.length).toBeGreaterThan(8);
    expect(skeletons.every(node => node.closest('[aria-hidden="true"]'))).toBe(true);
    expect(page.querySelector('[aria-busy="true"]')).not.toBeNull();
    page = await render(createElement(KeyValueList, { items: [{ key: 'runtime', label: 'Runtime', value: 'Go' }, { key: 'port', label: 'Port', value: null }] }));
    expect(Array.from(page.querySelectorAll('.pul-section-item')).map(item => [item.querySelector('.pul-section-item__title').textContent, item.querySelector('.pul-section-item__value').textContent]))
        .toEqual([['Runtime', 'Go'], ['Port', '\u2013Ui.notAvailable']]);
});
