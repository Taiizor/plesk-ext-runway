// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Scheduled tasks of an application (api/app/schedules, docs/DESIGN.md section 6): conversion
 * between the helper's tasks and the values of the panel's form, the schedule builder and the rows
 * of the list of the redesign (docs/UI-REDESIGN.md sections 3.3 and 6.2), and the summary of a run
 * record. Pure functions.
 */

export const CUSTOM = 'custom';
export const MAX_SCHEDULES = 10;
export const TIMEOUT_DEFAULT = 600;
/** Reasons of a skipped run (helper SCHEDULE_SKIP_REASONS). */
export const SKIP_REASONS = ['disabled', 'suspended', 'stopped', 'deployment'];

const RE_FIELD = /^tasks\[(\d+)\]\[(\w+)\]$/;

/*
 * The schedule builder (docs/UI-REDESIGN.md sections 6.2 and 8.7): a frequency (at an interval of N
 * minutes, hourly, daily, weekly, or a custom expression) and its parts, turned into the systemd
 * calendar expression that the helper stores, and an expression read back into the builder's
 * choice. The expressions of the four old presets come out as they were ("*:0/5", "hourly",
 * "daily", "weekly"), so a task saved by the old form opens unchanged. An expression the builder
 * cannot read is "custom": it is shown and edited as it is.
 */

export const FREQUENCIES = ['interval', 'hourly', 'daily', 'weekly', CUSTOM];
/** The minutes of "At an interval": the divisors of an hour, so that "*:0/N" really runs every N minutes. */
export const INTERVAL_MINUTES = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30];
/** The weekdays as systemd writes them, Monday first (ISO 8601). */
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/** What a builder starts with where the expression says nothing: every 5 minutes, at minute 0, at 03:00, on Monday. */
export const BUILDER_DEFAULTS = { minutes: 5, minute: 0, hour: 3, at: 0, day: 'Mon' };

const RE_DATE_ANY = /^\*-\*-\*$/;
const RE_CLOCK = /^(\d{1,2}):(\d{2})(?::00)?$/;
const RE_HOURLY = /^\*:(\d{1,2})(?::00)?$/;
const RE_INTERVAL = /^\*:0{0,2}\/(\d{1,2})(?::00)?$/;
const RE_EVERY_MINUTE = /^\*:\*(?::00)?$/;

const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const weekday = word => {
    const lower = String(word || '').toLowerCase();
    const index = WEEKDAY_NAMES.findIndex(name => name === lower || name.slice(0, 3) === lower);
    return index === -1 ? null : WEEKDAYS[index];
};

/** The time part of an expression (after an optional "*-*-*"): {kind, ...} or null. */
const timePart = part => {
    if (RE_EVERY_MINUTE.test(part)) {
        return { kind: 'interval', minutes: 1 };
    }
    let match = RE_INTERVAL.exec(part);
    if (match) {
        // Only a divisor of an hour repeats evenly: "*:0/45" runs at :00 and :45, not every 45 minutes.
        const minutes = Number(match[1]);
        return INTERVAL_MINUTES.indexOf(minutes) !== -1 ? { kind: 'interval', minutes } : null;
    }
    match = RE_HOURLY.exec(part);
    if (match) {
        const minute = Number(match[1]);
        return inRange(minute, 0, 59) ? { kind: 'hourly', minute } : null;
    }
    match = RE_CLOCK.exec(part);
    if (match) {
        const hour = Number(match[1]);
        const at = Number(match[2]);
        return inRange(hour, 0, 23) && inRange(at, 0, 59) ? { kind: 'clock', hour, at } : null;
    }
    return null;
};

/**
 * The builder's reading of an expression: {frequency, minutes, minute, hour, at, day, expression}.
 * `minutes`: the interval; `minute`: the minute of the hour of "hourly"; `hour` and `at`: the time
 * of "daily" and "weekly" (server time); `day`: the weekday of "weekly". The parts the expression
 * does not set keep BUILDER_DEFAULTS. Whitespace is collapsed as the helper does. "*:0/N" is "At
 * an interval" only for a divisor of an hour (INTERVAL_MINUTES); another N is custom, since systemd
 * starts again at every full hour ("*:0/45": at :00 and :45).
 */
export const parseSchedule = value => {
    const expression = String(value === null || value === undefined ? '' : value).trim().split(/\s+/).filter(Boolean).join(' ');
    const result = { ...BUILDER_DEFAULTS, frequency: CUSTOM, expression };
    const lower = expression.toLowerCase();
    if (lower === 'minutely') {
        return { ...result, frequency: 'interval', minutes: 1 };
    }
    if (lower === 'hourly') {
        return { ...result, frequency: 'hourly', minute: 0 };
    }
    if (lower === 'daily') {
        return { ...result, frequency: 'daily', hour: 0, at: 0 };
    }
    if (lower === 'weekly') {
        return { ...result, frequency: 'weekly', day: 'Mon', hour: 0, at: 0 };
    }
    let words = expression.split(' ');
    let day = null;
    if (words.length > 1 && weekday(words[0])) {
        day = weekday(words[0]);
        words = words.slice(1);
    }
    if (words.length === 2 && RE_DATE_ANY.test(words[0])) {
        words = words.slice(1);
    }
    if (words.length !== 1) {
        return result;
    }
    const time = timePart(words[0]);
    if (!time) {
        return result;
    }
    if (day) {
        return time.kind === 'clock' ? { ...result, frequency: 'weekly', day, hour: time.hour, at: time.at } : result;
    }
    if (time.kind === 'interval') {
        return { ...result, frequency: 'interval', minutes: time.minutes };
    }
    if (time.kind === 'hourly') {
        return { ...result, frequency: 'hourly', minute: time.minute };
    }
    return { ...result, frequency: 'daily', hour: time.hour, at: time.at };
};

const two = number => String(number).padStart(2, '0');

/**
 * The expression of a builder's choice ({frequency, minutes, minute, hour, at, day, expression}):
 * "*:0/N" at an interval, "hourly" or "*:MM", "daily" or "*-*-* HH:MM", "weekly" or
 * "Day *-*-* HH:MM", and the typed `expression` for "custom". A part that is out of range (an
 * interval that does not divide an hour among them) takes its default.
 */
export const buildSchedule = choice => {
    const c = choice && typeof choice === 'object' ? choice : {};
    const minutes = INTERVAL_MINUTES.indexOf(Number(c.minutes)) !== -1 ? Number(c.minutes) : BUILDER_DEFAULTS.minutes;
    const minute = inRange(Number(c.minute), 0, 59) ? Number(c.minute) : BUILDER_DEFAULTS.minute;
    const hour = inRange(Number(c.hour), 0, 23) ? Number(c.hour) : BUILDER_DEFAULTS.hour;
    const at = inRange(Number(c.at), 0, 59) ? Number(c.at) : BUILDER_DEFAULTS.at;
    const day = WEEKDAYS.indexOf(c.day) === -1 ? BUILDER_DEFAULTS.day : c.day;
    switch (c.frequency) {
        case 'interval':
            return `*:0/${minutes}`;
        case 'hourly':
            return minute === 0 ? 'hourly' : `*:${two(minute)}`;
        case 'daily':
            return hour === 0 && at === 0 ? 'daily' : `*-*-* ${two(hour)}:${two(at)}`;
        case 'weekly':
            return day === 'Mon' && hour === 0 && at === 0 ? 'weekly' : `${day} *-*-* ${two(hour)}:${two(at)}`;
        default:
            return String(c.expression === null || c.expression === undefined ? '' : c.expression).trim();
    }
};

/**
 * The builder after one of its parts changed: `changes` holds the new parts (a frequency, the
 * minutes, the time ...). Choosing another frequency keeps the parts both have (the time from
 * daily to weekly); choosing "custom" keeps the current expression for editing. Returns the
 * choice with its new `expression`.
 */
export const changeSchedule = (choice, changes) => {
    const before = choice && typeof choice === 'object' ? choice : parseSchedule('');
    const next = { ...before, ...(changes || {}) };
    if (next.frequency === CUSTOM) {
        const typed = changes && Object.prototype.hasOwnProperty.call(changes, 'expression');
        return { ...next, expression: typed ? String(changes.expression) : buildSchedule(before) };
    }
    return { ...next, expression: buildSchedule(next) };
};

/*
 * The rows of the list of scheduled tasks (app/views/ScheduleList.js): the stored tasks as rows
 * of a form, with what the list needs besides (the builder's frequency, whether the row is new or
 * marked for removal). One save sends the whole list (`scheduleList()`), without the rows that are
 * marked; a task that is sent again without its id would get a new one, so the ids of the rows stay.
 */

let rowCount = 0;

/** The stored tasks of api/app/schedules as rows: {key, id, name, command, schedule, timeout, enabled, frequency, removed}. */
export const scheduleRows = tasks => (Array.isArray(tasks) ? tasks : []).map((task, index) => ({
    key: Number.isInteger(task && task.id) ? `task-${task.id}` : `stored-${index}`,
    id: Number.isInteger(task && task.id) ? task.id : null,
    name: String((task && task.name) || ''),
    command: String((task && task.command) || ''),
    schedule: String((task && task.schedule) || ''),
    timeout: String(task && Number.isInteger(task.timeout) ? task.timeout : TIMEOUT_DEFAULT),
    enabled: !task || task.enabled !== false,
    frequency: parseSchedule(task && task.schedule).frequency,
    removed: false,
}));

/** A new row: daily at 03:00 server time, enabled, the default timeout; `added` until it is saved. */
export const newScheduleRow = () => {
    rowCount += 1;
    return {
        key: `new-${rowCount}`, id: null, name: '', command: '', schedule: '*-*-* 03:00', timeout: String(TIMEOUT_DEFAULT), enabled: true,
        frequency: 'daily', removed: false, added: true,
    };
};

const timeoutValue = value => {
    const raw = String(value === undefined || value === null ? '' : value).trim();
    return /^\d+$/.test(raw) ? Number(raw) : raw;
};

/**
 * The `schedules` of {action: "save"} for rows (or for the stored tasks as the API gives them):
 * the rows that are not marked for removal, each with its id when it has one, the fields trimmed
 * and the expression's whitespace collapsed, as the server reads them.
 */
export const scheduleList = rows => (Array.isArray(rows) ? rows : []).filter(row => row && !row.removed).map(row => {
    const body = {
        name: String(row.name || '').trim(),
        command: String(row.command || '').trim(),
        schedule: String(row.schedule || '').trim().split(/\s+/).filter(Boolean).join(' '),
        timeout: timeoutValue(row.timeout),
        enabled: row.enabled !== false,
    };
    if (Number.isInteger(row.id)) {
        body.id = row.id;
    }
    return body;
});

/** The stored tasks that rows mark for removal (their run record and output go with the save). */
export const removedTasks = rows => (Array.isArray(rows) ? rows : []).filter(row => row && row.removed && Number.isInteger(row.id));

/**
 * Field errors of a save (keyed "tasks[<index>][<field>]" by the index of the list that was sent,
 * "tasks" for the list itself) under the names of the rows that were sent ("schedules[<row>][<field>]",
 * "schedules"): rows marked for removal were not sent, so the indexes differ after one of them.
 * The error of an expression stays under "schedule". Unknown keys are kept as they are.
 */
export const scheduleErrorPaths = (fieldErrors, rows) => {
    const sent = [];
    (Array.isArray(rows) ? rows : []).forEach((row, index) => {
        if (row && !row.removed) {
            sent.push(index);
        }
    });
    const result = {};
    Object.keys(fieldErrors || {}).forEach(key => {
        const match = RE_FIELD.exec(key);
        if (match && sent[Number(match[1])] !== undefined) {
            result[`schedules[${sent[Number(match[1])]}][${match[2]}]`] = fieldErrors[key];
        } else if (key === 'tasks') {
            result.schedules = fieldErrors[key];
        } else {
            result[key] = fieldErrors[key];
        }
    });
    return result;
};

/** The limits of a task's fields (Modules_Runway_Schedules and the helper). */
export const TASK_LIMITS = { name: 60, command: 1000, timeoutMin: 10, timeoutMax: 21600 };

/**
 * The client checks of the rows (what the server refuses, said under the field before a request):
 * {"schedules[<row>][<field>]": {id, params}}. A row marked for removal is not checked.
 */
export const scheduleChecks = rows => {
    const errors = {};
    (Array.isArray(rows) ? rows : []).forEach((row, index) => {
        if (!row || row.removed) {
            return;
        }
        const at = field => `schedules[${index}][${field}]`;
        const name = String(row.name || '').trim();
        if (!name || name.length > TASK_LIMITS.name) {
            errors[at('name')] = { id: 'taskName', params: { max: TASK_LIMITS.name } };
        }
        const command = String(row.command || '').trim();
        if (!command || command.length > TASK_LIMITS.command || /[\r\n]/.test(command)) {
            errors[at('command')] = { id: 'taskCommand', params: { max: TASK_LIMITS.command } };
        }
        const timeout = timeoutValue(row.timeout);
        if (timeout !== '' && !(Number.isInteger(timeout) && timeout >= TASK_LIMITS.timeoutMin && timeout <= TASK_LIMITS.timeoutMax)) {
            errors[at('timeout')] = { id: 'range', params: { min: TASK_LIMITS.timeoutMin, max: TASK_LIMITS.timeoutMax } };
        }
        if (!String(row.schedule || '').trim()) {
            errors[at('schedule')] = { id: 'taskSchedule', params: {} };
        }
    });
    return errors;
};

/**
 * {intent, key, params} of the last run record of a task (null before its first run): the
 * locale key below Schedules. and its parameters.
 */
export const runSummary = run => {
    if (!run || typeof run !== 'object') {
        return null;
    }
    const duration = String(typeof run.duration_seconds === 'number' ? run.duration_seconds : 0);
    if (run.skipped) {
        return {
            intent: 'warning', key: 'skipped', params: {},
            reason: SKIP_REASONS.includes(run.skipped) ? `skip.${run.skipped}` : null,
        };
    }
    if (run.error) {
        return { intent: 'danger', key: 'startFailed', params: {}, message: String(run.error) };
    }
    if (run.timed_out) {
        return { intent: 'danger', key: 'timedOut', params: { duration } };
    }
    return {
        intent: run.ok ? 'success' : 'danger',
        key: 'exitCode',
        params: { code: String(run.exit_code === null || run.exit_code === undefined ? '?' : run.exit_code), duration },
    };
};
