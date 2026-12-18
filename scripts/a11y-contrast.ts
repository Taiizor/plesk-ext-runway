// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Contrast gate of bun run test:a11y (docs/UI-REDESIGN.md sections 9.1, 11.1 and 11.3): Runway's
 * pages, a card drawer, a task drawer with its charts and the wizard, as the administrator and as
 * the customer, each in the panel's light theme (data-theme="contrast"), the library's base light
 * theme and the dark theme (Plesk's filter over the page). Every visible text of Runway has to
 * reach 4.5:1 (3:1 from 24 px, or 18.66 px bold) on the background it really stands on, and
 * Runway's own graphics (the icons of its marks, its chart lines, its focus colour) 3:1. Texts and
 * icons whose colour is the library's own (a pul- component) are reported, not failed: section
 * 11.1 lists them as limits that Runway does not control; with A11Y_STRICT=1 they fail too.
 *
 * Read only: every request to another host is aborted and every write to the API refused
 * (scripts/ui-browser.ts). It needs an application (SITE_ID, default 1) with two metric samples (it
 * waits up to A11Y_SAMPLE_WAIT seconds, 180 by default, for the collector's minute) and, for the
 * wizard, a domain without one (FRESH_SITE_ID, else the first such domain of api/overview, else
 * /add). The customer's views: A11Y_CUSTOMER (auto, required or skip; scripts/a11y-gates.ts).
 *
 * Usage (from WSL with the Chrome of Windows: bun.exe scripts/a11y-contrast.ts):
 *   bun run test:a11y
 *   A11Y_REPORT=.cache/a11y bun scripts/a11y-contrast.ts      also writes every measured row as JSON
 *   CONTAINER=runway-plesk PANEL_PORT=18880 SITE_ID=1 CUSTOMER=cust1 bun scripts/a11y-contrast.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { collectContrast, contrastFailures, contrastKit, MARKS, type ContrastRow } from './a11y-checks';
import { customerPlan, SAMPLES_NEEDED, waitForSamples, warn } from './a11y-gates';
import { hideNoise, launch, PanelTab, plesk, sleep } from './ui-browser';
import { ROOT } from './ui-checks';

const SITE_ID = process.env.SITE_ID || '1';
const CUSTOMER = process.env.CUSTOMER || 'cust1';
const STRICT = process.env.A11Y_STRICT === '1';
const REPORT = process.env.A11Y_REPORT ? resolve(ROOT, process.env.A11Y_REPORT) : '';
const SAMPLE_WAIT = Number(process.env.A11Y_SAMPLE_WAIT || 180) * 1000;
const THEMES = ['contrast', 'base', 'dark'] as const;
type Theme = typeof THEMES[number];

type View = { id: string; path: string; ready?: string; prepare?: (tab: PanelTab) => Promise<void> };

const failures: string[] = [];
const notes: string[] = [];
const unmeasured: string[] = [];
let checks = 0;
const check = (name: string, ok: boolean, detail = '') => {
    checks++;
    if (!ok) {
        failures.push(name + (detail ? ': ' + detail : ''));
        console.log('FAIL  ' + name + (detail ? '  ' + detail : ''));
    }
};

/** The panel's light theme, the library's base theme (no data-theme) or the dark theme, in this tab only. */
const setTheme = async (tab: PanelTab, theme: Theme) => {
    await tab.page.evaluate(mode => {
        const html = document.documentElement;
        if (!html.hasAttribute('data-rw-theme-light')) {
            html.setAttribute('data-rw-theme-light', html.getAttribute('data-theme') || 'contrast');
        }
        if (mode === 'base') {
            html.removeAttribute('data-theme');
        } else {
            html.setAttribute('data-theme', mode === 'dark' ? 'dark' : (html.getAttribute('data-rw-theme-light') || 'contrast'));
        }
    }, theme);
    await sleep(250);
};

const measure = async (tab: PanelTab): Promise<{ unknown: string[]; rows: ContrastRow[] }> => tab.page.evaluate('(' + collectContrast.toString() + ')(' + contrastKit.toString() + ', ' + JSON.stringify(MARKS) + ')') as never;

/** The application and the domain without one, read from api/overview in the page (the session's own request). */
const sites = async (tab: PanelTab) => tab.page.evaluate(async () => {
    const answer = await fetch('/modules/runway/index.php/api/overview', { credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } }).then(res => res.json()).catch(() => null);
    const apps: { domainId: number; configured: boolean }[] = (answer && answer.data && answer.data.apps) || [];
    const fresh = apps.find(app => !app.configured);
    return { fresh: fresh ? String(fresh.domainId) : '' };
});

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

const showCharts = async (tab: PanelTab) => {
    const button = await tab.page.waitForSelector('#runway [data-rw-action="show-charts"]', { timeout: 15000 }).catch(() => null);
    if (button) {
        await button.click();
        await tab.page.waitForSelector('#runway [data-rw-chart]', { timeout: 15000 }).catch(() => null);
        await sleep(400);
    }
};

const run = async (tab: PanelTab, role: string, view: View) => {
    await tab.open(view.path, view.ready || '#runway [data-rw-page]');
    await hideNoise(tab.page);
    if (view.prepare) {
        await view.prepare(tab);
    }
    await tab.page.mouse.move(2, 2);
    for (const theme of THEMES) {
        await setTheme(tab, theme);
        const result = await measure(tab);
        const label = role + ' ' + view.id + ' (' + theme + ')';
        const own = contrastFailures(result.rows, false);
        const library = contrastFailures(result.rows, true).filter(row => row.owner === 'library');
        check(label + ': measured something', result.rows.length > 10, String(result.rows.length) + ' rows');
        check(label + ': no unknown filter', result.unknown.length === 0, result.unknown.join(', '));
        own.forEach(row => check(label + ': ' + row.kind + ' "' + row.text + '" ' + row.ratio + ':1 < ' + row.need + ':1', false, row.fg + ' on ' + row.bg + ' at ' + row.where));
        if (library.length) {
            const text = library.slice(0, 6).map(row => '"' + row.text + '" ' + row.ratio + ':1 (' + row.fg + ' on ' + row.bg + ', ' + row.where.split(' > ').pop() + ')').join('; ');
            if (STRICT) {
                check(label + ': library colours', false, text);
            } else {
                notes.push(label + ': ' + library.length + ' text(s) in the library\'s own colours below the threshold: ' + text);
            }
        }
        if (REPORT) {
            writeFileSync(join(REPORT, (role + '-' + view.id + '-' + theme).replace(/[^a-z0-9-]+/gi, '_') + '.json'), JSON.stringify(result, null, 1));
        }
        console.log('      ' + label + ': ' + result.rows.length + ' rows, ' + own.length + ' below (Runway), ' + library.length + ' below (library)');
    }
    await setTheme(tab, 'contrast');
};

async function main() {
    if (REPORT) {
        mkdirSync(REPORT, { recursive: true });
    }
    const started = Date.now();
    const browser = await launch();
    try {
        const admin = await PanelTab.open(browser);
        try {
            await admin.login('admin');
            await admin.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
            await admin.open('overview');
            // The charts of "Resource usage" and of the console need samples: a fresh application has none for a minute.
            const samples = await waitForSamples(metrics(admin), { ms: SAMPLE_WAIT });
            check('the application has ' + SAMPLES_NEEDED + ' metric samples for its charts', samples >= SAMPLES_NEEDED, samples + ' after up to ' + SAMPLE_WAIT / 1000 + ' s');
            const fresh = process.env.FRESH_SITE_ID || (await sites(admin)).fresh;
            const app = 'domain?site_id=' + encodeURIComponent(SITE_ID);
            const views: View[] = [
                { id: 'home', path: 'overview' },
                { id: 'simple', path: app + '&view=simple' },
                { id: 'card-health', path: app + '&view=simple&card=health', ready: '[data-rw-drawer="health"]' },
                { id: 'task-usage', path: app + '&view=simple&task=usage', ready: '[data-rw-drawer="task-usage"] [data-rw-chart]' },
                { id: 'console-overview', path: app + '&view=advanced', prepare: showCharts },
                { id: 'console-deployments', path: app + '&view=advanced&tab=deployments' },
                { id: 'console-logs', path: app + '&view=advanced&tab=logs' },
                { id: 'console-settings', path: app + '&view=advanced&tab=settings' },
                { id: 'wizard', path: fresh ? 'add?site_id=' + encodeURIComponent(fresh) : 'add', ready: '#runway [data-rw-wizard]' },
                { id: 'toolchains', path: 'toolchains' },
                { id: 'server', path: 'settings' },
            ];
            if (!fresh) {
                notes.push('no domain without an application: the wizard was measured on its Domain step (/add)');
            }
            console.log('== administrator (' + views.length + ' views x ' + THEMES.length + ' themes)');
            for (const view of views) {
                try {
                    await run(admin, 'admin', view);
                } catch (error) {
                    check('admin ' + view.id + ': opened', false, String(error).slice(0, 300));
                }
            }
            // Self-test: a text of Runway's planted at about 2:1 is found, in the light and in the dark theme.
            await admin.open('overview');
            for (const theme of ['contrast', 'dark'] as Theme[]) {
                await setTheme(admin, theme);
                await admin.page.evaluate(() => {
                    const span = document.createElement('span');
                    span.className = 'rw-a11y-planted';
                    span.textContent = 'Planted text';
                    span.setAttribute('style', 'color: #b9b9b9');
                    document.querySelector('#runway [data-rw-page]')?.appendChild(span);
                });
                const planted = contrastFailures((await measure(admin)).rows).filter(row => row.text === 'Planted text');
                check('self-test (' + theme + '): a planted text below 4.5:1 is found', planted.length === 1, String(planted.length));
                await admin.page.evaluate(() => document.querySelector('.rw-a11y-planted')?.remove());
            }
            await setTheme(admin, 'contrast');
            check('admin: nothing written', admin.writes.length === 0, JSON.stringify(admin.writes.slice(0, 3)));
            check('admin: no console error', admin.errors.length === 0, admin.errors.slice(0, 3).join(' | '));
        } finally {
            await admin.close();
        }
        const plan = customerPlan(process.env.A11Y_CUSTOMER, accountExists(CUSTOMER));
        if (plan === 'fail') {
            check('customer ' + CUSTOMER + ': the account exists (A11Y_CUSTOMER=required)', false);
        } else if (plan === 'warn') {
            unmeasured.push('the customer\'s views');
            warn('the customer ' + CUSTOMER + ' does not exist on this panel (a license without customer accounts?): the customer views were not measured');
        } else if (plan === 'skip') {
            unmeasured.push('the customer\'s views (A11Y_CUSTOMER=skip)');
        }
        const customer = await PanelTab.open(browser);
        try {
            let loggedIn = plan === 'measure';
            if (loggedIn) {
                try {
                    await customer.login(CUSTOMER);
                } catch (error) {
                    loggedIn = false;
                    check('customer ' + CUSTOMER + ': logs in', false, String(error).slice(0, 200));
                }
            }
            if (loggedIn) {
                await customer.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
                const app = 'domain?site_id=' + encodeURIComponent(SITE_ID);
                console.log('== customer');
                for (const view of [{ id: 'home', path: 'overview' }, { id: 'simple', path: app + '&view=simple' }, { id: 'console-overview', path: app + '&view=advanced', prepare: showCharts }] as View[]) {
                    try {
                        await run(customer, 'customer', view);
                    } catch (error) {
                        check('customer ' + view.id + ': opened', false, String(error).slice(0, 300));
                    }
                }
                check('customer: nothing written', customer.writes.length === 0, JSON.stringify(customer.writes.slice(0, 3)));
                check('customer: no console error', customer.errors.length === 0, customer.errors.slice(0, 3).join(' | '));
            }
        } finally {
            await customer.close();
        }
    } finally {
        await browser.close();
    }
    notes.forEach(text => console.log('note  ' + text));
    console.log((failures.length ? 'FAILED' : 'OK') + ': ' + (checks - failures.length) + ' of ' + checks + ' contrast checks passed in ' + Math.round((Date.now() - started) / 1000) + ' s'
        + (unmeasured.length ? ' (not measured: ' + unmeasured.join(', ') + ')' : ''));
    process.exit(failures.length ? 1 : 0);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
