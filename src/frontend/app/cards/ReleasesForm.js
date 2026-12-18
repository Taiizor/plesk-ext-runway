// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import { deployRunning, taskState } from '../../lib/actions';
import { featureOptions, fieldRange } from '../../lib/cards';
import { number } from '../../lib/fmt';
import { isObject, isolate } from '../../lib/format';
import CodeField from '../../ui/CodeField';
import ConfirmAction from '../../ui/ConfirmAction';
import DisabledReason from '../../ui/DisabledReason';
import InlineNotice from '../../ui/InlineNotice';
import KeyValueList from '../../ui/KeyValueList';
import NumberField from '../../ui/NumberField';
import { REASON_TEXT } from '../texts';
import { ReleaseList } from '../views/ReleaseHistory';
import { DefaultsFill, useOperation } from './opsParts';

/**
 * Why "Clear retained releases" cannot be used now, or null: the helper clears only while the
 * releases are off and the application is stopped (by the user) with none of its units active,
 * and never during a deployment.
 */
export const clearReason = ctx => {
    const status = isObject(ctx.status) ? ctx.status : {};
    const service = isObject(status.service) ? status.service : {};
    if (deployRunning(ctx.describe || {}) || (isObject(status.deploy) && ['queued', 'running'].indexOf(status.deploy.state) !== -1)) {
        return 'deployRunning';
    }
    if (featureOptions(ctx).releases) {
        return 'releasesOn';
    }
    return status.stopped === true && service.active_state !== 'active' && service.active_state !== 'activating' ? null : 'notStopped';
};

const CLEAR_REASON_TEXT = {
    deployRunning: REASON_TEXT.deployRunning,
    releasesOn: 'Card.releases.turnOffFirst',
    notStopped: 'Task.import.stopFirst',
};

/**
 * The drawer of "Releases and rollback" (card `releases`, docs/UI-REDESIGN.md sections 3.3 and
 * 7.8): build in separate release directories (with the warning to declare shared folders before
 * the first release), the shared and the excluded paths (one per line), how many releases to keep
 * and their maximum size, the free disk reserve of the preflight card as text, and "Fill from
 * server defaults" for administrators. While the stored releases are on, the retained releases
 * with "Roll back", which opens the task's question for that release in place of this drawer.
 * "Clear retained releases" is always there, unavailable with its reason unless the releases are
 * off and the application is stopped, and asks first. Its save sends the five option keys only. In
 * the Settings section of the console (`ctx.lists` false, WP5.2) the releases are not listed: they
 * are the Deployments tab's.
 */
const ReleasesForm = ({ values, onChange, ctx, readOnly = false }) => {
    const stored = featureOptions(ctx);
    const limit = fieldRange(ctx, 'release_limit', 'operations');
    const size = fieldRange(ctx, 'release_max_mb', 'operations');
    const [asking, setAsking] = useState(false);
    const [cleared, setCleared] = useState(false);
    const clear = useOperation(ctx);
    const reason = clearReason(ctx);
    const rollback = ctx.describe ? taskState('rollback', ctx.describe, ctx) : { available: false, reason: 'loading' };
    const rollbackReason = rollback.available ? null : <Translate content={REASON_TEXT[rollback.reason] || REASON_TEXT.loading} />;
    const confirmClear = () => {
        clear.run('clear-releases').then(result => {
            if (!result) {
                return;
            }
            setAsking(false);
            if (!result.error) {
                setCleared(true);
                if (typeof ctx.reloadOperations === 'function') {
                    ctx.reloadOperations();
                }
            }
        });
    };
    return (
        <div className="rw-stack rw-stack--loose" data-rw-form="releases">
            <div className="rw-stack">
                <FormFieldCheckbox
                    name="releases"
                    disabled={readOnly}
                    label={<Translate content="Operations.releases" />}
                    description={<Translate content="Operations.releasesHint" />}
                />
                {values.releases ? (
                    <div className="rw-stack" data-rw-releases-fields="">
                        <InlineNotice intent="warning"><Translate content="Operations.sharedHint" /></InlineNotice>
                        <CodeField
                            name="shared_paths"
                            multiline
                            rows={3}
                            disabled={readOnly}
                            placeholder={'wwwroot\nuploads'}
                            label={<Translate content="Operations.shared_paths" />}
                            description={<Translate content="Operations.pathsHint" />}
                        />
                        <CodeField
                            name="exclude_paths"
                            multiline
                            rows={3}
                            disabled={readOnly}
                            label={<Translate content="Operations.exclude_paths" />}
                            description={<Translate content="Operations.excludeHint" />}
                        />
                        <NumberField
                            name="release_limit"
                            disabled={readOnly}
                            min={limit.min}
                            max={limit.max}
                            label={<Translate content="Card.releases.limit" />}
                            fullDescription={<Translate content="Operations.retentionHint" />}
                        />
                        <NumberField
                            name="release_max_mb"
                            disabled={readOnly}
                            min={size.min}
                            max={size.max}
                            label={<Translate content="Operations.release_max_mb" />}
                            fullDescription={<Translate content="Operations.sizeHint" />}
                        />
                        <KeyValueList items={[{ key: 'min_free_mb', label: <Translate content="Operations.min_free_mb" />, value: number(Number(stored.min_free_mb) || 0) }]} />
                    </div>
                ) : null}
                <DefaultsFill card="releases" values={values} onChange={onChange} ctx={ctx} readOnly={readOnly} />
            </div>
            {stored.releases && typeof ctx.openTask === 'function' && ctx.lists !== false ? (
                <ReleaseList
                    releases={isObject(ctx.operations) ? ctx.operations.releases : []}
                    ctx={ctx}
                    reason={rollbackReason}
                    onRollback={release => ctx.openTask('rollback', { release })}
                />
            ) : null}
            <div className="rw-stack rw-stack--tight" data-rw-clear-releases="">
                {cleared ? <InlineNotice intent="success"><Translate content="Card.releases.cleared" /></InlineNotice> : null}
                {clear.error ? <InlineNotice intent="danger" error={clear.error} /> : null}
                <div className="rw-cluster">
                    <DisabledReason reason={reason ? <Translate content={CLEAR_REASON_TEXT[reason]} /> : null} visible>
                        <Button className="rw-target" intent="danger" ghost onClick={() => setAsking(true)} data-rw-action="clear-releases">
                            <Translate content="Operations.clearReleases" />
                        </Button>
                    </DisabledReason>
                </div>
            </div>
            <ConfirmAction
                isOpen={asking}
                title={<Translate content="Confirm.clearReleases.title" params={{ domain: isolate(ctx.domain || '') }} />}
                consequences={<Translate content="Operations.clearHint" />}
                confirmLabel={<Translate content="Operations.clearReleases" />}
                intent="danger"
                busy={clear.busy === 'clear-releases'}
                onConfirm={confirmClear}
                onClose={() => (clear.busy ? null : setAsking(false))}
            />
        </div>
    );
};

ReleasesForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default ReleasesForm;
