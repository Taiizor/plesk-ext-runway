// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * UI smoke test against the local Plesk test container (docs/UI-REDESIGN.md sections 11.4 and
 * 12.5): every page and tab of Runway as the administrator and as the customer, light and dark,
 * at 390 and 1440 px (also every section of the console's Settings tab and of the manual form, the
 * save bar of an unsaved change with "Review changes", and "Edit all policies on one page" of the
 * Server page); the same pages in fi-FI, de-DE, ru-RU, Arabic and Hebrew (right to left) at
 * 390, 1024 and 1440 px; the home with 500 domains; the loading and error states of the four pages.
 * It selects by the data-rw-* attributes of the interface, never by English text, and fails on:
 *
 * - a console or page error of the panel's own origin;
 * - horizontal overflow of Runway's part of the page, a truncated button label, a tab or section
 *   name that is cut or hidden, a control laid over another or over text, a mirrored chart axis,
 *   in Arabic and Hebrew a path, address or file name drawn out of order ("healthz/") and a number
 *   drawn apart from its unit ("MiB 2.0")
 *   (scripts/ui-checks.ts, auditPage);
 * - in a language other than English: a text left in English (Runway's own, or a default text of
 *   the UI library's components that Runway's strings do not translate; also an accessible name
 *   or a title), a key shown instead of its text ("[Some.key]"), a placeholder nobody filled;
 * - a write to the API (the test reads; it never changes the server).
 *
 * Requests to other hosts are aborted, and the languages are emulated in the browser (the test
 * container's license runs the panel in en-US only): scripts/ui-browser.ts. It needs the demo data
 * (bash scripts/seed-demo.sh): the three demo applications, a domain without an application and the
 * customer with the Runway permission. Without the customer the run fails (half the role matrix).
 *
 * Usage (from WSL with the Chrome of Windows: bun.exe scripts/ui-smoke.ts; the variables below reach
 * a Windows process only when WSLENV names them, e.g. WSLENV=UI_SMOKE_ONLY:UI_SMOKE_LOCALES):
 *   bun run test:ui
 *   UI_SMOKE_ONLY=pages,locales,home500,states,selftest bun run test:ui      (parts; default: all)
 *   UI_SMOKE_LOCALES=fi-FI,he-IL bun run test:ui   (languages of the locale runs; default: all five)
 *   UI_SMOKE_PLANT=overflow bun run test:ui        a planted overflow: the run must fail
 *   UI_SMOKE_PLANT=code-overflow bun run test:ui   a planted path in a <code> that does not wrap: the run must fail
 *   UI_SMOKE_PLANT=untranslated bun run test:ui    a planted text in English: the run must fail
 *   UI_SMOKE_SHOTS=.cache/ui-smoke bun run test:ui  a screenshot of every page in every run
 *   CONTAINER=runway-plesk PANEL_PORT=18880 SITE_ID=1 CUSTOMER=cust1 bun run test:ui
 */

import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Browser } from 'puppeteer-core';
import { MANY_APPS, manyApps, manyDomain } from '../tests/frontend/fixtures/manyApps.js';
import { hideNoise, launch, loginUrl, moreTabIds, PanelTab, selectTab, setTheme, sleep, tabIds, type Emulation } from './ui-browser';
import { auditPage, englishStrings, localeStrings, pageTexts, plantEnglish, ROOT, SMOKE_LOCALES, stripTabs, textAuditor, type PageFinding, type Strings } from './ui-checks';

const SITE_ID = process.env.SITE_ID || '1';
const CUSTOMER = process.env.CUSTOMER || 'cust1';
const ONLY = (process.env.UI_SMOKE_ONLY || 'pages,locales,home500,states,selftest').split(',').map(part => part.trim()).filter(Boolean);
const PLANT = process.env.UI_SMOKE_PLANT || '';
/** The languages of the locale runs (default: all five of SMOKE_LOCALES). */
const LOCALES = (process.env.UI_SMOKE_LOCALES || SMOKE_LOCALES.map(item => item.code).join(',')).split(',').map(code => code.trim()).filter(Boolean);
const SHOTS = process.env.UI_SMOKE_SHOTS ? resolve(ROOT, process.env.UI_SMOKE_SHOTS) : '';
/** A text of the home that is planted back in English for UI_SMOKE_PLANT=untranslated. */
const PLANTED_KEY = 'Common.refresh';
/** The tabs of the console with an application, and of a domain without one (WP5.1). */
const DOMAIN_TABS = ['overview', 'deployments', 'logs', 'tasks', 'settings'];
const FRESH_TABS = ['deployments', 'settings'];
/** The cards of the Server page (docs/UI-REDESIGN.md section 3.5), health first, then the policies. */
const SERVER_CARDS = ['build-tools', 'isolation-tools', 'runway', 'system', 'load', 'limits', 'ports', 'plans', 'zerodowntime', 'defaults', 'webhook', 'updates'];
/** The drawers audited in the other languages: the widest forms and the longest texts. */
const SERVER_DRAWERS_SAMPLE = ['limits', 'defaults', 'webhook', 'runway', 'load'];
/**
 * Low and narrow windows where a card drawer must still fit (the review of WP2.3: a phone in
 * landscape, a laptop at 200 % zoom, a small tablet, a wide and low window), as [width, height],
 * and the drawers checked there: the widest forms, the longest lists, a read-only one.
 */
const DRAWER_WINDOWS = [[480, 700], [640, 360], [844, 390], [1280, 400]];
const DRAWER_FIT_SAMPLE = ['build-tools', 'limits', 'ports', 'defaults', 'webhook', 'runway'];
/** The drawers of the application page's cards (WP3.2 to WP3.5), opened by their address and only read. */
const APP_CARD_DRAWERS = ['source', 'commands', 'env', 'web', 'health', 'triggers', 'zerodowntime', 'history', 'preflight', 'releases', 'processes', 'schedules',
    'notifications', 'backup', 'danger'];
/** The drawers of the administrator's cards (WP3.3); a customer has the read-only card "Managed by your administrator" instead. */
const APP_ADMIN_DRAWERS = ['limits', 'isolation'];
/**
 * The drawers of the application page's tasks (WP3.5), opened by their address and only read (nothing is run, created
 * or downloaded): the logs, a command, the resource usage, the help, the download of a binary and the sample.
 */
const APP_TASK_DRAWERS = ['logs', 'command', 'usage', 'help', 'fetch', 'sample'];
/** The application drawers checked in the low and narrow windows: the longest form and the editor of the variables. */
const APP_DRAWER_FIT_SAMPLE = ['web', 'env'];
/** The install drawer of Toolchains: its first step (the runtimes), and the version step of a runtime. */
const TOOLCHAIN_DRAWERS = ['toolchains?task=install', 'toolchains?task=install&runtime=go'];
/** The answer of api/toolchains?runtime=go for the install drawer: never the network's list (the helper would ask go.dev). */
const GO_VERSIONS = {
    status: 'success',
    data: {
        runtimes: {
            go: {
                installed: [], inUse: {}, toolchainKind: 'managed', availableError: null,
                available: [{ id: '1.28rc1', label: 'Go 1.28rc1' }, { id: '1.27.5', label: 'Go 1.27.5' }, { id: '1.26.10', label: 'Go 1.26.10' }],
            },
        },
    },
};

/**
 * Where the open card drawer leaves the window (runs in the page): its box, its title and its last
 * button (Save, or Close of a read-only drawer) once that is scrolled into view. [] when it fits.
 */
const drawerFit = (): string[] => {
    const box = document.querySelector('.pul-overlay__content.pul-overlay--open') as HTMLElement | null;
    if (!box) {
        return ['no open drawer'];
    }
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    const problems: string[] = [];
    const outside = (name: string, element: Element | null, vertical: boolean) => {
        if (!element) {
            problems.push(name + ' missing');
            return;
        }
        const rect = element.getBoundingClientRect();
        if (rect.left < -1 || rect.right > width + 1 || (vertical && (rect.top < -1 || rect.bottom > height + 1))) {
            problems.push(name + ' at ' + [rect.left, rect.top, rect.right, rect.bottom].map(Math.round).join(',') + ' in ' + width + 'x' + height);
        }
    };
    outside('drawer', box, false);
    outside('title', box.querySelector('h1, h2, h3'), false);
    const buttons = Array.from(box.querySelectorAll('[data-rw-action="save"], [data-rw-action="close"], [data-rw-close]')) as HTMLElement[];
    const last = buttons[buttons.length - 1] || null;
    if (last) {
        last.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    outside('the last button', last, true);
    return problems;
};

const failures: string[] = [];
let checks = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
    checks++;
    if (!ok) {
        failures.push(name + (detail === '' ? '' : ': ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
        console.log('FAIL  ' + name + (detail === '' ? '' : '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
    }
};
const note = (text: string) => console.log('      ' + text);
const STARTED = Date.now();
const elapsed = () => Math.round((Date.now() - STARTED) / 1000) + ' s';

type Run = { label: string; locale: string; dir: 'ltr' | 'rtl'; widths: number[]; themes: ('light' | 'dark')[]; texts: ((texts: string[]) => ReturnType<ReturnType<typeof textAuditor>>) | null };

// Runway's en-US texts and the UI library's English defaults: a library text left in English is found too.
const english = englishStrings();

/**
 * The overflow planted by UI_SMOKE_PLANT=overflow and code-overflow (and by the self-test): a box
 * wider than any window, or a long path in a <code> that does not wrap (what the later packages
 * show for every path, command and URL: docs/UI-REDESIGN.md section 11.2, rule 1).
 */
const plantOverflow = (tab: PanelTab, kind: 'box' | 'code' = 'box') => tab.page.evaluate(kind => {
    const page = document.querySelector('#runway [data-rw-page]');
    if (page && !document.getElementById('rw-planted-overflow')) {
        if (kind === 'code') {
            const paragraph = document.createElement('p');
            paragraph.id = 'rw-planted-overflow';
            const code = document.createElement('code');
            code.textContent = 'planted-overflow:/var/www/vhosts/example.com/apps/' + 'x'.repeat(160) + '/bin/server';
            code.style.whiteSpace = 'nowrap';
            paragraph.appendChild(code);
            page.appendChild(paragraph);
            return;
        }
        const box = document.createElement('div');
        box.id = 'rw-planted-overflow';
        box.textContent = 'planted overflow';
        box.style.width = '2400px';
        page.appendChild(box);
    }
}, kind);
const removePlanted = (tab: PanelTab) => tab.page.evaluate(() => {
    const planted = document.getElementById('rw-planted-overflow');
    if (planted) {
        planted.remove();
    }
});

/**
 * The tabs that the "more" items of the page list, when an expected tab is not in its strip at
 * this width (the menus are opened and read): what auditPage checks the hidden tabs against.
 */
const tabsBehindMore = async (tab: PanelTab, tabs: string[]): Promise<string[]> => {
    if (!tabs.length) {
        return [];
    }
    const inStrip: string[] = await tab.page.evaluate(stripTabs, '#runway');
    return tabs.every(id => inStrip.includes(id)) ? [] : moreTabIds(tab.page);
};

/** Audits the view at every width and theme of the run. Every finding fails, a page wider than the window included. */
const audit = async (tab: PanelTab, run: Run, view: string, tabs: string[] = []) => {
    if (PLANT === 'overflow' || PLANT === 'code-overflow') {
        await plantOverflow(tab, PLANT === 'code-overflow' ? 'code' : 'box');
    }
    for (const width of run.widths) {
        await tab.page.setViewport({ width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1 });
        await sleep(450);
        const behindMore = await tabsBehindMore(tab, tabs);
        for (const theme of run.themes) {
            await setTheme(tab.page, theme === 'dark');
            const label = run.label + ' ' + theme + ' ' + width + ' ' + view;
            const findings: PageFinding[] = await tab.page.evaluate(auditPage, { dir: run.dir, tabs, behindMore });
            check(label + ': layout', findings.length === 0, findings.map(finding => finding.kind + ': ' + finding.detail).join(' | '));
            if (SHOTS) {
                await hideNoise(tab.page);
                await tab.page.screenshot({ path: join(SHOTS, (label.replace(/[^A-Za-z0-9-]+/g, '-') + '.png')) as `${string}.png` });
            }
        }
        await setTheme(tab.page, false);
    }
    console.log('   ' + run.label + ' ' + view + ' (' + elapsed() + ')');
    if (run.texts) {
        const found = run.texts(await tab.page.evaluate(pageTexts));
        check(run.label + ' ' + view + ': texts in ' + run.locale, found.length === 0,
            found.slice(0, 12).map(item => item.kind + ' "' + item.text + '"' + (item.key ? ' (' + item.key + ')' : '')).join(' | '));
    }
};

/** Every tab of a page: the ids it offers must be the expected ones; each is opened and audited. */
const auditTabs = async (tab: PanelTab, run: Run, view: string, expected: string[]) => {
    const ids = await tabIds(tab.page);
    check(run.label + ' ' + view + ': tabs', JSON.stringify(ids) === JSON.stringify(expected), { found: ids, expected });
    for (const id of expected) {
        const selected = await selectTab(tab.page, id);
        check(run.label + ' ' + view + ': tab ' + id + ' opens', selected);
        if (!selected) {
            continue;
        }
        await tab.settle();
        await audit(tab, run, view + '#' + id, expected);
        if (id === 'logs') {
            // The console's Logs tab (WP5.3) is the logs view; its source is the address's (the view's select writes it there).
            const appLog = await tab.page.$('#runway [data-rw-console-tab="logs"] [data-rw-view="logs"][data-rw-log-source="app"]');
            check(run.label + ' ' + view + ': log source app', Boolean(appLog));
            const path = await tab.page.evaluate(() => {
                const url = new URL(window.location.href);
                url.searchParams.set('source', 'deploy');
                return url.pathname.replace(/^.*\/index\.php\//, '') + url.search;
            });
            await tab.open(path);
            const deployLog = await tab.page.$('#runway [data-rw-console-tab="logs"] [data-rw-view="logs"][data-rw-log-source="deploy"]');
            check(run.label + ' ' + view + ': log source deploy', Boolean(deployLog));
            await audit(tab, run, view + '#logs-deploy', expected);
        }
    }
};

/** The site id of a domain without an application (the seed's fresh.<domain>), from the API. */
const freshSiteId = (tab: PanelTab): Promise<number | null> => tab.page.evaluate(async () => {
    const response = await fetch('/modules/runway/index.php/api/overview', { credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
    const body = await response.json();
    const row = ((body && body.data && body.data.apps) || []).find((app: { configured: boolean }) => !app.configured);
    return row ? row.domainId : null;
});

/** The pages of one role in one run. */
/**
 * A dirty drawer and Back (section 12.5, the third leave scenario): a card's drawer opened from its
 * button (one history entry), a value typed, Back. The leave question comes; "Cancel" keeps the
 * drawer, its address and the value; Back again and "Leave" close the drawer and stay on the page.
 * Nothing is written (every write is refused anyway).
 */
const leaveDirtyDrawer = async (tab: PanelTab, run: Run) => {
    const label = run.label + ' admin domain: a dirty drawer and Back';
    const field = '[data-rw-drawer="web"] textarea[name="staticPaths"]';
    const writes = tab.writes.length;
    await tab.open('domain?site_id=' + encodeURIComponent(SITE_ID), '#runway [data-rw-card-id="web"] button[data-rw-card="web"]');
    await tab.page.click('#runway [data-rw-card-id="web"] button[data-rw-card="web"]');
    await tab.page.waitForSelector(field, { visible: true, timeout: 15000 });
    await tab.settle(500);
    const before = await tab.page.$eval(field, node => (node as HTMLTextAreaElement).value);
    await tab.page.click(field);
    await tab.page.keyboard.type('/smoke-leave');
    await sleep(300);
    const state = () => tab.page.evaluate((selector: string) => {
        const visible = (node: Element | null) => Boolean(node) && (node as HTMLElement).getBoundingClientRect().width > 0;
        const asked = Array.from(document.querySelectorAll('[data-rw-confirm="confirm"]')).filter(visible).length > 0;
        const value = document.querySelector(selector) as HTMLTextAreaElement | null;
        return { asked, card: new URLSearchParams(location.search).get('card'), drawer: visible(value), value: value ? value.value : null, path: location.pathname };
    }, field);
    const answer = (which: 'cancel' | 'confirm') => tab.page.evaluate((name: string) => {
        const button = Array.from(document.querySelectorAll('[data-rw-confirm="' + name + '"]')).filter(node => (node as HTMLElement).getBoundingClientRect().width > 0)[0] as HTMLElement | undefined;
        if (button) {
            button.click();
        }
        return Boolean(button);
    }, which);
    await tab.page.evaluate(() => history.back());
    await sleep(900);
    const first = await state();
    check(label + ': the leave question, the drawer and the value kept', first.asked && first.card === 'web' && first.drawer && first.value === before + '/smoke-leave', first);
    await answer('cancel');
    await sleep(600);
    const stayed = await state();
    check(label + ': "Cancel" keeps the drawer, its address and the value', !stayed.asked && stayed.card === 'web' && stayed.drawer && stayed.value === before + '/smoke-leave', stayed);
    await tab.page.evaluate(() => history.back());
    await sleep(900);
    const again = await state();
    check(label + ': Back asks again', again.asked, again);
    await answer('confirm');
    await sleep(900);
    const left = await state();
    check(label + ': "Leave" closes the drawer and stays on the page', !left.asked && left.card === null && !left.drawer && /\/domain$/.test(left.path), left);
    check(label + ': nothing was written', tab.writes.length === writes, tab.writes.slice(writes));
};

/**
 * A dirty console and the breadcrumb, a dirty console and Back (section 12.5, the first two leave scenarios, WP5.2). The
 * console is reached through Runway's links (the home's row, a card's drawer and its "Open in Advanced", which writes no
 * preference), so Back out of it is a step of the panel's single-page navigation that the leave guard can stop. A start command is typed: another tab keeps
 * it without a question; the breadcrumb asks, "Cancel" keeps the page and the value; Back to the home asks, "Cancel"
 * keeps them, and "Leave" goes to the home. Nothing is written (the mode switch's preference is refused, as every write).
 */
const leaveDirtyConsole = async (tab: PanelTab, run: Run) => {
    const label = run.label + ' admin console: unsaved settings';
    const field = '#runway [data-rw-section="commands"] [name="startCmd"]';
    const writes = () => tab.writes.filter(write => !/^prefs/.test(write.endpoint)).length;
    const before = writes();
    // Wide: the section navigation is a list of links from 992 px on.
    await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await tab.open('overview', '#runway a[data-rw-row="' + SITE_ID + '"]');
    await tab.page.click('#runway a[data-rw-row="' + SITE_ID + '"]');
    const card = '#runway [data-rw-card-id="commands"] button[data-rw-card="commands"]';
    await tab.page.waitForSelector(card, { visible: true, timeout: 15000 });
    await tab.page.click(card);
    await tab.page.waitForSelector('[data-rw-drawer="commands"] [data-rw-action="open-advanced"]', { visible: true, timeout: 15000 });
    await tab.settle(400);
    await tab.page.click('[data-rw-drawer="commands"] [data-rw-action="open-advanced"]');
    await tab.page.waitForSelector(field, { visible: true, timeout: 15000 });
    await tab.settle(400);
    const typed = (await tab.page.$eval(field, node => (node as HTMLInputElement).value)) + ' --smoke-leave';
    await tab.page.click(field);
    await tab.page.keyboard.press('End');
    await tab.page.keyboard.type(' --smoke-leave');
    await sleep(400);
    const state = () => tab.page.evaluate((selector: string) => {
        const visible = (node: Element | null) => Boolean(node) && (node as HTMLElement).getBoundingClientRect().width > 0;
        const asked = Array.from(document.querySelectorAll('[data-rw-confirm="confirm"]')).filter(visible).length > 0;
        const value = document.querySelector(selector) as HTMLInputElement | null;
        return { asked, path: location.pathname, tab: new URLSearchParams(location.search).get('tab'), value: value ? value.value : null, bar: visible(document.querySelector('#runway [data-rw-save-bar]')) };
    }, field);
    const answer = (which: 'cancel' | 'confirm') => tab.page.evaluate((name: string) => {
        const button = Array.from(document.querySelectorAll('[data-rw-confirm="' + name + '"]')).filter(node => (node as HTMLElement).getBoundingClientRect().width > 0)[0] as HTMLElement | undefined;
        if (button) {
            button.click();
        }
        return Boolean(button);
    }, which);
    const first = await state();
    check(label + ': the save bar names the section', first.bar && first.value === typed, first);
    // Another tab keeps the form (it is the page's): no question, and the value is there again.
    await selectTab(tab.page, 'logs');
    await sleep(500);
    const other = await state();
    await selectTab(tab.page, 'settings');
    await tab.page.waitForSelector('#runway [data-rw-section-link="commands"]', { timeout: 15000 });
    await tab.page.click('#runway [data-rw-section-link="commands"]');
    await sleep(500);
    const back = await state();
    check(label + ': another tab asks nothing and keeps the value', !other.asked && other.tab === 'logs' && back.value === typed, { other, back });
    // A dirty console and the breadcrumb.
    const crumb = await tab.page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('.pul-breadcrumbs__list a')) as HTMLAnchorElement[];
        const runway = links.filter(link => /\/modules\/runway\/index\.php\/overview/.test(link.href)).pop();
        if (runway) {
            runway.click();
        }
        return Boolean(runway);
    });
    await sleep(700);
    const crumbAsked = await state();
    check(label + ': the breadcrumb asks', crumb && crumbAsked.asked, crumbAsked);
    await answer('cancel');
    await sleep(500);
    const stayed = await state();
    check(label + ': "Cancel" keeps the console and the value', !stayed.asked && /\/domain$/.test(stayed.path) && stayed.value === typed, stayed);
    // A dirty console and Back: the steps back to the home (counted with the Navigation API where the browser has it).
    const backToHome = () => tab.page.evaluate(() => {
        const nav = (window as unknown as { navigation?: { entries: () => { url: string }[]; currentEntry: { index: number } } }).navigation;
        const entries = nav ? nav.entries() : [];
        const home = entries.map(entry => /\/overview(\?|$)/.test(new URL(entry.url).pathname + new URL(entry.url).search)).lastIndexOf(true);
        history.go(nav && home !== -1 ? home - nav.currentEntry.index : -5);
    });
    await backToHome();
    await sleep(900);
    const backAsked = await state();
    check(label + ': Back out of the page asks, the page and the value stay', backAsked.asked && /\/domain$/.test(backAsked.path) && backAsked.value === typed, backAsked);
    await answer('cancel');
    await sleep(500);
    await backToHome();
    await sleep(900);
    await answer('confirm');
    await sleep(1500);
    const left = await state();
    check(label + ': "Leave" goes to the home', !left.asked && /\/overview$/.test(left.path), left);
    check(label + ': nothing was written', writes() === before, tab.writes.slice(before));
};

/** The section links of the Settings tab that shows (the console's, or the manual form's), in their order. */
const sectionIds = (tab: PanelTab): Promise<string[]> => tab.page.$$eval('#runway [data-rw-section-link]', nodes => nodes.map(node => node.getAttribute('data-rw-section-link') || ''));

/**
 * An unsaved change and what it brings (WP5.2): the save bar, audited at every width of the run, and "Review changes",
 * audited too; then the bar's "Discard". `field` is typed into at its end (after a click on its section's link where
 * `section` names one). Nothing is saved.
 */
const auditUnsaved = async (tab: PanelTab, run: Run, view: string, { section = null, field, text }: { section?: string | null; field: string; text: string }) => {
    const label = run.label + ' ' + view;
    await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await sleep(300);
    if (section) {
        await tab.page.click('#runway [data-rw-section-link="' + section + '"]');
    }
    const typed = await tab.page.waitForSelector(field, { visible: true, timeout: 15000 }).then(() => true, () => false);
    check(label + ': the field of the unsaved change', typed, field);
    if (!typed) {
        return;
    }
    await tab.page.click(field);
    await tab.page.keyboard.press('End');
    await tab.page.keyboard.type(text);
    await sleep(400);
    check(label + ': an unsaved change shows the save bar', Boolean(await tab.page.$('#runway [data-rw-save-bar]')));
    await audit(tab, run, view + ': unsaved');
    await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await sleep(300);
    await tab.page.click('#runway [data-rw-save-bar] [data-rw-action="review"]');
    const reviewed = await tab.page.waitForSelector('[role="dialog"] [data-rw-review-row]', { visible: true, timeout: 15000 }).then(() => true, () => false);
    check(label + ': "Review changes" lists the change', reviewed);
    if (reviewed) {
        await tab.settle(300);
        await audit(tab, run, view + ': review changes');
        await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await sleep(300);
        await tab.page.click('[role="dialog"] [data-rw-action="close-review"]');
        await sleep(700);
    }
    await tab.page.click('#runway [data-rw-save-bar] [data-rw-action="discard"]');
    await sleep(600);
    check(label + ': "Discard" ends the unsaved change', !(await tab.page.$('#runway [data-rw-save-bar] [data-rw-action="discard"]')));
};

/**
 * Every section of the Settings tab that shows (WP5.2: the console's twelve, a customer's, the manual form's four), each
 * opened by its link in a wide window (from 992 px on the navigation is a list of links) and audited at every width of
 * the run: overflow, cut labels, the texts of the language, right to left.
 */
const auditSettingsSections = async (tab: PanelTab, run: Run, view: string) => {
    await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await sleep(300);
    const listed = await tab.page.waitForSelector('#runway [data-rw-section-link]', { visible: true, timeout: 15000 }).then(() => true, () => false);
    const ids = listed ? await sectionIds(tab) : [];
    check(run.label + ' ' + view + ': the sections of the Settings tab', ids.length > 0, ids);
    for (const id of ids) {
        await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await sleep(300);
        await tab.page.click('#runway [data-rw-section-link="' + id + '"]');
        const shown = await tab.page.waitForSelector('#runway [data-rw-section="' + id + '"]', { timeout: 15000 }).then(() => true, () => false);
        check(run.label + ' ' + view + ': section ' + id + ' opens', shown);
        if (shown) {
            await tab.settle(400);
            await audit(tab, run, view + ' section ' + id);
        }
    }
};

const pages = async (browser: Browser, run: Run, user: string, emulation: Emulation | null) => {
    const tab = await PanelTab.open(browser, emulation);
    try {
        await tab.login(user);
        const admin = user === 'admin';
        await tab.open('overview');
        const rows = await tab.page.$$('#runway [data-rw-row]');
        check(run.label + ' ' + user + ' overview: applications listed', rows.length > 0, 'no row of the list');
        if (admin) {
            for (const selector of ['[data-rw-nav="toolchains"]', '[data-rw-nav="settings"]', '[data-rw-action="refresh"]', '[data-rw-search]']) {
                check(run.label + ' overview: ' + selector, Boolean(await tab.page.$('#runway ' + selector)));
            }
            // Runway's navigation: a nav of links, the open page marked (docs/UI-REDESIGN.md section 2.3).
            check(run.label + ' overview: the navigation marks Applications', Boolean(await tab.page.$('#runway nav.rw-nav [data-rw-nav="overview"][aria-current="page"]')));
        } else {
            check(run.label + ' customer overview: no navigation', !(await tab.page.$('#runway nav.rw-nav')));
        }
        await audit(tab, run, user + ' overview');

        // The application page in simple mode (every account's default, WP3.1): the hero with its actions,
        // the mode switch, the task and set-up cards. Wide: below 768 px the hero's actions are the sticky bar.
        await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await tab.open('domain?site_id=' + encodeURIComponent(SITE_ID), '#runway [data-rw-hero="simple"]');
        for (const selector of ['[data-rw-hero="simple"]', '[data-rw-mode-switch="simple"]', '[data-rw-action="restart"]', '[data-rw-action="deploy"]', '[data-rw-grid="essentials"]']) {
            check(run.label + ' ' + user + ' domain (simple): ' + selector, Boolean(await tab.page.$('#runway ' + selector)));
        }
        // The running application's start: the label of its relative time is the language's own word
        // for it ("Gestartet vor 11 Minuten"), never "Running since" before "11 minutes ago" (review of WP3.1).
        const started = await tab.page.$eval('#runway [data-rw-hero] [data-rw-fact="started"]', node => ({
            label: ((node.firstElementChild as HTMLElement | null)?.innerText || '').trim(),
            time: Boolean(node.querySelector('time')),
        })).catch(() => null);
        const startedLabel = localeStrings(run.locale)['App.hero.started'];
        check(run.label + ' ' + user + ' domain (simple): the start of the running application is labelled "' + startedLabel + '"',
            Boolean(started && started.label === startedLabel && started.time), started);
        // At 390 px the sticky bar holds the primary action and "More" (review of WP3.1: it wrapped to two rows).
        await tab.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
        await sleep(450);
        const bar = await tab.page.$$eval('#runway [data-rw-actionbar] [data-rw-action]', nodes => nodes
            .filter(node => node.getBoundingClientRect().width > 0).map(node => node.getAttribute('data-rw-action') || ''));
        check(run.label + ' ' + user + ' domain (simple) 390 px: the sticky bar is the primary action and More', JSON.stringify(bar) === JSON.stringify(['deploy', 'more-actions']), bar);
        await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await audit(tab, run, user + ' domain (simple)');
        // The card drawers (WP3.2, WP3.3), opened by their address (?card=), read only: nothing is saved. A card the
        // user may not change opens read only (zero-downtime deployments of a customer the server does not allow it).
        for (const id of admin ? APP_CARD_DRAWERS.concat(APP_ADMIN_DRAWERS) : APP_CARD_DRAWERS) {
            await tab.open('domain?site_id=' + encodeURIComponent(SITE_ID) + '&card=' + id, '[role="dialog"] [data-rw-drawer="' + id + '"], [data-rw-drawer="' + id + '"]');
            await tab.settle(400);
            check(run.label + ' ' + user + ' domain?card=' + id + ': the drawer of the card',
                Boolean(await tab.page.$('[data-rw-drawer="' + id + '"] [data-rw-form="' + id + '"], [data-rw-drawer="' + id + '"] [data-rw-readonly]')));
            await audit(tab, run, user + ' domain?card=' + id);
        }
        // The task drawers (WP3.5), opened by their address (?task=), read only.
        for (const id of APP_TASK_DRAWERS) {
            await tab.open('domain?site_id=' + encodeURIComponent(SITE_ID) + '&task=' + id, '[role="dialog"] [data-rw-drawer="task-' + id + '"], [data-rw-drawer="task-' + id + '"]');
            await tab.settle(400);
            check(run.label + ' ' + user + ' domain?task=' + id + ': the drawer of the task',
                Boolean(await tab.page.$('[data-rw-drawer="task-' + id + '"] [data-rw-view], [data-rw-drawer="task-' + id + '"] [data-rw-task]')));
            await audit(tab, run, user + ' domain?task=' + id);
        }
        if (admin) {
            await leaveDirtyDrawer(tab, run);
            await leaveDirtyConsole(tab, run);
        }
        // The Advanced mode: the console (WP5.1) under its compact header, with the Settings tab of WP5.2; Deployments,
        // Logs and Tasks host the old panels until WP5.3. Wide: below 768 px the header's actions are the sticky bar.
        await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await tab.open('domain?site_id=' + encodeURIComponent(SITE_ID) + '&view=advanced', '#runway [data-rw-hero="compact"]');
        for (const selector of ['[data-rw-hero="compact"]', '[data-rw-mode-switch="advanced"]', '[data-rw-action="restart"]', '[data-rw-action="deploy"]']) {
            check(run.label + ' ' + user + ' domain: ' + selector, Boolean(await tab.page.$('#runway ' + selector)));
        }
        await auditTabs(tab, run, user + ' domain', DOMAIN_TABS);
        // Every section of the Settings tab (the last tab audited, still open), and an unsaved change with its bar and review.
        await auditSettingsSections(tab, run, user + ' domain#settings');
        if (admin) {
            await auditUnsaved(tab, run, user + ' domain#settings', { section: 'commands', field: '#runway [data-rw-section="commands"] [name="startCmd"]', text: ' --smoke-review' });
        }

        const fresh = await freshSiteId(tab);
        check(run.label + ' ' + user + ': the demo data has a domain without an application', fresh !== null);
        if (fresh !== null) {
            // A domain without an application (WP4.1): simple mode is the wizard in place. It is walked to
            // the Review step without submitting (section 12.5), every step audited; then /add with its
            // Domain step, and the manual form of the Advanced mode with "Use the guided setup".
            await tab.open('domain?site_id=' + fresh, '#runway [data-rw-wizard="domain"] [data-rw-wizard-question]');
            for (const step of ['code', 'runtime', 'run', 'review']) {
                const at = await tab.page.$eval('#runway [data-rw-wizard]', node => node.getAttribute('data-rw-wizard-current')).catch(() => null);
                check(run.label + ' ' + user + ' domain without an application: the wizard\'s step ' + step, at === step, at);
                await audit(tab, run, user + ' wizard ' + step);
                if (step !== 'review') {
                    await tab.page.click('#runway [data-rw-action="wizard-continue"]');
                    await tab.settle(500);
                }
            }
            check(run.label + ' ' + user + ' wizard: the Review step offers "Deploy application" and "Save without starting"',
                Boolean(await tab.page.$('#runway [data-rw-action="wizard-deploy"]')) && Boolean(await tab.page.$('#runway [data-rw-action="wizard-save"]')));
            await tab.open('add', '#runway [data-rw-wizard="add"] [data-rw-wizard-question]');
            await audit(tab, run, user + ' wizard: /add');
            await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
            await tab.open('domain?site_id=' + fresh + '&view=advanced', '#runway [data-rw-hero="compact"]');
            check(run.label + ' ' + user + ' domain without an application (Advanced): "Use the guided setup"', Boolean(await tab.page.$('#runway [data-rw-hero="compact"] [data-rw-action="wizard"]')));
            await auditTabs(tab, run, user + ' domain without an application', FRESH_TABS);
            // The manual form: its essential sections, with the bar that always shows "Save and deploy".
            await auditSettingsSections(tab, run, user + ' manual form');
        }

        if (admin) {
            await tab.open('settings', '#runway [data-rw-card-id="updates"] [data-rw-action]');
            check(run.label + ' settings: the navigation leads back to the home', Boolean(await tab.page.$('#runway nav.rw-nav [data-rw-nav="overview"]')));
            const cards = await tab.page.$$eval('#runway [data-rw-card-id]', nodes => nodes.map(node => node.getAttribute('data-rw-card-id') || ''));
            check(run.label + ' settings: the cards of the Server page', JSON.stringify(cards) === JSON.stringify(SERVER_CARDS), cards);
            await audit(tab, run, 'settings');
            // "Show all values": every policy on one screen.
            await tab.page.click('#runway [data-rw-action="show-values"]');
            await tab.settle(300);
            const valueCards = await tab.page.$$eval('#runway [data-rw-values]', nodes => nodes.length);
            check(run.label + ' settings: "Show all values" lists the values of every policy card', valueCards === 7, valueCards);
            await audit(tab, run, 'settings:values');
            // "Edit all policies on one page" (WP5.2): the policy forms inline, an unsaved change with its bar and review.
            await tab.open('settings?view=advanced', '#runway [data-rw-policies-inline] [data-rw-section="ports"]');
            const inlineSections = await tab.page.$$eval('#runway [data-rw-policies-inline] [data-rw-section]', nodes => nodes.map(node => node.getAttribute('data-rw-section') || ''));
            check(run.label + ' settings?view=advanced: the policies inline', JSON.stringify(inlineSections) === JSON.stringify(SERVER_CARDS.slice(5)), inlineSections);
            await audit(tab, run, 'settings?view=advanced');
            await auditUnsaved(tab, run, 'settings?view=advanced', { field: '#runway [data-rw-policies-inline] [name="portMax"]', text: '1' });
            // Each card's drawer, opened by its address (?card=), read only: nothing is saved.
            for (const id of run.label === 'en-US' ? SERVER_CARDS : SERVER_DRAWERS_SAMPLE) {
                await tab.open('settings?card=' + id, '[role="dialog"] [data-rw-drawer="' + id + '"], [data-rw-drawer="' + id + '"]');
                await tab.settle(400);
                await audit(tab, run, 'settings?card=' + id);
            }
            // Low and narrow windows: the drawer, its title and its last button stay inside the window.
            if (run.label === 'en-US') {
                for (const [width, height] of DRAWER_WINDOWS) {
                    await tab.page.setViewport({ width, height, deviceScaleFactor: 1 });
                    for (const id of DRAWER_FIT_SAMPLE) {
                        await tab.open('settings?card=' + id, '[role="dialog"] [data-rw-drawer="' + id + '"], [data-rw-drawer="' + id + '"]');
                        await tab.settle(500);
                        const problems = await tab.page.evaluate(drawerFit);
                        check(run.label + ' ' + width + 'x' + height + ' settings?card=' + id + ': the drawer fits the window', problems.length === 0, problems.join(' | '));
                    }
                    for (const id of APP_DRAWER_FIT_SAMPLE) {
                        await tab.open('domain?site_id=' + encodeURIComponent(SITE_ID) + '&card=' + id, '[role="dialog"] [data-rw-drawer="' + id + '"], [data-rw-drawer="' + id + '"]');
                        await tab.settle(500);
                        const problems = await tab.page.evaluate(drawerFit);
                        check(run.label + ' ' + width + 'x' + height + ' domain?card=' + id + ': the drawer fits the window', problems.length === 0, problems.join(' | '));
                    }
                }
                console.log('   ' + run.label + ' card drawers in low and narrow windows (' + elapsed() + ')');
            }
            await tab.open('toolchains');
            const runtimes = await tab.page.$$eval('#runway [data-rw-runtime]', cards => cards.map(card => card.getAttribute('data-rw-runtime') || ''));
            check(run.label + ' toolchains: runtime cards', runtimes.length >= 2, runtimes);
            // Every runtime once in the first run; the first two elsewhere (they share one layout).
            for (const runtime of run.label === 'en-US' ? runtimes : runtimes.slice(0, 2)) {
                await tab.page.click('#runway [data-rw-runtime="' + runtime + '"]');
                await tab.settle(300);
                await audit(tab, run, 'toolchains:' + runtime);
            }
            // The install drawer (WP2.4): its first step without a runtime, the version step with one. The list of
            // installable versions is answered here: the helper would ask the network for it.
            tab.answer(/^toolchains\?runtime=/, GO_VERSIONS);
            for (const path of TOOLCHAIN_DRAWERS) {
                await tab.open(path, '[data-rw-install]');
                await tab.settle(600);
                check(run.label + ' ' + path + ': the install drawer', Boolean(await tab.page.$('[data-rw-install]')));
                await audit(tab, run, path);
            }
            if (run.label === 'en-US') {
                for (const [width, height] of DRAWER_WINDOWS) {
                    await tab.page.setViewport({ width, height, deviceScaleFactor: 1 });
                    await tab.open(TOOLCHAIN_DRAWERS[1], '[data-rw-install]');
                    await tab.settle(600);
                    const problems = await tab.page.evaluate(drawerFit);
                    check(run.label + ' ' + width + 'x' + height + ' ' + TOOLCHAIN_DRAWERS[1] + ': the drawer fits the window', problems.length === 0, problems.join(' | '));
                }
            }
            tab.clear();
        } else {
            for (const path of ['settings', 'toolchains']) {
                await tab.open(path, '#runway [data-rw-state="denied"]');
                check(run.label + ' customer ' + path + ': for administrators, with the way back', Boolean(await tab.page.$('#runway [data-rw-state="denied"] [data-rw-nav="overview"]')));
                await audit(tab, run, 'customer ' + path);
            }
        }
        check(run.label + ' ' + user + ': no console or page errors', tab.errors.length === 0, tab.errors.slice(0, 6).join(' | '));
        check(run.label + ' ' + user + ': nothing was written', tab.writes.length === 0, tab.writes);
        if (tab.blockedHosts.size) {
            note(run.label + ' ' + user + ': requests to other hosts aborted: ' + Array.from(tab.blockedHosts).sort().join(', '));
        }
    } finally {
        await tab.close();
    }
};

/** Whether the customer exists (a login link can be made for it). */
const hasCustomer = () => {
    try {
        loginUrl(CUSTOMER);
        return true;
    } catch {
        return false;
    }
};

const emulate = (code: string, dir: 'ltr' | 'rtl', strings: Strings): Emulation => ({ code, dir, strings });

async function partPages(browser: Browser) {
    console.log('== pages (en-US: administrator and customer, light and dark, 390 and 1440 px)');
    const run: Run = { label: 'en-US', locale: 'en-US', dir: 'ltr', widths: [1440, 390], themes: ['light', 'dark'], texts: null };
    if (PLANT === 'untranslated') {
        // en-US has no translation to compare with: the planted key runs in the languages part.
        note('UI_SMOKE_PLANT=untranslated is checked by the locale runs');
    }
    await pages(browser, run, 'admin', null);
    // The customer is part of the demo data: without it half the role matrix would go unchecked.
    const customer = hasCustomer();
    check(run.label + ': the customer ' + CUSTOMER + ' exists (bash scripts/seed-demo.sh)', customer, 'no login link for ' + CUSTOMER + ': the customer\'s pages cannot be checked');
    if (customer) {
        await pages(browser, run, CUSTOMER, null);
    }
}

async function partLocales(browser: Browser) {
    for (const { code, dir } of SMOKE_LOCALES.filter(item => LOCALES.includes(item.code))) {
        console.log('== ' + code + ' (' + dir + '; administrator, light, 390, 1024 and 1440 px)');
        let strings = localeStrings(code);
        if (PLANT === 'untranslated') {
            strings = plantEnglish(english, strings, PLANTED_KEY).strings;
            note('planted: ' + PLANTED_KEY + ' in English');
        }
        const auditor = textAuditor(english, localeStrings(code));
        // Narrowest last: the next tab is then opened at 390 px, through the strip's "more" item
        // where it does not fit, as in the English run.
        const run: Run = { label: code, locale: code, dir, widths: [1440, 1024, 390], themes: ['light'], texts: texts => auditor(texts) };
        await pages(browser, run, 'admin', emulate(code, dir, strings));
    }
}

async function partHome500(browser: Browser) {
    console.log('== the home with ' + MANY_APPS + ' domains (en-US and Arabic)');
    for (const { code, dir } of [{ code: 'en-US', dir: 'ltr' as const }, { code: 'ar', dir: 'rtl' as const }]) {
        const tab = await PanelTab.open(browser, code === 'en-US' ? null : emulate(code, dir, localeStrings(code)));
        try {
            tab.answer(/^overview(\?|$)/, { status: 'success', data: manyApps() });
            await tab.login('admin');
            await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
            const started = Date.now();
            await tab.open('overview');
            // One page of the list is rendered (25 rows); the filters count every domain.
            await tab.page.waitForFunction(() => document.querySelectorAll('#runway [data-rw-row]').length >= 25, { timeout: 60000 }).catch(() => null);
            const elapsed = Date.now() - started;
            const rows = (await tab.page.$$('#runway [data-rw-row]')).length;
            check(code + ' home500: one page of 25 rows', rows === 25, { rows });
            const counted = await tab.page.$$eval('#runway [data-rw-filter="all"] .rw-home-filter__count, #runway [data-rw-filter="notsetup"] .rw-home-filter__count',
                nodes => nodes.map(node => Number((node.textContent || '').replace(/[^0-9]/g, ''))));
            check(code + ' home500: the filters count every domain', counted.length === 2 && counted[0] + counted[1] === MANY_APPS, { counted });
            note(code + ' home500: ready after ' + elapsed + ' ms');
            check(code + ' home500: ready within 20 s', elapsed < 20000, { elapsed });
            const run: Run = { label: code + ' home500', locale: code, dir, widths: [1440, 390], themes: ['light'], texts: null };
            await audit(tab, run, 'overview');
            // The search narrows the list to the one long name it matches.
            await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
            const search = await tab.page.$('#runway [data-rw-search] input');
            check(code + ' home500: search field', Boolean(search));
            if (search) {
                // The long names are domains without an application: the filter "Not set up" lists them.
                await search.type(manyDomain(49));
                await sleep(800);
                await tab.page.click('#runway [data-rw-filter="notsetup"]').catch(() => null);
                await sleep(600);
                const shown = (await tab.page.$$('#runway [data-rw-row]')).length;
                check(code + ' home500: the search finds the one domain', shown === 1, { shown });
                await audit(tab, { ...run, widths: [390] }, 'overview searched');
            }
            check(code + ' home500: no console or page errors', tab.errors.length === 0, tab.errors.slice(0, 6).join(' | '));
            check(code + ' home500: nothing was written', tab.writes.length === 0, tab.writes);
        } finally {
            await tab.close();
        }
    }
}

/** A page that loads slowly shows its skeleton; one whose request fails shows the error with Retry, and Retry recovers. */
async function partStates(browser: Browser) {
    console.log('== loading and error states of the four pages (delayed and failed requests)');
    const tab = await PanelTab.open(browser, null);
    try {
        await tab.login('admin');
        await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        const cases = [
            { path: 'overview', api: /^overview(\?|$)/ },
            { path: 'domain?site_id=' + encodeURIComponent(SITE_ID), api: /^app\?/ },
            // The Server page fails as a whole only without its context (who is asking); a failed api/settings is
            // an error of the policy cards (checked below).
            { path: 'settings', api: /^context(\?|$)/ },
            { path: 'toolchains', api: /^toolchains(\?|$)/ },
        ];
        for (const item of cases) {
            tab.delay(item.api, 2500, true);
            await tab.page.goto('http://localhost:' + (process.env.PANEL_PORT || '18880') + '/modules/runway/index.php/' + item.path, { waitUntil: 'domcontentloaded' });
            const loading = await tab.page.waitForSelector('#runway [data-rw-state="loading"]', { timeout: 10000 }).catch(() => null);
            check(item.path + ': a slow answer shows the skeleton', Boolean(loading));
            await tab.settle();
            check(item.path + ': then the page', !(await tab.page.$('#runway [data-rw-state="loading"], #runway [data-rw-state="error"]')));

            tab.fail(item.api, 500);
            await tab.page.goto('http://localhost:' + (process.env.PANEL_PORT || '18880') + '/modules/runway/index.php/' + item.path, { waitUntil: 'networkidle2' });
            const error = await tab.page.waitForSelector('#runway [data-rw-state="error"] [data-rw-action="retry"]', { timeout: 15000 }).catch(() => null);
            check(item.path + ': a failed answer shows the error with Retry', Boolean(error));
            await audit(tab, { label: 'en-US states', locale: 'en-US', dir: 'ltr', widths: [390], themes: ['light'], texts: null }, item.path + ' error');
            tab.clear();
            if (error) {
                await error.click();
                await tab.settle();
                check(item.path + ': Retry brings the page', !(await tab.page.$('#runway [data-rw-state="error"]')) && Boolean(await tab.page.$('#runway [data-rw-page]')));
            }
            await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        }
        // A part of the Server page that fails: its cards say so with Retry, the rest of the page works.
        tab.fail(/^settings(\?|$)/, 500);
        await tab.page.goto('http://localhost:' + (process.env.PANEL_PORT || '18880') + '/modules/runway/index.php/settings', { waitUntil: 'networkidle2' });
        const cardRetry = await tab.page.waitForSelector('#runway [data-rw-card-id="ports"] [data-rw-action="retry"]', { timeout: 15000 }).catch(() => null);
        check('settings: a failed api/settings is an error of the policy cards, with Retry', Boolean(cardRetry)
            && Boolean(await tab.page.$('#runway [data-rw-card-id="build-tools"]')) && !(await tab.page.$('#runway [data-rw-state="error"]')));
        await audit(tab, { label: 'en-US states', locale: 'en-US', dir: 'ltr', widths: [390], themes: ['light'], texts: null }, 'settings cards error');
        tab.clear();
        if (cardRetry) {
            await cardRetry.click();
            await tab.settle();
            check('settings: Retry brings the policy cards', Boolean(await tab.page.$('#runway [data-rw-card-id="ports"] [data-rw-action="manage"]')));
        }
        check('states: no console or page errors besides the failed requests', tab.errors.length === 0, tab.errors.slice(0, 6).join(' | '));
        check('states: nothing was written', tab.writes.length === 0, tab.writes);
    } finally {
        await tab.close();
    }
}

/**
 * The checks themselves: a planted overflow, a path in a <code> that does not wrap at 390 px, a cut
 * label, an overlap, a lost tab, a tab that "more" does not list, a mirrored chart, a path that a
 * right-to-left sentence draws out of order and an English text must be found.
 */
async function partSelfTest(browser: Browser) {
    console.log('== self-test: the checks find a planted overflow and a planted text in English');
    const strings = plantEnglish(english, localeStrings('fi-FI'), PLANTED_KEY);
    const tab = await PanelTab.open(browser, emulate('fi-FI', 'ltr', strings.strings));
    try {
        console.log('   login');
        await tab.login('admin');
        console.log('   overview');
        await tab.page.setViewport({ width: 1024, height: 900, deviceScaleFactor: 1 });
        await tab.open('overview');
        const texts = textAuditor(english, localeStrings('fi-FI'))(await tab.page.evaluate(pageTexts));
        check('self-test: the English "' + strings.text + '" is found', texts.some(item => item.kind === 'english' && item.key === PLANTED_KEY), texts);
        // A text for screen readers only (clipped to one pixel) is read by the text check too.
        const hiddenKey = 'App.checklist.todo';
        await tab.page.evaluate(text => {
            const span = document.createElement('span');
            span.className = 'rw-visually-hidden';
            span.id = 'rw-planted-hidden-text';
            span.textContent = text;
            document.querySelector('#runway [data-rw-page]')?.appendChild(span);
        }, english[hiddenKey]);
        const hiddenTexts = textAuditor(english, localeStrings('fi-FI'))(await tab.page.evaluate(pageTexts));
        check('self-test: an English text for screen readers only ("' + english[hiddenKey] + '") is found', hiddenTexts.some(item => item.kind === 'english' && item.key === hiddenKey), hiddenTexts);
        await tab.page.evaluate(() => document.getElementById('rw-planted-hidden-text')?.remove());
        const clean: PageFinding[] = await tab.page.evaluate(auditPage, { dir: 'ltr', tabs: [] });
        await plantOverflow(tab);
        const planted: PageFinding[] = await tab.page.evaluate(auditPage, { dir: 'ltr', tabs: [] });
        check('self-test: the planted overflow is found', planted.some(item => item.kind === 'overflow' && item.detail.includes('planted overflow')) && !clean.some(item => item.detail.includes('planted overflow')), planted);
        await removePlanted(tab);
        // A path in a <code> that does not wrap, at 390 px: the panel's container around Runway
        // does not scroll there, so only the code itself and the page's width can show it.
        await tab.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
        await sleep(450);
        const narrow: PageFinding[] = await tab.page.evaluate(auditPage, { dir: 'ltr', tabs: [] });
        await plantOverflow(tab, 'code');
        await sleep(200);
        const code: PageFinding[] = await tab.page.evaluate(auditPage, { dir: 'ltr', tabs: [] });
        check('self-test: a path in a <code> that does not wrap is found at 390 px',
            narrow.length === 0 && code.some(item => item.kind === 'overflow' && item.detail.startsWith('code') && item.detail.includes('planted-overflow'))
            && code.some(item => item.kind === 'document'), { narrow, code });
        await removePlanted(tab);
        await tab.page.setViewport({ width: 1024, height: 900, deviceScaleFactor: 1 });
        await sleep(450);
        await tab.page.evaluate(() => {
            // A button whose label is cut.
            const button = document.querySelector('#runway [data-rw-action="refresh"]') as HTMLElement | null;
            if (button) {
                button.style.width = '40px';
                button.style.overflow = 'hidden';
                button.style.whiteSpace = 'nowrap';
            }
        });
        const cut: PageFinding[] = await tab.page.evaluate(auditPage, { dir: 'ltr', tabs: [] });
        check('self-test: a cut button label is found', cut.some(item => item.kind === 'truncated' && item.detail.includes('refresh')), cut);
        // A row's checkbox moved over the domain name next to it.
        const moved = await tab.page.evaluate(() => {
            const box = document.querySelector('#runway tbody .pul-checkbox') as HTMLElement | null;
            const link = box && box.closest('tr') ? box.closest('tr')!.querySelector('a') : null;
            if (!box || !link) {
                return false;
            }
            const from = box.getBoundingClientRect();
            const to = link.getBoundingClientRect();
            box.style.position = 'relative';
            box.style.left = Math.round(to.left - from.left + 4) + 'px';
            return true;
        });
        const covered: PageFinding[] = await tab.page.evaluate(auditPage, { dir: 'ltr', tabs: [] });
        check('self-test: a checkbox over a text is found', moved && covered.some(item => item.kind === 'overlap'), { moved, covered });
        // A tab that the strip lost: the domain page with one tab taken out of the document.
        await tab.open('domain?site_id=' + encodeURIComponent(SITE_ID) + '&view=advanced');
        await tab.page.evaluate(() => {
            const link = document.querySelector('#runway [role="tab"][data-rw-tab="tasks"]');
            if (link && link.parentElement) {
                link.parentElement.style.display = 'none';
            }
        });
        const lost: PageFinding[] = await tab.page.evaluate(auditPage, { dir: 'ltr', tabs: DOMAIN_TABS });
        check('self-test: a hidden tab is found', lost.some(item => item.kind === 'hidden' && item.detail.includes('tasks')), lost);
        // At 390 px the console shows its tabs as a menu (WP5.1): those the strip does not show must be
        // listed there. One of them taken out of that list must be found.
        await tab.open('domain?site_id=' + encodeURIComponent(SITE_ID) + '&view=advanced');
        await tab.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
        await sleep(450);
        const inStrip: string[] = await tab.page.evaluate(stripTabs, '#runway');
        const behind = await moreTabIds(tab.page);
        const offStrip = DOMAIN_TABS.filter(id => !inStrip.includes(id));
        check('self-test: at 390 px some tabs are behind the menu, and it lists each of them', offStrip.length > 0 && offStrip.every(id => behind.includes(id)), { inStrip, behind });
        const listed: PageFinding[] = await tab.page.evaluate(auditPage, { dir: 'ltr', tabs: DOMAIN_TABS, behindMore: behind });
        const dropped = offStrip[offStrip.length - 1] || 'settings';
        const unlisted: PageFinding[] = await tab.page.evaluate(auditPage, { dir: 'ltr', tabs: DOMAIN_TABS, behindMore: behind.filter(id => id !== dropped) });
        check('self-test: a tab that "more" does not list is found', !listed.some(item => item.kind === 'hidden')
            && unlisted.some(item => item.kind === 'hidden' && item.detail.includes('tab ' + dropped + ' ')), { listed, unlisted });
    } finally {
        await tab.close();
    }
    // A mirrored chart: in Arabic, the chart body of the domain page turned right to left.
    const rtl = await PanelTab.open(browser, emulate('ar', 'rtl', localeStrings('ar')));
    try {
        await rtl.login('admin');
        await rtl.page.setViewport({ width: 1024, height: 900, deviceScaleFactor: 1 });
        await rtl.open('domain?site_id=' + encodeURIComponent(SITE_ID) + '&view=advanced');
        // The Overview tab of the console shows its charts behind "Show charts" (WP5.1).
        const showCharts = await rtl.page.waitForSelector('#runway [data-rw-action="show-charts"]', { timeout: 15000 }).catch(() => null);
        if (showCharts) {
            await showCharts.click();
        }
        await rtl.page.waitForSelector('#runway [data-rw-chart]', { timeout: 15000 }).catch(() => null);
        const clean: PageFinding[] = await rtl.page.evaluate(auditPage, { dir: 'rtl', tabs: [] });
        const charts = await rtl.page.$$eval('#runway [data-rw-chart]', nodes => nodes.map(node => {
            node.setAttribute('dir', 'rtl');
            return node.getAttribute('dir');
        }));
        check('self-test: the domain page has charts', charts.length > 0, { charts: charts.length });
        const mirrored: PageFinding[] = await rtl.page.evaluate(auditPage, { dir: 'rtl', tabs: [] });
        check('self-test: a mirrored chart is found', !clean.some(item => item.kind === 'chart') && mirrored.some(item => item.kind === 'chart'), { clean, mirrored });
        // A path inside an Arabic sentence without an isolate: drawn "healthz/". The same sentence with the path isolated
        // (U+2066 ... U+2069, as the translations write it) is drawn right.
        const plantSentence = (isolated: boolean) => rtl.page.evaluate(wrap => {
            document.getElementById('rw-planted-fragment')?.remove();
            const paragraph = document.createElement('p');
            paragraph.id = 'rw-planted-fragment';
            paragraph.textContent = 'اختياري، مثل ' + (wrap ? '\u2066/healthz\u2069' : '/healthz') + '. تعرض بطاقة الحالة النتيجة.';
            document.querySelector('#runway [data-rw-page]')?.appendChild(paragraph);
        }, isolated);
        await plantSentence(true);
        const isolatedPath: PageFinding[] = await rtl.page.evaluate(auditPage, { dir: 'rtl', tabs: [] });
        await plantSentence(false);
        const loosePath: PageFinding[] = await rtl.page.evaluate(auditPage, { dir: 'rtl', tabs: [] });
        await rtl.page.evaluate(() => document.getElementById('rw-planted-fragment')?.remove());
        check('self-test: a path that a right-to-left sentence draws out of order is found, the isolated one is not',
            !clean.some(item => item.kind === 'direction') && !isolatedPath.some(item => item.kind === 'direction')
            && loosePath.some(item => item.kind === 'direction' && item.detail.startsWith('"/healthz"')), { isolatedPath, loosePath });
        // A number and its unit in one text, drawn apart ("MiB 2.0"); inside a Quantity's <bdi dir="ltr"> they stay together.
        const plantQuantity = (isolated: boolean) => rtl.page.evaluate(wrap => {
            document.getElementById('rw-planted-fragment')?.remove();
            const paragraph = document.createElement('p');
            paragraph.id = 'rw-planted-fragment';
            const label = document.createElement('span');
            label.textContent = 'الذاكرة ';
            const value = document.createElement(wrap ? 'bdi' : 'span');
            if (wrap) {
                value.setAttribute('dir', 'ltr');
            }
            value.textContent = '2.0 MiB';
            paragraph.append(label, value);
            document.querySelector('#runway [data-rw-page]')?.appendChild(paragraph);
        }, isolated);
        await plantQuantity(true);
        const quantityTogether: PageFinding[] = await rtl.page.evaluate(auditPage, { dir: 'rtl', tabs: [] });
        await plantQuantity(false);
        const quantityApart: PageFinding[] = await rtl.page.evaluate(auditPage, { dir: 'rtl', tabs: [] });
        await rtl.page.evaluate(() => document.getElementById('rw-planted-fragment')?.remove());
        check('self-test: a number drawn apart from its unit is found, a Quantity is not',
            !quantityTogether.some(item => item.kind === 'direction')
            && quantityApart.some(item => item.kind === 'direction' && item.detail.startsWith('"2.0 MiB"')), { quantityTogether, quantityApart });
    } finally {
        await rtl.close();
    }
}

async function main() {
    if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
    }
    const browser = await launch();
    const started = Date.now();
    try {
        const parts: Record<string, (browser: Browser) => Promise<void>> = {
            pages: partPages, locales: partLocales, home500: partHome500, states: partStates, selftest: partSelfTest,
        };
        for (const name of ONLY) {
            if (!parts[name]) {
                throw new Error('unknown part ' + name + ' (pages, locales, home500, states, selftest)');
            }
            await parts[name](browser);
        }
    } finally {
        await browser.close();
    }
    const seconds = Math.round((Date.now() - started) / 1000);
    if (failures.length) {
        console.log('\nUI smoke test FAILED: ' + failures.length + ' of ' + checks + ' checks (' + seconds + ' s)' + (PLANT ? ' with the planted ' + PLANT : ''));
        process.exit(1);
    }
    console.log('\nUI smoke test passed: ' + checks + ' checks, 0 console errors, no overflow, no cut or hidden label, no text left in English (' + seconds + ' s)');
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
