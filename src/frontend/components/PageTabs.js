// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Tab, Tabs } from '@plesk/plesk-ext-sdk';
import ErrorBoundary from '../ui/ErrorBoundary';

// Rendered inside the boundary, so that an error in a tab's render function is caught too.
const TabBody = ({ render }) => render();

TabBody.propTypes = {
    render: PropTypes.func.isRequired,
};

/** The keys that move the focus between the tabs of a strip. */
const MOVE_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];

/**
 * The arrow keys of the tabs pattern (WAI-ARIA, manual activation): ArrowRight and ArrowLeft move
 * the focus to the next and the previous tab of the strip (around at its ends, mirrored in a
 * right-to-left page), Home and End to the first and the last; Enter, Space or a click opens the
 * focused tab. The library's tab links are each in the tab order and know only Enter, which this
 * handler takes over (the library lets a tab's own onKeyDown replace its Enter).
 */
export const moveTabFocus = event => {
    const current = event.currentTarget;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (current && typeof current.click === 'function') {
            current.click();
        }
        return;
    }
    if (MOVE_KEYS.indexOf(event.key) === -1) {
        return;
    }
    const list = current && typeof current.closest === 'function' ? current.closest('[role="tablist"]') : null;
    if (!list) {
        return;
    }
    const all = Array.from(list.querySelectorAll('[role="tab"]'));
    // The tabs that are drawn (the library keeps a measuring copy and a "More" tab that may be hidden).
    const drawn = all.filter(node => typeof node.getClientRects !== 'function' || node.getClientRects().length > 0);
    const tabs = drawn.length ? drawn : all;
    const index = tabs.indexOf(current);
    if (index === -1) {
        return;
    }
    const direction = list.closest('[dir]');
    const rtl = (direction ? direction.getAttribute('dir') : '') === 'rtl';
    let next;
    if (event.key === 'Home') {
        next = 0;
    } else if (event.key === 'End') {
        next = tabs.length - 1;
    } else {
        const forward = (event.key === 'ArrowRight') !== rtl;
        next = (index + (forward ? 1 : -1) + tabs.length) % tabs.length;
    }
    event.preventDefault();
    tabs[next].focus();
};

/**
 * Tabs rendered from one array: [{id, title, render}]. The library's Tabs numbers its raw
 * children, so a conditional child (`{configured && <Tab />}`) still takes a number and an
 * index counted over the visible tabs only opens the wrong (or an empty) panel. Building the
 * children and the active number from the same array keeps them in step. Only the active tab's
 * content is rendered, inside its own error boundary: a tab that fails to render says so and
 * offers "Retry", and the other tabs keep working.
 *
 * The page decides which tab is open (`active`); a click only asks for one: `onActivate(id)`.
 * The library's Tabs would select a clicked tab by itself and call the page afterwards, and it
 * follows `active` only when that changes. A click the page does not follow at once (a tab that
 * is written into the address, with the leave guard asking first about unsaved changes) would
 * then show the clicked tab, with the form of the open one gone. So each tab brings its own
 * click handler: the library passes a tab's other props on to its link, where `onClick` takes
 * the place of the library's own, and the strip moves only when `active` does. `onActivate`
 * stays for a library that does not pass `onClick` on: when the page then answers false (it did
 * not follow), the strip is started again from `active`.
 * Each tab link carries data-rw-tab with the tab's id; `className` is the library Tabs' own. The
 * arrow keys move between the tabs (moveTabFocus()).
 */
const PageTabs = ({ tabs, active, onActivate, className = undefined }) => {
    const activeIndex = Math.max(0, tabs.findIndex(tab => tab.id === active));
    const [strip, setStrip] = useState(0);
    const handled = useRef(null);
    const activate = (id, selectedByLibrary) => {
        // One click is one request, whichever of the two handlers reports it (or both).
        if (handled.current === id) {
            return;
        }
        handled.current = id;
        setTimeout(() => {
            handled.current = null;
        }, 0);
        const followed = onActivate(id);
        if (selectedByLibrary && followed === false) {
            setStrip(count => count + 1);
        }
    };
    return (
        <Tabs key={strip} active={activeIndex + 1} className={className}>
            {tabs.map((tab, index) => (
                <Tab key={tab.id} title={tab.title} data-rw-tab={tab.id} onClick={() => activate(tab.id, false)} onActivate={() => activate(tab.id, true)} onKeyDown={moveTabFocus}>
                    {index === activeIndex ? <ErrorBoundary key={tab.id}><TabBody render={tab.render} /></ErrorBoundary> : null}
                </Tab>
            ))}
        </Tabs>
    );
};

PageTabs.propTypes = {
    tabs: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        title: PropTypes.node.isRequired,
        render: PropTypes.func.isRequired,
    })).isRequired,
    active: PropTypes.string.isRequired,
    onActivate: PropTypes.func.isRequired,
    className: PropTypes.string,
};

export default PageTabs;
