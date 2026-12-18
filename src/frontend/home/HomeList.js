// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Heading, Paragraph, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { confirmationList } from '../lib/bulk';
import { number } from '../lib/fmt';
import { isolate } from '../lib/format';
import { filterKey, footerFigures, orderedSelection } from '../lib/home';
import { HOME_HOLD_CHECK_MS } from '../lib/intervals';
import { listView, pollView, selectableIds } from '../lib/overview';
import { useNotify } from '../lib/useNotify';
import ConfirmAction from '../ui/ConfirmAction';
import DisabledReason from '../ui/DisabledReason';
import { pageAnchor } from '../ui/focus';
import { icon } from '../ui/icons';
import Quantity from '../ui/Quantity';
import Time from '../ui/Time';
import { useUid } from '../ui/uid';
import AppList from './AppList';
import AttentionQueue from './AttentionQueue';
import BulkBar from './BulkBar';
import ListFilters, { SearchField } from './ListFilters';
import { addLimitText, BULK_TEXT } from './texts';
import useBulk from './useBulk';
import useRowActions from './useRowActions';
import ViewOptions from './ViewOptions';

/** A row menu of the list is open: the library marks its button (ui/ActionMenu.js). */
const menuOpen = node => Boolean(node && node.querySelector('[data-rw-action="more-actions"][aria-expanded="true"]'));

/** The operations of app/control a row can start: not while an action runs on the row. */
const CONTROL_OPS = ['start', 'restart', 'deploy', 'stop'];

/**
 * Where a focused control of the list area was: {element, region, row}. region: "bulk" (the bulk
 * part of the toolbar), "attention" (a line of the attention queue), "list" (a row), "toolbar",
 * or null; row: the domain id of the row or line.
 */
export const focusContext = element => {
    const within = selector => (element && typeof element.closest === 'function' ? element.closest(selector) : null);
    const line = within('[data-rw-attention-row]');
    const row = within('[data-row]');
    let region = null;
    if (within('[data-rw-bulk]')) {
        region = 'bulk';
    } else if (line) {
        region = 'attention';
    } else if (row) {
        region = 'list';
    } else if (within('[data-rw-toolbar]')) {
        region = 'toolbar';
    }
    let id = null;
    if (line) {
        id = Number(line.getAttribute('data-rw-attention-row'));
    } else if (row) {
        id = Number(row.getAttribute('data-row'));
    }
    return { element, region, row: id };
};

const usable = element => Boolean(element) && element.isConnected && typeof element.focus === 'function' && !element.disabled;
const firstUsable = (area, selectors) => {
    for (const selector of selectors) {
        const found = Array.from(area.querySelectorAll(selector)).filter(usable)[0];
        if (found) {
            return found;
        }
    }
    return null;
};

/**
 * The element that takes the focus for a control of the list area that is gone (docs/UI-REDESIGN.md
 * section 11.1; `context`: focusContext()): the control itself while it is there and usable; for
 * the bulk part "Cancel the rest", else the first bulk operation that can be used, "Show failed",
 * "Select all (N)", any bulk button; for a row or a line of the attention queue the name of that
 * application (in the queue, else in the list); for the toolbar its Refresh ("The list has changed."
 * with its own Refresh goes once it was pressed). null where nothing fits: the caller takes the
 * page's content area then.
 */
export const focusTarget = (area, context) => {
    if (!area || !context) {
        return null;
    }
    if (usable(context.element)) {
        return context.element;
    }
    if (context.region === 'bulk') {
        return firstUsable(area, [
            '[data-rw-bulk] [data-rw-action="bulk-cancel"]',
            '[data-rw-bulk] [data-rw-action^="bulk-"]:not([aria-disabled="true"])',
            '[data-rw-bulk] [data-rw-action="show-failed"]',
            '[data-rw-bulk] [data-rw-action="select-all"]',
            '[data-rw-bulk] button',
        ]);
    }
    if (context.row !== null) {
        return firstUsable(area, (context.region === 'attention' ? [`#rw-row-${context.row}-name-attention`] : []).concat([`#rw-row-${context.row}-name`]));
    }
    if (context.region === 'toolbar') {
        return firstUsable(area, ['[data-rw-toolbar] [data-rw-action="refresh"]']);
    }
    return null;
};

/**
 * The focus contract of the list area (docs/UI-REDESIGN.md section 11.1): a control that the next
 * data takes away while it has the focus (the Start of a row that runs now, "Cancel the rest" when
 * the batch ends, "Select all (N)" once everything is selected) hands the focus to focusTarget()
 * instead of dropping it to the document. Returns `remember()`, the context of the control that has
 * the focus now, for a question that opens (its focusAfterClose).
 */
const useFocusKeeper = ref => {
    const last = useRef(null);
    useEffect(() => {
        const node = ref.current;
        if (!node) {
            return undefined;
        }
        // The questions are dialogs of their own: focus inside them is not a place in the list.
        const record = event => {
            const target = event.target;
            if (target && typeof target.closest === 'function' && !target.closest('[role="dialog"]')) {
                last.current = focusContext(target);
            }
        };
        node.addEventListener('focusin', record);
        return () => node.removeEventListener('focusin', record);
    }, [ref]);
    // After every render: is the control that had the focus gone with it?
    useLayoutEffect(() => {
        const context = last.current;
        if (!context || !context.element || context.element.isConnected) {
            return;
        }
        const doc = context.element.ownerDocument;
        const active = doc.activeElement;
        const nowhere = !active || active === doc.body || active === doc.documentElement || !active.isConnected;
        if (!nowhere) {
            // The focus has a place: a question holds it (it brings it back), or the user moved it.
            if (!(typeof active.closest === 'function' && active.closest('[role="dialog"]'))) {
                last.current = null;
            }
            return;
        }
        last.current = null;
        const target = focusTarget(ref.current, context) || pageAnchor(doc);
        if (target) {
            target.focus();
        }
    });
    return useCallback(() => last.current, []);
};

/**
 * The data the list shows: the latest answer, except while a row menu or a question is open, when
 * the rows stay as they were (a menu must not lose its row under the pointer); the latest answer
 * follows as soon as they are closed.
 */
const useSteadyApps = (apps, held) => {
    const [shown, setShown] = useState(apps);
    const latest = useRef(apps);
    latest.current = apps;
    useEffect(() => {
        if (shown === apps) {
            return undefined;
        }
        if (!held()) {
            setShown(apps);
            return undefined;
        }
        const timer = setInterval(() => {
            if (!held()) {
                clearInterval(timer);
                setShown(latest.current);
            }
        }, HOME_HOLD_CHECK_MS);
        return () => clearInterval(timer);
    }, [apps, shown, held]);
    return shown;
};

/**
 * The list part of the home (docs/UI-REDESIGN.md section 2.3): the toolbar (bulk actions, search,
 * View options, Refresh; the filters), the list, its footer ("Applications: N", the CPU and memory
 * of every application for administrators, "Updated ..." and the pagination), the row actions and
 * the questions they ask. `addLimit`: the application limit that every free domain has reached
 * (lib/home.js addShortcut()), which disables the toolbar's "Add application" with its reason.
 *
 * Liveness: a poll updates the cells and never the order or the page of the rows (lib/overview.js
 * pollView()); when a fresh sort would give another list, "The list has changed." with "Refresh"
 * says so. The list sorts again on Refresh and on a change of sort, filters or search, and not
 * while a selection exists or a batch runs. While a row menu or a question is open the rows stay
 * as they are.
 *
 * The area is a section with the heading "Applications" (a heading to jump to). The focus is not
 * dropped (useFocusKeeper()): a question gives it back to the control that opened it or, when that
 * is gone, to the place focusTarget() names; after a confirmed bulk action that is "Cancel the
 * rest", after the batch the first bulk operation that can be used.
 */
const HomeList = ({
    home, list, links, single = false, onAdd = null, addHidden = false, addLimit = null,
}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { api, apps, runtimes, isAdmin, prefs, overview } = home;
    const { url } = list;
    const ref = useRef(null);
    const [selected, setSelected] = useState([]);
    const [only, setOnly] = useState(null);
    const [ask, setAsk] = useState(null);
    const headingId = useUid('home-list');
    const lockedId = useUid('home-bulk-locked');
    const remember = useFocusKeeper(ref);
    // The control that opened a question: the focus goes back there, or to its replacement.
    const opener = useRef(null);
    const afterQuestion = useCallback(() => focusTarget(ref.current, opener.current), []);
    // The list shows the failed rows: the toast that offered them has done its work (section 2.3).
    const dismissFailedToast = useRef(null);
    const showFailed = useCallback(ids => {
        setOnly(ids);
        if (dismissFailedToast.current) {
            dismissFailedToast.current();
        }
    }, []);
    const bulk = useBulk({
        api,
        onFinished: result => {
            // The failed ones stay selected for another try, and so do the ones a stopped batch did
            // not reach (it can go on with them); the others are done.
            setSelected(result.failedResults.map(item => item.id).concat(result.remaining || []));
            overview.refresh();
        },
        onShowFailed: showFailed,
    });
    dismissFailedToast.current = bulk.dismissToast;
    const rows = useRowActions({ api, prefs, onChanged: () => overview.refresh(), forget: bulk.forget });
    const held = useCallback(() => Boolean(rows.confirm || ask) || menuOpen(ref.current), [rows.confirm, ask]);
    const shown = useSteadyApps(apps, held);
    const locale = home.context.data ? home.context.data.locale : null;
    const options = useMemo(() => ({ runtimes, locale, pageSize: prefs.values.pageSize, only }), [runtimes, locale, prefs.values.pageSize, only]);
    const query = useMemo(() => ({ ...url, runtime: url.runtime || '', toolchain: url.toolchain || '', owner: url.owner || '', per: url.per || prefs.values.pageSize }),
        [url, prefs.values.pageSize]);

    // The order of the rows: set by the first answer, a change of the query, and Refresh.
    const [order, setOrder] = useState(null);
    const sortKey = JSON.stringify([filterKey(url), url.sort, url.dir, query.per, only]);
    const sortNow = useCallback(() => setOrder(listView(shown, query, options).order), [shown, query, options]);
    const [sortAgain, setSortAgain] = useState(0);
    useEffect(() => {
        if (overview.data) {
            sortNow();
        }
    // A poll must not re-sort: only the query, the first answer and Refresh do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sortKey, sortAgain, Boolean(overview.data)]);
    const view = order ? pollView(order, shown, query, options) : listView(shown, query, options);

    // A new filter or search is another set of rows: the selection goes, and so does "Show failed".
    const filters = filterKey(url);
    const firstFilters = useRef(filters);
    useEffect(() => {
        if (firstFilters.current !== filters) {
            firstFilters.current = filters;
            setSelected([]);
            setOnly(null);
        }
    }, [filters]);
    const selectedRows = orderedSelection(selected, view.rows);
    const matching = selectableIds(view).length;
    const announced = useRef(0);
    useEffect(() => {
        if (announced.current !== selectedRows.length) {
            announced.current = selectedRows.length;
            notify.announce(translate('Overview.selectedCount', { count: number(selectedRows.length) }));
        }
    }, [selectedRows.length, notify, translate]);

    const refresh = () => {
        const reloading = home.refresh();
        // Sorts again with what the click brought, unless rows are selected or a batch runs.
        Promise.resolve(reloading).then(() => {
            if (!selected.length && !bulk.run) {
                setSortAgain(value => value + 1);
            }
        });
    };
    const clearFilters = () => {
        setOnly(null);
        list.clear();
    };
    const loadingIds = rows.busy.concat(bulk.run ? bulk.run.inflight : []);
    const onAction = (id, row) => {
        if (CONTROL_OPS.indexOf(id) !== -1 && loadingIds.indexOf(row.domainId) !== -1) {
            // An action of this page runs on the row (its own, or the chunk of a batch in flight).
            return;
        }
        if (id === 'open') {
            links.go(links.page(row));
        } else if (id === 'logs') {
            links.go(links.logs(row));
        } else if (id === 'open-site') {
            if (row.appUrl && typeof window !== 'undefined') {
                window.open(row.appUrl, '_blank', 'noopener,noreferrer');
            }
        } else {
            opener.current = remember();
            rows.act(id, row);
        }
    };
    const errors = { ...bulk.errors, ...rows.errors };
    const selectable = !single && url.state !== 'notsetup';
    const figures = isAdmin ? footerFigures(home.metrics.data) : null;

    const toolbar = single ? null : (
        <div className="rw-home-toolbar" data-rw-toolbar="">
            <div className="rw-home-toolbar__row">
                {selectable ? (
                    <BulkBar
                        selectedCount={selectedRows.length}
                        matching={matching}
                        run={bulk.run}
                        lockedId={lockedId}
                        failedCount={bulk.failedIds.length}
                        showingFailed={Boolean(only)}
                        onOp={op => {
                            opener.current = remember();
                            setAsk({ op, rows: selectedRows });
                        }}
                        onSelectAll={() => setSelected(selectableIds(view))}
                        onClear={() => setSelected([])}
                        onCancel={bulk.cancel}
                        onShowFailed={() => showFailed(bulk.failedIds)}
                    />
                ) : null}
                <div className="rw-home-toolbar__end">
                    {addHidden || !onAdd ? null : (
                        // A primary action: its reason is visible text (section 8.8), as on the shortcut card.
                        <DisabledReason visible reason={addLimit === null ? null : <Translate {...addLimitText(isAdmin, addLimit)} />}>
                            <Button intent="primary" className="rw-target" icon={icon('add')} onClick={addLimit === null ? onAdd : undefined} data-rw-action="add-application">
                                <Translate content="Home.add.action" />
                            </Button>
                        </DisabledReason>
                    )}
                    <SearchField value={url.q} onChange={value => list.change({ q: value })} />
                    <ViewOptions prefs={prefs} serverSetup={isAdmin} />
                    <Button ghost className="rw-target" icon={icon('refresh')} state={overview.isRefreshing ? 'loading' : undefined} onClick={refresh} data-rw-action="refresh">
                        <Translate content="Common.refresh" />
                    </Button>
                </div>
            </div>
            <ListFilters view={view} url={url} runtimes={runtimes} onChange={list.change} />
            {view.changed ? (
                <div className="rw-home-changed" data-rw-changed="">
                    <span><Translate content="Home.changed" /></span>
                    <Button ghost className="rw-target" onClick={refresh} data-rw-action="refresh-changed"><Translate content="Common.refresh" /></Button>
                </div>
            ) : null}
            {url.state === 'notsetup' ? (
                <p className="rw-home-hint"><Translate content="Home.add.choose" /></p>
            ) : null}
        </div>
    );

    const footer = (
        <Fragment>
            {/* The rows the list holds over all its pages (the filter, the search, "Show failed"); the domains of "Not set up" are no applications, and their filter counts them. */}
            {url.state === 'notsetup' ? null : (
                <span data-rw-count={String(view.total)}><Translate content="Home.count.applications" params={{ count: number(view.total) }} /></span>
            )}
            {figures && figures.cpu !== null ? (
                <span className="rw-home-footer__figure">
                    <span className="rw-secondary"><Translate content="Overview.loadCpu" /></span>
                    <Quantity value={figures.cpu} unit="percent" />
                </span>
            ) : null}
            {figures && figures.memory !== null ? (
                <span className="rw-home-footer__figure">
                    <span className="rw-secondary"><Translate content="Overview.loadMemory" /></span>
                    <Quantity value={figures.memory} unit="bytes" />
                </span>
            ) : null}
            {overview.updatedAt ? (
                <span className="rw-secondary" data-rw-updated="">
                    <Translate content="Ui.updated" params={{ time: <Time value={overview.updatedAt} mode="relative" /> }} />
                </span>
            ) : null}
            {overview.error && overview.data ? (
                <span className="rw-home-footer__stale" data-rw-stale="">
                    <Translate content="Home.stale" />
                </span>
            ) : null}
        </Fragment>
    );

    const askList = ask ? confirmationList(ask.rows) : null;
    const askText = ask ? BULK_TEXT[ask.op] : null;
    const confirm = rows.confirm;
    const confirmName = confirm ? isolate(confirm.row.displayName || confirm.row.domain) : '';
    return (
        <section ref={ref} className="rw-home-list-area" aria-labelledby={single ? undefined : headingId}>
            {single ? null : (
                <Heading level={2} className="rw-home-list-area__title" id={headingId}><Translate content="Nav.applications" /></Heading>
            )}
            {single ? null : (
                <AttentionQueue
                    apps={shown}
                    isAdmin={isAdmin}
                    busy={loadingIds}
                    links={links}
                    onStart={row => rows.act('start', row)}
                    onShowAll={() => list.change({ state: 'attention' })}
                    locale={locale}
                />
            )}
            <AppList
                view={view}
                query={query}
                runtimes={runtimes}
                selected={selectable ? selected : []}
                onSelect={selectable ? (next => (bulk.run ? null : setSelected(next))) : null}
                lockedBy={bulk.run ? lockedId : null}
                loadingIds={loadingIds}
                rowErrors={errors}
                links={links}
                onAction={onAction}
                onSort={(sort, dir) => list.change({ sort, dir })}
                onPage={list.page}
                onPerPage={per => {
                    prefs.set('pageSize', per);
                    list.change({ per: null });
                }}
                onClearFilters={clearFilters}
                toolbar={toolbar}
                footer={single ? null : footer}
                paged={!single}
            />
            <ConfirmAction
                isOpen={Boolean(ask)}
                title={askText ? <Translate content={askText.title} /> : ''}
                intent={ask && ask.op !== 'start' ? 'danger' : 'primary'}
                confirmLabel={askText ? <Translate content={askText.action} /> : ''}
                details={ask ? (
                    <div className="rw-home-confirm" data-rw-bulk-confirm={ask.op}>
                        <Paragraph><Translate content="Home.count.applications" params={{ count: number(askList.count) }} /></Paragraph>
                        <Paragraph><Translate content={askText.body} /></Paragraph>
                        <ul className="rw-confirm__list">
                            {askList.names.map(name => <li key={name}><bdi>{name}</bdi></li>)}
                        </ul>
                        {askList.more ? <Paragraph><Translate content="Home.bulk.more" params={{ count: number(askList.more) }} /></Paragraph> : null}
                    </div>
                ) : null}
                onConfirm={() => {
                    const target = ask;
                    setAsk(null);
                    bulk.start(target.op, target.rows.map(row => row.domainId));
                }}
                onClose={() => setAsk(null)}
                focusAfterClose={afterQuestion}
            />
            <ConfirmAction
                isOpen={Boolean(confirm)}
                title={confirm && confirm.kind === 'stop'
                    ? <Translate content="Domain.confirm.stopTitle" />
                    : (confirm && confirm.op === 'deploy'
                        ? <Translate content="Confirm.deploy.title" params={{ domain: confirmName }} />
                        : <Translate content="Confirm.restart.title" params={{ domain: confirmName }} />)}
                target={confirm && confirm.kind === 'stop' ? <bdi>{confirm.row.displayName || confirm.row.domain}</bdi> : null}
                consequences={confirm && confirm.kind === 'stop'
                    ? [<Translate key="stop" content="Domain.confirm.stop" />, <Translate key="persists" content="Domain.confirm.stopPersists" />]
                    : <Translate content="Confirm.restart.body" />}
                confirmLabel={confirm && confirm.op === 'stop' ? <Translate content="Domain.actions.stop" />
                    : (confirm && confirm.op === 'deploy' ? <Translate content="Domain.actions.deploy" /> : <Translate content="Domain.actions.restart" />)}
                intent={confirm && confirm.kind === 'stop' ? 'danger' : 'primary'}
                dontAskAgain={Boolean(confirm && confirm.kind === 'restart')}
                busy={Boolean(confirm && rows.busy.indexOf(confirm.row.domainId) !== -1)}
                onConfirm={rows.confirmed}
                onClose={rows.dismiss}
                focusAfterClose={afterQuestion}
            />
        </section>
    );
};

HomeList.propTypes = {
    home: PropTypes.object.isRequired,
    list: PropTypes.shape({ url: PropTypes.object.isRequired, change: PropTypes.func.isRequired, page: PropTypes.func.isRequired, clear: PropTypes.func.isRequired }).isRequired,
    links: PropTypes.shape({ page: PropTypes.func.isRequired, logs: PropTypes.func.isRequired, go: PropTypes.func.isRequired }).isRequired,
    single: PropTypes.bool,
    onAdd: PropTypes.func,
    addHidden: PropTypes.bool,
    addLimit: PropTypes.number,
};

export default HomeList;
