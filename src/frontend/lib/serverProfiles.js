// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The resource profiles of the Server page's limits card (docs/UI-REDESIGN.md section 3.5): the
 * values one click fills in, which profile the server's limits equal and what choosing one
 * changes. Part of lib/serverCards.js, which exports it with the registry and its rules.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The resource profiles of the limits card: the values one click fills in. */
export const RESOURCE_PROFILES = {
    vps: { memoryMb: 256, cpuPercent: 50, tasks: 128, buildTimeout: 1800, buildMemoryMb: 1024, buildCpuPercent: 50, buildTasks: 1024 },
    standard: { memoryMb: 512, cpuPercent: 100, tasks: 512, buildTimeout: 3600, buildMemoryMb: 2048, buildCpuPercent: 100, buildTasks: 2048 },
    high: { memoryMb: 2048, cpuPercent: 400, tasks: 2048, buildTimeout: 7200, buildMemoryMb: 4096, buildCpuPercent: 200, buildTasks: 4096 },
};
export const PROFILE_FIELDS = ['memoryMb', 'cpuPercent', 'tasks', 'buildTimeout', 'buildMemoryMb', 'buildCpuPercent', 'buildTasks'];
/** The limits of a server nobody configured (Modules_Runway_Settings::$defaults; a test compares them). */
export const FACTORY_LIMITS = { memoryMb: 0, cpuPercent: 0, tasks: 0, buildTimeout: 3600, buildMemoryMb: 0, buildCpuPercent: 0, buildTasks: 4096 };

/** The values of a resource profile, or null. */
export const resourceProfile = id => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(RESOURCE_PROFILES, id) ? RESOURCE_PROFILES[id] : null);

/** Whether the server's limits equal a set of values (a profile, the factory limits). */
export const sameLimits = (settings, values) => PROFILE_FIELDS.every(key => Number(settings[key]) === values[key]);

/** The profile the server's limits equal ("vps", "standard", "high"), or "custom". */
export const matchingProfile = settings => {
    const current = isObject(settings) ? settings : {};
    return Object.keys(RESOURCE_PROFILES).filter(id => sameLimits(current, RESOURCE_PROFILES[id]))[0] || 'custom';
};

/** What choosing a profile changes: [{field, from, to}] ("These values change:" before applying). */
export const profileChanges = (settings, id) => {
    const profile = resourceProfile(id);
    const current = isObject(settings) ? settings : {};
    return profile ? PROFILE_FIELDS.filter(key => Number(current[key]) !== profile[key]).map(key => ({ field: key, from: current[key], to: profile[key] })) : [];
};
