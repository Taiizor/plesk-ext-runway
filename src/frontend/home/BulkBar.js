// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { k } from '../lib/keys';
import DisabledReason from '../ui/DisabledReason';
import { icon } from '../ui/icons';

/** The bulk operations of the toolbar, in their order, with the icon role of each (ui/icons.js). */
export const BULK_BUTTONS = [
    { op: 'start', label: k('Domain.actions.start'), role: 'start' },
    { op: 'restart', label: k('Domain.actions.restart'), role: 'restart' },
    { op: 'deploy', label: k('Domain.actions.deploy'), role: 'deploy' },
    { op: 'stop', label: k('Domain.actions.stop'), role: 'stop' },
];

/**
 * The bulk part of the list toolbar (docs/UI-REDESIGN.md section 2.3): Start, Restart, Build &
 * restart and Stop for the selected applications, each asking first (ConfirmAction with the number
 * and the first ten names); "Select all (N)" for every application the filters select, on every
 * page (with it, restarting 300 applications is three clicks: select all, Restart, confirm);
 * the count of the selection and "Clear". While nothing is selected the operations say why they
 * cannot be used (a described tooltip; below 768 px also as text). While a batch runs it shows
 * "Done: 40 of 300", "Cancel the rest" and why the checkboxes do not change (the element with the
 * id `lockedId`, which describes them) instead; after a batch in which some failed, "Show
 * failed (N)" filters the list to them. "Cancel the rest" stays focusable once pressed (a spinner,
 * aria-disabled): a disabled button would drop the keyboard focus (section 11.1).
 *
 * Plain library buttons, not ListOperation: its context is the selection of the page the library
 * list shows, which with rows selected on other pages would ask for a selection that exists.
 */
const BulkBar = ({
    selectedCount, matching, run = null, lockedId = null, failedCount = 0, showingFailed = false, onOp, onSelectAll, onClear, onCancel, onShowFailed,
}) => {
    if (run) {
        const cancel = run.cancelling ? { state: 'loading', 'aria-disabled': 'true' } : { onClick: onCancel };
        return (
            <div className="rw-home-bulk" data-rw-bulk="running">
                <span className="rw-home-bulk__progress" data-rw-progress="">
                    <Translate content="Ui.doneOf" params={{ done: number(run.done), total: number(run.total) }} />
                </span>
                <Button className="rw-target" icon={icon('stop')} data-rw-action="bulk-cancel" {...cancel}>
                    <Translate content="Home.bulk.cancel" />
                </Button>
                <span className="rw-home-bulk__locked rw-reason" id={lockedId || undefined} data-rw-locked="">
                    <Translate content="Home.bulk.locked" />
                </span>
            </div>
        );
    }
    const none = selectedCount === 0;
    const reason = none ? <Translate content="Home.bulk.noSelection" /> : null;
    return (
        <div className="rw-home-bulk" data-rw-bulk="">
            {BULK_BUTTONS.map(item => (
                <DisabledReason key={item.op} reason={reason}>
                    <Button
                        className="rw-target"
                        icon={icon(item.role)}
                        onClick={none ? undefined : () => onOp(item.op)}
                        data-rw-action={`bulk-${item.op}`}
                    >
                        <Translate content={item.label} />
                    </Button>
                </DisabledReason>
            ))}
            {none ? <span className="rw-home-bulk__hint rw-reason"><Translate content="Home.bulk.noSelection" /></span> : null}
            {selectedCount > 0 ? (
                <span className="rw-home-bulk__count" data-rw-selected={String(selectedCount)}>
                    <Translate content="Overview.selectedCount" params={{ count: number(selectedCount) }} />
                </span>
            ) : null}
            {matching > selectedCount ? (
                <Button className="rw-target" ghost onClick={onSelectAll} data-rw-action="select-all">
                    <Translate content="Home.bulk.selectAll" params={{ count: number(matching) }} />
                </Button>
            ) : null}
            {selectedCount > 0 ? (
                <Button className="rw-target" ghost onClick={onClear} data-rw-action="clear-selection">
                    <Translate content="Overview.clearSelection" />
                </Button>
            ) : null}
            {failedCount > 0 && !showingFailed ? (
                <Button className="rw-target" ghost onClick={onShowFailed} data-rw-action="show-failed">
                    <Translate content="Home.bulk.failed" params={{ count: number(failedCount) }} />
                </Button>
            ) : null}
        </div>
    );
};

BulkBar.propTypes = {
    selectedCount: PropTypes.number.isRequired,
    matching: PropTypes.number.isRequired,
    run: PropTypes.shape({ done: PropTypes.number, total: PropTypes.number, cancelling: PropTypes.bool }),
    lockedId: PropTypes.string,
    failedCount: PropTypes.number,
    showingFailed: PropTypes.bool,
    onOp: PropTypes.func.isRequired,
    onSelectAll: PropTypes.func.isRequired,
    onClear: PropTypes.func.isRequired,
    onCancel: PropTypes.func.isRequired,
    onShowFailed: PropTypes.func.isRequired,
};

export default BulkBar;
