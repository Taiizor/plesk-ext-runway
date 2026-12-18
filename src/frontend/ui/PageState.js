// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useEffect } from 'react';
import PropTypes from 'prop-types';
import {
    Button, ContentLoader, RouterLink, Skeleton, SkeletonTabs, SkeletonText, StatusMessage, Translate, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { useAnnounce } from './announcer';
import { icon } from './icons';
import { NoticeBody } from './InlineNotice';

/** Error codes (ApiError.code) that mean "you may not do this" and "there is no such thing". */
const DENIED_CODES = ['access_denied'];
const NOT_FOUND_CODES = ['access_denied', 'not_found', 'no_domain'];

/**
 * The state of a page from its requests. `ready`: the data the page cannot do without is there;
 * `loading`: a request for it runs; `error`: the last one failed; `denied`: the page is not for
 * this user (a customer on an administrator page); `object`: the page shows one object (a
 * domain), so a refusal means "not found or not yours". A retry that runs shows as loading.
 * Requests that have ended without the data and without an error (an empty answer) are an error
 * too: the skeleton stands for a request that runs, never for one that is over.
 */
export const pageStateOf = ({ ready = false, loading = false, error = null, denied = false, object = false }) => {
    const code = error && error.code ? error.code : null;
    if (denied || (!object && DENIED_CODES.includes(code))) {
        return 'denied';
    }
    if (ready) {
        return 'ready';
    }
    if (loading) {
        return 'loading';
    }
    return object && NOT_FOUND_CODES.includes(code) ? 'notFound' : 'error';
};

// The library has skeletons since 3.28; an older panel gets the library's loader instead.
const hasSkeleton = () => Boolean(Skeleton && SkeletonText);

const Bar = () => (
    <div className="rw-skeleton-bar">
        <Skeleton width={120} height={28} />
        <Skeleton width={96} height={28} />
    </div>
);

const Rows = ({ count = 5 }) => (
    <div className="rw-skeleton-rows">
        {Array.from({ length: count }).map((_, index) => (
            <div key={index} className="rw-skeleton-row">
                <SkeletonText lines={2} />
                <SkeletonText lines={1} />
                <SkeletonText lines={1} />
            </div>
        ))}
    </div>
);

Rows.propTypes = {
    count: PropTypes.number,
};

const Cards = ({ count = 4 }) => (
    <div className="rw-grid">
        {Array.from({ length: count }).map((_, index) => (
            <div key={index} className="rw-card rw-skeleton-card">
                <Skeleton width={140} height={16} />
                <SkeletonText lines={2} />
            </div>
        ))}
    </div>
);

Cards.propTypes = {
    count: PropTypes.number,
};

const Fields = ({ count = 4 }) => (
    <div className="rw-stack rw-stack--loose">
        {Array.from({ length: count }).map((_, index) => (
            <div key={index} className="rw-skeleton-field">
                <Skeleton width={160} height={14} />
                <Skeleton height={28} />
            </div>
        ))}
    </div>
);

Fields.propTypes = {
    count: PropTypes.number,
};

const Tabs = () => (SkeletonTabs ? <SkeletonTabs count={4} /> : <Bar />);

const Hero = () => (
    <div className="rw-card rw-skeleton-card">
        <Skeleton width={220} height={20} />
        <SkeletonText lines={2} />
    </div>
);

/** The skeleton of each kind of page: its bars, then five list rows, cards or fields. */
const SKELETONS = {
    rows: () => [<Rows key="rows" />],
    list: () => [<Bar key="bar" />, <Rows key="rows" />],
    cards: () => [<Bar key="bar" />, <Cards key="cards" />, <Rows key="rows" count={3} />],
    form: () => [<Bar key="bar" />, <Tabs key="tabs" />, <Fields key="fields" />],
    app: () => [<Hero key="hero" />, <Tabs key="tabs" />, <Cards key="cards" count={3} />],
    // The application page in simple mode: the hero and the groups of cards, no tab strip.
    appSimple: () => [<Hero key="hero" />, <Cards key="tasks" count={4} />, <Cards key="cards" count={4} />],
    // The home: four shortcuts, the list toolbar and five rows (docs/UI-REDESIGN.md section 2.3).
    home: () => [<Cards key="cards" count={4} />, <Bar key="bar" />, <Rows key="rows" />],
};

const BackLink = ({ to }) => (
    <Button className="rw-target" component={RouterLink} to={to} icon={icon('back')} data-rw-nav="overview">
        <Translate content="Ui.backToApplications" />
    </Button>
);

BackLink.propTypes = {
    to: PropTypes.string.isRequired,
};

/**
 * What a page shows instead of its content (docs/UI-REDESIGN.md sections 8.1 and 8.3):
 *   loading   the skeleton of the page (`skeleton`: "rows", "list", "cards", "form", "app", "appSimple", "home" or a node); the
 *             container is aria-busy, the skeleton is hidden from assistive technology and
 *             "Loading..." is announced once. Never the empty view.
 *   error     a plain sentence with "Retry" and "Back to applications". A message that is known
 *             to be in the user's language (the client's own, or a server message with a code)
 *             is shown; any other server message is folded under "Technical details".
 *   denied    "This page is for server administrators." with a way back.
 *   notFound  "This domain was not found or you cannot manage it." with a way back.
 *   ready     the children.
 * `backTo`: the route of "Back to applications"; null on the home itself. `title`: the sentence
 * of the state, when the page has a more exact one than the state's own ("Choose an
 * application"); `text`: a sentence under it; `actions`: further ways on, after the way back
 * ("Add an application"). `detailsLang`: "en" when the error is known to be English (a JavaScript
 * error).
 */
const PageState = ({
    state, skeleton = 'list', error = null, detailsLang = null, onRetry = null, backTo = '/overview', title = null, text = null, actions = null, children = null,
}) => {
    const translate = useTranslate();
    const announce = useAnnounce();
    const loading = state === 'loading';
    useEffect(() => {
        if (!loading || !announce) {
            return undefined;
        }
        // Said once per loading phase and taken back when it ends: the region must not still
        // say "Loading..." over a page that is there, has failed or is not for this user.
        return announce(translate('Common.loading'));
    // The texts and the announcer do not change what was said.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading]);

    if (state === 'ready') {
        return children;
    }
    const back = backTo ? <BackLink to={backTo} /> : null;
    if (loading) {
        const shape = typeof skeleton === 'string' ? (SKELETONS[skeleton] || SKELETONS.list)() : skeleton;
        return (
            <div className="rw-state" aria-busy="true" data-rw-state="loading">
                {hasSkeleton() ? (
                    <div className="rw-state__skeleton" aria-hidden="true">{shape}</div>
                ) : (
                    <div aria-hidden="true"><ContentLoader /></div>
                )}
                {/* Outside a PageShell there is no live region to announce through. */}
                {announce ? null : <span className="rw-visually-hidden" role="status"><Translate content="Common.loading" /></span>}
            </div>
        );
    }
    if (state === 'denied' || state === 'notFound') {
        return (
            <div className="rw-state" data-rw-state={state}>
                <StatusMessage intent={state === 'denied' ? 'info' : 'warning'}>
                    <NoticeBody
                        title={title || (state === 'denied' ? <Translate content="Ui.adminOnly" /> : <Translate content="Ui.notFound" />)}
                        actions={back || actions ? <Fragment>{back}{actions}</Fragment> : null}
                    >
                        {text}
                    </NoticeBody>
                </StatusMessage>
            </div>
        );
    }
    return (
        <div className="rw-state" data-rw-state="error">
            <StatusMessage intent="danger">
                <NoticeBody title={title || <Translate content="Common.loadFailed" />} error={error} detailsLang={detailsLang} onRetry={onRetry} actions={back} />
            </StatusMessage>
        </div>
    );
};

PageState.propTypes = {
    state: PropTypes.oneOf(['loading', 'error', 'denied', 'notFound', 'ready']).isRequired,
    skeleton: PropTypes.oneOfType([PropTypes.oneOf(['rows', 'list', 'cards', 'form', 'app', 'appSimple', 'home']), PropTypes.node]),
    error: PropTypes.object,
    detailsLang: PropTypes.string,
    onRetry: PropTypes.func,
    backTo: PropTypes.string,
    title: PropTypes.node,
    text: PropTypes.node,
    actions: PropTypes.node,
    children: PropTypes.node,
};

export default PageState;
