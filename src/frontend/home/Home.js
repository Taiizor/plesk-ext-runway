// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { describeRow } from '../lib/appStatus';
import { taskTarget } from '../lib/actions';
import { addShortcut, homeState, singleDomain } from '../lib/home';
import { useRouter } from '../lib/router';
import { runtimesReady } from '../lib/serverCards';
import EmptyState from '../ui/EmptyState';
import { pageAnchor, returnFocus } from '../ui/focus';
import { icon } from '../ui/icons';
import InlineNotice from '../ui/InlineNotice';
import PageState, { pageStateOf } from '../ui/PageState';
import FirstRun from './FirstRun';
import HomeList from './HomeList';
import TaskShortcuts from './TaskShortcuts';
import useListQuery from './useListQuery';

/** Plesk's own "Add Domain" (a page of the panel, outside Runway): where an administrator creates one. */
export const ADD_DOMAIN_URL = '/admin/domain/add-domain';

/** The address of a target of taskTarget() (lib/actions.js, which exports the one of lib/targets.js). */
export const targetHref = target => {
    if (!target) {
        return '/overview';
    }
    const search = new URLSearchParams();
    Object.keys(target.query || {}).forEach(name => {
        const value = target.query[name];
        if (value !== null && value !== undefined && value !== '') {
            search.set(name, String(value));
        }
    });
    const text = search.toString();
    return `${target.path}${text ? `?${text}` : ''}`;
};

/**
 * Where the focus goes after "Hide shortcuts" took the row and itself away (docs/UI-REDESIGN.md
 * section 11.1): to the toolbar's "Add application", which takes the place of the shortcut, else to
 * the page's content area.
 */
export const afterShortcutsHidden = () => {
    const add = typeof document === 'undefined' ? null : document.querySelector('[data-rw-toolbar] [data-rw-action="add-application"]');
    return add && !add.disabled ? add : pageAnchor();
};

/** The log a row's "View logs" opens: the build log after a failed deployment, the one process that is down. */
const logParams = row => {
    const d = describeRow(row);
    return d.nextStep && d.nextStep.task === 'logs' ? (d.nextStep.params || null) : null;
};

/**
 * The Runway home (docs/UI-REDESIGN.md section 2.3) below the navigation: the state of the page,
 * the task shortcuts, the attention queue, the list with its toolbar, or the first-run steps, and
 * "There are no domains ..." where there is nothing to list. The links of the page follow the
 * account's mode through taskTarget() of lib/actions.js and its stage table (section 12.7): until the
 * wizard exists, "Add application" filters the list to the domains without an application.
 */
const Home = ({ home }) => {
    const router = useRouter();
    const { context, isAdmin, prefs, overview, apps } = home;
    const list = useListQuery({ userKey: context.data && typeof context.data.userKey === 'string' ? context.data.userKey : null });
    const mode = prefs.values.view;
    // The watch of the focus after "Hide shortcuts" ends with the page.
    const focusWatch = useRef(null);
    useEffect(() => () => {
        if (focusWatch.current) {
            focusWatch.current();
        }
    }, []);
    const links = useMemo(() => ({
        page: row => targetHref(taskTarget(row.configured ? 'open' : 'setup', mode, { siteId: row.domainId })),
        logs: (row, params = null) => targetHref(taskTarget('logs', mode, { siteId: row.domainId, params: params || logParams(row) })),
        go: to => (router ? router.go(to) : null),
    }), [mode, router]);
    const go = {
        add: () => {
            const target = taskTarget('add', mode);
            if (target && target.path === '/overview') {
                list.change(target.query);
            } else {
                links.go(targetHref(target));
            }
        },
        attention: () => list.change({ state: 'attention' }),
        open: row => links.go(links.page(row)),
        runtime: () => links.go('/toolchains?task=install'),
        server: () => links.go('/settings'),
    };

    // The list waits for the context too, so that what comes above it never moves it once shown.
    const state = pageStateOf({
        ready: Boolean(overview.data && (context.data || !context.loading)),
        loading: overview.isLoading || context.loading,
        error: overview.error,
    });
    const errors = overview.data && Array.isArray(overview.data.errors) ? overview.data.errors.filter(Boolean) : [];
    const kind = homeState(apps);
    const single = singleDomain(apps, isAdmin);
    const add = addShortcut(apps);
    const shortcutsShown = !single && prefs.values.homeShortcuts !== 'hidden';
    const ready = runtimesReady(home.toolchains.data);

    let content;
    if (kind === 'noDomains') {
        content = (
            <div className="rw-home-empty" data-rw-empty="noDomains">
                <EmptyState
                    title={<Translate content="Overview.noDomainsTitle" />}
                    text={<Translate content="Overview.noDomains" />}
                    action={isAdmin ? (
                        <Button className="rw-target" component="a" href={ADD_DOMAIN_URL} icon={icon('add')} data-rw-action="add-domain">
                            <Translate content="Home.addDomain" />
                        </Button>
                    ) : null}
                />
            </div>
        );
    } else {
        content = [
            shortcutsShown && kind === 'list' ? (
                <TaskShortcuts
                    key="shortcuts"
                    isAdmin={isAdmin}
                    apps={apps}
                    server={home.server.data && home.server.data.server ? home.server.data.server : null}
                    update={home.update.data || null}
                    toolchains={home.toolchains.data || null}
                    settings={home.settings.data || null}
                    prefs={prefs.values}
                    failed={{ settings: Boolean(home.settings.error), toolchains: Boolean(home.toolchains.error) }}
                    go={go}
                    onHide={() => {
                        prefs.set('homeShortcuts', 'hidden');
                        if (focusWatch.current) {
                            focusWatch.current();
                        }
                        focusWatch.current = returnFocus(afterShortcutsHidden);
                    }}
                />
            ) : null,
            kind === 'firstRun' ? (
                <FirstRun key="first" isAdmin={isAdmin} ready={isAdmin ? ready : null} onAdd={go.add} onInstall={go.runtime} addLimit={add.limit} />
            ) : null,
            kind === 'list' || list.url.state === 'notsetup' ? (
                <HomeList
                    key="list"
                    home={home}
                    list={list}
                    links={links}
                    single={single}
                    onAdd={!shortcutsShown && !add.hidden && !single ? go.add : null}
                    addHidden={add.hidden}
                    addLimit={add.limit}
                />
            ) : null,
        ];
    }

    return (
        <div className="rw-home" data-rw-home={kind}>
            {errors.length ? (
                <InlineNotice intent="warning" title={<Translate content="Overview.helperErrors" />} details={errors.join('\n')} detailsLang="en" />
            ) : null}
            <PageState state={state} skeleton="home" error={overview.error} onRetry={() => home.refresh()} backTo={null}>
                {content}
            </PageState>
        </div>
    );
};

Home.propTypes = {
    home: PropTypes.object.isRequired,
};

export default Home;
