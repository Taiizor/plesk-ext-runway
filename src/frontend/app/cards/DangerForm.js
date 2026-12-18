// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, FormFieldCheckbox, Heading, Translate } from '@plesk/plesk-ext-sdk';
import { saveGate, taskState } from '../../lib/actions';
import { cardById } from '../../lib/cards';
import { cardRequests } from '../../lib/cardSave';
import { isolate } from '../../lib/format';
import { describeSave } from '../../lib/saveModel';
import ConfirmAction from '../../ui/ConfirmAction';
import DisabledReason from '../../ui/DisabledReason';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import { useUid } from '../../ui/uid';
import { REASON_TEXT } from '../texts';

/**
 * Whether "Disable application" and "Remove the application" can be used now, and why not:
 * {disable, remove} as null or the id of the reason (REASON_TEXT of app/texts.js). Both follow
 * taskState() of lib/actions.js (a running deployment, an application that is not set up, one that
 * is disabled already), and the disable save follows the save model as well (describeSave(): its
 * own button, never "Save and deploy"; one save at a time).
 */
export const dangerReasons = (describe, ctx, { busy = false } = {}) => {
    const reason = id => {
        const state = taskState(id, describe, ctx);
        if (!state.available) {
            return state.reason;
        }
        return busy ? 'busy' : null;
    };
    const status = ctx && ctx.status ? ctx.status : null;
    const save = describeSave({
        endpoint: 'app/save',
        changed: ['enabled'],
        before: { enabled: true },
        after: { enabled: false },
        saveModel: ctx ? ctx.saveModel : null,
        describe,
        status,
        gate: saveGate(status),
        busy,
    });
    return { disable: reason('disable') || save.primary.disabled || null, remove: reason('remove') };
};

/**
 * The drawer of "Disable or remove" (card `danger`, docs/UI-REDESIGN.md sections 3.2, 3.3 and 8.6):
 * two actions, each with what it does and its confirmation, no form.
 *
 * - "Disable application" stops the application; the domain serves the files of its document root
 *   again, every setting is kept (api/app/save with `enabled: false` and `apply: "auto"`, the request
 *   of lib/cardSave.js). The hero then offers "Enable the application".
 * - "Remove the application" stops it and deletes its configuration; the files, the document root
 *   and the limits the administrator set are kept (api/app/remove). The button needs "I understand".
 *   The page then has no application ("Not set up"); the wizard of phase 4 starts there.
 *
 * Both are unavailable with their reason while a deployment runs, "Disable" also for an application
 * that is disabled already. A refusal stays in the drawer as a notice; `onDone(kind, result)` gets
 * a success.
 *
 * `inline`: the Danger zone section of the Advanced console's Settings tab (section 6.2). There
 * "Enable the application" is a field of the page's form (`enabled`, the card's one field), which
 * the save bar saves with everything else: unticked, the bar says what disabling does and its
 * button is "Disable application", behind the same question (describeSave() `disable`); ticked on a
 * disabled application, "Save and deploy" (section 2.6: Enable is the header's and the Danger zone's
 * in Advanced). "Remove the application" stays an action of its own.
 */
const DangerForm = ({ ctx, describe, domain = '', busy = false, onDone, inline = false }) => {
    const id = useUid('danger');
    const [ask, setAsk] = useState(null);
    const [sending, setSending] = useState(null);
    const [error, setError] = useState(null);
    const reasons = dangerReasons(describe, ctx, { busy: busy || Boolean(sending) });
    const reasonOf = key => (key ? <Translate content={REASON_TEXT[key] || REASON_TEXT.busy} /> : null);
    const run = kind => {
        if (sending || reasons[kind]) {
            return;
        }
        setSending(kind);
        setError(null);
        let request;
        if (kind === 'disable') {
            const [save] = cardRequests(cardById('danger'), ctx, { enabled: false }, { base: { enabled: true }, siteId: ctx.siteId });
            request = ctx.api.post(save.endpoint, save.body);
        } else {
            request = ctx.api.post('app/remove', { site_id: ctx.siteId });
        }
        request.then(result => {
            setSending(null);
            setAsk(null);
            onDone(kind, result);
        }, failure => {
            setSending(null);
            setAsk(null);
            setError(failure || new Error('Request failed'));
        });
    };
    const name = <bdi>{domain}</bdi>;
    return (
        <div className="rw-stack" data-rw-form="danger">
            {error ? (
                <div data-rw-error="">
                    <InlineNotice intent="danger" title={error.code ? null : <Translate content="Ui.helperError" />} error={error} />
                </div>
            ) : null}
            {inline ? (
                <section className="rw-danger" data-rw-danger="enabled">
                    <FormFieldCheckbox name="enabled" label={<Translate content="Domain.form.enabled" />} />
                </section>
            ) : (
                <section className="rw-danger" aria-labelledby={`${id}-disable`} data-rw-danger="disable">
                    <Heading level={3} className="rw-danger__title" id={`${id}-disable`}><Translate content="Card.danger.disable" /></Heading>
                    <div className="rw-secondary" id={`${id}-disable-text`}><Translate content="Confirm.disable.body" /></div>
                    <div className="rw-cluster">
                        <DisabledReason reason={reasonOf(reasons.disable)} visible>
                            <Button
                                className="rw-target"
                                intent="danger"
                                aria-describedby={`${id}-disable-text`}
                                onClick={() => setAsk('disable')}
                                data-rw-action="disable"
                            >
                                <Translate content="Card.danger.disable" />
                            </Button>
                        </DisabledReason>
                    </div>
                </section>
            )}
            <section className="rw-danger" aria-labelledby={`${id}-remove`} data-rw-danger="remove">
                <Heading level={3} className="rw-danger__title" id={`${id}-remove`}><Translate content="Domain.confirm.removeTitle" /></Heading>
                <div className="rw-secondary" id={`${id}-remove-text`}><Translate content="Domain.danger.removeHint" /></div>
                <div className="rw-cluster">
                    <DisabledReason reason={reasonOf(reasons.remove)} visible>
                        <Button
                            className="rw-target"
                            intent="danger"
                            icon={icon('remove')}
                            aria-describedby={`${id}-remove-text`}
                            onClick={() => setAsk('remove')}
                            data-rw-action="remove"
                        >
                            <Translate content="Domain.danger.remove" />
                        </Button>
                    </DisabledReason>
                </div>
            </section>
            <ConfirmAction
                isOpen={ask === 'disable'}
                title={<Translate content="Confirm.disable.title" params={{ domain: isolate(domain) }} />}
                consequences={<Translate content="Confirm.disable.body" />}
                confirmLabel={<Translate content="Card.danger.disable" />}
                intent="danger"
                busy={sending === 'disable'}
                onConfirm={() => run('disable')}
                onClose={() => setAsk(null)}
            />
            <ConfirmAction
                isOpen={ask === 'remove'}
                title={<Translate content="Domain.confirm.removeTitle" />}
                target={name}
                consequences={[
                    <Translate key="remove" content="Domain.confirm.remove" params={{ domain: isolate(domain) }} />,
                    <Translate key="kept" content="Confirm.remove.kept" />,
                ]}
                confirmLabel={<Translate content="Domain.danger.remove" />}
                intent="danger"
                requireTick
                busy={sending === 'remove'}
                onConfirm={() => run('remove')}
                onClose={() => setAsk(null)}
            />
        </div>
    );
};

DangerForm.propTypes = {
    ctx: PropTypes.object.isRequired,
    describe: PropTypes.object.isRequired,
    domain: PropTypes.string,
    busy: PropTypes.bool,
    onDone: PropTypes.func.isRequired,
    inline: PropTypes.bool,
};

export default DangerForm;
