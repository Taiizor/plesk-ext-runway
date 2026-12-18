// Copyright 2026 Taiizor. Licensed under the MIT License.

import { isObject, runtimeName } from '../lib/format';

/**
 * The names the application page shows for a runtime and its toolchain: the runtime's name of
 * api/context (lib/format.js runtimeName(): "Prebuilt binary" translated, product names as they
 * are) and the installed toolchain's own label ("Go 1.27.4"); a toolchain that is not installed
 * any more has no label, so its id follows the runtime's name. Isolated texts (section 11.2).
 */
export const runtimeMeta = (runtimes, key) => (Array.isArray(runtimes) ? runtimes : []).filter(item => isObject(item) && item.key === key)[0] || null;

export const toolchainLabel = (translate, { runtimes = [], toolchains = null, runtime = '', toolchain = '' } = {}) => {
    const meta = runtimeMeta(runtimes, runtime);
    const name = meta ? runtimeName(translate, meta) : String(runtime || '');
    if (!toolchain) {
        return name;
    }
    const installed = isObject(toolchains) && Array.isArray(toolchains[runtime]) ? toolchains[runtime] : [];
    const entry = installed.filter(item => isObject(item) && String(item.id) === String(toolchain))[0] || null;
    if (entry && typeof entry.label === 'string' && entry.label) {
        return entry.label;
    }
    return name ? `${name} ${toolchain}` : String(toolchain);
};

/** The runtime and version of a page answer (api/app), for the hero and the card "Code and runtime". */
export const appRuntimeLabel = (translate, data, runtimes) => {
    const config = isObject(data) && isObject(data.config) ? data.config : {};
    if (!config.runtime) {
        return '';
    }
    return toolchainLabel(translate, { runtimes, toolchains: isObject(data.toolchains) ? data.toolchains : null, runtime: config.runtime, toolchain: config.toolchain || '' });
};

/** The address the hero links to: api/app's appUrl (https with SSL/TLS, the mount path in path mode). */
export const siteAddress = data => (isObject(data) && typeof data.appUrl === 'string' && data.appUrl ? data.appUrl : null);

/** The address without its scheme, as the link's text ("gotest.local/api/"). */
export const shortAddress = address => String(address || '').replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
