// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import { taskState } from '../../lib/actions';
import { featureOptions } from '../../lib/cards';
import { isObject, isolate } from '../../lib/format';
import { downloadJson } from '../../lib/operations';
import ConfirmAction from '../../ui/ConfirmAction';
import DisabledReason from '../../ui/DisabledReason';
import InlineNotice from '../../ui/InlineNotice';
import { REASON_TEXT } from '../texts';
import { DefaultsFill, useOperation } from './opsParts';

/**
 * The drawer of "Backup and recovery" (card `backup`, docs/UI-REDESIGN.md sections 3.2 and 3.3):
 * include the recovery settings in Plesk backups, include the secrets, start after a restore, and
 * "Fill from server defaults" for administrators. While the stored backup is on, its two tasks:
 *
 * - "Export recovery settings" downloads the file (`export`); a file with secrets (the stored
 *   "include secrets") asks first, with "The file contains secrets." (section 8.6);
 * - "Restore recovery settings" opens the task's drawer in place of this one (lib/tasks.js
 *   `import`), unavailable with its reason as visible text while the application runs, and then
 *   offers the hero's "Stop" (with its question) next to it.
 *
 * Its save sends `backup`, `backup_secrets` and `restore_start` only and restarts nothing.
 */
const BackupForm = ({ values, onChange, ctx, readOnly = false }) => {
    const stored = featureOptions(ctx);
    const operation = useOperation(ctx);
    const [asking, setAsking] = useState(false);
    const exportNow = () => {
        operation.run('export').then(result => {
            if (!result) {
                return;
            }
            setAsking(false);
            if (!result.error && isObject(result.answer) && isObject(result.answer.bundle)) {
                downloadJson(`runway-${ctx.fileName || ctx.siteId}-recovery.json`, result.answer.bundle);
            }
        });
    };
    const restore = ctx.describe ? taskState('import', ctx.describe, ctx) : { available: false, reason: 'loading' };
    const restoreReason = restore.available ? null : <Translate content={REASON_TEXT[restore.reason] || REASON_TEXT.loading} />;
    const stop = restore.reason === 'mustBeStopped' && ctx.stopAction && !ctx.stopAction.disabled && typeof ctx.runAction === 'function' ? ctx.stopAction : null;
    return (
        <div className="rw-stack rw-stack--loose" data-rw-form="backup">
            <div className="rw-stack">
                <FormFieldCheckbox
                    name="backup"
                    disabled={readOnly}
                    label={<Translate content="Operations.backup" />}
                    description={<Translate content="Operations.backupHint" />}
                />
                {values.backup ? (
                    <FormFieldCheckbox
                        name="backup_secrets"
                        disabled={readOnly}
                        label={<Translate content="Operations.backup_secrets" />}
                        description={<Translate content="Operations.backupSecretsHint" />}
                    />
                ) : null}
                {values.backup ? (
                    <FormFieldCheckbox
                        name="restore_start"
                        disabled={readOnly}
                        label={<Translate content="Operations.restore_start" />}
                        description={<Translate content="Operations.restoreStartHint" />}
                    />
                ) : null}
                <DefaultsFill card="backup" values={values} onChange={onChange} ctx={ctx} readOnly={readOnly} />
            </div>
            {stored.backup ? (
                <div className="rw-stack" data-rw-backup-tasks="">
                    {operation.error ? <InlineNotice intent="danger" error={operation.error} /> : null}
                    <div className="rw-cluster">
                        <Button
                            className="rw-target"
                            state={operation.busy === 'export' && !asking ? 'loading' : undefined}
                            onClick={() => (stored.backup_secrets ? setAsking(true) : exportNow())}
                            data-rw-action="export-backup"
                        >
                            <Translate content="Task.export.title" />
                        </Button>
                    </div>
                    <div className="rw-cluster" data-rw-restore="">
                        <DisabledReason reason={restoreReason} visible>
                            <Button className="rw-target" onClick={() => ctx.openTask('import')} data-rw-action="import-backup">
                                <Translate content="Operations.importBackup" />
                            </Button>
                        </DisabledReason>
                        {stop ? (
                            <Button className="rw-target" onClick={() => ctx.runAction(stop)} data-rw-action="stop">
                                <Translate content="Domain.actions.stop" />
                            </Button>
                        ) : null}
                    </div>
                </div>
            ) : null}
            <ConfirmAction
                isOpen={asking}
                title={<Translate content="Confirm.export.title" params={{ domain: isolate(ctx.domain || '') }} />}
                consequences={[<Translate key="secrets" content="Task.export.secrets" />, <Translate key="hint" content="Operations.backupSecretsHint" />]}
                confirmLabel={<Translate content="Task.export.title" />}
                busy={operation.busy === 'export'}
                onConfirm={exportNow}
                onClose={() => (operation.busy ? null : setAsking(false))}
                focusAfterClose={() => document.querySelector('[data-rw-drawer="backup"] [data-rw-action="export-backup"]')}
            />
        </div>
    );
};

BackupForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default BackupForm;
