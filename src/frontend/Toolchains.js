// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { useApi } from './lib/hooks';
import ToolchainsPage from './toolchains/ToolchainsPage';
import useToolchainsData from './toolchains/useToolchainsData';
import JobDrawer from './ui/JobDrawer';
import PageShell, { withPage } from './ui/PageShell';
import PageState, { pageStateOf } from './ui/PageState';
import RunwayNav from './ui/RunwayNav';

/**
 * Toolchains, /toolchains (docs/UI-REDESIGN.md section 3.6; administrators only): a thin route.
 * The requests are toolchains/useToolchainsData.js, the page is toolchains/ToolchainsPage.js (one
 * row per runtime with its versions, the install drawer as ?task=install). Administrators also
 * have Runway's navigation with the job indicator and its drawer (?job=1): installations and
 * updates of toolchains are runs of that job. A customer gets the "for administrators" state with
 * the way back, not the server's refusal.
 */
const Toolchains = ({ baseUrl }) => {
    const api = useApi(baseUrl);
    const data = useToolchainsData(api);
    const { context, toolchains, isAdmin, adminJob } = data;
    const nav = isAdmin ? <RunwayNav active="toolchains" job={adminJob.job} jobSeen={adminJob.seen} onOpenJob={adminJob.openDrawer} /> : null;
    const jobDrawer = isAdmin ? <JobDrawer isOpen={adminJob.open} job={adminJob.job} log={adminJob.log} onClose={adminJob.closeDrawer} /> : null;
    const pageState = pageStateOf({
        ready: Boolean(toolchains.data && context.data),
        loading: toolchains.loading || context.loading,
        error: toolchains.error || context.error,
        denied: Boolean(context.data && !context.data.isAdmin),
    });
    const locale = context.data ? context.data.locale : null;
    if (pageState !== 'ready') {
        return (
            <PageShell locale={locale} nav={nav}>
                {jobDrawer}
                <PageState
                    state={pageState}
                    skeleton="list"
                    error={toolchains.error || context.error}
                    onRetry={() => {
                        if (!toolchains.data) {
                            toolchains.reload();
                        }
                        if (!context.data) {
                            context.reload();
                        }
                    }}
                />
            </PageShell>
        );
    }
    return (
        <PageShell locale={locale} nav={nav} onRetry={data.refresh} resetKeys={[toolchains.data, context.data, adminJob.job]}>
            <ToolchainsPage data={data} />
            {jobDrawer}
        </PageShell>
    );
};

Toolchains.propTypes = {
    baseUrl: PropTypes.string.isRequired,
};

export default withPage(Toolchains);
