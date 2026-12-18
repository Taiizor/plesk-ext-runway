// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useRef } from 'react';
import PropTypes from 'prop-types';
import { withStatusMessages } from '@plesk/plesk-ext-sdk';
import { setLocale } from '../lib/fmt';
import { withRunwayRouter } from '../lib/router';
import { ToastContext } from '../lib/useNotify';
import { usePageTitle } from '../lib/usePageTitle';
import { AnnounceContext, createAnnouncer, useAnnouncer } from './announcer';
import ErrorBoundary from './ErrorBoundary';
import { FOCUS_ANCHOR } from './focus';
import LeaveGuard from './LeaveGuard';
import LiveRegion from './LiveRegion';
import PageState from './PageState';
import { ensureStyles } from './styles';

/**
 * The frame of every Runway page (docs/UI-REDESIGN.md section 9.4): Runway's stylesheet and
 * tokens, the panel's locale for lib/fmt (`locale`: api/context "locale"), the page title when
 * it is data (`title`: lib/usePageTitle), one slot for the navigation, one for a notice, an error
 * boundary around the content, and the page's polite live region (ui/LiveRegion.js), which
 * useAnnounce() and lib/useNotify write to. The announcer comes from withPage(), so that the
 * route component itself can speak; a PageShell that stands alone brings its own.
 * `onRetry` and `resetKeys` are for that boundary: what "Retry" reloads when a part of the
 * content failed to render, and the data the content shows (new data tries the content again by
 * itself). The content area is the page's focus anchor (ui/focus.js).
 * An error in the route component's own render is outside this boundary: withPage() catches it.
 */
const PageShell = ({ title = null, locale = null, nav = null, notice = null, onRetry = null, resetKeys = null, children = null }) => {
    ensureStyles();
    // Before the children render: what they format in this pass is in the panel's language.
    if (locale) {
        setLocale(locale);
    }
    usePageTitle(title);
    const outer = useAnnouncer();
    const own = useRef(null);
    if (!outer && !own.current) {
        own.current = createAnnouncer();
    }
    const anchor = { [FOCUS_ANCHOR]: '' };

    return (
        <AnnounceContext.Provider value={outer || own.current}>
            <div className="rw-page" data-rw-page="">
                {nav ? <div className="rw-page__nav">{nav}</div> : null}
                {notice ? <div className="rw-page__notice">{notice}</div> : null}
                <div className="rw-page__body" tabIndex={-1} {...anchor}>
                    <ErrorBoundary onRetry={onRetry || undefined} resetKeys={resetKeys || undefined}>{children}</ErrorBoundary>
                </div>
                <LiveRegion />
            </div>
        </AnnounceContext.Provider>
    );
};

PageShell.propTypes = {
    title: PropTypes.string,
    locale: PropTypes.string,
    nav: PropTypes.node,
    notice: PropTypes.node,
    onRetry: PropTypes.func,
    resetKeys: PropTypes.array,
    children: PropTypes.node,
};

/**
 * The route component of a page, inside the page's outer error boundary. A page builds most of
 * what it shows in its own render (it derives rows, counts and columns from its requests), and
 * the boundary inside PageShell is rendered by the page, so it cannot catch what the page's own
 * render throws: without this one an unexpected answer leaves the whole page blank. Here it
 * becomes the error state of the page: the plain sentence, the JavaScript message under
 * "Technical details" and "Retry", which mounts the page again and so loads its data again.
 * Every route exports its component through it: `export default withPage(Overview, { backTo: null })`.
 * `backTo`: the route of "Back to applications" in that state; null on the home itself.
 *
 * It is also where a route gets what every page shares (docs/UI-REDESIGN.md section 9.5):
 * Runway's router context from the SDK's withRouter (lib/router.js: useRouter(), useUrlState()),
 * the panel's toasts for lib/useNotify, the announcer of the page's live region, and the leave
 * guard with its question (ui/LeaveGuard.js). The page component gets its own props only
 * (`baseUrl`).
 */
export const withPage = (Page, { backTo = '/overview' } = {}) => {
    const fallback = (error, retry) => (
        <PageShell>
            <PageState state="error" error={error} detailsLang="en" onRetry={retry} backTo={backTo} />
        </PageShell>
    );
    const Route = ({ statusMessages = null, ...props }) => {
        const announcer = useRef(null);
        if (!announcer.current) {
            announcer.current = createAnnouncer();
        }
        return (
            <ToastContext.Provider value={statusMessages}>
                <AnnounceContext.Provider value={announcer.current}>
                    <ErrorBoundary fallback={fallback}>
                        <Page {...props} />
                    </ErrorBoundary>
                    <LeaveGuard />
                </AnnounceContext.Provider>
            </ToastContext.Provider>
        );
    };
    Route.propTypes = {
        statusMessages: PropTypes.object,
    };
    const Wrapped = withRunwayRouter(withStatusMessages(Route));
    Wrapped.displayName = `withPage(${Page.displayName || Page.name || 'Page'})`;
    return Wrapped;
};

export default PageShell;
