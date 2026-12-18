// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Heading, Icon, RouterLink, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { helperText, isolate, runtimeName } from '../lib/format';
import { homeFilter } from '../lib/toolchains';
import ActionMenu from '../ui/ActionMenu';
import DisabledReason from '../ui/DisabledReason';
import { icon } from '../ui/icons';
import { useUid } from '../ui/uid';
import HowToAdd from './HowToAdd';
import VersionList from './VersionList';

/** The update of a runtime's channels from its own row: one button for one channel, a menu of them for several. */
const ChannelUpdate = ({ row, base, busyReason, onUpdate }) => {
    const translate = useTranslate();
    if (!row.channels.length) {
        return null;
    }
    if (row.channels.length === 1) {
        const channel = row.channels[0];
        return (
            <DisabledReason reason={busyReason}>
                <Button
                    className="rw-target"
                    icon={icon('update')}
                    id={`${base}-update`}
                    aria-labelledby={`${base}-update ${base}-name`}
                    data-rw-action="update-channel"
                    onClick={() => onUpdate(row, channel)}
                >
                    <Translate content="Toolchains.update" />
                </Button>
            </DisabledReason>
        );
    }
    return (
        <ActionMenu
            label={translate('Toolchains.update')}
            action="update-channel"
            ghost={false}
            buttonId={`${base}-update`}
            labelledBy={`${base}-name`}
            actions={row.channels.map(channel => ({
                key: `update-${channel.id}`,
                label: isolate(channel.label),
                onClick: () => onUpdate(row, channel),
                disabledReason: busyReason,
            }))}
        />
    );
};

ChannelUpdate.propTypes = {
    row: PropTypes.object.isRequired,
    base: PropTypes.string.isRequired,
    busyReason: PropTypes.node,
    onUpdate: PropTypes.func.isRequired,
};

/**
 * One runtime of the list: its name as the button that opens and closes the row (in a heading:
 * the disclosure of an accordion, `aria-expanded`, the body as the region it controls), its
 * facts ("Installed: N", "Used by: N" as a link to the home filtered by the runtime, or "No
 * toolchain needed") and its actions: "Update" of an installed channel, so that updating a channel
 * stays two clicks without opening the row, and "Add version", which opens the install drawer
 * with this runtime. The open row shows the runtime's hint, its documentation, its versions and,
 * for a runtime whose versions come from the system (PHP, Ruby), how to add one.
 */
const RuntimeRow = ({ row, open, busyReason, onToggle, onAdd, onUpdate, onRemove }) => {
    const translate = useTranslate();
    const base = useUid(`tc-${row.key}`);
    const { meta } = row;
    const name = runtimeName(translate, meta);
    const hint = helperText(translate, meta.hint_key, null, meta.hint);
    const installHelp = row.kind === 'managed' ? helperText(translate, meta.install_help_key, null, meta.install_help) : '';
    return (
        <li className={open ? 'rw-tc-runtime rw-tc-runtime--open' : 'rw-tc-runtime'} data-rw-runtime-row={row.key}>
            <div className="rw-tc-runtime__head">
                <Heading level={2} className="rw-tc-runtime__title">
                    <button
                        type="button"
                        className="rw-tc-runtime__toggle rw-focusable"
                        id={`${base}-toggle`}
                        aria-expanded={open ? 'true' : 'false'}
                        aria-controls={`${base}-body`}
                        data-rw-runtime={meta.key}
                        onClick={() => onToggle(open ? null : row.key)}
                    >
                        <Icon name={icon(open ? 'collapse' : 'expand')} size="16" aria-hidden="true" />
                        <span id={`${base}-name`} className="rw-tc-runtime__name">{name}</span>
                    </button>
                </Heading>
                <div className="rw-tc-runtime__facts">
                    {row.kind === 'none' ? (
                        <span className="rw-secondary" data-rw-fact="none"><Translate content="Toolchains.noToolchain" /></span>
                    ) : [
                        <span key="installed" data-rw-fact="installed"><Translate content="Toolchains.installedCount" params={{ count: number(row.installedCount) }} /></span>,
                        row.usedBy ? (
                            <RouterLink
                                key="used"
                                to={homeFilter(row.key)}
                                id={`${base}-used`}
                                className="rw-tc-link"
                                aria-labelledby={`${base}-used ${base}-name`}
                                data-rw-action="used-by"
                            >
                                <Translate content="Toolchains.usedBy" params={{ count: number(row.usedBy) }} />
                            </RouterLink>
                        ) : (
                            <span key="used" className="rw-secondary" data-rw-fact="used"><Translate content="Toolchains.usedBy" params={{ count: number(0) }} /></span>
                        ),
                    ]}
                </div>
                <div className="rw-cluster rw-tc-runtime__actions">
                    <ChannelUpdate row={row} base={base} busyReason={busyReason} onUpdate={onUpdate} />
                    {row.canAdd ? (
                        <DisabledReason reason={busyReason}>
                            <Button
                                className="rw-target"
                                icon={icon('add')}
                                id={`${base}-add`}
                                aria-labelledby={`${base}-add ${base}-name`}
                                data-rw-action="add-version"
                                onClick={() => onAdd(row.key)}
                            >
                                <Translate content="Toolchains.addVersion" />
                            </Button>
                        </DisabledReason>
                    ) : null}
                </div>
            </div>
            <div className="rw-tc-runtime__body" id={`${base}-body`} role="region" aria-labelledby={`${base}-toggle`} hidden={!open}>
                {open ? [
                    hint ? <p key="hint" className="rw-tc-text">{hint}</p> : null,
                    meta.docs_url ? (
                        <p key="docs" className="rw-tc-text">
                            <a className="rw-tc-link" href={meta.docs_url} target="_blank" rel="noopener noreferrer">
                                <Translate content="Toolchains.docs" params={{ runtime: name }} />
                            </a>
                        </p>
                    ) : null,
                    row.kind === 'none' ? <p key="none" className="rw-tc-text"><Translate content="Toolchains.kindNone" /></p> : (
                        <section key="versions" className="rw-tc-section" aria-labelledby={`${base}-versions`}>
                            <Heading level={3} className="rw-tc-subtitle" id={`${base}-versions`}>
                                {row.kind === 'detected' ? <Translate content="Toolchains.detected" /> : <Translate content="Toolchains.installed" />}
                            </Heading>
                            <VersionList row={row} busyReason={busyReason} onUpdate={onUpdate} onRemove={onRemove} />
                        </section>
                    ),
                    installHelp ? <p key="help" className="rw-tc-text rw-secondary">{installHelp}</p> : null,
                    row.kind === 'detected' ? <HowToAdd key="howto" meta={meta} /> : null,
                ] : null}
            </div>
        </li>
    );
};

RuntimeRow.propTypes = {
    row: PropTypes.shape({
        key: PropTypes.string.isRequired,
        meta: PropTypes.object.isRequired,
        kind: PropTypes.oneOf(['managed', 'detected', 'none']).isRequired,
        versions: PropTypes.array.isRequired,
        installedCount: PropTypes.number.isRequired,
        usedBy: PropTypes.number.isRequired,
        channels: PropTypes.array.isRequired,
        canAdd: PropTypes.bool.isRequired,
    }).isRequired,
    open: PropTypes.bool.isRequired,
    busyReason: PropTypes.node,
    onToggle: PropTypes.func.isRequired,
    onAdd: PropTypes.func.isRequired,
    onUpdate: PropTypes.func.isRequired,
    onRemove: PropTypes.func.isRequired,
};

/**
 * The runtimes of Toolchains (docs/UI-REDESIGN.md section 3.6), one row each in the order of
 * api/context, every runtime the helper reports (nothing here is keyed on a runtime's name). One
 * row is open at a time, the one the address names (`?runtime=go`). A native list of rows, each
 * an accordion item, instead of the library's List with renderRowBody: its expand button is named
 * "Toggle row" in every row (in English in most of the library's own languages) and does not say
 * whether the row is open, and a click anywhere in a row toggles it.
 */
const RuntimeList = ({ rows, expanded = null, busyReason = null, onToggle, onAdd, onUpdate, onRemove }) => (
    <ul className="rw-tc-list" data-rw-runtimes="">
        {rows.map(row => (
            <RuntimeRow
                key={row.key}
                row={row}
                open={row.key === expanded}
                busyReason={busyReason}
                onToggle={onToggle}
                onAdd={onAdd}
                onUpdate={onUpdate}
                onRemove={onRemove}
            />
        ))}
    </ul>
);

RuntimeList.propTypes = {
    rows: PropTypes.arrayOf(PropTypes.object).isRequired,
    expanded: PropTypes.string,
    busyReason: PropTypes.node,
    onToggle: PropTypes.func.isRequired,
    onAdd: PropTypes.func.isRequired,
    onUpdate: PropTypes.func.isRequired,
    onRemove: PropTypes.func.isRequired,
};

export default RuntimeList;
