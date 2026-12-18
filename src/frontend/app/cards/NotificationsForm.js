// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { featureOptions } from '../../lib/cards';
import { isObject } from '../../lib/format';
import { deliveryText, EVENT_GROUPS, FAILURE_EVENTS, NOTIFICATION_EVENTS } from '../../lib/operations';
import EventPicker from '../../ui/EventPicker';
import KeyValueList from '../../ui/KeyValueList';
import WebhookFields from '../../ui/WebhookFields';
import { EVENT_GROUP_TEXT } from '../operationTexts';
import { DefaultsFill, useOperation } from './opsParts';

const text = value => (value === null || value === undefined ? '' : String(value));

/** The webhook fields a test takes from the form (the helper validates only these, over the stored options). */
export const testOptions = values => ({
    notification_url: text(values.notification_url).trim(),
    notification_format: text(values.notification_format) || 'generic',
    notification_secret: text(values.notification_secret),
    clear_notification_secret: Boolean(values.clear_notification_secret),
});

/**
 * The drawer of "Notifications" (card `notifications`, docs/UI-REDESIGN.md sections 3.3 and 9.4):
 * the webhook of ui/WebhookFields.js (on or off, the payload format, the HTTPS endpoint with "Test
 * webhook", the write-only signing secret) and the events in their four groups with "Failures
 * only" (ui/EventPicker.js, lib/operations.js EVENT_GROUPS and FAILURE_EVENTS), "Fill from server
 * defaults" for administrators, and the last delivery. "Test webhook" sends the typed endpoint,
 * format and secret (`test-notification`); its result stands next to the button, is said once, and
 * goes when one of them changes (an answer that arrives after that is dropped). Its save sends the
 * webhook's option keys only.
 */
const NotificationsForm = ({ values, onChange, ctx, readOnly = false }) => {
    const translate = useTranslate();
    const operation = useOperation(ctx);
    const [result, setResult] = useState(null);
    const asked = useRef(0);
    const typed = JSON.stringify(testOptions(values));
    useEffect(() => {
        asked.current += 1;
        setResult(null);
    }, [typed]);
    const test = () => {
        asked.current += 1;
        const mine = asked.current;
        setResult(null);
        operation.run('test-notification', { options: testOptions(values) }, { quiet: true }).then(answer => {
            if (!answer || asked.current !== mine) {
                return;
            }
            if (answer.error) {
                setResult({ ok: false, error: text(answer.error.message) });
                return;
            }
            const outcome = isObject(answer.answer) && isObject(answer.answer.result) ? answer.answer.result : {};
            setResult({ ok: true, status: Number(outcome.status) || 200 });
        });
    };
    const stored = featureOptions(ctx);
    const last = isObject(ctx.operations) && isObject(ctx.operations.notification) ? ctx.operations.notification : null;
    const groups = EVENT_GROUPS.map(group => ({ key: group.key, title: <Translate content={EVENT_GROUP_TEXT[group.key]} />, events: group.events }));
    return (
        <div className="rw-stack" data-rw-form="notifications">
            <WebhookFields
                values={values}
                hasSecret={Boolean(stored.has_notification_secret)}
                onChange={onChange}
                onTest={test}
                testing={operation.busy === 'test-notification'}
                testResult={result}
            >
                <EventPicker
                    value={Array.isArray(values.notification_events) ? values.notification_events : []}
                    onChange={selected => onChange('notification_events', selected)}
                    events={NOTIFICATION_EVENTS}
                    groups={groups}
                    shortcuts={[{ key: 'failures', label: <Translate content="Card.notifications.failuresOnly" />, events: FAILURE_EVENTS }]}
                    disabled={readOnly}
                />
            </WebhookFields>
            <DefaultsFill card="notifications" values={values} onChange={onChange} ctx={ctx} readOnly={readOnly} />
            {last ? (
                <KeyValueList items={[{ key: 'last', label: <Translate content="Operations.lastNotification" />, value: deliveryText(translate, last) }]} />
            ) : null}
        </div>
    );
};

NotificationsForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default NotificationsForm;
