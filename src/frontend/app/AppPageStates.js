// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { taskTarget } from '../lib/actions';
import { targetHref } from '../home/Home';
import { icon } from '../ui/icons';
import PageShell from '../ui/PageShell';
import PageState, { pageStateOf } from '../ui/PageState';
import { resolveMode } from './mode';

/**
 * /domain without a domain (docs/UI-REDESIGN.md section 12.1): "Choose an application" instead of a
 * warning line, with "Add application" where the account may add one (in the mode it prefers).
 */
export const ChooseApplication = ({ locale = null, view = null, router = null }) => {
    const add = taskTarget('add', view);
    return (
        <PageShell locale={locale}>
            <PageState
                state="notFound"
                title={<Translate content="App.choose.title" />}
                text={<Translate content="Domain.noSite" />}
                actions={add ? (
                    <Button className="rw-target" icon={icon('add')} onClick={() => router && router.go(targetHref(add))} data-rw-action="add-application">
                        <Translate content="AddApplication.title" />
                    </Button>
                ) : null}
            />
        </PageShell>
    );
};

ChooseApplication.propTypes = {
    locale: PropTypes.string,
    view: PropTypes.string,
    router: PropTypes.object,
};

/**
 * The application page before its content (docs/UI-REDESIGN.md sections 8.1 and 8.3): a failed page
 * request shows its error at once, also while the context still loads; the skeleton stands until the
 * mode is known (no paint of the other mode first), shaped by the mode the page most likely opens in
 * (the console has a tab strip).
 */
export const AppLoading = ({ app, mode = null, url, tab = null, locale = null }) => {
    const { context, data, prefs } = app;
    const likely = mode || resolveMode({ view: url.view, tab, prefsReady: true, prefView: prefs.values.view });
    const pageState = pageStateOf({
        loading: app.page.loading || (!app.page.error && context.loading) || (Boolean(data) && !mode),
        error: app.page.error || context.error,
        object: true,
    });
    return (
        <PageShell locale={locale}>
            <PageState
                state={pageState}
                skeleton={likely === 'advanced' ? 'app' : 'appSimple'}
                error={app.page.error || context.error}
                onRetry={() => {
                    app.page.reload();
                    if (!context.data) {
                        context.reload();
                    }
                }}
            />
        </PageShell>
    );
};

AppLoading.propTypes = {
    app: PropTypes.object.isRequired,
    mode: PropTypes.string,
    url: PropTypes.object.isRequired,
    tab: PropTypes.string,
    locale: PropTypes.string,
};
