// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import {
    Button, Checkbox, FormFieldCheckbox, FormFieldSelect, FormFieldText, Section, SelectOption, Status, Text, Translate, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { NOTIFICATION_FORMATS, SERVER_NOTIFICATION_EVENTS, deliveryText, notificationPlaceholder } from '../lib/operations';
import { serverTestOptions, toggleEvent } from '../lib/settings';
import { theme } from '../lib/theme';

// i18n-keys: Operations.events.deploy_started Operations.events.deploy_succeeded Operations.events.deploy_failed Operations.events.health_restart Operations.events.health_paused Operations.events.health_recovered Operations.events.app_start Operations.events.app_stop Operations.events.app_crashed Operations.events.app_tampered Operations.events.recovery_restored Operations.events.memory_high Operations.events.cpu_high Operations.events.schedule_failed Operations.events.disk_low
// i18n-keys: Operations.formats.generic Operations.formats.slack Operations.formats.discord Operations.formats.telegram Operations.formats.teams Operations.formats.google_chat Operations.formats.ntfy
const codeInput = { dir: 'ltr', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none' };

/**
 * "Send test notification" of the server-wide webhook: {testing, testResult, test(values)}.
 * The settings page keeps this state, so the result survives switching tabs (Tabs render only
 * the active tab).
 */
export const useServerWebhookTest = api => {
    const translate = useTranslate();
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState(null);
    const test = values => {
        setTesting(true);
        setTestResult(null);
        api.post('settings/test-notification', { options: serverTestOptions(values) }).then(result => {
            setTesting(false);
            const status = result && result.result && result.result.status ? result.result.status : 200;
            setTestResult({ ok: true, text: translate('Operations.testNotificationOk', { status: String(status) }) });
        }, err => {
            setTesting(false);
            const reason = err && err.message ? err.message : '';
            setTestResult({ ok: false, text: [translate('Operations.testNotificationFailed'), reason].filter(Boolean).join(': ') });
        });
    };
    return { testing, testResult, test };
};

/**
 * The server-wide webhook of the settings form ("srv_*" form values, stored by the helper; the
 * secret is write-only) with its test button and the last delivery.
 */
const ServerWebhookSection = ({ values, serverNotifications, saving = false, testing = false, testResult = null, onTest, onChange }) => {
    const translate = useTranslate();
    const hasSecret = Boolean(serverNotifications.options && serverNotifications.options.has_notification_secret);
    const picked = Array.isArray(values.srv_notification_events) ? values.srv_notification_events : [];
    return (
        <div style={{ marginTop: '20px', borderTop: `1px solid ${theme.borderSubtle}`, paddingTop: '16px' }}>
            <Section title={<Translate content="Settings.sectionServerNotifications" />}>
                <FormFieldCheckbox
                    name="srv_notifications"
                    label={<Translate content="Settings.serverNotifications" />}
                    description={<Translate content="Settings.serverNotificationsHint" />}
                />
                {values.srv_notifications && (
                    <div>
                        <FormFieldSelect name="srv_notification_format" label={<Translate content="Operations.notification_format" />} size="md">
                            {NOTIFICATION_FORMATS.map(fmt => (
                                <SelectOption key={fmt} value={fmt}>{translate(`Operations.formats.${fmt}`)}</SelectOption>
                            ))}
                        </FormFieldSelect>
                        <FormFieldText
                            name="srv_notification_url"
                            label={<Translate content="Operations.notification_url" />}
                            description={values.srv_notification_format === 'telegram' ? <Translate content="Operations.telegramUrlHint" /> : null}
                            placeholder={notificationPlaceholder(values.srv_notification_format)}
                            size="xl"
                            inputProps={codeInput}
                        />
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', margin: '4px 0 12px' }}>
                            <Button
                                size="small"
                                icon="send"
                                disabled={saving || testing || !values.srv_notification_url}
                                state={testing ? 'loading' : undefined}
                                onClick={onTest}
                            >
                                <Translate content="Operations.testNotification" />
                            </Button>
                            {testResult && <Status intent={testResult.ok ? 'success' : 'danger'}>{testResult.text}</Status>}
                        </div>
                        <FormFieldText
                            name="srv_notification_secret"
                            label={<Translate content="Operations.notification_secret" />}
                            description={<Translate content={hasSecret ? 'Operations.secretKept' : 'Operations.secretHint'} />}
                            size="xl"
                            inputProps={{ ...codeInput, type: 'password', autoComplete: 'new-password' }}
                        />
                        {hasSecret && (
                            <FormFieldCheckbox name="srv_clear_notification_secret" label={<Translate content="Operations.clear_notification_secret" />} />
                        )}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 24px', marginTop: '12px', marginBottom: '12px' }}>
                            {SERVER_NOTIFICATION_EVENTS.map(ev => (
                                <Checkbox
                                    key={ev}
                                    checked={picked.includes(ev)}
                                    onChange={checked => onChange('srv_notification_events', toggleEvent(picked, ev, checked))}
                                >
                                    <Translate content={`Operations.events.${ev}`} />
                                </Checkbox>
                            ))}
                        </div>
                    </div>
                )}
                {serverNotifications.last && (
                    <Text intent="muted" fontSize="sm">
                        <Translate content="Operations.lastNotification" />
                        {': '}
                        {[serverNotifications.last.domain, deliveryText(translate, serverNotifications.last)].filter(Boolean).join(' — ')}
                    </Text>
                )}
            </Section>
        </div>
    );
};

ServerWebhookSection.propTypes = {
    values: PropTypes.object.isRequired,
    serverNotifications: PropTypes.object.isRequired,
    saving: PropTypes.bool,
    testing: PropTypes.bool,
    testResult: PropTypes.object,
    onTest: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
};

export default ServerWebhookSection;
