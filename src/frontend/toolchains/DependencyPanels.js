// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useState } from 'react';
import PropTypes from 'prop-types';
import { Alert, Button, Label, Panel, Paragraph, Text, Translate } from '@plesk/plesk-ext-sdk';
import { isObject, isolate } from '../lib/format';
import { dependencyUpgradeRequest } from '../lib/toolchains';
import ConfirmDialog from '../components/ConfirmDialog';
import Mono from '../components/Mono';

const DEP_TOOLS_HINT = <Translate content="Toolchains.buildDepsHint" />;

/** The installed system packages a dependency job needs newer versions of. */
const UpgradeList = ({ request }) => (
    <ul style={{ margin: '6px 0 10px', paddingInlineStart: '20px' }}>
        {request.upgrades.map(item => (
            <li key={item.name}><Mono>{`${item.name} ${item.from || ''} → ${item.to || ''}`}</Mono></li>
        ))}
    </ul>
);

UpgradeList.propTypes = {
    request: PropTypes.object.isRequired,
};

/**
 * The build dependencies and isolation dependencies panels of the Toolchains page with their
 * confirmations. A failed dependency job that needs newer installed system packages shows them
 * under its panel ("Update these packages and retry"); approving retries the job with them.
 * `onInstall(action, approve)` starts the admin job: action "build-deps" or "isolation-deps",
 * approve the package names the administrator allows to be updated, or null.
 */
const DependencyPanels = ({ buildDeps = null, isolationDeps = null, job = null, jobBusy = false, pending = null, onInstall }) => {
    const [confirm, setConfirm] = useState(null);
    const builds = isObject(buildDeps) ? buildDeps : {};
    const missingDeps = Object.keys(builds).filter(tool => !builds[tool]);
    const isolation = isObject(isolationDeps) ? isolationDeps : {};
    const upgradeRequest = jobBusy ? null : dependencyUpgradeRequest(job);

    const install = (action, approve = null) => {
        setConfirm(null);
        onInstall(action, approve);
    };

    const upgradeNotice = action => (upgradeRequest && upgradeRequest.action === action ? (
        <Alert intent="warning">
            <Paragraph><Translate content="Toolchains.upgradeRequired" /></Paragraph>
            <UpgradeList request={upgradeRequest} />
            <Button intent="primary" onClick={() => setConfirm({ type: 'approve-upgrades', request: upgradeRequest })}>
                <Translate content="Toolchains.approveUpgrades" />
            </Button>
        </Alert>
    ) : null);

    return (
        <Fragment>
            <Panel title={<Translate content="Toolchains.buildDeps" />}>
                <Paragraph>{DEP_TOOLS_HINT}</Paragraph>
                <Paragraph><Text intent="muted"><Translate content="Toolchains.dependencyPolicy" /></Text></Paragraph>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
                    {Object.keys(builds).map(tool => (
                        <Label key={tool} intent={builds[tool] ? 'success' : 'warning'} view="light">
                            {tool}
                            {': '}
                            {builds[tool] ? <Translate content="Toolchains.depFound" /> : <Translate content="Toolchains.depMissing" />}
                        </Label>
                    ))}
                </div>
                <Button
                    icon="tools"
                    intent={missingDeps.length ? 'primary' : undefined}
                    disabled={jobBusy}
                    state={pending === 'build-deps' ? 'loading' : undefined}
                    onClick={() => setConfirm({ type: 'build-deps' })}
                >
                    <Translate content="Toolchains.installBuildDeps" />
                </Button>
                {upgradeNotice('build-deps')}
            </Panel>

            <Panel title={<Translate content="Toolchains.isolationDeps" />}>
                <Paragraph><Translate content="Toolchains.isolationDepsHint" /></Paragraph>
                <Paragraph><Text intent="muted"><Translate content="Toolchains.dependencyPolicy" /></Text></Paragraph>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
                    <Label intent={isolation.bubblewrap ? 'success' : 'warning'} view="light">
                        {'bubblewrap ≥ 0.10: '}
                        {isolation.bubblewrap ? isolate(isolation.version) : <Translate content="Toolchains.depMissing" />}
                    </Label>
                    <Label intent={isolation.libseccomp ? 'success' : 'warning'} view="light">
                        {'libseccomp: '}
                        <Translate content={isolation.libseccomp ? 'Toolchains.depFound' : 'Toolchains.depMissing'} />
                    </Label>
                </div>
                {isolation.reason && <Paragraph><Text intent="muted">{isolation.reason}</Text></Paragraph>}
                <Button icon="tools" intent={isolation.available ? undefined : 'primary'}
                    disabled={jobBusy || pending === 'isolation-deps'}
                    state={pending === 'isolation-deps' ? 'loading' : undefined}
                    onClick={() => setConfirm({ type: 'isolation-deps' })}>
                    <Translate content="Toolchains.installIsolationDeps" />
                </Button>
                {upgradeNotice('isolation-deps')}
            </Panel>

            <ConfirmDialog
                isOpen={Boolean(confirm && confirm.type === 'build-deps')}
                title={<Translate content="Toolchains.installBuildDeps" />}
                confirmText={<Translate content="Toolchains.installBuildDepsConfirm" />}
                onConfirm={() => install('build-deps')}
                onClose={() => setConfirm(null)}
            >
                <Paragraph><Translate content="Toolchains.confirmBuildDeps" /></Paragraph>
            </ConfirmDialog>

            <ConfirmDialog
                isOpen={Boolean(confirm && confirm.type === 'isolation-deps')}
                title={<Translate content="Toolchains.installIsolationDeps" />}
                confirmText={<Translate content="Toolchains.installBuildDepsConfirm" />}
                onConfirm={() => install('isolation-deps')}
                onClose={() => setConfirm(null)}>
                <Paragraph><Translate content="Toolchains.confirmIsolationDeps" /></Paragraph>
            </ConfirmDialog>

            <ConfirmDialog
                isOpen={Boolean(confirm && confirm.type === 'approve-upgrades')}
                title={<Translate content="Toolchains.approveUpgrades" />}
                confirmText={<Translate content="Toolchains.approveUpgrades" />}
                onConfirm={() => install(confirm.request.action, confirm.request.names)}
                onClose={() => setConfirm(null)}>
                <Paragraph><Translate content="Toolchains.confirmApproveUpgrades" /></Paragraph>
                {confirm && confirm.type === 'approve-upgrades' && <UpgradeList request={confirm.request} />}
            </ConfirmDialog>
        </Fragment>
    );
};

DependencyPanels.propTypes = {
    buildDeps: PropTypes.object,
    isolationDeps: PropTypes.object,
    job: PropTypes.object,
    jobBusy: PropTypes.bool,
    pending: PropTypes.string,
    onInstall: PropTypes.func.isRequired,
};

export default DependencyPanels;
