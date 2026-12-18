// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { isObject } from '../../lib/format';
import { dependencyUpgradeRequest } from '../../lib/toolchains';
import { useNotify } from '../../lib/useNotify';
import ConfirmAction from '../../ui/ConfirmAction';
import DisabledReason from '../../ui/DisabledReason';
import InlineNotice from '../../ui/InlineNotice';
import StatusBadge from '../../ui/StatusBadge';

/** Package names are English words of the system: left to right, never translated, under lang="en". */
export const PackageName = ({ children }) => <span className="rw-code" dir="ltr" lang="en" translate="no">{children}</span>;

PackageName.propTypes = {
    children: PropTypes.node,
};

/** Packages with their state ("found" or "missing"): [{name, found, detail}] as a list. */
export const PackageList = ({ packages }) => (
    <ul className="rw-server-packages" role="list" data-rw-packages="">
        {packages.map(item => (
            <li key={item.name} className="rw-server-packages__item" data-rw-package={item.name} data-rw-found={item.found ? 'true' : 'false'}>
                <PackageName>{item.name}</PackageName>
                <StatusBadge intent={item.found ? 'success' : 'warning'}>
                    {item.detail || <Translate content={item.found ? 'Toolchains.depFound' : 'Toolchains.depMissing'} />}
                </StatusBadge>
            </li>
        ))}
    </ul>
);

PackageList.propTypes = {
    packages: PropTypes.arrayOf(PropTypes.shape({ name: PropTypes.string.isRequired, found: PropTypes.bool, detail: PropTypes.node })).isRequired,
};

/** Names as a list inside a question (the packages an installation adds or updates). */
const NameList = ({ names }) => (
    <ul className="rw-confirm__names" data-rw-names="">
        {names.map(name => <li key={name}><PackageName>{name}</PackageName></li>)}
    </ul>
);

NameList.propTypes = {
    names: PropTypes.arrayOf(PropTypes.string).isRequired,
};

/** The installed system packages a dependency job needs newer versions of, with their versions. */
const UpgradeList = ({ request }) => (
    <ul className="rw-also__list" role="list" data-rw-upgrades="">
        {request.upgrades.map(item => (
            <li key={item.name} className="rw-also__item">
                <div className="rw-also__label"><PackageName>{item.name}</PackageName></div>
                <div className="rw-also__change">
                    <span className="rw-visually-hidden"><Translate content="Save.currentValue" /></span>
                    <del className="rw-also__from rw-code" dir="ltr" lang="en" translate="no">{item.from || ''}</del>
                    <span className="rw-visually-hidden"><Translate content="Save.newValue" /></span>
                    <ins className="rw-also__to rw-code" dir="ltr" lang="en" translate="no">{item.to || ''}</ins>
                </div>
            </li>
        ))}
    </ul>
);

UpgradeList.propTypes = {
    request: PropTypes.object.isRequired,
};

/**
 * The installation of the build or the isolation tools in a card drawer of the Server page
 * (docs/UI-REDESIGN.md section 3.5, what the dependency panels of Toolchains did): the button,
 * its question (which lists the missing packages), and the "approve upgrades" step when the last
 * run failed because installed system packages need newer versions. While another run holds the
 * job slot the button says why it waits, with "View job". A started run goes to the job hook
 * (`onStarted`: its drawer opens on it); a refused start is a toast.
 *
 * action: the API path and the job ("build-deps" or "isolation-deps"); missing: the names the
 * question lists.
 */
const DependencyInstall = ({ api, action, label, primary = false, title, consequences, missing = [], job = null, jobBusy = false, onStarted, onOpenJob }) => {
    const notify = useNotify();
    const [confirm, setConfirm] = useState(null);
    const [pending, setPending] = useState(false);
    const upgrade = jobBusy ? null : dependencyUpgradeRequest(job);
    const request = upgrade && upgrade.action === action ? upgrade : null;
    const start = approve => {
        if (pending) {
            return;
        }
        setPending(true);
        api.post(action, approve ? { approveUpgrades: approve } : {}).then(result => {
            setPending(false);
            setConfirm(null);
            onStarted(result && isObject(result.job) ? result.job : null);
        }, error => {
            setPending(false);
            setConfirm(null);
            notify.error(error);
        });
    };
    const opener = () => document.querySelector(`[data-rw-action="${action}"]`);
    return (
        <Fragment>
            {request ? (
                <InlineNotice
                    intent="warning"
                    title={<Translate content="Toolchains.upgradeRequired" />}
                    actions={(
                        <Button className="rw-target" intent="primary" onClick={() => setConfirm('approve')} data-rw-action="approve-upgrades">
                            <Translate content="Toolchains.approveUpgrades" />
                        </Button>
                    )}
                >
                    <UpgradeList request={request} />
                </InlineNotice>
            ) : null}
            <div className="rw-cluster">
                <DisabledReason reason={jobBusy ? <Translate content="Toolchains.jobBusy" /> : null} visible>
                    <Button className="rw-target" intent={primary ? 'primary' : undefined} state={pending && confirm === null ? 'loading' : undefined}
                        onClick={() => setConfirm('install')} data-rw-action={action}>
                        {label}
                    </Button>
                </DisabledReason>
                {jobBusy ? (
                    <Button ghost className="rw-target" onClick={onOpenJob} data-rw-action="view-job">
                        <Translate content="Nav.jobOpen" />
                    </Button>
                ) : null}
            </div>
            <ConfirmAction
                isOpen={confirm === 'install'}
                title={title}
                consequences={consequences}
                details={missing.length ? <NameList names={missing} /> : null}
                confirmLabel={<Translate content="Toolchains.installBuildDepsConfirm" />}
                busy={pending}
                focusAfterClose={opener}
                onConfirm={() => start(null)}
                onClose={() => setConfirm(null)}
            />
            <ConfirmAction
                isOpen={confirm === 'approve' && Boolean(request)}
                title={<Translate content="Toolchains.approveUpgrades" />}
                consequences={<Translate content="Toolchains.confirmApproveUpgrades" />}
                details={request ? <UpgradeList request={request} /> : null}
                confirmLabel={<Translate content="Toolchains.approveUpgrades" />}
                busy={pending}
                focusAfterClose={opener}
                onConfirm={() => start(request.names)}
                onClose={() => setConfirm(null)}
            />
        </Fragment>
    );
};

DependencyInstall.propTypes = {
    api: PropTypes.object.isRequired,
    action: PropTypes.oneOf(['build-deps', 'isolation-deps']).isRequired,
    label: PropTypes.node.isRequired,
    primary: PropTypes.bool,
    title: PropTypes.node.isRequired,
    consequences: PropTypes.node.isRequired,
    missing: PropTypes.arrayOf(PropTypes.string),
    job: PropTypes.object,
    jobBusy: PropTypes.bool,
    onStarted: PropTypes.func.isRequired,
    onOpenJob: PropTypes.func.isRequired,
};

export default DependencyInstall;
