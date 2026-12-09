// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import {
    Alert, Button, Checkbox, Form, FormFieldCheckbox, FormFieldSelect, FormFieldText, RouterLink, Section, SelectOption, Status, Tab, Tabs, Text, Toolbar, Translate, withStatusMessages, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { formErrors } from './lib/api';
import { useApi, useApiData } from './lib/hooks';
import { NOTIFICATION_EVENTS, NOTIFICATION_FORMATS, deliveryText, notificationPlaceholder } from './lib/operations';
import ErrorAlert from './components/ErrorAlert';
import { theme } from './lib/theme';

const FIELDS = ['portMin', 'portMax', 'buildTimeout', 'memoryMb', 'cpuPercent', 'tasks',
    'buildMemoryMb', 'buildCpuPercent', 'buildTasks', 'maxAppsPerSubscription', 'zeroDowntimeMaxReady', 'zeroDowntimeMaxDrain'];
/** Switches (booleans): the built-in updater, zero-downtime deployments for customers. */
const SWITCHES = ['updateCheck', 'updateAuto', 'zeroDowntimeCustomers', 'planPolicies'];
const OPS_BOOLS = ['history', 'diagnostics', 'preflight', 'releases', 'notifications', 'backup', 'restore_start'];
const OPS_NUMS = ['history_limit', 'min_free_mb', 'release_limit', 'release_max_mb'];
const ALL_OPS_KEYS = [...OPS_BOOLS, ...OPS_NUMS, 'notification_format', 'notification_url', 'notification_events'];
/** Server-wide webhook (stored by the helper; the secret is write-only). */
const SRV_KEYS = ['notifications', 'notification_format', 'notification_url', 'notification_secret', 'clear_notification_secret', 'notification_events'];
const SRV_DEFAULT_EVENTS = ['deploy_failed', 'health_paused', 'app_crashed', 'app_tampered'];
const KNOWN_FIELDS = [...FIELDS, ...SWITCHES, ...ALL_OPS_KEYS.map(key => `ops_${key}`), ...SRV_KEYS.map(key => `srv_${key}`)];
const codeInput = { dir: 'ltr', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none' };

const toFormValues = data => {
    const ops = (data && data.opsDefaults) || {};
    const flat = { ...data };
    OPS_BOOLS.forEach(key => { flat[`ops_${key}`] = Boolean(ops[key]); });
    OPS_NUMS.forEach(key => { flat[`ops_${key}`] = ops[key] !== undefined ? String(ops[key]) : ''; });
    flat.ops_notification_format = ops.notification_format || 'generic';
    flat.ops_notification_url = ops.notification_url || '';
    flat.ops_notification_events = Array.isArray(ops.notification_events)
        ? ops.notification_events : ['deploy_failed', 'health_restart', 'health_paused'];
    const srv = (data && data.serverNotifications && data.serverNotifications.options) || {};
    flat.srv_notifications = Boolean(srv.notifications);
    flat.srv_notification_format = srv.notification_format || 'generic';
    flat.srv_notification_url = srv.notification_url || '';
    flat.srv_notification_secret = '';
    flat.srv_clear_notification_secret = false;
    flat.srv_notification_events = Array.isArray(srv.notification_events) ? srv.notification_events : SRV_DEFAULT_EVENTS;
    return flat;
};

/** The server-wide webhook part of a settings body: a blank secret keeps the stored one. */
const serverNotificationsBody = values => {
    const body = {
        notifications: Boolean(values.srv_notifications),
        notification_format: values.srv_notification_format || 'generic',
        notification_url: String(values.srv_notification_url || '').trim(),
        notification_events: Array.isArray(values.srv_notification_events) ? values.srv_notification_events : [],
    };
    if (values.srv_notification_secret) {
        body.notification_secret = values.srv_notification_secret;
    }
    if (values.srv_clear_notification_secret) {
        body.clear_notification_secret = true;
    }
    return body;
};

/** Numeric strings become numbers, switches booleans; anything else is sent as typed (the server validates). */
const toBody = (values, withServerNotifications) => {
    const body = {};
    FIELDS.forEach(key => {
        if (values[key] === undefined) {
            return;
        }
        const text = String(values[key]).trim();
        body[key] = /^-?\d+$/.test(text) ? parseInt(text, 10) : text;
    });
    SWITCHES.forEach(key => {
        if (values[key] !== undefined) {
            body[key] = Boolean(values[key]);
        }
    });
    const ops = {};
    OPS_BOOLS.forEach(key => {
        if (values[`ops_${key}`] !== undefined) {
            ops[key] = Boolean(values[`ops_${key}`]);
        }
    });
    OPS_NUMS.forEach(key => {
        const raw = values[`ops_${key}`];
        if (raw !== undefined) {
            const text = String(raw).trim();
            ops[key] = /^-?\d+$/.test(text) ? parseInt(text, 10) : text;
        }
    });
    if (values.ops_notification_format !== undefined) {
        ops.notification_format = values.ops_notification_format;
    }
    if (values.ops_notification_url !== undefined) {
        ops.notification_url = values.ops_notification_url;
    }
    if (Array.isArray(values.ops_notification_events)) {
        ops.notification_events = values.ops_notification_events;
    }
    body.opsDefaults = ops;
    if (withServerNotifications) {
        body.serverNotifications = serverNotificationsBody(values);
    }
    return body;
};

const NumberField = props => (
    <FormFieldText
        size="md"
        inputProps={{
            inputMode: 'numeric',
            autoCorrect: 'off',
            autoCapitalize: 'none',
            spellCheck: false,
        }}
        {...props}
    />
);

/**
 * Server-wide settings (administrators only): categorized tabs, preset profiles,
 * port range, default limits, build limits, zero-downtime and updater.
 */
const Settings = ({ baseUrl, statusMessages }) => {
    const api = useApi(baseUrl);
    const translate = useTranslate();
    const settings = useApiData(() => api.get('settings'), [api]);
    const [values, setValues] = useState(null);
    const [error, setError] = useState(null);
    const [saving, setSaving] = useState(false);
    const [activeTab, setActiveTab] = useState(0);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState(null);
    const serverNotifications = settings.data && settings.data.serverNotifications;

    const save = formValues => {
        setSaving(true);
        setError(null);
        api.post('settings', toBody(formValues, Boolean(serverNotifications))).then(result => {
            setSaving(false);
            setValues(null);
            settings.setData(result);
            statusMessages.add({ intent: 'success', message: translate('Settings.saved') });
        }, err => {
            setSaving(false);
            setError(err);
            if (!err.fieldErrors) {
                statusMessages.add({ intent: 'danger', message: err.message });
            }
        });
    };

    if (!settings.data) {
        return <ErrorAlert error={settings.error} />;
    }
    const current = values || toFormValues(settings.data);

    const testServerNotification = () => {
        const body = serverNotificationsBody(current);
        setTesting(true);
        setTestResult(null);
        api.post('settings/test-notification', {
            options: {
                notification_url: body.notification_url,
                notification_format: body.notification_format,
                notification_secret: body.notification_secret || '',
                clear_notification_secret: Boolean(body.clear_notification_secret),
            },
        }).then(result => {
            setTesting(false);
            const status = result && result.result && result.result.status ? result.result.status : 200;
            setTestResult({ ok: true, text: translate('Operations.testNotificationOk', { status: String(status) }) });
        }, err => {
            setTesting(false);
            const reason = err && err.message ? err.message : '';
            setTestResult({ ok: false, text: [translate('Operations.testNotificationFailed'), reason].filter(Boolean).join(': ') });
        });
    };
    const unknownErrors = error && error.fieldErrors
        ? Object.keys(error.fieldErrors).filter(key => KNOWN_FIELDS.indexOf(key) === -1)
            .map(key => [].concat(error.fieldErrors[key]).join(' '))
        : [];

    const applyPreset = presetName => {
        if (presetName === 'vps') {
            setValues({
                ...current,
                memoryMb: 256,
                cpuPercent: 50,
                tasks: 128,
                buildTimeout: 1800,
                buildMemoryMb: 1024,
                buildCpuPercent: 50,
                buildTasks: 1024,
            });
            statusMessages.add({ intent: 'info', message: translate('Settings.presetApplied', { name: translate('Settings.presetVps') }) });
        } else if (presetName === 'standard') {
            setValues({
                ...current,
                memoryMb: 512,
                cpuPercent: 100,
                tasks: 512,
                buildTimeout: 3600,
                buildMemoryMb: 2048,
                buildCpuPercent: 100,
                buildTasks: 2048,
            });
            statusMessages.add({ intent: 'info', message: translate('Settings.presetApplied', { name: translate('Settings.presetStandard') }) });
        } else if (presetName === 'high') {
            setValues({
                ...current,
                memoryMb: 2048,
                cpuPercent: 400,
                tasks: 2048,
                buildTimeout: 7200,
                buildMemoryMb: 4096,
                buildCpuPercent: 200,
                buildTasks: 4096,
            });
            statusMessages.add({ intent: 'info', message: translate('Settings.presetApplied', { name: translate('Settings.presetHigh') }) });
        }
    };

    return (
        <div>
            <Toolbar style={{ flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
                <Button component={RouterLink} to="/overview" icon="arrow-left" ghost>
                    <Translate content="Common.backToOverview" />
                </Button>
            </Toolbar>

            {/* Preset Profiles Bar */}
            <div style={{
                background: theme.surface,
                border: `1px solid ${theme.borderSubtle}`,
                borderRadius: '8px',
                padding: '12px 16px',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
            }}>
                <div>
                    <span style={{ fontWeight: 600, fontSize: '13px', color: theme.text }}>
                        <Translate content="Settings.quickPresets" />
                    </span>
                    <span style={{ fontSize: '12px', color: theme.textSubtle, marginLeft: '8px' }}>
                        <Translate content="Settings.quickPresetsHint" />
                    </span>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <Button size="small" onClick={() => applyPreset('vps')}>
                        <Translate content="Settings.presetVps" />
                    </Button>
                    <Button size="small" intent="primary" onClick={() => applyPreset('standard')}>
                        <Translate content="Settings.presetStandard" />
                    </Button>
                    <Button size="small" onClick={() => applyPreset('high')}>
                        <Translate content="Settings.presetHigh" />
                    </Button>
                </div>
            </div>

            {error && error.fieldErrors && (
                <Alert intent="danger">
                    <Translate content="Common.fixErrors" />
                    {unknownErrors.map(message => <div key={message}>{message}</div>)}
                </Alert>
            )}

            <Form
                values={current}
                errors={formErrors(error)}
                state={saving ? 'submit' : undefined}
                onFieldChange={(name, value) => setValues({ ...current, [name]: value })}
                onSubmit={save}
                submitButton={{ children: <Translate content="Common.save" /> }}
                applyButton={false}
                cancelButton={false}
            >
                <Tabs active={activeTab + 1}>
                    <Tab title={<Translate content="Settings.sectionDefaults" />} onActivate={() => setActiveTab(0)}>
                        <div style={{ paddingTop: '12px' }}>
                            <NumberField name="memoryMb" label={<Translate content="Settings.memoryMb" />} description={<Translate content="Settings.memoryMbHint" />} />
                            <NumberField name="cpuPercent" label={<Translate content="Settings.cpuPercent" />} description={<Translate content="Settings.cpuPercentHint" />} />
                            <NumberField name="tasks" label={<Translate content="Settings.tasks" />} description={<Translate content="Settings.tasksHint" />} />
                        </div>
                    </Tab>

                    <Tab title={<Translate content="Settings.sectionPorts" />} onActivate={() => setActiveTab(1)}>
                        <div style={{ paddingTop: '12px' }}>
                            <NumberField name="portMin" label={<Translate content="Settings.portMin" />} description={<Translate content="Settings.portMinHint" />} />
                            <NumberField name="portMax" label={<Translate content="Settings.portMax" />} description={<Translate content="Settings.portMaxHint" />} />
                        </div>
                    </Tab>

                    <Tab title={<Translate content="Settings.sectionBuilds" />} onActivate={() => setActiveTab(2)}>
                        <div style={{ paddingTop: '12px' }}>
                            <NumberField name="buildTimeout" label={<Translate content="Settings.buildTimeout" />} description={<Translate content="Settings.buildTimeoutHint" />} />
                            <NumberField name="buildMemoryMb" label={<Translate content="Settings.buildMemoryMb" />} description={<Translate content="Settings.buildMemoryMbHint" />} />
                            <NumberField name="buildCpuPercent" label={<Translate content="Settings.buildCpuPercent" />} description={<Translate content="Settings.buildCpuPercentHint" />} />
                            <NumberField name="buildTasks" label={<Translate content="Settings.buildTasks" />} description={<Translate content="Settings.buildTasksHint" />} />
                        </div>
                    </Tab>

                    <Tab title={<Translate content="Settings.sectionSubscriptions" />} onActivate={() => setActiveTab(3)}>
                        <div style={{ paddingTop: '12px' }}>
                            <FormFieldCheckbox
                                name="planPolicies"
                                label={<Translate content="Settings.planPolicies" />}
                                description={<Translate content="Settings.planPoliciesHint" />}
                            />
                            <NumberField
                                name="maxAppsPerSubscription"
                                label={<Translate content="Settings.maxAppsPerSubscription" />}
                                description={<Translate content="Settings.maxAppsPerSubscriptionHint" />}
                            />
                        </div>
                    </Tab>

                    <Tab title={<Translate content="Settings.sectionZeroDowntime" />} onActivate={() => setActiveTab(4)}>
                        <div style={{ paddingTop: '12px' }}>
                            <FormFieldCheckbox
                                name="zeroDowntimeCustomers"
                                label={<Translate content="Settings.zeroDowntimeCustomers" />}
                                description={<Translate content="Settings.zeroDowntimeCustomersHint" />}
                            />
                            <NumberField
                                name="zeroDowntimeMaxReady"
                                label={<Translate content="Settings.zeroDowntimeMaxReady" />}
                                description={<Translate content="Settings.zeroDowntimeMaxReadyHint" />}
                            />
                            <NumberField
                                name="zeroDowntimeMaxDrain"
                                label={<Translate content="Settings.zeroDowntimeMaxDrain" />}
                                description={<Translate content="Settings.zeroDowntimeMaxDrainHint" />}
                            />
                            <div style={{ marginTop: '20px', borderTop: `1px solid ${theme.borderSubtle}`, paddingTop: '16px' }}>
                                <Section title={<Translate content="Settings.sectionUpdates" />}>
                                    <FormFieldCheckbox
                                        name="updateCheck"
                                        label={<Translate content="Settings.updateCheck" />}
                                        description={<Translate content="Settings.updateCheckHint" />}
                                    />
                                    <FormFieldCheckbox
                                        name="updateAuto"
                                        label={<Translate content="Settings.updateAuto" />}
                                        description={<Translate content="Settings.updateAutoHint" />}
                                        disabled={!current.updateCheck}
                                    />
                                    <Text intent="muted" fontSize="sm"><Translate content="Settings.updatePrivacy" /></Text>
                                </Section>
                            </div>
                        </div>
                    </Tab>

                    <Tab title={<Translate content="Settings.sectionOperations" />} onActivate={() => setActiveTab(5)}>
                        <div style={{ paddingTop: '12px' }}>
                            <div style={{ marginBottom: '12px' }}>
                                <Text intent="muted" fontSize="sm"><Translate content="Settings.sectionOperationsHint" /></Text>
                            </div>
                            <FormFieldCheckbox name="ops_history" label={<Translate content="Operations.history" />} />
                            {current.ops_history && (
                                <NumberField name="ops_history_limit" label={<Translate content="Operations.history_limit" />} description={<Translate content="Operations.historyHint" />} />
                            )}
                            <FormFieldCheckbox name="ops_diagnostics" label={<Translate content="Operations.diagnostics" />} />
                            {current.ops_diagnostics && (
                                <FormFieldCheckbox name="ops_preflight" label={<Translate content="Operations.preflight" />} description={<Translate content="Operations.preflightHint" />} />
                            )}
                            {(current.ops_diagnostics || current.ops_releases) && (
                                <NumberField name="ops_min_free_mb" label={<Translate content="Operations.min_free_mb" />} />
                            )}
                            <FormFieldCheckbox name="ops_releases" label={<Translate content="Operations.releases" />} description={<Translate content="Operations.releasesHint" />} />
                            {current.ops_releases && (
                                <div>
                                    <NumberField name="ops_release_limit" label={<Translate content="Operations.release_limit" />} description={<Translate content="Operations.retentionHint" />} />
                                    <NumberField name="ops_release_max_mb" label={<Translate content="Operations.release_max_mb" />} description={<Translate content="Operations.sizeHint" />} />
                                </div>
                            )}
                            <FormFieldCheckbox name="ops_notifications" label={<Translate content="Operations.notifications" />} description={<Translate content="Operations.notificationsHint" />} />
                            {current.ops_notifications && (
                                <div>
                                    <FormFieldSelect name="ops_notification_format" label={<Translate content="Operations.notification_format" />} size="md">
                                        {NOTIFICATION_FORMATS.map(fmt => (
                                            <SelectOption key={fmt} value={fmt}>{translate(`Operations.formats.${fmt}`)}</SelectOption>
                                        ))}
                                    </FormFieldSelect>
                                    <FormFieldText
                                        name="ops_notification_url"
                                        label={<Translate content="Operations.notification_url" />}
                                        description={current.ops_notification_format === 'telegram' ? <Translate content="Operations.telegramUrlHint" /> : null}
                                        placeholder={notificationPlaceholder(current.ops_notification_format)}
                                        size="xl"
                                        inputProps={codeInput}
                                    />
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 24px', marginTop: '12px', marginBottom: '12px' }}>
                                        {NOTIFICATION_EVENTS.map(ev => {
                                            const picked = Array.isArray(current.ops_notification_events) ? current.ops_notification_events : [];
                                            return (
                                                <Checkbox
                                                    key={ev}
                                                    checked={picked.includes(ev)}
                                                    onChange={checked => setValues({
                                                        ...current,
                                                        ops_notification_events: checked ? [...picked, ev] : picked.filter(item => item !== ev),
                                                    })}
                                                >
                                                    <Translate content={`Operations.events.${ev}`} />
                                                </Checkbox>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                            <FormFieldCheckbox name="ops_backup" label={<Translate content="Operations.backup" />} description={<Translate content="Operations.backupHint" />} />
                            {current.ops_backup && (
                                <FormFieldCheckbox name="ops_restore_start" label={<Translate content="Operations.restore_start" />} description={<Translate content="Operations.restoreStartHint" />} />
                            )}
                            {serverNotifications && (
                                <div style={{ marginTop: '20px', borderTop: `1px solid ${theme.borderSubtle}`, paddingTop: '16px' }}>
                                    <Section title={<Translate content="Settings.sectionServerNotifications" />}>
                                        <FormFieldCheckbox
                                            name="srv_notifications"
                                            label={<Translate content="Settings.serverNotifications" />}
                                            description={<Translate content="Settings.serverNotificationsHint" />}
                                        />
                                        {current.srv_notifications && (
                                            <div>
                                                <FormFieldSelect name="srv_notification_format" label={<Translate content="Operations.notification_format" />} size="md">
                                                    {NOTIFICATION_FORMATS.map(fmt => (
                                                        <SelectOption key={fmt} value={fmt}>{translate(`Operations.formats.${fmt}`)}</SelectOption>
                                                    ))}
                                                </FormFieldSelect>
                                                <FormFieldText
                                                    name="srv_notification_url"
                                                    label={<Translate content="Operations.notification_url" />}
                                                    description={current.srv_notification_format === 'telegram' ? <Translate content="Operations.telegramUrlHint" /> : null}
                                                    placeholder={notificationPlaceholder(current.srv_notification_format)}
                                                    size="xl"
                                                    inputProps={codeInput}
                                                />
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', margin: '4px 0 12px' }}>
                                                    <Button
                                                        size="small"
                                                        icon="send"
                                                        disabled={saving || testing || !current.srv_notification_url}
                                                        state={testing ? 'loading' : undefined}
                                                        onClick={testServerNotification}
                                                    >
                                                        <Translate content="Operations.testNotification" />
                                                    </Button>
                                                    {testResult && <Status intent={testResult.ok ? 'success' : 'danger'}>{testResult.text}</Status>}
                                                </div>
                                                <FormFieldText
                                                    name="srv_notification_secret"
                                                    label={<Translate content="Operations.notification_secret" />}
                                                    description={<Translate content={serverNotifications.options && serverNotifications.options.has_notification_secret
                                                        ? 'Operations.secretKept' : 'Operations.secretHint'} />}
                                                    size="xl"
                                                    inputProps={{ ...codeInput, type: 'password', autoComplete: 'new-password' }}
                                                />
                                                {serverNotifications.options && serverNotifications.options.has_notification_secret && (
                                                    <FormFieldCheckbox name="srv_clear_notification_secret" label={<Translate content="Operations.clear_notification_secret" />} />
                                                )}
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 24px', marginTop: '12px', marginBottom: '12px' }}>
                                                    {NOTIFICATION_EVENTS.map(ev => {
                                                        const picked = Array.isArray(current.srv_notification_events) ? current.srv_notification_events : [];
                                                        return (
                                                            <Checkbox
                                                                key={ev}
                                                                checked={picked.includes(ev)}
                                                                onChange={checked => setValues({
                                                                    ...current,
                                                                    srv_notification_events: checked ? [...picked, ev] : picked.filter(item => item !== ev),
                                                                })}
                                                            >
                                                                <Translate content={`Operations.events.${ev}`} />
                                                            </Checkbox>
                                                        );
                                                    })}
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
                            )}
                        </div>
                    </Tab>
                </Tabs>
            </Form>
        </div>
    );
};

Settings.propTypes = {
    baseUrl: PropTypes.string.isRequired,
    statusMessages: PropTypes.object.isRequired,
};

export default withStatusMessages(Settings);
