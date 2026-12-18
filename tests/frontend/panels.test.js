// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';

// The page states of ui/PageState.js without the SDK's providers. The tests of the old panels (legacy/) went
// with them in WP5.3; this file keeps the one test that was not theirs.
mock.module('@plesk/plesk-ext-sdk', () => sdkMock());
const { default: PageState } = await import('../../src/frontend/ui/PageState');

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
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};
const apiError = (message, extra = {}) => Object.assign(new Error(message), { messages: [message], fieldErrors: null }, extra);

test('a page without data says that it is loading, or shows the error with Retry, never an empty state', async () => {
    const onRetry = mock(() => null);
    let page = await render(PageState, { state: 'loading', onRetry });
    expect(page.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(page.querySelector('[role="status"]').textContent).toBe('Common.loading');
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.querySelector('[data-empty]')).toBeNull();
    page = await render(PageState, { state: 'error', error: apiError('Request failed (HTTP 500).', { messages: ['Request failed (HTTP 500).', 'second line'] }), onRetry });
    expect(page.querySelector('[aria-busy]')).toBeNull();
    expect(page.querySelector('[role="status"]')).toBeNull();
    const alert = page.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Common.loadFailed');
    expect(alert.textContent).toContain('Request failed (HTTP 500).');
    expect(alert.textContent).toContain('second line');
    await click(buttons(alert, 'Common.retry')[0]);
    expect(onRetry).toHaveBeenCalledTimes(1);
    // The retry runs: the loading state replaces the old error until the new answer is there.
    page = await render(PageState, { state: 'loading', error: apiError('Request failed (HTTP 500).'), onRetry });
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.querySelector('[aria-busy="true"]')).not.toBeNull();
    page = await render(PageState, { state: 'ready', onRetry });
    expect(page.textContent).toBe('');
});

