// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, RouterLink, Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { isolate } from '../lib/format';
import { homeFilter } from '../lib/toolchains';
import CodeText from '../ui/CodeText';
import DisabledReason from '../ui/DisabledReason';
import { icon } from '../ui/icons';
import { useUid } from '../ui/uid';

/**
 * The installed (or, for PHP and Ruby, detected) versions of one runtime, in its expanded row
 * (docs/UI-REDESIGN.md section 3.6): one list item per version with its name, its location
 * (copyable), "Used by: N" as a link to the home filtered by that toolchain (or "Not used"), and
 * the visible "Update" (a channel) and "Remove" (a version Runway installed) buttons. A native
 * list instead of the library's List: its actions column is a 28 px box at the corner of a card in
 * the narrow layout, and the rows need no sorting or selection. The buttons and the link are named
 * with the version they act on (aria-labelledby of themselves and the version's name). While the
 * administrator's job runs, Update and Remove say why they wait (the helper refuses both then).
 */
const VersionList = ({ row, busyReason = null, onUpdate, onRemove }) => {
    const id = useUid('tc-versions');
    if (!row.versions.length) {
        return (
            <p className="rw-tc-text rw-secondary" data-rw-versions-empty="">
                {row.kind === 'detected' ? <Translate content="Toolchains.noneDetected" /> : <Translate content="Toolchains.noneInstalled" />}
            </p>
        );
    }
    return (
        <ul className="rw-tc-versions" data-rw-versions={row.key}>
            {row.versions.map((version, index) => {
                const base = `${id}-${index}`;
                const name = `${base}-name`;
                return (
                    <li key={version.id} className="rw-tc-version" data-rw-version={version.id}>
                        <div className="rw-tc-version__name">
                            <span id={name} className="rw-tc-version__label">{isolate(version.label)}</span>
                            {version.version ? <span className="rw-tc-version__detail"><CodeText>{version.version}</CodeText></span> : null}
                        </div>
                        <div className="rw-tc-version__path">
                            {version.path ? (
                                <span className="rw-tc-version__location">
                                    <span className="rw-visually-hidden"><Translate content="Toolchains.columnPath" /></span>
                                    <CodeText copy copyLabelledBy={name}>{version.path}</CodeText>
                                </span>
                            ) : null}
                        </div>
                        <div className="rw-tc-version__used">
                            {version.users.length ? (
                                <RouterLink
                                    to={homeFilter(row.key, version.id)}
                                    id={`${base}-used`}
                                    className="rw-tc-link"
                                    aria-labelledby={`${base}-used ${name}`}
                                    data-rw-action="used-by"
                                >
                                    <Translate content="Toolchains.usedBy" params={{ count: number(version.users.length) }} />
                                </RouterLink>
                            ) : <span className="rw-secondary"><Translate content="Toolchains.unused" /></span>}
                        </div>
                        <div className="rw-cluster rw-tc-version__actions">
                            {version.updatable ? (
                                <DisabledReason reason={busyReason}>
                                    <Button
                                        className="rw-target"
                                        icon={icon('update')}
                                        id={`${base}-update`}
                                        aria-labelledby={`${base}-update ${name}`}
                                        data-rw-action="update-version"
                                        onClick={() => onUpdate(row, version)}
                                    >
                                        <Translate content="Toolchains.update" />
                                    </Button>
                                </DisabledReason>
                            ) : null}
                            {version.removable ? (
                                <DisabledReason reason={busyReason}>
                                    <Button
                                        className="rw-target"
                                        icon={icon('remove')}
                                        id={`${base}-remove`}
                                        aria-labelledby={`${base}-remove ${name}`}
                                        data-rw-action="remove-version"
                                        onClick={() => onRemove(row, version)}
                                    >
                                        <Translate content="Toolchains.remove" />
                                    </Button>
                                </DisabledReason>
                            ) : null}
                        </div>
                    </li>
                );
            })}
        </ul>
    );
};

VersionList.propTypes = {
    row: PropTypes.shape({
        key: PropTypes.string.isRequired,
        kind: PropTypes.string.isRequired,
        versions: PropTypes.arrayOf(PropTypes.shape({
            id: PropTypes.string.isRequired,
            label: PropTypes.string.isRequired,
            path: PropTypes.string,
            version: PropTypes.string,
            users: PropTypes.arrayOf(PropTypes.string).isRequired,
            removable: PropTypes.bool,
            updatable: PropTypes.bool,
        })).isRequired,
    }).isRequired,
    busyReason: PropTypes.node,
    onUpdate: PropTypes.func.isRequired,
    onRemove: PropTypes.func.isRequired,
};

export default VersionList;
