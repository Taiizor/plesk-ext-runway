// Copyright 2026 Taiizor. Licensed under the MIT License.

import { number } from '../lib/fmt';
import { k } from '../lib/keys';

/**
 * The locale keys of the ids that the home's models return (lib/home.js, lib/appStatus.js,
 * lib/serverCards.js): one table per kind, every key marked with k() so that
 * tests/check_locales.py sees it.
 */

/** The badge of an application's state (section 9.3): the existing state texts, "Stopped for safety" and "Not set up". */
export const STATE_TEXT = {
    running: k('Overview.state.running'),
    starting: k('Overview.state.starting'),
    stopping: k('Overview.state.stopping'),
    stopped: k('Overview.state.stopped'),
    failed: k('Overview.state.failed'),
    disabled: k('Overview.state.disabled'),
    suspended: k('Overview.state.suspended'),
    tampered: k('State.tampered'),
    notConfigured: k('State.notSetUp'),
};

/** The cause line under a row's badge and in the attention queue (lib/home.js ROW_CAUSES). */
export const CAUSE_TEXT = {
    exitCode: k('State.cause.exitCode'),
    signal: k('State.cause.signal'),
    crash: k('State.cause.crash'),
    timeout: k('State.cause.timeout'),
    oom: k('State.cause.oom'),
    failed: k('State.cause.failed'),
    restartAttempts: k('State.cause.restartAttempts'),
    processes: k('State.cause.processes'),
    disabled: k('State.cause.disabled'),
};

/** The filters of the list: the three buckets, "All" and the domains without an application. */
export const FILTER_TEXT = {
    all: k('Home.filter.all'),
    running: k('Overview.filterRunning'),
    stopped: k('Overview.state.stopped'),
    attention: k('Overview.filterAttention'),
    notsetup: k('State.notSetUp'),
};

/** The actions of a row, of its menu and of the attention queue. */
export const ACTION_TEXT = {
    open: k('Home.row.open'),
    'open-site': k('Domain.status.openSite'),
    logs: k('Task.logs.title'),
    deploy: k('Domain.actions.deploy'),
    restart: k('Domain.actions.restart'),
    stop: k('Domain.actions.stop'),
    start: k('Domain.actions.start'),
    startAgain: k('App.action.startAgain'),
    setup: k('Overview.setUp'),
};

/** The issues of the Server shortcut (lib/serverCards.js serverShortcut()). */
export const SERVER_ISSUE_TEXT = {
    buildToolsMissing: k('Home.server.buildToolsMissing'),
    updateAvailable: k('Overview.updateFound'),
    selinux: k('Home.server.selinux'),
    updateFailed: k('Home.server.updateFailed'),
};

/** The bulk operations: the confirmation's title and text, and the verb of its button. */
export const BULK_TEXT = {
    start: { title: k('Confirm.bulkStart.title'), body: k('Confirm.bulkStart.body'), action: k('Domain.actions.start') },
    restart: { title: k('Overview.confirmRestartTitle'), body: k('Overview.confirmRestart'), action: k('Domain.actions.restart') },
    deploy: { title: k('Confirm.bulkDeploy.title'), body: k('Confirm.bulkDeploy.body'), action: k('Domain.actions.deploy') },
    stop: { title: k('Overview.confirmStopTitle'), body: k('Overview.confirmStop'), action: k('Domain.actions.stop') },
};

/**
 * Why "Add application" cannot be used (lib/home.js addShortcut(): every domain without an
 * application is at its subscription's limit), as the props of a Translate. A customer's domains
 * are his subscription's: "This subscription has reached its application limit (3)."; an
 * administrator sees the domains of many subscriptions, whose limits differ, so the sentence names
 * none.
 */
export const addLimitText = (isAdmin, limit) => (isAdmin
    ? { content: k('Home.add.limitAll') }
    : { content: k('Home.add.limit'), params: { max: number(limit) } });

/** The first-run steps (lib/home.js firstRunSteps()). */
export const STEP_TEXT = {
    runtime: k('Home.runtime.title'),
    add: k('AddApplication.title'),
    upload: k('Home.firstRun.upload'),
    open: k('Home.firstRun.open'),
};
