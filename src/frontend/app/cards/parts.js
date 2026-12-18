// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { ChangeValue } from '../../ui/AlsoChanges';
import { useUid } from '../../ui/uid';

/**
 * "These values change:" of "Use the default commands of this runtime" (card `commands`): each
 * command that differs from the default, its current and its new value as code (`del` and `ins`,
 * each after a hidden "Current value" or "New value"), and "Use these values". Without a known
 * default start command it says so ("No default start command is known for this project."), and
 * with the defaults in the fields already that they are in use.
 */
export const CommandPreview = ({ changes, known, onApply, labels }) => {
    const titleId = useUid('commands-preview');
    if (!known) {
        return <p className="rw-commands__note" role="status" data-rw-preview="none"><Translate content="Domain.form.useDefaultsNone" /></p>;
    }
    if (!changes.length) {
        return <p className="rw-commands__note" role="status" data-rw-preview="same"><Translate content="Card.commands.defaultsInUse" /></p>;
    }
    return (
        <section className="rw-server-preview" aria-labelledby={titleId} data-rw-preview="">
            <div className="rw-server-preview__title" id={titleId}><Translate content="Server.preview" /></div>
            <ul className="rw-also__list" role="list">
                {changes.map(change => (
                    <li key={change.field} className="rw-also__item" data-rw-change={change.field}>
                        <div className="rw-also__label"><Translate content={labels[change.field]} /></div>
                        <div className="rw-also__change">
                            <span className="rw-visually-hidden"><Translate content="Save.currentValue" /></span>
                            <ChangeValue kind="from" value={change.from} />
                            <span className="rw-visually-hidden"><Translate content="Save.newValue" /></span>
                            <ChangeValue kind="to" value={change.to} />
                        </div>
                    </li>
                ))}
            </ul>
            <div className="rw-cluster">
                <Button className="rw-target" intent="primary" onClick={onApply} data-rw-action="apply-defaults">
                    <Translate content="Server.profile.apply" />
                </Button>
            </div>
        </section>
    );
};

CommandPreview.propTypes = {
    changes: PropTypes.arrayOf(PropTypes.shape({ field: PropTypes.string, from: PropTypes.string, to: PropTypes.string })).isRequired,
    known: PropTypes.bool.isRequired,
    onApply: PropTypes.func.isRequired,
    labels: PropTypes.object.isRequired,
};

export default CommandPreview;
