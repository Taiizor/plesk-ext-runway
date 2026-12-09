// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import {
    Checkbox, FormFieldCheckbox, FormFieldSelect, FormFieldText, SelectOption, Text, Translate, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { NOTIFICATION_EVENTS, NOTIFICATION_FORMATS, notificationPlaceholder } from '../lib/operations';
import { toggleEvent } from '../lib/settings';
import NumberField from './NumberField';

// i18n-keys: Operations.events.deploy_started Operations.events.deploy_succeeded Operations.events.deploy_failed Operations.events.health_restart Operations.events.health_paused Operations.events.health_recovered Operations.events.app_start Operations.events.app_stop Operations.events.app_crashed Operations.events.app_tampered Operations.events.recovery_restored Operations.events.memory_high Operations.events.cpu_high Operations.events.schedule_failed
// i18n-keys: Operations.formats.generic Operations.formats.slack Operations.formats.discord Operations.formats.telegram Operations.formats.teams Operations.formats.google_chat Operations.formats.ntfy
const codeInput = { dir: 'ltr', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none' };

/**
 * The "Operations defaults" tab of the settings form: the optional operations that new
 * applications start with ("ops_*" form values). `children` follow the fields (the server-wide
 * webhook).
 */
const OpsDefaultsTab = ({ values, onChange, children = null }) => {
    const translate = useTranslate();
    const picked = Array.isArray(values.ops_notification_events) ? values.ops_notification_events : [];
    return (
        <div style={{ paddingTop: '12px' }}>
            <div style={{ marginBottom: '12px' }}>
                <Text intent="muted" fontSize="sm"><Translate content="Settings.sectionOperationsHint" /></Text>
            </div>
            <FormFieldCheckbox name="ops_history" label={<Translate content="Operations.history" />} />
            {values.ops_history && (
                <NumberField name="ops_history_limit" label={<Translate content="Operations.history_limit" />} description={<Translate content="Operations.historyHint" />} />
            )}
            <FormFieldCheckbox name="ops_diagnostics" label={<Translate content="Operations.diagnostics" />} />
            {values.ops_diagnostics && (
                <FormFieldCheckbox name="ops_preflight" label={<Translate content="Operations.preflight" />} description={<Translate content="Operations.preflightHint" />} />
            )}
            {(values.ops_diagnostics || values.ops_releases) && (
                <NumberField name="ops_min_free_mb" label={<Translate content="Operations.min_free_mb" />} />
            )}
            <FormFieldCheckbox name="ops_releases" label={<Translate content="Operations.releases" />} description={<Translate content="Operations.releasesHint" />} />
            {values.ops_releases && (
                <div>
                    <NumberField name="ops_release_limit" label={<Translate content="Operations.release_limit" />} description={<Translate content="Operations.retentionHint" />} />
                    <NumberField name="ops_release_max_mb" label={<Translate content="Operations.release_max_mb" />} description={<Translate content="Operations.sizeHint" />} />
                </div>
            )}
            <FormFieldCheckbox name="ops_notifications" label={<Translate content="Operations.notifications" />} description={<Translate content="Operations.notificationsHint" />} />
            {values.ops_notifications && (
                <div>
                    <FormFieldSelect name="ops_notification_format" label={<Translate content="Operations.notification_format" />} size="md">
                        {NOTIFICATION_FORMATS.map(fmt => (
                            <SelectOption key={fmt} value={fmt}>{translate(`Operations.formats.${fmt}`)}</SelectOption>
                        ))}
                    </FormFieldSelect>
                    <FormFieldText
                        name="ops_notification_url"
                        label={<Translate content="Operations.notification_url" />}
                        description={values.ops_notification_format === 'telegram' ? <Translate content="Operations.telegramUrlHint" /> : null}
                        placeholder={notificationPlaceholder(values.ops_notification_format)}
                        size="xl"
                        inputProps={codeInput}
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 24px', marginTop: '12px', marginBottom: '12px' }}>
                        {NOTIFICATION_EVENTS.map(ev => (
                            <Checkbox
                                key={ev}
                                checked={picked.includes(ev)}
                                onChange={checked => onChange('ops_notification_events', toggleEvent(picked, ev, checked))}
                            >
                                <Translate content={`Operations.events.${ev}`} />
                            </Checkbox>
                        ))}
                    </div>
                </div>
            )}
            <FormFieldCheckbox name="ops_backup" label={<Translate content="Operations.backup" />} description={<Translate content="Operations.backupHint" />} />
            {values.ops_backup && (
                <FormFieldCheckbox name="ops_restore_start" label={<Translate content="Operations.restore_start" />} description={<Translate content="Operations.restoreStartHint" />} />
            )}
            {children}
        </div>
    );
};

OpsDefaultsTab.propTypes = {
    values: PropTypes.object.isRequired,
    onChange: PropTypes.func.isRequired,
    children: PropTypes.node,
};

export default OpsDefaultsTab;
