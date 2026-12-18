// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createContext, createElement, useContext, useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { withRouter } from '@plesk/plesk-ext-sdk';
import { leaveGuard } from './useLeaveGuard';

/**
 * Runway's own piece of the router (docs/UI-REDESIGN.md section 2.2). The SDK routes with its own
 * copy of react-router; Runway never imports the router (a second copy in the bundle would have
 * its own context, and build.py --check refuses it). Each route component is wrapped once with
 * the SDK's withRouter, which hands it `location` and `navigate`; this context passes both on to
 * the hooks (useUrlState, useLeaveGuard) and to every component that has to navigate.
 */
const RouterContext = createContext(null);

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (typeof value === 'string' ? value : '');

/** "?a=1" for "a=1" or "?a=1"; "" for nothing. */
export const searchOf = value => {
    const raw = text(value).replace(/^\?/, '');
    return raw ? `?${raw}` : '';
};

/**
 * The part of the page's address in front of the router's paths: the SDK mounts the router with
 * the extension's base URL (/modules/runway/index.php), so the browser's path is that prefix
 * plus the router's path. '' when the two do not fit (a test without a prefix).
 */
export const basenameOf = (browserPath, routerPath) => {
    const full = text(browserPath);
    const inner = text(routerPath);
    if (!inner || inner === '/') {
        return full.replace(/\/+$/, '');
    }
    return full.length >= inner.length && full.slice(full.length - inner.length) === inner ? full.slice(0, full.length - inner.length) : '';
};

/**
 * Where a navigation leads, as the pieces the router takes: {pathname, search, hash}. `to` is a
 * path with an optional query ("/overview", "/domain?site_id=1", "?tab=logs": the same route
 * with another query) or such an object; what it leaves out stays as in `location`, except that
 * a new pathname starts without the old query.
 */
export const resolveTo = (to, location) => {
    const here = isObject(location) ? location : {};
    if (isObject(to)) {
        const pathname = text(to.pathname) || text(here.pathname);
        const samePath = !to.pathname || to.pathname === here.pathname;
        return {
            pathname,
            search: to.search !== undefined ? searchOf(to.search) : (samePath ? searchOf(here.search) : ''),
            hash: text(to.hash),
        };
    }
    const raw = text(to);
    const hashAt = raw.indexOf('#');
    const withoutHash = hashAt === -1 ? raw : raw.slice(0, hashAt);
    const queryAt = withoutHash.indexOf('?');
    const pathname = queryAt === -1 ? withoutHash : withoutHash.slice(0, queryAt);
    return {
        pathname: pathname || text(here.pathname),
        search: queryAt === -1 ? '' : searchOf(withoutHash.slice(queryAt)),
        hash: hashAt === -1 ? '' : raw.slice(hashAt),
    };
};

/** The address the browser shows for a place of the router. */
export const hrefOf = (place, basename = '') => `${basename}${place.pathname}${place.search || ''}${place.hash || ''}`;

/** The path each document was loaded with, per window (the panel's router knows this one; tests open new windows). */
const loadedPaths = new WeakMap();

/**
 * The browser's path of the address the document was loaded with: the only path the panel's own
 * router knows (it never hears the SDK router's pushState). Read when the bundle loads, and again
 * by the first render of a route, before any navigation of that window.
 */
export const documentPath = (win = typeof window === 'undefined' ? null : window) => {
    if (!win || !win.location) {
        return '';
    }
    if (!loadedPaths.has(win)) {
        loadedPaths.set(win, win.location.pathname);
    }
    return loadedPaths.get(win);
};
documentPath();

/**
 * Whether a drawer may push an entry of its own, so that Back closes it (docs/UI-REDESIGN.md
 * section 2.2): only on the page the document was loaded with. The panel's router reloads the
 * document whenever a Back or Forward that it hears lands on another path than the one it knows
 * (`useServerRouteReload` of the panel's main.js). On a page reached through a Runway link that is
 * the page itself: a drawer that pushed would reload the whole page when it is closed with a step
 * back. There the drawer replaces the entry instead, and closing it replaces it again.
 */
export const overlaysPush = (win = typeof window === 'undefined' ? null : window) => !win || !win.location || win.location.pathname === documentPath(win);

/**
 * The router of the page: {location, basename, go(to, options), href(to)}.
 *
 * - location: the router's location ({pathname, search, hash, state}); the pathname has no
 *   base URL in front.
 * - go(to, {replace, state, force, landing, optional}): navigates inside Runway. `to` as for
 *   resolveTo(), or a number (history steps: go(-1) is Back; `landing` says where that step is
 *   expected to end, as a `to`, so that the guard can tell a closed drawer from a left page).
 *   The leave guard is asked first: when the step would lose unsaved work the page asks "Leave
 *   without saving?" and go() happens only after "Leave". `force` skips the question (the
 *   caller has just saved or discarded): the guards stand down until the page has moved, as
 *   after "Leave", so that a step through the history, which reaches them as a traverse or a
 *   popstate, is not stopped either. `optional` is for a step the page takes by itself (the
 *   jump to the deployment log after an action): it is taken only when it loses nothing, and
 *   never asks. Returns true when the step was taken at once. Parameters are always written
 *   through the router, never with history.replaceState, which would leave the router's own
 *   state stale.
 * - href(to): the address of a place, for a link.
 */
export const useRouter = () => useContext(RouterContext);

const sameLocation = (a, b) => a.pathname === b.pathname && a.search === b.search && a.hash === b.hash && a.state === b.state;

/** Provides the router of a route component from the props that the SDK's withRouter passes. */
export const RouterProvider = ({ location, navigate, children = null }) => {
    // The first render of a route comes before any navigation of its window.
    documentPath();
    const latest = useRef({ location, navigate });
    latest.current = { location, navigate };
    const place = useRef(null);
    const next = { pathname: text(location.pathname), search: text(location.search), hash: text(location.hash), state: location.state === undefined ? null : location.state };
    if (!place.current || !sameLocation(place.current, next)) {
        place.current = next;
    }
    const current = place.current;
    const basename = typeof window === 'undefined' ? '' : basenameOf(window.location.pathname, current.pathname);

    const router = useMemo(() => {
        const href = to => hrefOf(resolveTo(to, latest.current.location), basename);
        const go = (to, { replace = false, state = undefined, force = false, landing = null, optional = false } = {}) => {
            const step = () => {
                if (typeof to === 'number') {
                    latest.current.navigate(to);
                    return;
                }
                const target = resolveTo(to, latest.current.location);
                latest.current.navigate(target, { replace, state: state === undefined ? null : state });
            };
            if (typeof window === 'undefined') {
                step();
                return true;
            }
            if (force) {
                // Nothing is lost: the guards let the step through, also the Back of a closed drawer.
                leaveGuard.pass();
                step();
                return true;
            }
            // A step through the history without a known landing has no address to compare: it counts as leaving.
            const end = typeof to === 'number' ? landing : to;
            const target = end === null || end === undefined ? null : new URL(href(end), window.location.href);
            if (optional && !leaveGuard.free(target)) {
                return false;
            }
            return leaveGuard.attempt(target, step);
        };
        return { location: current, basename, go, href };
    }, [current, basename]);

    // The guard compares addresses and steps of the history: it has to know where the page is.
    useEffect(() => {
        leaveGuard.sync();
    }, [current]);

    return createElement(RouterContext.Provider, { value: router }, children);
};

RouterProvider.propTypes = {
    location: PropTypes.shape({ pathname: PropTypes.string, search: PropTypes.string, hash: PropTypes.string, state: PropTypes.any }).isRequired,
    navigate: PropTypes.func.isRequired,
    children: PropTypes.node,
};

/**
 * Wraps a route component with the SDK's withRouter and provides Runway's router context around
 * it. The router's own props (location, navigate, params) stop here: components read
 * useRouter().
 */
export const withRunwayRouter = Component => {
    const Routed = ({ location, navigate, params: _params, ...props }) => createElement(RouterProvider, { location, navigate }, createElement(Component, props));
    Routed.propTypes = {
        location: PropTypes.object.isRequired,
        navigate: PropTypes.func.isRequired,
        params: PropTypes.object,
    };
    const Wrapped = withRouter(Routed);
    Wrapped.displayName = `withRunwayRouter(${Component.displayName || Component.name || 'Component'})`;
    return Wrapped;
};
