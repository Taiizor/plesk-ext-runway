// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect, useState } from 'react';
import { isObject } from '../lib/format';
import { arrivalOf, wizardArrival } from '../wizard/outcome';
import { jobKey } from './useHeroActions';

/**
 * The end of the wizard on the application page (docs/UI-REDESIGN.md section 4.6): what it left for
 * the page (`arrival`: a failed download, or a deployment that started no job; from /add in the state
 * of the history entry, in place from the wizard), and `finishWizard(outcome)`, which the wizard calls
 * in place: the page reads the new application (the sample's answer carries it), then opens the
 * progress after "Deploy application" or stays on the page (a failed download says so above the hero).
 * `clearFetchFailed()` takes the notice of a failed download away.
 */
export const useWizardArrival = ({ app, router, hero, setUrl }) => {
    const { data } = app;
    const [arrival, setArrival] = useState(() => wizardArrival(router ? router.location.state : null));
    const plainArrival = Boolean(arrival && arrival.plainStart && data && data.configured);
    useEffect(() => {
        if (plainArrival) {
            // The record the page answer names now is the one from before: this deployment started none.
            hero.startedPlain(jobKey(isObject(data.status) && isObject(data.status.deploy) ? data.status.deploy : null));
            setArrival(prev => ({ ...prev, plainStart: false }));
        }
    }, [plainArrival]); // eslint-disable-line react-hooks/exhaustive-deps

    const finishWizard = outcome => {
        const fresh = outcome.result && isObject(outcome.result.config) && isObject(outcome.result.domain) ? outcome.result : null;
        if (fresh) {
            app.page.setData(fresh);
        }
        const job = outcome.job;
        if (job) {
            app.setStatus(prev => ({ ...(prev || {}), deploy: typeof job === 'string' ? { job, state: 'queued' } : job }));
        }
        setArrival(arrivalOf(outcome));
        Promise.resolve(fresh || app.page.reload()).then(() => {
            app.refreshStatus();
            app.reloadFeatures();
            setUrl({ step: null, task: outcome.action === 'deploy' && !outcome.fetchError ? 'progress' : null }, { history: 'replace', force: true });
        });
    };

    return { arrival, finishWizard, clearFetchFailed: () => setArrival(prev => ({ ...prev, fetchFailed: null })) };
};
