// Copyright 2026 Taiizor. Licensed under the MIT License.

import { YAML } from 'bun';
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';
import { contrastFailures, contrastKit, MARKS } from '../../scripts/a11y-checks';
import { customerPlan, GATES, runGates, sampleCount, waitForSamples, warn } from '../../scripts/a11y-gates';
import { SERIES_COLORS } from '../../src/frontend/lib/chartColors';

// The accessibility gates of WP6.1 (docs/UI-REDESIGN.md sections 9.1, 9.2 and 11.1): the colour kit
// and the rules of the gates, what the dark theme does to Runway's marks (the real stylesheet and
// the real library icons, measured by jsdom's cascade), the room of the action bar, and how
// bun run test:a11y runs its two gates.
const library = await loadLibrary();
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ Icon: library.Icon }));
const { default: ActionBar, padEnd, scrollerOf } = await import('../../src/frontend/ui/ActionBar');
const { default: Stepper } = await import('../../src/frontend/ui/Stepper');
const { default: SectionNav } = await import('../../src/frontend/ui/SectionNav');
const { default: Checklist } = await import('../../src/frontend/ui/Checklist');
const { default: PendingBanner } = await import('../../src/frontend/ui/PendingBanner');
const { css } = await import('../../src/frontend/ui/styles');

const ROOT = join(import.meta.dir, '..', '..');
const read = path => readFileSync(join(ROOT, path), 'utf8');

/**
 * A stand-in of Plesk's dark theme for library icons: a half-transparent white on every icon
 * without an intent, with the weight of one attribute, and after Runway's stylesheet (so that a
 * selector of the same weight would lose by its place, as it may in the panel).
 */
const PLESK_DARK_ICONS = '[data-theme="dark"] :where(.pul-icon:not(.pul-icon--intent)) { color: rgba(255, 255, 255, 0.6); }';
const GREY = 'rgba(255, 255, 255, 0.6)';

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
let page;
let root;
beforeEach(() => {
    page = openPage('<div id="scroller"><div id="root"></div></div>');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});
afterEach(async () => {
    await act(async () => root.unmount());
    page.close();
    globalThis.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
});

const addStyle = (text, id = '') => {
    const style = document.createElement('style');
    style.textContent = text;
    if (id) {
        style.id = id;
    }
    document.head.appendChild(style);
    return style;
};
const render = async element => {
    await act(async () => root.render(element));
    return document.getElementById('root');
};
const colorOf = node => window.getComputedStyle(node).color;
/** The colour a token resolves to here (a probe with the token as its colour). */
const tokenColor = (name, inside = document.getElementById('root')) => {
    const probe = document.createElement('span');
    probe.setAttribute('style', 'color: var(' + name + ')');
    inside.appendChild(probe);
    const color = colorOf(probe);
    probe.remove();
    return color;
};

test('the colour kit measures as WCAG 2 and paints Plesk\'s dark theme like the browser', () => {
    const kit = contrastKit();
    expect(kit.parse('rgb(32, 32, 32)')).toEqual({ r: 32, g: 32, b: 32, a: 1 });
    expect(kit.parse('rgba(255, 255, 255, 0.5)')).toEqual({ r: 255, g: 255, b: 255, a: 0.5 });
    expect(kit.parse('color(srgb 1 0 0 / 0.5)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(kit.parse('transparent')).toBeNull();
    const white = { r: 255, g: 255, b: 255, a: 1 };
    const black = { r: 0, g: 0, b: 0, a: 1 };
    expect(kit.ratio(black, white)).toBeCloseTo(21, 5);
    expect(kit.ratio(kit.parse('rgb(115, 115, 115)'), white)).toBeCloseTo(4.74, 2);
    // Half-transparent white over white is white; over black a mid grey.
    expect(kit.hex(kit.over({ ...white, a: 0.5 }, black))).toBe('#808080');
    // The dark theme: white becomes the panel's dark grey, and a series colour stays 3:1 apart from it.
    const filter = 'invert(0.9) hue-rotate(180deg)';
    const unknown = [];
    // hue-rotate() of the filter spec shifts a grey by a rounding step: #1a1a19, as the screenshots of the panel measure it.
    expect(kit.hex(kit.applyFilter(white, filter, unknown))).toBe('#1a1a19');
    expect(unknown).toEqual([]);
    kit.applyFilter(white, 'sepia(1)', unknown);
    expect(unknown).toEqual(['sepia']);
    const cpu = kit.parse('rgb(' + [1, 3, 5].map(i => parseInt(SERIES_COLORS.cpu.slice(i, i + 2), 16)).join(', ') + ')');
    expect(kit.ratio(kit.applyFilter(cpu, filter), kit.applyFilter(white, filter))).toBeGreaterThanOrEqual(3);
});

test('a row fails below its threshold unless it is skipped or the library\'s', () => {
    const row = (extra) => ({ kind: 'text', owner: 'runway', text: 'x', where: '', fg: '', bg: '', ratio: 4.2, need: 4.5, size: 14, weight: 400, disabled: false, skipped: '', ...extra });
    expect(contrastFailures([row()])).toHaveLength(1);
    expect(contrastFailures([row({ ratio: 4.497 })])).toHaveLength(0);
    expect(contrastFailures([row({ skipped: 'disabled' })])).toHaveLength(0);
    expect(contrastFailures([row({ owner: 'library' })])).toHaveLength(0);
    expect(contrastFailures([row({ owner: 'library' })], true)).toHaveLength(1);
    expect(contrastFailures([row({ kind: 'graphic', ratio: 3.2, need: 3 })])).toHaveLength(0);
});

test('in the dark theme the marks that carry meaning keep their colour; a plain library icon is greyed', async () => {
    expect(MARKS).toEqual(expect.arrayContaining(['.rw-stepper__mark--done .rw-mark-icon', '.rw-stepper__mark--error .rw-mark-icon', '.rw-checklist__mark--done', '.rw-chart__line']));
    addStyle(css);
    addStyle(PLESK_DARK_ICONS);
    document.documentElement.setAttribute('data-theme', 'dark');
    const items = [{ id: 'domain', done: true, title: 'Domain' }, { id: 'source', done: false, title: 'Source' }];
    const view = await render(createElement('div', null,
        createElement(library.Icon, { name: 'check-mark', className: 'rw-plain-icon' }),
        createElement(Stepper, {
            label: 'Steps', current: 'build', onSelect: () => null,
            steps: [{ id: 'domain', title: 'Domain', done: true }, { id: 'source', title: 'Source', errors: true }, { id: 'build', title: 'Build' }],
        }),
        createElement(SectionNav, {
            sections: [{ id: 'build', title: 'Build', dirty: true, errors: 2, pending: true }], active: 'build', onSelect: () => null, hrefOf: id => '#' + id,
        }),
        createElement(Checklist, { items, done: 1, total: 2, onSetUp: () => null, onHide: () => null }),
        createElement('div', { className: 'rw-done-box' }, createElement(Checklist, { items, done: 2, total: 2, complete: true, onSetUp: () => null, onHide: () => null })),
        createElement(PendingBanner, { level: 'restart', cards: [] })));
    // The stand-in works: an icon of the library without a mark of Runway's is greyed.
    expect(colorOf(view.querySelector('.rw-plain-icon'))).toBe(GREY);
    const success = tokenColor('--rw-success');
    const danger = tokenColor('--rw-danger');
    const warning = tokenColor('--rw-warning');
    expect(new Set([success, danger, warning, GREY]).size).toBe(4);
    // The wizard's step list: the done and the error icon take the colour of their mark.
    expect(colorOf(view.querySelector('.rw-stepper__mark--done .rw-mark-icon'))).toBe(success);
    expect(colorOf(view.querySelector('.rw-stepper__mark--error .rw-mark-icon'))).toBe(danger);
    // The section navigation's marks: each icon the colour of its mark, none grey.
    const navIcons = Array.from(view.querySelectorAll('.rw-section-nav__mark .rw-mark-icon'));
    expect(navIcons).toHaveLength(3);
    navIcons.forEach(icon => expect(colorOf(icon)).toBe(colorOf(icon.closest('.rw-section-nav__mark'))));
    navIcons.forEach(icon => expect(colorOf(icon)).not.toBe(GREY));
    // The checklist's done marks, in the list and in the head of a complete checklist.
    expect(colorOf(view.querySelector('.rw-checklist__mark-box .rw-checklist__mark--done'))).toBe(success);
    expect(colorOf(view.querySelector('.rw-done-box .rw-checklist__mark--done'))).toBe(success);
    // The warning icon of "Changes are saved but not applied".
    expect(colorOf(view.querySelector('.rw-pending__icon'))).toBe(warning);
});

test('the dark theme: secondary text in a drawer or a question is primary text; the current step\'s number is text', async () => {
    addStyle(css);
    const view = await render(createElement('div', null,
        createElement('p', { className: 'rw-secondary', id: 'page-secondary' }, 'Page'),
        createElement('div', { className: 'rw-overlay' }, createElement('p', { className: 'rw-secondary', id: 'drawer-secondary' }, 'Drawer')),
        createElement('div', { className: 'rw-confirm' }, createElement('p', { className: 'rw-secondary', id: 'confirm-secondary' }, 'Question')),
        createElement(Stepper, { label: 'Steps', current: 'build', onSelect: () => null, steps: [{ id: 'domain', title: 'Domain', done: true }, { id: 'build', title: 'Build' }] })));
    const text = tokenColor('--rw-text');
    const secondary = tokenColor('--rw-text-secondary');
    expect(secondary).not.toBe(text);
    // Light: secondary text everywhere.
    expect(['page-secondary', 'drawer-secondary', 'confirm-secondary'].map(id => colorOf(document.getElementById(id)))).toEqual([secondary, secondary, secondary]);
    document.documentElement.setAttribute('data-theme', 'dark');
    expect(['page-secondary', 'drawer-secondary', 'confirm-secondary'].map(id => colorOf(document.getElementById(id)))).toEqual([secondary, text, text]);
    // The number of the current step: text, not the link colour of its ring.
    const current = view.querySelector('.rw-stepper__mark--current');
    expect(colorOf(current)).toBe(text);
    expect(current.textContent).toBe('2');
});

test('bun run test:a11y runs both gates to their end and fails when either failed', async () => {
    expect(JSON.parse(read('package.json')).scripts['test:a11y']).toBe('bun scripts/a11y-gates.ts');
    expect(GATES).toEqual(['scripts/a11y-contrast.ts', 'scripts/a11y-keyboard.ts']);
    GATES.forEach(gate => expect(existsSync(join(ROOT, gate))).toBe(true));
    const lines = [];
    const ran = [];
    // The contrast gate fails: the keyboard gate still runs, and the result is a failure.
    expect(await runGates(GATES, async gate => {
        ran.push(gate);
        return gate.includes('contrast') ? 1 : 0;
    }, line => lines.push(line))).toBe(1);
    expect(ran).toEqual(GATES);
    expect(lines.pop()).toBe('test:a11y FAILED: scripts/a11y-contrast.ts (exit 1)');
    // The keyboard gate fails, or cannot start.
    expect(await runGates(GATES, async gate => (gate.includes('keyboard') ? 1 : 0), line => lines.push(line))).toBe(1);
    expect(await runGates(GATES, async gate => {
        if (gate.includes('contrast')) {
            throw new Error('no browser');
        }
        return 0;
    }, line => lines.push(line))).toBe(1);
    expect(lines.some(line => line.startsWith('FAIL  scripts/a11y-contrast.ts did not run: Error: no browser'))).toBe(true);
    expect(await runGates(GATES, async () => 0, line => lines.push(line))).toBe(0);
    expect(lines.pop()).toBe('test:a11y OK: 2 of 2 gates passed');
});

test('CI runs bun run test:a11y in the panel job before its diagnostics', () => {
    const ci = YAML.parse(read('.github/workflows/ci.yml'));
    const jobs = Object.values(ci.jobs).filter(job => Array.isArray(job.steps) && job.steps.some(step => step.name === 'Accessibility gates (bun run test:a11y)'));
    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    const steps = job.steps;
    const at = steps.findIndex(step => step.name === 'Accessibility gates (bun run test:a11y)');
    const step = steps[at];
    expect(step.if).toBe("matrix.name == 'panel'");
    expect(job.strategy.matrix.include.map(entry => entry.name)).toContain('panel');
    expect(step['timeout-minutes']).toBeGreaterThan(0);
    expect(step['timeout-minutes']).toBeLessThan(job['timeout-minutes']);
    expect(step.run.split('\n').map(line => line.trim())).toContain('SITE_ID="$SITE_ID" bun run test:a11y');
    expect(step.env.PUPPETEER_EXECUTABLE_PATH).toBeTruthy();
    // Bun is set up for the panel entry before the step, and the diagnostics come after it.
    expect(steps.findIndex(item => String(item.uses || '').startsWith('oven-sh/setup-bun@') && item.if === "matrix.name == 'panel'")).toBeLessThan(at);
    expect(steps.findIndex(item => item.name === 'Collect diagnostics')).toBeGreaterThan(at);
});

test('the gates wait for two metric samples and never leave the customer out without saying so', async () => {
    const answer = rows => ({ data: { metrics: rows } });
    expect(sampleCount(answer([{ cpu: 1 }, { cpu: 0 }, { cpu: null }, { memory: 3 }]))).toBe(2);
    expect(sampleCount(null)).toBe(0);
    expect(sampleCount({ data: { metrics: 'x' } })).toBe(0);
    // The collector writes one sample a minute: the gate reads until two are there.
    const answers = [answer([]), answer([{ cpu: 1 }]), answer([{ cpu: 1 }, { cpu: 2 }])];
    const pauses = [];
    expect(await waitForSamples(async () => answers.shift(), { ms: 60000, every: 10, pause: async wait => void pauses.push(wait) })).toBe(2);
    expect(pauses).toEqual([10, 10]);
    // Not there in time: the number found (the gate fails its check with it); a failed read counts none.
    expect(await waitForSamples(async () => {
        throw new Error('offline');
    }, { ms: 0 })).toBe(0);
    // The customer: measured where the account exists, else a warning (or a failure when required).
    expect(customerPlan(undefined, true)).toBe('measure');
    expect(customerPlan('auto', false)).toBe('warn');
    expect(customerPlan('required', false)).toBe('fail');
    expect(customerPlan('REQUIRED', true)).toBe('measure');
    expect(customerPlan('skip', true)).toBe('skip');
    const lines = [];
    warn('not measured', { GITHUB_ACTIONS: 'true' }, line => lines.push(line));
    warn('not measured', {}, line => lines.push(line));
    expect(lines).toEqual(['::warning title=Accessibility gates::not measured', 'WARN  not measured']);
});

test('bars that stick at the end of one scroll container keep the room of the tallest', () => {
    const scroller = document.getElementById('scroller');
    const save = {};
    const bar = {};
    const dropSave = padEnd(scroller, save, 52.2);
    expect(scroller.style.scrollPaddingBlockEnd).toBe('53px');
    const dropBar = padEnd(scroller, bar, 60);
    expect(scroller.style.scrollPaddingBlockEnd).toBe('60px');
    padEnd(scroller, bar, 0);
    expect(scroller.style.scrollPaddingBlockEnd).toBe('53px');
    dropSave();
    expect(scroller.style.scrollPaddingBlockEnd).toBe('');
    dropBar();
    expect(scroller.style.scrollPaddingBlockEnd).toBe('');
    expect(padEnd(null, save, 10)()).toBeNull();
    // One helper finds the scroll container (the save bar's too): the nearest that scrolls, else the document's.
    scroller.setAttribute('style', 'overflow-y: auto');
    expect(scrollerOf(document.getElementById('root'))).toBe(scroller);
    scroller.removeAttribute('style');
    expect(scrollerOf(document.getElementById('root'))).toBe(document.scrollingElement || document.documentElement);
});

test('the action bar keeps its room while it sticks and follows a resize of the window or of itself', async () => {
    const sheet = addStyle(css, 'rw-css').sheet;
    // jsdom lays nothing out: the bar is on screen and as high as `height`.
    let height = 61;
    let shown = true;
    const proto = window.HTMLElement.prototype;
    proto.getClientRects = function rects() {
        return this.classList.contains('rw-app__actionbar') && shown ? [{ height }] : [];
    };
    proto.getBoundingClientRect = function box() {
        const own = this.classList.contains('rw-app__actionbar') && shown ? height : 0;
        return { top: 0, left: 0, right: 0, bottom: own, width: 0, height: own };
    };
    const observers = [];
    window.ResizeObserver = class {
        constructor(callback) {
            this.callback = callback;
            observers.push(this);
        }

        observe() {}

        disconnect() {
            observers.splice(observers.indexOf(this), 1);
        }
    };
    const room = () => (document.scrollingElement || document.documentElement).style.scrollPaddingBlockEnd;
    await render(createElement(ActionBar, null, createElement('button', null, 'Restart')));
    const bar = document.querySelector('[data-rw-actionbar]');
    expect(bar.className).toBe('rw-app__actionbar');
    expect(bar.textContent).toBe('Restart');
    expect(window.getComputedStyle(bar).position).toBe('sticky');
    expect(room()).toBe('61px');
    // A window lower than 480 px (a phone turned on its side): the rules of the stylesheet's low window apply,
    // the bar is the last element of the page and gives its room back on the resize, without a render.
    const low = Array.from(sheet.cssRules).filter(rule => rule.media && rule.media.mediaText === '(max-height: 479px)')
        .flatMap(rule => Array.from(rule.cssRules).map(inner => inner.cssText)).filter(text => text.includes('.rw-app__actionbar'));
    expect(low.length).toBeGreaterThan(0);
    const lowWindow = addStyle(low.join('\n'));
    await act(async () => window.dispatchEvent(new window.Event('resize')));
    expect(window.getComputedStyle(bar).position).toBe('static');
    expect(room()).toBe('');
    // Back to a tall window: the room again.
    lowWindow.remove();
    await act(async () => window.dispatchEvent(new window.Event('resize')));
    expect(room()).toBe('61px');
    // The bar wraps to two lines (a narrower window, a longer label): its observer measures it.
    height = 98;
    await act(async () => observers.forEach(observer => observer.callback([])));
    expect(room()).toBe('98px');
    // Wider than 768 px the bar is not shown: no room.
    shown = false;
    await act(async () => window.dispatchEvent(new window.Event('resize')));
    expect(room()).toBe('');
    shown = true;
    await act(async () => window.dispatchEvent(new window.Event('resize')));
    expect(room()).toBe('98px');
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    expect(room()).toBe('');
    expect(observers).toHaveLength(0);
});
