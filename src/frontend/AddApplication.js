// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { useApi, useApiData } from './lib/hooks';
import { useRouter } from './lib/router';
import { domainOptions } from './lib/wizard';
import { targetHref } from './home/Home';
import InlineNotice from './ui/InlineNotice';
import PageShell, { withPage } from './ui/PageShell';
import PageState, { pageStateOf } from './ui/PageState';
import { readStored, wizardDomainKey, writeStored } from './wizard/draft';
import { afterWizard } from './wizard/outcome';
import Wizard from './wizard/Wizard';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * "Add an application", /add (docs/UI-REDESIGN.md section 4.1): a thin route around the wizard
 * (wizard/Wizard.js). With `site_id` the domain is given (a row's "Set up", "Use the guided setup");
 * without it the first step chooses one of the domains without an application of api/overview (a
 * single one is preselected; the one chosen before a reload comes back from the session). The
 * chosen domain's api/app feeds the wizard; a domain that has an application already opens its
 * page instead.
 */
const AddApplication = ({ baseUrl }) => {
    const api = useApi(baseUrl);
    const router = useRouter();
    const search = router ? router.location.search : (typeof window === 'undefined' ? '' : window.location.search);
    const requested = new URLSearchParams(search).get('site_id') || null;
    const context = useApiData(() => api.get('context'), [api]);
    const userKey = context.data && typeof context.data.userKey === 'string' ? context.data.userKey : null;
    const overview = useApiData(() => (requested ? Promise.resolve(null) : api.get('overview')), [api, requested]);
    const domains = !requested && overview.data ? domainOptions(overview.data) : null;
    // The domain of the Domain step: the one chosen before a reload while it is still a candidate,
    // else a single candidate; '' while none is chosen.
    const [chosen, setChosen] = useState(null);
    if (!requested && chosen === null && domains && context.data) {
        const before = readStored(wizardDomainKey(userKey));
        const known = before && domains.options.some(option => String(option.id) === String(before));
        setChosen(known ? String(before) : (domains.preselected !== null ? String(domains.preselected) : ''));
    }
    const current = requested || chosen || null;
    const page = useApiData(() => (current ? api.get('app', { site_id: current }) : Promise.resolve(null)), [api, current]);
    // The answer of the domain chosen now (another domain's answer stays in the hook while the next one loads).
    const app = isObject(page.data) && isObject(page.data.domain) && String(page.data.domain.id) === String(current) ? page.data : null;

    // A domain that has an application already: its page (preflight, section 4.1).
    const configured = Boolean(app && app.configured);
    useEffect(() => {
        if (configured && router) {
            router.go(`/domain?site_id=${encodeURIComponent(String(app.domain.id))}`, { replace: true, force: true });
        }
    }, [configured]); // eslint-disable-line react-hooks/exhaustive-deps

    const locale = context.data ? context.data.locale : null;
    const pageState = pageStateOf({
        ready: Boolean(context.data && (requested ? app : overview.data)),
        loading: context.loading || (requested ? page.loading : overview.loading),
        error: context.error || (requested ? page.error : overview.error),
        object: Boolean(requested),
    });
    if (pageState !== 'ready' || configured) {
        return (
            <PageShell locale={locale}>
                <PageState
                    state={configured ? 'loading' : pageState}
                    skeleton="form"
                    error={context.error || (requested ? page.error : overview.error)}
                    onRetry={() => {
                        if (!context.data) {
                            context.reload();
                        }
                        if (requested) {
                            page.reload();
                        } else {
                            overview.reload();
                        }
                    }}
                />
            </PageShell>
        );
    }
    return (
        <PageShell locale={locale} onRetry={() => page.reload()} resetKeys={[page.data, context.data]}>
            {Array.isArray(overview.data && overview.data.errors) && overview.data.errors.length ? (
                <InlineNotice intent="warning" title={<Translate content="Common.partLoadFailed" />} details={overview.data.errors.map(String)} />
            ) : null}
            <Wizard
                api={api}
                context={context.data}
                app={app}
                appState={page}
                place="add"
                chooseDomain={!requested}
                domains={domains ? domains.options : null}
                chosenDomain={current}
                onChooseDomain={id => {
                    setChosen(String(id));
                    writeStored(wizardDomainKey(userKey), String(id));
                }}
                onReloadApp={() => page.reload()}
                onManual={target => router && router.go(targetHref(target))}
                onFinished={outcome => {
                    const next = afterWizard(outcome);
                    if (router) {
                        router.go(next.href, { force: true, state: next.state });
                    }
                }}
            />
        </PageShell>
    );
};

AddApplication.propTypes = {
    baseUrl: PropTypes.string.isRequired,
};

export default withPage(AddApplication);
