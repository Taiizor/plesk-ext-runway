// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { hasEnded } from '../lib/adminJob';
import { isObject, isolate, jobTitle } from '../lib/format';
import KeyValueList from './KeyValueList';
import ProgressDrawer from './ProgressDrawer';
import Time from './Time';

/** What a toolchain run that succeeded says, by its title key: the runtime and the version it installed or updated. */
// i18n-keys: Toolchains.jobInstalled Toolchains.jobUpdated
const SUCCEEDED = { install: 'Toolchains.jobInstalled', update: 'Toolchains.jobUpdated' };

/**
 * The text of a run that succeeded (the ProgressDrawer's `succeeded`; the follow-up of WP1.8): a
 * toolchain's installation or update names the runtime and the version, any other run says "The
 * job succeeded.".
 */
export const succeededText = (translate, job) => {
    const params = job && isObject(job.title_params) ? job.title_params : {};
    const key = job ? SUCCEEDED[job.title_key] : null;
    if (key && typeof params.runtime === 'string' && params.runtime !== '' && params.version !== undefined && params.version !== null && String(params.version) !== '') {
        return translate(key, { runtime: isolate(params.runtime), version: isolate(String(params.version)) });
    }
    return translate('Nav.jobSucceeded');
};

/** The job indicator of RunwayNav: it takes the focus when the drawer closes and the element that opened it cannot. */
const indicator = () => (typeof document === 'undefined' ? null : document.querySelector('[data-rw-job]'));

/**
 * When an ended run ran (the drawer of an older run says nothing else about its time): its start
 * and its end, as moments (ui/Time.js). Nothing for a run that is queued or running: the elapsed
 * time says it.
 */
const JobTimes = ({ job }) => {
    if (!hasEnded(job)) {
        return null;
    }
    const started = job.started_at || job.queued_at || null;
    const items = [
        started ? { key: 'started', label: <Translate content="Common.jobStarted" />, value: <Time value={started} /> } : null,
        job.finished_at ? { key: 'finished', label: <Translate content="Common.jobFinished" />, value: <Time value={job.finished_at} /> } : null,
    ];
    return (
        <div data-rw-job-times="">
            <KeyValueList items={items} />
        </div>
    );
};

JobTimes.propTypes = {
    job: PropTypes.object,
};

/**
 * The drawer of the administrator's background job (docs/UI-REDESIGN.md sections 2.6, 8.1 and
 * 9.4): the ProgressDrawer with the job's title as its step, the elapsed time, when an ended run
 * ran, what its end means ("Go 1.27.5 was installed.", "The job failed." with the job's message)
 * and the log, opened by the job indicator of RunwayNav, by "View job" and by ?job=1. It
 * replaces the job panel of Toolchains and of the updater. It never closes by itself, also not
 * when the run ends; closing it does not stop the run. Without any run on the server it says so.
 * When it closes and the element that opened it cannot take the focus back (the button that
 * started the run waits for it, "View job" went with the run's end, ?job=1 had none), the job
 * indicator takes it, and without the indicator the page's content area (section 11.1).
 */
const JobDrawer = ({ isOpen, job = null, log = '', onClose }) => {
    const translate = useTranslate();
    const title = jobTitle(translate, job) || translate('Nav.jobTitle');
    return (
        <ProgressDrawer
            isOpen={isOpen}
            title={<Translate content="Nav.jobTitle" />}
            stepTitle={title}
            job={job}
            log={log}
            details={<JobTimes job={job} />}
            succeeded={succeededText(translate, job)}
            failed={<Translate content="Nav.jobFailed" />}
            noJob={<Translate content="Nav.noJob" />}
            focusAfterClose={indicator}
            onClose={onClose}
        />
    );
};

JobDrawer.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    job: PropTypes.object,
    log: PropTypes.string,
    onClose: PropTypes.func.isRequired,
};

export default JobDrawer;
