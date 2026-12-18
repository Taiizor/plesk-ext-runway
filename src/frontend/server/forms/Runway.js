// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { adminJobPhase, hasEnded, PHASE_KEYS } from '../../lib/adminJob';
import { isolate, jobTitle } from '../../lib/format';
import CodeText from '../../ui/CodeText';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import KeyValueList from '../../ui/KeyValueList';
import StatusBadge from '../../ui/StatusBadge';
import Time from '../../ui/Time';
import UpdateNotice from '../UpdateNotice';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const JOB_INTENT = { queued: 'info', running: 'info', succeeded: 'success', failed: 'danger' };

/** What the last check found: a release, "Up to date", or that nothing was published yet. */
const checkResult = info => {
    if (info.available && isObject(info.latest)) {
        return <StatusBadge intent="info"><Translate content="Overview.updateFound" params={{ version: isolate(info.latest.full) }} /></StatusBadge>;
    }
    if (isObject(info.latest)) {
        return <StatusBadge intent="success"><Translate content="Overview.updateCurrent" /></StatusBadge>;
    }
    return info.checkedAt ? <Translate content="Overview.updateNoRelease" /> : null;
};

/**
 * The drawer of the `runway` card (docs/UI-REDESIGN.md section 3.5): the installed version, the
 * helper's version, the last update check with "Check now" (its answer updates the card at once),
 * the updater (server/UpdateNotice.js: an available release with its notes and "Update now", a
 * failed attempt, a test source, the reload after an upgrade), the note when the checks are off
 * (with the way to the `updates` card), and the last background job with "View job" (neither while the
 * helper has never run one: its answer is then {state: "none"}).
 *
 * `update` is the page's resource of api/update ({data, setData, refresh}); `adminJob` the
 * page's job hook.
 */
const Runway = ({ ctx, api, update, adminJob, onOpenCard }) => {
    const translate = useTranslate();
    const [checking, setChecking] = useState(false);
    const [checkError, setCheckError] = useState(null);
    const alive = useRef(true);
    useEffect(() => () => {
        alive.current = false;
    }, []);
    const info = isObject(ctx.update) ? ctx.update : {};
    const server = isObject(ctx.server) ? ctx.server : {};
    // The job slot answers {state: "none"} until the first job: then there is no job to show.
    const job = adminJobPhase(adminJob.job) === 'none' ? null : adminJob.job;
    const phase = adminJobPhase(job);
    const checkNow = () => {
        // The loading state of a button does not stop the keyboard: one check at a time.
        if (checking) {
            return;
        }
        setChecking(true);
        setCheckError(null);
        api.post('update/check', {}).then(result => {
            if (alive.current) {
                setChecking(false);
            }
            update.setData(result);
            // Supersedes a request that was sent before the check finished.
            update.refresh();
        }, error => {
            if (alive.current) {
                setChecking(false);
                setCheckError(error);
            }
        });
    };
    const items = [
        { key: 'version', label: <Translate content="Overview.serverVersion" />, value: info.installed ? <span dir="ltr">{info.installed}</span> : null },
        { key: 'helper', label: <Translate content="Overview.serverHelper" />, value: server.helperVersion ? <span dir="ltr">{server.helperVersion}</span> : null },
        {
            key: 'checked',
            label: <Translate content="Overview.serverUpdateCheck" />,
            value: (
                <span className="rw-cluster">
                    {info.checkedAt ? <Time value={info.checkedAt} /> : <Translate content="Overview.updateNever" />}
                    {checkResult(info)}
                </span>
            ),
        },
    ];
    if (job) {
        items.push({
            key: 'job',
            label: <Translate content="Nav.jobTitle" />,
            value: (
                <span className="rw-cluster" data-rw-last-job="">
                    <span>{jobTitle(translate, job)}</span>
                    {PHASE_KEYS[phase] ? (
                        <StatusBadge intent={JOB_INTENT[phase]}><Translate content={PHASE_KEYS[phase]} /></StatusBadge>
                    ) : <CodeText>{String(job.state)}</CodeText>}
                    {hasEnded(job) && job.finished_at ? <Time value={job.finished_at} /> : null}
                </span>
            ),
        });
    }
    return (
        <div className="rw-stack" data-rw-view="runway">
            <KeyValueList items={items} />
            <div className="rw-cluster">
                <Button className="rw-target" icon={icon('refresh')} state={checking ? 'loading' : undefined} onClick={checkNow} data-rw-action="check-update">
                    <Translate content="Overview.checkNow" />
                </Button>
                {job ? (
                    <Button ghost className="rw-target" icon={icon('logs')} onClick={adminJob.openDrawer} data-rw-action="view-job">
                        <Translate content="Nav.jobOpen" />
                    </Button>
                ) : null}
            </div>
            {checkError || info.error ? (
                <InlineNotice intent="danger" title={<Translate content="Ui.helperError" />} error={checkError || null} details={checkError ? null : String(info.error)} />
            ) : null}
            <UpdateNotice
                api={api}
                update={update.data || null}
                job={adminJob.job}
                jobSeen={adminJob.seen}
                onStarted={adminJob.started}
                onOpenJob={adminJob.openDrawer}
            />
            {info.installed && !info.updateCheck ? (
                <div className="rw-cluster rw-server-note" data-rw-checks-off="">
                    <span><Translate content="Overview.updateChecksOff" /></span>
                    <Button ghost className="rw-target" onClick={() => onOpenCard('updates')} data-rw-action="open-updates">
                        <Translate content="Overview.openSettings" />
                    </Button>
                </div>
            ) : null}
        </div>
    );
};

Runway.propTypes = {
    ctx: PropTypes.object.isRequired,
    api: PropTypes.object.isRequired,
    update: PropTypes.shape({ data: PropTypes.object, setData: PropTypes.func.isRequired, refresh: PropTypes.func.isRequired }).isRequired,
    adminJob: PropTypes.object.isRequired,
    onOpenCard: PropTypes.func.isRequired,
};

export default Runway;
