// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Automated UI smoke check using puppeteer-core against a running Plesk container:
 * verifies rendering, tab navigation, zero console/page errors, theme switching,
 * and basic toolbar layout invariants across Overview, Toolchains, Settings, and Domain views.
 *
 * Usage:
 *   CONTAINER=runway-plesk PANEL_PORT=18880 SITE_ID=1 bun run test:ui
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

const CONTAINER = process.env.CONTAINER || 'runway-plesk';
const PANEL_PORT = process.env.PANEL_PORT || '18880';
const SITE_ID = process.env.SITE_ID || '1';
const BASE_URL = `http://localhost:${PANEL_PORT}`;

const CHROME_PATHS = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
].filter(Boolean) as string[];

const executablePath = CHROME_PATHS.find(p => existsSync(p));
if (!executablePath) {
    console.error('Chrome/Chromium executable not found. Set PUPPETEER_EXECUTABLE_PATH.');
    process.exit(1);
}

const getLoginUrl = (): string => {
    const rel = execFileSync('docker', ['exec', CONTAINER, 'plesk', 'bin', 'admin', '--get-login-link', '-relative-url'], {
        encoding: 'utf-8',
    }).trim();
    return `${BASE_URL}${rel}`;
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const clickTab = async (page: Page, label: string): Promise<boolean> => {
    const clicked = await page.evaluate((text) => {
        const tabs = Array.from(document.querySelectorAll('a[role="tab"], a.pul-tabs__link')) as HTMLElement[];
        const target = tabs.find(el => (el.innerText || '').trim().toLowerCase() === text.toLowerCase())
            || tabs.find(el => (el.innerText || '').toLowerCase().includes(text.toLowerCase()));
        if (!target) return false;
        target.click();
        return true;
    }, label);
    if (clicked) {
        await sleep(700);
    }
    return clicked;
};

const assertNoSelectOverlap = async (page: Page, contextName: string) => {
    const issues = await page.evaluate(() => {
        const problems: string[] = [];
        const selects = Array.from(document.querySelectorAll('.pul-select')) as HTMLElement[];
        for (const sel of selects) {
            const sr = sel.getBoundingClientRect();
            if (sr.width === 0 || sr.height === 0) continue;
            const parent = sel.parentElement;
            if (!parent) continue;
            const siblings = Array.from(parent.children).filter(c => c !== sel) as HTMLElement[];
            for (const sib of siblings) {
                const br = sib.getBoundingClientRect();
                if (br.width === 0 || br.height === 0) continue;
                const sameRow = sr.top < br.bottom - 2 && sr.bottom > br.top + 2;
                const overlapsX = sr.left < br.right - 1 && sr.right > br.left + 1;
                if (sameRow && overlapsX) {
                    problems.push(`Select overlaps sibling (${sib.tagName}.${sib.className}): ${Math.round(sr.right)} vs ${Math.round(br.left)}`);
                }
            }
        }
        const checkboxes = Array.from(document.querySelectorAll('.pul-checkbox')) as HTMLElement[];
        for (const box of checkboxes) {
            const br = box.getBoundingClientRect();
            if (br.width === 0 || br.height === 0) continue;
            const next = box.nextElementSibling as HTMLElement | null;
            if (next && next.classList.contains('pul-checkbox')) {
                const nr = next.getBoundingClientRect();
                const sameRow = br.top < nr.bottom - 2 && br.bottom > nr.top + 2;
                if (sameRow && nr.left - br.right < 8) {
                    problems.push(`Checkboxes too close (${Math.round(nr.left - br.right)}px gap)`);
                }
            }
        }
        return problems;
    });
    if (issues.length > 0) {
        throw new Error(`${contextName}: UI layout issue detected -> ${issues.join('; ')}`);
    }
};

async function verifyRoutes(page: Page, themeLabel: string) {
    await page.goto(`${BASE_URL}/modules/runway/index.php/overview`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#runway .pul-list', { timeout: 15000 });
    await sleep(500);
    await assertNoSelectOverlap(page, `${themeLabel} Overview`);

    await page.goto(`${BASE_URL}/modules/runway/index.php/toolchains`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#runway', { timeout: 15000 });
    await sleep(500);

    await page.goto(`${BASE_URL}/modules/runway/index.php/settings`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#runway .pul-tabs__link', { timeout: 15000 });
    for (const tab of ['Operations defaults', 'Zero-downtime deployments', 'Application ports']) {
        await clickTab(page, tab);
        await assertNoSelectOverlap(page, `${themeLabel} Settings/${tab}`);
    }

    await page.goto(`${BASE_URL}/modules/runway/index.php/domain?site_id=${encodeURIComponent(SITE_ID)}`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#runway .pul-tabs__link', { timeout: 15000 });
    for (const tab of ['Status', 'Settings', 'Project', 'Optional operations', 'Logs']) {
        const ok = await clickTab(page, tab);
        if (!ok) throw new Error(`${themeLabel}: Missing domain tab "${tab}"`);
        await assertNoSelectOverlap(page, `${themeLabel} Domain/${tab}`);
    }
}

async function main() {
    const browser: Browser = await puppeteer.launch({
        executablePath,
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
        page.on('console', msg => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text());
            }
        });
        page.on('pageerror', err => {
            pageErrors.push(String(err));
        });

        await page.goto(getLoginUrl(), { waitUntil: 'networkidle2' });
        await verifyRoutes(page, 'Default theme');

        // Toggle theme switcher if present and re-verify
        const toggled = await page.evaluate(() => {
            const btn = document.querySelector('button[aria-label*="theme" i], .theme-switcher') as HTMLElement | null;
            if (!btn) return false;
            btn.click();
            return true;
        });
        if (toggled) {
            await sleep(500);
            await verifyRoutes(page, 'Alternate theme');
        }

        if (consoleErrors.length > 0 || pageErrors.length > 0) {
            throw new Error(`Console errors (${consoleErrors.length}): ${consoleErrors.join(' | ')}; Page errors (${pageErrors.length}): ${pageErrors.join(' | ')}`);
        }
        console.log('UI smoke checks passed with 0 console/page errors and 0 layout overlaps.');
    } finally {
        await browser.close();
    }
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
