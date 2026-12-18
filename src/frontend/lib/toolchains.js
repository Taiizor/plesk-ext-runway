// Copyright 2026 Taiizor. Licensed under the MIT License.

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const RE_PACKAGE = /^[a-z0-9][a-z0-9+.-]{0,127}$/;
const DEPENDENCY_ACTIONS = { build_deps: 'build-deps', isolation_deps: 'isolation-deps' };
const KINDS = ['managed', 'detected', 'none'];

/**
 * Channels: toolchains that follow a moving release and are updated in place (Rust stable, beta
 * and nightly, Bun latest); the helper may also flag an entry with `channel: true`.
 */
const CHANNEL = /^(stable|beta|nightly(-\d{4}-\d{2}-\d{2})?|latest|canary|lts|current)$/;
/**
 * Pre-releases: a word of a pre-release between separators or at the ends of the id (Go
 * "1.26rc1", ".NET "10.0.100-rc.2", "beta", "nightly-2026-12-01"), or the short Python form
 * "3.15.0a1".
 */
const PRERELEASE = /(?:^|[^a-z])(?:alpha|beta|rc|preview|pre|dev|nightly|canary|snapshot|ea)(?:[^a-z]|$)|\d(?:a|b|rc)\d+$/i;

/** The value of the version select's last option, "Other version or channel" (never a version id: no runtime's rule allows "?"). */
export const OTHER_VERSION = '?other';

const idOf = item => (isObject(item) ? item.id : item);
const text = value => (value === null || value === undefined ? '' : String(value));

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
 * The domains that use any installed version of a runtime. api/toolchains reports the usage per
 * configured toolchain id in `inUse` ({"1.27.4": ["example.com"]}); an installed entry may also
 * carry its own `domains` list.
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

/** Whether a toolchain (an entry {id, channel} or an id) is a channel that is updated in place. */
export const isChannel = item => (isObject(item) && item.channel === true) || CHANNEL.test(text(idOf(item)));

/** Whether a toolchain (an entry {id, prerelease} or an id) is a pre-release: beta, nightly, a release candidate, a preview. */
export const isPrerelease = item => (isObject(item) && item.prerelease === true) || PRERELEASE.test(text(idOf(item)));

/**
 * The version the install drawer preselects (docs/UI-REDESIGN.md section 3.6): the first stable
 * version of the helper's list, which is newest first. Channels and pre-releases are never
 * preselected; null when the list has no stable version (then nothing is chosen for the user).
 */
export const defaultVersion = available => {
    const list = Array.isArray(available) ? available : [];
    const first = list.find(item => isObject(item) && text(item.id) !== '' && !isChannel(item) && !isPrerelease(item));
    return first ? text(first.id) : null;
};

/**
 * Whether a typed version fits the runtime's rule (`version_re` of the helper's metadata, Python
 * syntax that JavaScript reads the same way). A runtime without a rule takes any text; a rule this
 * browser cannot read takes it too (the helper checks again).
 */
export const validVersion = (meta, version) => {
    const value = text(version).trim();
    if (!value || !isObject(meta) || typeof meta.version_re !== 'string' || meta.version_re === '') {
        return value !== '';
    }
    try {
        return new RegExp(meta.version_re).test(value);
    } catch (_error) {
        return true;
    }
};

/**
 * What "Install" of the drawer sends, and why it cannot: {version, reason, invalid}. `selected`
 * is the select's value (a version id, OTHER_VERSION or nothing), `custom` the typed text.
 * reason: null (Install can be used), "chooseVersion" (nothing chosen or typed), "invalidVersion"
 * (the typed text breaks the runtime's rule; `invalid` marks the field), "installedAlready".
 */
export const installChoice = ({ meta = null, selected = null, custom = '', installed = [] } = {}) => {
    const ids = (Array.isArray(installed) ? installed : []).map(text);
    let version = text(selected);
    if (version === OTHER_VERSION) {
        version = text(custom).trim();
        if (version !== '' && !validVersion(meta, version)) {
            return { version: null, reason: 'invalidVersion', invalid: true };
        }
    }
    if (version === '') {
        return { version: null, reason: 'chooseVersion', invalid: false };
    }
    return { version, reason: ids.indexOf(version) === -1 ? null : 'installedAlready', invalid: false };
};

/** The domains whose application is configured with exactly this toolchain id (the target of "Used by: N"), sorted, once each. */
export const versionUsers = (entry, id) => {
    const inUse = isObject(entry) && isObject(entry.inUse) ? entry.inUse : {};
    const list = Array.isArray(inUse[id]) ? inUse[id] : [];
    return Array.from(new Set(list.filter(name => typeof name === 'string' && name !== ''))).sort();
};

/**
 * The address of the home filtered to the applications of a runtime, or of one of its toolchains
 * (`/overview?runtime=go&toolchain=1.27.4`, docs/UI-REDESIGN.md section 2.2): the link of "Used
 * by: N". The runtime goes with the toolchain, since PHP and Ruby both have a toolchain "system".
 */
export const homeFilter = (runtime, toolchain = null) => {
    const query = new URLSearchParams();
    query.set('runtime', text(runtime));
    if (text(toolchain) !== '') {
        query.set('toolchain', text(toolchain));
    }
    return `/overview?${query.toString()}`;
};

/**
 * One row per runtime of api/context, in its order (docs/UI-REDESIGN.md section 3.6), from the
 * answer of api/toolchains: {key, meta, kind, versions, installedCount, usedBy, channels, canAdd}.
 * A runtime the answer does not know (a runtime the helper added since) has no versions. kind:
 * the metadata's toolchain kind (managed, detected or none). A version: {id, label, path, version,
 * users, removable, updatable}: managed versions can be removed (a detected one belongs to the
 * system or to Plesk), and a channel among them updated. usedBy: the domains that use any of the
 * runtime's toolchains; a runtime without a toolchain has none to count.
 */
export const runtimeRows = (runtimes, toolchains) => {
    const entries = isObject(toolchains) && isObject(toolchains.runtimes) ? toolchains.runtimes : {};
    return (Array.isArray(runtimes) ? runtimes : []).filter(meta => isObject(meta) && typeof meta.key === 'string' && meta.key !== '').map(meta => {
        const entry = isObject(entries[meta.key]) ? entries[meta.key] : {};
        let kind = 'none';
        if (KINDS.indexOf(meta.toolchain) !== -1) {
            kind = meta.toolchain;
        } else if (KINDS.indexOf(entry.toolchainKind) !== -1) {
            kind = entry.toolchainKind;
        }
        const installed = (Array.isArray(entry.installed) ? entry.installed : []).filter(item => isObject(item) && text(item.id) !== '');
        const versions = kind === 'none' ? [] : installed.map(item => {
            const id = text(item.id);
            const removable = item.kind ? item.kind === 'managed' : kind === 'managed';
            return {
                id,
                label: text(item.label) || id,
                path: text(item.path),
                version: text(item.version) !== id ? text(item.version) : '',
                users: versionUsers(entry, id),
                removable,
                updatable: removable && isChannel(item),
            };
        });
        return {
            key: meta.key,
            meta,
            kind,
            versions,
            installedCount: versions.length,
            usedBy: kind === 'none' ? 0 : runtimeDomains(entry).size,
            channels: versions.filter(version => version.updatable),
            canAdd: kind !== 'none',
        };
    });
};

/** The commands of the helper's "How to add" for a detected runtime (`install_commands` of its metadata), as plain strings. */
export const installCommands = meta => (isObject(meta) && Array.isArray(meta.install_commands)
    ? meta.install_commands.filter(command => typeof command === 'string' && command.trim() !== '') : []);
