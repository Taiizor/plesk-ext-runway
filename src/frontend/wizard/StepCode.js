// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect } from 'react';
import PropTypes from 'prop-types';
import { FormFieldCheckbox, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { isObject } from '../lib/format';
import { normalRoot } from '../lib/wizard';
import Found from '../app/cards/Found';
import ChoiceCards from '../ui/ChoiceCards';
import CodeField from '../ui/CodeField';
import CodeText from '../ui/CodeText';
import { useUid } from '../ui/uid';
import { QUESTION_TEXT, SOURCE_TEXT } from './texts';

/** How long typing in "Use another folder" waits before the folder is inspected (API addition A5). */
export const INSPECT_DELAY_MS = 600;

/** The folder the answers name, with what Runway found there (Found of the card "Code and runtime"). */
const Folder = ({ values, model, app, runtimes, showFound = true }) => {
    const labelId = useUid('wizard-folder');
    const typed = normalRoot(values.appRoot);
    const inspected = isObject(values.inspected) && normalRoot(values.inspected.appRoot) === typed ? values.inspected : null;
    let found = { state: 'ready', inspect: isObject(app.inspect) ? app.inspect : null, error: null };
    if (model.folder.unknown) {
        found = { state: 'loading', inspect: null, error: null };
    } else if (inspected) {
        found = { state: 'ready', inspect: inspected.inspect || null, error: inspected.error || null };
    }
    return (
        <div className="rw-stack" data-rw-wizard-folder="">
            {!values.otherFolder ? (
                <div className="rw-field">
                    <span className="rw-field__label" id={labelId}><Translate content="Wizard.review.folder" /></span>
                    <CodeText copy copyLabelledBy={labelId}>{typed}</CodeText>
                </div>
            ) : null}
            <FormFieldCheckbox name="otherFolder" label={<Translate content="Wizard.code.otherFolder" />} />
            {values.otherFolder ? (
                <CodeField
                    name="appRoot"
                    required
                    label={<Translate content="Domain.form.appRoot" />}
                    fullDescription={<Translate content="Domain.form.appRootHint" />}
                />
            ) : null}
            {/* A folder that does not exist yet: how the code gets in, and that the folder is created on save (once, not twice). */}
            {showFound && !(found.state === 'ready' && !found.error && isObject(found.inspect) && found.inspect.exists === false) ? (
                <Found state={found.state} inspect={found.inspect} error={found.error} runtimes={runtimes} />
            ) : null}
            {showFound && !model.folder.unknown && model.folder.empty ? (
                <p data-rw-wizard-howto=""><Translate content="Wizard.code.howTo" /></p>
            ) : null}
        </div>
    );
};

Folder.propTypes = {
    values: PropTypes.object.isRequired,
    model: PropTypes.object.isRequired,
    app: PropTypes.object.isRequired,
    runtimes: PropTypes.array.isRequired,
    showFound: PropTypes.bool,
};

/**
 * The Code step (docs/UI-REDESIGN.md section 4.4): where the code comes from, as a choice of three
 * cards (a native radio group: arrow keys and Space are the browser's).
 *
 * - My own code: the folder (with copy) and what Runway found there; an empty or missing folder
 *   says how the code gets in and that the folder is created on save. "Use another folder" shows
 *   the field; a typed folder is inspected again (api/app?app_root=, A5) once typing pauses, and the
 *   detection, the default commands and the suggestions follow it.
 * - A sample application: written into the default folder (api/app/sample writes nowhere else); a
 *   folder that is not empty lists its first files and needs "Overwrite existing files".
 * - A prebuilt binary or archive: the download URL (https), the SHA-256 checksum (optional,
 *   recommended), "Extract the archive", and the folder it goes into.
 */
const StepCode = ({ values, model, app, api, siteId, runtimes, onChange }) => {
    const translate = useTranslate();
    const typed = normalRoot(values.appRoot);
    const other = values.source !== 'sample' && values.otherFolder && typed !== '' && typed !== normalRoot(app.defaultAppRoot);
    const inspected = isObject(values.inspected) && normalRoot(values.inspected.appRoot) === typed;

    // Inspect a typed folder once typing pauses; the default folder is the page's own inspection.
    useEffect(() => {
        if (!other || inspected || !api || !siteId) {
            return undefined;
        }
        let current = true;
        const timer = setTimeout(() => {
            api.get('app', { site_id: siteId, app_root: typed }).then(answer => {
                if (current) {
                    onChange('inspected', {
                        appRoot: typed,
                        defaults: isObject(answer) && isObject(answer.defaults) ? answer.defaults : null,
                        inspect: isObject(answer) && isObject(answer.inspect) ? answer.inspect : null,
                    });
                }
            }, error => {
                if (current) {
                    const field = error && error.fieldErrors && error.fieldErrors.app_root ? [].concat(error.fieldErrors.app_root)[0] : null;
                    onChange('inspected', { appRoot: typed, defaults: null, inspect: null, error: field || translate('Card.source.inspectFailed') });
                }
            });
        }, INSPECT_DELAY_MS);
        return () => {
            current = false;
            clearTimeout(timer);
        };
    }, [typed, other, inspected]); // eslint-disable-line react-hooks/exhaustive-deps

    const option = id => ({ value: id, title: <Translate content={SOURCE_TEXT[id].title} />, lines: [<Translate key="text" content={SOURCE_TEXT[id].text} />] });
    const entries = model.folder.entries.length > 0;
    return (
        <div className="rw-stack rw-stack--loose" data-rw-wizard-step="code">
            <ChoiceCards
                legend={<Translate content={QUESTION_TEXT.code} />}
                legendHidden
                name="rw-wizard-source"
                value={values.source}
                onChange={next => onChange('source', next)}
                options={[option('own'), option('sample'), option('binary')]}
            />
            {values.source === 'own' ? <Folder values={values} model={model} app={app} runtimes={runtimes} /> : null}
            {values.source === 'sample' ? (
                <div className="rw-stack" data-rw-wizard-sample="">
                    <div className="rw-field">
                        <span className="rw-field__label"><Translate content="Wizard.review.folder" /></span>
                        <CodeText>{normalRoot(app.defaultAppRoot)}</CodeText>
                    </div>
                    {entries ? (
                        <div className="rw-stack">
                            <Found state="ready" inspect={app.inspect} runtimes={runtimes} />
                            <FormFieldCheckbox
                                name="force"
                                label={<Translate content="Domain.project.sampleForce" />}
                                description={<Translate content="Domain.project.sampleNotEmpty" />}
                            />
                        </div>
                    ) : null}
                </div>
            ) : null}
            {values.source === 'binary' ? (
                <div className="rw-stack" data-rw-wizard-binary="">
                    <CodeField name="url" required placeholder="https://" label={<Translate content="Domain.project.fetchUrl" />} />
                    <CodeField
                        name="sha256"
                        label={<Translate content="Domain.project.fetchSha256" />}
                        description={<Translate content="Domain.project.fetchSha256Hint" />}
                    />
                    <FormFieldCheckbox
                        name="extract"
                        label={<Translate content="Domain.project.fetchExtract" />}
                        description={<Translate content="Domain.project.fetchExtractHint" />}
                    />
                    <Folder values={values} model={model} app={app} runtimes={runtimes} showFound={false} />
                </div>
            ) : null}
        </div>
    );
};

StepCode.propTypes = {
    values: PropTypes.object.isRequired,
    model: PropTypes.object.isRequired,
    app: PropTypes.object.isRequired,
    api: PropTypes.object,
    siteId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    runtimes: PropTypes.array.isRequired,
    onChange: PropTypes.func.isRequired,
};

export default StepCode;
