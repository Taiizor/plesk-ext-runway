// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Drawer, FormFieldCheckbox, FormFieldSelect, SelectOption, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { taskState } from '../../lib/actions';
import { formErrors } from '../../lib/api';
import { number } from '../../lib/fmt';
import { isObject, runtimeName, unixPossible } from '../../lib/format';
import { useLatest } from '../../lib/hooks';
import { useNotify } from '../../lib/useNotify';
import DisabledReason from '../../ui/DisabledReason';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import LiveRegion from '../../ui/LiveRegion';
import { useUid } from '../../ui/uid';
import { REASON_TEXT } from '../texts';
import { afterJob } from './taskParts';

/** How many names of the folder the drawer lists before "Overwrite existing files". */
const MAX_ENTRIES = 12;
const FIELDS = ['runtime', 'listen', 'enable', 'force'];
const ignore = () => null;

/**
 * What is in the application's folder that a sample would meet: {names, more} (the first names, and
 * how many are not listed), the folder's `tmp` (where the trigger files live) not counted. Empty
 * for a folder that does not exist or could not be read.
 */
export const folderEntries = data => {
    const inspect = isObject(data) && isObject(data.inspect) && typeof data.inspect.error !== 'string' ? data.inspect : null;
    const listed = inspect && Array.isArray(inspect.entries) ? inspect.entries.map(String) : [];
    const all = listed.filter(name => name !== 'tmp');
    const total = (inspect && typeof inspect.entry_count === 'number' ? inspect.entry_count : listed.length) - (listed.length - all.length);
    const names = all.slice(0, MAX_ENTRIES);
    return { names, more: Math.max(0, total - names.length), capped: Boolean(inspect && inspect.more) };
};

/** The values a sample starts with: the application's runtime and listen mode where they can be used, enabled. */
const startValues = (data, runtimes, unixFor) => {
    const config = isObject(data) && isObject(data.config) ? data.config : {};
    const runtime = runtimes.some(meta => meta.key === config.runtime) ? config.runtime : (runtimes[0] && runtimes[0].key) || '';
    const listen = config.listen === 'unix' && unixFor(runtime) ? 'unix' : 'tcp';
    return { runtime, listen, enable: true, force: false };
};

/**
 * "Create a sample application" (task `sample`, docs/UI-REDESIGN.md sections 3.2 and 6.4): the
 * runtime, the listen mode (a Unix socket only where a toolchain of the runtime can serve one) and
 * "Enable and start after creation". The sample is written into the application's folder: when
 * the folder holds files, the drawer lists them ("The folder already contains files:") before
 * "Overwrite existing files", and "Create" waits for that tick with its reason. A sample that starts
 * is a deployment: the progress drawer takes this one's place. Field errors (`force`, `listen`)
 * stand under their fields. Enter does not create it.
 */
const SampleTask = ({ app, open, setUrl, onClose, progress = true }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const id = useUid('sample');
    const data = app.data || {};
    const runtimes = Array.isArray(app.runtimes) ? app.runtimes : [];
    const unixFor = runtime => unixPossible(data.defaults, runtime, isObject(data.toolchains) ? data.toolchains[runtime] : []);
    const [values, setValues] = useState(() => startValues(data, runtimes, unixFor));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const begin = useLatest();
    useEffect(() => {
        if (open) {
            setValues(startValues(data, runtimes, unixFor));
            setError(null);
        }
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
    const folder = folderEntries(data);
    const errors = formErrors(error);
    const notEmpty = folder.names.length > 0 || Boolean(errors.force);
    const unixOk = unixFor(values.runtime);
    const state = app.describe ? taskState('sample', app.describe, app.ctx) : { available: false, reason: 'loading' };
    let reason = state.available ? null : <Translate content={REASON_TEXT[state.reason] || REASON_TEXT.loading} />;
    if (!reason && notEmpty && !values.force) {
        reason = <Translate content="Domain.project.sampleForceHint" />;
    }
    const general = error && !FIELDS.some(field => errors[field]) ? error : null;
    const change = (name, value) => setValues(prev => {
        const next = { ...prev, [name]: value };
        if (next.listen === 'unix' && !unixFor(next.runtime)) {
            next.listen = 'tcp';
        }
        return next;
    });
    const submit = () => {
        if (busy || reason) {
            return;
        }
        const current = begin();
        setBusy(true);
        setError(null);
        app.api.post('app/sample', {
            site_id: app.siteId, runtime: values.runtime, listen: values.listen, force: Boolean(notEmpty && values.force), enable: Boolean(values.enable),
        }).then(result => {
            if (!current()) {
                return;
            }
            setBusy(false);
            notify.success((result && result.message) || translate('Domain.messages.sampleCreated'));
            if (isObject(result) && isObject(result.config) && isObject(result.domain)) {
                app.page.setData(result);
            } else {
                app.page.reload();
            }
            if (typeof app.reloadFeatures === 'function') {
                app.reloadFeatures();
            }
            afterJob(app, result, setUrl, { progress });
        }, failure => {
            if (current()) {
                setBusy(false);
                setError(failure);
            }
        });
    };
    return (
        <Drawer
            isOpen={open}
            title={<Translate content="Domain.project.sampleTitle" />}
            subtitle={<Translate content="Domain.project.sampleSubtitle" />}
            placement="right"
            size="sm"
            onClose={busy ? undefined : onClose}
            className="rw-overlay rw-task-drawer"
            data-rw-drawer="task-sample"
            form={{
                values,
                errors,
                onFieldChange: change,
                onSubmit: ignore,
                submitButton: false,
                applyButton: false,
                cancelButton: { 'data-rw-action': 'cancel', className: 'rw-target rw-card-drawer__cancel', disabled: busy },
                footerClassName: 'rw-card-drawer__footer',
                additionalButtons: [
                    <DisabledReason key="create" reason={busy ? null : reason} visible>
                        <Button intent="primary" className="rw-target rw-apply__button" icon={icon('add')} state={busy ? 'loading' : undefined} onClick={submit} data-rw-action="create-sample">
                            <Translate content="Domain.project.sampleSubmit" />
                        </Button>
                    </DisabledReason>,
                ],
            }}
        >
            <div className="rw-stack" data-rw-task="sample">
                {general ? <InlineNotice intent="danger" error={general} /> : null}
                <FormFieldSelect name="runtime" label={<Translate content="Domain.form.runtime" />} required>
                    {runtimes.map(meta => <SelectOption key={meta.key} value={meta.key}>{runtimeName(translate, meta)}</SelectOption>)}
                </FormFieldSelect>
                <FormFieldSelect
                    name="listen"
                    label={<Translate content="Domain.form.listen" />}
                    description={<Translate content={unixOk ? 'Domain.project.sampleListenHint' : 'Domain.project.sampleUnixUnsupported'} />}
                >
                    <SelectOption value="tcp">{translate('Domain.form.listenTcp')}</SelectOption>
                    {unixOk ? <SelectOption value="unix">{translate('Domain.form.listenUnix')}</SelectOption> : null}
                </FormFieldSelect>
                <FormFieldCheckbox
                    name="enable"
                    label={<Translate content="Domain.project.sampleEnable" />}
                    description={<Translate content="Domain.project.sampleEnableHint" />}
                />
                {notEmpty ? (
                    <section className="rw-stack rw-stack--tight rw-sample__existing" aria-labelledby={`${id}-existing`} data-rw-existing="">
                        <p className="rw-sample__existing-title" id={`${id}-existing`}><Translate content="Task.sample.existing" /></p>
                        {folder.names.length ? (
                            <ul className="rw-chips" role="list">
                                {folder.names.map(name => <li key={name} className="rw-chip" dir="ltr" lang="en" translate="no">{name}</li>)}
                            </ul>
                        ) : null}
                        {folder.more > 0 ? (
                            <span className="rw-secondary">
                                <Translate content={folder.capped ? 'Domain.project.moreFilesCapped' : 'Domain.project.moreFiles'} params={{ count: number(folder.more) }} />
                            </span>
                        ) : null}
                        <p className="rw-secondary"><Translate content="Domain.project.sampleNotEmpty" /></p>
                        <FormFieldCheckbox name="force" label={<Translate content="Domain.project.sampleForce" />} />
                    </section>
                ) : null}
                {open ? <LiveRegion /> : null}
            </div>
        </Drawer>
    );
};

SampleTask.propTypes = {
    app: PropTypes.object.isRequired,
    open: PropTypes.bool.isRequired,
    setUrl: PropTypes.func.isRequired,
    progress: PropTypes.bool,
    onClose: PropTypes.func.isRequired,
};

export default SampleTask;
