// Copyright 2026 Taiizor. Licensed under the MIT License.

import { plugin } from 'bun';
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sdkMock } from './sdk-mock';

// The tabs of the domain page with the real Tabs of the UI library: the library numbers its raw
// children, so the bug this guards against (a tab that opens an empty panel when another tab is
// left out) cannot be seen with a stand-in. The library's build imports image files, which
// webpack resolves in a real build: stub them. A plugin is registered for the whole test run, so
// it only answers for files of the library: an asset another test imports is not replaced.
plugin({
    name: 'ui-library-assets',
    setup(build) {
        build.onLoad({ filter: /[\\/]@plesk[\\/]ui-library[\\/].*\.(svg|png|jpg|gif|woff2?)$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
    },
});
// The components are imported directly: the package entry looks for its <script> tag at once.
const { Tab, default: Tabs } = await import('@plesk/ui-library/esm/components/Tabs');
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ Tab, Tabs }));
const { default: PageTabs } = await import('../../src/frontend/components/PageTabs');
const { default: ConsoleTabs, CONSOLE_TABS } = await import('../../src/frontend/app/console/ConsoleTabs');

const GLOBALS = ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'getComputedStyle', 'requestAnimationFrame',
    'cancelAnimationFrame', 'ResizeObserver', 'MutationObserver', 'IS_REACT_ACT_ENVIRONMENT'];
const original = Object.fromEntries(GLOBALS.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
    class Observer { observe() {} unobserve() {} disconnect() {} }
    dom.window.ResizeObserver = Observer;
    const values = {
        window: dom.window,
        document: dom.window.document,
        navigator: dom.window.navigator,
        HTMLElement: dom.window.HTMLElement,
        Element: dom.window.Element,
        Node: dom.window.Node,
        getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
        requestAnimationFrame: callback => setTimeout(callback, 0),
        cancelAnimationFrame: id => clearTimeout(id),
        ResizeObserver: Observer,
        MutationObserver: dom.window.MutationObserver,
        IS_REACT_ACT_ENVIRONMENT: true,
    };
    GLOBALS.forEach(name => Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true }));
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    GLOBALS.forEach(name => {
        if (original[name]) {
            Object.defineProperty(globalThis, name, original[name]);
        } else {
            delete globalThis[name];
        }
    });
});

const ALL = ['overview', 'settings', 'project', 'operations', 'schedules', 'logs', 'help'];
const tabsOf = (ids, rendered) => ids.map(id => ({
    id,
    title: `Title of ${id}`,
    render: () => {
        rendered.push(id);
        return createElement('div', { 'data-panel': id }, `Content of ${id}`);
    },
}));

/** The page's own state handling: the active tab id lives outside PageTabs. */
const mount = async ids => {
    const state = { active: ids[0], rendered: [] };
    const show = () => act(async () => root.render(createElement(PageTabs, {
        tabs: tabsOf(ids, state.rendered),
        active: state.active,
        onActivate: id => {
            state.active = id;
        },
    })));
    await show();
    return { state, show };
};
const tabLinks = () => Array.from(document.querySelectorAll('[role="tab"]'));
const panelText = () => document.querySelector('[role="tabpanel"]').textContent;
const selected = () => tabLinks().filter(link => link.getAttribute('aria-selected') === 'true').map(link => link.textContent.trim());
const open = async (page, id) => {
    const link = tabLinks().find(item => item.textContent.trim() === `Title of ${id}`);
    await act(async () => link.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    // The page re-renders with the new active id, as a state change does.
    await page.show();
};

test('an application that is not configured: Help opens its own panel on the first click', async () => {
    const ids = ['overview', 'settings', 'project', 'help'];
    const page = await mount(ids);
    expect(tabLinks().map(link => link.textContent.trim())).toEqual(ids.map(id => `Title of ${id}`));
    expect(panelText()).toBe('Content of overview');
    await open(page, 'help');
    expect(page.state.active).toBe('help');
    expect(panelText()).toBe('Content of help');
    expect(selected()).toEqual(['Title of help']);
    for (const id of ['settings', 'project', 'overview', 'help']) {
        await open(page, id);
        expect(panelText()).toBe(`Content of ${id}`);
        expect(selected()).toEqual([`Title of ${id}`]);
    }
});

test('a configured application: every one of the seven tabs opens its own panel', async () => {
    const page = await mount(ALL);
    expect(tabLinks()).toHaveLength(7);
    for (const id of [...ALL].reverse()) {
        await open(page, id);
        expect(panelText()).toBe(`Content of ${id}`);
        expect(selected()).toEqual([`Title of ${id}`]);
    }
});

test('a click only asks: while the page does not follow, the open tab stays, with its content untouched', async () => {
    const asked = [];
    let active = 'settings';
    let follow = false;
    const mounts = [];
    const Form = () => {
        const [id] = useState(() => {
            mounts.push('mounted');
            return mounts.length;
        });
        return createElement('input', { 'data-form': id, defaultValue: 'stored' });
    };
    const tabs = ALL.map(id => ({ id, title: `Title of ${id}`, render: () => (id === 'settings' ? createElement(Form) : createElement('div', null, `Content of ${id}`)) }));
    const show = () => act(async () => root.render(createElement(PageTabs, {
        tabs,
        active,
        onActivate: id => {
            asked.push(id);
            if (follow) {
                active = id;
            }
            return follow;
        },
    })));
    await show();
    // Every tab link names its tab.
    expect(tabLinks().map(link => link.getAttribute('data-rw-tab'))).toEqual(ALL);
    const field = document.querySelector('[data-form]');
    field.value = 'typed';
    // The page asks a question first (unsaved changes) and does not follow yet.
    const logs = tabLinks().find(item => item.getAttribute('data-rw-tab') === 'logs');
    await act(async () => logs.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await show();
    expect(asked).toEqual(['logs']);
    expect(selected()).toEqual(['Title of settings']);
    // The form is the same element with what was typed: nothing was unmounted behind the question.
    expect([document.querySelector('[data-form]'), document.querySelector('[data-form]').value, mounts.length]).toEqual([field, 'typed', 1]);
    // By keyboard the same: Enter on a tab is a click (a moment later: one click is reported once).
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 5));
    });
    await act(async () => logs.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await show();
    expect([asked, selected()]).toEqual([['logs', 'logs'], ['Title of settings']]);
    // The answer was "Leave": now the page follows, and the tab opens.
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 5));
    });
    follow = true;
    await act(async () => logs.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await show();
    expect([selected(), panelText()]).toEqual([['Title of logs'], 'Content of logs']);
});

test('only the active tab is rendered, and an unknown id falls back to the first tab', async () => {
    const page = await mount(ALL);
    expect(new Set(page.state.rendered)).toEqual(new Set(['overview']));
    expect(document.querySelectorAll('[data-panel]')).toHaveLength(1);
    // The active tab disappears (the application was removed while its Logs tab was open).
    page.state.active = 'logs';
    await act(async () => root.render(createElement(PageTabs, { tabs: tabsOf(['overview', 'settings', 'project', 'help'], []), active: 'logs', onActivate: () => null })));
    expect(panelText()).toBe('Content of overview');
    expect(selected()).toEqual(['Title of overview']);
});

test('the console (WP5.1): the five tabs from one array, each panel inside its tab, and the menu of a narrow window', async () => {
    const ids = CONSOLE_TABS.map(tab => tab.id);
    expect(ids).toEqual(['overview', 'deployments', 'logs', 'tasks', 'settings']);
    const state = { active: 'overview', rendered: [] };
    const show = () => act(async () => root.render(createElement(ConsoleTabs, {
        tabs: tabsOf(ids, state.rendered),
        active: state.active,
        onActivate: id => {
            state.active = id;
        },
    })));
    await show();
    const page = { state, show };
    expect(tabLinks().map(link => link.getAttribute('data-rw-tab'))).toEqual(ids);
    for (const id of ['logs', 'settings', 'deployments', 'tasks', 'overview']) {
        await open(page, id);
        expect([id, panelText(), selected()]).toEqual([id, `Content of ${id}`, [`Title of ${id}`]]);
    }
    // Below 560 px the stylesheet hides every child of the library's Tabs but its panel
    // (".rw-console__strip > :not([role=tabpanel])"): the strip is such a child, the panel is one.
    const strip = document.querySelector('.rw-console__strip');
    const children = Array.from(strip.children);
    expect(children.filter(child => child.getAttribute('role') === 'tabpanel')).toHaveLength(1);
    expect(children.some(child => child.getAttribute('role') !== 'tabpanel' && child.querySelector('[role="tab"]'))).toBe(true);
    expect(children.filter(child => child.getAttribute('role') !== 'tabpanel').some(child => child.querySelector('[role="tabpanel"]'))).toBe(false);
    // The menu: its button names the open tab, each item is an explicit choice.
    expect(document.querySelector('[data-rw-action="tab-menu"]').textContent).toBe('Title of overview');
    const items = Array.from(document.querySelectorAll('[data-rw-tab-menu] [data-rw-tab]'));
    expect(items.map(item => item.getAttribute('data-rw-tab'))).toEqual(ids);
    await act(async () => items[2].dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await show();
    expect([state.active, panelText(), document.querySelector('[data-rw-action="tab-menu"]').textContent]).toEqual(['logs', 'Content of logs', 'Title of logs']);
});

test('the arrow keys move the focus between the tabs, Home and End to the ends, mirrored right to left; Enter and Space open the focused one', async () => {
    const page = await mount(ALL);
    const key = name => act(async () => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
    const at = () => tabLinks().indexOf(document.activeElement);
    tabLinks()[0].focus();
    await key('ArrowRight');
    expect(at()).toBe(1);
    await key('ArrowLeft');
    await key('ArrowLeft');
    expect(at()).toBe(6);
    await key('Home');
    expect(at()).toBe(0);
    await key('End');
    expect(at()).toBe(6);
    // Moving the focus opens nothing; Enter does (a click: the page decides), and Space too.
    expect(page.state.active).toBe('overview');
    await key('Enter');
    await page.show();
    expect([page.state.active, panelText()]).toEqual(['help', 'Content of help']);
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 5));
    });
    tabLinks()[2].focus();
    await key(' ');
    await page.show();
    expect(page.state.active).toBe('project');
    // Right to left: ArrowRight goes to the tab before.
    document.documentElement.setAttribute('dir', 'rtl');
    tabLinks()[2].focus();
    await key('ArrowRight');
    expect(at()).toBe(1);
    await key('ArrowLeft');
    expect(at()).toBe(2);
    // A key with a modifier is the browser's.
    await act(async () => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true })));
    expect(at()).toBe(2);
});
