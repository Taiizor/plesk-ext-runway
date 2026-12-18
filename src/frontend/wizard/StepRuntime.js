// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, FormFieldSelect, SelectOption, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { helperText, isObject, isolate, runtimeName } from '../lib/format';
import { useRouter } from '../lib/router';
import ChoiceCards from '../ui/ChoiceCards';
import DisabledReason from '../ui/DisabledReason';
import { icon } from '../ui/icons';
import InlineNotice from '../ui/InlineNotice';
import { useUid } from '../ui/uid';
import { QUESTION_TEXT, UNAVAILABLE_TEXT } from './texts';

/** "Install" next to a runtime without a toolchain (administrators): a sibling of the option, named by itself and the runtime. */
const InstallButton = ({ name, busyReason = null, onInstall }) => {
    const id = useUid('wizard-install');
    return (
        <span className="rw-wizard__install">
            <DisabledReason reason={busyReason}>
                <Button
                    className="rw-target"
                    id={id}
                    icon={icon('add')}
                    aria-labelledby={`${id} ${id}-name`}
                    onClick={onInstall}
                    data-rw-action="install-runtime"
                >
                    <Translate content="Home.runtime.action" />
                </Button>
            </DisabledReason>
            <span id={`${id}-name`} className="rw-visually-hidden">{name}</span>
        </span>
    );
};

InstallButton.propTypes = {
    name: PropTypes.node.isRequired,
    busyReason: PropTypes.node,
    onInstall: PropTypes.func.isRequired,
};

/** The build tools that the server lacks (api/app buildDeps: {name: found}). */
const missingTools = buildDeps => (isObject(buildDeps) ? Object.keys(buildDeps).filter(name => buildDeps[name] === false) : []);

/**
 * The Runtime step (docs/UI-REDESIGN.md sections 4.3 and 4.4): one option per runtime of
 * api/context (runtimeCards() of lib/wizard.js), detected and ready ones first, as a native radio
 * group; "Runway detected a Go project." with the facts as untranslated chips; an option shows
 * "Detected", "Ready: 1.27.4", or why it cannot be chosen ("Not in your plan", "Not installed" with
 * "Ask your administrator" for a customer, "No version on this server" with the helper's advice).
 * Such an option stays focusable and says why. An administrator gets "Install" next to a managed
 * runtime without a toolchain (`onInstall`: the install drawer of Toolchains, in place, so the
 * typed answers stay). Below the group: the version (installed ones; not for the sample, where the
 * helper picks one), the listen mode of the sample where the runtime can serve a Unix socket, and
 * for administrators the build tools the server lacks.
 */
const StepRuntime = ({ values, model, app, context, isAdmin, installBusy = null, onInstall = null, onChange }) => {
    const translate = useTranslate();
    const router = useRouter();
    const runtimes = Array.isArray(context.runtimes) ? context.runtimes : [];
    const metaOf = key => runtimes.filter(meta => isObject(meta) && meta.key === key)[0] || { key, label: key };
    const chosen = model.runtimeCards.filter(card => card.key === values.runtime)[0] || null;
    const detected = values.source !== 'sample' ? model.detected.filter(item => model.runtimeCards.some(card => card.key === item.key))[0] || null : null;
    const options = model.runtimeCards.map(card => {
        const meta = metaOf(card.key);
        const name = runtimeName(translate, meta);
        const lines = [];
        if (card.detected) {
            lines.push(<Translate key="detected" content="Domain.project.detected" />);
        }
        if (card.available && card.kind !== 'none' && card.versions.length) {
            const shown = (card.key === values.runtime && card.versions.filter(item => item.id === values.toolchain)[0]) || card.versions[0];
            lines.push(<Translate key="ready" content="Wizard.runtime.ready" params={{ version: isolate(shown.label) }} />);
        }
        let reason = null;
        if (!card.available) {
            // One line each; the spaces between them keep the sentences apart where the reason is read as one text.
            reason = [<span key="status" className="rw-choice__line"><Translate content={UNAVAILABLE_TEXT[card.reason]} /></span>];
            if (card.reason === 'notInstalled' && !isAdmin) {
                reason.push(' ', <span key="ask" className="rw-choice__line"><Translate content="Ui.askAdmin" /></span>);
            }
            if (card.reason === 'noVersion' && (card.installHelpKey || card.installHelp)) {
                reason.push(' ', <span key="help" className="rw-choice__line">{helperText(translate, card.installHelpKey, null, card.installHelp)}</span>);
            }
        }
        return {
            value: card.key,
            title: name,
            lines,
            unavailableReason: reason,
            sibling: card.canInstall && onInstall ? <InstallButton name={name} busyReason={installBusy} onInstall={() => onInstall(card.key)} /> : null,
        };
    });
    const showVersion = Boolean(chosen && chosen.available && chosen.kind !== 'none' && values.source !== 'sample' && chosen.versions.length);
    const missing = isAdmin && chosen && chosen.supportsBuild && values.source !== 'binary' ? missingTools(app.buildDeps) : [];
    return (
        <div className="rw-stack rw-stack--loose" data-rw-wizard-step="runtime">
            {detected ? (
                <div className="rw-stack rw-stack--tight" data-rw-wizard-detected="">
                    <p><Translate content="Card.source.detected" params={{ runtime: runtimeName(translate, metaOf(detected.key)) }} /></p>
                    {detected.facts.length ? (
                        <ul className="rw-chips" role="list">
                            {detected.facts.map(fact => <li key={fact} className="rw-chip" dir="ltr" lang="en" translate="no">{fact}</li>)}
                        </ul>
                    ) : null}
                </div>
            ) : null}
            <ChoiceCards
                legend={<Translate content={QUESTION_TEXT.runtime} />}
                legendHidden
                name="rw-wizard-runtime"
                value={values.runtime || null}
                onChange={next => onChange('runtime', next)}
                options={options}
            />
            {showVersion ? (
                <FormFieldSelect
                    name="toolchain"
                    size="fill"
                    label={<Translate content={chosen.kind === 'detected' ? 'Domain.form.interpreter' : 'Toolchains.columnVersion'} />}
                >
                    {chosen.versions.map(item => <SelectOption key={item.id} value={item.id}>{isolate(item.label)}</SelectOption>)}
                </FormFieldSelect>
            ) : null}
            {values.source === 'sample' && chosen && chosen.available && chosen.unix ? (
                <ChoiceCards
                    legend={<Translate content="Domain.form.listen" />}
                    name="rw-wizard-sample-listen"
                    value={values.listen === 'unix' ? 'unix' : 'tcp'}
                    description={<Translate content="Domain.form.listenHint" />}
                    onChange={next => onChange('listen', next)}
                    options={[
                        { value: 'tcp', title: <Translate content="Domain.form.listenTcp" /> },
                        { value: 'unix', title: <Translate content="Domain.form.listenUnix" /> },
                    ]}
                />
            ) : null}
            {missing.length ? (
                <InlineNotice
                    intent="warning"
                    title={<Translate content="Home.server.buildToolsMissing" params={{ names: isolate(missing.join(', ')) }} />}
                    actions={(
                        <Button className="rw-target" onClick={() => router && router.go('/settings?card=build-tools')} data-rw-action="build-tools">
                            <Translate content="Server.setup.buildTools" />
                        </Button>
                    )}
                />
            ) : null}
        </div>
    );
};

StepRuntime.propTypes = {
    values: PropTypes.object.isRequired,
    model: PropTypes.object.isRequired,
    app: PropTypes.object.isRequired,
    context: PropTypes.object.isRequired,
    isAdmin: PropTypes.bool.isRequired,
    installBusy: PropTypes.node,
    onInstall: PropTypes.func,
    onChange: PropTypes.func.isRequired,
};

export default StepRuntime;
