// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { buildTools } from '../../lib/serverCards';
import DependencyInstall, { PackageList } from './Dependencies';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The build tools the server reports by name ({name: found}), from api/toolchains or the server facts. */
export const buildDepsOf = ctx => {
    if (isObject(ctx.toolchains) && isObject(ctx.toolchains.buildDeps)) {
        return ctx.toolchains.buildDeps;
    }
    return isObject(ctx.server) && isObject(ctx.server.build_deps) ? ctx.server.build_deps : {};
};

/**
 * The drawer of "Build tools" (card `build-tools`): every package with its state, what the tools
 * are for and the policy of the installation, and "Install missing" (the question lists the
 * missing packages; with nothing missing the same run is "Install build dependencies", which
 * keeps every compatible package).
 */
const BuildTools = ({ ctx, api, job = null, jobBusy = false, onStarted, onOpenJob }) => {
    const deps = buildDepsOf(ctx);
    const tools = buildTools(ctx) || { missing: [] };
    const missing = tools.missing.length > 0;
    return (
        <div className="rw-stack" data-rw-view="build-tools">
            <PackageList packages={Object.keys(deps).map(name => ({ name, found: Boolean(deps[name]) }))} />
            <p className="rw-server-note"><Translate content="Toolchains.buildDepsHint" /></p>
            <p className="rw-secondary rw-server-note"><Translate content="Toolchains.dependencyPolicy" /></p>
            <DependencyInstall
                api={api}
                action="build-deps"
                label={<Translate content={missing ? 'Server.installMissing' : 'Toolchains.installBuildDeps'} />}
                primary={missing}
                title={<Translate content="Toolchains.installBuildDeps" />}
                consequences={<Translate content="Toolchains.confirmBuildDeps" />}
                missing={tools.missing}
                job={job}
                jobBusy={jobBusy}
                onStarted={onStarted}
                onOpenJob={onOpenJob}
            />
        </div>
    );
};

BuildTools.propTypes = {
    ctx: PropTypes.object.isRequired,
    api: PropTypes.object.isRequired,
    job: PropTypes.object,
    jobBusy: PropTypes.bool,
    onStarted: PropTypes.func.isRequired,
    onOpenJob: PropTypes.func.isRequired,
};

export default BuildTools;
