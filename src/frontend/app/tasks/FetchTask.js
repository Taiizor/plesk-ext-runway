// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Drawer, FormFieldCheckbox, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { taskState } from '../../lib/actions';
import { formErrors } from '../../lib/api';
import { useLatest } from '../../lib/hooks';
import { useNotify } from '../../lib/useNotify';
import CodeField from '../../ui/CodeField';
import DisabledReason from '../../ui/DisabledReason';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import LiveRegion from '../../ui/LiveRegion';
import { REASON_TEXT } from '../texts';
import { afterJob } from './taskParts';

const EMPTY = { url: '', sha256: '', extract: false };
const FIELDS = ['url', 'sha256', 'extract'];
const ignore = () => null;

/** The body of api/app/fetch for the drawer's values. */
export const fetchBody = (values, siteId) => ({
    site_id: siteId,
    url: String(values.url || '').trim(),
    sha256: String(values.sha256 || '').trim().toLowerCase(),
    extract: Boolean(values.extract),
});

/**
 * "Download a binary" (task `fetch`, docs/UI-REDESIGN.md sections 3.2 and 6.4): the address of a
 * prebuilt executable or archive, its SHA-256 checksum and whether to extract it; "Download" starts
 * the helper's job (POST api/app/fetch) and the progress drawer takes this one's place. Enter does
 * not start it (the download replaces the application's files and restarts it). The field errors
 * of the server stand under their fields, any other refusal at the top. Unavailable with its reason
 * while the task cannot run (a deployment runs, the application is disabled, the domain suspended).
 */
const FetchTask = ({ app, open, setUrl, onClose, progress = true }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [values, setValues] = useState(EMPTY);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const begin = useLatest();
    useEffect(() => {
        if (open) {
            setValues(EMPTY);
            setError(null);
        }
    }, [open]);
    const state = app.describe ? taskState('fetch', app.describe, app.ctx) : { available: false, reason: 'loading' };
    let reason = state.available ? null : <Translate content={REASON_TEXT[state.reason] || REASON_TEXT.loading} />;
    if (!reason && !String(values.url || '').trim()) {
        reason = <Translate content="Task.fetch.enterUrl" />;
    }
    const errors = formErrors(error);
    const general = error && !FIELDS.some(field => errors[field]) ? error : null;
    const submit = () => {
        if (busy || reason) {
            return;
        }
        const current = begin();
        setBusy(true);
        setError(null);
        app.api.post('app/fetch', fetchBody(values, app.siteId)).then(result => {
            if (!current()) {
                return;
            }
            setBusy(false);
            notify('info', (result && result.message) || translate('Domain.messages.fetchStarted'));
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
            title={<Translate content="Task.fetch.title" />}
            subtitle={<Translate content="Domain.project.fetchSubtitle" />}
            placement="right"
            size="sm"
            onClose={busy ? undefined : onClose}
            className="rw-overlay rw-task-drawer"
            data-rw-drawer="task-fetch"
            form={{
                values,
                errors,
                onFieldChange: (name, value) => setValues(prev => ({ ...prev, [name]: value })),
                onSubmit: ignore,
                submitButton: false,
                applyButton: false,
                cancelButton: { 'data-rw-action': 'cancel', className: 'rw-target rw-card-drawer__cancel', disabled: busy },
                footerClassName: 'rw-card-drawer__footer',
                additionalButtons: [
                    <DisabledReason key="download" reason={busy ? null : reason} visible>
                        <Button intent="primary" className="rw-target rw-apply__button" icon={icon('download')} state={busy ? 'loading' : undefined} onClick={submit} data-rw-action="fetch">
                            <Translate content="Domain.project.fetchSubmit" />
                        </Button>
                    </DisabledReason>,
                ],
            }}
        >
            <div className="rw-stack" data-rw-task="fetch">
                {general ? <InlineNotice intent="danger" error={general} /> : null}
                <CodeField
                    name="url"
                    label={<Translate content="Domain.project.fetchUrl" />}
                    description={<Translate content="Domain.project.fetchUrlHint" />}
                    placeholder="https://"
                    required
                    inputProps={{ type: 'url' }}
                />
                <CodeField name="sha256" label={<Translate content="Domain.project.fetchSha256" />} description={<Translate content="Domain.project.fetchSha256Hint" />} />
                <FormFieldCheckbox
                    name="extract"
                    label={<Translate content="Domain.project.fetchExtract" />}
                    description={<Translate content="Domain.project.fetchExtractHint" />}
                />
                {open ? <LiveRegion /> : null}
            </div>
        </Drawer>
    );
};

FetchTask.propTypes = {
    app: PropTypes.object.isRequired,
    open: PropTypes.bool.isRequired,
    setUrl: PropTypes.func.isRequired,
    progress: PropTypes.bool,
    onClose: PropTypes.func.isRequired,
};

export default FetchTask;
