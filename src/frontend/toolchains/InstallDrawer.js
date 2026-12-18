// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Drawer, Heading, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { helperText, isolate, runtimeName } from '../lib/format';
import { defaultVersion, installChoice, OTHER_VERSION } from '../lib/toolchains';
import ChoiceCards from '../ui/ChoiceCards';
import DisabledReason from '../ui/DisabledReason';
import { focusFirstField } from '../ui/drawerParts';
import { pageAnchor, returnFocus } from '../ui/focus';
import { icon } from '../ui/icons';
import InlineNotice from '../ui/InlineNotice';
import LiveRegion from '../ui/LiveRegion';
import { useUid } from '../ui/uid';
import HowToAdd from './HowToAdd';
import VersionStep from './VersionStep';

/** Why "Install" waits, by the reason of installChoice() (lib/toolchains.js). */
const REASONS = {
    chooseVersion: 'Task.install.chooseVersion',
    invalidVersion: 'Common.fixErrors',
    installedAlready: 'Task.install.installedAlready',
};

const errorOf = error => {
    const fields = error && error.fieldErrors ? error.fieldErrors : null;
    const version = fields && fields.version ? [].concat(fields.version).map(String).join(' ') : null;
    return version ? { field: version, notice: null } : { field: null, notice: error || null };
};

/** Where the focus goes when the drawer closed and its opener cannot take it: the runtime's "Add version", else "Install a runtime". */
const opener = key => () => (typeof document === 'undefined' ? null
    : (key && document.querySelector(`[data-rw-runtime-row="${key}"] [data-rw-action="add-version"]`)) || document.querySelector('[data-rw-action="install-runtime"]'));

/**
 * The task "Install a runtime" (docs/UI-REDESIGN.md section 3.6), the URL parameter
 * `task=install`: a drawer in two steps. The first, "Choose the runtime", is skipped when the
 * runtime is given (`preset`: "Add version" of a row, `?task=install&runtime=rust`, the
 * wizard); the second is the version (toolchains/VersionStep.js). A runtime whose versions come from the system
 * (PHP, Ruby) shows how to add one instead, and its installable extras (FrankenPHP) when the
 * helper lists some. `versions` holds the lists read so far (toolchains/useToolchainsData.js),
 * `onLoadVersions(key, force)` reads one.
 *
 * "Install" says why it waits (nothing chosen, a typed version the runtime's rule refuses, a
 * version that is installed already, the administrator's job running: then with "View job") as
 * text next to it. `onInstall(key, version, started)` sends the request, calls `started()` just
 * before the job's drawer opens and resolves once the job runs:
 * the page then shows the job's drawer in place of this one (lib/useAdminJob.js started()). A
 * refused version is marked under its field, any other failure is a notice at the top of the
 * drawer. Enter in a field installs nothing. When the drawer closes without a job, the focus goes
 * back to what opened it, else to the runtime's "Add version" or to "Install a runtime".
 */
const InstallDrawer = ({ isOpen, preset = null, rows, versions, jobBusy = false, onLoadVersions, onInstall, onOpenJob, onClose }) => {
    const translate = useTranslate();
    const id = useUid('tc-install');
    const content = useRef(null);
    const startedJob = useRef(false);
    const wasOpen = useRef(false);
    const [shown, setShown] = useState(false);
    const [chosen, setChosen] = useState(null);
    const [selected, setSelected] = useState(null);
    const [custom, setCustom] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [fieldError, setFieldError] = useState(null);
    if (isOpen !== shown) {
        // Every opening starts from nothing chosen.
        setShown(isOpen);
        if (isOpen) {
            setChosen(null);
            setSelected(null);
            setCustom('');
            setBusy(false);
            setError(null);
            setFieldError(null);
        }
    }
    const installable = rows.filter(row => row.canAdd);
    const given = preset ? installable.filter(row => row.key === preset)[0] || null : null;
    const row = given || (chosen ? installable.filter(item => item.key === chosen)[0] || null : null);
    const key = row ? row.key : null;
    const state = key ? versions[key] || null : null;

    useEffect(() => {
        if (isOpen && key && !versions[key]) {
            onLoadVersions(key, false);
        }
    }, [isOpen, key]); // eslint-disable-line react-hooks/exhaustive-deps

    // The focus: on the first field when it opens; back to the opener (or its stand-in) when it closed without a job.
    useEffect(() => {
        if (isOpen) {
            wasOpen.current = true;
            startedJob.current = false;
            return focusFirstField(() => content.current);
        }
        if (!wasOpen.current || startedJob.current) {
            return undefined;
        }
        const closing = content.current && typeof content.current.closest === 'function' ? content.current.closest('[role="dialog"]') : null;
        const back = opener(preset);
        return returnFocus(() => back() || pageAnchor(), { closing });
    }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

    const list = (state && Array.isArray(state.list) ? state.list : []).filter(item => item && item.id !== undefined && item.id !== null && String(item.id) !== '');
    const loading = !state || Boolean(state.loading);
    const installed = row ? row.versions.map(version => version.id) : [];
    const detected = Boolean(row && row.kind === 'detected');
    // A system runtime offers a version only where the helper lists installable extras (FrankenPHP).
    const showVersion = Boolean(row) && (!detected || list.length > 0 || Boolean(state && state.error));
    const fallback = defaultVersion(list);
    let value = selected;
    if (value === null) {
        value = fallback || (list.length || loading ? null : OTHER_VERSION);
    }
    const choice = row ? installChoice({ meta: row.meta, selected: value, custom, installed }) : { version: null, reason: 'chooseVersion', invalid: false };
    const chosenItem = choice.version && value !== OTHER_VERSION ? list.filter(item => item && String(item.id) === choice.version)[0] : null;
    const versionLabel = choice.version ? isolate(chosenItem && chosenItem.label ? String(chosenItem.label) : choice.version) : null;
    let reason = null;
    if (jobBusy) {
        reason = <Translate content="Toolchains.jobBusy" />;
    } else if (choice.reason) {
        reason = <Translate content={REASONS[choice.reason]} />;
    }
    const runtime = row ? runtimeName(translate, row.meta) : '';
    const installHelp = row && row.kind === 'managed' ? helperText(translate, row.meta.install_help_key, null, row.meta.install_help) : '';

    const install = () => {
        if (!row || busy || reason || !showVersion) {
            return;
        }
        setBusy(true);
        setError(null);
        setFieldError(null);
        // The page calls back before the job's drawer opens in place of this one: then the focus is the job drawer's.
        onInstall(row.key, choice.version, () => {
            startedJob.current = true;
        }).then(() => {
            setBusy(false);
        }, failure => {
            const parts = errorOf(failure);
            setBusy(false);
            setFieldError(parts.field);
            setError(parts.notice);
        });
    };
    const pick = next => {
        setSelected(next);
        setFieldError(null);
    };
    const type = next => {
        setCustom(next);
        setFieldError(null);
    };
    // Only while the request runs (not `disabled`: the button keeps the focus). An explicit undefined
    // would take away the aria-disabled that the library sets for a disabled button with a reason.
    const sending = busy ? { state: 'loading', 'aria-disabled': 'true' } : {};
    const title = given
        ? <Translate content="Toolchains.installTitle" params={{ runtime: runtime || '' }} />
        : <Translate content="Home.runtime.title" />;

    return (
        <Drawer isOpen={isOpen} title={title} placement="right" size="sm" onClose={busy ? undefined : onClose} className="rw-overlay rw-tc-drawer" data-rw-task="install">
            <div className="rw-tc-install" ref={content} data-rw-install={key || ''}>
                {error ? (
                    <InlineNotice intent="danger" title={error.code ? null : <Translate content="Ui.helperError" />} error={error} />
                ) : null}
                {given ? null : (
                    <ChoiceCards
                        legend={<Translate content="Task.install.chooseRuntime" />}
                        name={`${id}-runtime`}
                        value={chosen}
                        onChange={next => {
                            setChosen(next);
                            setSelected(null);
                            setCustom('');
                            setError(null);
                            setFieldError(null);
                        }}
                        options={installable.map(item => ({
                            value: item.key,
                            title: runtimeName(translate, item.meta),
                            lines: [<Translate key="installed" content="Toolchains.installedCount" params={{ count: number(item.installedCount) }} />],
                        }))}
                    />
                )}
                {row && detected ? <HowToAdd meta={row.meta} headingLevel={3} /> : null}
                {showVersion && detected ? (
                    <Heading level={3} className="rw-tc-subtitle"><Translate content="Toolchains.installExtraTitle" /></Heading>
                ) : null}
                {showVersion ? (
                    <VersionStep
                        id={id}
                        list={list}
                        loading={loading}
                        error={state && state.error ? state.error : null}
                        installed={installed}
                        value={value}
                        custom={custom}
                        hasDefault={Boolean(fallback) && value === fallback}
                        runtime={runtime}
                        typedError={choice.invalid ? translate('Task.install.invalidVersion', { runtime }) : null}
                        fieldError={fieldError}
                        onSelect={pick}
                        onCustom={type}
                        onReload={() => onLoadVersions(key, true)}
                    />
                ) : null}
                {installHelp ? <p className="rw-tc-text rw-secondary">{installHelp}</p> : null}
                <div className="rw-cluster rw-tc-install__actions">
                    {showVersion ? (
                        <DisabledReason reason={reason} visible>
                            <Button
                                intent="primary"
                                className="rw-target"
                                icon={icon('download')}
                                data-rw-action="install-version"
                                onClick={install}
                                {...sending}
                            >
                                {versionLabel ? <Translate content="Toolchains.install" params={{ version: versionLabel }} /> : <Translate content="Home.runtime.action" />}
                            </Button>
                        </DisabledReason>
                    ) : null}
                    {showVersion && jobBusy ? (
                        <Button ghost className="rw-target" data-rw-action="view-job" onClick={onOpenJob}><Translate content="Nav.jobOpen" /></Button>
                    ) : null}
                    <Button className="rw-target" disabled={busy} onClick={onClose} data-rw-close="">
                        {showVersion ? <Translate content="Common.cancel" /> : <Translate content="Common.close" />}
                    </Button>
                </div>
                {isOpen ? <LiveRegion /> : null}
            </div>
        </Drawer>
    );
};

InstallDrawer.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    preset: PropTypes.string,
    rows: PropTypes.arrayOf(PropTypes.object).isRequired,
    versions: PropTypes.object.isRequired,
    jobBusy: PropTypes.bool,
    onLoadVersions: PropTypes.func.isRequired,
    onInstall: PropTypes.func.isRequired,
    onOpenJob: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
};

export default InstallDrawer;
