// Copyright 2026 Taiizor. Licensed under the MIT License.

import { k } from '../lib/keys';
import { STATE_TEXT } from '../home/texts';

/**
 * The locale keys of the ids that the models of the application page return (docs/UI-REDESIGN.md
 * sections 3, 5.2 and 5.3): lib/appStatus.js (states, health, causes, next steps), lib/actions.js
 * (actions, their reasons, the tasks) and lib/cards.js (card reasons the catalogue does not name,
 * the facts of a card's summary). One table per kind, every key marked with k() so that
 * tests/check_locales.py sees it. A text that the home says as well comes from home/texts.js.
 */

/** The badge of the hero: the states of the list, and "Deploying", which only the page knows. */
export const HERO_STATE_TEXT = {
    ...STATE_TEXT,
    deploying: k('State.deploying'),
};

/** The second half of the badge while the application runs (section 5.2); "processes" and "none" have none. */
export const HEALTH_TEXT = {
    healthy: k('Domain.status.healthHealthy'),
    unhealthy: k('Domain.status.healthUnhealthy'),
    notReachable: k('State.notReachable'),
    watchPaused: k('State.watchPaused'),
};

/**
 * The sentences under the badge (section 5.2). "notReachable" and "unhealthy" say the helper's
 * own code (listenerDetail, healthDetail) where the locale has it; these are their fallbacks.
 */
export const CAUSE_TEXT = {
    disabled: k('State.cause.disabled'),
    suspended: k('Domain.inactive'),
    tampered: k('Domain.status.tamperedHint'),
    exitCode: k('State.cause.exitCode'),
    signal: k('State.cause.signal'),
    crash: k('State.cause.crash'),
    timeout: k('State.cause.timeout'),
    oom: k('State.cause.oom'),
    failed: k('State.cause.failed'),
    restartAttempts: k('State.cause.restartAttempts'),
    stoppedByUser: k('Domain.status.stoppedHint'),
    deployFailed: k('State.cause.deployFailed'),
    previousRunning: k('State.cause.previousRunning'),
    toolchainMissing: k('State.cause.toolchainMissing'),
    buildToolsMissing: k('Home.server.buildToolsMissing'),
    isolationUnavailable: k('Card.isolation.unavailable'),
    notReachable: k('State.notReachable'),
    unhealthy: k('Domain.status.healthUnhealthy'),
    watchPaused: k('Domain.status.healthWatchPaused'),
    processes: k('State.cause.processes'),
    pendingRestart: k('State.pending.restart'),
    pendingBuild: k('State.pending.build'),
};

/** The helper's codes of the two checks, as locale keys (the codes are data of the helper). */
// i18n-keys: Domain.status.listenerDetail.ok Domain.status.listenerDetail.none Domain.status.listenerDetail.foreign
// i18n-keys: Domain.status.listenerDetail.tampered Domain.status.listenerDetail.socket_symlink
// i18n-keys: Domain.status.listenerDetail.socket_not_socket Domain.status.listenerDetail.socket_owner
// i18n-keys: Domain.status.healthDetail.no_path Domain.status.healthDetail.not_listening Domain.status.healthDetail.failed
// i18n-keys: Domain.status.healthDetail.no_http Domain.status.healthDetail.http Domain.status.healthDetail.http_match
// i18n-keys: Domain.status.healthDetail.body_mismatch Domain.status.healthDetail.body_not_json
export const DETAIL_PREFIX = {
    notReachable: 'Domain.status.listenerDetail',
    unhealthy: 'Domain.status.healthDetail',
};

/** "Next step" (section 5.2): one complete sentence per rule; "card" is the benefit line of that card. */
export const NEXT_TEXT = {
    deploying: k('App.next.deploying'),
    suspended: k('App.next.suspended'),
    tampered: k('App.next.tampered'),
    deployFailed: k('App.next.deployFailed'),
    failed: k('App.next.failed'),
    disabled: k('App.next.disabled'),
    stopped: k('App.next.stopped'),
    notReachable: k('App.next.notReachable'),
    unhealthy: k('App.next.unhealthy'),
    processes: k('App.next.processes'),
    pendingRestart: k('App.next.pendingRestart'),
    pendingBuild: k('App.next.pendingBuild'),
};

/** The label of each action of the hero (lib/appActions.js ACTIONS and its labels). */
export const ACTION_TEXT = {
    wizard: k('Overview.setUp'),
    guided: k('Wizard.guided'),
    enable: k('Domain.form.enabled'),
    start: k('Domain.actions.start'),
    startAgain: k('App.action.startAgain'),
    restart: k('Domain.actions.restart'),
    restartNow: k('Save.pending.restartNow'),
    'restart-plain': k('Domain.actions.restartPlain'),
    stop: k('Domain.actions.stop'),
    deploy: k('Domain.actions.deploy'),
    deployNow: k('Save.pending.deployNow'),
    progress: k('App.hero.viewProgress'),
    logs: k('Task.logs.title'),
    command: k('Task.command.title'),
    help: k('Task.help.title'),
    'edit-start': k('App.hero.editStart'),
    'open-site': k('Domain.status.openSite'),
    advanced: k('App.openAdvanced'),
    options: k('Ui.options.title'),
    details: k('Ui.technicalDetails'),
    'copy-details': k('Ui.copyDetails'),
};

/** Why an action or a task cannot be used now (lib/appActions.js, lib/tasks.js taskState()). */
export const REASON_TEXT = {
    busy: k('Home.row.busy'),
    deployRunning: k('Ui.deployRunning'),
    notConfigured: k('State.notSetUp'),
    loading: k('Common.loading'),
    // Sentences, not the state's one word ("Disabled"): the reason stands next to the unavailable control.
    appDisabled: k('Schedules.skip.disabled'),
    suspended: k('Schedules.skip.suspended'),
    // A restore replaces the configuration: only while nothing runs (the task offers "Stop").
    mustBeStopped: k('Task.import.stopFirst'),
};

/** "Turn on ... first." of a task that needs a card (section 3.2). */
export const NEEDS_TEXT = {
    rollback: k('Task.rollback.needs'),
    diagnostics: k('Task.diagnostics.needs'),
};

/** The task cards of the Tasks group: their line and their button (section 3.2; the title is the task's). */
export const TASK_CARD_TEXT = {
    logs: { line: k('Task.logs.text'), button: k('Ui.open') },
    command: { line: k('Task.command.text'), button: k('Domain.project.taskSubmit') },
    rollback: { line: null, button: k('Task.rollback.choose') },
    usage: { line: null, button: k('Task.usage.charts') },
    fetch: { line: null, button: k('Domain.project.fetchSubmit') },
    sample: { line: null, button: k('Domain.project.sampleSubmit') },
    diagnostics: { line: null, button: k('Operations.runDiagnostics') },
    help: { line: null, button: k('Ui.open') },
};

/**
 * The reasons of the card rules that the catalogue (lib/catalogue.js) does not name: every id of
 * CONSUMER_REASONS.cards. An existing text where it says the same.
 */
export const CARD_REASON_TEXT = {
    inspectFailed: k('Card.source.inspectFailed'),
    toolchainMissing: k('State.cause.toolchainMissing'),
    folderMissing: k('Card.source.folderMissing'),
    inDocumentRoot: k('Card.source.inDocumentRoot'),
    buildFailed: k('Card.commands.buildFailed'),
    envUnavailable: k('State.loadFailed'),
    notReachable: k('State.notReachable'),
    offPending: k('Domain.status.zeroDowntimeOffPending'),
    standbyForeign: k('Domain.status.standbyForeign'),
    notActiveYet: k('Card.zerodowntime.next'),
    deployFailed: k('State.cause.deployFailed'),
    unhealthy: k('Domain.status.healthUnhealthy'),
    watchPaused: k('State.watchPaused'),
    scheduleFailed: k('Card.schedules.failing'),
    deliveryFailed: k('Server.webhook.deliveryFailed'),
    backendUnavailable: k('Card.isolation.unavailable'),
    // The helper's reason may be the tools or the kernel: the sentence names neither (the reason is the drawer's).
    toolsMissing: k('Card.isolation.cannotRun'),
};

/** What a client check of a drawer finds (lib/cardChecks.js), under the field. */
export const CHECK_TEXT = {
    needsPath: k('Domain.form.healthNeedsPath'),
    name: k('Card.processes.nameInvalid'),
    nameReserved: k('Card.processes.nameReserved'),
    nameTaken: k('Card.processes.nameTaken'),
    command: k('Card.processes.commandInvalid'),
    count: k('Domain.workers.limit'),
    // A sentence that says what to do, not the field's own hint ("Between 1 and 200") in red.
    range: k('Ui.rangeError'),
    needsUrl: k('Ui.webhook.needsUrl'),
    taskName: k('Card.schedules.nameInvalid'),
    taskCommand: k('Card.schedules.commandInvalid'),
    taskSchedule: k('Card.schedules.expressionNeeded'),
};

/** A count of a card's summary: one key with the number inside (section 11.4). */
export const COUNT_TEXT = {
    variables: k('Card.env.count'),
    records: k('Card.history.count'),
    releases: k('Card.releases.count'),
    processes: k('Card.processes.count'),
    tasks: k('Card.schedules.count'),
    failing: k('Card.schedules.failing'),
};

/** A bare fact of a card's summary. */
export const FACT_TEXT = {
    on: k('State.on'),
    off: k('State.off'),
    restartPending: k('Card.triggers.restartPending'),
    deployPending: k('Card.triggers.deployPending'),
    blocks: k('Card.preflight.blocks'),
    onDemand: k('Card.preflight.onDemand'),
    inBackups: k('Card.backup.included'),
};

/** The label of a fact that is a field with its value. */
export const FIELD_TEXT = {
    appRoot: k('Domain.form.appRoot'),
    startCmd: k('Domain.form.startCmd'),
    mountPath: k('Domain.form.mountPath'),
    healthPath: k('Domain.form.healthPath'),
    lastDeployment: k('App.hero.lastDeploy'),
    activeRelease: k('Operations.active'),
    lastDelivery: k('Operations.lastNotification'),
    format: k('Operations.notification_format'),
    memoryMb: k('Domain.form.memoryMb'),
    cpuPercent: k('Domain.form.cpuPercent'),
    tasks: k('Domain.form.tasks'),
    isolation: k('Isolation.title'),
    processesDown: k('State.cause.processes'),
};

/**
 * What a resource limit of 0 means, as the value of the limit (the card's facts, the customer's
 * card, the server default in the limits drawer): no limit for memory and CPU; for processes the
 * system's own limit (Runway then writes no TasksMax), which the number field calls "0 = system
 * default" (`Card.limits.tasksZero`).
 */
export const LIMIT_ZERO_TEXT = {
    memoryMb: k('Ui.noLimit'),
    cpuPercent: k('Ui.noLimit'),
    tasks: k('Card.limits.systemLimit'),
};

/** The values of the facts that are a choice. */
export const VALUE_TEXT = {
    serve: { web: k('Domain.form.modeWeb'), worker: k('Overview.endpointWorker') },
    listen: { tcp: k('Domain.form.listenTcp'), unix: k('Overview.endpointSocket') },
    health: { healthy: k('Domain.status.healthHealthy'), unhealthy: k('Domain.status.healthUnhealthy') },
    network: { offline: k('Isolation.offline') },
    job: { succeeded: k('Common.job.succeeded'), failed: k('Common.job.failed'), running: k('Common.job.running'), queued: k('Common.job.queued') },
};

// The webhook formats of the notifications card (lib/operations.js NOTIFICATION_FORMATS).
// i18n-keys: Operations.formats.generic Operations.formats.slack Operations.formats.discord Operations.formats.telegram
// i18n-keys: Operations.formats.teams Operations.formats.google_chat Operations.formats.ntfy
export const FORMAT_PREFIX = 'Operations.formats';

/** The group headings of simple mode (section 5.1). */
export const GROUP_TEXT = {
    tasks: k('App.group.tasks'),
    essentials: k('App.group.essentials'),
    features: k('App.group.features'),
    admin: k('App.group.admin'),
    danger: k('Domain.danger.title'),
};

/** Where an administrator fixes a cause that only an administrator can fix (section 5.2). */
export const LINK_TEXT = {
    toolchains: k('Nav.toolchains'),
    server: k('Nav.server'),
};
