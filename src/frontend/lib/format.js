// Copyright 2026 Taiizor. Licensed under the MIT License.

import { dateTime, parseTime } from './fmt';

/**
 * Helpers shared by the pages: the runtime defaults of api/app, the isolation of names and paths in
 * right-to-left text, and the texts the helper produces (hints, job titles, runtime names). Every
 * number, size, time and duration is formatted by lib/fmt.js in the panel's locale.
 */

export { parseTime };

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Default build/start commands of a runtime for a listen mode and toolchain, from the
 * "defaults" of api/app: defaults[runtime].variants["<tcp|unix>|<toolchain>"] (toolchain ""
 * unless the runtime's defaults depend on it), falling back to defaults[runtime] itself.
 * Returns null when the runtime has no defaults.
 */
export const runtimeDefaults = (defaults, runtime, listen, toolchain) => {
    const base = isPlainObject(defaults) && isPlainObject(defaults[runtime]) ? defaults[runtime] : null;
    if (!base) {
        return null;
    }
    const variants = isPlainObject(base.variants) ? base.variants : {};
    const mode = listen === 'unix' ? 'unix' : 'tcp';
    return variants[`${mode}|${toolchain || ''}`] || variants[`${mode}|`] || base;
};

/** Whether the default start command of a runtime/toolchain can listen on a Unix socket. */
export const unixSupported = (defaults, runtime, toolchain) => {
    const variant = runtimeDefaults(defaults, runtime, 'unix', toolchain);
    return !variant || variant.unix_supported !== false;
};

/**
 * Whether any installed toolchain of a runtime can serve a sample app on a Unix socket (the
 * helper picks a suitable toolchain, e.g. FrankenPHP for PHP).
 */
export const unixPossible = (defaults, runtime, installed) => {
    const base = isPlainObject(defaults) && isPlainObject(defaults[runtime]) ? defaults[runtime] : null;
    const variants = base && isPlainObject(base.variants) ? base.variants : {};
    const keys = (Array.isArray(installed) ? installed : [])
        .map(item => `unix|${item && item.id}`)
        .filter(key => isPlainObject(variants[key]));
    if (keys.length) {
        return keys.some(key => variants[key].unix_supported !== false);
    }
    return unixSupported(defaults, runtime, '');
};

/**
 * Date and time of a moment (a time string of the helper or of systemd) in the panel's language,
 * with seconds; a value that is not a time is returned as it is.
 */
export const formatTime = value => {
    const text = dateTime(value, { seconds: true });
    return text === null ? (value ? String(value) : null) : text;
};

/**
 * Wraps a name, version, address or path in Unicode first-strong isolates (U+2068 ... U+2069),
 * so that it keeps its own direction inside right-to-left text: ".NET" or "/api" would otherwise
 * show as "NET." or "api/" in Arabic and Hebrew. Invisible in left-to-right languages.
 */
export const isolate = value => (value === null || value === undefined || value === '' ? value : `\u2068${value}\u2069`);

/**
 * A text produced by the helper in the user's language: the locale key `key` (with `params`)
 * when the locale has it, else the helper's English `fallback` (docs/DESIGN.md section 7:
 * hint_key, title_key, listener_code, health_code). Parameters (names, versions, addresses)
 * are isolated, see isolate().
 */
// Runtime hints of the helper metadata (hint_key, install_help_key):
// i18n-keys: Runtime.go.hint Runtime.rust.hint Runtime.rust.installHelp Runtime.bun.hint Runtime.java.hint
// i18n-keys: Runtime.dotnet.hint Runtime.python.hint Runtime.ruby.hint Runtime.ruby.installHelp
// i18n-keys: Runtime.php.hint Runtime.php.installHelp Runtime.binary.hint
export const helperText = (translate, key, params, fallback) => {
    if (!key) {
        return fallback || '';
    }
    const values = {};
    Object.keys(isPlainObject(params) ? params : {}).forEach(name => {
        values[name] = isolate(String(params[name]));
    });
    const text = translate(key, values, fallback || '');
    return (typeof text === 'string' && text !== key) || Array.isArray(text) ? text : (fallback || '');
};

/**
 * Whether the locale has a text for `key`, a key built from a code of the helper (listener_code,
 * health_code) that the locale may not know: the panel's translate() answers a missing key with
 * the fallback it is given (here '') or, without one, with "[key]"; the tests' stand-in answers
 * with the key itself. Where it is false the caller shows its general sentence, never "[key]".
 */
export const hasText = (translate, key, params) => {
    if (!key || typeof translate !== 'function') {
        return false;
    }
    const text = translate(key, params, '');
    return Array.isArray(text) || (typeof text === 'string' && text !== '' && text !== key && text !== `[${key}]`);
};

/** Title of a job in the user's language (helper title_key + title_params, English title as fallback). */
// i18n-keys: Common.jobTitle.install Common.jobTitle.update Common.jobTitle.build_deps Common.jobTitle.isolation_deps
// i18n-keys: Common.jobTitle.deploy_build Common.jobTitle.deploy_restart Common.jobTitle.deploy_fetch
// i18n-keys: Common.jobTitle.deploy_build_only Common.jobTitle.deploy_restart_skipped Common.jobTitle.deploy_fetch_only
// i18n-keys: Common.jobTitle.deploy_rollback Common.jobTitle.deploy_rollback_only
// i18n-keys: Common.jobTitle.self_update
export const jobTitle = (translate, job) => (
    job && job.title_key ? helperText(translate, `Common.jobTitle.${job.title_key}`, job.title_params, job.title || '') : ((job && job.title) || '')
);

/**
 * Display name of a runtime (helper metadata `meta`), isolated: the product names as they are,
 * "Prebuilt binary" in the user's language.
 */
// i18n-keys: Runtime.binary.label
export const runtimeName = (translate, meta) => {
    if (!meta) {
        return '';
    }
    const label = meta.key === 'binary' ? helperText(translate, 'Runtime.binary.label', null, meta.label) : meta.label;
    return isolate(label || meta.key);
};

/** Plain object check (not null, not an array). */
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
