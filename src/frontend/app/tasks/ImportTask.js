// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Checkbox, Drawer, FormFieldText, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { taskState } from '../../lib/actions';
import { number } from '../../lib/fmt';
import { isObject, isolate } from '../../lib/format';
import { readRecovery, recoveryChanges, recoveryRequest, recoverySecrets } from '../../lib/recovery';
import { useNotify } from '../../lib/useNotify';
import { ChangeValue } from '../../ui/AlsoChanges';
import ConfirmAction from '../../ui/ConfirmAction';
import DisabledReason from '../../ui/DisabledReason';
import { icon } from '../../ui/icons';
import InlineNotice from '../../ui/InlineNotice';
import { useUid } from '../../ui/uid';
import { ChangeRow } from '../cards/opsParts';
import { REASON_TEXT } from '../texts';

/** A chosen file as text (File.text(), or a FileReader where a browser has no such method). */
const readFile = chosen => (typeof chosen.text === 'function' ? chosen.text() : new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read'));
    reader.readAsText(chosen);
}));

const codeInput = { dir: 'ltr', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none', translate: 'no' };

/**
 * "Restore recovery settings" (task `import`, docs/UI-REDESIGN.md sections 3.2 and 8.6): a drawer
 * in three steps.
 *
 * 1. "Choose a file": open a recovery file or paste its text. The file is checked in the browser
 *    (lib/recovery.js readRecovery(): at most 512 KiB as the server measures it, a recovery file of
 *    schema 1) before anything is sent: an oversized or malformed one says so and stays on this
 *    step. "Check what changes" waits for a file with that reason as visible text.
 * 2. "Check what changes": the settings and options the file sets otherwise, each with its current
 *    and its new value, whether the file carries secrets ("Restore included environment and webhook
 *    secrets", unticked for every file that is checked: without them the webhook is restored off),
 *    and "Back".
 * 3. "Restore the settings of example.com?" with how many settings change; then the request.
 *
 * Each step's heading takes the focus; "Back" returns it to "Check what changes". The application
 * has to be stopped (the task opens only then; should it run meanwhile, the restore is unavailable
 * with that reason). After the restore the page reads everything again.
 */
const ImportTask = ({ app, open, domain = '', onClose }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const id = useUid('import');
    const [step, setStep] = useState('file');
    const [source, setSource] = useState({ text: '', name: '' });
    const [problem, setProblem] = useState(null);
    const [bundle, setBundle] = useState(null);
    const [secrets, setSecrets] = useState(false);
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const file = useRef(null);
    const root = useRef(null);
    const focusNext = useRef(null);
    useEffect(() => {
        if (!open) {
            setStep('file');
            setSource({ text: '', name: '' });
            setProblem(null);
            setBundle(null);
            setSecrets(false);
            setError(null);
        }
    }, [open]);
    useEffect(() => {
        const next = focusNext.current;
        focusNext.current = null;
        const target = next && root.current ? root.current.querySelector(next) : null;
        if (target && typeof target.focus === 'function') {
            target.focus();
        }
    });

    const { ctx } = app;
    // The tick counts only for a file that carries secrets (it is hidden otherwise).
    const restoreSecrets = secrets && recoverySecrets(bundle);
    const changes = bundle ? recoveryChanges(bundle, {
        config: ctx.config,
        options: isObject(ctx.operations) && isObject(ctx.operations.options) ? ctx.operations.options : {},
        env: ctx.env,
        restoreSecrets,
    }) : null;
    const check = value => {
        const read = readRecovery(value);
        if (read.error) {
            setProblem(read.error);
            return;
        }
        setProblem(null);
        setBundle(read.bundle);
        // Every file is checked anew: a tick given to another file (before "Back") is not carried over.
        setSecrets(false);
        setStep('summary');
        focusNext.current = '[data-rw-step-title="summary"]';
    };
    const picked = event => {
        const chosen = event.target.files && event.target.files[0];
        event.target.value = '';
        if (!chosen) {
            return;
        }
        if (readRecovery('', chosen.size).error === 'tooLarge') {
            setSource({ text: '', name: String(chosen.name || '') });
            setProblem('tooLarge');
            return;
        }
        readFile(chosen).then(content => {
            setSource({ text: content, name: String(chosen.name || '') });
            setProblem(readRecovery(content).error === 'malformed' ? 'malformed' : null);
        }, () => setProblem('malformed'));
    };
    const back = () => {
        setStep('file');
        focusNext.current = '[data-rw-action="import-check"]';
    };
    const state = app.describe ? taskState('import', app.describe, ctx) : { available: false, reason: 'loading' };
    const reason = state.available ? null : <Translate content={REASON_TEXT[state.reason] || REASON_TEXT.loading} />;
    const restore = () => {
        setBusy(true);
        setError(null);
        app.api.post('app/operations', recoveryRequest(bundle, restoreSecrets, app.siteId)).then(() => {
            setBusy(false);
            setAsking(false);
            notify('success', translate('Operations.restored'));
            onClose();
            app.page.reload();
            app.reloadFeatures();
            app.refreshStatus();
        }, failure => {
            setBusy(false);
            setAsking(false);
            setError(failure);
        });
    };
    const consequences = changes ? [<Translate key="count" content="Task.import.changeCount" params={{ count: number(changes.count) }} />] : [];
    if (changes && restoreSecrets) {
        consequences.push(<Translate key="secrets" content="Task.export.secrets" />);
    }
    return [
        <Drawer
            key="drawer"
            isOpen={open}
            title={<Translate content="Operations.importBackup" />}
            placement="right"
            size="sm"
            onClose={() => (busy ? null : onClose())}
            className="rw-overlay"
            data-rw-drawer="task-import"
        >
            {open ? (
                <div className="rw-stack" ref={root} data-rw-task="import" data-rw-step={step}>
                    {error ? <InlineNotice intent="danger" error={error} /> : null}
                    {step === 'file' ? (
                        <section className="rw-stack" aria-labelledby={`${id}-file`}>
                            <h3 className="rw-ops-section__title" id={`${id}-file`} tabIndex={-1} data-rw-step-title="file">
                                <Translate content="Task.import.stepFile" />
                            </h3>
                            <p className="rw-secondary"><Translate content="Operations.importHint" /></p>
                            <div className="rw-cluster">
                                <Button className="rw-target" icon={icon('upload')} onClick={() => file.current && file.current.click()} data-rw-action="import-open">
                                    <Translate content="Task.import.open" />
                                </Button>
                                {source.name ? <bdi className="rw-secondary" data-rw-file-name="">{source.name}</bdi> : null}
                                <input
                                    ref={file}
                                    type="file"
                                    accept=".json,application/json"
                                    className="rw-visually-hidden"
                                    tabIndex={-1}
                                    aria-hidden="true"
                                    onChange={picked}
                                    data-rw-import-file=""
                                />
                            </div>
                            <FormFieldText
                                label={<Translate content="Operations.recoveryJson" />}
                                value={source.text}
                                onChange={value => {
                                    setSource({ text: value, name: '' });
                                    setProblem(null);
                                }}
                                multiline
                                rows={6}
                                size="fill"
                                className="rw-code-field"
                                inputProps={codeInput}
                                errors={problem && problem !== 'empty' ? { invalid: translate('Operations.invalidBackup') } : undefined}
                            />
                            <div className="rw-cluster">
                                <DisabledReason reason={source.text.trim() ? null : <Translate content="Task.import.needsFile" />} visible>
                                    <Button className="rw-target" intent="primary" onClick={() => check(source.text)} data-rw-action="import-check">
                                        <Translate content="Task.import.stepSummary" />
                                    </Button>
                                </DisabledReason>
                            </div>
                        </section>
                    ) : null}
                    {step === 'summary' && changes ? (
                        <section className="rw-stack" aria-labelledby={`${id}-summary`}>
                            <h3 className="rw-ops-section__title" id={`${id}-summary`} tabIndex={-1} data-rw-step-title="summary">
                                <Translate content="Task.import.stepSummary" />
                            </h3>
                            {changes.count ? (
                                <ul className="rw-also__list" role="list" data-rw-import-changes="">
                                    {changes.settings.concat(changes.options).map(change => (
                                        <ChangeRow key={change.field} field={change.field} from={change.from} to={change.to} runtimes={ctx.runtimes} />
                                    ))}
                                    {changes.environment ? (
                                        <li className="rw-also__item" data-rw-change="env">
                                            <div className="rw-also__label"><Translate content="Domain.form.env" /></div>
                                            <div className="rw-also__change">
                                                <span className="rw-visually-hidden"><Translate content="Save.currentValue" /></span>
                                                <ChangeValue kind="from" code={false} value={changes.environment.from === null ? '' : translate('Card.env.count', { count: number(changes.environment.from) })} />
                                                <span className="rw-visually-hidden"><Translate content="Save.newValue" /></span>
                                                <ChangeValue kind="to" code={false} value={translate('Card.env.count', { count: number(changes.environment.to) })} />
                                            </div>
                                        </li>
                                    ) : null}
                                </ul>
                            ) : <p data-rw-import-changes="none"><Translate content="Task.import.noChanges" /></p>}
                            {changes.secrets ? (
                                <div className="rw-stack rw-stack--tight" data-rw-import-secrets="">
                                    <InlineNotice intent="warning"><Translate content="Task.export.secrets" /></InlineNotice>
                                    <Checkbox checked={secrets} onChange={setSecrets}><Translate content="Operations.restoreSecrets" /></Checkbox>
                                </div>
                            ) : null}
                            <div className="rw-cluster">
                                <Button className="rw-target" onClick={back} data-rw-action="import-back"><Translate content="Ui.back" /></Button>
                                <DisabledReason reason={reason} visible>
                                    <Button className="rw-target" intent="primary" onClick={() => setAsking(true)} data-rw-action="import-restore">
                                        <Translate content="Operations.importBackup" />
                                    </Button>
                                </DisabledReason>
                            </div>
                        </section>
                    ) : null}
                </div>
            ) : null}
        </Drawer>,
        <ConfirmAction
            key="confirm"
            isOpen={open && asking}
            title={<Translate content="Confirm.import.title" params={{ domain: isolate(domain) }} />}
            consequences={consequences}
            confirmLabel={<Translate content="Operations.importBackup" />}
            intent="danger"
            busy={busy}
            onConfirm={restore}
            onClose={() => (busy ? null : setAsking(false))}
            focusAfterClose={() => document.querySelector('[data-rw-drawer="task-import"] [data-rw-action="import-restore"]')}
        />,
    ];
};

ImportTask.propTypes = {
    app: PropTypes.object.isRequired,
    open: PropTypes.bool.isRequired,
    domain: PropTypes.string,
    onClose: PropTypes.func.isRequired,
};

export default ImportTask;
