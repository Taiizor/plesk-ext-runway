// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';

// The first step of WP2.2 (docs/UI-REDESIGN.md section 13.5): the home list on the real library's
// List. In the card layout (`vertical`, below 768 px of list width) every row has exactly one
// checkbox, named with its domain; the selection of the page goes through the library, the rows
// of other pages stay selected (Runway's own selection over pages, home/AppList.js); and why the
// library's own two-level selection is not used: given the rows of the page, its "Select all items
// on page" counts the page from row (N - 1) x 25 of what it was given and selects nothing on page 2.
const library = await loadLibrary();
const real = {};
['List', 'Checkbox', 'Button', 'Pagination', 'Status', 'Dropdown', 'Menu', 'MenuItem'].forEach(name => {
    real[name] = library[name];
});
real.Translate = ({ content, params }) => createElement('span', null, params ? `${content} ${JSON.stringify(params)}` : content);
real.RouterLink = ({ to, children, ...rest }) => createElement('a', { href: to, ...rest }, children);
mock.module('@plesk/plesk-ext-sdk', () => sdkMock(real));
const { default: AppList } = await import('../../src/frontend/home/AppList');
const { listView } = await import('../../src/frontend/lib/overview');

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
};

const apps = Array.from({ length: 60 }, (_, index) => ({
    domainId: index + 1, domain: `app-${String(index + 1).padStart(2, '0')}.example.test`, configured: true, state: 'running', runtime: 'go',
}));
const links = { page: row => `/domain?site_id=${row.domainId}`, logs: row => `/domain?site_id=${row.domainId}&tab=logs` };
let selected;
/** The list as the home renders it, with the selection kept outside of it. */
const Host = ({ page = 1, vertical = undefined, initial = [] }) => {
    const [ids, setIds] = useState(initial);
    selected = ids;
    const view = listView(apps, { page, sort: 'name' });
    const list = createElement(AppList, {
        view, query: { sort: 'name', dir: 'asc' }, selected: ids, onSelect: setIds, links,
        onAction: () => null, onSort: () => null, onPage: () => null, onPerPage: () => null, onClearFilters: () => null,
    });
    return vertical === undefined ? list : createElement('div', { 'data-force-vertical': String(vertical) }, list);
};
const boxes = page => Array.from(page.querySelectorAll('tbody input[type="checkbox"]'));

test('the card layout has one checkbox per row, named with the domain', async () => {
    // jsdom measures nothing: the list's width of 0 is below every breakpoint, so the library lays the rows out as cards.
    const page = await render(createElement(Host));
    expect(page.querySelector('.pul-list__table--vertical')).not.toBeNull();
    const rows = Array.from(page.querySelectorAll('tbody tr')).filter(row => !row.className.includes('row-body'));
    expect(rows).toHaveLength(25);
    rows.forEach(row => {
        expect(row.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    });
    const box = boxes(page)[0];
    // Named "Select <domain>" by Runway's own text, not the library's "Select row".
    expect(box.getAttribute('aria-label')).toBe('Overview.selectRow {"domain":"\u2068app-01.example.test\u2069"}');
    expect(document.getElementById('rw-row-1-name').textContent).toBe('app-01.example.test');
    // The card layout has no header: no "select all" checkbox stands in every card.
    expect(page.querySelector('thead')).toBeNull();
});

test('a row ticked on page 2 joins the selection of page 1; unticking one keeps the others', async () => {
    let page = await render(createElement(Host, { page: 1, initial: [] }));
    await click(boxes(page)[0]);
    await click(boxes(page)[1]);
    expect(selected).toEqual([1, 2]);
    // Page 2 (rows 26 to 50) with the selection of page 1 kept outside of the library.
    page = await render(createElement(Host, { page: 2, initial: [1, 2] }));
    expect(boxes(page).filter(box => box.checked)).toHaveLength(0);
    await click(boxes(page)[0]);
    expect(selected).toEqual([1, 2, 26]);
    await click(boxes(page)[0]);
    expect(selected).toEqual([1, 2]);
});

test('the library\'s own "on page" selection counts the page from the start of the data it was given', async () => {
    // What the home does not use, recorded: given only the 25 rows of page 2 and a pagination on
    // page 2, the library looks for rows 26 to 50 of those 25 and finds none.
    const view = listView(apps, { page: 2, sort: 'name' });
    let reported = null;
    const page = await render(createElement(library.List, {
        columns: [{ key: 'domain', type: 'title', title: 'Domain' }],
        data: view.pageRows,
        rowKey: 'domainId',
        vertical: false,
        selection: [],
        onSelectionChange: next => {
            reported = next;
        },
        onAllRowsSelectedChange: () => null,
        totalRows: view.total,
        pagination: createElement(library.Pagination, { total: view.pages, current: 2, onSelect: () => null, itemsPerPage: 25, itemsPerPageOptions: [25, 50, 100] }),
    }));
    // The header checkbox opens the menu of the two levels.
    await click(page.querySelector('thead input[type="checkbox"]'));
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
    });
    const items = Array.from(document.querySelectorAll('.pul-list__select-all-menu [role="menuitem"], .pul-list__select-all-menu .pul-menu__item'));
    const onPage = items.filter(item => /selectAllItemsOnPage|on the page/i.test(item.textContent))[0];
    expect(onPage).toBeDefined();
    await click(onPage);
    expect(reported).toEqual([]);
});
