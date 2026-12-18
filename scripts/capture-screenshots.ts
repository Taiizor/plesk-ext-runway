// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Captures the screenshots of Runway in the local Plesk test container (docs/UI-REDESIGN.md section
 * 12.4): the documentation set (docs/screenshots/) and the catalogue set (src/_meta/screenshots/).
 * It selects pages, tabs, buttons and runtimes by their data-rw-* attributes (never by English text)
 * and talks to the test panel only: requests to other hosts are aborted, writes to the API are refused
 * and Plesk's own feedback survey is set aside unanswered (scripts/ui-browser.ts). Run it on the demo
 * data (bash scripts/seed-demo.sh): gotest.local with its history, worker.gotest.local (failed) and
 * fresh.gotest.local (no application: the wizard). Values typed for a shot (a variable, a start
 * command) are never saved: the API refuses every write, and the page is left without saving.
 *
 * Usage:
 *   bun run screenshots
 *   or:
 *   CONTAINER=runway-plesk PANEL_PORT=18880 bun run screenshots
 *   SCREENSHOTS_ROOT=.cache/shots bun run screenshots    (the same files below another folder: a trial run)
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { Browser, Page } from 'puppeteer-core';
import { APP_URL, CONTAINER, hideNoise, launch, loginUrl, PanelTab, selectTab, setAsidePanelDialog, setTheme, sleep } from './ui-browser';

const ROOT = resolve(import.meta.dir, '..');
const OUT_ROOT = process.env.SCREENSHOTS_ROOT ? resolve(ROOT, process.env.SCREENSHOTS_ROOT) : ROOT;
// The customer views need the subscription's Runway permission ("scripts/plesk-dev.sh prepare"
// does not grant it, the demo data does); it is granted for the capture and restored afterwards, like customer-smoke.sh.
const DOMAIN = process.env.DOMAIN || 'gotest.local';
const PERMISSION = 'ext_permission_runway_manage_runway_apps';
const SITE_ID = process.env.SITE_ID || '1';
const DOCS = 'docs/screenshots/';
const CATALOGUE = 'src/_meta/screenshots/';

const plesk = (...args: string[]): string => execFileSync('docker', ['exec', CONTAINER, 'plesk', 'bin', ...args], { encoding: 'utf-8' });

/** The current value of the Runway permission of DOMAIN ("true"/"false"), or null when unknown. */
const customerPermission = (): string | null => {
    try {
        const line = plesk('subscription_settings', '--info', DOMAIN).split('\n')
            .map(row => row.trim().split(/\s+/)).find(parts => parts[0] === PERMISSION);
        return line && line[1] ? line[1] : null;
    } catch {
        return null;
    }
};

let restorePermission: string | null = null;
/** The screenshots written in this run, and the ones that could not be taken. */
let written = 0;
const missed: string[] = [];

const setCustomerPermission = (value: string) => {
    plesk('subscription_settings', '--update', DOMAIN, `-${PERMISSION}`, value);
};

/** The panel's banners hidden and its own dialogs (the license agreement, the feedback survey) set aside. */
const clean = async (page: Page) => {
    await hideNoise(page);
    await setAsidePanelDialog(page);
};

const setDarkMode = async (page: Page, enable: boolean) => {
    await setTheme(page, enable);
    await clean(page);
};

/**
 * One screenshot of the viewport: `width` wide and `height` high, or (without a height) as high as
 * the page's content plus room, at least 900 px. `scrollTo`: "top", or the selector of an element
 * that the shot starts with (a part below the first viewport).
 */
const capture = async (page: Page, destRelPath: string, width = 1440, explicitHeight?: number, scrollTo?: string) => {
    const dest = resolve(OUT_ROOT, destRelPath);
    mkdirSync(resolve(dest, '..'), { recursive: true });

    await clean(page);

    let height = explicitHeight;
    if (!height) {
        // A small viewport first, so that the content shrinks and its height is measured.
        await page.setViewport({ width, height: 600, deviceScaleFactor: 1 });
        await sleep(200);

        const scrollH = await page.evaluate(() => {
            const content = document.querySelector('.pul-layout__content') as HTMLElement | null;
            return content ? content.scrollHeight : document.body.scrollHeight;
        });
        height = Math.max(900, scrollH + 320);
    }

    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    if (scrollTo) {
        await page.evaluate(target => {
            const element = target === 'top' ? null : document.querySelector(target);
            if (element) {
                element.scrollIntoView({ block: 'start' });
            } else {
                window.scrollTo(0, 0);
            }
        }, scrollTo);
    }
    await clean(page);
    await sleep(500);

    await page.screenshot({ path: dest, fullPage: false });
    written++;
    // The path that was written: below SCREENSHOTS_ROOT for a trial run.
    console.log(`Saved ${relative(ROOT, dest).replace(/\\/g, '/')} (${width}x${height})`);
};

/** A shot that needs an element first: when it does not come, the shot is named as missed. */
const captureWhen = async (page: Page, selector: string, destRelPath: string, width = 1440, height?: number, scrollTo?: string) => {
    const found = await page.waitForSelector(selector, { visible: true, timeout: 20000 }).then(() => true, () => false);
    if (!found) {
        console.log(`  (nothing matches ${selector}: ${destRelPath} not taken)`);
        missed.push(destRelPath);
        return false;
    }
    await sleep(700);
    await capture(page, destRelPath, width, height, scrollTo);
    return true;
};

/** Opens a tab by its data-rw-tab id (also from the menu or the "more" item of a narrow page). */
const openTab = async (page: Page, id: string): Promise<boolean> => {
    const found = await selectTab(page, id);
    if (found) {
        await sleep(900);
        await clean(page);
    } else {
        console.log(`  (no tab ${id} on this page)`);
    }
    return found;
};

/** Clicks the element of a selector (inside Runway's page unless it starts elsewhere); false when there is none. */
const click = async (page: Page, selector: string): Promise<boolean> => {
    const element = await page.waitForSelector(selector, { visible: true, timeout: 15000 }).catch(() => null);
    if (!element) {
        console.log(`  (nothing matches ${selector})`);
        return false;
    }
    await element.click();
    await sleep(900);
    await clean(page);
    return true;
};

/** Types at the end of a field (a value for a shot: nothing is saved). */
const typeInto = async (page: Page, selector: string, text: string): Promise<boolean> => {
    if (!(await click(page, selector))) {
        return false;
    }
    await page.keyboard.press('End');
    await page.keyboard.type(text);
    await sleep(600);
    return true;
};

/** The site id of a domain of the demo data by its name, from the API (a read), or null. */
const siteIdOf = (page: Page, name: string): Promise<number | null> => page.evaluate(async domain => {
    const response = await fetch('/modules/runway/index.php/api/overview', { credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
    const body = await response.json();
    const row = ((body && body.data && body.data.apps) || []).find((app: { domain: string }) => app.domain === domain);
    return row ? row.domainId : null;
}, name);

/** The wizard from the step that shows to `step` ("code", "runtime", "run", "review"), with the defaults of every step. */
const wizardTo = async (page: Page, step: string): Promise<boolean> => {
    for (let round = 0; round < 6; round++) {
        const at = await page.$eval('#runway [data-rw-wizard]', node => node.getAttribute('data-rw-wizard-current')).catch(() => null);
        if (at === step) {
            await sleep(600);
            return true;
        }
        if (!(await click(page, '#runway [data-rw-action="wizard-continue"]'))) {
            return false;
        }
        await sleep(800);
    }
    return false;
};

async function main() {
    console.log(`Connecting to Plesk on ${APP_URL} (container: ${CONTAINER})...`);
    const browser: Browser = await launch();

    try {
        const admin = await PanelTab.open(browser);
        const page = admin.page;
        // A page left with a typed value asks before it goes (the browser's own question): leave.
        page.on('dialog', dialog => dialog.accept().catch(() => null));

        console.log('\n--- Administrator Session ---');
        await admin.login('admin');

        // ==========================================
        // 1. THE HOME (/overview)
        // ==========================================
        console.log('\n[1/6] The home...');
        await admin.open('overview');
        await setDarkMode(page, false);
        await capture(page, DOCS + 'admin-home.png', 1440);
        await capture(page, CATALOGUE + '2.png', 1024, 768);
        await setDarkMode(page, true);
        await capture(page, DOCS + 'admin-home-dark.png', 1440);
        await setDarkMode(page, false);
        await capture(page, DOCS + 'admin-home-390.png', 390, 844);
        const freshId = await siteIdOf(page, 'fresh.' + DOMAIN);

        // ==========================================
        // 2. THE APPLICATION PAGE, SIMPLE MODE
        // ==========================================
        console.log('\n[2/6] The application page (simple mode)...');
        const app = `domain?site_id=${encodeURIComponent(SITE_ID)}`;
        await admin.open(app + '&view=simple');
        await capture(page, DOCS + 'admin-app-simple.png', 1440);
        await capture(page, CATALOGUE + '1.png', 1024, 768);
        await setDarkMode(page, true);
        await capture(page, DOCS + 'admin-app-simple-dark.png', 1440);
        await setDarkMode(page, false);
        await capture(page, DOCS + 'admin-app-simple-390.png', 390, 844);

        // A failed application: the cause, the last log lines and the next step in the first viewport.
        await admin.open(`domain?domain=${encodeURIComponent('worker.' + DOMAIN)}&view=simple`);
        await capture(page, DOCS + 'admin-app-failed.png', 1440, 900);

        // The cards' drawers (opened by the address, as a card's button does).
        await admin.open(app + '&view=simple&card=source');
        await captureWhen(page, '[data-rw-drawer="source"]', DOCS + 'admin-card-source.png', 1440, 900);
        await admin.open(app + '&view=simple&card=history');
        await captureWhen(page, '[data-rw-drawer="history"]', DOCS + 'admin-card-history.png', 1440, 900);
        await admin.open(app + '&view=simple&card=notifications');
        await captureWhen(page, '[data-rw-drawer="notifications"]', DOCS + 'admin-card-notifications.png', 1440, 900);
        // Environment variables with a variable added: the effect line names the restart before the save.
        await admin.open(app + '&view=simple&card=env');
        if (await click(page, '[data-rw-drawer="env"] [data-rw-action="add-variable"]')) {
            await page.keyboard.type('FEATURE_FLAGS');
            await page.keyboard.press('Enter');
            await page.keyboard.type('beta');
            await sleep(600);
            await captureWhen(page, '[data-rw-drawer="env"] [data-rw-effect]', DOCS + 'admin-card-env.png', 1440, 900);
        } else {
            missed.push(DOCS + 'admin-card-env.png');
        }
        // "View logs": the log drawer.
        await admin.open(app + '&view=simple&task=logs');
        await captureWhen(page, '[data-rw-drawer="task-logs"]', DOCS + 'admin-task-logs.png', 1440, 900);

        // ==========================================
        // 3. THE ADD APPLICATION WIZARD (fresh.<domain>)
        // ==========================================
        console.log('\n[3/6] The wizard...');
        if (freshId !== null) {
            await admin.open(`domain?site_id=${freshId}&view=simple`, '#runway [data-rw-wizard] [data-rw-wizard-question]');
            if (await wizardTo(page, 'code')) {
                await capture(page, DOCS + 'admin-wizard-code.png', 1440, 900);
            }
            if (await wizardTo(page, 'runtime')) {
                await capture(page, DOCS + 'admin-wizard-runtime.png', 1440, 900);
                await capture(page, CATALOGUE + '3.png', 1024, 768);
            }
            if (await wizardTo(page, 'review')) {
                await capture(page, DOCS + 'admin-wizard-review.png', 1440, 900);
            }
        } else {
            console.log('  (no domain without an application: run bash scripts/seed-demo.sh)');
            missed.push(DOCS + 'admin-wizard-*.png', CATALOGUE + '3.png');
        }

        // ==========================================
        // 4. THE ADVANCED CONSOLE
        // ==========================================
        console.log('\n[4/6] The Advanced console...');
        await admin.open(app + '&view=advanced&tab=overview');
        await capture(page, DOCS + 'admin-app-advanced-overview.png', 1440);
        if (await openTab(page, 'deployments')) {
            await captureWhen(page, '#runway [data-rw-console-tab="deployments"]', DOCS + 'admin-app-advanced-deployments.png', 1440);
        }
        // "?" of the header: How deployment works, high enough for its last part, "What moved".
        if (await click(page, '#runway [data-rw-action="help"]')) {
            await captureWhen(page, '[data-rw-drawer="task-help"] [data-rw-help="moved"]', DOCS + 'admin-app-help.png', 1440, 1080);
            await page.keyboard.press('Escape');
            await sleep(600);
        }
        // The Settings tab with an unsaved start command: the save bar with the effect of the change.
        await admin.open(app + '&view=advanced&tab=settings&section=commands');
        if (await typeInto(page, '#runway [data-rw-section="commands"] [name="startCmd"]', ' --port-from-env')) {
            await captureWhen(page, '#runway [data-rw-save-bar]', DOCS + 'admin-app-advanced-settings.png', 1440, 960, 'top');
            await click(page, '#runway [data-rw-save-bar] [data-rw-action="discard"]');
        } else {
            missed.push(DOCS + 'admin-app-advanced-settings.png');
        }

        // ==========================================
        // 5. TOOLCHAINS AND THE SERVER PAGE
        // ==========================================
        console.log('\n[5/6] Toolchains and Server...');
        await admin.open('toolchains?runtime=go');
        await capture(page, DOCS + 'admin-toolchains.png', 1440);
        await setDarkMode(page, true);
        await capture(page, DOCS + 'admin-toolchains-dark.png', 1440);
        await setDarkMode(page, false);
        await admin.open('toolchains?task=install&runtime=rust');
        await captureWhen(page, '[role="dialog"]', DOCS + 'admin-toolchains-install.png', 1440, 900);

        await admin.open('settings');
        await capture(page, DOCS + 'admin-server.png', 1440);
        await setDarkMode(page, true);
        await capture(page, DOCS + 'admin-server-dark.png', 1440);
        await setDarkMode(page, false);
        await admin.open('settings?card=limits');
        await captureWhen(page, '[data-rw-drawer="limits"]', DOCS + 'admin-server-limits.png', 1440, 900);
        // "Edit all policies on one page".
        await admin.open('settings?view=advanced', '#runway [data-rw-policies-inline]');
        await captureWhen(page, '#runway [data-rw-policies-inline]', DOCS + 'admin-server-policies.png', 1440, 900, '#runway [data-rw-policies-inline]');
        await admin.close();

        // ==========================================
        // 6. THE CUSTOMER
        // ==========================================
        let hasCust1 = false;
        try {
            loginUrl('cust1');
            hasCust1 = true;
        } catch {
            hasCust1 = false;
        }

        const permissionBefore = hasCust1 ? customerPermission() : null;
        if (hasCust1 && permissionBefore !== 'true') {
            console.log(`Granting the Runway permission of ${DOMAIN} for the customer views (was ${permissionBefore})...`);
            setCustomerPermission('true');
            restorePermission = permissionBefore;
        }
        if (hasCust1) {
            console.log('\n[6/6] The customer (cust1)...');
            const customer = await PanelTab.open(browser);
            const cpage = customer.page;
            cpage.on('dialog', dialog => dialog.accept().catch(() => null));
            await customer.login('cust1');

            await customer.open('overview');
            await capture(cpage, DOCS + 'customer-home.png', 1440);
            await customer.open(app + '&view=simple');
            await capture(cpage, DOCS + 'customer-app-simple.png', 1440);
            await customer.open(app + '&view=advanced&tab=overview');
            await capture(cpage, DOCS + 'customer-app-advanced.png', 1440);
            // The administrators' page, opened directly: "for server administrators" with the way back.
            await customer.open('settings', '#runway [data-rw-state="denied"]');
            await capture(cpage, DOCS + 'customer-denied.png', 1440, 900);
            await customer.close();
        } else {
            missed.push(DOCS + 'customer-*.png');
        }

        console.log(`\n${written} screenshots written below ${relative(ROOT, OUT_ROOT).replace(/\\/g, '/') || '.'}`);
        if (missed.length) {
            console.log('Not taken: ' + missed.join(', '));
            process.exitCode = 1;
        }
    } finally {
        await browser.close();
        if (restorePermission) {
            setCustomerPermission(restorePermission);
        }
    }
}

main().catch(err => {
    console.error('Screenshot capture failed:', err);
    process.exit(1);
});
