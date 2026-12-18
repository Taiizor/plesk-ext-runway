// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, test } from 'bun:test';
import { openPage } from './realLibrary';
import { contentAfter, fittingHeight, scrollerOf } from '../../src/frontend/ui/fitHeight';

// The height of the log of the console's Logs tab (ui/fitHeight.js, the review of WP5.3): the log ends
// where what follows it still fits into the visible part of the panel's scrolling content area,
// whatever stands above it. jsdom has no layout: the boxes are given.
let page;

beforeEach(() => {
    page = openPage(`
        <div id="layout" style="overflow-y: auto">
            <div id="content">
                <div id="banner"></div>
                <div id="tab" style="padding-bottom: 16px"><div id="toolbar"></div><pre id="log"></pre><div id="hidden" style="position: absolute"></div></div>
            </div>
            <footer id="footer"></footer>
        </div>`);
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
});

afterEach(() => {
    page.close();
});

/** Gives an element a box: {top, height} in the window's coordinates. */
const box = (id, top, height) => {
    const element = document.getElementById(id);
    element.getBoundingClientRect = () => ({ top, height, bottom: top + height, left: 0, right: 100, width: 100 });
    return element;
};

test('the log fills the visible part of the scrolling area below what stands above it, with what follows it in view', () => {
    const layout = box('layout', 100, 800);
    Object.defineProperty(layout, 'clientHeight', { value: 800, configurable: true });
    Object.defineProperty(layout, 'clientTop', { value: 0 });
    box('footer', 1300, 37);
    box('hidden', 0, 500);
    const log = box('log', 450, 400);
    expect(scrollerOf(log)).toBe(layout);
    // The footer and the tab's own padding follow the log; a box out of the flow does not count.
    expect(contentAfter(log, layout)).toBe(37 + 16);
    // The visible bottom is at 900: 900 - 450 - 53 - 8 (the margins) = 389.
    expect(fittingHeight(log)).toBe(389);
    // A banner above it that comes later moves it down: the log is shorter by as much.
    box('log', 550, 389);
    expect(fittingHeight(log)).toBe(289);
    // Where the area is scrolled now does not matter: the place of the log when it is not scrolled counts.
    layout.scrollTop = 200;
    box('log', 350, 289);
    expect(fittingHeight(log)).toBe(289);
    // Never less than nothing (the stylesheet keeps its own minimum).
    box('log', 1500, 10);
    layout.scrollTop = 0;
    expect(fittingHeight(log)).toBe(0);
    // An area that grows with its content (a narrow window: the page scrolls) ends at the window's bottom.
    box('layout', 50, 1400);
    Object.defineProperty(layout, 'clientHeight', { value: 1400, configurable: true });
    box('log', 450, 300);
    expect(fittingHeight(log)).toBe(389);
});

test('without a scrolling area the window is the visible part', () => {
    document.getElementById('layout').style.overflowY = 'visible';
    box('footer', 1300, 40);
    const log = box('log', 300, 100);
    expect(scrollerOf(log)).toBe(null);
    Object.defineProperty(window, 'pageYOffset', { value: 100, configurable: true });
    // 900 - (300 + 100) - (40 + 16) - 8 = 436.
    expect(fittingHeight(log)).toBe(436);
});
