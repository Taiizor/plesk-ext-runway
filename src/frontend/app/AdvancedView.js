// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useRef } from 'react';
import PropTypes from 'prop-types';
import { Icon, Translate } from '@plesk/plesk-ext-sdk';
import ActionBar from '../ui/ActionBar';
import DraftNotice from '../ui/DraftNotice';
import { icon } from '../ui/icons';
import InlineNotice from '../ui/InlineNotice';
import AppHeader from './AppHeader';
import ConsoleTabs, { consoleTabs } from './console/ConsoleTabs';
import DeploymentsTab from './console/DeploymentsTab';
import LogsTab from './console/LogsTab';
import OverviewTab from './console/OverviewTab';
import SettingsTab from './console/SettingsTab';
import TasksTab from './console/TasksTab';
import { failureActions, failureShown } from './console/FailureBanner';
import HeroActions from './HeroActions';

/**
 * The Advanced mode of the application page, the console (docs/UI-REDESIGN.md sections 2.5, 6.2 and
 * 6.6): the compact header (app/AppHeader.js) with the pending changes below it, a page answer that
 * could not be read again (above every tab), and the tabs Overview, Deployments, Logs, Tasks and
 * Settings with the open one in the address (`tab`, the default "overview" is not written). The
 * Overview tab is app/console/OverviewTab.js and the Settings tab app/console/SettingsTab.js (WP5.2),
 * whose form is the page's (`consoleForm`, app/console/useConsoleForm.js: a change of tab keeps it,
 * and the tab is marked while it holds unsaved changes; a draft kept when the page went away without
 * "Leave" is offered above the tabs). The Deployments, Logs and Tasks tabs (WP5.3) are
 * app/console/DeploymentsTab.js (the history with the releases joined, the activity, where the code
 * lives and the preflight checks), LogsTab.js (the logs view) and TasksTab.js ("Run a command" and the
 * scheduled tasks, whose rows are the page's form too: `tasksForm`, app/console/useTasksForm.js, with
 * their own save bar; the tab is marked while they hold unsaved changes). A domain without an
 * application has the Settings tab with the manual form and the Deployments tab with the sample.
 * While a save bar shows (the Settings tab's or the Tasks tab's), it takes the place of the sticky
 * action bar of a narrow screen. Below 768 px the
 * header's actions are the sticky bar at the end of the page. While the failure block shows on the
 * Overview tab it holds the causes and the actions of the failure: the header and the bar keep only
 * "More" (failureActions()), so the view has one primary button (section 1.2, principle 2).
 * `focus`: a part of a tab that takes the focus once (the metrics of the Overview, the history and
 * the preflight checks of the Deployments tab, the log of the Logs tab, the command of the Tasks tab,
 * Remove of the Settings tab, its notices after a failed save of the mode question: "errors");
 * `onFocused()` says it is done, `onFocusPart(part)` asks for one (a link of a tab that opens another
 * tab: "View log" of the history and "Logs" of a process focus the log). The deployment whose "View
 * log" opened the Logs tab is remembered here, so that its button takes the focus again when Back
 * returns to the history and the focus went nowhere.
 * `onTask(id)`: a task that opens a drawer over a tab (the download, the sample).
 */
const AdvancedView = ({
    app, consoleForm, tasksForm, url, setUrl, baseUrl, active, onTab, hero, actions, busy = null, copyText = '', narrow = false, pending = null,
    onAction, onCauseLink = null, onHelp, onCard, onTask, detailsOpen = false, onDetails = null, focus = null, onFocused = null, onFocusPart = null,
}) => {
    const { tabs, active: open } = consoleTabs(app.configured, active);
    const viewedLog = useRef(null);
    // The last report of the preflight checks (the Deployments tab shows it for a minute instead of running them on every return).
    const keptDiagnostics = useRef(null);
    const focusLog = () => {
        if (onFocusPart) {
            onFocusPart('logs');
        }
    };
    const failure = app.configured && failureShown(app.describe);
    // The failure block of the Overview tab has the primary and secondary actions; the header and the bar keep "More".
    const shared = failure && open === 'overview' ? failureActions(actions).rest : actions;
    const saveBarShown = (open === 'settings' && consoleForm.barDirty) || (open === 'tasks' && tasksForm.open && tasksForm.dirty);
    const barShown = narrow && !saveBarShown && Boolean(shared.primary || shared.secondary.length || shared.more.length);
    const bodies = {
        overview: () => (
            <OverviewTab
                app={app}
                actions={actions}
                url={url}
                setUrl={setUrl}
                busy={busy}
                copyText={copyText}
                onAction={onAction}
                onCauseLink={onCauseLink}
                onProcessSettings={() => onCard('processes')}
                onLogsOpened={focusLog}
                detailsOpen={detailsOpen}
                onDetails={onDetails}
                focus={focus}
                onFocused={onFocused}
            />
        ),
        deployments: () => (
            <DeploymentsTab
                app={app}
                form={consoleForm}
                url={url}
                setUrl={setUrl}
                onTask={onTask}
                focus={focus}
                onFocused={onFocused}
                onLogOpened={focusLog}
                viewedLog={viewedLog}
                kept={keptDiagnostics}
            />
        ),
        logs: () => <LogsTab app={app} url={url} setUrl={setUrl} baseUrl={baseUrl} focus={focus} onFocused={onFocused} />,
        tasks: () => <TasksTab app={app} tasks={tasksForm} url={url} focus={focus} onFocused={onFocused} />,
        settings: () => (
            <SettingsTab
                app={app}
                form={consoleForm}
                url={url}
                setUrl={setUrl}
                actions={actions}
                onAction={onAction}
                heroBusy={busy}
                focus={focus}
                onFocused={onFocused}
            />
        ),
    };
    // The Settings tab and the Tasks tab while they hold unsaved changes: an icon and the words for screen readers (never a dot alone).
    const unsaved = { settings: consoleForm.dirty, tasks: Boolean(tasksForm.open && tasksForm.dirty) };
    const titleOf = tab => (unsaved[tab.id] ? (
        <span className="rw-console__tab-title" data-rw-tab-unsaved="">
            <Translate content={tab.title} />
            <Icon name={icon('edit')} size="12" aria-hidden="true" />
            <span className="rw-visually-hidden"><Translate content="Ui.unsaved" /></span>
        </span>
    ) : <Translate content={tab.title} />);
    return (
        <div className="rw-app-advanced rw-console" data-rw-view="advanced">
            {/* While the save bar takes the place of the sticky action bar, the header keeps the actions in reach. */}
            <AppHeader hero={{ ...hero, actions: shared }} showCauses={!(failure && open === 'overview')} showActions={!narrow || saveBarShown} onHelp={onHelp} />
            {pending}
            {app.page && app.page.error ? (
                <div data-rw-page-error="">
                    <InlineNotice intent="danger" title={<Translate content="Common.partLoadFailed" />} error={app.page.error} onRetry={() => app.page.reload()} />
                </div>
            ) : null}
            {consoleForm.draft.offered ? <DraftNotice onRestore={consoleForm.draft.restore} onDiscard={consoleForm.draft.discard} /> : null}
            <ConsoleTabs
                tabs={tabs.map(tab => ({ id: tab.id, title: titleOf(tab), render: bodies[tab.id] }))}
                active={open}
                onActivate={onTab}
            />
            {barShown ? (
                <ActionBar>
                    <HeroActions actions={shared} onAction={onAction} busy={busy} copyText={copyText} placement="bar" />
                </ActionBar>
            ) : null}
        </div>
    );
};

AdvancedView.propTypes = {
    app: PropTypes.object.isRequired,
    consoleForm: PropTypes.object.isRequired,
    tasksForm: PropTypes.object.isRequired,
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    baseUrl: PropTypes.string.isRequired,
    active: PropTypes.string,
    onTab: PropTypes.func.isRequired,
    hero: PropTypes.object.isRequired,
    actions: PropTypes.object.isRequired,
    busy: PropTypes.string,
    copyText: PropTypes.string,
    narrow: PropTypes.bool,
    pending: PropTypes.node,
    onAction: PropTypes.func.isRequired,
    onCauseLink: PropTypes.func,
    onHelp: PropTypes.func.isRequired,
    onCard: PropTypes.func.isRequired,
    onTask: PropTypes.func.isRequired,
    detailsOpen: PropTypes.bool,
    onDetails: PropTypes.func,
    focus: PropTypes.string,
    onFocused: PropTypes.func,
    onFocusPart: PropTypes.func,
};

export default AdvancedView;
