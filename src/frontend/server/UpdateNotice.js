// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Alert, Button, Translate } from '@plesk/plesk-ext-sdk';
import { isolate } from '../lib/format';
import { isBusy } from '../lib/hooks';
import { useNotify } from '../lib/useNotify';
import ConfirmAction from '../ui/ConfirmAction';
import DisabledReason from '../ui/DisabledReason';

const isSelfUpdate = job => Boolean(job && job.title_key === 'self_update');

/**
 * Installed version when this bundle was loaded: set from the first api/update answer. It
 * survives in-app navigation (the bundle stays loaded) and resets on a real page reload, so a
 * different installed version means the server was upgraded under the running page (by this
 * page, another tab, the CLI or the automatic installation) and the page should be reloaded.
 */
let loadedVersion = null;

/**
 * The built-in updater in the drawer of the Server page's `runway` card (docs/UI-REDESIGN.md
 * section 3.5; administrators only; on the home since WP2.3 only the state of the Server shortcut
 * is left of it): an available release with a link to
 * its notes and "Update now" (confirmation, then the self-update runs as the administrator's
 * background job: the job drawer opens on it and the job indicator of RunwayNav follows it), a
 * failed attempt, also one that this page followed (with "View job" while the job slot still holds
 * it), a test update source, and after an upgrade the hint to reload the page. `update` is the answer of GET api/update (the
 * Server page reloads it with its poll, and when a run of the job ends: useAdminJob's onFinish);
 * `job` and `jobSeen` are the
 * administrator's background job and whether this page session saw it run (lib/useAdminJob.js);
 * `onStarted` hands a started run to it, `onOpenJob` opens its drawer. A refused update is a
 * toast (lib/useNotify.js).
 */
const UpdateNotice = ({ api, update = null, job = null, jobSeen = false, onStarted, onOpenJob }) => {
    const [confirm, setConfirm] = useState(false);
    const [pending, setPending] = useState(false);
    const notify = useNotify();

    if (!update) {
        return null;
    }
    if (loadedVersion === null && update.installed) {
        loadedVersion = update.installed;
    }
    const latest = update.latest || null;
    // A self-update that this page session saw run (started here, or followed since it ran).
    const followed = isSelfUpdate(job) && jobSeen;
    const busy = followed && isBusy(job);
    // Another run of the job slot (a toolchain, the dependencies) keeps "Update now" waiting.
    const slotBusy = isBusy(job) || isBusy(update.job);
    const upgraded = Boolean(update.installed) && update.installed !== loadedVersion;
    const version = upgraded ? update.installed
        : ((followed && job.title_params && job.title_params.version) || (latest && latest.full) || '');
    const done = upgraded || (followed && job.state === 'succeeded');
    // A failed attempt: one that this page followed (its toast is gone after a while, the drawer
    // may be closed: "Update now" must not come back without a word), or one that it did not
    // follow (automatic installation, CLI, another tab).
    const followedFailed = followed && job.state === 'failed';
    const failed = Boolean(update.available && latest && !busy && (followedFailed || update.lastFailedVersion === latest.full));
    const failedVersion = (followedFailed && job.title_params && job.title_params.version) || (latest && latest.full) || '';
    // Its log, while the job slot still holds that run.
    const failedJob = failed && isSelfUpdate(job) && job.state === 'failed';

    const install = () => {
        setPending(true);
        api.post('update/install', { version: latest.full }).then(() => {
            setPending(false);
            setConfirm(false);
            onStarted({ state: 'queued', title_key: 'self_update', title_params: { version: latest.full } });
        }, err => {
            setPending(false);
            setConfirm(false);
            notify.error(err);
        });
    };

    return (
        <div className="rw-stack" data-rw-updater="">
            {update.updateSource && (
                <Alert intent="warning">
                    <Translate content="Overview.updateSourceTest" params={{ source: isolate(update.updateSource) }} />
                </Alert>
            )}
            {failed && !done && (
                <Alert intent="warning">
                    <span className="rw-cluster">
                        <span><Translate content="Home.server.updateFailed" params={{ version: isolate(failedVersion) }} /></span>
                        {failedJob && (
                            <Button className="rw-target" data-rw-action="view-job" onClick={onOpenJob}>
                                <Translate content="Nav.jobOpen" />
                            </Button>
                        )}
                    </span>
                </Alert>
            )}
            {done && (
                <Alert intent="success">
                    <span className="rw-cluster">
                        <span><Translate content="Overview.updateDone" params={{ version: isolate(version) }} /></span>
                        <Button className="rw-target" data-rw-action="reload-page" icon="reload" intent="primary" onClick={() => window.location.reload()}>
                            <Translate content="Overview.reload" />
                        </Button>
                    </span>
                </Alert>
            )}
            {update.available && latest && !busy && !done && (
                <Alert intent="info">
                    <span className="rw-cluster">
                        <span>
                            <Translate
                                content="Overview.updateAvailable"
                                params={{ version: isolate(latest.full), installed: isolate(update.installed) }}
                            />
                        </span>
                        {latest.htmlUrl && (
                            <a href={latest.htmlUrl} target="_blank" rel="noopener noreferrer">
                                <Translate content="Overview.releaseNotes" />
                            </a>
                        )}
                        <DisabledReason reason={slotBusy ? <Translate content="Toolchains.jobBusy" /> : null}>
                            <Button
                                className="rw-target"
                                data-rw-action="self-update"
                                icon="arrow-up"
                                intent="primary"
                                onClick={() => setConfirm(true)}
                            >
                                <Translate content="Overview.updateNow" />
                            </Button>
                        </DisabledReason>
                        {/* The reason of a primary action is visible text; inside a notice in the primary text colour. */}
                        {slotBusy && <span><Translate content="Toolchains.jobBusy" /></span>}
                    </span>
                </Alert>
            )}
            <ConfirmAction
                isOpen={confirm}
                title={<Translate content="Overview.updateConfirmTitle" params={{ version: isolate(latest ? latest.full : '') }} />}
                consequences={<Translate content="Overview.updateConfirm" />}
                confirmLabel={<Translate content="Overview.updateNow" />}
                busy={pending}
                onConfirm={() => install()}
                onClose={() => setConfirm(false)}
            />
        </div>
    );
};

UpdateNotice.propTypes = {
    api: PropTypes.object.isRequired,
    update: PropTypes.object,
    job: PropTypes.object,
    jobSeen: PropTypes.bool,
    onStarted: PropTypes.func.isRequired,
    onOpenJob: PropTypes.func.isRequired,
};

export default UpdateNotice;
