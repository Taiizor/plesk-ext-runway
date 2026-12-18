// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { BUILT } from '../lib/actions';
import { cardById, cardVisible } from '../lib/cards';
import { isObject, jobTitle } from '../lib/format';
import { isBusy, POLL_BUSY_MS, POLL_IDLE_MS } from '../lib/hooks';
import { usePolledResource } from '../lib/usePolledResource';
import ProgressDrawer from '../ui/ProgressDrawer';
import { siteAddress } from './labels';
import CommandTask from './tasks/CommandTask';
import DiagnosticsTask from './tasks/DiagnosticsTask';
import FetchTask from './tasks/FetchTask';
import HelpDrawer from './tasks/HelpDrawer';
import ImportTask from './tasks/ImportTask';
import LogsTask from './tasks/LogsTask';
import RollbackTask from './tasks/RollbackTask';
import SampleTask from './tasks/SampleTask';
import UsageTask from './tasks/UsageTask';
import { jobKey } from './useHeroActions';

/** The tasks of simple mode that have a drawer in this development stage (lib/targets.js BUILT.tasks). */
export const DRAWER_TASKS = BUILT.tasks.slice();

/** The tasks that are drawers in the console too (lib/targets.js, section 6.4): the progress, and the ones that open over a tab. */
export const ADVANCED_DRAWERS = ['progress', 'fetch', 'sample', 'import', 'help'];

/** What closing a drawer of simple mode takes from the address: the task and the options of its drawer. */
export const TASK_OPTIONS = { task: null, source: null, lines: null, process: null, q: null, deployment: null, release: null, range: null };

const logText = result => (result && typeof result.log === 'string' ? result.log : '');

/**
 * "Deployment progress" (docs/UI-REDESIGN.md sections 3.2 and 6.4): the running or last deployment
 * of the application with its log, in both modes (simple opens it by itself after an action that
 * starts a job; Advanced from "View progress" of the header). Never closes by itself. Without a
 * job it says so neutrally ("No deployment has run yet.": a link, a reload); "The application was
 * started. There was nothing to build." only after a deployment of this page that started no job
 * (`plainStart` of app/useHeroActions.js), while the job record is still the one from before it.
 */
const ProgressTask = ({ app, open, plainStart = null, onClose, onViewLog }) => {
    const translate = useTranslate();
    const { api, siteId, status, data } = app;
    const record = status && isObject(status.deploy) ? status.deploy : null;
    const plain = Boolean(plainStart) && plainStart.before === jobKey(record);
    const job = !plain && record && record.state && record.state !== 'none' ? record : null;
    const running = isBusy(job);
    const log = usePolledResource(
        () => api.get('app/logs', { site_id: siteId, kind: 'deploy', lines: 300 }).then(logText),
        [api, siteId],
        { interval: running ? POLL_BUSY_MS : POLL_IDLE_MS, enabled: open && Boolean(siteId), poll: running },
    );
    const address = siteAddress(data);
    const worker = Boolean(app.describe && app.describe.worker);
    return (
        <ProgressDrawer
            isOpen={open}
            title={<Translate content="Task.progress.title" />}
            job={job}
            stepTitle={job ? jobTitle(translate, job) || null : null}
            noJob={plain ? null : <Translate content="Task.progress.none" />}
            log={log.data || ''}
            onViewLog={onViewLog}
            actions={((job && job.state === 'succeeded') || plain) && address && !worker ? (
                <Button className="rw-target" component="a" href={address} target="_blank" rel="noopener noreferrer" data-rw-action="open-site">
                    <Translate content="Domain.status.openSite" />
                </Button>
            ) : null}
            onClose={onClose}
        />
    );
};

ProgressTask.propTypes = {
    app: PropTypes.object.isRequired,
    open: PropTypes.bool.isRequired,
    plainStart: PropTypes.shape({ before: PropTypes.string }),
    onClose: PropTypes.func.isRequired,
    onViewLog: PropTypes.func.isRequired,
};

/**
 * The drawers of the tasks of simple mode (lib/targets.js BUILT.tasks): the progress, "Download a
 * binary", "Create a sample application", "Restore recovery settings" and "How deployment works" in
 * both modes (ADVANCED_DRAWERS: in the console they open over the tab that holds them, the help from
 * the header's "?"), and, in simple mode only, "View logs" (LogsView), "Run a command"
 * (CommandRunner), "Resource usage" (MetricsView), "Roll back" and "Run diagnostics", which are tabs
 * of the console. One is open at a time:
 * `task`, the task of the address once lib/tasks.js taskState() let it open (app/AppPage.js; null
 * while it does not). Closing goes back over the entry its opening pushed (lib/useUrlState.js); in
 * simple mode it also takes the drawer's options along (TASK_OPTIONS), in Advanced those belong to
 * the console's tabs and stay. A drawer that leads to a card ("Open" of the help) opens the card's
 * drawer in its place (in Advanced: its section of the console).
 */
const TaskDrawers = ({ app, mode, task = null, plainStart = null, url, setUrl, baseUrl, domain = '' }) => {
    const simple = mode === 'simple';
    const close = () => setUrl(simple ? TASK_OPTIONS : { task: null });
    const config = app.data && isObject(app.data.config) ? app.data.config : {};
    const openCard = app.configured
        ? card => (BUILT.cards.indexOf(card) !== -1 && cardVisible(cardById(card), app.ctx) ? setUrl(simple ? { ...TASK_OPTIONS, card } : { task: null, card }) : null)
        : null;
    return [
        <ProgressTask
            key="progress"
            app={app}
            open={task === 'progress'}
            plainStart={plainStart}
            onClose={close}
            onViewLog={() => (simple ? setUrl({ task: 'logs', source: 'deploy' }) : setUrl({ task: null, tab: 'logs', source: 'deploy', deployment: null, process: null, q: null }))}
        />,
        simple ? <LogsTask key="logs" app={app} open={task === 'logs'} url={url} setUrl={setUrl} baseUrl={baseUrl} onClose={close} /> : null,
        simple ? <CommandTask key="command" app={app} open={task === 'command'} onClose={close} /> : null,
        simple ? <UsageTask key="usage" app={app} open={task === 'usage'} url={url} setUrl={setUrl} onClose={close} /> : null,
        <FetchTask key="fetch" app={app} open={task === 'fetch'} setUrl={setUrl} onClose={close} progress={simple} />,
        <SampleTask key="sample" app={app} open={task === 'sample'} setUrl={setUrl} onClose={close} progress={simple} />,
        simple ? <RollbackTask key="rollback" app={app} open={task === 'rollback'} url={url} setUrl={setUrl} domain={domain} onClose={close} /> : null,
        simple ? <DiagnosticsTask key="diagnostics" app={app} open={task === 'diagnostics'} onClose={close} /> : null,
        <ImportTask key="import" app={app} open={task === 'import'} domain={domain} onClose={close} />,
        <HelpDrawer key="help" open={task === 'help'} runtimes={app.runtimes} runtime={String(config.runtime || '')} onOpenCard={openCard} onClose={close} />,
    ];
};

TaskDrawers.propTypes = {
    app: PropTypes.object.isRequired,
    mode: PropTypes.oneOf(['simple', 'advanced']).isRequired,
    task: PropTypes.string,
    plainStart: PropTypes.shape({ before: PropTypes.string }),
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    baseUrl: PropTypes.string.isRequired,
    domain: PropTypes.string,
};

export default TaskDrawers;
