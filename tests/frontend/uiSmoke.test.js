// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { FIRST_ID, MANY_APPS, manyApps, manyDomain } from './fixtures/manyApps';
import { filterApps, listView, pollInterval } from '../../src/frontend/lib/overview';
import { BUILT } from '../../src/frontend/lib/targets';
import { JSDOM } from 'jsdom';
import { auditPage, englishStrings, libraryStrings, localeStrings, pageTexts, parseLocale, plantEnglish, ROOT, SMOKE_LOCALES, stripTabs, textAuditor } from '../../scripts/ui-checks';
import { PANEL_SURVEYS, rewriteDocument, SURVEY_GUARD } from '../../scripts/ui-browser';

// The parts of the UI smoke test (scripts/ui-smoke.ts) that need no panel: the reading of the
// locale files, the check for texts left in English, the document of an emulated language, the
// home with 500 domains, and the data-rw-* selectors the browser scripts rely on.

test('a locale file is read as the panel hands it to the page: flat, dotted keys, PHP escapes undone', () => {
    const text = [
        '<?php',
        '// en-US',
        '//',
        'return [',
        "    'Common' => [",
        "        'save' => 'Save',",
        "        'quote' => 'It\\'s \\\\ here',",
        "        'job' => [",
        "            'none' => 'Never run',",
        '        ],',
        '    ],',
        "    'Top' => 'Top level',",
        '];',
    ].join('\n');
    expect(parseLocale(text)).toEqual({ 'Common.save': 'Save', 'Common.quote': "It's \\ here", 'Common.job.none': 'Never run', 'Top': 'Top level' });
});

test('the languages of the smoke test have the keys of en-US, and their texts differ from it', () => {
    const english = localeStrings('en-US');
    expect(Object.keys(english).length).toBeGreaterThan(700);
    expect(SMOKE_LOCALES.map(item => item.code)).toEqual(['fi-FI', 'de-DE', 'ru-RU', 'ar', 'he-IL']);
    expect(SMOKE_LOCALES.filter(item => item.dir === 'rtl').map(item => item.code)).toEqual(['ar', 'he-IL']);
    for (const { code } of SMOKE_LOCALES) {
        const strings = localeStrings(code);
        expect(Object.keys(strings).sort()).toEqual(Object.keys(english).sort());
        expect(strings['Common.save']).not.toBe(english['Common.save']);
    }
});

test('the text check finds English, a key shown instead of its text and an unfilled placeholder', () => {
    const english = {
        'Common.refresh': 'Refresh',
        'Common.status': 'Status',
        'Overview.title': 'Runway',
        'Domain.count': 'Variables: %%count%%',
        'Domain.short': 'At %%time%%',
        'Domain.same': 'Name',
        'Other.name': 'Nimi',
    };
    const local = {
        'Common.refresh': 'Päivitä',
        'Common.status': 'Tila',
        'Overview.title': 'Runway',
        'Domain.count': 'Muuttujat: %%count%%',
        'Domain.short': 'Klo %%time%%',
        'Domain.same': 'Nimi',
        'Other.name': 'Name',
    };
    const audit = textAuditor(english, local);
    expect(audit(['Päivitä', 'Runway', 'Tila', '  Muuttujat: 3 '])).toEqual([]);
    expect(audit(['Refresh', 'Variables: 12', '[Domain.missing]', 'Muuttujat: %%count%%', 'Refresh'])).toEqual([
        { kind: 'english', text: 'Refresh', key: 'Common.refresh' },
        { kind: 'english', text: 'Variables: 12', key: 'Domain.count' },
        { kind: 'missing', text: '[Domain.missing]', key: 'Domain.missing' },
        { kind: 'placeholder', text: 'Muuttujat: %%count%%' },
    ]);
    // The same text in both languages (a product name) never counts; neither does an English text
    // that is also a text of this language ("Name" is the Finnish text of another key here), nor a
    // pattern with too little text of its own to be told from data ("At %%time%%").
    expect(audit(['Runway', 'Name', 'At 12:00'])).toEqual([]);
    // A bracketed text that is no key of either language is left alone (a list "[1.2]").
    expect(audit(['[1.2.3]', 'see [a.b]'])).toEqual([]);
});

test('the text check knows the UI library\'s English defaults, also as accessible names, whether Runway translates the key or not', () => {
    const library = libraryStrings('en-US');
    expect(library['Pagination.itemsPerPage']).toBe('Items per page');
    expect(library['Select.noOptions']).toBe('No options');
    const english = englishStrings();
    // Runway's own texts win where both have the key (the library's keys that Runway translates have the library's English).
    expect(english['Common.refresh']).toBe('Refresh');
    expect(english['List.sort']).toBe(library['List.sort']);
    const local = localeStrings('fi-FI');
    const audit = textAuditor(english, local);
    // The translated texts of the library's keys are Finnish, not English.
    expect(audit([local['Pagination.itemsPerPage'], local['List.sort'].replace('%%columnName%%', 'Sovellus'), local['Panel.collapse']])).toEqual([]);
    // Left in English: a key Runway translates (shown in English all the same), a sort button's name
    // (with a placeholder), and a key Runway does not have at all.
    expect(audit(['Items per page', 'Sort by Sovellus column', 'No options'])).toEqual([
        { kind: 'english', text: 'Items per page', key: 'Pagination.itemsPerPage' },
        { kind: 'english', text: 'Sort by Sovellus column', key: 'List.sort' },
        { kind: 'english', text: 'No options', key: 'Select.noOptions' },
    ]);
});

test('a planted text is the English one of a real key', () => {
    const english = localeStrings('en-US');
    const local = localeStrings('fi-FI');
    const planted = plantEnglish(english, local, 'Common.refresh');
    expect(planted.text).toBe('Refresh');
    expect(planted.strings['Common.refresh']).toBe('Refresh');
    expect(local['Common.refresh']).not.toBe('Refresh');
    expect(textAuditor(english, local)([planted.text])).toEqual([{ kind: 'english', text: 'Refresh', key: 'Common.refresh' }]);
    expect(() => plantEnglish(english, local, 'No.such.key')).toThrow();
});

test('an emulated language rewrites the strings of Runway, the language and direction of the page and its stylesheets', () => {
    const html = [
        '<html lang="en" dir="ltr" class="sid-plesk" data-theme="contrast"><head>',
        '<link rel="stylesheet" href="/ui-library/plesk-ui-library.css?1"><link rel="stylesheet" href="/cp/theme/css/main.css?1">',
        '</head><body><script>Jsw.onReady(function () { main.default({"panel":{"title":"Plesk"},"locale":"en-US"}); });</script>',
        '<script>require([\'/modules/runway//dist/main.js\'], function (main) {',
        '    main.default({"moduleId":"runway","baseUrl":"\\/modules\\/runway\\/index.php","locale":{"Common.save":"Save","Odd":"a \\"}\\" b"},"routes":[]});',
        '});</script></body></html>',
    ].join('\n');
    const strings = { 'Common.save': 'حفظ', 'Common.script': '</script><b>' };
    const out = rewriteDocument(html, { code: 'ar', dir: 'rtl', strings });
    expect(out).toContain('<html lang="ar" dir="rtl"');
    expect(out).toContain('/ui-library/plesk-ui-library-rtl.css');
    expect(out).toContain('/cp/theme/css/main-rtl.css');
    // The panel's own boot call keeps its language; Runway's gets the strings, safely escaped.
    expect(out).toContain('main.default({"panel":{"title":"Plesk"},"locale":"en-US"})');
    const runway = /main\.default\((\{"moduleId".*\})\);/.exec(out);
    expect(runway).not.toBeNull();
    expect(runway[1]).not.toContain('</script>');
    const params = JSON.parse(runway[1]);
    expect(params.locale).toEqual(strings);
    expect(params.moduleId).toBe('runway');
    expect(params.routes).toEqual([]);
    // Left to right: the stylesheets stay.
    const ltr = rewriteDocument(html, { code: 'fi-FI', dir: 'ltr', strings: { 'Common.save': 'Tallenna' } });
    expect(ltr).toContain('<html lang="fi" dir="ltr"');
    expect(ltr).toContain('/ui-library/plesk-ui-library.css');
});

test('the home with 500 domains: unique, complete rows in every state the home knows', () => {
    const data = manyApps();
    expect(data.apps).toHaveLength(MANY_APPS);
    expect(new Set(data.apps.map(row => row.domainId)).size).toBe(MANY_APPS);
    expect(new Set(data.apps.map(row => row.domain)).size).toBe(MANY_APPS);
    expect(Math.min(...data.apps.map(row => row.domainId))).toBe(FIRST_ID);
    expect(data.server).toBeTruthy();
    // Every row has the fields of a captured row.
    const fields = Object.keys(data.apps[0]).sort();
    data.apps.forEach(row => expect(Object.keys(row).sort()).toEqual(fields));
    const states = {};
    data.apps.forEach(row => {
        states[row.state] = (states[row.state] || 0) + 1;
    });
    expect(Object.keys(states).sort()).toEqual(['disabled', 'failed', 'notConfigured', 'running', 'starting', 'stopped']);
    expect(data.apps.filter(row => !row.configured).every(row => row.state === 'notConfigured' && row.runtime === null)).toBe(true);
    expect(data.apps.filter(row => row.domain.length > 80)).toHaveLength(10);
    expect(manyDomain(49)).toContain('-050.');
    // Deterministic: the same call gives the same rows.
    expect(manyApps(20)).toEqual(manyApps(20));
    // The models of the home handle it: one search hit, pages of the default size, the slow poll.
    expect(filterApps(data.apps, manyDomain(49), 'all')).toHaveLength(1);
    const view = listView(data.apps, {});
    expect(view.counts.notsetup).toBe(states.notConfigured);
    expect(view.pages).toBeGreaterThan(1);
    expect(pollInterval(data.apps.length)).toBeGreaterThan(pollInterval(3));
});

test('Plesk\'s feedback survey is set aside, never answered: the popup, its screen disabler and modal-open, by id (WP6.3)', async () => {
    expect(PANEL_SURVEYS).toEqual(['rating-dialog', 'aha-dialog', 'thank-dialog']);
    const dom = new JSDOM('<!doctype html><html class="modal-open"><body><div id="screenDisabler"></div><div id="rating-dialog"><button id="rating-vote-button-cancel">Cancel</button><textarea id="rating-like"></textarea></div><div id="runway"><button id="own">Runway</button></div></body></html>', { runScripts: 'outside-only' });
    const { window } = dom;
    // jsdom has no layout: an element has a box while it is not hidden.
    window.HTMLElement.prototype.getBoundingClientRect = function box() {
        return { width: this.style.display === 'none' ? 0 : 100, height: 20, top: 0, left: 0, right: 100, bottom: 20 };
    };
    const clicks = [];
    window.document.addEventListener('click', event => clicks.push(event.target.id), true);
    window.document.getElementById('rating-like').focus();
    // The guard of every document of a PanelTab, as puppeteer runs it before the page's own scripts.
    window.eval(SURVEY_GUARD);
    await new Promise(done => setTimeout(done, 650));
    const doc = window.document;
    expect([doc.getElementById('rating-dialog').style.display, doc.getElementById('screenDisabler').style.display]).toEqual(['none', 'none']);
    expect(doc.documentElement.classList.contains('modal-open')).toBe(false);
    // The focus left the popup; nothing was clicked (Cancel would post a postponement to the panel); Runway's page is untouched.
    expect(doc.activeElement === doc.getElementById('rating-like')).toBe(false);
    expect(clicks).toEqual([]);
    expect([doc.getElementById('runway').style.display, doc.getElementById('own').style.display]).toEqual(['', '']);
    // A page without a survey keeps its disabler and its class (a dialog of the page itself).
    const other = new JSDOM('<!doctype html><html class="modal-open"><body><div id="screenDisabler"></div></body></html>', { runScripts: 'outside-only' });
    other.window.HTMLElement.prototype.getBoundingClientRect = window.HTMLElement.prototype.getBoundingClientRect;
    other.window.eval(SURVEY_GUARD);
    await new Promise(done => setTimeout(done, 650));
    expect([other.window.document.getElementById('screenDisabler').style.display, other.window.document.documentElement.className]).toEqual(['', 'modal-open']);
    window.close();
    other.window.close();
});

/** Every file below a folder with one of the extensions. */
const files = (dir, extensions) => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path, extensions) : (extensions.some(ext => name.endsWith(ext)) ? [path] : []);
});

test('every data-rw-* selector of the browser scripts exists in the interface', () => {
    const source = files(join(ROOT, 'src', 'frontend'), ['.js']).map(path => readFileSync(path, 'utf8')).join('\n');
    const scripts = ['ui-smoke.ts', 'capture-screenshots.ts', 'ui-browser.ts'].map(name => readFileSync(join(ROOT, 'scripts', name), 'utf8')).join('\n');
    const used = new Set();
    for (const match of scripts.matchAll(/data-rw-(tab|action|nav|runtime|state)="([a-z0-9-]+)"/g)) {
        used.add(match[1] + '=' + match[2]);
    }
    // The tab ids the smoke test expects, listed in its arrays.
    for (const name of ['DOMAIN_TABS', 'FRESH_TABS']) {
        const list = new RegExp('const ' + name + ' = \\[([^\\]]*)\\]').exec(scripts);
        expect(list).not.toBeNull();
        for (const id of list[1].match(/'([a-z0-9-]+)'/g)) {
            used.add('tab=' + id.slice(1, -1));
        }
    }
    // The log sources the smoke test reads (the views of the console's Logs tab, WP5.3; the old log panel's tabs went with it).
    for (const source of ['app', 'deploy']) {
        expect(scripts.includes('[data-rw-log-source="' + source + '"]')).toBe(true);
    }
    expect(source.includes('data-rw-log-source={query.source}')).toBe(true);
    expect(used.size).toBeGreaterThan(20);
    const missing = Array.from(used).filter(item => {
        const [kind, value] = item.split('=');
        const attribute = 'data-rw-' + kind + '="' + value + '"';
        if (source.includes(attribute) || source.includes(`data-rw-${kind}={'${value}'}`)) {
            return false;
        }
        // The tabs of PageTabs carry their id (Domain.js: { id: 'settings', ... }); a ternary
        // writes both of its values ('manage' : 'set-up'); data-rw-state is written by PageState.
        if (kind === 'tab' && new RegExp("id: '" + value + "'").test(source)) {
            return false;
        }
        if (kind === 'action' && new RegExp("data-rw-action=\\{[^}]*'" + value + "'").test(source)) {
            return false;
        }
        // The buttons of the hero carry the id of their action (app/HeroActions.js; lib/appActions.js ACTIONS: `deploy: { kind: ... }`).
        if (kind === 'action' && /data-rw-action=\{action\.id\}/.test(source) && new RegExp("(^|[\\s{'])" + value + "'?: \\{ kind: '", 'm').test(source)) {
            return false;
        }
        // The button of a card carries the action of the catalogue (lib/catalogue.js CARD_ACTIONS: { ..., action: 'manage' }).
        if (kind === 'action' && /data-rw-action=\{action\.id \|\| 'open'\}/.test(source) && new RegExp("action: '" + value + "'").test(source)) {
            return false;
        }
        if (kind === 'state' && /data-rw-state=\{state\}/.test(source) && ['denied', 'notFound'].includes(value)) {
            return false;
        }
        if (kind === 'runtime' && /data-rw-runtime=\{meta\.key\}/.test(source)) {
            return false;
        }
        // The links of RunwayNav carry the id of their page (ui/RunwayNav.js: { id: 'toolchains', to: '/toolchains', ... }).
        if (kind === 'nav' && /data-rw-nav=\{item\.id\}/.test(source) && new RegExp("\\{ id: '" + value + "', to: '/" + value + "'").test(source)) {
            return false;
        }
        return true;
    });
    expect(missing).toEqual([]);
    // The cards of the Server page that the smoke test expects are the ids of the registry (data-rw-card-id={card.id}).
    for (const name of ['SERVER_CARDS', 'SERVER_DRAWERS_SAMPLE', 'DRAWER_FIT_SAMPLE']) {
        const list = new RegExp('const ' + name + ' = \\[([^\\]]*)\\]').exec(scripts);
        expect(list).not.toBeNull();
        for (const id of list[1].match(/'([a-z0-9-]+)'/g)) {
            expect([id, source.includes(`id: ${id},`)]).toEqual([id, true]);
        }
    }
    // No English text as a selector: the scripts never look for a label.
    expect(scripts).not.toMatch(/innerText\)?\.(includes|toLowerCase)\(|=== 'Settings'|'Create sample app'/);
});

/** The source without its comments (a JSX example in a comment is no element). */
const withoutComments = text => text.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

/** The opening tags of the elements named, with their line: from "<Name" to the ">" that closes the tag. */
const openingTags = (text, names) => {
    const found = [];
    const pattern = new RegExp('<(' + names.join('|') + ')(?=[\\s/>])', 'g');
    // The line of a match, counted on from the one before (the whole text again for every tag was slow).
    let line = 1;
    let counted = 0;
    const lineAt = position => {
        for (; counted < position; counted++) {
            if (text[counted] === '\n') {
                line++;
            }
        }
        return line;
    };
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
        let depth = 0;
        let quote = null;
        let index = match.index + match[0].length;
        for (; index < text.length; index++) {
            const char = text[index];
            if (quote) {
                if (char === '\\') {
                    index++;
                } else if (char === quote) {
                    quote = null;
                }
            } else if (char === '"' || (depth > 0 && (char === "'" || char === '`'))) {
                quote = char;
            } else if (char === '{') {
                depth++;
            } else if (char === '}') {
                depth--;
            } else if (char === '>' && depth === 0) {
                break;
            }
        }
        found.push({ name: match[1], line: lineAt(match.index), tag: text.slice(match.index, index + 1) });
    }
    return found;
};

/** The value of each `prop` (JSX attribute or object key) that is an object literal: its text. */
const objectValues = (text, prop) => {
    const values = [];
    const pattern = new RegExp('\\b' + prop + '(=\\{|:\\s*)', 'g');
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
        // The first object literal of the value (after a JSX container and a condition, if any).
        let index = match.index + match[0].length;
        const end = text.indexOf('\n', index) === -1 ? text.length : text.indexOf('\n', index);
        const open = text.indexOf('{', match[0].startsWith(prop + '=') ? index : index - 1);
        if (open === -1 || open > end) {
            continue;
        }
        let depth = 0;
        for (index = open; index < text.length; index++) {
            if (text[index] === '{') {
                depth++;
            } else if (text[index] === '}' && --depth === 0) {
                break;
            }
        }
        values.push({ line: text.slice(0, match.index).split('\n').length, value: text.slice(open, index + 1) });
    }
    return values;
};

test('every button and tab of the interface carries a data-rw-* attribute', () => {
    // docs/UI-REDESIGN.md WP1.6: the browser scripts select by data-rw-*, never by English text,
    // so a button or tab without one cannot be reached by a later check.
    const sources = files(join(ROOT, 'src', 'frontend'), ['.js']);
    const bare = [];
    let count = 0;
    for (const path of sources) {
        const text = withoutComments(readFileSync(path, 'utf8'));
        const name = path.slice(ROOT.length + 1).replace(/\\/g, '/');
        for (const tag of openingTags(text, ['Button', 'Tab', 'button', 'MenuItem'])) {
            count++;
            if (!/\sdata-rw-[a-z-]+=/.test(tag.tag)) {
                bare.push(name + ':' + tag.line + ' ' + tag.tag.replace(/\s+/g, ' ').slice(0, 80));
            }
        }
        // The buttons that a Form or a Dialog renders from an object of Button props.
        for (const prop of ['submitButton', 'cancelButton']) {
            for (const item of objectValues(text, prop)) {
                count++;
                if (!/['"]data-rw-[a-z-]+['"]\s*:/.test(item.value)) {
                    bare.push(name + ':' + item.line + ' ' + prop + ' ' + item.value.replace(/\s+/g, ' ').slice(0, 80));
                }
            }
        }
    }
    expect(count).toBeGreaterThan(100);
    expect(bare).toEqual([]);
    // The scan itself: a tag over several lines, an attribute in an expression, a comment.
    const sample = withoutComments([
        '// <Button onClick={a}>in a comment</Button>',
        '/* <Tab title="x" /> */',
        '<Button',
        '    intent="primary"',
        '    onClick={() => go(a > b)}',
        '>',
        '<Tab data-rw-tab={id} title={<b>x</b>} />',
        "<Form submitButton={{ children: 'Save', 'data-rw-action': 'save' }} cancelButton={false} />",
        "const props = { submitButton: { children: 'Go' } };",
    ].join('\n'));
    expect(openingTags(sample, ['Button', 'Tab']).map(tag => [tag.name, tag.line, /data-rw-/.test(tag.tag)])).toEqual([['Button', 3, false], ['Tab', 7, true]]);
    expect(objectValues(sample, 'submitButton').map(item => [item.line, /data-rw-/.test(item.value)])).toEqual([[8, true], [9, false]]);
    expect(objectValues(sample, 'cancelButton')).toEqual([]);
});

/**
 * A page for auditPage without a browser: jsdom has no layout, so every element's box comes from
 * its data-box attribute ("left,top,right,bottom"; none: not rendered) and the computed style
 * from its inline style. Returns a function that runs a page function on it.
 */
const layoutPage = (body, { width = 390, scrollWidth = width, dir = 'ltr' } = {}) => {
    const dom = new JSDOM('<!doctype html><html dir="' + dir + '"><body>' + body + '</body></html>');
    const { window } = dom;
    // The box of one character (a range over it): its x from the data-x list of the text's element, 7 px wide on one line;
    // none for a character without an x (an isolate, which is drawn with no width).
    window.Range.prototype.getClientRects = function getClientRects() {
        const parent = this.startContainer.parentElement;
        const x = parent ? (parent.getAttribute('data-x') || '').split(',')[this.startOffset] : '';
        return x ? [{ left: Number(x), right: Number(x) + 7, top: 0, bottom: 16, width: 7, height: 16 }] : [];
    };
    const box = el => {
        const [left, top, right, bottom] = (el.getAttribute('data-box') || '0,0,0,0').split(',').map(Number);
        return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top };
    };
    window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
        return box(this);
    };
    window.Element.prototype.getClientRects = function getClientRects() {
        return box(this).width > 0 ? [box(this)] : [];
    };
    Object.defineProperty(window.document.documentElement, 'clientWidth', { value: width });
    Object.defineProperty(window.document.documentElement, 'scrollWidth', { value: scrollWidth });
    const computed = el => {
        const style = el.style;
        const directed = el.closest('[dir]');
        return {
            visibility: style.visibility || 'visible',
            display: style.display || 'block',
            opacity: style.opacity || '1',
            overflowX: style.overflowX || style.overflow || 'visible',
            overflowY: style.overflowY || style.overflow || 'visible',
            textOverflow: style.textOverflow || 'clip',
            webkitLineClamp: 'none',
            direction: directed ? directed.getAttribute('dir') : 'ltr',
        };
    };
    return (fn, ...args) => {
        const saved = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle, NodeFilter: globalThis.NodeFilter };
        Object.assign(globalThis, { document: window.document, getComputedStyle: computed, NodeFilter: window.NodeFilter });
        try {
            return fn(...args);
        } finally {
            Object.assign(globalThis, saved);
            if (saved.document === undefined) {
                delete globalThis.document;
            }
        }
    };
};

const PAGE = (content, box = '0,0,390,800') => '<div id="runway" data-box="' + box + '"><div data-rw-page="" data-box="' + box + '">' + content + '</div></div>';

test('the layout check finds a path in a <code> that does not wrap at 390 px, and the page that scrolls sideways', () => {
    // At 390 px the panel's container around Runway does not scroll: the code element and the
    // width of the document are all there is to see (the gap the review of WP1.6 found).
    const run = layoutPage(PAGE('<p data-box="0,0,390,20"><code data-box="0,0,1124,20">/var/www/vhosts/example.com/apps/app/bin/server</code></p>'), { scrollWidth: 1124 });
    const findings = run(auditPage, { dir: 'ltr', tabs: [] });
    expect(findings.map(item => item.kind).sort()).toEqual(['document', 'overflow']);
    expect(findings.find(item => item.kind === 'overflow').detail).toMatch(/^code "\/var\/www\/vhosts/);
    expect(findings.find(item => item.kind === 'document').detail).toBe('the document is 734 px wider than the window (widest: code "/var/www/vhosts/example.com/apps/app/bin/server")');
    // pre, a log and hidden decoration are no exception either.
    for (const content of ['<pre data-box="0,0,900,40">a long line</pre>', '<div data-rw-log="" data-box="0,0,390,40"><span data-box="0,0,900,20">a long line</span></div>',
        '<span aria-hidden="true" data-box="-40,0,20,20"></span>']) {
        expect(layoutPage(PAGE(content))(auditPage, { dir: 'ltr', tabs: [] }).map(item => item.kind)).toEqual(['overflow']);
    }
});

test('the layout check leaves alone what scrolls inside a box of Runway\'s own that fits the window', () => {
    const run = layoutPage(PAGE('<div style="overflow-x: auto" data-box="0,0,390,100"><pre data-box="0,0,2000,100">a long line</pre><code data-box="0,0,1500,20">/a/path</code></div>'));
    expect(run(auditPage, { dir: 'ltr', tabs: [] })).toEqual([]);
    // A scroller that itself reaches beyond the window does not count as one.
    const wide = layoutPage(PAGE('<div style="overflow-x: auto" data-box="0,0,600,100"><pre data-box="0,0,2000,100">a long line</pre></div>'));
    expect(wide(auditPage, { dir: 'ltr', tabs: [] }).map(item => item.detail)).toEqual(['div "a long line" spans 0..600 in a window of 390 px']);
});

test('a tab that is not in its strip must be listed by the strip\'s "more" item', () => {
    const strip = more => PAGE('<div class="pul-tabs" data-box="0,0,390,40">'
        + '<a role="tab" data-rw-tab="overview" data-box="0,0,120,40">Overview</a>'
        + '<a role="tab" data-rw-tab="settings" data-box="120,0,260,40">Settings</a>'
        + '<a role="tab" data-rw-tab="logs" style="visibility: hidden" data-box="260,0,400,40">Logs</a>'
        + '<a role="tab" data-rw-tab="help" data-box="0,0,0,0">Help</a>'
        + (more ? '<div class="pul-tabs__tab--more" data-box="300,0,390,40"><a role="tab">More</a></div>' : '')
        + '</div>');
    const tabs = ['overview', 'settings', 'logs', 'help'];
    const run = layoutPage(strip(true));
    expect(run(stripTabs, '#runway')).toEqual(['overview', 'settings']);
    expect(run(auditPage, { dir: 'ltr', tabs, behindMore: ['logs', 'help'] })).toEqual([]);
    // A "more" item somewhere is not enough: it must list the tab.
    expect(run(auditPage, { dir: 'ltr', tabs, behindMore: ['logs'] })).toEqual([
        { kind: 'hidden', detail: 'tab help is not in its strip, and its "more" item does not list it (it lists: logs)' },
    ]);
    expect(run(auditPage, { dir: 'ltr', tabs }).map(item => item.detail)).toEqual([
        'tab logs is not in its strip, and its "more" item does not list it (it lists: nothing)',
        'tab help is not in its strip, and its "more" item does not list it (it lists: nothing)',
    ]);
    expect(layoutPage(strip(false))(auditPage, { dir: 'ltr', tabs, behindMore: ['logs', 'help'] }).map(item => item.detail)).toEqual([
        'tab logs is neither in its strip nor behind a "more" item',
        'tab help is neither in its strip nor behind a "more" item',
    ]);
});

test('the text check reads the texts for screen readers only too, while the check for cut labels leaves them alone', () => {
    // A done or open item of the checklist says so in a hidden text ("To do"): left in English, it must be found.
    const content = PAGE('<span class="rw-visually-hidden" style="overflow: hidden" data-box="0,0,1,1">To do</span><p data-box="0,0,390,20">Tehtävät</p>');
    const run = layoutPage(content);
    const texts = run(pageTexts);
    expect(texts).toContain('To do');
    expect(textAuditor({ 'App.checklist.todo': 'To do' }, { 'App.checklist.todo': 'Tekemättä' })(texts)).toEqual([{ kind: 'english', text: 'To do', key: 'App.checklist.todo' }]);
    expect(run(auditPage, { dir: 'ltr', tabs: [] })).toEqual([]);
});

test('the smoke test checks the label of a running application\'s start in every language it runs, and plants a hidden English text', () => {
    const smoke = readFileSync(join(ROOT, 'scripts', 'ui-smoke.ts'), 'utf8');
    expect(smoke).toMatch(/\[data-rw-fact="started"\]/);
    expect(smoke).toMatch(/localeStrings\(run\.locale\)\['App\.hero\.started'\]/);
    expect(smoke).toMatch(/rw-planted-hidden-text/);
});

test('a right-to-left run fails on a page that is not right to left', () => {
    const content = PAGE('<p data-box="0,0,390,20">text</p>');
    expect(layoutPage(content, { dir: 'ltr' })(auditPage, { dir: 'rtl', tabs: [] })).toEqual([{ kind: 'direction', detail: 'the page is not right to left' }]);
    expect(layoutPage(content, { dir: 'rtl' })(auditPage, { dir: 'rtl', tabs: [] })).toEqual([]);
});

test('a right-to-left run finds a path that its sentence draws out of order, read from the boxes of its characters', () => {
    // "اختياري، مثل /healthz.": the Arabic letters from the right, the Latin run from x = 100 to the left of them. Drawn
    // as a browser draws the unisolated path, the "/" stands behind the run ("healthz/"); isolated, in front of it.
    const sentence = (path, slash) => {
        const text = 'اختياري، مثل ' + path + '.';
        const start = text.indexOf('/');
        const xs = Array.from(text, (char, index) => {
            if (/[\u2066-\u2069]/.test(char)) {
                return '';
            }
            if (index === start) {
                return String(slash);
            }
            return String(index > start && index < start + 8 ? 100 + (index - start - 1) * 8 : 380 - index * 8);
        });
        return PAGE('<p data-box="0,0,390,20" data-x="' + xs.join(',') + '">' + text + '</p>');
    };
    const drawnOutOfOrder = layoutPage(sentence('/healthz', 160), { dir: 'rtl' })(auditPage, { dir: 'rtl', tabs: [] });
    expect(drawnOutOfOrder).toEqual([{ kind: 'direction', detail: '"/healthz" is drawn out of order in "اختياري، مثل /healthz.": isolate it (CodeText, isolate(), or U+2066 ... U+2069 in the translation)' }]);
    expect(layoutPage(sentence('\u2066/healthz\u2069', 92), { dir: 'rtl' })(auditPage, { dir: 'rtl', tabs: [] })).toEqual([]);
    // A left-to-right run does not read it; neither does text hidden from the eye.
    expect(layoutPage(sentence('/healthz', 160), { dir: 'ltr' })(auditPage, { dir: 'ltr', tabs: [] })).toEqual([]);
    const hidden = sentence('/healthz', 160).replace('<p ', '<p aria-hidden="true" ');
    expect(layoutPage(hidden, { dir: 'rtl' })(auditPage, { dir: 'rtl', tabs: [] })).toEqual([]);
});

test('a right-to-left run finds a number drawn apart from its unit, and leaves a number before a right-to-left word alone', () => {
    // "الذاكرة 2.0 MiB" as a browser draws it without a Quantity: the unit left of the number ("MiB 2.0").
    const page = (text, xs) => PAGE('<p data-box="0,0,390,20" data-x="' + xs.join(',') + '">' + text + '</p>');
    const apart = page('الذاكرة 2.0 MiB', [380, 372, 364, 356, 348, 340, 332, 324, 140, 148, 156, 132, 100, 108, 116]);
    expect(layoutPage(apart, { dir: 'rtl' })(auditPage, { dir: 'rtl', tabs: [] })).toEqual([
        { kind: 'direction', detail: '"2.0 MiB": the number and its unit are drawn apart in "الذاكرة 2.0 MiB": make it one Quantity' },
    ]);
    // Together (a Quantity, or the number after a Latin word: "Go 1.27.4"), nothing is found; nor after a number a right-to-left word.
    const together = page('الذاكرة 2.0 MiB', [380, 372, 364, 356, 348, 340, 332, 324, 100, 108, 116, 124, 132, 140, 148]);
    expect(layoutPage(together, { dir: 'rtl' })(auditPage, { dir: 'rtl', tabs: [] })).toEqual([]);
    const rtlWord = page('منذ 5 دقائق', [380, 372, 364, 356, 300, 292, 250, 242, 234, 226, 218]);
    expect(layoutPage(rtlWord, { dir: 'rtl' })(auditPage, { dir: 'rtl', tabs: [] })).toEqual([]);
});

test('the smoke test checks the card drawers in the low and narrow windows where they grew wider than the window (review of WP2.3)', () => {
    const smoke = readFileSync(join(ROOT, 'scripts', 'ui-smoke.ts'), 'utf8');
    const windows = /const DRAWER_WINDOWS = (\[\[[^;]*\]\]);/.exec(smoke);
    expect(windows).not.toBeNull();
    expect(JSON.parse(windows[1])).toEqual(expect.arrayContaining([[480, 700], [640, 360], [844, 390], [1280, 400]]));
    expect(smoke).toMatch(/tab\.page\.evaluate\(drawerFit\)/);
});

test('the smoke test reads the card drawers in every language and fits two of them into the low and narrow windows (WP3.2 to WP3.5)', () => {
    const smoke = readFileSync(join(ROOT, 'scripts', 'ui-smoke.ts'), 'utf8');
    const list = name => {
        const found = new RegExp(`const ${name} = (\\[[^\\]]*\\]);`).exec(smoke);
        expect(found).not.toBeNull();
        return JSON.parse(found[1].replace(/'/g, '"'));
    };
    expect(list('APP_CARD_DRAWERS')).toEqual(['source', 'commands', 'env', 'web', 'health', 'triggers', 'zerodowntime', 'history', 'preflight', 'releases', 'processes',
        'schedules', 'notifications', 'backup', 'danger']);
    // The task drawers of WP3.5, each with the body the smoke test waits for.
    expect(list('APP_TASK_DRAWERS')).toEqual(['logs', 'command', 'usage', 'help', 'fetch', 'sample']);
    expect(smoke).toMatch(/for \(const id of APP_TASK_DRAWERS\)/);
    // The administrator's cards only for the administrator: a customer has the read-only card instead.
    expect(list('APP_ADMIN_DRAWERS')).toEqual(['limits', 'isolation']);
    expect(smoke).toMatch(/for \(const id of admin \? APP_CARD_DRAWERS\.concat\(APP_ADMIN_DRAWERS\) : APP_CARD_DRAWERS\)/);
    expect(smoke).toMatch(/for \(const id of APP_DRAWER_FIT_SAMPLE\)/);
    // Each drawer's form exists in the interface under the data attribute the smoke test waits for, and every
    // card whose drawer is built is in one of the two lists.
    const forms = files(join(ROOT, 'src', 'frontend', 'app', 'cards'), ['.js']).map(path => readFileSync(path, 'utf8')).join('\n');
    list('APP_CARD_DRAWERS').concat(list('APP_ADMIN_DRAWERS')).forEach(id => expect(forms).toContain('data-rw-form="' + id + '"'));
    expect(list('APP_CARD_DRAWERS').concat(list('APP_ADMIN_DRAWERS')).sort()).toEqual(BUILT.cards.slice().sort());
});

test('the smoke test fails on every finding of the layout check, the width of the page included', () => {
    const smoke = readFileSync(join(ROOT, 'scripts', 'ui-smoke.ts'), 'utf8');
    // The finding kinds are not filtered before the check (the document kind used to be only a note).
    expect(smoke).not.toMatch(/kind\s*!==\s*'document'/);
    expect(smoke).toMatch(/check\(label \+ ': layout', findings\.length === 0/);
    // The self-test plants a <code> that does not wrap at 390 px, and a tab that "more" does not list.
    expect(smoke).toMatch(/plantOverflow\(tab, 'code'\)/);
    expect(smoke).toMatch(/behindMore: behind\.filter/);
});
