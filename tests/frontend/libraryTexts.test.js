// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { libraryStrings, localeStrings } from '../../scripts/ui-checks';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';

// The texts of the UI library's own components (src/frontend/lib/libraryTexts.js). The SDK gives the
// library Runway's strings; a library text that they do not have falls back to the library's own
// messages, which are English unless the panel set the library's language. So the home's list on the
// real library, in a Turkish session, must not show or name anything in the library's English: not
// the sort buttons, the header checkbox, the pagination with its page field, nor the view of a
// filter without result.
const library = await loadLibrary();
const real = {};
['List', 'Checkbox', 'Button', 'Pagination', 'ListEmptyView', 'Translate', 'useTranslate', 'Dropdown', 'Menu', 'MenuItem', 'Status', 'Text']
    .forEach(name => {
        real[name] = library[name];
    });
real.RouterLink = ({ to, children, ...rest }) => createElement('a', { href: to, ...rest }, children);
mock.module('@plesk/plesk-ext-sdk', () => sdkMock(real));
const { default: AppList } = await import('../../src/frontend/home/AppList');
const { listView } = await import('../../src/frontend/lib/overview');
const { LIBRARY_TEXTS, OWN_WORDING } = await import('../../src/frontend/lib/libraryTexts');

const LOCALES = ['ar', 'ca-ES', 'cs-CZ', 'da-DK', 'de-DE', 'el-GR', 'en-US', 'es-ES', 'fi-FI', 'fr-FR', 'he-IL', 'hu-HU', 'id-ID', 'it-IT', 'ja-JP',
    'ko-KR', 'ms-MY', 'nb-NO', 'nl-NL', 'pl-PL', 'pt-BR', 'pt-PT', 'ro-RO', 'ru-RU', 'sv-SE', 'th-TH', 'tl-PH', 'tr-TR', 'uk-UA', 'vi-VN', 'zh-CN', 'zh-TW'];
const english = libraryStrings('en-US');
const runwayEnglish = localeStrings('en-US');
const placeholders = text => (text.match(/%%\w+%%/g) || []).sort();

/** Runway's words for a library text: its keys one sentence after the other (no space after a full-width stop). */
const ownWords = (strings, keys) => keys.map(key => strings[key]).reduce((text, part) => (text === '' || /[？。！]$/.test(text) ? text + part : `${text} ${part}`), '');

test('every library text Runway shows has the library\'s key and English, and a translation in every locale', () => {
    expect(LIBRARY_TEXTS.length).toBeGreaterThan(0);
    for (const key of LIBRARY_TEXTS) {
        // The library's own key and English: in en-US nothing changes, but for the texts in Runway's words.
        expect([key, runwayEnglish[key]]).toEqual([key, OWN_WORDING[key] ? ownWords(runwayEnglish, OWN_WORDING[key]) : english[key]]);
    }
    // The blocks of the library in Runway's files hold exactly these keys (the list is complete).
    const namespaces = new Set(LIBRARY_TEXTS.map(key => key.split('.')[0]));
    expect(Object.keys(runwayEnglish).filter(key => namespaces.has(key.split('.')[0])).sort()).toEqual([...LIBRARY_TEXTS].sort());
    for (const code of LOCALES.filter(item => item !== 'en-US')) {
        const strings = localeStrings(code);
        for (const key of LIBRARY_TEXTS) {
            expect([code, key, typeof strings[key]]).toEqual([code, key, 'string']);
            expect([code, key, strings[key] !== english[key]]).toEqual([code, key, true]);
            if (OWN_WORDING[key]) {
                expect([code, key, strings[key]]).toEqual([code, key, ownWords(strings, OWN_WORDING[key])]);
            }
            expect([code, key, placeholders(strings[key])]).toEqual([code, key, placeholders(english[key])]);
        }
    }
});

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
let opened;
let root;
let measure;

beforeEach(() => {
    opened = openPage('<div id="root"></div>');
    // A list 1200 px wide: the table layout with its header (jsdom measures nothing by itself).
    measure = window.Element.prototype.getBoundingClientRect;
    window.Element.prototype.getBoundingClientRect = () => ({ width: 1200, height: 40, top: 0, left: 0, right: 1200, bottom: 40, x: 0, y: 0 });
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    await new Promise(resolve => setTimeout(resolve, 30));
    window.Element.prototype.getBoundingClientRect = measure;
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

const apps = Array.from({ length: 60 }, (_, index) => ({
    domainId: index + 1, domain: `app-${String(index + 1).padStart(2, '0')}.example.test`, configured: true, state: 'running', runtime: 'go',
}));
const links = { page: row => `/domain?site_id=${row.domainId}`, logs: row => `/domain?site_id=${row.domainId}&tab=logs` };
const list = (view, extra = {}) => createElement(AppList, {
    view, query: { sort: 'name', dir: 'asc' }, selected: [], onSelect: () => null, links,
    onAction: () => null, onSort: () => null, onPage: () => null, onPerPage: () => null, onClearFilters: () => null, ...extra,
});
// The SDK's LocaleProvider and this one put the same lookup of the same strings into the same context;
// the SDK's also declares React's legacy context, which React warns about in every test.
const inTurkish = element => createElement(library.LocaleBetaProvider, { messages: localeStrings('tr-TR') }, element);
/** What a person reads or hears: the text nodes, and the names, labels and titles of the elements. */
const heard = page => {
    const texts = [];
    const walker = document.createTreeWalker(page, window.NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        texts.push(node.textContent.trim());
    }
    page.querySelectorAll('[aria-label], [title], [placeholder]').forEach(element => {
        ['aria-label', 'title', 'placeholder'].forEach(name => texts.push((element.getAttribute(name) || '').trim()));
    });
    // A text made of parts ("Sort by", the column's title, "column"): the element's whole text.
    page.querySelectorAll('span, div, p, li, td, th, label, button, a').forEach(element => {
        if (element.children.length > 0 && element.children.length <= 4) {
            texts.push(element.textContent.replace(/\s+/g, ' ').trim());
        }
    });
    return texts.filter(Boolean);
};
/** The library's English texts among them (a text with a placeholder matches its literal parts). */
const libraryEnglish = texts => {
    const patterns = Object.entries(english).filter(([, value]) => /\p{L}{3}/u.test(value.replace(/%%\w+%%/g, '')))
        .map(([key, value]) => ({ key, re: new RegExp(`^${value.split(/%%\w+%%/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+?')}$`) }));
    return texts.flatMap(text => patterns.filter(item => item.re.test(text)).map(item => `${item.key}: ${text}`));
};

test('the home\'s list on the real library in Turkish: no text of the library in English, also as a name', async () => {
    const page = await render(inTurkish(list(listView(apps, { page: 1, sort: 'name' }))));
    expect(page.querySelector('.pul-list__table--vertical')).toBeNull();
    const turkish = localeStrings('tr-TR');
    // Runway's names for the checkboxes; the library's sort buttons, pagination and page field in Turkish.
    expect(page.querySelector('thead input[type="checkbox"]').getAttribute('aria-label')).toBe(turkish['Home.bulk.selectPage']);
    expect(page.querySelector('tbody input[type="checkbox"]').getAttribute('aria-label')).toBe(turkish['Overview.selectRow'].replace('%%domain%%', '\u2068app-01.example.test\u2069'));
    expect(page.textContent).toContain(turkish['List.sort'].replace('%%columnName%%', turkish['Domain.log_app']));
    expect(page.textContent).toContain(turkish['Pagination.itemsPerPage']);
    expect(page.textContent).toContain(turkish['Pagination.totalShort'].replace('%%total%%', '3'));
    expect(page.querySelector('.pul-pagination input').getAttribute('aria-label')).toBe(turkish['Pagination.enterPageNumber']);
    expect(Array.from(page.querySelectorAll('.pul-pagination button[aria-label]')).map(button => button.getAttribute('aria-label')).sort())
        .toEqual([turkish['InputNumber.decrement'], turkish['InputNumber.increment']].sort());
    expect(libraryEnglish(heard(page))).toEqual([]);
});

test('a filter without result: the library\'s empty view in Turkish', async () => {
    const view = { ...listView(apps, { page: 1, sort: 'name', q: 'nothing-matches' }), filtered: true };
    expect(view.pageRows).toHaveLength(0);
    const page = await render(inTurkish(list(view)));
    const turkish = localeStrings('tr-TR');
    expect(page.textContent).toContain(turkish['ListEmptyView.filteredTitle']);
    expect(page.textContent).toContain(turkish['ListEmptyView.filteredDescription']);
    expect(libraryEnglish(heard(page))).toEqual([]);
});
