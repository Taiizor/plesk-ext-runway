// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Checkbox, FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import { isObject } from '../../lib/format';
import { policyPaths } from '../../lib/saveModel';
import CodeField from '../../ui/CodeField';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import { useUid } from '../../ui/uid';

const text = value => (value === null || value === undefined ? '' : String(value));

/**
 * The drawer of "Isolation" (card `isolation`, administrators, docs/UI-REDESIGN.md sections 3.3,
 * 7.7 and 8.6): whether the application and its builds run in the sandbox, the folders they may
 * write to, whether they may use the network, and the database sockets they may reach (with the
 * sockets found on this server to add). The paths are one per line. Its save stops the application
 * and builds it again (api/app/isolation), so its button is "Save and rebuild" and it always asks
 * first (app/CardDrawers.js); it is never part of another save.
 *
 * - Where the sandbox cannot run on this server (`available: false`) the drawer says so with the
 *   helper's reason folded under "Technical details" (missing tools, or a kernel that refuses: the
 *   title names neither) and leads to the isolation tools of the Server page (`ctx.openServer`);
 *   turning it on is then unavailable (the helper refuses it).
 * - No network access needs a Unix socket or a background worker (the helper refuses it on a TCP
 *   port): on a TCP port the choice is unavailable and its description says why.
 */
const IsolationForm = ({ values, onChange, ctx, readOnly = false }) => {
    const id = useUid('isolation');
    const answer = isObject(ctx.isolation) ? ctx.isolation : {};
    const available = answer.available !== false;
    const on = Boolean(values.enabled);
    const offline = values.network === 'offline';
    const tcp = !ctx.worker && text(ctx.config && ctx.config.listen) !== 'unix';
    const sockets = policyPaths(values.socket_paths);
    const detected = (Array.isArray(answer.detected_sockets) ? answer.detected_sockets : [])
        .filter(path => typeof path === 'string' && sockets.indexOf(path) === -1);
    const addSocket = path => onChange('socket_paths', sockets.concat(path).join('\n'));
    return (
        <div className="rw-stack" data-rw-form="isolation">
            <div className="rw-secondary"><Translate content="Isolation.intro" /></div>
            {!available ? (
                <div data-rw-isolation-unavailable="">
                    <InlineNotice
                        intent="warning"
                        title={<Translate content={on ? 'Card.isolation.unavailable' : 'Card.isolation.cannotRun'} />}
                        details={text(answer.reason) || null}
                        detailsLang="en"
                        actions={typeof ctx.openServer === 'function' ? (
                            <Button className="rw-target" onClick={() => ctx.openServer('isolation-tools')} data-rw-action="open-isolation-tools">
                                <Translate content="Overview.serverIsolationDeps" />
                            </Button>
                        ) : null}
                    >
                        <Translate content="Isolation.requirements" />
                    </InlineNotice>
                </div>
            ) : null}
            <FormFieldCheckbox
                name="enabled"
                disabled={readOnly || (!available && !on)}
                label={<Translate content="Isolation.enabled" />}
                description={<Translate content="Isolation.resourceHint" />}
            />
            {on ? (
                <div className="rw-stack" data-rw-isolation-fields="">
                    <CodeField
                        name="writable_paths"
                        multiline
                        rows={4}
                        disabled={readOnly}
                        placeholder={'tmp\nstorage'}
                        label={<Translate content="Isolation.writable" />}
                        description={<Translate content="Isolation.writableHint" />}
                    />
                    <div className="rw-field" data-rw-isolation-network="">
                        <Checkbox
                            checked={offline}
                            disabled={readOnly || (tcp && !offline)}
                            onChange={checked => onChange('network', checked ? 'offline' : 'shared')}
                            inputProps={{ 'aria-describedby': `${id}-network` }}
                        >
                            <Translate content="Isolation.offline" />
                        </Checkbox>
                        <div className="rw-secondary" id={`${id}-network`}><Translate content="Isolation.networkHint" /></div>
                    </div>
                    <CodeField
                        name="socket_paths"
                        multiline
                        rows={2}
                        disabled={readOnly}
                        placeholder="/run/mysqld/mysqld.sock"
                        label={<Translate content="Isolation.sockets" />}
                        description={<Translate content="Isolation.socketsHint" />}
                    />
                    {detected.length ? (
                        <div className="rw-field" role="group" aria-labelledby={`${id}-detected`} data-rw-detected-sockets="">
                            <span className="rw-field__label" id={`${id}-detected`}><Translate content="Isolation.detectedSockets" /></span>
                            <div className="rw-cluster">
                                {detected.map(path => (
                                    <Button key={path} ghost className="rw-target" icon={icon('add')} disabled={readOnly} onClick={() => addSocket(path)} data-rw-action="add-socket">
                                        <bdi className="rw-code" dir="ltr" lang="en" translate="no">{path}</bdi>
                                    </Button>
                                ))}
                            </div>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
};

IsolationForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default IsolationForm;
