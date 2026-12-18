// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useState } from 'react';

/** The base URL the SDK mounts its router with: the browser's path is this plus the router's path. */
export const BASENAME = '/modules/runway/index.php';

const NAVIGATED = 'rw-test-navigated';

/** The router's location for the address jsdom shows: the path without the base URL, and the entry's own state. */
export const routerLocation = () => {
    const { pathname, search, hash } = window.location;
    const state = window.history.state;
    return {
        pathname: pathname.indexOf(BASENAME) === 0 ? pathname.slice(BASENAME.length) || '/' : pathname,
        search,
        hash,
        state: state && state.usr !== undefined ? state.usr : null,
        key: state && state.key ? state.key : 'default',
    };
};

let keys = 0;

/**
 * navigate() of the SDK's BrowserRouter on jsdom's history: a place ({pathname, search, hash} or
 * a string) with {replace, state}, or a number of history steps. Like the real router it keeps
 * {usr, key, idx} in the entry's state.
 */
export const navigate = (to, options = {}) => {
    if (typeof to === 'number') {
        window.history.go(to);
        return;
    }
    const here = routerLocation();
    const path = typeof to === 'string' ? to : `${to.pathname || here.pathname}${to.search || ''}${to.hash || ''}`;
    const index = window.history.state && Number.isInteger(window.history.state.idx) ? window.history.state.idx : 0;
    keys += 1;
    const state = { usr: options.state === undefined ? null : options.state, key: `k${keys}`, idx: options.replace ? index : index + 1 };
    window.history[options.replace ? 'replaceState' : 'pushState'](state, '', BASENAME + path);
    window.dispatchEvent(new window.Event(NAVIGATED));
};

/** As the real router does on its first render: the entry the document was loaded with gets an index. */
export const startHistory = () => {
    if (!window.history.state || !Number.isInteger(window.history.state.idx)) {
        window.history.replaceState({ ...(window.history.state || {}), idx: 0 }, '');
    }
};

/**
 * withRouter of the SDK for tests: the wrapped component gets `location` and `navigate` and is
 * rendered again whenever the address changes (a navigation, Back, Forward). Pass it to sdkMock():
 * mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ withRouter })).
 */
export const withRouter = Component => {
    const Routed = props => {
        const [, render] = useState(0);
        useEffect(() => {
            startHistory();
            const changed = () => render(count => count + 1);
            const target = window;
            target.addEventListener('popstate', changed);
            target.addEventListener(NAVIGATED, changed);
            return () => {
                target.removeEventListener('popstate', changed);
                target.removeEventListener(NAVIGATED, changed);
            };
        }, []);
        return createElement(Component, { ...props, location: routerLocation(), navigate, params: {} });
    };
    return Routed;
};

/** Waits until jsdom has taken a step through the history (history.back() and go() are asynchronous). */
export const historyStep = () => new Promise(resolve => {
    const done = () => {
        window.removeEventListener('popstate', done);
        // After the other listeners of the same event.
        setTimeout(resolve, 0);
    };
    window.addEventListener('popstate', done);
});
