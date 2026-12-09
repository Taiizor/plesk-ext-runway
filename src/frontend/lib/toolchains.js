// Copyright 2026 Taiizor. Licensed under the MIT License.

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const RE_PACKAGE = /^[a-z0-9][a-z0-9+.-]{0,127}$/;
const DEPENDENCY_ACTIONS = { build_deps: 'build-deps', isolation_deps: 'isolation-deps' };

/**
 * A failed dependency job that needs newer versions of installed system packages (helper code
 * dependency_upgrade_required): {action, upgrades: [{name, from, to}], names} for the approval
 * and retry, or null.
 */
export const dependencyUpgradeRequest = job => {
    if (!isObject(job) || job.state !== 'failed' || job.code !== 'dependency_upgrade_required' || !Array.isArray(job.upgrades)) {
        return null;
    }
    const action = DEPENDENCY_ACTIONS[job.title_key];
    const upgrades = job.upgrades.filter(item => isObject(item) && typeof item.name === 'string' && RE_PACKAGE.test(item.name));
    if (!action || !upgrades.length) {
        return null;
    }
    return { action, upgrades, names: upgrades.map(item => item.name) };
};

/**
 * The domains that use any installed version of a runtime, for the cards of the Toolchains page.
 * api/toolchains reports the usage per version id in `inUse` ({"1.27.4": ["example.com"]}); an
 * installed entry may also carry its own `domains` list.
 */
export const runtimeDomains = entry => {
    const domains = new Set();
    const add = list => (Array.isArray(list) ? list : []).forEach(d => {
        const name = isObject(d) ? d.name : d;
        if (typeof name === 'string' && name !== '') {
            domains.add(name);
        }
    });
    if (isObject(entry)) {
        if (isObject(entry.inUse)) {
            Object.keys(entry.inUse).forEach(version => add(entry.inUse[version]));
        }
        (Array.isArray(entry.installed) ? entry.installed : []).forEach(item => add(isObject(item) ? item.domains : null));
    }
    return domains;
};
