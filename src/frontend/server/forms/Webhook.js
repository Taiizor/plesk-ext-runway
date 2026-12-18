// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { deliveryText, SERVER_NOTIFICATION_EVENTS } from '../../lib/operations';
import { serverTestOptions } from '../../lib/settings';
import EventPicker from '../../ui/EventPicker';
import KeyValueList from '../../ui/KeyValueList';
import WebhookFields from '../../ui/WebhookFields';

// i18n-keys: Operations.events.deploy_started Operations.events.deploy_succeeded Operations.events.deploy_failed Operations.events.health_restart Operations.events.health_paused Operations.events.health_recovered Operations.events.app_start Operations.events.app_stop Operations.events.app_crashed Operations.events.app_tampered Operations.events.recovery_restored Operations.events.memory_high Operations.events.cpu_high Operations.events.schedule_failed Operations.events.disk_low

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The server-wide webhook of api/settings ({options, last}), or empty parts. */
export const serverWebhook = settings => {
    const block = isObject(settings) && isObject(settings.serverNotifications) ? settings.serverNotifications : {};
    return { options: isObject(block.options) ? block.options : {}, last: isObject(block.last) ? block.last : null };
};

/**
 * The drawer of "Server-wide webhook" (card `webhook`, docs/UI-REDESIGN.md section 3.5): the
 * fields of ui/WebhookFields.js under the names "srv_<key>" with the events of every application
 * and the server event "disk_low" (ui/EventPicker.js), "Test webhook" with the typed values, whose
 * result stands next to it and is said once, and the last delivery.
 */
const Webhook = ({ values, onChange, ctx = null }) => {
    const translate = useTranslate();
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState(null);
    const alive = useRef(true);
    useEffect(() => () => {
        alive.current = false;
    }, []);
    const { options, last } = serverWebhook(ctx ? ctx.settings : null);
    const test = () => {
        setTesting(true);
        setTestResult(null);
        ctx.api.post('settings/test-notification', { options: serverTestOptions(values) }).then(answer => {
            if (alive.current) {
                const status = answer && answer.result && answer.result.status ? Number(answer.result.status) : 200;
                setTesting(false);
                setTestResult({ ok: true, status });
            }
        }, error => {
            if (alive.current) {
                setTesting(false);
                setTestResult({ ok: false, error: error && error.message ? String(error.message) : '' });
            }
        });
    };
    return (
        <div className="rw-stack" data-rw-form="webhook">
            <WebhookFields
                values={values}
                prefix="srv_"
                hasSecret={Boolean(options.has_notification_secret)}
                onChange={onChange}
                onTest={test}
                testing={testing}
                testResult={testResult}
                enableLabel={<Translate content="Settings.serverNotifications" />}
                enableHint={<Translate content="Settings.serverNotificationsHint" />}
            >
                <EventPicker
                    value={Array.isArray(values.srv_notification_events) ? values.srv_notification_events : []}
                    onChange={list => onChange('srv_notification_events', list)}
                    events={SERVER_NOTIFICATION_EVENTS}
                />
            </WebhookFields>
            {last ? (
                <KeyValueList items={[{
                    key: 'last',
                    label: <Translate content="Operations.lastNotification" />,
                    value: [last.domain, deliveryText(translate, last)].filter(Boolean).join(' \u2014 '),
                }]} />
            ) : null}
        </div>
    );
};

Webhook.propTypes = {
    values: PropTypes.object.isRequired,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object,
};

export default Webhook;
