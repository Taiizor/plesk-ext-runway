// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';

// RunwayNav (docs/UI-REDESIGN.md sections 2.3, 9.4 and 11.1): a nav of links, the open page marked
// with aria-current, no tab roles, the menu of the same links below 560 px and the job indicator.
// The menu runs on the real library's Dropdown, Menu and MenuItem: that the items stay links of
// the router is the library's behaviour.
const library = await loadLibrary();
const real = {};
['Button', 'Dropdown', 'Menu', 'MenuItem', 'Status'].forEach(name => {
    real[name] = library[name];
});
real.Translate = ({ content, params }) => createElement('span', null, params ? `${content} ${JSON.stringify(params)}` : content);
// The router's link: an anchor with everything the caller passes (the library's MenuItem passes its role and tabIndex).
real.RouterLink = ({ to, children, ...rest }) => createElement('a', { href: to, ...rest }, children);
mock.module('@plesk/plesk-ext-sdk', () => sdkMock(real));
const { default: RunwayNav, NAV_ITEMS } = await import('../../src/frontend/ui/RunwayNav');
const styles = await import('../../src/frontend/ui/styles');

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
    return document.getElementById('root');
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
    });
};
/** The accessible name of an element named by aria-labelledby: the texts of the elements it lists. */
const labelledBy = element => element.getAttribute('aria-labelledby').split(' ').map(id => document.getElementById(id).textContent).join(' ');

// The title as the stand-in of translate() writes it: the key and the isolated parameters.
const TITLE = 'Common.jobTitle.install {"runtime":"\u2068Go\u2069","version":"\u20681.27.5\u2069"}';
const RUNNING = { state: 'running', title_key: 'install', title_params: { runtime: 'Go', version: '1.27.5' }, queued_at: '2026-12-15T10:00:00Z', started_at: new Date(Date.now() - 42000).toISOString() };

test('a nav of three links named "Runway sections": the open page has aria-current, nothing is a tab', async () => {
    for (const active of ['overview', 'toolchains', 'settings']) {
        const page = await render(createElement(RunwayNav, { active }));
        const nav = page.querySelector('nav');
        expect(nav.getAttribute('aria-label')).toBe('Nav.label');
        const links = Array.from(nav.querySelectorAll('.rw-nav__list a'));
        expect(links.map(link => [link.getAttribute('href'), link.textContent, link.getAttribute('data-rw-nav')])).toEqual([
            ['/overview', 'Nav.applications', 'overview'],
            ['/toolchains', 'Nav.toolchains', 'toolchains'],
            ['/settings', 'Nav.server', 'settings'],
        ]);
        expect(links.filter(link => link.getAttribute('aria-current') === 'page').map(link => link.getAttribute('data-rw-nav'))).toEqual([active]);
        // A list of links, not a tab list: no tab roles and no tab panel that would stay empty.
        expect(page.querySelectorAll('[role="tab"], [role="tablist"], [role="tabpanel"]')).toHaveLength(0);
        expect(nav.querySelector('ul').getAttribute('role')).toBeNull();
        // The menu of narrow screens: its button shows the open page.
        expect(nav.querySelector('[data-rw-nav-menu]').textContent).toBe(NAV_ITEMS.filter(item => item.id === active)[0].label);
        // No job: no indicator.
        expect(nav.querySelector('[data-rw-job]')).toBeNull();
    }
});

test('below 560 px the same pages are a menu of router links, the open one marked', async () => {
    const page = await render(createElement(RunwayNav, { active: 'toolchains' }));
    const button = page.querySelector('[data-rw-nav-menu]');
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const items = Array.from(document.querySelectorAll('[data-rw-nav-item]'));
    // Links with the addresses of the pages (Enter clicks the focused item: the router follows the link).
    expect(items.map(item => [item.tagName, item.getAttribute('href'), item.textContent])).toEqual([
        ['A', '/overview', 'Nav.applications'],
        ['A', '/toolchains', 'Nav.toolchains'],
        ['A', '/settings', 'Nav.server'],
    ]);
    expect(items.filter(item => item.getAttribute('aria-current') === 'page').map(item => item.getAttribute('data-rw-nav-item'))).toEqual(['toolchains']);
    expect(document.querySelectorAll('[role="tab"]')).toHaveLength(0);
    // The library makes the menu a listbox of options: the open page is the selected option, the
    // way a listbox says it; every item has Runway's class for the 44 px touch target.
    expect(items[0].closest('[role="listbox"]')).not.toBeNull();
    expect(items.map(item => [item.getAttribute('role'), item.getAttribute('aria-selected')])).toEqual([['option', 'false'], ['option', 'true'], ['option', 'false']]);
    expect(items.every(item => item.classList.contains('rw-nav__menu-item'))).toBe(true);
    expect(styles.css).toMatch(/@media \(max-width: 767px\) \{[^@]*\.rw-nav__menu-item \{\s*box-sizing: border-box;\s*align-items: center;\s*min-block-size: 44px;/);
});

test('the job indicator: one button named "View job", the title and the state; it spins while the job runs and opens the drawer', async () => {
    const onOpenJob = mock(() => null);
    const page = await render(createElement(RunwayNav, { active: 'overview', job: RUNNING, jobSeen: true, onOpenJob }));
    const button = page.querySelector('[data-rw-job]');
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('data-rw-job')).toBe('running');
    expect(labelledBy(button)).toBe(`Nav.jobOpen ${TITLE} Common.job.running`);
    // The library's Status without a role: the page's one live region says what changes.
    const status = button.querySelector('.pul-status');
    expect(status).not.toBeNull();
    expect(status.getAttribute('role')).toBeNull();
    expect(button.querySelector('.pul-action--progress')).not.toBeNull();
    // The elapsed time stands next to the badge, outside the name.
    const elapsed = button.querySelector('[data-rw-elapsed]');
    expect(elapsed.getAttribute('aria-hidden')).toBe('true');
    expect(elapsed.textContent).toMatch(/4\d s/);
    expect(status.contains(elapsed)).toBe(false);
    await click(button);
    expect(onOpenJob).toHaveBeenCalledTimes(1);
});

test('a run that ended shows its result only when this session saw it run; a run without a title says that a job runs', async () => {
    const onOpenJob = () => null;
    const done = { ...RUNNING, state: 'succeeded', finished_at: new Date().toISOString() };
    let page = await render(createElement(RunwayNav, { active: 'settings', job: done, jobSeen: false, onOpenJob }));
    expect(page.querySelector('[data-rw-job]')).toBeNull();
    page = await render(createElement(RunwayNav, { active: 'settings', job: done, jobSeen: true, onOpenJob }));
    let button = page.querySelector('[data-rw-job]');
    expect(button.getAttribute('data-rw-job')).toBe('succeeded');
    expect(labelledBy(button)).toBe(`Nav.jobOpen ${TITLE} Common.job.succeeded`);
    // The state is a visible word, not the colour of the badge alone; nothing ticks.
    expect(button.querySelector('.rw-nav__job-state').textContent).toBe('Common.job.succeeded');
    expect(button.querySelector('[data-rw-elapsed]')).toBeNull();
    expect(button.querySelector('.pul-status--success')).not.toBeNull();
    page = await render(createElement(RunwayNav, { active: 'settings', job: { ...done, state: 'failed', message: 'exit 1' }, jobSeen: true, onOpenJob }));
    button = page.querySelector('[data-rw-job]');
    expect(labelledBy(button)).toBe(`Nav.jobOpen ${TITLE} Common.job.failed`);
    expect(button.querySelector('.pul-status--danger')).not.toBeNull();
    // The placeholder of a run that this page started, before the first poll: "A job is running".
    page = await render(createElement(RunwayNav, { active: 'toolchains', job: { state: 'queued' }, jobSeen: false, onOpenJob }));
    button = page.querySelector('[data-rw-job]');
    expect(labelledBy(button)).toBe('Nav.jobOpen Nav.jobRunning Common.job.queued');
    // Without a way to open the drawer there is no indicator.
    page = await render(createElement(RunwayNav, { active: 'toolchains', job: RUNNING, jobSeen: true }));
    expect(page.querySelector('[data-rw-job]')).toBeNull();
});
