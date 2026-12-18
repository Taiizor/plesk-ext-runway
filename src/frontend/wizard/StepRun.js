// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Section, Select, SelectOption, Text, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { normalDocumentRoot } from '../lib/documentRoot';
import { isObject, isolate } from '../lib/format';
import ChoiceCards from '../ui/ChoiceCards';
import CodeField from '../ui/CodeField';
import { useUid } from '../ui/uid';
import { MODE_TEXT } from './texts';

const text = value => (value === null || value === undefined ? '' : String(value));
const MORE = ['listen', 'healthPath'];

/**
 * The Run step (docs/UI-REDESIGN.md section 4.4), for "my own code" and the prebuilt binary (a
 * sample brings its own commands): the framework preset (where the runtime has presets), the start
 * command (required, prefilled with the helper's project-aware default; empty with the hint to type
 * it where none is known), the build command (where the runtime builds), what the domain serves
 * (the whole website, one URL path, nothing: a background worker), the document root the helper
 * suggests for the whole website and a URL path ("Use it" opens the field with the suggestion and
 * "Keep the current value" closes it again; an empty field changes nothing), and under "More
 * options" the listen mode and the health check path. The commands follow the runtime, the listen mode and the serve mode until they
 * are edited (changeValues() of lib/wizard.js, the rule of lib/follow.js).
 */
const StepRun = ({ values, model, app, errors = {}, onChange }) => {
    const translate = useTranslate();
    const presetLabel = useUid('wizard-preset');
    const [more, setMore] = useState(() => MORE.some(field => errors[field]) || values.listen === 'unix' || text(values.healthPath) !== '');
    const worker = values.mode === 'worker';
    const defaults = model.defaults;
    const allowed = app.documentRootAllowed === true;
    const suggestions = isObject(app.documentRootSuggestions) && Array.isArray(app.documentRootSuggestions[values.runtime]) ? app.documentRootSuggestions[values.runtime] : [];
    const suggestion = !worker && typeof suggestions[0] === 'string' && suggestions[0] !== '' ? suggestions[0] : null;
    const chosenRoot = normalDocumentRoot(values.documentRoot);
    const moreOpen = more || MORE.some(field => errors[field]);
    // The document root field stays once it was opened ("Use it", a restored answer, an error of the
    // server), whatever is typed into it: emptying it to type another folder never takes it away.
    // "Keep the current value" closes it explicitly; the focus follows both ways.
    const [rootOpen, setRootOpen] = useState(() => chosenRoot !== '' || Boolean(errors.documentRoot));
    const rootBox = useRef(null);
    const rootFocus = useRef(null);
    const keepId = useUid('wizard-keep-root');
    if (rootOpen && !suggestion) {
        // A background worker (or a runtime without a suggestion) has no document root to choose.
        setRootOpen(false);
    }
    const fieldOpen = rootOpen || chosenRoot !== '';
    useEffect(() => {
        const target = rootFocus.current;
        rootFocus.current = null;
        const node = target && rootBox.current
            ? rootBox.current.querySelector(target === 'field' ? 'input[name="documentRoot"]' : '[data-rw-action="use-suggested-root"]')
            : null;
        if (node) {
            node.focus();
        }
    }, [fieldOpen]);
    const openRoot = () => {
        rootFocus.current = 'field';
        setRootOpen(true);
        onChange('documentRoot', suggestion);
    };
    const keepRoot = () => {
        rootFocus.current = 'use';
        setRootOpen(false);
        onChange('documentRoot', '');
    };
    return (
        <div className="rw-stack rw-stack--loose" data-rw-wizard-step="run">
            <div className="rw-stack">
                {defaults.presets.length ? (
                    <div className="rw-field" data-rw-presets="">
                        <span className="rw-field__label" id={presetLabel}><Translate content="Card.commands.preset" /></span>
                        <Select
                            size="fill"
                            aria-labelledby={presetLabel}
                            value={text(values.preset) || undefined}
                            placeholder={translate('Domain.form.frameworkPresetPlaceholder')}
                            onChange={next => onChange('preset', next)}
                        >
                            {defaults.presets.map(preset => <SelectOption key={preset.id} value={preset.id}>{preset.label}</SelectOption>)}
                        </Select>
                    </div>
                ) : null}
                <CodeField
                    name="startCmd"
                    required
                    label={<Translate content="Domain.form.startCmd" />}
                    description={text(defaults.startCmd).trim() === '' && text(values.startCmd).trim() === ''
                        ? <Translate content="Domain.form.useDefaultsNone" />
                        : <Translate content={worker ? 'Domain.form.startCmdWorkerHint' : 'Domain.form.startCmdHint'} />}
                />
                {defaults.supportsBuild ? (
                    <CodeField
                        name="buildCmd"
                        multiline
                        rows={2}
                        label={<Translate content="Domain.form.buildCmd" />}
                        description={<Translate content="Domain.form.buildCmdHint" />}
                    />
                ) : null}
            </div>
            <ChoiceCards
                legend={<Translate content="Wizard.run.serves" />}
                name="rw-wizard-mode"
                value={values.mode}
                description={<Translate content="Domain.form.modeHint" />}
                onChange={next => onChange('mode', next)}
                options={['web', 'path', 'worker'].map(mode => ({ value: mode, title: <Translate content={MODE_TEXT[mode]} /> }))}
            />
            {values.mode === 'path' ? (
                <CodeField
                    name="mountPath"
                    required
                    placeholder="/api"
                    label={<Translate content="Domain.form.mountPath" />}
                    description={<Translate content="Domain.form.mountPathHint" />}
                />
            ) : null}
            {suggestion && allowed ? (
                <div ref={rootBox} data-rw-wizard-docroot-box="">
                    {fieldOpen ? (
                        <div className="rw-stack rw-stack--tight" data-rw-wizard-docroot="field">
                            <CodeField
                                name="documentRoot"
                                placeholder="httpdocs"
                                label={<Translate content="Domain.form.documentRoot" />}
                                fullDescription={<Translate content="Domain.form.documentRootHint" />}
                            />
                            <span className="rw-cluster">
                                <Button ghost className="rw-target" id={keepId} aria-labelledby={`${keepId} ${keepId}-field`} onClick={keepRoot} data-rw-action="keep-document-root">
                                    <Translate content="Save.keepCurrent" />
                                </Button>
                                <span id={`${keepId}-field`} className="rw-visually-hidden"><Translate content="Domain.form.documentRoot" /></span>
                            </span>
                        </div>
                    ) : (
                        <div className="rw-cluster" data-rw-wizard-docroot="">
                            <span><Translate content="Domain.form.documentRootSuggestion" params={{ path: isolate(suggestion) }} /></span>
                            <Button ghost className="rw-target" onClick={openRoot} data-rw-action="use-suggested-root">
                                <Translate content="Domain.form.documentRootUseSuggestion" />
                            </Button>
                        </div>
                    )}
                </div>
            ) : null}
            {suggestion && !allowed ? (
                <p className="rw-secondary" data-rw-wizard-docroot="readonly">
                    <Translate content="Domain.form.documentRootSuggestion" params={{ path: isolate(suggestion) }} />
                    {' '}
                    <Text intent="muted"><Translate content="Domain.form.documentRootReadOnly" /></Text>
                </p>
            ) : null}
            {!worker ? (
                <Section title={<Translate content="Card.web.more" />} collapsible collapsed={!moreOpen} onToggle={collapsed => setMore(!collapsed)}>
                    <div className="rw-stack">
                        <ChoiceCards
                            legend={<Translate content="Domain.form.listen" />}
                            name="rw-wizard-listen"
                            value={values.listen === 'unix' ? 'unix' : 'tcp'}
                            description={<Translate content="Domain.form.listenHint" />}
                            onChange={next => onChange('listen', next)}
                            options={[
                                { value: 'tcp', title: <Translate content="Domain.form.listenTcp" /> },
                                {
                                    value: 'unix',
                                    title: <Translate content="Domain.form.listenUnix" />,
                                    unavailableReason: defaults.unix ? null : <Translate content="Domain.form.listenUnixUnsupported" />,
                                },
                            ]}
                        />
                        <CodeField
                            name="healthPath"
                            placeholder="/healthz"
                            label={<Translate content="Domain.form.healthPath" />}
                            description={<Translate content="Domain.form.healthPathHint" />}
                        />
                    </div>
                </Section>
            ) : null}
        </div>
    );
};

StepRun.propTypes = {
    values: PropTypes.object.isRequired,
    model: PropTypes.object.isRequired,
    app: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
};

export default StepRun;
