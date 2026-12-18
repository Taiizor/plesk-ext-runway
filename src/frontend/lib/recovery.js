// Copyright 2026 Taiizor. Licensed under the MIT License.

import { OPERATION_CARDS, OPERATION_DEFAULTS } from './operations';
import { comparable, envVariables } from './saveValues';

/**
 * "Restore recovery settings" (task `import`, docs/UI-REDESIGN.md sections 3.2 and 8.6): the file
 * is read and checked in the browser before anything is sent, and what the restore would change is
 * shown before the question. Pure functions; the server stays the authority (Operations::restore()
 * and the helper's ops_check_import() validate the whole file again).
 */

/** The largest recovery file the server takes (Operations::restore(): 512 KiB of its JSON encoding). */
export const RECOVERY_MAX_BYTES = 512 * 1024;
/**
 * The largest text that is read at all: a file is measured as the server measures it (below), and
 * a downloaded export is indented, so its text may be larger than that; anything beyond four
 * times the limit is refused unread.
 */
export const RECOVERY_READ_MAX_BYTES = 4 * RECOVERY_MAX_BYTES;

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/** The size of a text in UTF-8 bytes. */
const byteLength = value => new TextEncoder().encode(value).length;

/**
 * The length of a value as the server measures a recovery file: strlen(json_encode($bundle)) of
 * Operations::restore(), PHP's default encoding, which writes every character outside ASCII as
 * \uXXXX (six bytes per UTF-16 unit) and "/" as "\/". JSON.stringify() writes the rest alike.
 */
export const encodedLength = value => {
    const json = JSON.stringify(value);
    let length = 0;
    for (let index = 0; index < json.length; index += 1) {
        const unit = json.charCodeAt(index);
        length += unit > 0x7f ? 6 : (unit === 0x2f ? 2 : 1);
    }
    return length;
};

/**
 * A recovery file's text as {bundle} or {error}: "empty" (nothing chosen or pasted), "tooLarge"
 * (more than 512 KiB as the server measures it, encodedLength(); a text beyond
 * RECOVERY_READ_MAX_BYTES is not parsed at all), "malformed" (no JSON object of schema 1 with the
 * application's settings and its operations). `size` is the size of a chosen file, known before
 * it is read.
 */
export const readRecovery = (value, size = null) => {
    if (typeof size === 'number' && size > RECOVERY_READ_MAX_BYTES) {
        return { error: 'tooLarge' };
    }
    if (typeof value !== 'string' || value.trim() === '') {
        return { error: 'empty' };
    }
    if (byteLength(value) > RECOVERY_READ_MAX_BYTES) {
        return { error: 'tooLarge' };
    }
    let bundle;
    try {
        bundle = JSON.parse(value);
    } catch (_error) {
        return { error: 'malformed' };
    }
    if (!isObject(bundle)) {
        return { error: 'malformed' };
    }
    if (encodedLength(bundle) > RECOVERY_MAX_BYTES) {
        return { error: 'tooLarge' };
    }
    if (bundle.schema !== 1 || !isObject(bundle.application) || !isObject(bundle.operations)) {
        return { error: 'malformed' };
    }
    return { bundle };
};

/** Settings of the file that a restore never takes (Operations::restore(): the identity of this domain, its limits, its variables). */
const KEPT = ['port', 'switchable', 'documentRoot', 'memoryMb', 'cpuPercent', 'tasks', 'env'];
/** The settings App::update() takes from a file (besides KEPT): one of them that `config` does not name is still restored. */
const RESTORED_SETTINGS = ['enabled', 'runtime', 'toolchain', 'appRoot', 'listen', 'mode', 'mountPath', 'staticPaths', 'healthPath',
    'healthMatch', 'healthWatch', 'healthWatchInterval', 'healthWatchFailures', 'buildCmd', 'startCmd', 'autoDeploy', 'zeroDowntime',
    'readyTimeout', 'drainSeconds', 'proxyTimeout', 'proxyBuffering', 'workers'];
/** What a restore without the secrets clears (the helper's ops_check_import()). */
const WITHOUT_SECRETS = { notification_url: '', notifications: false };
const OPTION_FIELDS = [].concat(...Object.keys(OPERATION_CARDS).map(card => OPERATION_CARDS[card]))
    .filter(field => ['notification_secret', 'clear_notification_secret'].indexOf(field) === -1);

/** Whether a file carries secrets: the variables, or the webhook's address and signing secret. */
export const recoverySecrets = bundle => Boolean(isObject(bundle) && (bundle.environment_included === true
    || isObject(bundle.environment) || (isObject(bundle.operations) && text(bundle.operations.notification_secret) !== '')));

/**
 * What restoring a file changes, for "Check what changes": {settings, options, environment,
 * secrets, count}.
 *
 * - settings: [{field, from, to}] of the application's settings (`config` of api/app) the file
 *   sets otherwise, compared as a save compares them, also one the server takes that `config`
 *   does not name (`from` null); the domain's identity, its limits and its variables are never
 *   restored by them, nor a setting the file leaves out or sets to null (App::update() keeps it).
 * - options: the same for the options of the operations cards (`options` of api/app/operations);
 *   an option the file leaves out becomes the helper's default (OPERATION_DEFAULTS: the helper
 *   writes the whole validated set), and without the secrets the webhook is restored off and
 *   without its address.
 * - environment: {from, to} counts of the variables when the secrets are restored and the file
 *   has variables that differ; null otherwise (values are never shown).
 * - secrets: whether the file carries secrets; count: the number of changed rows.
 */
export const recoveryChanges = (bundle, { config = {}, options = {}, env = null, restoreSecrets = false } = {}) => {
    const settings = [];
    const application = isObject(bundle) && isObject(bundle.application) ? bundle.application : {};
    const current = isObject(config) ? config : {};
    // In the order of the application's settings, then the restored ones it does not name.
    const fields = Object.keys(current).concat(Object.keys(application).filter(field => !has(current, field) && RESTORED_SETTINGS.indexOf(field) !== -1));
    fields.forEach(field => {
        if (KEPT.indexOf(field) !== -1 || !has(application, field) || application[field] === null) {
            return;
        }
        if (!has(current, field)) {
            settings.push({ field, from: null, to: application[field] });
        } else if (comparable(field, current[field]) !== comparable(field, application[field])) {
            settings.push({ field, from: current[field], to: application[field] });
        }
    });
    // The helper validates the file's options on top of its defaults and writes the whole set (ops_check_import(), ops_import()).
    const imported = { ...OPERATION_DEFAULTS, ...(isObject(bundle) && isObject(bundle.operations) ? bundle.operations : {}) };
    if (!restoreSecrets) {
        Object.assign(imported, WITHOUT_SECRETS);
    }
    const stored = isObject(options) ? options : {};
    const optionChanges = OPTION_FIELDS.filter(field => has(imported, field) && has(stored, field)
        && comparable(field, stored[field]) !== comparable(field, imported[field]))
        .map(field => ({ field, from: stored[field], to: imported[field] }));
    let environment = null;
    if (restoreSecrets && isObject(bundle) && isObject(bundle.environment)) {
        const before = envVariables(env);
        const after = Object.create(null);
        Object.keys(bundle.environment).forEach(name => {
            after[name] = text(bundle.environment[name]);
        });
        const same = Object.keys(before).length === Object.keys(after).length
            && Object.keys(after).every(name => Object.prototype.hasOwnProperty.call(before, name) && before[name] === after[name]);
        if (!same || env === null) {
            environment = { from: env === null ? null : Object.keys(before).length, to: Object.keys(after).length };
        }
    }
    return {
        settings,
        options: optionChanges,
        environment,
        secrets: recoverySecrets(bundle),
        count: settings.length + optionChanges.length + (environment ? 1 : 0),
    };
};

/** The body of the restore: the file as it was read, and whether its secrets are restored. */
export const recoveryRequest = (bundle, restoreSecrets, siteId) => ({ site_id: siteId, action: 'import', backup: bundle, restore_secrets: restoreSecrets === true });
