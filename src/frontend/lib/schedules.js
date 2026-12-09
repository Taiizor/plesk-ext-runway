// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Scheduled tasks of an application (api/app/schedules, docs/DESIGN.md section 6): conversion
 * between the helper's tasks and the values of the panel's form, and the summary of a run record.
 */

/** Calendar presets of the schedule select (systemd OnCalendar expressions) and their locale keys. */
export const SCHEDULE_PRESETS = [
    { value: '*:0/5', key: 'every5' },
    { value: 'hourly', key: 'hourly' },
    { value: 'daily', key: 'daily' },
    { value: 'weekly', key: 'weekly' },
];
export const CUSTOM = 'custom';
export const MAX_SCHEDULES = 10;
export const TIMEOUT_DEFAULT = 600;
/** Reasons of a skipped run (helper SCHEDULE_SKIP_REASONS). */
export const SKIP_REASONS = ['disabled', 'suspended', 'stopped', 'deployment'];

const RE_FIELD = /^tasks\[(\d+)\]\[(\w+)\]$/;

/** The preset a stored expression belongs to, or CUSTOM. */
export const presetOf = schedule => (SCHEDULE_PRESETS.some(preset => preset.value === schedule) ? schedule : CUSTOM);

/** Stored tasks (helper) as editable values of the form ({tasks: [...]}). */
export const scheduleValues = schedules => ({
    tasks: (Array.isArray(schedules) ? schedules : []).map(task => ({
        id: Number.isInteger(task.id) ? task.id : null,
        name: String(task.name || ''),
        command: String(task.command || ''),
        preset: presetOf(task.schedule),
        schedule: String(task.schedule || ''),
        timeout: String(Number.isInteger(task.timeout) ? task.timeout : TIMEOUT_DEFAULT),
        enabled: task.enabled !== false,
    })),
});

/** A new task of the form: every 5 minutes, enabled, default timeout. */
export const newTask = () => ({
    id: null, name: '', command: '', preset: SCHEDULE_PRESETS[0].value, schedule: SCHEDULE_PRESETS[0].value,
    timeout: String(TIMEOUT_DEFAULT), enabled: true,
});

/** The form values as the `schedules` of {action: "save"}; a new task has no id. */
export const schedulesBody = values => ((values && values.tasks) || []).map(task => {
    const timeout = String(task.timeout === undefined || task.timeout === null ? '' : task.timeout).trim();
    const body = {
        name: String(task.name || '').trim(),
        command: String(task.command || '').trim(),
        schedule: task.preset === CUSTOM ? String(task.schedule || '').trim() : task.preset,
        timeout: /^\d+$/.test(timeout) ? Number(timeout) : timeout,
        enabled: Boolean(task.enabled),
    };
    if (Number.isInteger(task.id)) {
        body.id = task.id;
    }
    return body;
});

/**
 * The values after a change of the form field "tasks[<index>][<field>]"; choosing a preset also
 * sets the expression, choosing CUSTOM keeps it for editing.
 */
export const changeTaskField = (values, name, value) => {
    const match = RE_FIELD.exec(String(name));
    if (!match || !values || !Array.isArray(values.tasks)) {
        return values;
    }
    const index = Number(match[1]);
    const field = match[2];
    return {
        ...values,
        tasks: values.tasks.map((task, position) => {
            if (position !== index) {
                return task;
            }
            const next = { ...task, [field]: value };
            if (field === 'preset' && value !== CUSTOM) {
                next.schedule = value;
            }
            return next;
        }),
    };
};

/**
 * Field errors of the API ({"tasks[0][schedule]": ["..."]}) in the nested shape the ui-library
 * Form reads ({tasks: {0: {schedule: {e0: "..."}}}}); the expression error of a task that uses a
 * preset shows on its select. Errors of no task field are returned in `other`.
 */
export const scheduleErrors = (fieldErrors, values) => {
    const form = {};
    const other = [];
    Object.keys(fieldErrors || {}).forEach(key => {
        const messages = [].concat(fieldErrors[key]).map(String);
        const match = RE_FIELD.exec(key);
        if (!match) {
            other.push(...messages);
            return;
        }
        const index = match[1];
        const task = values && Array.isArray(values.tasks) ? values.tasks[Number(index)] : null;
        const field = match[2] === 'schedule' && task && task.preset !== CUSTOM ? 'preset' : match[2];
        form.tasks = form.tasks || {};
        form.tasks[index] = form.tasks[index] || {};
        form.tasks[index][field] = {};
        messages.forEach((message, position) => {
            form.tasks[index][field][`e${position}`] = message;
        });
    });
    return { form, other };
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
