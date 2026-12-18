// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { FormFieldCheckbox, FormFieldSelect, SelectOption, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { NOTIFICATION_EVENTS, NOTIFICATION_FORMATS, notificationPlaceholder } from '../../lib/operations';
import CodeField from '../../ui/CodeField';
import EventPicker from '../../ui/EventPicker';
import NumberField from '../../ui/NumberField';
import SwitchRow from '../../ui/SwitchRow';
import { rangeOf } from './parts';

// i18n-keys: Operations.formats.generic Operations.formats.slack Operations.formats.discord Operations.formats.telegram Operations.formats.teams Operations.formats.google_chat Operations.formats.ntfy

/**
 * The drawer of "Defaults for new applications" (card `defaults`, docs/UI-REDESIGN.md section
 * 3.5): the five operations groups that a new application starts with, each a switch row with its
 * own fields under it while it is on: deployment history, diagnostics with the preflight block
 * and the disk reserve, release directories, the webhook template (format, endpoint, events; the
 * signing secret stays per domain) and the backup. The fields are "ops_<key>", the names of the
 * server's field errors. The labels of the deployment records and of the releases to keep name
 * their ranges already, so those fields do not repeat them.
 */
const Defaults = ({ values, onChange, ctx = null }) => {
    const translate = useTranslate();
    const toggle = name => ({ checked: Boolean(values[name]), onChange: checked => onChange(name, Boolean(checked)) });
    const format = values.ops_notification_format || 'generic';
    const reserve = (
        <NumberField key="reserve" name="ops_min_free_mb" label={<Translate content="Operations.min_free_mb" />} {...rangeOf(ctx, 'operations', 'min_free_mb')} />
    );
    return (
        <div className="rw-stack" data-rw-form="defaults">
            <p className="rw-secondary rw-server-note"><Translate content="Settings.sectionOperationsHint" /></p>
            <SwitchRow title={<Translate content="Operations.history" />} description={<Translate content="Operations.historyHint" />} {...toggle('ops_history')}>
                <NumberField name="ops_history_limit" label={<Translate content="Operations.history_limit" />} />
            </SwitchRow>
            <SwitchRow title={<Translate content="Operations.diagnostics" />} {...toggle('ops_diagnostics')}>
                <FormFieldCheckbox name="ops_preflight" label={<Translate content="Operations.preflight" />} description={<Translate content="Operations.preflightHint" />} />
                {reserve}
            </SwitchRow>
            <SwitchRow title={<Translate content="Operations.releases" />} description={<Translate content="Operations.releasesHint" />} {...toggle('ops_releases')}>
                <NumberField name="ops_release_limit" label={<Translate content="Operations.release_limit" />} description={<Translate content="Operations.retentionHint" />} />
                <NumberField name="ops_release_max_mb" label={<Translate content="Operations.release_max_mb" />} {...rangeOf(ctx, 'operations', 'release_max_mb')}
                    description={<Translate content="Operations.sizeHint" />} />
                {/* The disk reserve also guards release builds; it stands once, under diagnostics while that is on. */}
                {values.ops_diagnostics ? null : reserve}
            </SwitchRow>
            <SwitchRow title={<Translate content="Operations.notifications" />} description={<Translate content="Operations.notificationsHint" />} {...toggle('ops_notifications')}>
                <FormFieldSelect name="ops_notification_format" label={<Translate content="Operations.notification_format" />} size="lg">
                    {NOTIFICATION_FORMATS.map(item => (
                        <SelectOption key={item} value={item}>{translate(`Operations.formats.${item}`)}</SelectOption>
                    ))}
                </FormFieldSelect>
                <CodeField
                    name="ops_notification_url"
                    label={<Translate content="Operations.notification_url" />}
                    description={format === 'telegram' ? <Translate content="Operations.telegramUrlHint" /> : null}
                    placeholder={notificationPlaceholder(format)}
                    required
                    inputProps={{ inputMode: 'url' }}
                />
                <EventPicker
                    value={Array.isArray(values.ops_notification_events) ? values.ops_notification_events : []}
                    onChange={list => onChange('ops_notification_events', list)}
                    events={NOTIFICATION_EVENTS}
                />
            </SwitchRow>
            <SwitchRow title={<Translate content="Operations.backup" />} description={<Translate content="Operations.backupHint" />} {...toggle('ops_backup')}>
                <FormFieldCheckbox name="ops_restore_start" label={<Translate content="Operations.restore_start" />} description={<Translate content="Operations.restoreStartHint" />} />
            </SwitchRow>
        </div>
    );
};

Defaults.propTypes = {
    values: PropTypes.object.isRequired,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object,
};

export default Defaults;
