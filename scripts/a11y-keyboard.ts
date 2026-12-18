// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Keyboard gate of bun run test:a11y (docs/UI-REDESIGN.md section 11.1): real key presses in Chrome
 * against the local Plesk test container, read only (scripts/ui-browser.ts aborts every request to
 * another host and refuses every write to the API). It checks:
 *
 * - no status badge carries a role (the library's Status would be a live region), on the pages and in a drawer;
 * - the console by keyboard: Tab through the page (every stop shows a focus indicator, Runway's own
 *   elements a 2 px outline; no stop under a sticky bar), the tab strip's arrow keys (ArrowRight,
 *   ArrowLeft, End) and its focus ring, the charts ("Show charts", the cursor's arrow keys, Home,
 *   Escape, "View as table" and back), the log paused by PageUp and followed again by End (real
 *   keys: the panel's ConsoleOutput scrolls a log back to its end after a scroll by a script);
 * - the drawer "Resource usage" by keyboard: opened from its card by Enter, the cursor of a chart by
 *   Tab and ArrowLeft; the first Escape takes the cursor away and the drawer stays open (the
 *   library closes a drawer on the keyup of Escape), the second closes it and the focus is back on
 *   the card's button;
 * - one card by keyboard: Enter on its button opens the drawer on its first field, the drawer holds
 *   the page's live region, Enter in a field does not save, Tab stays inside, Escape closes it and
 *   the focus is back on the card's button; a confirmation (Restart) gives the focus back to its button;
 * - the wizard by keyboard: every choice is a radio group in a fieldset with its legend (the arrow
 *   keys move the choice), Continue moves the focus to the step's heading, up to the Review step,
 *   where the done marks of the step list keep their colour in the dark theme (3:1);
 * - a window of 640x360 CSS pixels (200 % zoom of a small laptop): a changed setting of the console
 *   and the stops of the page and of a drawer are not covered by a sticky bar;
 * - right to left (Arabic, emulated as scripts/ui-browser.ts does): the chart body stays left to
 *   right and ArrowLeft still moves the cursor to an earlier time; the customer's page by keyboard.
 *
 * It needs an application (SITE_ID, default 1) with two metric samples (it waits up to
 * A11Y_SAMPLE_WAIT seconds, 180 by default) and, for the wizard, a domain without one
 * (FRESH_SITE_ID, else the first such domain of api/overview; without one the wizard part is skipped
 * with a note). The customer's page: A11Y_CUSTOMER (auto, required or skip; scripts/a11y-gates.ts). Usage: bun run test:a11y, or bun.exe scripts/a11y-keyboard.ts from WSL;
 * A11Y_SHOTS=.cache/a11y keeps a screenshot of each part.
 */

import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from 'puppeteer-core';
import { collectContrast, contrastFailures, contrastKit, focusSnapshot, MARKS } from './a11y-checks';
import { customerPlan, SAMPLES_NEEDED, waitForSamples, warn } from './a11y-gates';
import { hideNoise, launch, PanelTab, plesk, setTheme, sleep, type Emulation } from './ui-browser';
import { localeStrings, ROOT } from './ui-checks';

const SITE_ID = process.env.SITE_ID || '1';
const CUSTOMER = process.env.CUSTOMER || 'cust1';
const SHOTS = process.env.A11Y_SHOTS ? resolve(ROOT, process.env.A11Y_SHOTS) : '';
const APP = 'domain?site_id=' + encodeURIComponent(SITE_ID);
const SAMPLE_WAIT = Number(process.env.A11Y_SAMPLE_WAIT || 180) * 1000;

const failures: string[] = [];
const notes: string[] = [];
const unmeasured: string[] = [];
let checks = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
    checks++;
    if (!ok) {
        const text = typeof detail === 'string' ? detail : JSON.stringify(detail);
        failures.push(name + (text ? ': ' + text : ''));
        console.log('FAIL  ' + name + (text ? '  ' + text.slice(0, 400) : ''));
    }
    return ok;
};

type Snapshot = NonNullable<ReturnType<typeof focusSnapshot>>;
const focused = (page: Page) => page.evaluate(focusSnapshot) as Promise<Snapshot | null>;
const press = async (page: Page, key: string, times = 1, pause = 120) => {
    for (let i = 0; i < times; i++) {
        await page.keyboard.press(key as never);
        await sleep(pause);
    }
};
const attr = (page: Page, selector: string, name: string) => page.evaluate((s, n) => {
    const node = document.querySelector(s);
    return node ? node.getAttribute(n) : null;
}, selector, name);
const exists = (page: Page, selector: string) => page.evaluate(s => Boolean(document.querySelector(s)), selector);
const waitFor = async (fn: () => Promise<boolean>, ms = 15000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (await fn()) {
            return true;
        }
        await sleep(150);
    }
    return false;
};
const shot = async (page: Page, name: string) => {
    if (SHOTS) {
        await page.screenshot({ path: join(SHOTS, name + '.png') }).catch(() => null);
    }
};
/** Puts the focus on the element of `selector` the way a reader would reach it: Tab from the element before it. */
const focusBy = async (page: Page, selector: string, max = 80) => {
    const found = await page.evaluate(s => {
        const target = document.querySelector(s) as HTMLElement | null;
        if (!target) {
            return false;
        }
        target.scrollIntoView({ block: 'center' });
        return true;
    }, selector);
    if (!found) {
        return false;
    }
    // From the page's start: Tab until the element has the focus (a real path, not focus()).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.evaluate(s => {
        const target = document.querySelector(s) as HTMLElement;
        const all = Array.from(document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
            .filter(node => (node as HTMLElement).getClientRects().length) as HTMLElement[];
        const at = all.indexOf(target);
        const before = all[Math.max(0, at - 1)];
        if (before && before !== target) {
            before.focus();
        }
    }, selector);
    for (let i = 0; i < max; i++) {
        if (await page.evaluate(s => document.activeElement === document.querySelector(s) || Boolean(document.querySelector(s)?.contains(document.activeElement)), selector)) {
            return true;
        }
        await press(page, 'Tab', 1, 60);
    }
    return false;
};
/** Tab from the first stop of Runway's page: [the stops, whether the walk left Runway]. */
const tabWalk = async (page: Page, label: string, max = 60, quiet = false) => {
    await page.evaluate(() => {
        const all = Array.from(document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
            .filter(node => (node as HTMLElement).getClientRects().length) as HTMLElement[];
        const first = all.findIndex(node => node.closest('#runway'));
        (all[Math.max(0, first - 1)] || document.body).focus();
    });
    const stops: Snapshot[] = [];
    let left = false;
    for (let i = 0; i < max; i++) {
        await press(page, 'Tab', 1, 70);
        const snap = await focused(page);
        if (!snap) {
            continue;
        }
        if (!snap.inRunway) {
            left = stops.length > 0;
            break;
        }
        stops.push(snap);
    }
    const missing = stops.filter(stop => !(stop.outlineWidth >= 1 || stop.shadow));
    const custom = stops.filter(stop => /(^|\s)rw-/.test(stop.className) && !/(^|\s)pul-/.test(stop.className) && stop.outlineWidth < 2 && !stop.shadow);
    const covered = stops.filter(stop => stop.covered);
    if (quiet) {
        return { stops, left, missing, custom, covered };
    }
    check(label + ': Tab reaches Runway\'s controls', stops.length >= 3, stops.length + ' stops');
    check(label + ': every stop shows a focus indicator', missing.length === 0, missing.slice(0, 5).map(stop => stop.tag + '.' + stop.className.split(' ')[0] + ' "' + stop.name + '"').join('; '));
    check(label + ': Runway\'s own controls show a 2 px outline', custom.length === 0, custom.slice(0, 5).map(stop => stop.tag + '.' + stop.className.split(' ')[0] + ' "' + stop.name + '"').join('; '));
    check(label + ': no stop lies under a sticky bar', covered.length === 0, covered.slice(0, 5).map(stop => '"' + stop.name + '" under ' + stop.covered).join('; '));
    return { stops, left, missing, custom, covered };
};
const noRoleBadges = async (page: Page, label: string, quiet = false) => {
    const roles = await page.evaluate(() => Array.from(document.querySelectorAll('#runway .pul-status[role], .rw-overlay .pul-status[role]'))
        .map(node => node.getAttribute('role') + ' "' + (node.textContent || '').trim().slice(0, 30) + '"'));
    const badges = await page.evaluate(() => document.querySelectorAll('#runway .pul-status, .rw-overlay .pul-status').length);
    if (!quiet) {
        check(label + ': no badge has a role (' + badges + ' badges)', roles.length === 0, roles.slice(0, 5).join('; '));
    }
    return roles;
};

/** api/app/metrics of the application as the page reads it (the session's own request). */
const metrics = (tab: PanelTab) => () => tab.page.evaluate(async site => fetch('/modules/runway/index.php/api/app/metrics?site_id=' + encodeURIComponent(site) + '&range=1h', {
    credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
}).then(res => res.json()).catch(() => null), SITE_ID);

/** Whether the customer's account exists on the panel. */
const accountExists = (name: string) => {
    try {
        plesk('customer', '--info', name);
        return true;
    } catch {
        return false;
    }
};

/** The checks find what they look for: a badge with a role, a link of Runway without its outline. */
async function partSelfTest(tab: PanelTab) {
    const page = tab.page;
    await tab.open('overview');
    await hideNoise(page);
    const planted = await page.evaluate(() => {
        const badge = document.querySelector('#runway .pul-status');
        if (badge) {
            badge.setAttribute('role', 'status');
        }
        const style = document.createElement('style');
        style.id = 'rw-a11y-planted';
        style.textContent = '#runway .rw-home-name__link:focus-visible { outline: none !important; box-shadow: none !important; }';
        document.head.appendChild(style);
        return Boolean(badge);
    });
    check('self-test: a badge with a role is found', planted && (await noRoleBadges(page, 'self-test', true)).length > 0);
    const walk = await tabWalk(page, 'self-test', 40, true);
    check('self-test: a link of Runway without a focus indicator is found', walk.missing.some(stop => /rw-home-name__link/.test(stop.className)), walk.missing.length);
    await page.evaluate(() => document.getElementById('rw-a11y-planted')?.remove());
}

async function partConsole(tab: PanelTab, dark: boolean) {
    const page = tab.page;
    const label = 'console' + (dark ? ' (dark)' : '');
    await tab.open(APP + '&view=advanced');
    await hideNoise(page);
    if (dark) {
        await setTheme(page, true);
    }
    await noRoleBadges(page, label);
    await tabWalk(page, label, 70);
    // The tab strip: arrow keys (WP5.1) and the library's focus ring.
    if (check(label + ': the first tab of the strip is reached by Tab', await focusBy(page, '#runway [role="tab"][data-rw-tab="overview"]'))) {
        const first = await attr(page, '#runway [role="tab"][data-rw-tab="overview"]', 'data-rw-tab');
        await press(page, 'ArrowRight');
        const next = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('data-rw-tab') || '');
        const ring = await focused(page);
        check(label + ': ArrowRight moves to the next tab', Boolean(next) && next !== first, next);
        check(label + ': the focused tab shows the library\'s focus ring', Boolean(ring && (ring.shadow || ring.outlineWidth >= 1)), ring);
        await press(page, 'ArrowLeft');
        check(label + ': ArrowLeft moves back', await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('data-rw-tab') || '') === first);
        await press(page, 'End');
        const last = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('data-rw-tab') || '');
        check(label + ': End moves to the last tab', last === 'settings', last);
    }
    if (dark) {
        await shot(page, 'console-dark');
        return;
    }
    // The charts: "Show charts" by Enter, the cursor by the arrow keys, the table by Enter.
    if (check('charts: "Show charts" is reached by Tab', await focusBy(page, '#runway [data-rw-action="show-charts"]'))) {
        await press(page, 'Enter', 1, 600);
        check('charts: Enter shows the four charts', await waitFor(async () => (await page.$$('#runway [data-rw-chart]')).length === 4), await page.$$eval('#runway [data-rw-chart]', nodes => nodes.length));
        if (check('charts: the cursor is reached by Tab', await focusBy(page, '#runway [data-rw-chart-card="cpu"] .rw-chart__scrub'))) {
            const scrub = '#runway [data-rw-chart-card="cpu"] .rw-chart__scrub';
            const ring = await focused(page);
            check('charts: the cursor shows a 2 px outline', Boolean(ring && ring.outlineWidth >= 2), ring);
            await press(page, 'ArrowLeft');
            const last = Number(await attr(page, scrub, 'data-rw-chart-cursor'));
            await press(page, 'ArrowLeft');
            const earlier = Number(await attr(page, scrub, 'data-rw-chart-cursor'));
            check('charts: ArrowLeft starts at the latest value and goes back in time', last > 0 && earlier === last - 1, { last, earlier });
            const readout = await page.$eval('#runway [data-rw-chart-card="cpu"] [data-rw-chart-readout]', node => (node.textContent || '').trim());
            const text = await attr(page, scrub, 'aria-valuetext');
            check('charts: the readout and the value text say the value at the cursor', /\d/.test(readout) && /\d/.test(text || ''), { readout, text });
            await press(page, 'Home');
            check('charts: Home goes to the first value', await attr(page, scrub, 'data-rw-chart-cursor') === '0');
            await press(page, 'Escape');
            check('charts: Escape takes the cursor away', await attr(page, scrub, 'data-rw-chart-cursor') === '');
            await shot(page, 'charts-cursor');
            await press(page, 'Tab', 1, 150);
            await focusBy(page, '#runway [data-rw-chart-card="cpu"] [data-rw-action="chart-view"]');
            await press(page, 'Enter', 1, 400);
            const rows = await page.$$eval('#runway [data-rw-chart-card="cpu"] [data-rw-chart-table] tbody tr', nodes => nodes.length);
            check('charts: Enter on "View as table" shows the values as a table', rows > 0, rows);
            await shot(page, 'charts-table');
            await press(page, 'Enter', 1, 400);
            check('charts: Enter again shows the chart', await exists(page, '#runway [data-rw-chart-card="cpu"] [data-rw-chart]'));
        }
    }
    // The log: paused by PageUp, followed again by End (real keys).
    await tab.open(APP + '&view=advanced&tab=logs');
    await hideNoise(page);
    const hasText = await waitFor(() => exists(page, '#runway [data-rw-log="text"]'), 20000);
    const state = await attr(page, '#runway [data-rw-log-viewer]', 'data-rw-log-viewer');
    if (!hasText || state !== 'live') {
        notes.push('the log of ' + APP + ' was not live with text (' + state + '): the pause by keys was not checked');
    } else if (check('logs: the log is reached by Tab', await focusBy(page, '#runway [data-rw-log="text"]'))) {
        await press(page, 'PageUp', 3, 250);
        check('logs: PageUp pauses the live log', await waitFor(async () => await attr(page, '#runway [data-rw-log-viewer]', 'data-rw-log-viewer') === 'paused', 4000));
        await shot(page, 'logs-paused');
        await press(page, 'End', 1, 400);
        check('logs: End follows the log again', await waitFor(async () => await attr(page, '#runway [data-rw-log-viewer]', 'data-rw-log-viewer') === 'live', 4000));
    }
}

async function partCard(tab: PanelTab) {
    const page = tab.page;
    await tab.open(APP + '&view=simple');
    await hideNoise(page);
    await noRoleBadges(page, 'simple');
    await tabWalk(page, 'simple', 50);
    const button = '#runway button[data-rw-card="health"], #runway [data-rw-card="health"] button';
    if (!check('card: the button of "Health check" is reached by Tab', await focusBy(page, button))) {
        return;
    }
    const writes = tab.writes.length;
    await press(page, 'Enter', 1, 900);
    const drawer = '[data-rw-drawer="health"]';
    check('card: Enter opens the drawer', await waitFor(() => exists(page, drawer)));
    await sleep(600);
    const first = await page.evaluate(d => {
        const box = document.querySelector(d);
        const active = document.activeElement as HTMLElement | null;
        const field = box ? box.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])') : null;
        return { inside: Boolean(box && active && box.contains(active)), first: Boolean(field && field === active), tag: active ? active.tagName + ' ' + (active.getAttribute('name') || '') : '' };
    }, drawer);
    check('card: the drawer opens on its first field', first.inside && first.first, first);
    check('card: the open drawer holds the page\'s live region', await exists(page, drawer + ' [data-rw-live]'));
    await noRoleBadges(page, 'card drawer');
    // Enter in a text field does not save.
    const field = await page.evaluate(d => {
        const input = document.querySelector(d + ' input[type="text"]:not([disabled]), ' + d + ' input:not([type]):not([disabled])') as HTMLInputElement | null;
        if (!input) {
            return '';
        }
        input.focus();
        return input.name || input.id || 'field';
    }, drawer);
    if (check('card: the drawer has a text field', Boolean(field))) {
        await page.keyboard.press('End');
        await page.keyboard.type('x');
        await press(page, 'Enter', 1, 1200);
        check('card: Enter in a field does not save', tab.writes.length === writes, tab.writes.slice(writes));
        check('card: Enter in a field leaves the drawer open', await exists(page, drawer));
        await press(page, 'Backspace');
    }
    // Tab stays inside the drawer.
    let outside = 0;
    for (let i = 0; i < 30; i++) {
        await press(page, 'Tab', 1, 60);
        const inside = await page.evaluate(d => Boolean(document.querySelector(d)?.contains(document.activeElement)), drawer);
        if (!inside) {
            outside++;
        }
    }
    check('card: Tab stays inside the drawer', outside === 0, outside + ' of 30 stops outside');
    await shot(page, 'card-drawer');
    await press(page, 'Escape', 1, 900);
    const leave = await page.$('[role="dialog"] [data-rw-confirm]');
    if (leave) {
        notes.push('the drawer asked before closing (a value stayed changed)');
        await press(page, 'Escape', 1, 600);
    }
    check('card: Escape closes the drawer', await waitFor(async () => !(await exists(page, drawer + ' [data-rw-live]')), 5000));
    await sleep(400);
    const back = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('data-rw-card') || (document.activeElement as HTMLElement | null)?.closest('[data-rw-card]')?.getAttribute('data-rw-card') || '');
    check('card: the focus is back on the card\'s button', back === 'health', back);
    check('card: nothing was written', tab.writes.length === writes, tab.writes.slice(writes));
    // A confirmation gives the focus back to the button that opened it.
    const confirmer = await page.evaluate(() => {
        const found = Array.from(document.querySelectorAll('#runway [data-rw-hero-actions] button[data-rw-action]'))
            .find(node => ['restart', 'deploy', 'stop'].includes(node.getAttribute('data-rw-action') || '') && (node as HTMLElement).getClientRects().length) as HTMLElement | undefined;
        return found ? found.getAttribute('data-rw-action') : '';
    });
    if (confirmer && check('confirmation: "' + confirmer + '" is reached by Tab', await focusBy(page, '#runway [data-rw-hero-actions] button[data-rw-action="' + confirmer + '"]'))) {
        await press(page, 'Enter', 1, 700);
        const open = await waitFor(() => exists(page, '[role="dialog"] [data-rw-confirm]'), 4000);
        check('confirmation: Enter asks first', open);
        check('confirmation: the focus is in the question', await page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[role="dialog"]'))));
        await press(page, 'Escape', 1, 700);
        check('confirmation: Escape closes it', !(await exists(page, '[role="dialog"] [data-rw-confirm]')));
        const again = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('data-rw-action') || '');
        check('confirmation: the focus is back on its button', again === confirmer, again);
        check('confirmation: nothing was written', tab.writes.length === writes, tab.writes.slice(writes));
    } else if (!confirmer) {
        notes.push('the hero of ' + APP + ' had no action that asks first (restart, deploy, stop)');
    }
}

/**
 * The drawer "Resource usage" by keyboard: the cursor's Escape stays inside the chart (the library's
 * Overlay closes a drawer on the keyup of Escape), the next Escape closes the drawer.
 */
async function partUsageDrawer(tab: PanelTab) {
    const page = tab.page;
    await tab.open(APP + '&view=simple');
    await hideNoise(page);
    const button = '#runway button[data-rw-card="task-usage"], #runway [data-rw-card="task-usage"] button';
    if (!check('usage: the button of "Resource usage" is reached by Tab', await focusBy(page, button))) {
        return;
    }
    await press(page, 'Enter', 1, 900);
    const drawer = '[data-rw-drawer="task-usage"]';
    if (!check('usage: Enter opens the drawer with its charts', await waitFor(() => exists(page, drawer + ' [data-rw-chart]'), 20000))) {
        return;
    }
    await sleep(500);
    const scrub = drawer + ' [data-rw-chart-card="cpu"] .rw-chart__scrub';
    if (!check('usage: the cursor of the processor chart is reached by Tab', await focusBy(page, scrub))) {
        return;
    }
    await press(page, 'ArrowLeft', 1, 200);
    const at = await attr(page, scrub, 'data-rw-chart-cursor');
    check('usage: ArrowLeft puts the cursor on a value', Boolean(at), at);
    // A real key: keydown and keyup, the keyup being what closes a drawer.
    await press(page, 'Escape', 1, 900);
    check('usage: the first Escape takes the cursor away', await attr(page, scrub, 'data-rw-chart-cursor') === '');
    check('usage: the first Escape leaves the drawer open', await exists(page, drawer + ' [data-rw-chart]'));
    check('usage: the focus stays on the cursor', await page.evaluate(s => document.activeElement === document.querySelector(s), scrub));
    await shot(page, 'usage-escape');
    await press(page, 'Escape', 1, 900);
    check('usage: the second Escape closes the drawer', await waitFor(async () => !(await exists(page, drawer + ' [data-rw-chart]')), 5000));
    await sleep(400);
    const back = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('data-rw-card') || (document.activeElement as HTMLElement | null)?.closest('[data-rw-card]')?.getAttribute('data-rw-card') || '');
    check('usage: the focus is back on the card\'s button', back === 'task-usage', back);
}

async function partWizard(tab: PanelTab, fresh: string) {
    const page = tab.page;
    await tab.open('add?site_id=' + encodeURIComponent(fresh), '#runway [data-rw-wizard]');
    await hideNoise(page);
    const current = () => attr(page, '#runway [data-rw-wizard]', 'data-rw-wizard-current');
    // Every choice is a group of radio buttons in a fieldset with its legend.
    const groups = await page.evaluate(() => Array.from(document.querySelectorAll('#runway input[type="radio"]')).map(input => {
        const set = input.closest('fieldset');
        return set ? (set.querySelector('legend')?.textContent || '').trim() : '';
    }));
    check('wizard: the choices are radio buttons in fieldsets with a legend', groups.length >= 2 && groups.every(Boolean), groups);
    const checkedRadio = '#runway input[type="radio"]:checked';
    if (check('wizard: the checked choice is reached by Tab', await focusBy(page, checkedRadio))) {
        const before = await page.evaluate(() => (document.activeElement as HTMLInputElement).value);
        await press(page, 'ArrowDown', 1, 300);
        const after = await page.evaluate(() => ({ value: (document.activeElement as HTMLInputElement).value, checked: (document.activeElement as HTMLInputElement).checked }));
        check('wizard: ArrowDown moves the choice', after.value !== before && after.checked, { before, after });
        await press(page, 'ArrowUp', 1, 300);
        check('wizard: ArrowUp moves it back', await page.evaluate(() => (document.activeElement as HTMLInputElement).value) === before);
    }
    const seen: string[] = [String(await current())];
    for (let step = 0; step < 6; step++) {
        const at = await current();
        if (at === 'review') {
            break;
        }
        if (!(await focusBy(page, '#runway [data-rw-action="wizard-continue"]'))) {
            check('wizard: Continue is reached by Tab on ' + at, false);
            break;
        }
        await press(page, 'Enter', 1, 900);
        const moved = await waitFor(async () => (await current()) !== at, 6000);
        if (!check('wizard: Enter on Continue leaves the step ' + at, moved, await page.evaluate(() => (document.activeElement as HTMLElement | null)?.outerHTML.slice(0, 160) || ''))) {
            break;
        }
        await sleep(300);
        seen.push(String(await current()));
        const heading = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.hasAttribute('data-rw-wizard-question') || false);
        check('wizard: the step heading has the focus on ' + (await current()), heading);
    }
    check('wizard: Continue by keyboard reaches the Review step', seen[seen.length - 1] === 'review', seen);
    await shot(page, 'wizard-review');
    // The done marks of the step list in the dark theme (Plesk greys every icon without an intent).
    await setTheme(page, true);
    const result = await page.evaluate('(' + collectContrast.toString() + ')(' + contrastKit.toString() + ', ' + JSON.stringify(MARKS) + ')') as { rows: { kind: string; text: string; where: string; ratio: number; need: number; skipped: string; owner: string }[] };
    const marks = result.rows.filter(row => row.kind === 'graphic' && /rw-stepper__mark--done/.test(row.where));
    check('wizard: the step list shows done marks', marks.length > 0, marks.length);
    check('wizard: the done marks keep their colour in the dark theme (3:1)', contrastFailures(marks as never).length === 0, marks.map(row => row.ratio));
    await shot(page, 'wizard-review-dark');
    await setTheme(page, false);
}

async function partLowWindow(tab: PanelTab) {
    const page = tab.page;
    await page.setViewport({ width: 640, height: 360, deviceScaleFactor: 1 });
    await tab.open(APP + '&view=advanced&tab=settings');
    await hideNoise(page);
    // A change makes the save bar appear; the bar turns static in a low window (section 9.2).
    const typed = await page.evaluate(() => {
        // A field of a section (not "Find a setting" of the section navigation).
        const input = document.querySelector('#runway .rw-settings__body input[type="text"][name]:not([disabled])') as HTMLInputElement | null;
        if (!input) {
            return false;
        }
        input.focus();
        return true;
    });
    if (typed) {
        await page.keyboard.type('x');
        await sleep(500);
    }
    check('640x360: a changed setting shows the save bar', await exists(page, '#runway [data-rw-save-bar]'));
    await tabWalk(page, '640x360 console settings', 40);
    await shot(page, 'low-settings');
    await tab.open(APP + '&view=simple&card=env', '[data-rw-drawer="env"]');
    await sleep(600);
    const stops: Snapshot[] = [];
    for (let i = 0; i < 25; i++) {
        await press(page, 'Tab', 1, 70);
        const snap = await focused(page);
        if (snap) {
            stops.push(snap);
        }
    }
    const covered = stops.filter(stop => stop.covered);
    check('640x360 drawer: no stop lies under a sticky bar', covered.length === 0, covered.slice(0, 4).map(stop => '"' + stop.name + '" under ' + stop.covered));
    await shot(page, 'low-drawer');
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
}

async function partArabic(browser: Awaited<ReturnType<typeof launch>>) {
    const emulation: Emulation = { code: 'ar', dir: 'rtl', strings: localeStrings('ar') };
    const tab = await PanelTab.open(browser, emulation);
    try {
        await tab.login('admin');
        await tab.page.setViewport({ width: 1024, height: 900, deviceScaleFactor: 1 });
        await tab.open(APP + '&view=advanced');
        const page = tab.page;
        await focusBy(page, '#runway [data-rw-action="show-charts"]');
        await press(page, 'Enter', 1, 800);
        await waitFor(() => exists(page, '#runway [data-rw-chart]'));
        const body = await page.evaluate(() => {
            const chart = document.querySelector('#runway [data-rw-chart]') as HTMLElement | null;
            const times = chart ? Array.from(chart.querySelectorAll('[data-rw-axis="time"]')).map(node => node.getBoundingClientRect().left) : [];
            return { page: document.documentElement.dir, dir: chart ? getComputedStyle(chart).direction : '', times };
        });
        check('ar: the page is right to left and the chart body left to right', body.page === 'rtl' && body.dir === 'ltr', body);
        check('ar: the time axis runs from the left', body.times.length === 3 && body.times[0] < body.times[2], body.times);
        if (check('ar: the cursor is reached by Tab', await focusBy(page, '#runway [data-rw-chart-card="cpu"] .rw-chart__scrub'))) {
            const scrub = '#runway [data-rw-chart-card="cpu"] .rw-chart__scrub';
            await press(page, 'ArrowLeft');
            const last = Number(await attr(page, scrub, 'data-rw-chart-cursor'));
            await press(page, 'ArrowLeft');
            const earlier = Number(await attr(page, scrub, 'data-rw-chart-cursor'));
            check('ar: ArrowLeft goes back in time on the left-to-right axis', earlier === last - 1, { last, earlier });
            const x = await page.evaluate(() => Number(document.querySelector('#runway [data-rw-chart-card="cpu"] [data-rw-chart-at] line')?.getAttribute('x1') || 0));
            await press(page, 'ArrowLeft');
            const x2 = await page.evaluate(() => Number(document.querySelector('#runway [data-rw-chart-card="cpu"] [data-rw-chart-at] line')?.getAttribute('x1') || 0));
            check('ar: the cursor moves to the left', x2 < x, { x, x2 });
            await shot(page, 'charts-ar');
        }
        check('ar: no console error', tab.errors.length === 0, tab.errors.slice(0, 3));
    } finally {
        await tab.close();
    }
}

async function main() {
    if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
    }
    const started = Date.now();
    const browser = await launch();
    try {
        const admin = await PanelTab.open(browser);
        admin.page.on('dialog', dialog => dialog.accept().catch(() => null));
        try {
            await admin.login('admin');
            await admin.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
            await admin.open('overview');
            await hideNoise(admin.page);
            // The charts need samples: ArrowLeft goes to the value before the latest.
            const samples = await waitForSamples(metrics(admin), { ms: SAMPLE_WAIT });
            check('the application has ' + SAMPLES_NEEDED + ' metric samples for its charts', samples >= SAMPLES_NEEDED, samples + ' after up to ' + SAMPLE_WAIT / 1000 + ' s');
            await noRoleBadges(admin.page, 'home');
            await tabWalk(admin.page, 'home', 40);
            const fresh = process.env.FRESH_SITE_ID || await admin.page.evaluate(async () => {
                const answer = await fetch('/modules/runway/index.php/api/overview', { credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } }).then(res => res.json()).catch(() => null);
                const apps: { domainId: number; configured: boolean }[] = (answer && answer.data && answer.data.apps) || [];
                const row = apps.find(app => !app.configured);
                return row ? String(row.domainId) : '';
            });
            const parts: [string, () => Promise<void>][] = [
                ['self-test', () => partSelfTest(admin)],
                ['console', () => partConsole(admin, false)],
                ['console (dark)', () => partConsole(admin, true)],
                ['card', () => partCard(admin)],
                ['usage drawer', () => partUsageDrawer(admin)],
                ['wizard', () => (fresh ? partWizard(admin, fresh) : Promise.resolve(void notes.push('no domain without an application: the wizard was not walked')))],
                ['640x360', () => partLowWindow(admin)],
            ];
            for (const [name, run] of parts) {
                console.log('== ' + name);
                try {
                    await setTheme(admin.page, false).catch(() => null);
                    await run();
                } catch (error) {
                    check(name + ': ran', false, String(error && (error as Error).stack || error).slice(0, 400));
                }
            }
            check('admin: nothing written', admin.writes.length === 0, admin.writes.slice(0, 3));
            check('admin: no console error', admin.errors.length === 0, admin.errors.slice(0, 3));
        } finally {
            await admin.close();
        }
        console.log('== right to left (ar)');
        try {
            await partArabic(browser);
        } catch (error) {
            check('ar: ran', false, String(error).slice(0, 300));
        }
        console.log('== customer');
        const plan = customerPlan(process.env.A11Y_CUSTOMER, accountExists(CUSTOMER));
        if (plan === 'fail') {
            check('customer ' + CUSTOMER + ': the account exists (A11Y_CUSTOMER=required)', false);
        } else if (plan === 'warn') {
            unmeasured.push('the customer\'s page');
            warn('the customer ' + CUSTOMER + ' does not exist on this panel (a license without customer accounts?): the customer\'s page was not checked');
        } else if (plan === 'skip') {
            unmeasured.push('the customer\'s page (A11Y_CUSTOMER=skip)');
        }
        if (plan === 'measure') {
            const customer = await PanelTab.open(browser);
            try {
                await customer.login(CUSTOMER);
                await customer.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
                await customer.open(APP + '&view=simple');
                await hideNoise(customer.page);
                await noRoleBadges(customer.page, 'customer');
                await tabWalk(customer.page, 'customer', 40);
                check('customer: nothing written', customer.writes.length === 0, customer.writes.slice(0, 3));
                check('customer: no console error', customer.errors.length === 0, customer.errors.slice(0, 3));
            } catch (error) {
                check('customer: ran', false, String(error).slice(0, 300));
            } finally {
                await customer.close();
            }
        }
    } finally {
        await browser.close();
    }
    notes.forEach(text => console.log('note  ' + text));
    console.log((failures.length ? 'FAILED' : 'OK') + ': ' + (checks - failures.length) + ' of ' + checks + ' keyboard checks passed in ' + Math.round((Date.now() - started) / 1000) + ' s'
        + (unmeasured.length ? ' (not checked: ' + unmeasured.join(', ') + ')' : ''));
    process.exit(failures.length ? 1 : 0);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
