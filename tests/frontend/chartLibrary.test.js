// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';

// The chart's cursor in the real library's Drawer (docs/UI-REDESIGN.md sections 9.4 and 11.1, the
// drawer "Resource usage"): the library's Overlay closes a drawer on the keyup of Escape, so the
// first Escape, which takes the cursor away, must keep its keyup from the drawer as well.
const library = await loadLibrary();
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ Button: library.Button }));
const { default: ChartCard } = await import('../../src/frontend/ui/ChartCard');

let page;
let root;
const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
beforeEach(() => {
    page = openPage('<div id="root"></div>');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
});
afterEach(async () => {
    await act(async () => root.unmount());
    page.close();
    globalThis.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
});

const key = async (type, name) => {
    let event;
    await act(async () => {
        event = new window.KeyboardEvent(type, { key: name, bubbles: true, cancelable: true });
        document.activeElement.dispatchEvent(event);
    });
    return event;
};
const stroke = async name => [await key('keydown', name), await key('keyup', name)];

test('in the library\'s Drawer the first Escape takes the cursor away and the drawer stays; the second closes it', async () => {
    const closes = [];
    const Host = () => {
        const [open, setOpen] = useState(true);
        return createElement(library.Drawer, {
            isOpen: open,
            title: 'Resource usage',
            onClose: () => {
                closes.push('close');
                setOpen(false);
            },
        }, createElement(ChartCard, {
            title: 'Processor usage', unit: 'percent', startTime: 0, endTime: 120,
            series: [{ key: 'cpu', color: '#126ff0', data: [{ time: 0, value: 1 }, { time: 60, value: 2 }, { time: 120, value: 3 }] }],
        }));
    };
    await act(async () => root.render(createElement(Host)));
    await act(async () => new Promise(done => setTimeout(done, 350)));
    const scrub = document.querySelector('.pul-drawer .rw-chart__scrub');
    expect(scrub).not.toBeNull();
    await act(async () => scrub.focus());
    await stroke('ArrowLeft');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('2');
    await stroke('Escape');
    expect(scrub.getAttribute('data-rw-chart-cursor')).toBe('');
    expect(closes).toEqual([]);
    expect(document.activeElement).toBe(scrub);
    await stroke('Escape');
    expect(closes).toEqual(['close']);
});
