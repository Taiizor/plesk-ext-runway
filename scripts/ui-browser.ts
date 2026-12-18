// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The browser side of the UI smoke test and the screenshot script: Chrome through puppeteer-core,
 * logged in to the local Plesk test container, with every request watched at the network layer
 * (Chrome DevTools Protocol, Fetch domain):
 *
 * - Requests to any host other than the test panel are aborted: the panel page itself asks
 *   outside services, and nothing of a test run may leave the machine.
 * - Writes to Runway's API are answered locally with an error and recorded, unless a session
 *   allows them: a smoke test reads, it does not change the server.
 * - Routes answer, delay or fail chosen API requests (`answer()`, `delay()`, `fail()`): the home
 *   with 500 domains, the loading and error states of a page.
 * - A panel language can be emulated (`locale`): the test container's license runs the panel in
 *   en-US only (`plesk bin admin --update -locale fi-FI` answers "unknown locale code"). The
 *   documents of Runway's pages are rewritten as the panel sends them for that language: the
 *   strings the panel hands to Runway become the extension's own strings of the language, the
 *   language and direction of the document are set, a right-to-left language gets the panel's
 *   RTL stylesheets (plesk-ui-library-rtl.css, main-rtl.css), and api/context reports the
 *   language, so dates and numbers follow it too. Nothing changes on the server.
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import puppeteer, { type Browser, type CDPSession, type HTTPRequest, type Page } from 'puppeteer-core';
import { stripTabs, type Strings } from './ui-checks';

export const CONTAINER = process.env.CONTAINER || 'runway-plesk';
export const PANEL_PORT = process.env.PANEL_PORT || '18880';
export const BASE_URL = 'http://localhost:' + PANEL_PORT;
export const APP_URL = BASE_URL + '/modules/runway/index.php';
const PANEL_HOST = 'localhost:' + PANEL_PORT;

export const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));

const CHROME_PATHS = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
].filter(Boolean) as string[];

export const launch = async (): Promise<Browser> => {
    const executablePath = CHROME_PATHS.find(path => existsSync(path));
    if (!executablePath) {
        throw new Error('Chrome or Chromium was not found: set PUPPETEER_EXECUTABLE_PATH.');
    }
    return puppeteer.launch({
        executablePath,
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--lang=en-US'],
    });
};

/** A one-time login link of the administrator, or of a customer (`user`). */
export const loginUrl = (user = 'admin'): string => {
    const args = ['exec', CONTAINER, 'plesk', 'bin', 'admin', '--get-login-link'];
    if (user !== 'admin') {
        args.push('-user', user);
    }
    args.push('-relative-url');
    return BASE_URL + execFileSync('docker', args, { encoding: 'utf-8' }).trim();
};

/** `plesk bin ...` inside the container. */
export const plesk = (...args: string[]): string => execFileSync('docker', ['exec', CONTAINER, 'plesk', 'bin', ...args], { encoding: 'utf-8' });

export type Emulation = { code: string; dir: 'ltr' | 'rtl'; strings: Strings };

/** An answer of a route: JSON (status 200 unless given), a failure status, or a network error. */
export type Route = {
    /** Matched against the API path with its query ("overview", "app/status?site_id=1"). */
    match: RegExp;
    delayMs?: number;
    fail?: number | 'network';
    json?: unknown;
    /** Only for the next matching request. */
    once?: boolean;
};

const json = (body: unknown) => JSON.stringify(body);

/**
 * Rewrites the document of a Runway page as the panel sends it for another language: the strings
 * of main.default() (Runway's own boot call, not the panel's), <html lang dir> and, right to
 * left, the panel's RTL stylesheets.
 */
export const rewriteDocument = (html: string, emulation: Emulation): string => {
    let out = html;
    const marker = out.indexOf('main.default({"moduleId"');
    if (marker !== -1) {
        const open = marker + 'main.default('.length;
        let depth = 0;
        let inString = false;
        let escaped = false;
        let end = -1;
        for (let index = open; index < out.length; index++) {
            const char = out[index];
            if (inString) {
                if (escaped) {
                    escaped = false;
                } else if (char === '\\') {
                    escaped = true;
                } else if (char === '"') {
                    inString = false;
                }
                continue;
            }
            if (char === '"') {
                inString = true;
            } else if (char === '{') {
                depth++;
            } else if (char === '}') {
                depth--;
                if (depth === 0) {
                    end = index + 1;
                    break;
                }
            }
        }
        if (end !== -1) {
            const params = JSON.parse(out.slice(open, end));
            params.locale = emulation.strings;
            const body = JSON.stringify(params).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
            out = out.slice(0, open) + body + out.slice(end);
        }
    }
    out = out.replace(/<html lang="[^"]*" dir="[^"]*"/, '<html lang="' + emulation.code.split('-')[0] + '" dir="' + emulation.dir + '"');
    if (emulation.dir === 'rtl') {
        out = out.replace('/ui-library/plesk-ui-library.css', '/ui-library/plesk-ui-library-rtl.css').replace('/cp/theme/css/main.css', '/cp/theme/css/main-rtl.css');
    }
    return out;
};

/**
 * One browser tab on the test panel with the guard of this file. `errors` collects console and
 * page errors of the panel's own origin (a request to another host that the guard aborted is none,
 * nor the panel's notification socket, which cannot connect while requests are intercepted, nor
 * a request a route failed on purpose).
 */
/**
 * The requests of the API that read although they are POSTs: the preflight checks that the console's Deployments tab
 * runs when it shows (WP5.3), a deployment record's stored log, the output of a scheduled task. They change nothing, so
 * they pass and are not writes.
 */
const READING_POSTS: Record<string, string[]> = { 'app/operations': ['status', 'diagnostics', 'history'], 'app/schedules': ['output'] };
export const readingPost = (endpoint: string, body: string): boolean => {
    const actions = READING_POSTS[endpoint];
    if (!actions) {
        return false;
    }
    try {
        const parsed = JSON.parse(body || 'null');
        return Boolean(parsed) && actions.includes(String(parsed.action));
    } catch (_error) {
        return false;
    }
};

export class PanelTab {
    readonly page: Page;
    readonly errors: string[] = [];
    readonly writes: { endpoint: string; method: string; body: string }[] = [];
    readonly blockedHosts = new Set<string>();
    routes: Route[] = [];
    allowWrites = false;
    private failedUrls: string[] = [];
    private client: CDPSession | null = null;

    constructor(page: Page, readonly emulation: Emulation | null) {
        this.page = page;
    }

    static async open(browser: Browser, emulation: Emulation | null = null): Promise<PanelTab> {
        const tab = new PanelTab(await browser.newPage(), emulation);
        await tab.start();
        return tab;
    }

    /** Answers the matching API requests with `body` until clear(). */
    answer(match: RegExp, body: unknown) {
        this.routes.push({ match, json: body });
    }

    delay(match: RegExp, delayMs: number, once = false) {
        this.routes.push({ match, delayMs, once });
    }

    fail(match: RegExp, fail: number | 'network' = 500, once = false) {
        this.routes.push({ match, fail, once });
    }

    clear() {
        this.routes = [];
    }

    private async start() {
        const client = await this.page.createCDPSession();
        this.client = client;
        const patterns: { urlPattern: string; requestStage: 'Request' | 'Response'; resourceType?: string }[] = [{ urlPattern: '*', requestStage: 'Request' }];
        if (this.emulation) {
            patterns.push(
                { urlPattern: APP_URL + '/*', resourceType: 'Document', requestStage: 'Response' },
                { urlPattern: APP_URL + '/api/context*', requestStage: 'Response' },
            );
        }
        await client.send('Fetch.enable', { patterns: patterns as never });
        // Plesk's feedback survey never covers a page of this tab (setAsideSurvey()).
        await this.page.evaluateOnNewDocument(SURVEY_GUARD);
        client.on('Fetch.requestPaused', event => {
            this.paused(event).catch(() => {
                client.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'Failed' }).catch(() => null);
            });
        });
        this.page.on('console', message => {
            if (message.type() !== 'error') {
                return;
            }
            const url = (message.location() && message.location().url) || '';
            let foreign = false;
            try {
                foreign = Boolean(url) && new URL(url).host !== PANEL_HOST;
            } catch {
                foreign = false;
            }
            const socket = /WebSocket connection to 'ws:\/\/localhost:\d+\/ws' failed/.test(message.text());
            const planned = url !== '' && this.failedUrls.includes(url);
            if (!foreign && !socket && !planned) {
                this.errors.push(message.text() + (url ? ' [' + url + ']' : ''));
            }
        });
        this.page.on('pageerror', error => this.errors.push('page error: ' + String(error)));
        this.page.on('request', request => {
            // A new document: what the old one asked for no longer counts.
            if (request.isNavigationRequest() && request.frame() === this.page.mainFrame()) {
                this.inflight.clear();
            }
            this.inflight.set(request, Date.now());
        });
        this.page.on('requestfinished', request => this.inflight.delete(request));
        this.page.on('requestfailed', request => this.inflight.delete(request));
    }

    private fulfil(requestId: string, status: number, contentType: string, body: string, headers: { name: string; value: string }[] = []) {
        return this.client!.send('Fetch.fulfillRequest', {
            requestId,
            responseCode: status,
            responseHeaders: [
                ...headers.filter(header => !/^(content-length|content-encoding|transfer-encoding|content-type)$/i.test(header.name)),
                { name: 'Content-Type', value: contentType },
            ],
            body: Buffer.from(body, 'utf8').toString('base64'),
        });
    }

    private async paused(event: any) {
        const client = this.client!;
        const id = event.requestId;
        const url: string = event.request.url;
        if (event.responseStatusCode !== undefined || event.responseErrorReason) {
            // The response stage: only for an emulated language.
            if (event.responseErrorReason || event.responseStatusCode >= 300 || !this.emulation) {
                await client.send('Fetch.continueRequest', { requestId: id });
                return;
            }
            const response: any = await client.send('Fetch.getResponseBody', { requestId: id });
            const text = response.base64Encoded ? Buffer.from(response.body, 'base64').toString('utf8') : response.body;
            if (/\/api\/context/.test(url)) {
                let body: any = null;
                try {
                    body = JSON.parse(text);
                } catch {
                    body = null;
                }
                if (body && body.data) {
                    body.data.locale = this.emulation.code;
                }
                await this.fulfil(id, event.responseStatusCode, 'application/json', body ? json(body) : text, event.responseHeaders || []);
            } else {
                await this.fulfil(id, event.responseStatusCode, 'text/html; charset=utf-8', rewriteDocument(text, this.emulation), event.responseHeaders || []);
            }
            return;
        }
        if (/^(data|blob|about|chrome-extension):/.test(url)) {
            await client.send('Fetch.continueRequest', { requestId: id });
            return;
        }
        const host = new URL(url).host;
        if (host !== PANEL_HOST) {
            this.blockedHosts.add(host);
            await client.send('Fetch.failRequest', { requestId: id, errorReason: 'BlockedByClient' });
            return;
        }
        const api = /\/modules\/runway\/index\.php\/api\/(.*)$/.exec(url);
        if (api) {
            const endpoint = api[1];
            const method: string = event.request.method;
            const route = this.routes.find(item => item.match.test(endpoint));
            if (route) {
                if (route.once) {
                    this.routes = this.routes.filter(item => item !== route);
                }
                if (route.delayMs) {
                    await sleep(route.delayMs);
                }
                if (route.fail === 'network') {
                    this.failedUrls.push(url);
                    await client.send('Fetch.failRequest', { requestId: id, errorReason: 'ConnectionRefused' });
                    return;
                }
                if (typeof route.fail === 'number') {
                    this.failedUrls.push(url);
                    await this.fulfil(id, route.fail, 'text/html; charset=utf-8', '<html><body>Internal Server Error</body></html>');
                    return;
                }
                if (route.json !== undefined) {
                    await this.fulfil(id, 200, 'application/json', json(route.json));
                    return;
                }
            }
            if (method !== 'GET' && !this.allowWrites && !readingPost(endpoint, event.request.postData || '')) {
                this.writes.push({ endpoint, method, body: event.request.postData || '' });
                await this.fulfil(id, 200, 'application/json', json({ status: 'error', errors: ['Refused by the UI smoke test: it does not write.'] }));
                return;
            }
        }
        await client.send('Fetch.continueRequest', { requestId: id });
    }

    async login(user = 'admin') {
        await this.page.goto(loginUrl(user), { waitUntil: 'networkidle2', timeout: 90000 });
    }

    /** Opens a Runway route ("overview", "domain?site_id=1") and waits until the page is ready. */
    async open(path: string, ready = '#runway [data-rw-page]') {
        await this.page.goto(APP_URL + '/' + path, { waitUntil: 'networkidle2', timeout: 90000 });
        await this.page.waitForSelector(ready, { timeout: 30000 });
        await this.settle();
        await setAsidePanelDialog(this.page);
    }

    /** Waits until no part of the page is loading and the requests have settled. */
    async settle(extra = 400) {
        await this.page.waitForFunction(() => !document.querySelector('#runway [aria-busy="true"]'), { timeout: 30000 }).catch(() => null);
        // Puppeteer's own idle wait counts a request that the page gave up while the interception
        // held it (a poll aborted when its tab closed, a request of the previous document): no event
        // ends it. This one counts the current document's requests of the last ten seconds.
        const until = Date.now() + 15000;
        const busy = () => Array.from(this.inflight.values()).some(started => Date.now() - started < 10000);
        let quietSince = busy() ? 0 : Date.now();
        while (Date.now() < until) {
            if (busy()) {
                quietSince = 0;
            } else if (!quietSince) {
                quietSince = Date.now();
            } else if (Date.now() - quietSince >= 300) {
                break;
            }
            await sleep(50);
        }
        if (Date.now() >= until) {
            console.log('      (the network did not go idle within 15 s: ' + Array.from(this.inflight.keys(), request => request.url()).slice(0, 5).join(', ') + ')');
        }
        await sleep(extra);
    }

    /** Requests of the current document that have started and not ended, with their start time. */
    readonly inflight = new Map<HTTPRequest, number>();

    async close() {
        await this.page.close().catch(() => null);
    }
}

/** Light ("contrast", the panel's default) or dark, in this tab only (the account's choice is not touched). */
export const setTheme = async (page: Page, dark: boolean) => {
    await page.evaluate(enable => {
        const html = document.documentElement;
        if (!html.hasAttribute('data-theme-light')) {
            html.setAttribute('data-theme-light', html.getAttribute('data-theme') || 'contrast');
        }
        html.setAttribute('data-theme', enable ? 'dark' : (html.getAttribute('data-theme-light') || 'contrast'));
    }, dark);
    await sleep(300);
};

/** Hides the panel's trial and cookie banners for a screenshot. */
export const hideNoise = (page: Page) => page.evaluate(() => {
    const id = 'rw-shot-noise';
    let style = document.getElementById(id);
    if (!style) {
        style = document.createElement('style');
        style.id = id;
        document.head.appendChild(style);
    }
    style.textContent = '.pul-layout__header-addon,.license-status,[data-type="license-status"],.license-status-alert,[class*="trial-banner"],.cookie-policy-info,[class*="cookie-policy"],.cookie-banner{display:none !important;}';
});

/**
 * Plesk's own feedback survey ("Tell us what you think about Plesk", the panel's app/rating and
 * app/aha popups and the thanks after them) can open over any page of the administrator, also a while
 * after the page loaded, and cover a screenshot or a check. It is never answered: Cancel, Escape or
 * the close button would post a vote or a postponement to the panel (/admin/rating/...). In the tab
 * only, the popup, the panel's screen disabler under it and the page's `modal-open` class are set
 * aside, and a focus inside it is released. By the popups' ids, so in every language of the panel.
 */
export const PANEL_SURVEYS = ['rating-dialog', 'aha-dialog', 'thank-dialog'];

/** The browser side of setAsideSurvey(): true when a survey was showing. Self-contained (it runs in the page). */
export const setAsideSurveyInPage = (ids: string[]): boolean => {
    let found = false;
    ids.forEach(id => {
        const box = document.getElementById(id);
        if (!box || box.style.display === 'none' || box.getBoundingClientRect().width < 1) {
            return;
        }
        if (document.activeElement && box.contains(document.activeElement)) {
            (document.activeElement as HTMLElement).blur();
        }
        box.style.display = 'none';
        found = true;
    });
    if (found) {
        const disabler = document.getElementById('screenDisabler');
        if (disabler) {
            disabler.style.display = 'none';
        }
        document.documentElement.classList.remove('modal-open');
    }
    return found;
};

/** Sets Plesk's feedback survey aside now (see PANEL_SURVEYS); false when none was showing. */
export const setAsideSurvey = (page: Page) => page.evaluate(setAsideSurveyInPage, PANEL_SURVEYS);

/**
 * The script every document of a PanelTab runs first: it sets a survey aside as soon as it shows (a
 * look every half second), so that one opening while a page is being checked or captured covers nothing.
 */
export const SURVEY_GUARD = `(() => { const ids = ${JSON.stringify(PANEL_SURVEYS)}; const aside = ${setAsideSurveyInPage.toString()}; setInterval(() => aside(ids), 500); })();`;

/**
 * A fresh trial container shows Plesk's own license agreement over every page: a modal that holds
 * the keyboard focus. Nothing is accepted or declined: in this tab only, the dialog and Plesk's
 * screen disabler under it leave the document (hidden, they still kept Tab from moving: seen with
 * the Chrome of Linux in CI), whatever else it lays over the page is hidden, and the focus is
 * released. The next page load brings the dialog back. Nothing happens without that dialog. Plesk's
 * feedback survey is set aside as well (setAsideSurvey()).
 */
export const setAsidePanelDialog = async (page: Page): Promise<boolean> => {
    const survey = await setAsideSurvey(page);
    const eula = await page.evaluate(() => {
        const box = document.getElementById('modalDialogBox');
        if (!box || !/EULA/.test(box.innerText || '')) {
            return false;
        }
        if (document.activeElement && box.contains(document.activeElement)) {
            (document.activeElement as HTMLElement).blur();
        }
        box.remove();
        document.getElementById('screenDisabler')?.remove();
        const runway = document.getElementById('runway');
        for (let round = 0; round < 6; round++) {
            const top = document.elementFromPoint(Math.round(window.innerWidth / 2), Math.round(window.innerHeight / 2)) as HTMLElement | null;
            if (!top || top === document.body || top === document.documentElement || (runway && (runway.contains(top) || top.contains(runway)))) {
                break;
            }
            top.style.display = 'none';
        }
        document.documentElement.classList.remove('modal-open');
        document.body.classList.remove('modal-open');
        document.body.style.overflow = '';
        return true;
    });
    return survey || eula;
};

/**
 * Selects a tab by its data-rw-tab id: in its strip, through the menu that stands in for the strip
 * of the console in a narrow window (WP5.1: its button is data-rw-action="tab-menu"), or through the
 * library's "more" item when the strip has no room for it. False when the page has no such tab.
 */
export const selectTab = async (page: Page, id: string): Promise<boolean> => {
    const selector = '#runway [role="tab"][data-rw-tab="' + id + '"]';
    const direct = await page.$(selector);
    if (direct && await direct.isVisible()) {
        await direct.click();
        await sleep(500);
        return true;
    }
    const menu = await page.$('#runway [data-rw-tab-menu] [data-rw-action="tab-menu"]');
    if (menu && await menu.isVisible()) {
        await menu.click();
        const entry = await page.waitForSelector('[data-rw-tab="' + id + '"]:not([role="tab"])', { visible: true, timeout: 3000 }).catch(() => null);
        if (!entry) {
            await page.keyboard.press('Escape');
            return false;
        }
        await entry.click();
        await sleep(500);
        return true;
    }
    const more = await page.$('#runway .pul-tabs__tab--more [role="tab"]');
    if (!more) {
        return false;
    }
    await more.click();
    const item = await page.waitForSelector('[data-rw-tab="' + id + '"]:not([role="tab"])', { timeout: 3000 }).catch(() => null);
    if (!item) {
        await page.keyboard.press('Escape');
        return false;
    }
    await item.click();
    await sleep(500);
    return true;
};

/**
 * The data-rw-tab ids that the "more" items of the visible tab strips list, and the menu of the
 * console in a narrow window: each is opened, its menu read (the visible entries) and closed
 * again. Empty when every tab fits its strip.
 */
export const moreTabIds = async (page: Page, scope = '#runway'): Promise<string[]> => {
    const ids: string[] = [];
    const openers = [...await page.$$(scope + ' .pul-tabs__tab--more [role="tab"]'), ...await page.$$(scope + ' [data-rw-tab-menu] [data-rw-action="tab-menu"]')];
    for (const more of openers) {
        if (!(await more.isVisible())) {
            continue;
        }
        await more.click();
        await page.waitForSelector('[data-rw-tab]:not([role="tab"])', { visible: true, timeout: 3000 }).catch(() => null);
        await sleep(150);
        const listed = await page.$$eval('[data-rw-tab]:not([role="tab"])', items => items.filter(item => {
            const rect = item.getBoundingClientRect();
            return rect.width >= 1 && rect.height >= 1 && getComputedStyle(item).visibility !== 'hidden';
        }).map(item => item.getAttribute('data-rw-tab') || ''));
        listed.forEach(id => {
            if (!ids.includes(id)) {
                ids.push(id);
            }
        });
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !Array.from(document.querySelectorAll('[data-rw-tab]:not([role="tab"])')).some(item => item.getBoundingClientRect().width >= 1), { timeout: 2000 }).catch(() => null);
        await sleep(100);
    }
    return ids;
};

/**
 * The data-rw-tab ids of a page's tab strips: those the strips show (visible, inside the window)
 * and those behind a "more" item, in this order.
 */
export const tabIds = async (page: Page, scope = '#runway'): Promise<string[]> => {
    const visible = await page.evaluate(stripTabs, scope);
    const hidden = await moreTabIds(page, scope);
    return [...visible, ...hidden.filter(id => !visible.includes(id))];
};
