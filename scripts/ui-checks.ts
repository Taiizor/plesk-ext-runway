// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The checks of the UI smoke test (scripts/ui-smoke.ts) that do not need a browser, and the one
 * function that runs inside the page (auditPage). Kept apart from the script so that
 * tests/frontend/uiSmoke.test.js can test them without a panel.
 *
 * docs/UI-REDESIGN.md section 11.4 (item 6 of the process) and section 12.5: the smoke test runs
 * the panel in en-US and, emulated in the browser, in fi-FI, de-DE, ru-RU, ar and he-IL, and fails
 * on horizontal overflow, a truncated button label, a hidden tab or section name, a control laid
 * over another or over text, a mirrored chart axis, a technical fragment that a right-to-left page
 * shows out of order, a text left in English (or a missing key shown as "[Some.key]") and a console
 * error.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dir, '..');
export const LOCALES = join(ROOT, 'src', 'plib', 'resources', 'locales');

/**
 * The languages of the locale runs: the three longest Latin and Cyrillic ones that the panel has,
 * and the two right-to-left ones, Arabic and Hebrew (WP6.2: Hebrew has no letters of its own for
 * Latin abbreviations, prefixes joined by a hyphen and its own plural forms of the imperative).
 */
export const SMOKE_LOCALES = [
    { code: 'fi-FI', dir: 'ltr' },
    { code: 'de-DE', dir: 'ltr' },
    { code: 'ru-RU', dir: 'ltr' },
    { code: 'ar', dir: 'rtl' },
    { code: 'he-IL', dir: 'rtl' },
] as const;

export type Strings = Record<string, string>;

const RE_ENTRY = /^\s*'([A-Za-z0-9_.-]+)'\s*=>\s*(?:'((?:[^'\\]|\\.)*)'|(\[))\s*,?\s*$/;
const RE_CLOSE = /^\s*\],?\s*;?\s*$/;

/** The PHP string literal's value: \' and \\ are the only escapes of a single-quoted string. */
const unescape = (value: string): string => value.replace(/\\(['\\])/g, '$1');

/**
 * {dotted key: text} of a locale file (one entry per line, nested sections for the app file), as
 * the panel hands the strings of the extension to its page: flat, with dotted keys. The same
 * reading as parse_lines() of tests/check_locales.py.
 */
export const parseLocale = (text: string): Strings => {
    const strings: Strings = {};
    const stack: string[] = [];
    for (const line of text.split(/\r?\n/)) {
        const stripped = line.trim();
        if (!stripped || stripped.startsWith('//')) {
            continue;
        }
        const match = RE_ENTRY.exec(line);
        if (match) {
            if (match[3]) {
                stack.push(match[1]);
            } else {
                strings[[...stack, match[1]].join('.')] = unescape(match[2]);
            }
            continue;
        }
        if (RE_CLOSE.test(line) && stack.length) {
            stack.pop();
        }
    }
    return strings;
};

/** The frontend strings of a locale (src/plib/resources/locales/app/<code>.php). */
export const localeStrings = (code: string): Strings => parseLocale(readFileSync(join(LOCALES, 'app', code + '.php'), 'utf8'));

const requireHere = createRequire(import.meta.url);

/** {dotted key: text} of a nested message object ({Pagination: {itemsPerPage: '...'}}). */
const flatten = (messages: Record<string, unknown>, prefix = ''): Strings => {
    const strings: Strings = {};
    for (const [name, value] of Object.entries(messages || {})) {
        if (typeof value === 'string') {
            strings[prefix + name] = value;
        } else if (value && typeof value === 'object') {
            Object.assign(strings, flatten(value as Record<string, unknown>, prefix + name + '.'));
        }
    }
    return strings;
};

/**
 * The built-in messages of the Plesk UI library for a locale (the build-time copy in
 * node_modules), flat with dotted keys ("Pagination.itemsPerPage"). The library's components look
 * their texts up in Runway's strings first (the SDK's LocaleProvider) and fall back to these, in
 * the language the panel set for the library, else in English: lib/libraryTexts.js.
 */
export const libraryStrings = (code = 'en-US'): Strings => {
    const loaded = requireHere(join(ROOT, 'node_modules', '@plesk', 'ui-library', 'cjs', 'locales', code + '.js'));
    return flatten((loaded && loaded.default) || loaded);
};

/**
 * The English texts a page of Runway can show: Runway's en-US strings and the library's English
 * defaults (the texts of its own components: a close button, a sort button, the pagination). A
 * library text that Runway's strings do not translate is one the audit reports in another
 * language, also as an accessible name or a title.
 */
export const englishStrings = (): Strings => ({ ...libraryStrings('en-US'), ...localeStrings('en-US') });

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type TextFinding = { kind: 'english' | 'missing' | 'placeholder'; text: string; key?: string };

/**
 * A function that names the texts of a page in `code` that are not in that language: a text
 * that is the en-US value of a key whose translation differs (and that is no translation of any
 * key in that language either), with a placeholder matching any value (`english`: Runway's
 * en-US strings, or englishStrings() with the library's defaults, whose keys Runway's strings
 * may not have at all); a key shown instead of
 * its text ("[Some.key]", what the library shows for a key the strings do not have); and a
 * placeholder that nobody filled ("%%name%%"). Texts that are the same in both languages (product
 * names, KEEP_ENGLISH) never count: their translation equals the English value.
 */
export const textAuditor = (english: Strings, local: Strings) => {
    const localValues = new Set(Object.values(local));
    const exact = new Map<string, string>();
    const patterns: { re: RegExp; key: string }[] = [];
    for (const [key, value] of Object.entries(english)) {
        if (!value || local[key] === value || localValues.has(value) || !/\p{L}{2}/u.test(value.replace(/%%\w+%%/g, ''))) {
            continue;
        }
        if (value.includes('%%')) {
            // Enough literal text around the placeholders that a value cannot match by accident.
            if (value.replace(/%%\w+%%/g, '').replace(/[^\p{L}]/gu, '').length >= 6) {
                patterns.push({ re: new RegExp('^' + value.split(/%%\w+%%/).map(escapeRegExp).join('.+?') + '$', 's'), key });
            }
        } else if (!exact.has(value)) {
            exact.set(value, key);
        }
    }
    return (texts: string[]): TextFinding[] => {
        const findings: TextFinding[] = [];
        const seen = new Set<string>();
        const add = (finding: TextFinding) => {
            const id = finding.kind + '|' + finding.text;
            if (!seen.has(id)) {
                seen.add(id);
                findings.push(finding);
            }
        };
        for (const raw of texts) {
            const text = raw.replace(/\s+/g, ' ').trim();
            if (!text) {
                continue;
            }
            for (const match of text.matchAll(/\[([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+)\]/g)) {
                // A key of en-US, or anything shaped like one of Runway's keys ("Domain.form.title").
                if (english[match[1]] !== undefined || /^[A-Z][A-Za-z0-9]*(\.[A-Za-z0-9_-]+)+$/.test(match[1])) {
                    add({ kind: 'missing', text: match[0], key: match[1] });
                }
            }
            const placeholder = /%%\w+%%/.exec(text);
            if (placeholder) {
                add({ kind: 'placeholder', text });
            }
            const key = exact.get(text);
            if (key) {
                add({ kind: 'english', text, key });
                continue;
            }
            const pattern = patterns.find(item => item.re.test(text));
            if (pattern) {
                add({ kind: 'english', text, key: pattern.key });
            }
        }
        return findings;
    };
};

/**
 * Strings in which one key is planted back in English (the self-test of the smoke test: a run
 * with it must fail). Returns the strings and the planted text.
 */
export const plantEnglish = (english: Strings, local: Strings, key: string): { strings: Strings; text: string } => {
    if (english[key] === undefined || local[key] === undefined) {
        throw new Error('cannot plant an untranslated text: no key ' + key);
    }
    return { strings: { ...local, [key]: english[key] }, text: english[key] };
};

export type PageFinding = { kind: 'overflow' | 'truncated' | 'hidden' | 'overlap' | 'chart' | 'document' | 'direction'; detail: string };

/**
 * dir: the direction the page must have. tabs: the data-rw-tab ids the page must offer.
 * behindMore: the ids that the "more" items of the page's tab strips list when opened
 * (scripts/ui-browser.ts, moreTabIds); a tab that is not in its strip must be one of them.
 */
export type AuditOptions = { dir: 'ltr' | 'rtl'; tabs: string[]; behindMore?: string[] };

/**
 * Runs inside the page (page.evaluate): what is wrong with the layout of Runway's part of the
 * page at the current width. Self-contained, it may not use anything from outside.
 *   overflow   an element of #runway (or of an open dialog) reaches beyond the left or right edge
 *              of the window without a scrolling or clipping container of Runway's own around it
 *              that stays inside the window; code, pre, logs and hidden decoration included (a
 *              path in a <code> that does not wrap scrolls the page as much as any text)
 *   truncated  a button, link button, tab, heading or section title whose text is cut (a box
 *              with hidden overflow or an ellipsis that is narrower than its text)
 *   hidden     a tab of `tabs` that is neither in the tab strip (visible, inside the window) nor
 *              listed by the "more" item of that strip (`behindMore`)
 *   overlap    a select over its neighbour, two checkboxes in a row closer than 8 px (the checks of
 *              the first smoke test), a checkbox laid over a text of its row or card
 *   chart      a chart body that is not left to right, or whose time axis runs the wrong way
 *   document   the document is wider than the window: the page scrolls sideways, whatever part
 *              of it causes that (the widest elements are named)
 *   direction  a right-to-left run whose page is not right to left, or a technical fragment of a
 *              right-to-left page (a path, an address, a file name, an option: a run of Latin text)
 *              whose characters the browser draws out of order because nothing isolates it from
 *              the sentence around it ("/healthz" drawn as "healthz/"; docs/UI-REDESIGN.md section
 *              11.2, rule 1), or a number and its Latin unit drawn apart ("MiB 2.0" for "2.0 MiB",
 *              rule 2); read from the rendering, character by character
 * Every finding fails the smoke test. Texts in pre, code and log blocks may scroll inside their
 * box, so they are not checked for a cut label; their box must still fit the window.
 */
export const auditPage = (options: AuditOptions): PageFinding[] => {
    const findings: PageFinding[] = [];
    const width = document.documentElement.clientWidth;
    const describe = (el: Element): string => {
        const html = el as HTMLElement;
        const attrs = Array.from(el.attributes).filter(attr => attr.name.indexOf('data-rw-') === 0).map(attr => '[' + attr.name + (attr.value ? '="' + attr.value + '"' : '') + ']').join('');
        const cls = typeof html.className === 'string' && html.className ? '.' + html.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
        const text = (html.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50);
        return el.tagName.toLowerCase() + attrs + cls + (text ? ' "' + text + '"' : '');
    };
    const visible = (el: Element): boolean => {
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) {
            return false;
        }
        const style = getComputedStyle(el);
        return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0;
    };
    const scopes = [document.getElementById('runway'), ...Array.from(document.querySelectorAll('[role="dialog"]'))]
        .filter((el): el is HTMLElement => Boolean(el) && visible(el as Element));
    const inScope = (selector: string): HTMLElement[] => {
        const found = new Set<HTMLElement>();
        scopes.forEach(scope => scope.querySelectorAll(selector).forEach(el => found.add(el as HTMLElement)));
        return Array.from(found);
    };
    // Texts that may scroll or be cut inside their own box (code, logs, hidden decoration, and the
    // texts for screen readers only, which are clipped to one pixel on purpose): not checked for a
    // cut label. The overflow check below does not skip them.
    const skipped = (el: Element) => Boolean(el.closest('pre, code, kbd, samp, .pul-console-output, [data-rw-log], [aria-hidden="true"], .rw-visually-hidden'));
    // Scrolled or clipped on purpose by a container of Runway's own (a wide table, a tab strip)
    // that itself stays inside the window: not the page's overflow. The panel's containers around
    // Runway do not count: content that is wider than them makes the page scroll sideways.
    const contained = (el: Element): boolean => {
        const scope = scopes.find(item => item.contains(el));
        for (let node = el.parentElement; node && node !== scope && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
                const rect = node.getBoundingClientRect();
                return rect.left >= -1 && rect.right <= width + 1;
            }
        }
        return false;
    };
    const overflowing = inScope('*').filter(el => visible(el) && el.getClientRects().length > 0)
        .filter(el => {
            const rect = el.getBoundingClientRect();
            return (rect.right > width + 1 || rect.left < -1) && !contained(el);
        });
    // Only the outermost element of each overflowing branch.
    overflowing.filter(el => !overflowing.some(other => other !== el && other.contains(el)))
        .slice(0, 8)
        .forEach(el => {
            const rect = el.getBoundingClientRect();
            findings.push({ kind: 'overflow', detail: describe(el) + ' spans ' + Math.round(rect.left) + '..' + Math.round(rect.right) + ' in a window of ' + width + ' px' });
        });
    // The panel's container that scrolls Runway's page: wider content makes it scroll sideways.
    const runway = document.getElementById('runway');
    for (let node = runway ? runway.parentElement : null; node && node !== document.documentElement; node = node.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(node).overflowX)) {
            if (node.scrollWidth > node.clientWidth + 1) {
                findings.push({ kind: 'overflow', detail: 'the content area around Runway scrolls sideways (' + node.scrollWidth + ' px of ' + node.clientWidth + ' px)' });
            }
            break;
        }
    }
    const docOverflow = document.documentElement.scrollWidth - width;
    if (docOverflow > 1) {
        // The outermost elements that reach beyond the window, wherever they are: what to look at.
        const wide = Array.from(document.body ? document.body.querySelectorAll('*') : []).filter(el => {
            const rect = el.getBoundingClientRect();
            return (rect.right > width + 1 || rect.left < -1) && visible(el);
        });
        const culprits = wide.filter(el => !wide.some(other => other !== el && other.contains(el))).slice(0, 3).map(describe);
        findings.push({ kind: 'document', detail: 'the document is ' + docOverflow + ' px wider than the window' + (culprits.length ? ' (widest: ' + culprits.join('; ') + ')' : '') });
    }

    // A text that is cut: the element or one of its descendants clips (hidden overflow, an
    // ellipsis, a line clamp) and is narrower or lower than what it holds.
    const cut = (el: HTMLElement): HTMLElement | null => {
        const candidates = [el, ...Array.from(el.querySelectorAll('*'))] as HTMLElement[];
        for (const node of candidates) {
            if (!visible(node) || skipped(node) || node.tagName === 'svg' || node.closest('svg')) {
                continue;
            }
            const style = getComputedStyle(node);
            const clips = /(hidden|clip)/.test(style.overflowX) || style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none' && style.webkitLineClamp !== '';
            if (!clips) {
                continue;
            }
            if (node.scrollWidth > node.clientWidth + 1 || (/(hidden|clip)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 2 && node.clientHeight > 0)) {
                // A box that clips but has no text of its own (an icon frame, an empty wrapper) does not cut a label.
                if ((node.innerText || '').trim()) {
                    return node;
                }
            }
        }
        return null;
    };
    const labelled = inScope('button, a.pul-button, [role="button"], [role="tab"], [role="menuitem"], .pul-section__title, .pul-panel__title, h1, h2, h3, h4, h5, [role="heading"], legend, label, .pul-tabs__tab-title')
        .filter(el => visible(el) && !skipped(el) && (el.innerText || '').trim());
    const reported = new Set<HTMLElement>();
    for (const el of labelled) {
        const node = cut(el);
        if (node && !reported.has(node)) {
            reported.add(node);
            findings.push({ kind: 'truncated', detail: describe(el) + ' (cut at ' + node.tagName.toLowerCase() + ': ' + node.clientWidth + ' of ' + node.scrollWidth + ' px)' });
        }
    }

    // Tabs: every expected tab is in a strip, visible inside the window, or listed by its "more" item (the console's
    // menu of a narrow window counts as one, WP5.1).
    const behindMore = options.behindMore || [];
    for (const id of options.tabs) {
        const strip = inScope('[role="tab"][data-rw-tab="' + id + '"], .pul-tabs__link[data-rw-tab="' + id + '"]').filter(visible);
        if (strip.length) {
            const rect = strip[0].getBoundingClientRect();
            if (rect.right > width + 1 || rect.left < -1) {
                findings.push({ kind: 'hidden', detail: 'tab ' + id + ' lies outside the window (' + Math.round(rect.left) + '..' + Math.round(rect.right) + ')' });
            }
            continue;
        }
        const more = inScope('.pul-tabs__tab--more, [data-rw-tab-menu] [data-rw-action="tab-menu"]').filter(visible);
        if (!more.length) {
            findings.push({ kind: 'hidden', detail: 'tab ' + id + ' is neither in its strip nor behind a "more" item' });
        } else if (behindMore.indexOf(id) === -1) {
            findings.push({ kind: 'hidden', detail: 'tab ' + id + ' is not in its strip, and its "more" item does not list it (it lists: ' + (behindMore.join(', ') || 'nothing') + ')' });
        }
    }

    // Controls laid over each other or over text.
    const overlaps = (a: DOMRect, b: DOMRect, slack = 1) => a.left < b.right - slack && a.right > b.left + slack && a.top < b.bottom - slack && a.bottom > b.top + slack;
    for (const select of inScope('.pul-select').filter(visible)) {
        const rect = select.getBoundingClientRect();
        const siblings = select.parentElement ? Array.from(select.parentElement.children).filter(child => child !== select && visible(child)) : [];
        for (const sibling of siblings) {
            if (overlaps(rect, sibling.getBoundingClientRect())) {
                findings.push({ kind: 'overlap', detail: describe(select) + ' lies over ' + describe(sibling) });
            }
        }
    }
    const boxes = inScope('.pul-checkbox').filter(visible);
    for (const box of boxes) {
        const next = box.nextElementSibling as HTMLElement | null;
        if (next && next.classList.contains('pul-checkbox') && visible(next)) {
            const a = box.getBoundingClientRect();
            const b = next.getBoundingClientRect();
            const sameRow = a.top < b.bottom - 2 && a.bottom > b.top + 2;
            // The gap between the two boxes, whichever way the row runs.
            const gap = Math.max(b.left - a.right, a.left - b.right);
            if (sameRow && gap < 8) {
                findings.push({ kind: 'overlap', detail: 'two checkboxes ' + Math.round(gap) + ' px apart: ' + describe(box) });
            }
        }
        const mark = (box.querySelector('.pul-checkbox__indicator') || box.querySelector('input')) as HTMLElement | null;
        const area = mark && visible(mark) ? mark.getBoundingClientRect() : null;
        const row = box.closest('tr, li, [role="row"]');
        if (!area || !row) {
            continue;
        }
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const parent = node.parentElement;
            if (!parent || box.contains(parent) || !(node.textContent || '').trim() || !visible(parent)) {
                continue;
            }
            const range = document.createRange();
            range.selectNodeContents(node);
            if (Array.from(range.getClientRects()).some(rect => overlaps(area, rect, 2))) {
                findings.push({ kind: 'overlap', detail: 'a checkbox lies over the text "' + (node.textContent || '').trim().slice(0, 40) + '"' });
                break;
            }
        }
    }

    // Charts: the body is left to right in every locale, the earliest time on the left.
    document.querySelectorAll('#runway [data-rw-chart]').forEach(chart => {
        const style = getComputedStyle(chart);
        if (style.direction !== 'ltr') {
            findings.push({ kind: 'chart', detail: 'a chart body runs ' + style.direction + ' (it must be left to right in every locale)' });
            return;
        }
        // The time axis of ui/ChartCard.js: SVG texts marked data-rw-axis="time", the earliest first.
        const labels = Array.from(chart.querySelectorAll('[data-rw-axis="time"]')).filter(label => /\d/.test(label.textContent || '') && visible(label as HTMLElement));
        if (labels.length >= 2) {
            const first = labels[0].getBoundingClientRect();
            const last = labels[labels.length - 1].getBoundingClientRect();
            if (first.left > last.left) {
                findings.push({ kind: 'chart', detail: 'the time axis of a chart is mirrored (' + (labels[0].textContent || '') + ' right of ' + (labels[labels.length - 1].textContent || '') + ')' });
            }
            // The labels side by side, none over the next (the ends of 24 hours carry a weekday).
            labels.slice(1).forEach((label, index) => {
                const before = labels[index].getBoundingClientRect();
                if (before.right > label.getBoundingClientRect().left + 1) {
                    findings.push({ kind: 'chart', detail: 'the time axis labels of a chart overlap (' + (labels[index].textContent || '') + ' and ' + (label.textContent || '') + ')' });
                }
            });
        }
    });
    if (options.dir === 'rtl' && document.documentElement.dir !== 'rtl') {
        findings.push({ kind: 'direction', detail: 'the page is not right to left' });
    }
    if (options.dir === 'rtl') {
        // A run of Latin text without right-to-left letters, isolates and white space, without the brackets, quotes and
        // sentence punctuation around it and the hyphen of a Hebrew prefix ("ב-GitHub"): its characters must stand left
        // to right on their line. The same reading as unisolated_fragments() of tests/check_locales.py.
        const rtlLetter = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
        const token = /[^\s\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u2066-\u2069]+/g;
        const openers = '([{\u00ab"\'\u201c\u2018';
        const closers = ')]}\u00bb"\'\u201d\u2019.,;:!?\u060c\u061b\u061f';
        const seenFragments = new Set<string>();
        const range = document.createRange();
        const charRect = (node: Node, index: number): DOMRect | null => {
            range.setStart(node, index);
            range.setEnd(node, index + 1);
            const rect = typeof range.getClientRects === 'function' ? range.getClientRects()[0] : null;
            return rect && rect.width > 0 ? rect : null;
        };
        for (const scope of scopes) {
            const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const parent = node.parentElement;
                const text = node.textContent || '';
                if (!parent || !/[A-Za-z]/.test(text) || parent.closest('svg, script, style, [aria-hidden="true"], .rw-visually-hidden')) {
                    continue;
                }
                for (const match of text.matchAll(token)) {
                    let begin = match.index || 0;
                    let end = begin + match[0].length;
                    const prefixed = begin > 0 && rtlLetter.test(text[begin - 1]);
                    while (begin < end && (openers.indexOf(text[begin]) !== -1 || (prefixed && '-\u05be'.indexOf(text[begin]) !== -1))) {
                        begin++;
                    }
                    while (begin < end && closers.indexOf(text[end - 1]) !== -1) {
                        end--;
                    }
                    const fragment = text.slice(begin, end);
                    if (fragment.length < 2 || !/[A-Za-z]/.test(fragment) || seenFragments.has(fragment + '|' + text)) {
                        continue;
                    }
                    let last: DOMRect | null = null;
                    for (let index = begin; index < end; index++) {
                        const rect = charRect(node, index);
                        if (!rect) {
                            continue;
                        }
                        const sameLine = last && rect.top < last.bottom - 2 && rect.bottom > last.top + 2;
                        if (last && sameLine && rect.left + rect.right < last.left + last.right - 1) {
                            seenFragments.add(fragment + '|' + text);
                            findings.push({ kind: 'direction', detail: '"' + fragment + '" is drawn out of order in "' + text.replace(/\s+/g, ' ').trim().slice(0, 80)
                                + '": isolate it (CodeText, isolate(), or U+2066 ... U+2069 in the translation)' });
                            break;
                        }
                        last = rect;
                    }
                }
                // A number and the Latin unit after it in one text ("2.0 MiB", rule 2 of 11.2): drawn apart, the unit
                // stands left of the number ("MiB 2.0") unless a Quantity isolates the two.
                for (const match of text.matchAll(/\d[\s\u00a0\u202f]+[A-Za-z]/g)) {
                    const digit = charRect(node, match.index || 0);
                    const letter = charRect(node, (match.index || 0) + match[0].length - 1);
                    if (digit && letter && letter.top < digit.bottom - 2 && letter.bottom > digit.top + 2 && letter.left + letter.right < digit.left + digit.right - 1) {
                        const from = text.slice(0, (match.index || 0) + 1).search(/[\d.,]*$/);
                        const quantity = text.slice(from).replace(/^([\d.,]+[\s\u00a0\u202f]+[A-Za-z/%]+).*$/s, '$1');
                        if (!seenFragments.has(quantity + '|' + text)) {
                            seenFragments.add(quantity + '|' + text);
                            findings.push({ kind: 'direction', detail: '"' + quantity + '": the number and its unit are drawn apart in "' + text.replace(/\s+/g, ' ').trim().slice(0, 80)
                                + '": make it one Quantity' });
                        }
                    }
                }
            }
        }
    }
    return findings;
};

/**
 * Runs inside the page: the data-rw-tab ids of the tabs that their strips show, visible and inside
 * the window, in the order of the page (the tabs that do not fit are behind a "more" item).
 */
export const stripTabs = (scope = '#runway'): string[] => {
    const width = document.documentElement.clientWidth;
    return Array.from(document.querySelectorAll(scope + ' [role="tab"][data-rw-tab]')).filter(link => {
        const rect = link.getBoundingClientRect();
        const style = getComputedStyle(link);
        return rect.width >= 1 && rect.height >= 1 && style.visibility !== 'hidden' && style.display !== 'none'
            && Number(style.opacity) > 0 && rect.left >= -1 && rect.right <= width + 1;
    }).map(link => link.getAttribute('data-rw-tab') || '');
};

/**
 * Runs inside the page: the texts a person reads in Runway's part of the page (text nodes,
 * placeholders, accessible names and titles), without code, logs and hidden text.
 */
export const pageTexts = (): string[] => {
    const texts: string[] = [];
    const scopes = [document.getElementById('runway'), ...Array.from(document.querySelectorAll('[role="dialog"], .pul-toast'))].filter(Boolean) as HTMLElement[];
    const skip = (el: Element | null) => !el || Boolean(el.closest('pre, code, kbd, samp, .pul-console-output, [data-rw-log], [lang="en"], [translate="no"], script, style'));
    for (const scope of scopes) {
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const parent = node.parentElement;
            if (skip(parent)) {
                continue;
            }
            const style = parent ? getComputedStyle(parent) : null;
            if (style && (style.display === 'none' || style.visibility === 'hidden')) {
                continue;
            }
            const text = (node.textContent || '').trim();
            if (text) {
                texts.push(text);
            }
        }
        scope.querySelectorAll('[placeholder], [aria-label], [title]').forEach(el => {
            if (skip(el)) {
                return;
            }
            ['placeholder', 'aria-label', 'title'].forEach(name => {
                const value = el.getAttribute(name);
                if (value && value.trim()) {
                    texts.push(value.trim());
                }
            });
        });
        // A whole element's text, for translations that the page assembles from parts with
        // placeholders (a label with a value element inside).
        scope.querySelectorAll('span, div, p, li, td, th, label, legend, button, a, h1, h2, h3, h4, h5').forEach(el => {
            if (skip(el) || el.children.length === 0 || el.children.length > 4) {
                return;
            }
            const text = ((el as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim();
            if (text && text.length < 300) {
                texts.push(text);
            }
        });
    }
    return texts;
};
