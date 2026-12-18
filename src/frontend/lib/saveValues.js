// Copyright 2026 Taiizor. Licensed under the MIT License.

import { normalDocumentRoot } from './documentRoot';
import { pathList } from './follow';
import { scheduleList } from './schedules';
import { workersBody } from './workers';

/**
 * The values of a save (docs/UI-REDESIGN.md section 7.7): which fields differ between the stored
 * and the edited values, with the normalization the server applies before it compares, and each
 * value in the form api/app/save takes it. lib/saveModel.js exports it together with the effect
 * of a save (lib/saveEffect.js) and the request bodies (lib/saveRequests.js). Pure functions.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (value === null || value === undefined ? '' : String(value));

const BOOLEANS = ['enabled', 'autoDeploy', 'healthWatch', 'proxyBuffering', 'zeroDowntime'];
const INTEGERS = ['healthWatchInterval', 'healthWatchFailures', 'proxyTimeout', 'readyTimeout', 'drainSeconds', 'memoryMb', 'cpuPercent', 'tasks'];
/** Number fields whose empty value means 0 (the server reads them so). */
const EMPTY_IS_ZERO = ['proxyTimeout', 'memoryMb', 'cpuPercent', 'tasks'];

const urlPath = value => {
    let path = text(value).trim().replace(/\/+$/, '');
    if (path !== '' && path[0] !== '/') {
        path = `/${path}`;
    }
    return path;
};

/**
 * The variables of a .env text as the server parses them (App::parseEnv): KEY => value, without
 * comments, an "export " prefix or one level of surrounding quotes. A line the server would
 * refuse is kept under its own text, so that typing it still counts as a change. The result has
 * no prototype: a variable may be called "__proto__" or "constructor" (the server's name rule
 * allows both), and on a plain object the first would vanish and the second would always exist.
 */
export const envVariables = value => {
    const variables = Object.create(null);
    text(value).split(/\r\n|\r|\n/).forEach((line, index) => {
        let trimmed = line.trim();
        if (trimmed === '' || trimmed[0] === '#') {
            return;
        }
        if (trimmed.indexOf('export ') === 0) {
            trimmed = trimmed.slice(7).replace(/^\s+/, '');
        }
        const at = trimmed.indexOf('=');
        if (at === -1) {
            variables[`#${index}:${trimmed}`] = '';
            return;
        }
        const key = trimmed.slice(0, at).trim();
        let val = trimmed.slice(at + 1).trim();
        if (val.length >= 2 && val[0] === '"' && val[val.length - 1] === '"') {
            val = val.slice(1, -1).replace(/\\(["\\])/g, '$1');
        } else if (val.length >= 2 && val[0] === "'" && val[val.length - 1] === "'") {
            val = val.slice(1, -1);
        }
        variables[key] = val;
    });
    return variables;
};

/** The entries of an object in the order of their keys (no prototype: any key is an entry). */
const sorted = object => {
    const result = Object.create(null);
    Object.keys(object).sort().forEach(key => {
        result[key] = object[key];
    });
    return result;
};

const integerText = (field, value) => {
    const raw = text(value).trim();
    if (raw === '' && EMPTY_IS_ZERO.indexOf(field) !== -1) {
        return '0';
    }
    return /^\d+$/.test(raw) ? String(parseInt(raw, 10)) : raw;
};

/** Any other value (the options of the operations and isolation answers) as a comparable text. */
const plain = value => {
    if (Array.isArray(value)) {
        return JSON.stringify(value.map(item => (isObject(item) ? sorted(item) : item)));
    }
    if (isObject(value)) {
        return JSON.stringify(sorted(value));
    }
    if (typeof value === 'boolean') {
        return String(value);
    }
    const raw = text(value).trim();
    return /^\d+$/.test(raw) ? String(parseInt(raw, 10)) : raw;
};

/**
 * The paths of the isolation policy (writable folders, allowed sockets) as api/app/isolation takes
 * them: the API's list, or the text of a field with one path per line (a comma separates too).
 */
export const policyPaths = value => (Array.isArray(value) ? value : text(value).split(/[\r\n,]+/))
    .map(item => text(item).trim()).filter(Boolean);

/**
 * A text that is equal for equal values of a field, with the normalization the server applies
 * before it compares (App::update() and App::changedFields()): whitespace, slashes of paths, the
 * notation and order of the variables. Variables the server could not read (null) have no such
 * text: changedFields() never compares them.
 */
export const comparable = (field, value) => {
    if (field === 'env') {
        return value === null || value === undefined ? null : JSON.stringify(sorted(envVariables(value)));
    }
    if (field === 'workers') {
        return JSON.stringify(workersBody(Array.isArray(value) ? value : []));
    }
    if (field === 'schedules') {
        // The rows of the list or the stored tasks, as a save would send them: a row marked for
        // removal is no task any more, what the list itself needs (the builder's frequency) is no value.
        return JSON.stringify(scheduleList(value));
    }
    if (field === 'staticPaths') {
        return JSON.stringify(Array.from(new Set(pathList(value).map(urlPath).filter(Boolean))));
    }
    if (BOOLEANS.indexOf(field) !== -1) {
        return String(Boolean(value));
    }
    if (INTEGERS.indexOf(field) !== -1) {
        return integerText(field, value);
    }
    switch (field) {
        case 'appRoot':
            return text(value).split('\\').join('/').replace(/^[ /]+|[ /]+$/g, '');
        case 'mountPath':
            return urlPath(value);
        case 'healthPath': {
            const path = text(value).trim();
            return path !== '' && path[0] !== '/' ? `/${path}` : path;
        }
        case 'buildCmd':
            return text(value).replace(/\r\n/g, '\n').trim();
        case 'startCmd':
        case 'healthMatch':
        case 'runtime':
        case 'toolchain':
        case 'listen':
        case 'mode':
            return text(value).trim();
        case 'documentRoot':
            return normalDocumentRoot(value);
        case 'shared_paths':
        case 'exclude_paths':
            // Held as the API's list or as the text of a field (one path per line).
            return JSON.stringify((Array.isArray(value) ? value : text(value).split(/\r?\n/)).map(item => text(item).trim()).filter(Boolean));
        case 'notification_events':
            // The events of a webhook are a set: the helper keeps them in any order.
            return JSON.stringify(Array.from(new Set((Array.isArray(value) ? value : []).map(text))).sort());
        case 'writable_paths':
        case 'socket_paths':
            // The isolation policy: the API's list, or the text of a field (one path per line; a comma
            // separates too, as the old panel read it).
            return JSON.stringify(policyPaths(value));
        default:
            return plain(value);
    }
};

/** A value nobody knows: api/app answers `env: null` when the stored variables could not be read. */
const unknown = value => value === null || value === undefined;

/**
 * The fields whose value differs between two sets of values, in the order of `fields` (default:
 * every field of `after`). A field one side does not have is not compared.
 *
 * Variables that could not be read never count as changed, whatever the form holds meanwhile (an
 * empty editor is not "no variables"): the server reads `env: ""` as "delete them all", so a
 * save that does not know the variables must not carry them (section 3.3: the editor is
 * read-only and nothing is sent). The guard is here because the drawer and the save bar both
 * decide through this function.
 */
export const changedFields = (before, after, fields = null) => {
    const prev = isObject(before) ? before : {};
    const next = isObject(after) ? after : {};
    return (Array.isArray(fields) ? fields : Object.keys(next)).filter(field => {
        if (!Object.prototype.hasOwnProperty.call(prev, field) || !Object.prototype.hasOwnProperty.call(next, field)) {
            return false;
        }
        if (field === 'env' && (unknown(prev.env) || unknown(next.env))) {
            return false;
        }
        return comparable(field, prev[field]) !== comparable(field, next[field]);
    });
};

/**
 * The value of a field as api/app/save takes it; `undefined` for a value that must not be sent
 * (variables that could not be read: saveRequests() leaves the field out).
 */
export const apiValue = (field, value) => {
    if (field === 'env' && unknown(value)) {
        return undefined;
    }
    if (BOOLEANS.indexOf(field) !== -1) {
        return Boolean(value);
    }
    if (INTEGERS.indexOf(field) !== -1) {
        const raw = integerText(field, value);
        return /^\d+$/.test(raw) ? parseInt(raw, 10) : raw;
    }
    if (field === 'staticPaths') {
        return pathList(value);
    }
    if (field === 'workers') {
        return workersBody(Array.isArray(value) ? value : []);
    }
    if (['appRoot', 'mountPath', 'healthPath', 'documentRoot'].indexOf(field) !== -1) {
        return text(value).trim();
    }
    return value === null || value === undefined ? '' : value;
};
