// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Paragraph, RouterLink, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { hasEnded } from '../lib/adminJob';
import { confirmationList } from '../lib/bulk';
import { number } from '../lib/fmt';
import { isObject, isolate } from '../lib/format';
import { homeFilter } from '../lib/toolchains';
import { useNotify } from '../lib/useNotify';
import { useRouter } from '../lib/router';
import { URL_PARAMS, useUrlState } from '../lib/useUrlState';
import ConfirmAction from '../ui/ConfirmAction';
import { icon } from '../ui/icons';
import InlineNotice from '../ui/InlineNotice';
import PackageList from '../ui/PackageList';
import InstallDrawer from './InstallDrawer';
import RuntimeList from './RuntimeList';

/** The row button of a runtime, which takes the focus when a question closed and the button that asked is gone. */
const runtimeButton = key => () => (typeof document === 'undefined' ? null : document.querySelector(`[data-rw-runtime="${key}"]`));

/**
 * The Toolchains page, /toolchains (docs/UI-REDESIGN.md section 3.6): the toolbar ("Install a
 * runtime", "View job" of a run this session did not see, Refresh), one line while a build tool is
 * missing (to the Server page's build tools card), one line while the administrator's job runs
 * (with "View job"; the buttons that would start or change a toolchain say the same as their
 * reason), the runtimes (toolchains/RuntimeList.js), the install drawer (?task=install, with
 * ?runtime preselected) and the two questions:
 *
 * - "Update Rust stable (1.83.0)?": applications use the new version after their next build; the
 *   update is a run of the job, whose drawer opens in place of the question.
 * - "Remove Go 1.27.4 from the server?": a version that no application uses is removed at once;
 *   one that applications use is kept by the helper (it refuses), so the question lists them and
 *   offers "Show these applications" (the home filtered by that toolchain) instead of "Remove".
 *
 * `data` is toolchains/useToolchainsData.js. Which row is open and whether the drawer is are the
 * address (`runtime`, `task`, section 2.2).
 */
const ToolchainsPage = ({ data }) => {
    const { api, rows, versions, loadVersions, toolchains, adminJob, refresh } = data;
    const translate = useTranslate();
    const notify = useNotify();
    const router = useRouter();
    const [url, setUrl] = useUrlState(URL_PARAMS.toolchains);
    const [question, setQuestionState] = useState(null);
    const [pending, setPending] = useState(false);
    // The runtime of the last question: its row button takes the focus when the button that asked is gone (a removed version).
    const asked = useRef(null);
    const setQuestion = next => {
        if (next) {
            asked.current = next.row.key;
        }
        setQuestionState(next);
    };
    const afterQuestion = () => (asked.current ? runtimeButton(asked.current)() : null);
    const jobBusy = adminJob.busy;
    const busyReason = jobBusy ? <Translate content="Toolchains.jobBusy" /> : null;
    const expanded = url.runtime && rows.some(row => row.key === url.runtime) ? url.runtime : null;
    const buildDeps = toolchains.data && isObject(toolchains.data.buildDeps) ? toolchains.data.buildDeps : {};
    const missingDeps = Object.keys(buildDeps).filter(name => buildDeps[name] === false);

    const install = (key, version, started = null) => {
        adminJob.poke();
        return api.post('toolchain', { runtime: key, op: 'install', version }).then(result => {
            if (started) {
                started();
            }
            // The job's drawer takes the place of this one; the runtime's row is open behind it.
            adminJob.started(result && isObject(result.job) ? result.job : null, { task: null, runtime: key });
        });
    };
    const confirm = () => {
        if (!question || pending) {
            return;
        }
        const { row, version, type } = question;
        if (type === 'inUse') {
            setQuestion(null);
            router.go(homeFilter(row.key, version.id));
            return;
        }
        setPending(true);
        adminJob.poke();
        api.post('toolchain', { runtime: row.key, op: type, version: version.id }).then(result => {
            setPending(false);
            setQuestion(null);
            if (type === 'update') {
                adminJob.started(result && isObject(result.job) ? result.job : null);
                return;
            }
            notify.success((result && result.message) || translate('Toolchains.removed', { version: isolate(version.id) }));
            toolchains.reload();
        }, error => {
            setPending(false);
            setQuestion(null);
            notify.error(error);
        });
    };

    let ask = null;
    if (question) {
        const label = isolate(question.version.label);
        if (question.type === 'update') {
            ask = {
                title: <Translate content="Confirm.updateToolchain.title" params={{ version: label }} />,
                consequences: <Translate content="Confirm.updateToolchain.body" />,
                confirmLabel: <Translate content="Toolchains.update" />,
                intent: 'primary',
            };
        } else {
            const users = confirmationList(question.version.users.map(domain => ({ domain })));
            ask = {
                title: <Translate content="Toolchains.confirmRemove" params={{ version: label }} />,
                consequences: question.type === 'inUse' ? <Translate content="Toolchains.removeInUse" /> : null,
                details: question.type === 'inUse' ? (
                    <div className="rw-tc-confirm" data-rw-in-use="">
                        <Paragraph><Translate content="Home.count.applications" params={{ count: number(users.count) }} /></Paragraph>
                        <ul className="rw-confirm__list">
                            {users.names.map(name => <li key={name}><bdi>{name}</bdi></li>)}
                        </ul>
                        {users.more ? <Paragraph><Translate content="Home.bulk.more" params={{ count: number(users.more) }} /></Paragraph> : null}
                    </div>
                ) : null,
                confirmLabel: question.type === 'inUse' ? <Translate content="Toolchains.showApps" /> : <Translate content="Toolchains.remove" />,
                intent: question.type === 'inUse' ? 'primary' : 'danger',
            };
        }
    }

    return (
        <div className="rw-tc" data-rw-toolchains="">
            <div className="rw-cluster rw-tc-toolbar">
                <Button
                    intent="primary"
                    className="rw-target"
                    icon={icon('add')}
                    data-rw-action="install-runtime"
                    onClick={() => setUrl({ task: 'install', runtime: null })}
                >
                    <Translate content="Home.runtime.title" />
                </Button>
                <span className="rw-tc-toolbar__end">
                    {/* The last run of the job when the navigation does not show it (it ended before this page session). */}
                    {!adminJob.indicator && hasEnded(adminJob.job) ? (
                        <Button ghost icon={icon('logs')} className="rw-target" data-rw-action="view-job" onClick={adminJob.openDrawer}>
                            <Translate content="Nav.jobOpen" />
                        </Button>
                    ) : null}
                    <Button ghost icon={icon('refresh')} className="rw-target" data-rw-action="refresh" state={toolchains.loading ? 'loading' : undefined} onClick={refresh}>
                        <Translate content="Common.refresh" />
                    </Button>
                </span>
            </div>
            {missingDeps.length ? (
                <InlineNotice
                    intent="warning"
                    actions={(
                        <Button className="rw-target" component={RouterLink} to="/settings?card=build-tools" data-rw-action="open-build-tools">
                            <Translate content="Ui.open" />
                        </Button>
                    )}
                >
                    <Translate content="Home.server.buildToolsMissing" params={{ names: <PackageList names={missingDeps} /> }} />
                </InlineNotice>
            ) : null}
            {jobBusy ? (
                <div className="rw-cluster rw-tc-busy" data-rw-job-busy="">
                    <span><Translate content="Toolchains.jobBusy" /></span>
                    <Button ghost className="rw-target" data-rw-action="view-job" onClick={adminJob.openDrawer}><Translate content="Nav.jobOpen" /></Button>
                </div>
            ) : null}
            <RuntimeList
                rows={rows}
                expanded={expanded}
                busyReason={busyReason}
                onToggle={key => setUrl({ runtime: key })}
                onAdd={key => setUrl({ task: 'install', runtime: key })}
                onUpdate={(row, version) => setQuestion({ type: 'update', row, version })}
                onRemove={(row, version) => setQuestion({ type: version.users.length ? 'inUse' : 'remove', row, version })}
            />
            <InstallDrawer
                isOpen={url.task === 'install'}
                preset={url.runtime}
                rows={rows}
                versions={versions}
                jobBusy={jobBusy}
                onLoadVersions={loadVersions}
                onInstall={install}
                onOpenJob={adminJob.openDrawer}
                onClose={() => setUrl({ task: null })}
            />
            <ConfirmAction
                isOpen={Boolean(ask)}
                title={ask ? ask.title : ''}
                consequences={ask ? ask.consequences : null}
                details={ask ? ask.details || null : null}
                confirmLabel={ask ? ask.confirmLabel : ''}
                intent={ask ? ask.intent : 'primary'}
                busy={pending}
                focusAfterClose={afterQuestion}
                onConfirm={confirm}
                onClose={() => setQuestion(null)}
            />
        </div>
    );
};

ToolchainsPage.propTypes = {
    data: PropTypes.shape({
        api: PropTypes.object.isRequired,
        rows: PropTypes.arrayOf(PropTypes.object).isRequired,
        versions: PropTypes.object.isRequired,
        loadVersions: PropTypes.func.isRequired,
        toolchains: PropTypes.object.isRequired,
        adminJob: PropTypes.object.isRequired,
        refresh: PropTypes.func.isRequired,
    }).isRequired,
};

export default ToolchainsPage;
