// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';

// The version field of the install drawer of Toolchains (toolchains/VersionStep.js, WP2.4) on the real
// library's Select, Input and Button: the searchable select is a combobox named by Runway's label, shows
// the chosen version, lists "Other version or channel" last, filters by what is typed, and says that a
// search finds nothing with a text of the library that Runway translates (Select.noOptions, lib/libraryTexts.js).
const library = await loadLibrary();
const real = {};
['Button', 'Input', 'Select', 'SelectOption', 'Alert', 'Cuttable', 'Text'].forEach(name => {
    real[name] = library[name];
});
real.Translate = ({ content, params }) => createElement('span', null, params ? `${content} ${JSON.stringify(params)}` : content);
mock.module('@plesk/plesk-ext-sdk', () => sdkMock(real));
const { default: VersionStep } = await import('../../src/frontend/toolchains/VersionStep');
const { OTHER_VERSION } = await import('../../src/frontend/lib/toolchains');
const { LIBRARY_TEXTS } = await import('../../src/frontend/lib/libraryTexts');

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
let opened;
let root;

beforeEach(() => {
    opened = openPage('<div id="root"></div>');
    // React took the input polyfill of old browsers when it was loaded (before any DOM): it watches the
    // focused field with attachEvent() and reads a change on keydown and keyup.
    window.HTMLElement.prototype.attachEvent = () => null;
    window.HTMLElement.prototype.detachEvent = () => null;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    await new Promise(resolve => setTimeout(resolve, 30));
    opened.close();
    globalThis.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
});

const pause = async (ms = 20) => {
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, ms));
    });
};
const LIST = [{ id: 'stable', label: 'stable (1.83.0)' }, { id: 'beta', label: 'beta' }, { id: 'nightly', label: 'nightly' }, { id: '1.83.0', label: '1.83.0' }];
const props = (extra = {}) => ({
    id: 'probe', list: LIST, loading: false, installed: ['stable'], value: '1.83.0', custom: '', hasDefault: true, runtime: 'Rust',
    onSelect: () => null, onCustom: () => null, onReload: () => null, ...extra,
});
const render = async extra => {
    await act(async () => root.render(createElement(VersionStep, props(extra))));
    await pause();
    return document.getElementById('root');
};
const combobox = () => document.querySelector('[role="combobox"]');
const names = element => element.getAttribute('aria-labelledby').split(' ').map(id => document.getElementById(id).textContent).join(' ');
const optionTexts = () => Array.from(document.querySelectorAll('[role="option"]')).map(option => option.textContent.replace(/[\u2068\u2069]/g, ''));
const openList = async () => {
    await act(async () => combobox().focus());
    await act(async () => combobox().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    await pause();
};

test('the version is a searchable combobox named by Runway\'s label, showing the chosen version', async () => {
    const page = await render();
    expect(combobox()).not.toBeNull();
    expect(combobox().id).toBe('probe-version');
    expect(names(combobox())).toBe('Toolchains.columnVersion');
    expect(page.querySelector('label[for="probe-version"]')).not.toBeNull();
    expect(combobox().getAttribute('aria-autocomplete')).toBe('list');
    expect(page.textContent).toContain('1.83.0');
    expect(page.textContent).toContain('Task.install.stableDefault');
});

test('its options: the helper\'s list, an installed one marked, and "Other version or channel" last; choosing one reports it', async () => {
    const chosen = [];
    await render({ onSelect: value => chosen.push(value) });
    await openList();
    expect(optionTexts()).toEqual([
        'Toolchains.installedOption {"version":"stable (1.83.0)"}', 'beta', 'nightly', '1.83.0', 'Toolchains.otherVersion',
    ]);
    const other = Array.from(document.querySelectorAll('[role="option"]')).pop();
    await act(async () => other.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await pause();
    expect(chosen).toEqual([OTHER_VERSION]);
});

test('a search filters the options, and a search without a match says so with Runway\'s key', async () => {
    await render();
    await act(async () => combobox().focus());
    const type = async value => {
        await act(async () => {
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(combobox(), value);
            combobox().dispatchEvent(new window.Event('input', { bubbles: true }));
            combobox().dispatchEvent(new window.KeyboardEvent('keyup', { key: value.slice(-1), bubbles: true }));
        });
        await pause();
    };
    await type('night');
    expect(optionTexts()).toEqual(['nightly']);
    await type('zzz');
    // The library's own text (here without the SDK's strings, its English): in the panel Runway's
    // locale files give it under the library's key, which lib/libraryTexts.js lists.
    expect(optionTexts()).toEqual(['No options']);
    expect(LIBRARY_TEXTS).toContain('Select.noOptions');
});

test('"Other version or channel" shows the field: left to right, never corrected, described by its hint and, when refused, by its error', async () => {
    const page = await render({ value: OTHER_VERSION, custom: 'stable-2', typedError: 'Task.install.invalidVersion' });
    const field = page.querySelector('#probe-custom');
    expect(field.tagName).toBe('INPUT');
    expect([field.getAttribute('dir'), field.getAttribute('spellcheck'), field.getAttribute('autocapitalize'), field.getAttribute('aria-invalid')])
        .toEqual(['ltr', 'false', 'none', 'true']);
    expect(field.getAttribute('aria-describedby').split(' ').map(id => document.getElementById(id).textContent)).toEqual([
        'Task.install.otherHint {"runtime":"Rust"}', 'Task.install.invalidVersion',
    ]);
    expect(page.querySelector('label[for="probe-custom"]').textContent).toBe('Toolchains.otherVersion');
});
