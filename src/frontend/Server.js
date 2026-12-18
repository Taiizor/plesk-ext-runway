// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { useApi } from './lib/hooks';
import ServerPage from './server/ServerPage';
import useServerData from './server/useServerData';
import JobDrawer from './ui/JobDrawer';
import PageShell, { withPage } from './ui/PageShell';
import PageState, { pageStateOf } from './ui/PageState';
import RunwayNav from './ui/RunwayNav';

/**
 * The Server page, /settings (docs/UI-REDESIGN.md section 3.5; administrators only): a thin
 * route. The requests are server/useServerData.js, the page is server/ServerPage.js (the
 * "Server setup" list, the health cards and the policy cards, each with its drawer as ?card=).
 * Administrators also have Runway's navigation with the job indicator and its drawer (?job=1).
 * A customer gets the "for administrators" state with the way back, not the server's refusal.
 * The page is called "Server" as in the navigation: the route component is `Server`, so the SDK's
 * own title (the locale key "Server.title") says so from the first paint, and the panel's header
 * and the browser's title follow it (PageShell `title`). The path stays /settings.
 */
const Server = ({ baseUrl }) => {
    const translate = useTranslate();
    const title = translate('Server.title');
    const api = useApi(baseUrl);
    const data = useServerData(api);
    const { context, settings, isAdmin, adminJob } = data;
    const nav = isAdmin ? <RunwayNav active="settings" job={adminJob.job} jobSeen={adminJob.seen} onOpenJob={adminJob.openDrawer} /> : null;
    const jobDrawer = isAdmin ? <JobDrawer isOpen={adminJob.open} job={adminJob.job} log={adminJob.log} onClose={adminJob.closeDrawer} /> : null;
    const denied = Boolean(context.data && !context.data.isAdmin);
    const pageState = pageStateOf({
        // The cards wait for the context: who is asking, and the navigation above them.
        ready: Boolean(context.data && context.data.isAdmin),
        loading: context.loading || (!context.data && settings.loading),
        // Without the context, the refusal of api/settings is what says that this is a customer.
        error: context.data ? null : (context.error || settings.error),
        denied,
    });
    const locale = context.data ? context.data.locale : null;
    if (pageState !== 'ready') {
        return (
            <PageShell locale={locale} nav={nav} title={title}>
                {jobDrawer}
                <PageState
                    state={pageState}
                    skeleton="cards"
                    error={context.data ? null : (context.error || settings.error)}
                    onRetry={() => {
                        context.reload();
                        settings.reload();
                    }}
                />
            </PageShell>
        );
    }
    return (
        <PageShell locale={locale} nav={nav} title={title} onRetry={data.checkAgain} resetKeys={[settings.data, context.data]}>
            <ServerPage data={data} />
            {jobDrawer}
        </PageShell>
    );
};

Server.propTypes = {
    baseUrl: PropTypes.string.isRequired,
};

export default withPage(Server);
