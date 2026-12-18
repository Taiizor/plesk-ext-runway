// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Checkbox, List, Pagination, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { describeRow, rowActions } from '../lib/appStatus';
import { isolate } from '../lib/format';
import { columnsFor, LIST_WIDTHS, mergeSelection, pageSelection, rowMenu } from '../lib/home';
import { PAGE_SIZES } from '../lib/overview';
import ActionMenu from '../ui/ActionMenu';
import EmptyState from '../ui/EmptyState';
import { controlId, MemoryCell, NameCell, nameId, NextStep, RuntimeText, StatusCell } from './RowCells';
import { ACTION_TEXT } from './texts';

/** The operations of a row that change it (lib/home.js rowMenu()): blocked while an action runs on the row. */
const CONTROL_OPS = ['start', 'restart', 'deploy', 'stop'];

/** The sort of a column, as the list's `sortColumn`: the columns carry the names of the sorts. */
const SORTABLE = ['name', 'state', 'runtime', 'memory'];

/** The width of the list, followed as it changes (null where the browser cannot measure). */
const useWidth = ref => {
    const [width, setWidth] = useState(null);
    useEffect(() => {
        const node = ref.current;
        if (!node || typeof window === 'undefined' || typeof window.ResizeObserver !== 'function') {
            return undefined;
        }
        const observer = new window.ResizeObserver(entries => {
            const box = entries[0] && entries[0].contentRect;
            if (box) {
                setWidth(Math.round(box.width));
            }
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, [ref]);
    return width;
};

/**
 * The application list of the home (docs/UI-REDESIGN.md section 2.3) on the library's List: its
 * sorting, its selection (the header checkbox selects the page), cards below 768 px of list
 * width, a spinner in the selection cell of a row an action runs on, and its empty view for a
 * filter without result. The columns drop by priority as the list gets narrower: Memory below
 * 1100 px, Runtime (under the name then) below 900 px. The footer holds `footer` (the count and
 * the figures) and the library's Pagination.
 *
 * The library gets the rows of the page only (500 rows are never rendered at once), and with
 * them it cannot do its two-level selection: its "Select all items on page" and the check of the
 * header take the rows of page N from the data it was given by counting from row (N - 1) x 25,
 * and its "Deselect all" reaches the page the same way as unticking one row. So the selection
 * over every page is Runway's: `selected` holds domain ids, the library gets the part of the
 * current page, and "Select all (N)" and "Clear" are buttons of the toolbar (home/BulkBar.js).
 * The library's own header (its count and its pagination) is left out for the same reason: it
 * counts the selection of the page. Without `onSelect` the list has no selection (a single
 * domain, the domains without an application). The checkboxes have Runway's names: "Select all
 * on this page" in the header (it selects the rows the page shows; "Select all (N)" of the toolbar
 * selects every page) and "Select <domain>" in a row; the other texts of the library (the sort
 * buttons, the pagination, the empty view) are translated in Runway's locale files under the
 * library's keys (lib/libraryTexts.js). `lockedBy`: while a bulk action runs the selection cannot
 * change; the checkboxes say so (aria-disabled, described by the element with that id, which shows
 * the reason) and a click does not tick them. `loadingIds` are the rows an action runs on: their
 * Start and Restart show a spinner and their menu says why its operations cannot be used.
 */
const AppList = ({
    view, query, runtimes = [], selected = [], onSelect = null, lockedBy = null, loadingIds = [], rowErrors = {},
    links, onAction, onSort, onPage, onPerPage, onClearFilters, toolbar = null, footer = null, paged = true,
}) => {
    const translate = useTranslate();
    const ref = useRef(null);
    const width = useWidth(ref);
    const shown = columnsFor(width);
    const pageIds = view.pageRows.filter(row => row.configured).map(row => row.domainId);
    const busy = id => loadingIds.indexOf(id) !== -1;
    const describeOf = row => describeRow(row);

    const menu = (row, d) => rowMenu(row, d).map(id => ({
        key: id,
        label: <Translate content={ACTION_TEXT[id]} />,
        intent: id === 'stop' ? 'danger' : undefined,
        onClick: () => onAction(id, row),
        disabledReason: CONTROL_OPS.indexOf(id) !== -1 && busy(row.domainId) ? <Translate content="Home.row.busy" /> : null,
    }));

    const columns = [
        {
            key: 'name',
            type: 'title',
            sortable: true,
            title: <Translate content="Domain.log_app" />,
            render: row => <NameCell row={row} to={links.page(row)} runtimes={runtimes} withRuntime={!shown.runtime} />,
        },
        {
            key: 'state',
            sortable: true,
            title: <Translate content="Overview.columnStatus" />,
            render: row => <StatusCell row={row} describe={describeOf(row)} busy={busy(row.domainId)} error={rowErrors[row.domainId] || null} />,
        },
        shown.runtime ? {
            key: 'runtime',
            sortable: true,
            title: <Translate content="Overview.columnRuntime" />,
            render: row => <RuntimeText row={row} runtimes={runtimes} />,
        } : null,
        shown.memory ? {
            key: 'memory',
            sortable: true,
            title: <Translate content="Overview.columnMemory" />,
            render: row => (row.configured ? <MemoryCell row={row} describe={describeOf(row)} /> : null),
        } : null,
        {
            // A column of its own, not the library's "actions" type: in the card layout that is a
            // 28 px box at the corner of the card, too small for the next step and the menu.
            key: 'next',
            title: <Translate content="Ui.nextStep" />,
            render: row => {
                const d = describeOf(row);
                return (
                    <span className="rw-home-next-cell">
                        <NextStep row={row} actions={rowActions(row)} busy={busy(row.domainId)} links={links} onAction={onAction} />
                        {row.configured ? (
                            <ActionMenu
                                actions={menu(row, d)}
                                iconRole="rowMenu"
                                ariaLabel={translate('Ui.more')}
                                buttonId={controlId(row, 'menu')}
                                labelledBy={nameId(row)}
                            />
                        ) : null}
                    </span>
                );
            },
        },
    ].filter(Boolean);

    // While a bulk action runs: not disabled (a disabled checkbox cannot say why), but marked,
    // described by the reason, and a click leaves it as it is.
    const locked = lockedBy ? { 'aria-disabled': 'true', 'aria-describedby': lockedBy, onClick: event => event.preventDefault() } : {};
    const selection = onSelect ? {
        selection: pageSelection(selected, pageIds),
        onSelectionChange: next => (lockedBy ? null : onSelect(mergeSelection(selected, pageIds, next))),
        renderSelectionCheckbox: (props, row) => (row ? (
            <Checkbox
                {...props}
                inputProps={{ ...(props.inputProps || {}), ...locked, id: controlId(row, 'select'), 'aria-label': translate('Overview.selectRow', { domain: isolate(row.displayName || row.domain) }) }} // eslint-disable-line react/prop-types
            />
        ) : (
            <Checkbox
                {...props}
                inputProps={{ ...(props.inputProps || {}), ...locked, 'aria-label': translate('Home.bulk.selectPage') }} // eslint-disable-line react/prop-types
            />
        )),
    } : {};
    const sortColumn = SORTABLE.indexOf(query.sort) !== -1 ? query.sort : undefined;

    return (
        <div ref={ref} className="rw-home-list" data-rw-list="">
            <List
                columns={columns}
                data={view.pageRows}
                rowKey="domainId"
                rowProps={row => ({ 'data-row': String(row.domainId) })}
                sortColumn={sortColumn}
                sortDirection={query.dir === 'desc' ? 'DESC' : 'ASC'}
                onSortChange={({ sortColumn: column, sortDirection }) => onSort(column, sortDirection === 'DESC' ? 'desc' : 'asc')}
                vertical={LIST_WIDTHS.cards}
                loadingRows={loadingIds}
                filtered={view.filtered}
                toolbar={toolbar || undefined}
                emptyView={(
                    <EmptyState
                        filtered
                        action={<Button className="rw-target" onClick={onClearFilters} data-rw-action="clear-filters"><Translate content="Ui.clearFilters" /></Button>}
                    />
                )}
                {...selection}
            />
            {footer || (paged && view.total > PAGE_SIZES[0]) ? (
                <div className="rw-home-footer" data-rw-footer="">
                    <div className="rw-home-footer__facts">{footer}</div>
                    {paged && view.total > PAGE_SIZES[0] ? (
                        // The library spaces the parts of its pagination with a negative margin at the
                        // start, which reaches outside the list: the box clips that empty margin.
                        <div className="rw-home-footer__pages">
                            <Pagination
                                total={view.pages}
                                current={view.page}
                                onSelect={onPage}
                                itemsPerPage={view.per}
                                itemsPerPageOptions={PAGE_SIZES}
                                // The choice of 25, 50 or 100 does not fit next to the pages in a narrow list
                                // (it is the account's, so it holds there too).
                                onItemsPerPageChange={shown.narrow ? undefined : onPerPage}
                            />
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
};

AppList.propTypes = {
    view: PropTypes.shape({
        pageRows: PropTypes.array.isRequired,
        total: PropTypes.number.isRequired,
        page: PropTypes.number.isRequired,
        pages: PropTypes.number.isRequired,
        per: PropTypes.number.isRequired,
        filtered: PropTypes.bool,
    }).isRequired,
    query: PropTypes.shape({ sort: PropTypes.string, dir: PropTypes.string }).isRequired,
    runtimes: PropTypes.array,
    selected: PropTypes.arrayOf(PropTypes.number),
    onSelect: PropTypes.func,
    lockedBy: PropTypes.string,
    loadingIds: PropTypes.arrayOf(PropTypes.number),
    rowErrors: PropTypes.object,
    links: PropTypes.shape({ page: PropTypes.func.isRequired, logs: PropTypes.func.isRequired }).isRequired,
    onAction: PropTypes.func.isRequired,
    onSort: PropTypes.func.isRequired,
    onPage: PropTypes.func.isRequired,
    onPerPage: PropTypes.func.isRequired,
    onClearFilters: PropTypes.func.isRequired,
    toolbar: PropTypes.node,
    footer: PropTypes.node,
    paged: PropTypes.bool,
};

export default AppList;
