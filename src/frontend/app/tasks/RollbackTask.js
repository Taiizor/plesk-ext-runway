// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Drawer, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { taskState } from '../../lib/actions';
import { featureGap } from '../../lib/cards';
import { isObject, isolate } from '../../lib/format';
import { isBusy, usePolling } from '../../lib/hooks';
import { OPERATIONS_POLL_DEPLOY_MS, OPERATIONS_POLL_MS } from '../../lib/intervals';
import { useNotify } from '../../lib/useNotify';
import ConfirmAction from '../../ui/ConfirmAction';
import InlineNotice from '../../ui/InlineNotice';
import KeyValueList from '../../ui/KeyValueList';
import { REASON_TEXT } from '../texts';
import { ReleaseFacts, ReleaseList, releaseMismatch } from '../views/ReleaseHistory';

/** The retained releases of the operations answer of the page (app/useAppData.js). */
const releasesOf = app => {
    const answer = app && app.ctx && isObject(app.ctx.operations) ? app.ctx.operations : null;
    return answer && Array.isArray(answer.releases) ? answer.releases.filter(isObject) : [];
};

/**
 * The question of a rollback (docs/UI-REDESIGN.md sections 3.2, 6.2 and 8.6), for the release
 * `release` (an id, the `release` of the address): "Roll back example.com?" with the active and
 * the selected release (the time with seconds, size, runtime) and what a rollback does: a running
 * application restarts with it, a stopped one stays stopped (the helper's job only selects the
 * release then). Only a release the helper takes is asked about: not the active one and not one
 * built with another runtime or toolchain, and not while the task is unavailable (a deployment
 * runs). A release that is not there, or not one to ask about, is stale (`onStale()`: the address
 * forgets it). A release of the address while the task cannot run (a deployment runs: an old link,
 * a click that raced the start of a deployment) is `onUnavailable()`: the address forgets it too,
 * so that the question does not pop up by itself once the deployment has ended (the review of
 * WP5.3); not the release of a rollback this question has just sent, whose own deployment is that
 * reason while the address moves on. The rollback is a deployment: `onStarted(job)` once the helper
 * took it (the page shows the job), `onFailed(error)` when it refused, `onCancel()` when the
 * question is closed. One question for the drawer "Roll back" of simple mode and the Deployments tab
 * of the console.
 */
export const RollbackQuestion = ({
    app, release = null, domain = '', onCancel, onStarted, onFailed, onStale, onUnavailable = null, focusAfterClose = null,
}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { ctx, api, siteId, status } = app;
    const [busy, setBusy] = useState(false);
    // The release whose rollback this question sent (until the address forgets it).
    const sent = useRef(null);
    const answer = isObject(ctx.operations) ? ctx.operations : null;
    const releases = releasesOf(app);
    const active = releases.filter(item => item.active)[0] || null;
    const state = app.describe ? taskState('rollback', app.describe, ctx) : { available: false, reason: 'loading' };
    const selected = release
        ? releases.filter(item => item.id === release && !item.active && !releaseMismatch(item, ctx.config))[0] || null
        : null;
    // While its request runs the question stays, also when the page's status already shows the deployment it started.
    const asking = Boolean(selected) && (state.available || busy);
    // A release of the address that is not there (an old link), the active one or one the helper
    // refuses (another runtime): nothing to ask. (Not a task that cannot run now: right after a
    // confirmed rollback its own deployment is that reason, while the address moves on.)
    const stale = Boolean(release && answer && !busy && !selected);
    useEffect(() => {
        if (stale) {
            onStale();
        }
    }, [stale]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!release) {
        sent.current = null;
    }
    const unavailable = Boolean(release && app.describe && !busy && !stale && sent.current !== release && !state.available && state.reason !== 'loading');
    useEffect(() => {
        if (unavailable && onUnavailable) {
            onUnavailable();
        }
    }, [unavailable]); // eslint-disable-line react-hooks/exhaustive-deps
    const stopped = isObject(status) && status.stopped === true;
    const confirm = () => {
        if (!asking || busy) {
            return;
        }
        setBusy(true);
        sent.current = selected.id;
        api.post('app/operations', { site_id: siteId, action: 'rollback', id: selected.id }).then(result => {
            setBusy(false);
            const job = result && typeof result.job === 'string' && result.job !== '' ? { job: result.job, state: 'queued' } : null;
            if (job) {
                app.setStatus(prev => ({ ...(prev || {}), deploy: job }));
            }
            notify('success', translate('Task.rollback.started'));
            onStarted(job);
            app.refreshStatus();
        }, failure => {
            setBusy(false);
            onFailed(failure);
        });
    };
    const releaseItem = (key, label, item) => ({ key, label: <Translate content={label} />, value: item ? <ReleaseFacts release={item} ctx={ctx} mode="exact" /> : null });
    return (
        <ConfirmAction
            isOpen={asking}
            title={<Translate content="Confirm.rollback.title" params={{ domain: isolate(domain) }} />}
            consequences={<Translate content={stopped ? 'Confirm.rollback.bodyStopped' : 'Confirm.rollback.body'} />}
            details={<KeyValueList items={[releaseItem('active', 'Confirm.rollback.active', active), releaseItem('target', 'Confirm.rollback.target', selected)]} />}
            confirmLabel={<Translate content="Operations.rollback" />}
            busy={busy}
            onConfirm={confirm}
            onClose={() => (busy ? null : onCancel())}
            focusAfterClose={focusAfterClose}
        />
    );
};

RollbackQuestion.propTypes = {
    app: PropTypes.object.isRequired,
    release: PropTypes.string,
    domain: PropTypes.string,
    onCancel: PropTypes.func.isRequired,
    onStarted: PropTypes.func.isRequired,
    onFailed: PropTypes.func.isRequired,
    onStale: PropTypes.func.isRequired,
    onUnavailable: PropTypes.func,
    focusAfterClose: PropTypes.func,
};

/**
 * "Roll back" (task `rollback`, docs/UI-REDESIGN.md sections 3.2 and 8.6): the retained releases
 * (ReleaseHistory's list) in a drawer; choosing one puts it into the address (`release`, which
 * also opens the question by a link) and asks RollbackQuestion; the list says why while the task is
 * unavailable (a deployment runs). The rollback is a deployment: its job shows in the hero and the
 * progress drawer takes this one's place. The operations answer is read when the drawer opens and
 * every 15 s while it is open (6 s during a deployment).
 */
const RollbackTask = ({ app, open, url, setUrl, domain = '', onClose }) => {
    const { ctx, status } = app;
    const [error, setError] = useState(null);
    const operations = app.features && app.features.operations ? app.features.operations : null;
    const answer = isObject(ctx.operations) ? ctx.operations : null;
    const state = app.describe ? taskState('rollback', app.describe, ctx) : { available: false, reason: 'loading' };
    const reason = state.available ? null : <Translate content={REASON_TEXT[state.reason] || REASON_TEXT.loading} />;

    useEffect(() => {
        if (open && operations) {
            operations.reload();
        }
        if (open) {
            setError(null);
        }
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
    usePolling(() => (operations ? operations.reload() : null), isBusy(isObject(status) ? status.deploy : null) ? OPERATIONS_POLL_DEPLOY_MS : OPERATIONS_POLL_MS, open);

    const gap = featureGap(ctx, 'operations');
    return [
        <Drawer
            key="drawer"
            isOpen={open}
            title={<Translate content="Operations.rollback" />}
            subtitle={<Translate content="Operations.rollbackHint" />}
            placement="right"
            size="sm"
            onClose={onClose}
            className="rw-overlay"
            data-rw-drawer="task-rollback"
        >
            {open ? (
                <div className="rw-stack" data-rw-task="rollback">
                    {error ? <InlineNotice intent="danger" title={<Translate content="Task.rollback.failed" />} error={error} /> : null}
                    {gap && gap.state === 'loading' ? <p className="rw-secondary" role="status"><Translate content="Common.loading" /></p> : null}
                    {gap && gap.state === 'error' ? (
                        <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} onRetry={() => operations && operations.reload()} />
                    ) : null}
                    {answer ? <ReleaseList releases={releasesOf(app)} ctx={ctx} reason={reason} onRollback={release => setUrl({ release })} /> : null}
                </div>
            ) : null}
        </Drawer>,
        <RollbackQuestion
            key="confirm"
            app={app}
            release={open ? url.release || null : null}
            domain={domain}
            onCancel={() => setUrl({ release: null })}
            onStarted={() => setUrl({ task: 'progress', release: null }, { history: 'replace', force: true })}
            onFailed={failure => {
                setError(failure);
                setUrl({ release: null });
            }}
            onStale={() => setUrl({ release: null }, { history: 'replace' })}
            onUnavailable={() => setUrl({ release: null }, { history: 'replace' })}
            focusAfterClose={() => document.querySelector('[data-rw-drawer="task-rollback"] [data-rw-action="rollback"]')}
        />,
    ];
};

RollbackTask.propTypes = {
    app: PropTypes.object.isRequired,
    open: PropTypes.bool.isRequired,
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    domain: PropTypes.string,
    onClose: PropTypes.func.isRequired,
};

export default RollbackTask;
