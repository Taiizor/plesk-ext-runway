// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Additional processes of an application (config field "workers" of api/app and api/app/save,
 * docs/DESIGN.md section 6): conversion between the stored list and the values of the settings
 * form, field errors, and the rows of the status card.
 */

/** At most this many processes (App::MAX_WORKERS, the helper's PROCESS_MAX). */
export const MAX_WORKERS = 5;
/** A lowercase letter, then lowercase letters, digits and hyphens (at most 30 characters). */
export const RE_WORKER_NAME = /^[a-z][a-z0-9-]{0,29}$/;

const RE_FIELD = /^workers\[(\d+)\]\[(\w+)\]$/;

/** The stored processes (api/app config.workers) as values of the form. */
export const workerValues = workers => (Array.isArray(workers) ? workers : [])
    .filter(item => item && typeof item === 'object')
    .map(item => ({
        name: String(item.name || ''),
        command: String(item.command || ''),
        enabled: item.enabled !== false,
    }));

/** A new, enabled process of the form. */
export const newWorker = () => ({ name: '', command: '', enabled: true });

/** The form values as the "workers" of api/app/save: names and commands trimmed. */
export const workersBody = workers => (Array.isArray(workers) ? workers : []).map(item => ({
    name: String(item.name || '').trim(),
    command: String(item.command || '').trim(),
    enabled: Boolean(item.enabled),
}));

/** True for a field name of the process list ("workers[<index>][<field>]"). */
export const isWorkerField = name => RE_FIELD.test(String(name));

/** The processes after a change of the form field "workers[<index>][<field>]" (unchanged otherwise). */
export const changeWorkerField = (workers, name, value) => {
    const match = RE_FIELD.exec(String(name));
    if (!match || !Array.isArray(workers)) {
        return workers;
    }
    const index = Number(match[1]);
    const field = match[2];
    return workers.map((item, position) => (position === index ? { ...item, [field]: value } : item));
};

/**
 * Field errors of api/app/save for the processes ({"workers[0][name]": ["..."]}) in the nested shape
 * the ui-library Form reads ({workers: {0: {name: {e0: "..."}}}}); the errors of the list itself
 * ("workers": count, invalid value, configuration too long) in `list`.
 */
export const workerErrors = fieldErrors => {
    const form = {};
    const list = [];
    Object.keys(fieldErrors || {}).forEach(key => {
        const messages = [].concat(fieldErrors[key]).map(String);
        if (key === 'workers') {
            list.push(...messages);
            return;
        }
        const match = RE_FIELD.exec(key);
        if (!match) {
            return;
        }
        form.workers = form.workers || {};
        form.workers[match[1]] = form.workers[match[1]] || {};
        form.workers[match[1]][match[2]] = {};
        messages.forEach((message, position) => {
            form.workers[match[1]][match[2]][`e${position}`] = message;
        });
    });
    return { form, list };
};

/**
 * The processes of app-status for the status card: [{name, enabled, running, activeState, subState,
 * pid, memory, restarts}] (memory: the process's own memory, else MemoryCurrent; null when unknown).
 */
export const processRows = status => {
    const list = status && Array.isArray(status.processes) ? status.processes : [];
    return list.filter(item => item && typeof item === 'object' && typeof item.name === 'string').map(item => {
        const memory = typeof item.memory_used_bytes === 'number' ? item.memory_used_bytes
            : (typeof item.memory_bytes === 'number' ? item.memory_bytes : null);
        return {
            name: item.name,
            enabled: item.enabled !== false,
            running: item.active_state === 'active',
            activeState: item.active_state || '',
            subState: item.sub_state || '',
            pid: Number.isInteger(item.pid) && item.pid > 0 ? item.pid : null,
            memory,
            restarts: Number.isInteger(item.restarts) ? item.restarts : 0,
        };
    });
};
