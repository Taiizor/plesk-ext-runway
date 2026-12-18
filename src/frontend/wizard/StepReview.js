// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { isObject, isolate, runtimeName } from '../lib/format';
import { normalRoot, urlPath } from '../lib/wizard';
import CodeText from '../ui/CodeText';
import InlineNotice from '../ui/InlineNotice';
import KeyValueList from '../ui/KeyValueList';
import { useUid } from '../ui/uid';
import { addLimitText } from '../home/texts';
import { EFFECT_TEXT, MODE_TEXT, SOURCE_TEXT, STEP_TEXT } from './texts';

const text = value => (value === null || value === undefined ? '' : String(value));

/** A value of the summary with "Change", which opens the step that holds it; the button is named by itself and the row. */
const Changeable = ({ label, step, onChange, children }) => {
    const id = useUid('wizard-change');
    return (
        <span className="rw-wizard__value">
            <span className="rw-wizard__value-text">{children}</span>
            {step ? (
                <span className="rw-wizard__change">
                    <Button ghost className="rw-target" id={id} aria-labelledby={`${id} ${id}-row`} onClick={() => onChange(step)} data-rw-action="change-step" data-rw-change={step}>
                        <Translate content="Wizard.review.change" />
                    </Button>
                    <span id={`${id}-row`} className="rw-visually-hidden">{label}</span>
                </span>
            ) : null}
        </span>
    );
};

Changeable.propTypes = {
    label: PropTypes.node.isRequired,
    step: PropTypes.string,
    onChange: PropTypes.func.isRequired,
    children: PropTypes.node,
};

/**
 * The Review step (docs/UI-REDESIGN.md sections 4.4 and 4.7): the answers as a summary (domain,
 * code, folder, runtime and version, commands, what the domain serves), each with "Change" where a
 * step holds it, and the effect in one sentence above the two buttons of the bar ("Deploy
 * application", "Save without starting"; their order is the model's). With the application limit
 * reached the notice of the preflight stands here too, and only "Save without starting" is left.
 */
const StepReview = ({ values, model, app, context, domainName, steps, onStep }) => {
    const translate = useTranslate();
    const shown = id => steps.indexOf(id) !== -1;
    const at = id => (shown(id) ? id : null);
    const meta = (Array.isArray(context.runtimes) ? context.runtimes : []).filter(item => isObject(item) && item.key === values.runtime)[0] || null;
    const card = model.runtimeCards.filter(item => item.key === values.runtime)[0] || null;
    const version = card && values.source !== 'sample' ? card.versions.filter(item => item.id === values.toolchain)[0] : null;
    const sample = values.source === 'sample';
    const row = (key, label, value, step) => ({
        key,
        label: <Translate content={label} />,
        value: <Changeable label={<Translate content={label} />} step={at(step)} onChange={onStep}>{value}</Changeable>,
    });
    const code = value => (text(value).trim() === '' ? <Translate content="Ui.notAvailable" /> : <CodeText>{text(value).trim()}</CodeText>);
    const items = [
        row('domain', STEP_TEXT.domain, <bdi>{domainName}</bdi>, 'domain'),
        row('code', STEP_TEXT.code, (
            <span className="rw-stack rw-stack--tight">
                <Translate content={SOURCE_TEXT[values.source].title} />
                {values.source === 'binary' ? <CodeText>{text(values.url).trim()}</CodeText> : null}
            </span>
        ), 'code'),
        row('folder', 'Wizard.review.folder', <CodeText>{normalRoot(sample ? app.defaultAppRoot : values.appRoot)}</CodeText>, 'code'),
        // The version's label names the runtime already ("Go 1.27.4"); without a version, the runtime's name.
        row('runtime', 'Domain.form.runtime', (
            <span>{version ? isolate(version.label) : (meta ? runtimeName(translate, meta) : isolate(values.runtime))}</span>
        ), 'runtime'),
        !sample && model.defaults.supportsBuild ? row('build', 'Domain.form.buildCmd', code(values.buildCmd), 'run') : null,
        !sample ? row('start', 'Domain.form.startCmd', code(values.startCmd), 'run') : null,
        // A URL path is named by itself (the option's label carries an example: "Only a URL path (e.g. /api)").
        !sample ? row('serves', 'Wizard.review.serves', (
            values.mode === 'path'
                ? <CodeText>{urlPath(values.mountPath)}</CodeText>
                : <span><Translate content={MODE_TEXT[values.mode] || MODE_TEXT.web} /></span>
        ), 'run') : null,
    ].filter(Boolean);
    // A folder, written as one (a subdomain's folder is named like the subdomain: "sub.example.com/").
    const documentRoot = `${(isObject(app.domain) && text(app.domain.documentRoot) !== '' ? text(app.domain.documentRoot) : 'httpdocs').replace(/\/+$/, '')}/`;
    const domain = isolate(domainName);
    return (
        <div className="rw-stack rw-stack--loose" data-rw-wizard-step="review">
            <div className="rw-wizard__summary" data-rw-wizard-summary="">
                <KeyValueList items={items} />
            </div>
            {model.preflight.limitReached ? (
                <InlineNotice intent="warning" title={<Translate {...addLimitText(false, model.preflight.limit)} />} />
            ) : null}
            <div data-rw-wizard-effect={model.review.effect}>
                <InlineNotice intent="info">
                    <Translate content={EFFECT_TEXT[model.review.effect]} params={{ domain, root: isolate(documentRoot), path: isolate(urlPath(values.mountPath)) }} />
                </InlineNotice>
            </div>
        </div>
    );
};

StepReview.propTypes = {
    values: PropTypes.object.isRequired,
    model: PropTypes.object.isRequired,
    app: PropTypes.object.isRequired,
    context: PropTypes.object.isRequired,
    domainName: PropTypes.string.isRequired,
    steps: PropTypes.arrayOf(PropTypes.string).isRequired,
    onStep: PropTypes.func.isRequired,
};

export default StepReview;
