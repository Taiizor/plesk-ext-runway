// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Additional processes of an application (config field "workers" of api/app and api/app/save,
 * docs/DESIGN.md section 6): a new row and the save body of the Processes card, the client checks of
 * its rows, and the rows of the processes table.
 */

/** At most this many processes (App::MAX_WORKERS, the helper's PROCESS_MAX). */
export const MAX_WORKERS = 5;
/** A lowercase letter, then lowercase letters, digits and hyphens (at most 30 characters). */
export const RE_WORKER_NAME = /^[a-z][a-z0-9-]{0,29}$/;
/** The longest name RE_WORKER_NAME accepts (the placeholder of the server's message). */
export const MAX_WORKER_NAME = 30;
/** The name of the application's own process (App::WEB_PROCESS): no additional process may take it. */
export const WEB_PROCESS = 'web';
/** At most this many bytes in a command, as the server counts them (App::MAX_START_CMD). */
export const MAX_WORKER_COMMAND = 1000;

/** A new, enabled process of the form. */
export const newWorker = () => ({ name: '', command: '', enabled: true });

/** The form values as the "workers" of api/app/save: names and commands trimmed. */
export const workersBody = workers => (Array.isArray(workers) ? workers : []).map(item => ({
    name: String(item.name || '').trim(),
    command: String(item.command || '').trim(),
    enabled: Boolean(item.enabled),
}));

const text = value => (value === null || value === undefined ? '' : String(value));
const byteLength = value => new TextEncoder().encode(value).length;
/** A control character (U+0000 to U+001F, U+007F): the server's pattern [\x00-\x1f\x7f]. */
const hasControl = value => Array.from(value).some(char => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f);

/**
 * The client checks of the processes, with the rules of the server (App::validateWorkers()), keyed
 * by the field names of the form: {"workers[<index>][name]": {id, params}, ...}, and "workers" for
 * the list itself. ids: "name" ({max}: not a lowercase letter followed by lowercase letters, digits
 * and hyphens), "nameReserved" ({name}: the application's own process), "nameTaken" (a name an
 * earlier row has), "command" ({max}: empty, longer than `max` bytes, or with a line break or
 * another control character), "count" ({max}: more processes than the server keeps). Names and
 * commands are trimmed first, as the server does. The server stays the authority; these only spare
 * a round trip and say what is wrong next to the field.
 */
export const validateWorkers = workers => {
    const errors = {};
    const list = Array.isArray(workers) ? workers : [];
    if (list.length > MAX_WORKERS) {
        errors.workers = { id: 'count', params: { max: MAX_WORKERS } };
    }
    const seen = {};
    list.forEach((item, index) => {
        const row = item && typeof item === 'object' ? item : {};
        const name = text(row.name).trim();
        const field = `workers[${index}]`;
        if (!RE_WORKER_NAME.test(name)) {
            errors[`${field}[name]`] = { id: 'name', params: { max: MAX_WORKER_NAME } };
        } else if (name === WEB_PROCESS) {
            errors[`${field}[name]`] = { id: 'nameReserved', params: { name: WEB_PROCESS } };
        } else if (Object.prototype.hasOwnProperty.call(seen, name)) {
            errors[`${field}[name]`] = { id: 'nameTaken', params: {} };
        }
        seen[name] = true;
        const command = text(row.command).trim();
        if (command === '' || byteLength(command) > MAX_WORKER_COMMAND || hasControl(command)) {
            errors[`${field}[command]`] = { id: 'command', params: { max: MAX_WORKER_COMMAND } };
        }
    });
    return errors;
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

/** The state of a unit as the processes table shows it (systemd's active state; a process that is turned off: "disabled"). */
const UNIT_STATE = { active: 'running', reloading: 'running', activating: 'starting', deactivating: 'stopping', failed: 'failed', inactive: 'stopped' };
const unitState = activeState => UNIT_STATE[activeState] || 'stopped';
const memoryOf = info => (typeof info.memory_used_bytes === 'number' ? info.memory_used_bytes
    : (typeof info.memory_bytes === 'number' ? info.memory_bytes : null));
const pidOf = value => (Number.isInteger(value) && value > 0 ? value : null);
const unitOf = value => (typeof value === 'string' && value !== '' ? value : null);
const RUNNING_SLOT = ['active', 'activating', 'deactivating', 'reloading'];

/**
 * The rows of the processes table of the console (docs/UI-REDESIGN.md section 6.2): the
 * application's own process first, one row per zero-downtime instance that runs (both during a
 * switch; the one that serves the traffic is marked, and is listed even while it is down), then
 * the additional processes in their order. Each row: {key, process (WEB_PROCESS or the name, the
 * `process` of the logs), main, slot (null without zero-downtime instances, "" for the classic
 * unit, "a" or "b"), serving, enabled, state ("running", "starting", "stopping", "failed",
 * "stopped" or "disabled"), memory (bytes or null), restarts (a count, or null where the status
 * has none: an instance that does not serve), pid (null when none), unit (the systemd unit's
 * name, null when unknown)}. A status without the application's process (an application that
 * is not set up) has no rows.
 */
export const processTable = status => {
    if (!status || typeof status !== 'object') {
        return [];
    }
    const service = status.service && typeof status.service === 'object' ? status.service : null;
    const slots = status.slots && typeof status.slots === 'object' && !Array.isArray(status.slots) ? status.slots : null;
    const restarts = service && Number.isInteger(service.restarts) ? service.restarts : 0;
    const rows = [];
    const slotKeys = slots ? Object.keys(slots).filter(slot => slots[slot] && typeof slots[slot] === 'object'
        && (slots[slot].live || RUNNING_SLOT.indexOf(slots[slot].active_state) !== -1)) : [];
    if (slotKeys.length) {
        slotKeys.forEach(slot => {
            const info = slots[slot];
            rows.push({
                key: `web-${slot || 'classic'}`,
                process: WEB_PROCESS,
                main: true,
                slot,
                serving: Boolean(info.live),
                enabled: true,
                state: unitState(info.active_state),
                memory: memoryOf(info),
                restarts: info.live ? restarts : null,
                pid: pidOf(info.main_pid),
                unit: unitOf(info.unit),
            });
        });
    } else if (service && service.active_state) {
        rows.push({
            key: 'web',
            process: WEB_PROCESS,
            main: true,
            slot: null,
            serving: false,
            enabled: true,
            state: unitState(service.active_state),
            memory: memoryOf(service),
            restarts,
            pid: pidOf(service.main_pid),
            unit: unitOf(service.unit),
        });
    }
    processRows(status).forEach(row => {
        const raw = status.processes.filter(item => item && typeof item === 'object' && item.name === row.name)[0] || {};
        rows.push({
            key: `process-${row.name}`,
            process: row.name,
            main: false,
            slot: null,
            serving: false,
            enabled: row.enabled,
            state: row.enabled ? unitState(row.activeState) : 'disabled',
            memory: row.running ? row.memory : null,
            restarts: row.restarts,
            pid: row.running ? row.pid : null,
            unit: unitOf(raw.unit),
        });
    });
    return rows;
};
