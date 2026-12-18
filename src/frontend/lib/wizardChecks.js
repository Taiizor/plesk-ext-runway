// Copyright 2026 Taiizor. Licensed under the MIT License.

import { normalRoot, sourceOf } from './wizardRuntimes';
import { validVersion } from './toolchains';

/**
 * The checks of the "Add application" wizard (docs/UI-REDESIGN.md section 4.5), one part of
 * lib/wizard.js: the steps and sources, the server's rules copied (a test compares them with the
 * PHP constants), validate() of the typed values and the step that shows a field of a client-side
 * check or of the server's answer. Pure functions that return ids.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

export const STEPS = ['domain', 'code', 'runtime', 'run', 'review'];
export const SOURCES = ['own', 'sample', 'binary'];

// The server's rules, copied (Modules_Runway_App; a test compares them with the PHP constants).
export const RE_APP_ROOT = /^[A-Za-z0-9._@+-]+(\/[A-Za-z0-9._@+-]+)*$/;
export const RE_URL_PREFIX = /^\/[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/;
export const RESERVED_PATHS = ['/.well-known/acme-challenge', '/plesk-stat', '/webstat', '/webstat-ssl', '/ftpstat', '/anon_ftpstat', '/awstats-icon'];
export const MAX_APP_ROOT = 255;
export const MAX_URL_PREFIX = 200;
export const MAX_BUILD_CMD = 1500;
export const MAX_START_CMD = 1000;
export const MAX_FETCH_URL = 2048;
const RE_SHA256 = /^[0-9a-fA-F]{64}$/;

/** Which step shows the field a server error names (section 4.5). */
const FIELD_STEP = {
    runtime: 'runtime', toolchain: 'runtime',
    appRoot: 'code', url: 'code', sha256: 'code', force: 'code', extract: 'code',
    mode: 'run', listen: 'run', mountPath: 'run', buildCmd: 'run', startCmd: 'run', staticPaths: 'run', healthPath: 'run',
    documentRoot: 'run',
    enabled: 'review', apply: 'review',
};

/** A URL path as the server stores it: one leading slash, no trailing one. */
export const urlPath = value => {
    let path = text(value).trim().replace(/\/+$/, '');
    if (path !== '' && path[0] !== '/') {
        path = `/${path}`;
    }
    return path;
};

/**
 * Whether a text holds a control character (up to `max`, or DEL): the server refuses those in
 * commands and URLs. `allowed`: one that may stay (the line break of a build command).
 */
const hasControl = (value, max = 0x1f, allowed = -1) => Array.from(text(value)).some(char => {
    const code = char.charCodeAt(0);
    return (code <= max && code !== allowed) || code === 0x7f;
});

/** The length the server measures (PHP's strlen): bytes of the UTF-8 text, not characters. */
const byteLength = value => new TextEncoder().encode(text(value)).length;

/**
 * A text that the server refuses as too long, as the user counts it: {id: "tooLong", params: {max}}
 * for more than `max` characters; {id: "tooLongBytes", params: {max}} for fewer characters that
 * still take more than `max` bytes (letters outside basic Latin take two to four); else null.
 */
const lengthError = (value, max) => {
    if (Array.from(text(value)).length > max) {
        return { id: 'tooLong', params: { max } };
    }
    return byteLength(value) > max ? { id: 'tooLongBytes', params: { max } } : null;
};

const parseUrl = value => {
    try {
        return value ? new URL(value) : null;
    } catch (_error) {
        return null;
    }
};

/** Whether a URL path is, contains or lies inside a path that stays with Plesk (App::isReservedPath()). */
export const isReservedPath = path => RESERVED_PATHS.some(reserved => path === reserved || path.indexOf(`${reserved}/`) === 0 || reserved.indexOf(`${path}/`) === 0);

/** Whether a version fits the runtime's version rule: the rule of lib/toolchains.js, shared with the install drawer of Toolchains. */
export { validVersion };

/**
 * The client-side checks of the typed values, with the server's rules: {field: {id, params}}.
 * ids: "appRoot", "mountPath", "startCmd" (the start command is empty: the server's own text
 * for that), "oneLine" (the start command holds a line break or another control character),
 * "controlChars" (the build command holds a control character other than a line break),
 * "tooLong" ({max}: a command longer than `max` characters), "tooLongBytes" ({max}: a command of
 * fewer characters that is still longer than `max` bytes, which is how the server counts), "url",
 * "sha256", "force" (the sample needs "Overwrite existing files" for a folder that is not
 * empty). The server stays the authority; these only spare a round trip.
 */
export const validate = (context, app, values) => {
    const errors = {};
    const v = isObject(values) ? values : {};
    const src = sourceOf(app, v);
    const fail = (field, id, params = {}) => {
        if (!errors[field]) {
            errors[field] = { id, params };
        }
    };
    if (v.source !== 'sample') {
        const root = normalRoot(v.appRoot);
        if (root === '' || root.length > MAX_APP_ROOT || !RE_APP_ROOT.test(root) || /(^|\/)\.{1,2}(\/|$)/.test(root)) {
            fail('appRoot', 'appRoot');
        }
    }
    if (v.source === 'sample') {
        const entries = src.inspect && Number(src.inspect.entry_count) > 0;
        if (entries && !v.force) {
            fail('force', 'force');
        }
    }
    if (v.source === 'binary') {
        const url = text(v.url).trim();
        const parsed = parseUrl(url);
        if (!parsed || parsed.protocol !== 'https:' || !parsed.hostname || byteLength(url) > MAX_FETCH_URL || hasControl(url, 0x20)) {
            fail('url', 'url');
        }
        const sum = text(v.sha256).trim();
        if (sum !== '' && !RE_SHA256.test(sum)) {
            fail('sha256', 'sha256');
        }
    }
    if (v.source !== 'sample') {
        if (v.mode === 'path') {
            const path = urlPath(v.mountPath);
            if (path.length > MAX_URL_PREFIX || !RE_URL_PREFIX.test(path) || /\/\.{1,2}(\/|$)/.test(path) || isReservedPath(path)) {
                fail('mountPath', 'mountPath');
            }
        }
        const start = text(v.startCmd).trim();
        const startLength = lengthError(start, MAX_START_CMD);
        if (start === '') {
            fail('startCmd', 'startCmd');
        } else if (startLength) {
            fail('startCmd', startLength.id, startLength.params);
        } else if (hasControl(start)) {
            // One line: no line break or other control character (the server's errorStartCmd, not "empty").
            fail('startCmd', 'oneLine');
        }
        // As the server reads it: Windows line ends are line breaks, and line breaks may stay.
        const build = text(v.buildCmd).replace(/\r\n/g, '\n').trim();
        const buildLength = lengthError(build, MAX_BUILD_CMD);
        if (buildLength) {
            fail('buildCmd', buildLength.id, buildLength.params);
        } else if (hasControl(build, 0x1f, 0x0a)) {
            fail('buildCmd', 'controlChars');
        }
    }
    return errors;
};

/** The step that shows a field (of a client-side check or of the server's answer), or null. */
export const stepOfField = field => {
    const name = text(field).replace(/\[.*$/, '');
    return Object.prototype.hasOwnProperty.call(FIELD_STEP, name) ? FIELD_STEP[name] : null;
};

/** The steps that hold errors, in step order, for field errors keyed by field name. */
export const errorSteps = fieldErrors => {
    const steps = [];
    Object.keys(isObject(fieldErrors) ? fieldErrors : {}).forEach(field => {
        const step = stepOfField(field) || 'review';
        if (steps.indexOf(step) === -1) {
            steps.push(step);
        }
    });
    return STEPS.filter(step => steps.indexOf(step) !== -1);
};
