// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import {
    Button, Checkbox, FormField, FormFieldCheckbox, FormFieldSelect, FormFieldText, Section, SelectOption, Status, Translate, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { NOTIFICATION_EVENTS, NOTIFICATION_FORMATS, notificationPlaceholder } from '../lib/operations';

// i18n-keys: Operations.events.deploy_started Operations.events.deploy_succeeded Operations.events.deploy_failed Operations.events.health_restart Operations.events.health_paused Operations.events.health_recovered Operations.events.app_start Operations.events.app_stop Operations.events.app_crashed Operations.events.app_tampered Operations.events.recovery_restored Operations.events.memory_high Operations.events.cpu_high Operations.events.schedule_failed
// i18n-keys: Operations.formats.generic Operations.formats.slack Operations.formats.discord Operations.formats.telegram Operations.formats.teams Operations.formats.google_chat Operations.formats.ntfy
// i18n-keys: Operations.notificationsTitle Operations.notifications Operations.notificationsHint Operations.notification_url Operations.notification_format Operations.telegramUrlHint Operations.notification_secret Operations.secretHint Operations.secretKept Operations.clear_notification_secret
const tr = key => <Translate content={`Operations.${key}`} />;
const codeInput = { dir: 'ltr', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none' };

/**
 * The webhook notifications of the optional operations form (inside its `Form`): format, URL,
 * test button, signing secret and events. The panel keeps the test result and runs the test.
 */
const NotificationsSection = ({ values, hasSecret = false, blocked = false, testing = false, testResult = null, onTest, onChange }) => {
    const translate = useTranslate();
    const field = (name, hint = null, props = {}) => (
        <FormFieldText name={name} label={tr(name)} description={hint ? tr(hint) : null} inputProps={codeInput} {...props} />
    );
    const toggle = (name, hint = null) => (
        <FormFieldCheckbox name={name} label={tr(name)} description={hint ? tr(hint) : null} />
    );
    return (
        <Section title={tr('notificationsTitle')}>
            {toggle('notifications', 'notificationsHint')}
            {values.notifications && (
                <div>
                    <FormFieldSelect name="notification_format" label={tr('notification_format')} size="md">
                        {NOTIFICATION_FORMATS.map(fmt => (
                            <SelectOption key={fmt} value={fmt}>{translate(`Operations.formats.${fmt}`)}</SelectOption>
                        ))}
                    </FormFieldSelect>
                    {field('notification_url', values.notification_format === 'telegram' ? 'telegramUrlHint' : null, {
                        size: 'xl',
                        placeholder: notificationPlaceholder(values.notification_format),
                    })}
                    <FormField>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <Button
                                size="small"
                                icon="send"
                                disabled={blocked || !values.notification_url}
                                state={testing ? 'loading' : undefined}
                                onClick={onTest}
                            >
                                <Translate content="Operations.testNotification" />
                            </Button>
                            {testResult && (
                                <Status intent={testResult.ok ? 'success' : 'danger'}>
                                    {testResult.ok
                                        ? translate('Operations.testNotificationOk', { status: String(testResult.status) })
                                        : (testResult.error
                                            ? `${translate('Operations.testNotificationFailed')}: ${testResult.error}`
                                            : translate('Operations.testNotificationFailed'))}
                                </Status>
                            )}
                        </div>
                    </FormField>
                    {field('notification_secret', hasSecret ? 'secretKept' : 'secretHint', {
                        size: 'xl', inputProps: { ...codeInput, type: 'password', autoComplete: 'new-password' },
                    })}
                    {hasSecret && toggle('clear_notification_secret')}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 24px', marginTop: '12px' }}>
                        {NOTIFICATION_EVENTS.map(event => (
                            <Checkbox
                                key={event}
                                checked={values.notification_events.includes(event)}
                                onChange={checked => onChange('notification_events', checked
                                    ? [...values.notification_events, event] : values.notification_events.filter(item => item !== event))}
                            >{tr(`events.${event}`)}</Checkbox>
                        ))}
                    </div>
                </div>
            )}
        </Section>
    );
};

NotificationsSection.propTypes = {
    values: PropTypes.object.isRequired,
    hasSecret: PropTypes.bool,
    blocked: PropTypes.bool,
    testing: PropTypes.bool,
    testResult: PropTypes.object,
    onTest: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
};

export default NotificationsSection;
