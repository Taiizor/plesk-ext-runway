// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import { isObject } from '../../lib/format';
import CodeText from '../../ui/CodeText';
import KeyValueList from '../../ui/KeyValueList';
import { useUid } from '../../ui/uid';

/** The two trigger files and what touching each one does (the helper's watcher, relative to the application root). */
export const TRIGGERS = [
    { id: 'deploy', command: 'touch tmp/deploy.txt', label: 'Domain.actions.deploy' },
    { id: 'restart', command: 'touch tmp/restart.txt', label: 'Domain.actions.restart' },
];

/**
 * The drawer of "Deploy triggers" (card `triggers`, docs/UI-REDESIGN.md section 3.3): whether Runway
 * watches the trigger files (`autoDeploy`, applied at once without a restart), how to use them
 * (the two commands to copy, run in the application root, and the Plesk Git hint), and whether the
 * watcher runs now (the status's `watcher`, as the old Status tab said it).
 */
const TriggersForm = ({ ctx, readOnly = false }) => {
    const id = useUid('triggers');
    const watcher = isObject(ctx.status) && isObject(ctx.status.watcher) ? ctx.status.watcher : null;
    const state = watcher && watcher.active_state ? (
        <Translate content={watcher.active_state === 'active' ? 'Domain.status.triggersOn' : 'Domain.status.triggersOff'} />
    ) : null;
    return (
        <div className="rw-stack" data-rw-form="triggers">
            <FormFieldCheckbox
                name="autoDeploy"
                disabled={readOnly}
                label={<Translate content="Domain.form.autoDeploy" />}
                description={<Translate content="Domain.form.autoDeployHint" />}
            />
            {state ? <KeyValueList items={[{ key: 'watcher', label: <Translate content="Domain.status.triggers" />, value: state }]} /> : null}
            <div className="rw-reach" data-rw-triggers-howto="">
                <p className="rw-secondary"><Translate content="Domain.help.triggers" /></p>
                <dl className="rw-reach__list">
                    {TRIGGERS.map(trigger => (
                        <div key={trigger.id} className="rw-reach__row" data-rw-trigger={trigger.id}>
                            <dt className="rw-reach__label" id={`${id}-${trigger.id}`}><Translate content={trigger.label} /></dt>
                            <dd className="rw-reach__value">
                                <CodeText copy copyLabelledBy={`${id}-${trigger.id}`}>{trigger.command}</CodeText>
                            </dd>
                        </div>
                    ))}
                </dl>
                <p className="rw-secondary"><Translate content="Domain.help.git" /></p>
            </div>
        </div>
    );
};

TriggersForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default TriggersForm;
