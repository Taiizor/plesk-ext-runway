// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect } from 'react';
import PropTypes from 'prop-types';
import {
    Button, FormFieldCheckbox, FormFieldPassword, FormFieldSelect, SelectOption, Translate, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { NOTIFICATION_FORMATS, notificationPlaceholder } from '../lib/operations';
import { useAnnounce } from './announcer';
import CodeField from './CodeField';
import DisabledReason from './DisabledReason';
import { icon } from './icons';
import StatusBadge from './StatusBadge';

// i18n-keys: Operations.formats.generic Operations.formats.slack Operations.formats.discord Operations.formats.telegram Operations.formats.teams Operations.formats.google_chat Operations.formats.ntfy

/** The result of "Test webhook" ({ok, status, error}) as one sentence: "Delivered (HTTP 204)", "Delivery failed: HTTP 404". */
export const testResultText = (translate, result) => {
    if (!result) {
        return '';
    }
    if (result.ok) {
        return translate('Operations.testNotificationOk', { status: String(result.status || 200) });
    }
    return [translate('Operations.testNotificationFailed'), result.error ? String(result.error) : ''].filter(Boolean).join(': ');
};

/**
 * A webhook (docs/UI-REDESIGN.md sections 3.3 and 3.5): on or off, the payload format, the HTTPS
 * endpoint with "Test webhook", and the signing secret, which is write-only: with `hasSecret` the
 * stored one is kept while the field stays empty, replaced by a typed value, or removed with
 * "Remove the stored signing secret" (which takes the field away and empties it). The same fields
 * serve an application (`prefix` "", the names of api/app/operations) and the server-wide webhook
 * (`prefix` "srv_", the settings form). They are the library's form fields, bound by name: the
 * component stands inside a library Form, and `values` is that form's values, from which it reads
 * what to show. onChange(name, value) is called for what the component changes by itself.
 * `children` (the EventPicker) follow inside the "on" part.
 * "Test webhook" needs an endpoint (otherwise it says so) and is unavailable with
 * `blockedReason`; `testResult` ({ok, status, error}) is shown next to it and said once.
 */
const WebhookFields = ({
    values, prefix = '', hasSecret = false, onChange, onTest, testing = false, testResult = null, blockedReason = null,
    enableLabel = null, enableHint = undefined, children = null,
}) => {
    const translate = useTranslate();
    const announce = useAnnounce();
    const name = field => `${prefix}${field}`;
    const on = Boolean(values[name('notifications')]);
    const format = values[name('notification_format')] || 'generic';
    const url = String(values[name('notification_url')] || '').trim();
    const removing = hasSecret && Boolean(values[name('clear_notification_secret')]);
    const result = testResultText(translate, testResult);

    // Each new result is said once by the page's live region (inside the drawer while it is open).
    useEffect(() => {
        if (result && announce) {
            announce(result);
        }
    }, [testResult]); // eslint-disable-line react-hooks/exhaustive-deps

    const reason = !url ? <Translate content="Ui.webhook.needsUrl" /> : blockedReason;
    return (
        <div className="rw-webhook">
            <FormFieldCheckbox
                name={name('notifications')}
                label={enableLabel || <Translate content="Operations.notifications" />}
                description={enableHint === undefined ? <Translate content="Operations.notificationsHint" /> : enableHint}
            />
            {on ? (
                <div className="rw-webhook__fields">
                    <FormFieldSelect name={name('notification_format')} label={<Translate content="Operations.notification_format" />} size="lg">
                        {NOTIFICATION_FORMATS.map(item => (
                            <SelectOption key={item} value={item}>{translate(`Operations.formats.${item}`)}</SelectOption>
                        ))}
                    </FormFieldSelect>
                    <CodeField
                        name={name('notification_url')}
                        label={<Translate content="Operations.notification_url" />}
                        description={format === 'telegram' ? <Translate content="Operations.telegramUrlHint" /> : null}
                        placeholder={notificationPlaceholder(format)}
                        required
                        inputProps={{ inputMode: 'url' }}
                    />
                    <div className="rw-cluster rw-webhook__test">
                        <DisabledReason reason={reason} visible>
                            <Button data-rw-action="test-notification" className="rw-target" icon={icon('send')} state={testing ? 'loading' : undefined} onClick={() => !testing && onTest()}>
                                <Translate content="Operations.testNotification" />
                            </Button>
                        </DisabledReason>
                        {result && !testing ? <StatusBadge intent={testResult.ok ? 'success' : 'danger'}>{result}</StatusBadge> : null}
                    </div>
                    {removing ? null : (
                        <FormFieldPassword
                            name={name('notification_secret')}
                            label={<Translate content="Operations.notification_secret" />}
                            description={<Translate content={hasSecret ? 'Operations.secretKept' : 'Operations.secretHint'} />}
                            autoComplete="new-password"
                            hideGenerateButton
                            hidePasswordMeter
                            size="fill"
                        />
                    )}
                    {hasSecret ? (
                        <FormFieldCheckbox
                            name={name('clear_notification_secret')}
                            label={<Translate content="Operations.clear_notification_secret" />}
                            onChange={checked => {
                                if (checked) {
                                    onChange(name('notification_secret'), '');
                                }
                            }}
                        />
                    ) : null}
                    {children}
                </div>
            ) : null}
        </div>
    );
};

WebhookFields.propTypes = {
    values: PropTypes.object.isRequired,
    prefix: PropTypes.oneOf(['', 'srv_']),
    hasSecret: PropTypes.bool,
    onChange: PropTypes.func.isRequired,
    onTest: PropTypes.func.isRequired,
    testing: PropTypes.bool,
    testResult: PropTypes.shape({
        ok: PropTypes.bool.isRequired,
        status: PropTypes.number,
        error: PropTypes.string,
    }),
    blockedReason: PropTypes.node,
    enableLabel: PropTypes.node,
    enableHint: PropTypes.node,
    children: PropTypes.node,
};

export default WebhookFields;
