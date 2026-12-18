// Copyright 2026 Taiizor. Licensed under the MIT License.

import { k } from '../lib/keys';

/**
 * The locale keys of the operations cards and their tasks (docs/UI-REDESIGN.md sections 3.2 and
 * 3.3, WP3.4): the labels of the options (lib/operations.js OPERATION_CARDS) and of the settings a
 * recovery file can change (lib/recovery.js), the titles of the event groups, the results of the
 * diagnostic checks. Every key marked with k() so that tests/check_locales.py sees it; the general
 * tables of the application page are app/texts.js.
 */

/**
 * The label of each option of the operations cards (lib/operations.js OPERATION_CARDS): their
 * fields, "Fill from server defaults" and "Check what changes" of a restore.
 */
export const OPTION_TEXT = {
    history: k('Operations.history'),
    history_limit: k('Card.history.limit'),
    diagnostics: k('Operations.diagnostics'),
    preflight: k('Operations.preflight'),
    min_free_mb: k('Operations.min_free_mb'),
    releases: k('Operations.releases'),
    shared_paths: k('Operations.shared_paths'),
    exclude_paths: k('Operations.exclude_paths'),
    release_limit: k('Card.releases.limit'),
    release_max_mb: k('Operations.release_max_mb'),
    notifications: k('Operations.notifications'),
    notification_format: k('Operations.notification_format'),
    notification_url: k('Operations.notification_url'),
    notification_events: k('Ui.webhook.events'),
    backup: k('Operations.backup'),
    backup_secrets: k('Operations.backup_secrets'),
    restore_start: k('Operations.restore_start'),
};

/** The label of each setting of an application (api/app `config`) that a recovery file can change. */
export const SETTING_TEXT = {
    enabled: k('Domain.form.enabled'),
    runtime: k('Domain.form.runtime'),
    toolchain: k('Domain.form.toolchain'),
    appRoot: k('Domain.form.appRoot'),
    mode: k('Domain.form.mode'),
    mountPath: k('Domain.form.mountPath'),
    listen: k('Domain.form.listen'),
    staticPaths: k('Domain.form.staticPaths'),
    healthPath: k('Domain.form.healthPath'),
    healthMatch: k('Domain.form.healthMatch'),
    healthWatch: k('Domain.form.healthWatch'),
    healthWatchInterval: k('Domain.form.healthWatchInterval'),
    healthWatchFailures: k('Domain.form.healthWatchFailures'),
    buildCmd: k('Domain.form.buildCmd'),
    startCmd: k('Domain.form.startCmd'),
    autoDeploy: k('Domain.form.autoDeploy'),
    zeroDowntime: k('Domain.form.zeroDowntime'),
    readyTimeout: k('Domain.form.readyTimeout'),
    drainSeconds: k('Domain.form.drainSeconds'),
    proxyTimeout: k('Domain.form.proxyTimeout'),
    proxyBuffering: k('Domain.form.proxyBuffering'),
    workers: k('Domain.workers.title'),
};

/** The values of the settings that are a choice, not code. */
export const SETTING_VALUE_TEXT = {
    mode: { web: k('Domain.form.modeWeb'), path: k('Domain.form.modePath'), worker: k('Domain.form.modeWorker') },
    listen: { tcp: k('Domain.form.listenTcp'), unix: k('Domain.form.listenUnix') },
};

/**
 * The titles of the four groups of an application's events (lib/operations.js EVENT_GROUPS): the
 * existing names of the same things where there is one.
 */
export const EVENT_GROUP_TEXT = {
    deployments: k('Card.notifications.deployments'),
    health: k('Domain.status.health'),
    application: k('Domain.log_app'),
    resources: k('Task.usage.title'),
};

/** The result of a diagnostic check: passed, failed, or checked only while a deployment runs (ok: null). */
export const CHECK_RESULT_TEXT = {
    passed: k('Operations.passed'),
    failed: k('Operations.failed'),
    atDeploy: k('Operations.checkedAtDeploy'),
};

// The diagnostic checks of the helper (ops_diagnostics()) and the events of the activity list.
// i18n-keys: Operations.checks.source Operations.checks.writable Operations.checks.toolchain Operations.checks.disk Operations.checks.release_size
// i18n-keys: Operations.events.deploy_started Operations.events.deploy_succeeded Operations.events.deploy_failed Operations.events.health_restart
// i18n-keys: Operations.events.health_paused Operations.events.health_recovered Operations.events.app_start Operations.events.app_stop
// i18n-keys: Operations.events.app_crashed Operations.events.app_tampered Operations.events.recovery_restored Operations.events.memory_high
// i18n-keys: Operations.events.cpu_high Operations.events.app_task Operations.events.schedule_failed
export const DIAGNOSTIC_PREFIX = 'Operations.checks';
export const EVENT_PREFIX = 'Operations.events';
