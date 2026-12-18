// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { appActions, resolveTab, taskTarget } from '../lib/actions';
import { isObject } from '../lib/format';
import { useApi } from '../lib/hooks';
import { useRouter } from '../lib/router';
import { URL_PARAMS, useUrlState } from '../lib/useUrlState';
import ActionBar from '../ui/ActionBar';
import InlineNotice from '../ui/InlineNotice';
import ModeSwitch, { ModeQuestion } from '../ui/ModeSwitch';
import PageShell from '../ui/PageShell';
import { useNarrow } from '../ui/useNarrow';
import Wizard from '../wizard/Wizard';
import AdvancedView from './AdvancedView';
import CardDrawers from './CardDrawers';
import { AppLoading, ChooseApplication } from './AppPageStates';
import { useConsoleForm } from './console/useConsoleForm';
import { useTasksForm } from './console/useTasksForm';
import { copyDetails } from './causes';
import FetchFailedNotice from './FetchFailedNotice';
import HeroActions from './HeroActions';
import HeroQuestion from './HeroQuestion';
import { rawTab, resolveMode } from './mode';
import OptionsDialog from './OptionsDialog';
import { useStateAnnouncement, useUsageSample } from './pageHooks';
import { PendingChanges } from './pending';
import SimpleView from './SimpleView';
import StatusHero from './StatusHero';
import TaskDrawers from './TaskDrawers';
import { CONSOLE_FOCUS, useAddressTarget } from './useAddressTarget';
import { useAppData } from './useAppData';
import { useHeroActions } from './useHeroActions';
import { useModeSwitch } from './useModeSwitch';
import { useSaveQueue } from './useSaveQueue';
import { useWizardArrival } from './useWizardArrival';

/**
 * The application page, /domain (docs/UI-REDESIGN.md sections 2.4, 2.5, 5 and 6.1 to 6.5): the
 * loading and error states, the `ctx` of the cards, the mode (resolved before the first content
 * paint: the skeleton shows until the account's preference is known), the address, and the two
 * views: simple mode (the hero, pending changes, the checklist, the task and set-up cards) and the
 * Advanced mode, the console of app/AdvancedView.js (its compact header and its tabs Overview,
 * Deployments, Logs, Tasks and Settings, section 6.2). The title of the panel's page is the domain (lib/usePageTitle.js through
 * PageShell); the mode switch sits at the end of the top row. A domain without an application
 * shows the wizard in simple mode (wizard/Wizard.js, in place; section 4.1) and the manual form of
 * the console's Settings tab in Advanced, under the compact header with "Use the guided setup". Its
 * parts: the address's card and task (useAddressTarget.js), the end of the wizard (useWizardArrival.js),
 * the hero's question (HeroQuestion.js), "View options" (OptionsDialog.js), /domain without a domain
 * and the loading state (AppPageStates.js), and the pending changes (pending.js).
 */
const AppPage = ({ baseUrl }) => {
    const api = useApi(baseUrl);
    const translate = useTranslate();
    const router = useRouter();
    const app = useAppData(api);
    const [url, setUrl] = useUrlState(URL_PARAMS.domain);
    const [optionsOpen, setOptionsOpen] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    // A part of the console's Overview tab that takes the focus once (`?task=usage`: the metrics).
    const [focusPart, setFocusPart] = useState(null);
    const narrow = useNarrow();
    const { context, data, describe, prefs, siteId } = app;
    const search = router ? router.location.search : (typeof window === 'undefined' ? '' : window.location.search);
    const tab = rawTab(search);
    const mode = resolveMode({
        view: url.view,
        tab,
        prefsReady: prefs.ready,
        prefView: prefs.values.view,
        contextFailed: Boolean(!context.data && !context.loading),
    });

    const domain = data && isObject(data.domain) ? data.domain : {};
    const domainName = domain.displayName || domain.name || '';
    const hero = useHeroActions({
        app,
        mode: mode || 'simple',
        url,
        setUrl,
        router,
        onUi: id => ui.current(id),
        // A task that opens a tab of the console takes the focus to its part there (the address's `?task=` below too).
        onOpened: (task, target) => {
            if (target && (target.place === 'tab' || target.place === 'section') && CONSOLE_FOCUS[task]) {
                setFocusPart(CONSOLE_FOCUS[task]);
            }
        },
    });
    // Saves of the card drawers that wait for a running deployment (section 7.7).
    const saves = useSaveQueue({
        api,
        status: app.status,
        siteId,
        onSent: () => {
            app.page.reload();
            app.refreshStatus();
        },
    });

    // The page-level forms of the console (section 6.3): the Settings tab's and the scheduled tasks of
    // the Tasks tab, each with its own save; a change of tab keeps them.
    const consoleForm = useConsoleForm(app);
    const tasksForm = useTasksForm(app);

    // What the wizard left for this page (section 4.6), and the end of the wizard in place.
    const { arrival, finishWizard, clearFetchFailed } = useWizardArrival({ app, router, hero, setUrl });

    // The mode switch (section 6.1, app/useModeSwitch.js): a save of its question that fails opens the
    // Settings tab at the section of the first refused field, whose notices take the focus.
    const modeSwitch = useModeSwitch({
        mode,
        router,
        url,
        setUrl,
        prefs,
        consoleForm,
        onSaveFailed: section => {
            setFocusPart('errors');
            setUrl({ tab: 'settings', section, card: null, ...(url.task !== 'progress' ? { task: null } : {}) });
        },
    });
    const switchMode = modeSwitch.switchMode;

    const ui = useRef(() => null);
    ui.current = id => {
        if (id === 'wizard') {
            // "Use the guided setup" above the manual form (Advanced): the wizard, with the domain given.
            hero.go(taskTarget('setup', 'simple', { siteId }));
        } else if (id === 'advanced') {
            switchMode('advanced');
        } else if (id === 'options') {
            setOptionsOpen(true);
        } else if (id === 'details') {
            // In the console the technical details are the Overview tab's; the default tab is not
            // written into the address, so where only the tab chose Advanced the mode says it itself.
            if (mode === 'advanced' && resolveTab(tab).tab && resolveTab(tab).tab !== 'overview') {
                setUrl({ tab: 'overview', section: null, ...(url.view !== 'advanced' && prefs.values.view !== 'advanced' ? { view: 'advanced' } : {}) });
            }
            setDetailsOpen(true);
            setTimeout(() => {
                const summary = document.querySelector('[data-rw-details] > summary');
                if (summary) {
                    summary.focus();
                }
            }, 0);
        }
    };

    const openTask = useAddressTarget({ app, mode, url, setUrl, tab, prefs, setFocusPart });

    // The processor of the card "Resource usage" (simple mode, while the application runs), and a change of the state said once.
    const usage = useUsageSample(api, siteId, mode === 'simple' && Boolean(describe && describe.state === 'running'));
    useStateAnnouncement(describe);

    const locale = context.data ? context.data.locale : null;
    if (!app.siteId && !app.domainName) {
        // A link without a domain: "Choose an application", with the ways to one.
        return <ChooseApplication locale={locale} view={prefs.values.view} router={router} />;
    }
    if (!data || !mode) {
        return <AppLoading app={app} mode={mode} url={url} tab={tab} locale={locale} />;
    }

    const actions = appActions(describe, { view: mode, prefs: prefs.values, busy: Boolean(hero.busy) });
    const toolchains = isObject(data.toolchains) ? data.toolchains : null;
    const copyText = copyDetails(describe, { translate, domain: domainName, runtimes: app.runtimes, toolchains });
    const onCauseLink = link => {
        if (link.page === 'toolchains') {
            router.go(`/toolchains${link.runtime ? `?runtime=${encodeURIComponent(link.runtime)}` : ''}`);
        } else if (link.page === 'server') {
            router.go(`/settings${link.card ? `?card=${encodeURIComponent(link.card)}` : ''}`);
        } else if (link.card) {
            hero.openCard(link.card);
        }
    };
    const simple = mode === 'simple';
    const heroProps = {
        describe,
        actions,
        data,
        status: app.status,
        runtimes: app.runtimes,
        busy: hero.busy,
        copyText,
        statusError: app.statusError,
        statusUpdatedAt: app.statusUpdatedAt,
        onRetry: () => app.refreshStatus(),
        onAction: hero.run,
        onCauseLink,
    };
    const pending = describe.pending ? (
        <PendingChanges level={describe.pending} actions={actions} marker={app.status && app.status.pending ? app.status.pending : data.pending} hero={hero} />
    ) : null;

    // The console's tab: the address's (old ids mapped, section 12.7); the default tab is the
    // Overview, or the Settings tab with the manual form for a domain without an application. Choosing
    // a tab keeps the Advanced mode also where only the tab of the address chose it (the default tab is
    // not written into the address), and keeps the range of the metrics (section 6.2).
    const consoleTab = (tab && resolveTab(tab).tab) || null;
    const onTab = next => {
        setFocusPart(null);
        const changes = { tab: next, card: null, section: null };
        if (url.task !== 'progress') {
            changes.task = null;
        }
        // The default tab is not written into the address: there the mode has to say Advanced itself.
        if (next === 'overview' && url.view !== 'advanced' && prefs.values.view !== 'advanced') {
            changes.view = 'advanced';
        }
        return setUrl(changes);
    };

    // Simple mode of a domain without an application is the wizard (section 4.1), in place: the
    // address stays /domain, and the wizard names its step in the page title.
    const wizardShown = simple && !app.configured && Boolean(context.data);

    return (
        <PageShell
            locale={locale}
            title={wizardShown ? null : (domainName || null)}
            onRetry={() => {
                app.page.reload();
                app.refreshStatus();
            }}
            resetKeys={[data, app.status, context.data, mode]}
        >
            <div className={`rw-app rw-app--${mode}`} data-rw-app={mode}>
                <div className="rw-app__bar">
                    <ModeSwitch value={mode} onChange={switchMode} resetKey={modeSwitch.resetKey} />
                </div>
                {/* Without the context the runtimes are unknown (their names, the choices of the form). */}
                {!context.data && !context.loading ? (
                    <InlineNotice intent="danger" title={<Translate content="Common.partLoadFailed" />} error={context.error} onRetry={() => context.reload()} />
                ) : null}
                {data.pageError ? <InlineNotice intent="warning" details={String(data.pageError)} title={<Translate content="Common.partLoadFailed" />} /> : null}
                <FetchFailedNotice
                    failed={arrival ? arrival.fetchFailed : null}
                    configured={app.configured}
                    state={describe.state}
                    onClose={clearFetchFailed}
                    onDisable={() => hero.openTask('disable')}
                    onFetch={() => hero.openTask('fetch')}
                />
                {wizardShown ? (
                    <Wizard
                        api={api}
                        context={context.data}
                        app={data}
                        place="domain"
                        onFinished={finishWizard}
                        onManual={target => hero.go(target)}
                        onReloadApp={() => app.page.reload()}
                    />
                ) : null}
                {simple && !wizardShown ? (
                    <SimpleView
                        describe={describe}
                        ctx={app.ctx}
                        actions={actions}
                        status={app.status}
                        usage={describe.state === 'running' ? usage.data : null}
                        prefs={prefs.values}
                        busy={Boolean(hero.busy)}
                        checklist={app.checklist}
                        checklistShown={app.checklistShown}
                        pending={pending}
                        hero={(
                            <StatusHero
                                {...heroProps}
                                logTail={app.logTail}
                                showActions={!narrow}
                                detailsOpen={detailsOpen}
                                onDetails={setDetailsOpen}
                                onNextStep={next => hero.openCard(next.card)}
                            />
                        )}
                        actionBar={narrow ? (
                            <ActionBar>
                                <HeroActions actions={actions} onAction={hero.run} busy={hero.busy} copyText={copyText} placement="bar" />
                            </ActionBar>
                        ) : null}
                        saves={saves}
                        onAction={hero.run}
                        onTask={id => hero.openTask(id)}
                        onCard={card => hero.openCard(card)}
                        onRetryCard={card => (card.needs && app.features[card.needs] ? app.features[card.needs].reload() : app.page.reload())}
                        onHideChecklist={scope => app.hideChecklist(scope)}
                    />
                ) : null}
                {!simple ? (
                    <AdvancedView
                        app={app}
                        consoleForm={consoleForm}
                        tasksForm={tasksForm}
                        url={url}
                        setUrl={setUrl}
                        baseUrl={baseUrl}
                        active={consoleTab}
                        onTab={onTab}
                        hero={heroProps}
                        actions={actions}
                        busy={hero.busy}
                        copyText={copyText}
                        narrow={narrow}
                        pending={pending}
                        onAction={hero.run}
                        onCauseLink={onCauseLink}
                        onHelp={() => hero.openTask('help')}
                        onCard={card => hero.openCard(card)}
                        onTask={id => hero.openTask(id)}
                        detailsOpen={detailsOpen}
                        onDetails={setDetailsOpen}
                        focus={focusPart}
                        onFocused={() => setFocusPart(null)}
                        onFocusPart={setFocusPart}
                    />
                ) : null}
            </div>
            <TaskDrawers app={app} mode={mode} task={openTask} plainStart={hero.plainStart} url={url} setUrl={setUrl} baseUrl={baseUrl} domain={domainName} />
            {simple ? <CardDrawers app={app} queue={saves} busy={Boolean(hero.busy)} actions={actions} onAction={hero.run} /> : null}
            <HeroQuestion action={hero.confirm} domain={domainName} busy={Boolean(hero.confirm && hero.busy)} onConfirm={hero.confirmed} onClose={hero.dismiss} />
            <ModeQuestion {...modeSwitch.question} />
            <OptionsDialog isOpen={optionsOpen} app={app} onClose={() => setOptionsOpen(false)} />
        </PageShell>
    );
};

AppPage.propTypes = {
    baseUrl: PropTypes.string.isRequired,
};

export default AppPage;
