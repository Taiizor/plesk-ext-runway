// Copyright 2026 Taiizor. Licensed under the MIT License.

import { JSDOM } from 'jsdom';

/**
 * The real Plesk UI Library (the build-time copy in node_modules), for tests whose risk is the
 * library's own behaviour: which role Status sets, what a disabled Button with a tooltip
 * renders, where a Dialog puts the focus. Everything else uses the stand-ins of sdk-mock.js.
 *
 *   const library = await loadLibrary();
 *   mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ Status: library.Status }));
 *   beforeEach(() => { page = openPage('<div id="root"></div>'); });
 *   afterEach(() => page.close());
 */

// What the library and its positioning code (tooltips, menus, dialogs) read from the global scope.
const GLOBALS = ['window', 'document', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame',
    'Node', 'Element', 'HTMLElement', 'SVGElement', 'MutationObserver'];

/**
 * A jsdom page as the global document. Returns {dom, close}; close() puts the previous globals
 * back. jsdom does not scroll: the library locks the page scroll under a dialog.
 */
export const openPage = (body = '', options = {}) => {
    const before = GLOBALS.map(name => globalThis[name]);
    const dom = new JSDOM(`<!doctype html>${body}`, { pretendToBeVisual: true, ...options });
    dom.window.scrollTo = () => null;
    GLOBALS.forEach(name => {
        globalThis[name] = name === 'window' ? dom.window : dom.window[name];
    });
    return {
        dom,
        close: () => {
            dom.window.close();
            GLOBALS.forEach((name, index) => {
                globalThis[name] = before[index];
            });
        },
    };
};

/**
 * Imports the library. It needs a DOM while it loads (it patches SVG sprites), so one is there
 * for the import. The ESM build is imported directly: the CommonJS entry requires the SVG sprite
 * as code.
 */
export const loadLibrary = async () => {
    const page = openPage();
    try {
        return await import('@plesk/ui-library/esm/index.js');
    } finally {
        page.close();
    }
};
