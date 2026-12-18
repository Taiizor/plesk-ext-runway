// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { changedFields } from '../../src/frontend/lib/saveModel';
import { changedNames, dirtyGroups, followInitial, sameValues, useDirtyForm } from '../../src/frontend/lib/useDirtyForm';

// Initial against current values of a form (docs/UI-REDESIGN.md sections 8.5 and 9.5).
const original = { window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT };
let dom;
let root;

beforeEach(() => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});

afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, original);
});

test('values are compared by content, whatever the order of their keys', () => {
    expect(sameValues({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 })).toBe(true);
    expect(sameValues({ a: 1 }, { a: '1' })).toBe(false);
    expect(sameValues([1, 2], [2, 1])).toBe(false);
    expect(sameValues({ a: undefined }, { a: null })).toBe(true);
    expect(sameValues(null, null)).toBe(true);
    expect(sameValues(null, {})).toBe(false);
});

test('the changed fields are listed in the order of the form, with fields that only one side has', () => {
    const before = { runtime: 'go', startCmd: './app', env: 'A=1', workers: [{ name: 'queue' }] };
    expect(changedNames(before, { ...before })).toEqual([]);
    expect(changedNames(before, { ...before, startCmd: './app --port 1', workers: [{ name: 'mail' }] })).toEqual(['startCmd', 'workers']);
    expect(changedNames({ a: 1, gone: 2 }, { fresh: 3, a: 1 })).toEqual(['fresh', 'gone']);
    expect(changedNames(null, { a: 1 })).toEqual(['a']);
    expect(changedNames({ a: 1 }, undefined)).toEqual(['a']);
});

test('a card or section is dirty when one of its fields changed', () => {
    const groups = { source: ['runtime', 'toolchain', 'appRoot'], commands: ['buildCmd', 'startCmd'], env: ['env'] };
    expect(dirtyGroups(['startCmd', 'env'], groups)).toEqual(['commands', 'env']);
    expect(dirtyGroups([], groups)).toEqual([]);
    expect(dirtyGroups(['unknown'], groups)).toEqual([]);
    expect(dirtyGroups(['env'], null)).toEqual([]);
});

test('new server values: a clean form follows them, a dirty form keeps what the user typed', () => {
    const first = { healthPath: '/health', env: 'A=1' };
    const clean = { seen: first, base: first, values: first };
    expect(followInitial(clean, { ...first })).toBe(clean);
    const polled = { healthPath: '/ready', env: 'A=1' };
    expect(followInitial(clean, polled)).toEqual({ seen: polled, base: polled, values: polled });
    const typed = { healthPath: '/health', env: 'A=2' };
    const dirty = { seen: first, base: first, values: typed };
    expect(followInitial(dirty, polled)).toEqual({ seen: polled, base: polled, values: typed });
    // Compared the way the server does: another notation of the same variables is not a change.
    const sameEnv = { seen: first, base: first, values: { healthPath: '/health', env: 'export A="1"\n' } };
    expect(followInitial(sameEnv, polled, changedFields)).toEqual({ seen: polled, base: polled, values: polled });
    // After a save the form is ahead of the page: the old values of the page do not pull it back,
    // and the page's next answer (what was saved) is followed.
    const saved = { seen: first, base: typed, values: typed };
    expect(followInitial(saved, { ...first })).toBe(saved);
    expect(followInitial(saved, typed)).toEqual({ seen: typed, base: typed, values: typed });
});

let form;
const Probe = ({ initial, options }) => {
    form = useDirtyForm(initial, options);
    return createElement('output', null, JSON.stringify(form.values));
};
const render = async (initial, options) => {
    await act(async () => root.render(createElement(Probe, { initial, options })));
};
const GROUPS = { health: ['healthPath', 'healthMatch'], env: ['env'] };

test('useDirtyForm: changes, the dirty groups, Discard and the baseline after a save', async () => {
    const initial = { healthPath: '', healthMatch: '', env: 'A=1' };
    const options = { groups: GROUPS };
    await render(initial, options);
    expect([form.dirty, form.changed, form.dirtyGroups]).toEqual([false, [], []]);
    expect(form.values).toBe(initial);

    await act(async () => form.set('healthPath', '/health'));
    expect([form.dirty, form.changed, form.dirtyGroups]).toEqual([true, ['healthPath'], ['health']]);
    await act(async () => form.patch({ env: 'A=2', healthMatch: 'ok' }));
    expect([form.changed, form.dirtyGroups]).toEqual([['healthPath', 'healthMatch', 'env'], ['health', 'env']]);
    // Typing the old value again is no change.
    await act(async () => form.set('env', 'A=1'));
    expect(form.dirtyGroups).toEqual(['health']);
    // A new object with the same content on every render (a page that builds its values inline) changes nothing.
    await render({ ...initial }, options);
    expect(form.changed).toEqual(['healthPath', 'healthMatch']);

    // Discard: back to the server's values.
    await act(async () => form.reset());
    expect([form.dirty, form.values]).toEqual([false, initial]);

    // A save: what was sent is the baseline at once, without waiting for the next poll.
    await act(async () => form.replace(values => ({ ...values, healthPath: '/ready' })));
    expect(form.dirty).toBe(true);
    await act(async () => form.commit());
    expect([form.dirty, form.initial.healthPath, form.values.healthPath]).toEqual([false, '/ready', '/ready']);
    // Or the server's answer, which may have normalized a value.
    await act(async () => form.set('healthMatch', ' ok '));
    await act(async () => form.commit({ ...form.values, healthMatch: 'ok' }));
    expect([form.dirty, form.values.healthMatch]).toEqual([false, 'ok']);
    // The page still passes what it loaded before the save: the form is not pulled back to it.
    await render({ ...initial }, options);
    expect([form.dirty, form.values.healthPath, form.values.healthMatch]).toEqual([false, '/ready', 'ok']);
    // Then the page's own reload arrives.
    await render({ healthPath: '/ready', healthMatch: 'ok', env: 'A=1' }, options);
    expect([form.dirty, form.initial.healthMatch]).toEqual([false, 'ok']);
});

test('useDirtyForm: a poll moves a clean form and leaves a dirty one alone', async () => {
    const options = { groups: GROUPS };
    await render({ healthPath: '/health', healthMatch: '', env: 'A=1' }, options);
    await render({ healthPath: '/ready', healthMatch: '', env: 'A=1' }, options);
    expect([form.dirty, form.values.healthPath]).toEqual([false, '/ready']);

    await act(async () => form.set('env', 'A=2'));
    await render({ healthPath: '/live', healthMatch: '', env: 'A=1' }, options);
    // The user's values stay, and they are compared with what the server has now.
    expect([form.values.healthPath, form.values.env, form.initial.healthPath]).toEqual(['/ready', 'A=2', '/live']);
    expect([form.changed, form.dirtyGroups]).toEqual([['healthPath', 'env'], ['health', 'env']]);
    // The server now has what the user typed: nothing is unsaved any more.
    await render({ healthPath: '/ready', healthMatch: '', env: 'A=2' }, options);
    expect(form.dirty).toBe(false);
});

test('useDirtyForm compares the way the save model does when it is given changedFields()', async () => {
    const options = { changed: changedFields, groups: GROUPS };
    await render({ healthPath: '/health', healthMatch: '', env: 'A=1\nB=2' }, options);
    // Another notation of the same variables, a path without its slash: nothing the server would see.
    await act(async () => form.patch({ env: '# note\nB=2\nexport A="1"', healthPath: 'health' }));
    expect([form.dirty, form.changed]).toEqual([false, []]);
    await act(async () => form.set('env', 'A=1'));
    expect([form.changed, form.dirtyGroups]).toEqual([['env'], ['env']]);
    // Variables the server could not read are never a changed field (an empty editor is not "none").
    await render({ healthPath: '/health', healthMatch: '', env: null }, options);
    await act(async () => form.replace({ healthPath: '/health', healthMatch: '', env: '' }));
    expect(form.dirty).toBe(false);
});
