// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { isolate } from '../../lib/format';
import DependencyInstall, { PackageList } from './Dependencies';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The isolation backend the server reports ({available, bubblewrap, libseccomp, version, reason}). */
export const isolationOf = ctx => {
    if (isObject(ctx.toolchains) && isObject(ctx.toolchains.isolationDeps)) {
        return ctx.toolchains.isolationDeps;
    }
    return isObject(ctx.server) && isObject(ctx.server.isolationDeps) ? ctx.server.isolationDeps : {};
};

/** The two packages of the isolation backend, in the order the card names them. */
export const isolationPackages = deps => [
    { name: 'bubblewrap \u2265 0.10', key: 'bubblewrap', found: Boolean(deps.bubblewrap), detail: deps.bubblewrap && deps.version ? isolate(String(deps.version)) : null },
    { name: 'libseccomp', key: 'libseccomp', found: Boolean(deps.libseccomp), detail: null },
];

/**
 * The drawer of "Isolation tools" (card `isolation-tools`): bubblewrap and libseccomp with their
 * state, why the tools cannot be used when the server says so (the helper's words, in English),
 * the kernel requirement, and the installation, as for the build tools. Isolation is optional.
 */
const IsolationTools = ({ ctx, api, job = null, jobBusy = false, onStarted, onOpenJob }) => {
    const deps = isolationOf(ctx);
    const packages = isolationPackages(deps);
    const missing = packages.filter(item => !item.found).map(item => item.key);
    return (
        <div className="rw-stack" data-rw-view="isolation-tools">
            <PackageList packages={packages} />
            {deps.reason ? <p className="rw-server-note rw-server-reason" lang="en" dir="ltr" data-rw-reason="">{String(deps.reason)}</p> : null}
            <p className="rw-server-note"><Translate content="Toolchains.isolationDepsHint" /></p>
            <p className="rw-server-note"><Translate content="Isolation.requirements" /></p>
            <p className="rw-secondary rw-server-note"><Translate content="Toolchains.dependencyPolicy" /></p>
            <DependencyInstall
                api={api}
                action="isolation-deps"
                label={<Translate content="Toolchains.installIsolationDeps" />}
                primary={!deps.available}
                title={<Translate content="Toolchains.installIsolationDeps" />}
                consequences={<Translate content="Toolchains.confirmIsolationDeps" />}
                missing={missing}
                job={job}
                jobBusy={jobBusy}
                onStarted={onStarted}
                onOpenJob={onOpenJob}
            />
        </div>
    );
};

IsolationTools.propTypes = {
    ctx: PropTypes.object.isRequired,
    api: PropTypes.object.isRequired,
    job: PropTypes.object,
    jobBusy: PropTypes.bool,
    onStarted: PropTypes.func.isRequired,
    onOpenJob: PropTypes.func.isRequired,
};

export default IsolationTools;
