// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { useApi } from './lib/hooks';
import Home from './home/Home';
import useHomeData from './home/useHomeData';
import InlineNotice from './ui/InlineNotice';
import JobDrawer from './ui/JobDrawer';
import PageShell, { withPage } from './ui/PageShell';
import RunwayNav from './ui/RunwayNav';

/**
 * The Runway home, /overview (docs/UI-REDESIGN.md section 2.3): a thin route. The requests are
 * home/useHomeData.js, the page is home/Home.js (task shortcuts, attention queue, the list with
 * its filters and bulk actions, or the first-run steps). Administrators also have Runway's
 * navigation with the job indicator and its drawer. The server's state is one line in the Server
 * shortcut; the updater and the server facts are cards of the Server page (WP2.3).
 */
const Overview = ({ baseUrl }) => {
    const api = useApi(baseUrl);
    const home = useHomeData(api);
    const { context, isAdmin, adminJob } = home;
    return (
        <PageShell
            locale={context.data ? context.data.locale : null}
            nav={isAdmin ? <RunwayNav active="overview" job={adminJob.job} jobSeen={adminJob.seen} onOpenJob={adminJob.openDrawer} /> : null}
            onRetry={home.refresh}
            resetKeys={[home.overview.data, context.data]}
        >
            {/* Without the context nobody is known to be an administrator and runtimes show their raw keys. */}
            {!context.data && !context.loading ? (
                <InlineNotice
                    intent="danger"
                    title={<Translate content="Common.partLoadFailed" />}
                    error={context.error}
                    onRetry={() => context.reload()}
                />
            ) : null}
            <div className="rw-home-page">
                <Home home={home} />
            </div>
            {isAdmin ? <JobDrawer isOpen={adminJob.open} job={adminJob.job} log={adminJob.log} onClose={adminJob.closeDrawer} /> : null}
        </PageShell>
    );
};

Overview.propTypes = {
    baseUrl: PropTypes.string.isRequired,
};

// The home: in its error state there is nowhere to go back to.
export default withPage(Overview, { backTo: null });
