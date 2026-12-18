// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';
import * as fmt from '../../src/frontend/lib/fmt';
import { k } from '../../src/frontend/lib/keys';

// The shared components of src/frontend/ui (docs/UI-REDESIGN.md section 9.4), one render test
// each, on the stand-ins of sdk-mock.js. What depends on the real library (a badge without a
// role, a disabled button that stays focusable) is in realLibrary.test.js.
// True while a test stands for the library's closing animation: its Overlay keeps a closed dialog's content for 300 ms.
let dialogClosing = false;
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    // Texts as "key" or "key {params}", so that a test reads what was translated with what.
    Translate: ({ content, params }) => createElement('span', null, params ? `${content} ${JSON.stringify(params)}` : content),
    // The props a component sets on a library component, readable in the markup.
    Text: ({ children, component = 'span', className, dir, lang, translate, intent }) =>
        createElement(component, { className, dir, lang, translate, 'data-intent': intent }, children),
    Status: ({ children, intent, progress, role }) => createElement('span', { 'data-status': intent, 'data-progress': String(Boolean(progress)), role }, children),
    Tooltip: ({ title, children }) => createElement('span', { 'data-tooltip': typeof title === 'string' ? title : '' }, children),
    Button: ({ children, component, to, onClick, disabled, tooltip, icon, state, intent, ghost, className, autoFocus, 'aria-label': label, 'aria-disabled': ariaDisabled, 'aria-describedby': describedBy, 'data-rw-confirm': confirm }) => (component
        ? createElement(component, { to, className }, children)
        : createElement('button', {
            onClick, disabled, className, 'aria-label': label, 'aria-disabled': ariaDisabled, 'aria-describedby': describedBy, 'data-rw-confirm': confirm,
            'data-icon': icon, 'data-state': state, 'data-intent': intent, 'data-ghost': ghost ? '' : undefined, 'data-autofocus': autoFocus ? '' : undefined, 'data-tooltip': tooltip ? '' : undefined,
        }, children, tooltip ? createElement('span', { 'data-tooltip-text': '' }, tooltip) : null)),
    // A link styled as a button keeps the button's class.
    RouterLink: ({ to, className, children }) => createElement('a', { href: to, className }, children),
    // As the library: no cancel button of its own when cancelButton is false; Esc and the close icon call onClose.
    Dialog: ({ isOpen, title, children, buttons, cancelButton, onClose }) => (isOpen || dialogClosing ? createElement('div', { role: 'dialog', 'data-own-cancel': String(cancelButton !== false) },
        createElement('h2', null, title), children, createElement('footer', null, buttons),
        createElement('button', { 'data-close': '', onClick: () => onClose && onClose() })) : null),
}));
const { default: ActionMenu } = await import('../../src/frontend/ui/ActionMenu');
const { useAnnounce } = await import('../../src/frontend/ui/announcer');
const { default: CodeText, copyText } = await import('../../src/frontend/ui/CodeText');
const { default: ConfirmAction } = await import('../../src/frontend/ui/ConfirmAction');
const { default: DisabledReason } = await import('../../src/frontend/ui/DisabledReason');
const { default: EmptyState } = await import('../../src/frontend/ui/EmptyState');
const { default: ErrorBoundary } = await import('../../src/frontend/ui/ErrorBoundary');
const { FOCUS_ANCHOR, focusWhenSettled, keepFocus, pageAnchor, returnFocus } = await import('../../src/frontend/ui/focus');
const { DIRECTIONAL, ICONS, icon } = await import('../../src/frontend/ui/icons');
const { default: InlineNotice, errorParts } = await import('../../src/frontend/ui/InlineNotice');
const { default: KeyValueList } = await import('../../src/frontend/ui/KeyValueList');
const { default: NotAvailable } = await import('../../src/frontend/ui/NotAvailable');
const { default: PageShell, withPage } = await import('../../src/frontend/ui/PageShell');
const { default: PageState, pageStateOf } = await import('../../src/frontend/ui/PageState');
const { default: Quantity } = await import('../../src/frontend/ui/Quantity');
const { default: StatusBadge } = await import('../../src/frontend/ui/StatusBadge');
const { STYLE_ID } = await import('../../src/frontend/ui/styles');
const { default: Time } = await import('../../src/frontend/ui/Time');
const { Button } = await import('@plesk/plesk-ext-sdk');

const original = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: globalThis.navigator,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
    error: console.error,
};
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><html lang="en"><head><title>Runway - Plesk</title></head><body><div class="page-content-header__title">Runway</div><div id="root"></div></body></html>',
        { pretendToBeVisual: true, url: 'http://localhost/modules/runway/index.php/overview' });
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
    console.error = original.error;
    fmt.setLocale(null);
});

const render = async element => {
    await act(async () => root.render(element));
    return document.getElementById('root');
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};
const settle = () => act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
});
const buttons = (scope, text) => Array.from(scope.querySelectorAll('button')).filter(button => button.textContent === text);
const live = page => page.querySelector('[data-rw-live]');
const anchor = page => page.querySelector(`[${FOCUS_ANCHOR}]`);
const apiError = (message, extra = {}) => Object.assign(new Error(message), { messages: [message], fieldErrors: null, code: null }, extra);

test('k() marks a locale key in data and returns it unchanged', () => {
    expect(k('Ui.notAvailable')).toBe('Ui.notAvailable');
});

test('icon() names a sprite icon by role and picks arrows by the direction of the page', async () => {
    expect(icon('start')).toBe('start');
    expect(icon('remove')).toBe('recycle');
    expect(icon('hide')).toBe('eye-closed');
    expect(icon('back')).toBe('arrow-left');
    expect(() => icon('trash')).toThrow('Unknown icon role: trash');
    expect(Object.keys(ICONS).some(role => Object.prototype.hasOwnProperty.call(DIRECTIONAL, role))).toBe(false);
});

test('NotAvailable is a dash for the eye and words for a screen reader', async () => {
    const page = await render(createElement(NotAvailable));
    expect(page.querySelector('[aria-hidden="true"]').textContent).toBe('\u2013');
    expect(page.querySelector('.rw-visually-hidden').textContent).toBe('Ui.notAvailable');
});

test('StatusBadge passes intent and progress on and never sets a role', async () => {
    const page = await render(createElement('div', null,
        createElement(StatusBadge, { intent: 'danger' }, 'Failed'),
        createElement(StatusBadge, { intent: 'info', progress: true }, 'Deploying'),
        createElement(StatusBadge, null, 'Stopped')));
    const badges = Array.from(page.querySelectorAll('[data-status]'));
    expect(badges.map(badge => [badge.getAttribute('data-status'), badge.getAttribute('data-progress'), badge.textContent])).toEqual([
        ['danger', 'false', 'Failed'], ['info', 'true', 'Deploying'], ['inactive', 'false', 'Stopped'],
    ]);
    expect(page.querySelectorAll('[role]')).toHaveLength(0);
});

test('Time shows a recent moment relative and an old one as a date, with the exact time as its accessible text', async () => {
    const recent = new Date(Date.now() - 12 * 60000);
    let page = await render(createElement(Time, { value: recent.toISOString() }));
    let time = page.querySelector('time');
    expect(time.getAttribute('datetime')).toBe(recent.toISOString());
    expect(time.querySelector('[aria-hidden="true"]').textContent).toBe('12 minutes ago');
    // What a screen reader gets does not tick: the exact time with seconds and zone; the mouse gets it as a tooltip.
    expect(time.querySelector('.rw-visually-hidden').textContent).toBe(fmt.exactTime(recent));
    expect(page.querySelector('[data-tooltip]').getAttribute('data-tooltip')).toBe(fmt.exactTime(recent));
    // A timestamp is not a tab stop.
    expect(page.querySelector('[tabindex]')).toBeNull();

    const old = '2026-01-05T08:09:10Z';
    page = await render(createElement(Time, { value: old }));
    time = page.querySelector('time');
    expect(time.querySelector('[aria-hidden="true"]').textContent).toBe(fmt.dateTime(old));
    page = await render(createElement(Time, { value: recent.toISOString(), mode: 'absolute', zoneLabel: 'Ui.serverTime' }));
    expect(page.querySelector('time [aria-hidden="true"]').textContent).toBe(fmt.dateTime(recent));
    expect(page.querySelector('.rw-time__zone').textContent).toBe('Ui.serverTime');
    // "exact" (a detail view such as the rollback question): the exact time itself, with seconds, which does not tick.
    page = await render(createElement(Time, { value: '2026-12-17T11:59:05Z', mode: 'exact' }));
    expect([page.querySelector('time').textContent, page.querySelectorAll('time span').length]).toEqual([fmt.exactTime('2026-12-17T11:59:05Z'), 0]);
    expect(page.querySelector('time').textContent).not.toBe(fmt.exactTime('2026-12-17T11:59:18Z'));
    // Epoch seconds, as the metrics give them.
    page = await render(createElement(Time, { value: Math.floor(recent.getTime() / 1000), mode: 'relative' }));
    expect(page.querySelector('time [aria-hidden="true"]').textContent).toBe('12 minutes ago');
    page = await render(createElement(Time, { value: 'not a time' }));
    expect(page.querySelector('time')).toBeNull();
    expect(page.textContent).toBe('\u2013Ui.notAvailable');
});

test('Time follows the panel language', async () => {
    fmt.setLocale('tr-TR');
    const page = await render(createElement(Time, { value: new Date(Date.now() - 12 * 60000) }));
    expect(page.querySelector('time [aria-hidden="true"]').textContent).toBe('12 dakika önce');
});

test('Quantity keeps a number and its unit in one isolated run, also for used and total', async () => {
    let page = await render(createElement(Quantity, { value: 3865470566, total: 8375186227 }));
    let run = page.querySelector('bdi');
    expect(run.textContent).toBe('3.6 GiB / 7.8 GiB');
    expect(run.getAttribute('dir')).toBe('ltr');
    page = await render(createElement(Quantity, { value: 19, unit: 'rate' }));
    expect(page.querySelector('bdi').textContent).toBe('19 B/s');
    page = await render(createElement(Quantity, { value: 0.1, unit: 'percent' }));
    expect(page.querySelector('bdi').textContent).toBe('0.1%');
    // A duration takes its direction from its own text: Intl writes Arabic unit names in Arabic.
    page = await render(createElement(Quantity, { value: 130, unit: 'seconds' }));
    run = page.querySelector('bdi');
    expect(run.textContent).toBe('2 min 10 sec');
    expect(run.getAttribute('dir')).toBe('auto');
    page = await render(createElement(Quantity, { value: null }));
    expect(page.querySelector('bdi')).toBeNull();
    expect(page.textContent).toBe('\u2013Ui.notAvailable');
    // A zero is a measurement, not a missing value.
    page = await render(createElement(Quantity, { value: 0, unit: 'percent' }));
    expect(page.querySelector('bdi').textContent).toBe('0%');
});

test('CodeText isolates a technical string, left to right, English and not to be translated', async () => {
    let page = await render(createElement(CodeText, null, 'apps/gotest.local'));
    let code = page.querySelector('bdi');
    expect(code.textContent).toBe('apps/gotest.local');
    expect([code.getAttribute('dir'), code.getAttribute('lang'), code.getAttribute('translate'), code.className]).toEqual(['ltr', 'en', 'no', 'rw-code']);
    expect(page.querySelector('button')).toBeNull();
    page = await render(createElement(CodeText, { block: true }, 'line 1\nline 2'));
    code = page.querySelector('pre');
    expect(code.textContent).toBe('line 1\nline 2');
    expect(code.className).toBe('rw-code rw-code--block');
    // A text whose language is not known takes its own direction and claims no language.
    page = await render(createElement(CodeText, { block: true, lang: null }, 'Alan adı bulunamadı.'));
    code = page.querySelector('pre');
    expect([code.getAttribute('dir'), code.getAttribute('lang'), code.getAttribute('translate')]).toEqual(['auto', null, 'no']);
});

test('the copy button of CodeText copies the text, says so, and says when it could not', async () => {
    const written = [];
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: text => { written.push(text); return Promise.resolve(); } } });
    globalThis.navigator = window.navigator;
    let page = await render(createElement(PageShell, null, createElement(CodeText, { copy: true }, 'go build ./...')));
    const button = page.querySelector('button');
    expect(button.getAttribute('aria-label')).toBe('Ui.copy');
    expect(button.getAttribute('data-icon')).toBe('copy');
    // The icon is a ghost button with a touch target of 32 px on a narrow screen.
    expect([button.hasAttribute('data-ghost'), button.className]).toEqual([true, 'rw-target-icon']);
    await click(button);
    await settle();
    expect(written).toEqual(['go build ./...']);
    expect(page.querySelector('[data-rw-copy="copied"]').textContent).toBe('Ui.copied');
    // Primary text, not secondary: the result also stands on the coloured background of a notice.
    expect(page.querySelector('[data-rw-copy="copied"]').className).toBe('rw-small');
    expect(live(page).textContent).toBe('Ui.copied');
    // Copied again at once: said again (a new node in the live region, not the same text left in place).
    const said = live(page).firstChild;
    await click(button);
    await settle();
    expect(written).toHaveLength(2);
    expect(live(page).textContent).toBe('Ui.copied');
    expect(live(page).firstChild).not.toBe(said);

    // No clipboard API (a panel over plain HTTP) and no copy command: the user is told to copy by hand.
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: undefined });
    expect(await copyText('x')).toBe(false);
    page = await render(createElement(PageShell, null, createElement(CodeText, { copy: true, block: true, copyLabel: 'Ui.copyDetails' }, 'details')));
    const labelled = buttons(page, 'Ui.copyDetails')[0];
    expect(labelled.getAttribute('aria-label')).toBeNull();
    // With a label it is a plain button (the link colour of a ghost button fails on a notice), 44 px on a narrow screen.
    expect([labelled.hasAttribute('data-ghost'), labelled.className]).toEqual([false, 'rw-target']);
    await click(labelled);
    await settle();
    expect(page.querySelector('[data-rw-copy="failed"]').textContent).toBe('Ui.copyFailed');
    expect(live(page).textContent).toBe('Ui.copyFailed');
    // With the copy command (the fallback of older browsers and insecure pages) it works again.
    document.execCommand = () => true;
    expect(await copyText('x')).toBe(true);
    expect(document.querySelector('textarea')).toBeNull();
});

test('copying over plain HTTP keeps the focus on the button and the hidden field inside the notice', async () => {
    // No clipboard API: the copy command on a hidden text field, which takes the focus while it is selected.
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: undefined });
    globalThis.navigator = window.navigator;
    const seen = [];
    let works = true;
    document.execCommand = command => {
        const field = document.querySelector('textarea');
        seen.push({
            command, value: field.value, focused: document.activeElement === field, inNotice: Boolean(field.closest('[role="alert"]')),
            parent: field.parentNode.className, tabIndex: field.tabIndex, readOnly: field.readOnly, className: field.className,
        });
        return works;
    };
    const page = await render(createElement(PageShell, null,
        createElement(InlineNotice, { intent: 'danger', title: 'Ui.partFailed', details: 'HelperError: exit 1', detailsLang: 'en' })));
    const button = buttons(page, 'Ui.copyDetails')[0];
    button.focus();
    expect(document.activeElement).toBe(button);
    await click(button);
    await settle();
    // The field was next to the button (inside the notice, so inside a dialog or drawer and its focus trap too), not at the end of the page.
    expect(seen).toEqual([{
        command: 'copy', value: 'HelperError: exit 1', focused: true, inNotice: true, parent: 'rw-code-copy__bar', tabIndex: -1, readOnly: true, className: 'rw-visually-hidden',
    }]);
    expect(page.querySelector('[data-rw-copy="copied"]').textContent).toBe('Ui.copied');
    // It is gone, and the focus is back on the button: the next Tab goes on from there, not from the top of the document.
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
    // The same when the copy command fails or throws.
    works = false;
    await click(button);
    await settle();
    expect(page.querySelector('[data-rw-copy="failed"]').textContent).toBe('Ui.copyFailed');
    expect(document.activeElement).toBe(button);
    document.execCommand = () => {
        throw new Error('not allowed');
    };
    expect(await copyText('x', button.parentNode)).toBe(false);
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
    // Without a host (or with one that left the page) the field goes to the end of the page; the focus still comes back.
    const hosts = [];
    document.execCommand = () => {
        hosts.push(document.querySelector('textarea').parentNode);
        return true;
    };
    expect(await copyText('x')).toBe(true);
    expect(await copyText('x', document.createElement('span'))).toBe(true);
    expect(hosts).toEqual([document.body, document.body]);
    expect(document.activeElement).toBe(button);
});

test('KeyValueList shows labelled facts, in two columns when asked, and a missing value as not available', async () => {
    const items = [
        { key: 'runtime', label: 'Runtime', value: 'Go' },
        { key: 'port', label: 'Port', value: 3001 },
        null,
        { key: 'memory', label: 'Memory', value: null },
        { key: 'zero', label: 'Restarts', value: 0 },
    ];
    let page = await render(createElement(KeyValueList, { items, title: 'Facts' }));
    expect(page.querySelectorAll('section')).toHaveLength(1);
    expect(page.querySelector('section').firstChild.textContent).toBe('Facts');
    expect(Array.from(page.querySelectorAll('[data-item]')).map(item => [item.querySelector('[data-item-title]').textContent, item.querySelector('[data-item-value]').textContent]))
        .toEqual([['Runtime', 'Go'], ['Port', '3001'], ['Memory', '\u2013Ui.notAvailable'], ['Restarts', '0']]);
    page = await render(createElement(KeyValueList, { items, columns: 2 }));
    expect(page.querySelector('.rw-kv-columns').querySelectorAll('section')).toHaveLength(2);
    expect(page.querySelectorAll('[data-item]')).toHaveLength(4);
    page = await render(createElement(KeyValueList, { items: [] }));
    expect(page.innerHTML).toBe('');
});

test('EmptyState is one sentence and one action, without a picture; a filter that finds nothing is its own state', async () => {
    let page = await render(createElement(EmptyState, { title: 'Schedules.empty', text: 'A task runs a command on a timer.', action: createElement('button', null, 'Schedules.add') }));
    let view = page.querySelector('[data-empty]');
    expect(view.textContent).toBe('Schedules.emptyA task runs a command on a timer.Schedules.add');
    expect(view.getAttribute('data-empty')).toBe('');
    page = await render(createElement(EmptyState, { filtered: true, action: createElement('button', null, 'Ui.clearFilters') }));
    view = page.querySelector('[data-empty]');
    expect(view.getAttribute('data-empty')).toBe('filtered');
    expect(view.textContent).toBe('Ui.clearFilters');
    // Inside a card: a plain line.
    page = await render(createElement(EmptyState, { text: 'Operations.empty' }));
    expect(page.querySelector('[data-empty]')).toBeNull();
    expect(page.querySelector('.rw-empty [data-intent="muted"]').textContent).toBe('Operations.empty');
});

test('errorParts shows a message that is in the user\'s language and folds the others', () => {
    expect(errorParts(null)).toEqual({ shown: [], details: [] });
    expect(errorParts(apiError('The helper exited with status 1.'))).toEqual({ shown: [], details: ['The helper exited with status 1.'] });
    expect(errorParts(apiError('Bir dağıtım sürüyor.', { code: 'deployment_running' }))).toEqual({ shown: ['Bir dağıtım sürüyor.'], details: [] });
    expect(errorParts(apiError('first', { messages: ['first', 'second'] }))).toEqual({ shown: [], details: ['first', 'second'] });
    expect(errorParts(new TypeError('x is not a function'))).toEqual({ shown: [], details: ['x is not a function'] });
});

test('InlineNotice has a title, a text, folded technical details that can be copied, Retry and Close', async () => {
    const onRetry = mock(() => null);
    const onClose = mock(() => null);
    let page = await render(createElement(InlineNotice, { intent: 'danger', title: 'Ui.partFailed', details: ['HelperError: exit 1', 'traceback'], detailsLang: 'en', onRetry, onClose }, 'More text'));
    const alert = page.querySelector('[role="alert"]');
    expect(alert.querySelector('.rw-notice__title').textContent).toBe('Ui.partFailed');
    expect(alert.querySelector('.rw-notice__text').textContent).toBe('More text');
    const details = alert.querySelector('details');
    expect(details.hasAttribute('open')).toBe(false);
    expect(details.querySelector('summary').textContent).toBe('Ui.technicalDetails');
    const code = details.querySelector('pre');
    expect(code.textContent).toBe('HelperError: exit 1\ntraceback');
    expect([code.getAttribute('lang'), code.getAttribute('dir'), code.getAttribute('translate')]).toEqual(['en', 'ltr', 'no']);
    expect(buttons(details, 'Ui.copyDetails')).toHaveLength(1);
    // Inside a notice nothing is a ghost button, a link-coloured or a secondary text (contrast on the coloured background).
    expect(alert.querySelectorAll('[data-ghost], .rw-secondary')).toHaveLength(0);
    expect(buttons(alert, 'Common.retry')[0].className).toBe('rw-target');
    await click(buttons(alert, 'Common.retry')[0]);
    // The handler gets no click event.
    expect(onRetry.mock.calls).toEqual([[]]);

    // An error decides by itself what is shown: a coded message is a sentence, an uncoded one is a detail.
    page = await render(createElement(InlineNotice, { intent: 'warning', title: 'Common.partLoadFailed', error: apiError('Erişim reddedildi.', { code: 'access_denied' }) }));
    expect(page.querySelector('details')).toBeNull();
    expect(page.querySelector('.rw-notice__text').textContent).toBe('Erişim reddedildi.');
    expect(page.querySelectorAll('button')).toHaveLength(0);
    page = await render(createElement(InlineNotice, { title: 'Common.partLoadFailed', error: apiError('Alan adı bulunamadı.') }));
    expect(page.querySelector('.rw-notice__text')).toBeNull();
    // Its language is not known: no lang, its own direction.
    expect([page.querySelector('pre').getAttribute('lang'), page.querySelector('pre').getAttribute('dir')]).toEqual([null, 'auto']);
    page = await render(createElement(InlineNotice, { title: 'Only a title' }));
    expect(page.textContent).toBe('Only a title');
    // Never only folded details: an uncoded error without a title or a text gets the general sentence (the review of WP5.3) ...
    page = await render(createElement(InlineNotice, { intent: 'danger', error: apiError('Restore the release\'s runtime before rolling back') }));
    expect([page.querySelector('.rw-notice__title').textContent, page.querySelector('pre').textContent]).toEqual(['Ui.helperError', 'Restore the release\'s runtime before rolling back']);
    // ... while a coded one is its own sentence, and a text or a title of the caller stands for it.
    page = await render(createElement(InlineNotice, { intent: 'danger', error: apiError('Bir dağıtım sürüyor.', { code: 'deployment_running' }) }));
    expect([page.querySelector('.rw-notice__title'), page.querySelector('.rw-notice__text').textContent]).toEqual([null, 'Bir dağıtım sürüyor.']);
    page = await render(createElement(InlineNotice, { intent: 'danger', error: apiError('exit 1') }, 'Own text'));
    expect([page.querySelector('.rw-notice__title'), page.querySelector('.rw-notice__text').textContent]).toEqual([null, 'Own text']);
    page = await render(createElement(InlineNotice, { intent: 'danger', title: 'Task.rollback.failed', error: apiError('exit 1') }));
    expect(page.querySelector('.rw-notice__title').textContent).toBe('Task.rollback.failed');
});

test('ErrorBoundary keeps a failure inside its part and recovers on Retry', async () => {
    console.error = () => null;
    let broken = true;
    const Part = () => {
        if (broken) {
            throw new TypeError('rows.map is not a function');
        }
        return createElement('p', { 'data-part': '' }, 'the list');
    };
    const onRetry = mock(() => { broken = false; });
    const page = await render(createElement('div', null,
        createElement('p', { 'data-rest': '' }, 'the rest of the page'),
        createElement(ErrorBoundary, { onRetry }, createElement(Part))));
    expect(page.querySelector('[data-rest]').textContent).toBe('the rest of the page');
    const alert = page.querySelector('[role="alert"]');
    expect(alert.querySelector('.rw-notice__title').textContent).toBe('Ui.partFailed');
    // A JavaScript error is English: marked as such, and folded.
    expect(alert.querySelector('details pre').textContent).toBe('rows.map is not a function');
    expect(alert.querySelector('details pre').getAttribute('lang')).toBe('en');
    await click(buttons(alert, 'Common.retry')[0]);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.querySelector('[data-part]').textContent).toBe('the list');

    // A fallback of the caller: a node, or a function that gets the error and retry().
    broken = true;
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    let page2 = await render(createElement(ErrorBoundary, { fallback: (error, retry) => createElement('button', { onClick: retry }, error.message) }, createElement(Part)));
    expect(page2.textContent).toBe('rows.map is not a function');
    broken = false;
    await click(page2.querySelector('button'));
    expect(page2.textContent).toBe('the list');
    broken = true;
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    page2 = await render(createElement(ErrorBoundary, { fallback: createElement('em', null, 'unavailable') }, createElement(Part)));
    expect(page2.innerHTML).toBe('<em>unavailable</em>');
});

test('ErrorBoundary tries its children again by itself when the data they show changes', async () => {
    const logged = [];
    console.error = (...args) => logged.push(args);
    const renders = [];
    const Part = ({ rows }) => {
        renders.push(rows);
        return createElement('p', { 'data-part': '' }, rows.map(row => row.name).join(', '));
    };
    const Host = ({ rows, tick = 0 }) => createElement('div', { 'data-tick': tick }, createElement(ErrorBoundary, { resetKeys: [rows] }, createElement(Part, { rows })));
    const bad = [null];
    let page = await render(createElement(Host, { rows: bad }));
    expect(page.querySelector('[role="alert"] .rw-notice__title').textContent).toBe('Ui.partFailed');
    // The same data again (the page rendered for another reason): no new attempt, no loop.
    const before = renders.length;
    page = await render(createElement(Host, { rows: bad, tick: 1 }));
    expect(renders.length).toBe(before);
    expect(page.querySelector('[role="alert"]')).not.toBeNull();
    // New data that is as bad: one attempt, the notice stays.
    page = await render(createElement(Host, { rows: [null, null] }));
    expect(renders.length).toBeGreaterThan(before);
    expect(page.querySelector('[role="alert"]')).not.toBeNull();
    // New data that can be shown (a poll brought a good answer): the part is back without a click.
    page = await render(createElement(Host, { rows: [{ name: 'gotest.local' }, { name: 'shop.example' }] }));
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.querySelector('[data-part]').textContent).toBe('gotest.local, shop.example');
    // Data that breaks a part that was fine: the notice, after one failed render and not two.
    const attempts = renders.length;
    page = await render(createElement(Host, { rows: [null] }));
    expect(page.querySelector('[role="alert"]')).not.toBeNull();
    // (React renders a failing part a second time before it gives up; the boundary adds no attempt of its own.)
    expect(renders.slice(attempts).every(rows => rows.length === 1 && rows[0] === null)).toBe(true);
    const settled = renders.length;
    await render(createElement(Host, { rows: renders[renders.length - 1], tick: 2 }));
    expect(renders.length).toBe(settled);
    // Without resetKeys nothing resets by itself.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    const Plain = ({ rows }) => createElement(ErrorBoundary, null, createElement(Part, { rows }));
    await render(createElement(Plain, { rows: [null] }));
    page = await render(createElement(Plain, { rows: [{ name: 'a' }] }));
    expect(page.querySelector('[role="alert"]')).not.toBeNull();
    expect(logged.length).toBeGreaterThan(0);
});

test('PageShell injects the stylesheet once, sets the locale and the title, and holds the one live region', async () => {
    const taken = [];
    const Speaker = () => {
        const announce = useAnnounce();
        return createElement('div', null,
            createElement('button', { onClick: () => taken.push(announce('Saved')) }, 'say'),
            createElement('button', { onClick: () => taken.pop()() }, 'take back'),
            createElement('button', { onClick: () => taken.shift()() }, 'take back the first'));
    };
    fmt.setLocale(null);
    const page = await render(createElement(PageShell, { locale: 'tr-TR', title: 'gotest.local', nav: createElement('nav', null, 'navigation'), notice: createElement('p', null, 'notice') },
        createElement(Speaker), createElement(Quantity, { value: 0.1, unit: 'percent' })));
    expect(document.querySelectorAll(`style#${STYLE_ID}`)).toHaveLength(1);
    expect(document.getElementById(STYLE_ID).textContent).toContain('--rw-surface: var(--pul-color-bg-surface, #fff);');
    // The children were formatted in the panel's language in the same pass.
    expect(fmt.getLocale()).toBe('tr-TR');
    expect(page.querySelector('bdi').textContent).toBe('%0,1');
    // The page title, as the SDK sets it for a route: the document and Plesk's header (Runway renders no h1).
    expect(document.title).toBe('gotest.local - Plesk');
    expect(document.querySelector('.page-content-header__title').textContent).toBe('gotest.local');
    expect(page.querySelector('h1')).toBeNull();
    expect(page.querySelector('.rw-page__nav').textContent).toBe('navigation');
    expect(page.querySelector('.rw-page__notice').textContent).toBe('notice');
    const regions = page.querySelectorAll('[role="status"], [role="alert"], [aria-live]');
    expect(regions).toHaveLength(1);
    expect([regions[0].getAttribute('role'), regions[0].getAttribute('aria-live'), regions[0].getAttribute('aria-atomic'), regions[0].className]).toEqual(['status', 'polite', 'true', 'rw-visually-hidden']);
    expect(regions[0].textContent).toBe('');
    await click(buttons(page, 'say')[0]);
    expect(live(page).textContent).toBe('Saved');
    // The same text again is a new node, so that it is said again.
    const first = live(page).firstChild;
    await click(buttons(page, 'say')[0]);
    expect(live(page).textContent).toBe('Saved');
    expect(live(page).firstChild).not.toBe(first);
    // announce() returns how to take the text back early; only the latest announcement can be taken back.
    await click(buttons(page, 'take back the first')[0]);
    expect(live(page).textContent).toBe('Saved');
    await click(buttons(page, 'take back')[0]);
    expect(live(page).textContent).toBe('');
    // The content area is where the focus goes when the focused control goes away (ui/focus.js): it can take
    // the focus without being a tab stop, and the live region is outside it.
    expect(anchor(page).className).toBe('rw-page__body');
    expect(anchor(page).getAttribute('tabindex')).toBe('-1');
    expect(anchor(page).contains(live(page))).toBe(false);
    // A second shell (a route change in a test, a second mount) does not add a second stylesheet.
    await render(createElement(PageShell, null, createElement(PageShell, null, 'inner')));
    expect(document.querySelectorAll(`style#${STYLE_ID}`)).toHaveLength(1);
});

test('PageShell contains a rendering error of its content, reloads on Retry and recovers with new data', async () => {
    console.error = () => null;
    let broken = true;
    const Content = () => {
        if (broken) {
            throw new Error('boom');
        }
        return createElement('p', { 'data-content': '' }, 'the page');
    };
    const onRetry = mock(() => null);
    const Host = ({ data }) => createElement(PageShell, { nav: createElement('nav', null, 'navigation'), onRetry, resetKeys: [data] }, createElement(Content));
    let page = await render(createElement(Host, { data: 1 }));
    expect(page.querySelector('[role="alert"] .rw-notice__title').textContent).toBe('Ui.partFailed');
    // The frame of the page is still there.
    expect(page.querySelector('.rw-page__nav').textContent).toBe('navigation');
    expect(live(page)).not.toBeNull();
    // "Retry" also reloads what the page shows; the focus stays in the page when the notice goes away.
    const retry = buttons(page, 'Common.retry')[0];
    retry.focus();
    await click(retry);
    await settle();
    expect(onRetry.mock.calls).toEqual([[]]);
    expect(page.querySelector('[role="alert"]')).not.toBeNull();
    // Still broken: a new notice with a new button took the place of the old one; the focus is not on the document.
    expect(document.activeElement).not.toBe(document.body);
    // New data (a poll) tries the content again without a click.
    broken = false;
    page = await render(createElement(Host, { data: 2 }));
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.querySelector('[data-content]').textContent).toBe('the page');
    expect(onRetry).toHaveBeenCalledTimes(1);
});

test('withPage turns an error in the route component\'s own render into the error state of the page', async () => {
    console.error = () => null;
    let broken = true;
    let mounts = 0;
    // As the four pages: the component derives what it shows in its own render and returns the shell.
    const Route = ({ baseUrl }) => {
        useEffect(() => {
            mounts += 1;
        }, []);
        const apps = broken ? [null] : [{ configured: true }];
        const configured = apps.filter(row => row.configured).length;
        return createElement(PageShell, null, createElement('p', { 'data-route': '' }, `${baseUrl}: ${configured}`));
    };
    const Wrapped = withPage(Route);
    expect(Wrapped.displayName).toBe('withPage(Route)');
    const page = await render(createElement(Wrapped, { baseUrl: '/modules/runway/index.php' }));
    // Not a blank page: the frame, the plain sentence, the JavaScript message folded and marked as English, Retry and the way back.
    expect(page.innerHTML).not.toBe('');
    expect(page.querySelector('[data-rw-page]')).not.toBeNull();
    expect(document.querySelectorAll(`style#${STYLE_ID}`)).toHaveLength(1);
    expect(live(page)).not.toBeNull();
    expect(page.querySelector('[data-rw-state]').getAttribute('data-rw-state')).toBe('error');
    const message = page.querySelector('[role="alert"]');
    expect(message.querySelector('.rw-notice__title').textContent).toBe('Common.loadFailed');
    expect(message.querySelector('details pre').textContent).toContain('null');
    expect(message.querySelector('details pre').getAttribute('lang')).toBe('en');
    expect(message.querySelector('a').getAttribute('href')).toBe('/overview');
    expect(mounts).toBe(0);
    // "Retry" mounts the page again (its requests start again); the props are passed on.
    broken = false;
    const retry = buttons(message, 'Common.retry')[0];
    retry.focus();
    await click(retry);
    await settle();
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.querySelector('[data-route]').textContent).toBe('/modules/runway/index.php: 1');
    expect(mounts).toBe(1);
    // The shell of the error state is gone with its button: the focus is in the content area of the page that replaced it.
    expect(document.activeElement).toBe(anchor(page));

    // The home has nowhere to go back to.
    broken = true;
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    const home = await render(createElement(withPage(Route, { backTo: null }), { baseUrl: '/modules/runway/index.php' }));
    expect(home.querySelector('[role="alert"] .rw-notice__title').textContent).toBe('Common.loadFailed');
    expect(home.querySelector('[role="alert"] a')).toBeNull();
    expect(buttons(home, 'Common.retry')).toHaveLength(1);
});

test('Retry keeps the keyboard in the page: the focus goes to the content area when the button goes away', async () => {
    const Host = () => {
        const [state, setState] = useState('error');
        return createElement(PageShell, null,
            createElement('button', { 'data-ready': '', onClick: () => setState('ready') }, 'answer'),
            createElement(PageState, { state, error: apiError('failed'), onRetry: () => setState('loading') }, createElement('p', { 'data-content': '' }, 'content')));
    };
    let page = await render(createElement(Host));
    const retry = buttons(page, 'Common.retry')[0];
    retry.focus();
    await click(retry);
    await settle();
    // The skeleton took the place of the button. The focus is on the content area, not on the document.
    expect(page.querySelector('[data-rw-state]').getAttribute('data-rw-state')).toBe('loading');
    expect(retry.isConnected).toBe(false);
    expect(document.activeElement).toBe(anchor(page));
    // It stays there when the page is ready: the next Tab reaches the first control of the content.
    await click(page.querySelector('[data-ready]'));
    expect(page.querySelector('[data-content]')).not.toBeNull();
    expect(document.activeElement).toBe(anchor(page));

    // A Retry that leaves its button in the page leaves the focus on it.
    const stays = mock(() => null);
    page = await render(createElement(PageShell, null, createElement(InlineNotice, { intent: 'danger', title: 'Common.partLoadFailed', onRetry: stays })));
    const kept = buttons(page, 'Common.retry')[0];
    kept.focus();
    await click(kept);
    await settle();
    expect(stays).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(kept);

    // keepFocus() by itself: nothing to do while the control is there, when something else has the focus, or outside a page.
    const other = document.createElement('button');
    document.body.appendChild(other);
    const control = document.createElement('button');
    anchor(page).appendChild(control);
    let settleFocus = keepFocus(control);
    expect(settleFocus()).toBe(false);
    control.remove();
    other.focus();
    expect(settleFocus()).toBe(false);
    expect(document.activeElement).toBe(other);
    other.blur();
    expect(settleFocus()).toBe(true);
    expect(document.activeElement).toBe(anchor(page));
    const loose = document.createElement('button');
    document.body.appendChild(loose);
    settleFocus = keepFocus(loose);
    loose.remove();
    anchor(page).removeAttribute(FOCUS_ANCHOR);
    document.activeElement.blur();
    expect(settleFocus()).toBe(false);
    expect(keepFocus(null)()).toBe(false);
});

test('returnFocus() after an overlay closed: only a focus without a place moves, to the target that can take it', async () => {
    const page = await render(createElement(PageShell, null, createElement('button', { 'data-target': '' }, 'target')));
    const target = page.querySelector('[data-target]');
    const wait = ms => act(async () => {
        await new Promise(resolve => setTimeout(resolve, ms));
    });
    // The focus is on the document: the target takes it.
    document.activeElement.blur();
    returnFocus(() => target, { stepMs: 5 });
    await wait(10);
    expect(document.activeElement).toBe(target);
    // Still inside the overlay that is closing: no place either.
    const closing = document.createElement('div');
    const inside = document.createElement('button');
    closing.appendChild(inside);
    document.body.appendChild(closing);
    inside.focus();
    returnFocus(() => target, { closing, stepMs: 5 });
    await wait(10);
    expect(document.activeElement).toBe(target);
    // Somewhere else (the opener got it back, or the user moved on): left alone, and the target is
    // used only when that element goes away within the watch.
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    returnFocus(() => target, { stepMs: 5, tries: 20 });
    await wait(15);
    expect(document.activeElement).toBe(opener);
    opener.remove();
    await wait(15);
    expect(document.activeElement).toBe(target);
    // The element it gave the focus to goes too within the watch (a card's button that "Remove" takes
    // away): the target of that moment takes it.
    const first = document.createElement('button');
    document.body.appendChild(first);
    let current = first;
    document.activeElement.blur();
    returnFocus(() => current, { stepMs: 5, tries: 20 });
    await wait(10);
    expect(document.activeElement).toBe(first);
    current = target;
    first.remove();
    await wait(15);
    expect(document.activeElement).toBe(target);
    // A disabled target is waited for, until it can take the focus or the watch ends; the cleanup ends it at once.
    target.disabled = true;
    document.activeElement.blur();
    const stop = returnFocus(() => target, { stepMs: 5, tries: 20 });
    await wait(15);
    expect(document.activeElement).toBe(document.body);
    target.disabled = false;
    await wait(15);
    expect(document.activeElement).toBe(target);
    stop();
    document.activeElement.blur();
    const stopped = returnFocus(() => target, { stepMs: 5 });
    stopped();
    await wait(15);
    expect(document.activeElement).toBe(document.body);
    // The page's anchor, and nothing outside a page.
    expect(pageAnchor()).toBe(anchor(page));
    expect(pageAnchor(null)).toBeNull();
});

test('pageStateOf turns the requests of a page into one state', () => {
    const error = apiError('failed');
    expect(pageStateOf({ loading: true })).toBe('loading');
    expect(pageStateOf({ ready: true })).toBe('ready');
    expect(pageStateOf({ error })).toBe('error');
    // A retry that runs replaces the error; data that is there stays, whatever a refresh does.
    expect(pageStateOf({ loading: true, error })).toBe('loading');
    expect(pageStateOf({ ready: true, loading: true, error })).toBe('ready');
    // Requests that are over without the data and without an error (the server answered "success" with
    // nothing in it): an error with Retry, never a skeleton that stays for ever.
    expect(pageStateOf({})).toBe('error');
    expect(pageStateOf({ object: true })).toBe('error');
    expect(pageStateOf({ loading: true })).toBe('loading');
    // A customer on an administrator page: known from the context, or from the server's refusal.
    expect(pageStateOf({ denied: true, error })).toBe('denied');
    expect(pageStateOf({ denied: true, ready: true })).toBe('denied');
    expect(pageStateOf({ error: apiError('Access denied.', { code: 'access_denied' }) })).toBe('denied');
    // A page about one domain: a refusal means "not found or not yours".
    expect(pageStateOf({ object: true, error: apiError('Access denied.', { code: 'access_denied' }) })).toBe('notFound');
    expect(pageStateOf({ object: true, error: apiError('The domain was not found.', { code: 'no_domain' }) })).toBe('notFound');
    expect(pageStateOf({ object: true, error })).toBe('error');
    expect(pageStateOf({ object: true, loading: true, error: apiError('Access denied.', { code: 'access_denied' }) })).toBe('loading');
});

test('PageState loading is a skeleton that assistive technology does not read, announced once', async () => {
    let page = await render(createElement(PageShell, null, createElement(PageState, { state: 'loading' }, createElement('p', null, 'content'))));
    const busy = page.querySelector('[aria-busy="true"]');
    expect(busy.getAttribute('data-rw-state')).toBe('loading');
    expect(busy.querySelector('[aria-hidden="true"]').querySelectorAll('[data-skeleton]').length).toBeGreaterThan(5);
    expect(page.querySelector('[data-empty]')).toBeNull();
    expect(page.textContent).toBe('Common.loading');
    expect(live(page).textContent).toBe('Common.loading');
    expect(page.querySelectorAll('[role="status"]')).toHaveLength(1);
    // Every kind of page has its skeleton; an unknown name falls back to the list.
    const count = async skeleton => (await render(createElement(PageState, { state: 'loading', skeleton }))).querySelectorAll('[data-skeleton]').length;
    const counts = { rows: await count('rows'), list: await count('list'), cards: await count('cards'), form: await count('form'), app: await count('app') };
    expect(counts.rows).toBe(15);
    expect(counts.list).toBe(17);
    expect(Object.values(counts).every(value => value > 5)).toBe(true);
    page = await render(createElement(PageState, { state: 'loading', skeleton: createElement('i', { 'data-own': '' }) }));
    expect(page.querySelector('[aria-hidden="true"] [data-own]')).not.toBeNull();
    // Outside a shell there is no live region: the state says it itself.
    expect(page.querySelector('[role="status"]').textContent).toBe('Common.loading');
    expect(page.querySelector('[role="status"]').className).toBe('rw-visually-hidden');
});

test('"Loading..." leaves the live region when loading ends, unless something else was said since', async () => {
    const Host = ({ state }) => {
        const Speaker = () => {
            const announce = useAnnounce();
            return createElement('button', { 'data-say': '', onClick: () => announce('Ui.copied') }, 'say');
        };
        return createElement(PageShell, null, createElement(Speaker), createElement(PageState, { state, error: apiError('failed') }, createElement('p', null, 'content')));
    };
    let page = await render(createElement(Host, { state: 'loading' }));
    expect(live(page).textContent).toBe('Common.loading');
    // Ready, failed, not for this user: the region no longer says that the page loads.
    for (const state of ['ready', 'error', 'denied', 'notFound']) {
        page = await render(createElement(Host, { state: 'loading' }));
        expect([state, live(page).textContent]).toEqual([state, 'Common.loading']);
        page = await render(createElement(Host, { state }));
        expect([state, live(page).textContent]).toEqual([state, '']);
    }
    // What was said while the page loaded is not taken back with it.
    page = await render(createElement(Host, { state: 'loading' }));
    await click(page.querySelector('[data-say]'));
    expect(live(page).textContent).toBe('Ui.copied');
    page = await render(createElement(Host, { state: 'ready' }));
    expect(live(page).textContent).toBe('Ui.copied');
});

test('PageState shows the content when ready, an error with Retry and a way back, and the two refusals', async () => {
    const onRetry = mock(() => null);
    let page = await render(createElement(PageState, { state: 'ready' }, createElement('p', null, 'content')));
    expect(page.innerHTML).toBe('<p>content</p>');

    page = await render(createElement(PageState, { state: 'error', error: apiError('The privileged helper failed: exit 1'), onRetry }, createElement('p', null, 'content')));
    let message = page.querySelector('[role="alert"]');
    expect(page.querySelector('[data-rw-state]').getAttribute('data-rw-state')).toBe('error');
    expect(page.querySelector('[aria-busy]')).toBeNull();
    expect(message.querySelector('.rw-notice__title').textContent).toBe('Common.loadFailed');
    expect(message.querySelector('details pre').textContent).toBe('The privileged helper failed: exit 1');
    expect(message.querySelector('.rw-notice__text')).toBeNull();
    expect(message.querySelector('a').getAttribute('href')).toBe('/overview');
    expect(message.querySelector('a').textContent).toBe('Ui.backToApplications');
    expect(page.textContent).not.toContain('content');
    await click(buttons(message, 'Common.retry')[0]);
    expect(onRetry.mock.calls).toEqual([[]]);
    // The client's own messages are sentences in the user's language: shown, not folded.
    page = await render(createElement(PageState, { state: 'error', error: apiError('İstek zaman aşımına uğradı.', { code: 'request_timeout' }), onRetry, backTo: null }));
    message = page.querySelector('[role="alert"]');
    expect(message.querySelector('.rw-notice__text').textContent).toBe('İstek zaman aşımına uğradı.');
    expect(message.querySelector('details')).toBeNull();
    // On the home there is nowhere to go back to.
    expect(message.querySelector('a')).toBeNull();

    page = await render(createElement(PageState, { state: 'denied', onRetry }));
    expect(page.querySelector('[data-rw-state]').getAttribute('data-rw-state')).toBe('denied');
    message = page.querySelector('[role="status"]');
    expect(message.getAttribute('data-intent')).toBe('info');
    expect(message.querySelector('.rw-notice__title').textContent).toBe('Ui.adminOnly');
    expect(message.querySelector('a').getAttribute('href')).toBe('/overview');
    expect(page.querySelectorAll('button')).toHaveLength(0);
    page = await render(createElement(PageState, { state: 'notFound' }));
    message = page.querySelector('[role="alert"]');
    expect(message.getAttribute('data-intent')).toBe('warning');
    expect(message.querySelector('.rw-notice__title').textContent).toBe('Ui.notFound');
    expect(message.querySelector('a').textContent).toBe('Ui.backToApplications');
    // On a narrow screen the way back and Retry are touch targets of 44 px (the class of ui/styles.js).
    expect(message.querySelector('a').className).toBe('rw-target');
    // A page with a more exact sentence for a state says that one.
    page = await render(createElement(PageState, { state: 'notFound', title: 'Domain.noSite' }));
    expect(page.querySelector('[role="alert"]').textContent).toBe('Domain.noSiteUi.backToApplications');
    // An error without anything to show (the requests ended with an empty answer): the sentence and Retry, no details.
    page = await render(createElement(PageState, { state: 'error', error: null, onRetry }));
    message = page.querySelector('[role="alert"]');
    expect(message.querySelector('.rw-notice__title').textContent).toBe('Common.loadFailed');
    expect(message.querySelector('details')).toBeNull();
    expect(buttons(message, 'Common.retry')).toHaveLength(1);
    // A JavaScript error is known to be English.
    page = await render(createElement(PageState, { state: 'error', error: new TypeError('rows is null'), detailsLang: 'en' }));
    expect([page.querySelector('details pre').textContent, page.querySelector('details pre').getAttribute('lang')]).toEqual(['rows is null', 'en']);
});

test('DisabledReason gives a button its reason as a tooltip, and as visible text when asked', async () => {
    const onClick = mock(() => null);
    let page = await render(createElement(DisabledReason, { reason: null }, createElement(Button, { onClick }, 'Save')));
    expect(page.innerHTML).toBe('<button>Save</button>');
    page = await render(createElement(DisabledReason, { reason: 'Domain.form.healthNeedsPath' }, createElement(Button, { onClick }, 'Save')));
    let button = page.querySelector('button');
    // `disabled` together with `tooltip` is what makes the library render aria-disabled (realLibrary.test.js).
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('data-tooltip')).toBe('');
    expect(button.querySelector('[data-tooltip-text]').textContent).toBe('Domain.form.healthNeedsPath');
    expect(page.querySelector('.rw-reason')).toBeNull();
    // No element wraps the button.
    expect(button.parentElement).toBe(page);
    page = await render(createElement(DisabledReason, { reason: 'Toolchains.jobBusy', visible: true }, createElement(Button, { onClick }, 'Install')));
    button = page.querySelector('button');
    expect(button.parentElement).toBe(page);
    expect(page.querySelector('.rw-reason').textContent).toBe('Toolchains.jobBusy');
    expect(button.nextElementSibling).toBe(page.querySelector('.rw-reason'));
});

test('ActionMenu lists the actions behind one button and keeps a blocked one readable', async () => {
    const restart = mock(() => null);
    const remove = mock(() => null);
    const blocked = mock(() => null);
    let page = await render(createElement(ActionMenu, { actions: [
        { key: 'restart', label: 'Domain.actions.restart', onClick: restart },
        false,
        { key: 'deploy', label: 'Domain.actions.deploy', onClick: blocked, disabledReason: 'Ui.deployRunning' },
        { key: 'remove', label: 'Domain.danger.remove', intent: 'danger', onClick: remove },
    ] }));
    expect(page.querySelector('[data-dropdown] > button').textContent).toBe('Ui.more');
    const items = Array.from(page.querySelectorAll('[role="menuitem"]'));
    expect(items.map(item => item.textContent)).toEqual(['Domain.actions.restart', 'Domain.actions.deployUi.deployRunning', 'Domain.danger.remove']);
    await click(items[0]);
    // The handler gets no click event.
    expect(restart.mock.calls).toEqual([[]]);
    // Blocked: still an item the keyboard reaches (not disabled for the library), with its reason; it does nothing.
    expect(items[1].getAttribute('aria-disabled')).toBeNull();
    expect(items[1].className).toBe('rw-menu-item--blocked');
    expect(items[1].querySelector('.rw-menu-item__reason').textContent).toBe('Ui.deployRunning');
    await click(items[1]);
    expect(blocked).not.toHaveBeenCalled();
    expect(items[2].className).toBe('rw-menu-item--danger');
    await click(items[2]);
    expect(remove).toHaveBeenCalledTimes(1);
    page = await render(createElement(ActionMenu, { label: 'Actions', actions: [{ key: 'a', label: 'A', onClick: restart }] }));
    expect(page.querySelector('[data-dropdown] > button').textContent).toBe('Actions');
    page = await render(createElement(ActionMenu, { actions: [false, null] }));
    expect(page.innerHTML).toBe('');
});

test('ConfirmAction asks with Cancel first, lists the consequences and confirms once', async () => {
    const onConfirm = mock(() => null);
    const onClose = mock(() => null);
    const props = {
        isOpen: true, title: 'Confirm.restart.title', consequences: 'Confirm.restart.body', confirmLabel: 'Domain.actions.restart', onConfirm, onClose,
    };
    let page = await render(createElement(ConfirmAction, props));
    const dialog = () => page.querySelector('[role="dialog"]');
    // The dialog's own cancel button is off: Runway's buttons are Cancel, then the verb.
    expect(dialog().getAttribute('data-own-cancel')).toBe('false');
    const footer = () => Array.from(dialog().querySelectorAll('footer button'));
    expect(footer().map(button => button.textContent)).toEqual(['Common.cancel', 'Domain.actions.restart']);
    expect(footer()[0].hasAttribute('data-autofocus')).toBe(true);
    expect(footer()[1].hasAttribute('data-autofocus')).toBe(false);
    expect(dialog().querySelector('p').textContent).toBe('Confirm.restart.body');
    expect(dialog().querySelector('ul')).toBeNull();
    expect(dialog().querySelectorAll('input')).toHaveLength(0);
    await click(footer()[1]);
    expect(onConfirm.mock.calls).toEqual([[{ dontAskAgain: false }]]);
    await click(footer()[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
    await click(dialog().querySelector('[data-close]'));
    expect(onClose).toHaveBeenCalledTimes(2);

    // While the request runs: a spinner, no second confirmation, no way out.
    page = await render(createElement(ConfirmAction, { ...props, busy: true }));
    expect(footer()[1].getAttribute('data-state')).toBe('loading');
    expect(footer()[1].getAttribute('aria-disabled')).toBe('true');
    expect(footer()[1].disabled).toBe(false);
    expect(footer()[0].disabled).toBe(true);
    await click(footer()[1]);
    await click(footer()[1]);
    await click(dialog().querySelector('[data-close]'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(2);
    page = await render(createElement(ConfirmAction, { ...props, isOpen: false }));
    expect(dialog()).toBeNull();

    // Block content of the caller's own (a count, a sentence, a list of names) is not put inside a paragraph.
    const details = createElement('div', { 'data-details': '' }, createElement('p', null, 'Applications: 12'), createElement('ul', null, createElement('li', null, 'a.example')));
    page = await render(createElement(ConfirmAction, { ...props, consequences: null, details }));
    expect(dialog().querySelector('[data-details]').parentElement.className).toBe('rw-confirm');
    expect(dialog().querySelectorAll('p p, p div, p ul')).toHaveLength(0);
    expect(dialog().querySelector('[data-details] li').textContent).toBe('a.example');
});

test('ConfirmAction holds the live region while it is open, not while the library animates it closed', async () => {
    let speak = null;
    const Speaker = () => {
        speak = useAnnounce();
        return null;
    };
    const props = { title: 'Confirm.leave.title', confirmLabel: 'Confirm.leave.action', onConfirm: () => null, onClose: () => null };
    const shell = isOpen => createElement(PageShell, null, createElement(Speaker), createElement(ConfirmAction, { ...props, isOpen }));
    // The page is there first; the dialog opens on it later.
    let page = await render(shell(false));
    page = await render(shell(true));
    const inDialog = () => page.querySelector('[role="dialog"] [data-rw-live]');
    const ofPage = () => Array.from(page.querySelectorAll('[data-rw-live]')).filter(region => !region.closest('[role="dialog"]'))[0];
    // Open: what the page says is said inside the dialog (it is modal for assistive technology).
    await act(async () => speak('Asked'));
    expect([inDialog() === null, inDialog().textContent, ofPage().textContent]).toEqual([false, 'Asked', '']);
    dialogClosing = true;
    try {
        // Closed, while the library still shows the content: the result of the action goes to the page's region, which stays.
        page = await render(shell(false));
        expect([page.querySelector('[role="dialog"]') === null, inDialog() === null]).toEqual([false, true]);
        await act(async () => speak('Restarted'));
        expect(ofPage().textContent).toBe('Restarted');
    } finally {
        dialogClosing = false;
    }
});

test('ConfirmAction can name the targets, require a tick and offer not to ask again', async () => {
    const onConfirm = mock(() => null);
    const Host = () => {
        const [open, setOpen] = useState(true);
        return createElement('div', null,
            createElement('button', { 'data-open': '', onClick: () => setOpen(true) }, 'open'),
            createElement(ConfirmAction, {
                isOpen: open,
                title: 'Domain.confirm.removeTitle',
                target: 'gotest.local',
                consequences: ['The service is stopped.', null, 'Files are kept.'],
                confirmLabel: 'Domain.danger.remove',
                intent: 'danger',
                requireTick: true,
                dontAskAgain: true,
                onConfirm: answer => {
                    onConfirm(answer);
                    setOpen(false);
                },
                onClose: () => setOpen(false),
            }));
    };
    const page = await render(createElement(Host));
    const dialog = () => page.querySelector('[role="dialog"]');
    const confirm = () => dialog().querySelector('[data-rw-confirm="confirm"]');
    const boxes = () => Array.from(dialog().querySelectorAll('input[type="checkbox"]'));
    expect(dialog().querySelector('.rw-confirm__target').textContent).toBe('gotest.local');
    expect(Array.from(dialog().querySelectorAll('ul li')).map(item => item.textContent)).toEqual(['The service is stopped.', 'Files are kept.']);
    expect(boxes().map(box => box.closest('label').textContent)).toEqual(['Ui.understand', 'Ui.dontAskAgain']);
    expect(confirm().getAttribute('data-intent')).toBe('danger');
    // Not ticked: the verb is disabled with the tick as its reason (the library then keeps it focusable).
    expect(confirm().disabled).toBe(true);
    expect(confirm().querySelector('[data-tooltip-text]').textContent).toBe('Ui.understand');
    await click(confirm());
    expect(onConfirm).not.toHaveBeenCalled();
    await click(boxes()[0]);
    expect(confirm().disabled).toBe(false);
    expect(confirm().querySelector('[data-tooltip-text]')).toBeNull();
    await click(boxes()[1]);
    await click(confirm());
    expect(onConfirm.mock.calls).toEqual([[{ dontAskAgain: true }]]);
    expect(dialog()).toBeNull();
    // The next opening starts unticked again.
    await click(page.querySelector('[data-open]'));
    expect(boxes().map(box => box.checked)).toEqual([false, false]);
    expect(confirm().disabled).toBe(true);
});

test('focusWhenSettled(): the place that a link names takes the focus once it stands still, not while it moves; a focus the user moved is left alone', async () => {
    const page = await render(createElement(PageShell, null, createElement('button', { 'data-target': '' }, 'target')));
    const target = page.querySelector('[data-target]');
    const wait = ms => act(async () => {
        await new Promise(resolve => setTimeout(resolve, ms));
    });
    // A panel above it still loads: the place moves down twice before it stands still.
    let top = 0;
    Object.defineProperty(target, 'offsetTop', { configurable: true, get: () => top });
    const scrolled = [];
    target.scrollIntoView = options => scrolled.push(options);
    const done = [];
    document.activeElement.blur();
    focusWhenSettled(() => target, { stepMs: 5, onDone: element => done.push(element) });
    await wait(6);
    top = 40;
    await wait(6);
    expect(document.activeElement).not.toBe(target);
    top = 120;
    await wait(30);
    expect([document.activeElement, done, scrolled[0]]).toEqual([target, [target], { block: 'center' }]);
    // While it keeps the focus, a later move of the page brings it back into view.
    top = 400;
    await wait(15);
    expect(scrolled.length).toBe(2);
    // Not there yet: asked again until it comes; never: onDone(null).
    let late = null;
    const missing = [];
    document.activeElement.blur();
    focusWhenSettled(() => late, { stepMs: 5, tries: 6, onDone: element => missing.push(element) });
    await wait(50);
    expect(missing).toEqual([null]);
    // The user moved the focus to a control meanwhile: it stays there.
    const other = document.createElement('button');
    document.body.appendChild(other);
    document.activeElement.blur();
    late = null;
    const stop = focusWhenSettled(() => late, { stepMs: 5, tries: 20 });
    other.focus();
    late = target;
    await wait(60);
    expect(document.activeElement).toBe(other);
    stop();
});
