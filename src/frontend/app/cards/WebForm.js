// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, FormFieldCheckbox, Section, Text, Translate } from '@plesk/plesk-ext-sdk';
import { listenFor } from '../../lib/follow';
import { isObject, isolate, unixSupported } from '../../lib/format';
import { normalDocumentRoot } from '../../lib/documentRoot';
import ChoiceCards from '../../ui/ChoiceCards';
import CodeField from '../../ui/CodeField';
import NumberField from '../../ui/NumberField';
import Reach from './Reach';

const text = value => (value === null || value === undefined ? '' : String(value));
const MORE = ['proxyTimeout', 'proxyBuffering'];

/** The messages of a field's errors (the library Form's shape {key: message}) for ChoiceCards, or null. */
const choiceError = errors => {
    const messages = errors && typeof errors === 'object' ? Object.keys(errors).map(key => errors[key]).filter(Boolean) : [];
    return messages.length ? messages.map((message, index) => <span key={index} className="rw-choices__message">{message}</span>) : null;
};

/**
 * The drawer of "Web access" (card `web`, docs/UI-REDESIGN.md sections 3.3 and 5.6): what the
 * domain serves (the whole website, a URL path, or nothing: a background worker), what the
 * application listens on (a TCP port, or a Unix socket where its runtime can), how it is reached
 * now, the document root and the static paths, and under "More options" the proxy timeout and
 * buffering.
 *
 * - Choosing "background worker" takes the listener away; leaving it gives back a TCP port (or the
 *   socket the runtime defaults to). The default commands of the new mode are proposals of the
 *   drawer ("Also changes"), never changed silently.
 * - The document root is Plesk's setting: it can be changed here where the user may change the
 *   domain's hosting settings, with the suggestion of the inspection; otherwise it is text. One
 *   inside the application root gets the note that Runway makes the files there readable for the
 *   web server (after builds and downloads, a change here, and the periodic check; README,
 *   "Static files and the document root").
 * - Static paths are one URL prefix per line.
 */
const WebForm = ({ values, errors = {}, onChange, ctx, readOnly = false }) => {
    const [more, setMore] = useState(() => MORE.some(field => errors[field]));
    const mode = values.mode === 'worker' || values.listen === 'none' ? 'worker' : (values.mode === 'path' ? 'path' : 'web');
    const worker = mode === 'worker';
    const runtime = text(ctx.config.runtime);
    const unix = unixSupported(ctx.defaults, runtime, ctx.config.toolchain);
    const chooseMode = next => {
        onChange('mode', next);
        if (next === 'worker') {
            onChange('listen', 'none');
        } else if (values.listen === 'none' || !values.listen) {
            onChange('listen', listenFor(ctx, { ...values, mode: next, listen: null, runtime, toolchain: ctx.config.toolchain }));
        }
    };
    const allowed = ctx.app.documentRootAllowed === true;
    const current = isObject(ctx.app.domain) ? text(ctx.app.domain.documentRoot) : '';
    const suggestions = isObject(ctx.app.documentRootSuggestions) && Array.isArray(ctx.app.documentRootSuggestions[runtime])
        ? ctx.app.documentRootSuggestions[runtime] : [];
    const suggestion = allowed && typeof suggestions[0] === 'string' && suggestions[0] !== normalDocumentRoot(values.documentRoot) ? suggestions[0] : null;
    const moreOpen = more || MORE.some(field => errors[field]);
    // Strictly inside the application root (the helper's rule): builds write files that only the
    // subscription can read, and Runway opens them for the web server.
    const appRoot = normalDocumentRoot(ctx.config.appRoot);
    const rootInApp = appRoot !== '' && normalDocumentRoot(values.documentRoot).indexOf(`${appRoot}/`) === 0;
    return (
        <div className="rw-stack" data-rw-form="web">
            <ChoiceCards
                legend={<Translate content="Domain.form.mode" />}
                name="rw-web-mode"
                value={mode}
                description={<Translate content="Domain.form.modeHint" />}
                error={choiceError(errors.mode)}
                onChange={readOnly ? () => null : chooseMode}
                options={[
                    { value: 'web', title: <Translate content="Domain.form.modeWeb" /> },
                    { value: 'path', title: <Translate content="Domain.form.modePath" /> },
                    { value: 'worker', title: <Translate content="Domain.form.modeWorker" /> },
                ]}
            />
            {mode === 'path' ? (
                <CodeField
                    name="mountPath"
                    required
                    disabled={readOnly}
                    placeholder="/api"
                    label={<Translate content="Domain.form.mountPath" />}
                    description={<Translate content="Domain.form.mountPathHint" />}
                />
            ) : null}
            {!worker ? (
                <ChoiceCards
                    legend={<Translate content="Domain.form.listen" />}
                    name="rw-web-listen"
                    value={values.listen === 'unix' ? 'unix' : 'tcp'}
                    description={<Translate content="Domain.form.listenHint" />}
                    error={choiceError(errors.listen)}
                    onChange={next => (readOnly ? null : onChange('listen', next))}
                    options={[
                        { value: 'tcp', title: <Translate content="Domain.form.listenTcp" /> },
                        {
                            value: 'unix',
                            title: <Translate content="Domain.form.listenUnix" />,
                            unavailableReason: unix ? null : <Translate content="Domain.form.listenUnixUnsupported" />,
                        },
                    ]}
                />
            ) : null}
            {!worker ? <Reach ctx={ctx} /> : null}
            {!worker ? (
                allowed ? (
                    <CodeField
                        name="documentRoot"
                        disabled={readOnly}
                        placeholder="httpdocs"
                        label={<Translate content="Domain.form.documentRoot" />}
                        fullDescription={rootInApp ? (
                            <span className="rw-field-help rw-field-help--paragraphs">
                                <span className="rw-field-help__part"><Translate content="Domain.form.documentRootHint" /></span>
                                <span className="rw-field-help__part" data-rw-readable-note=""><Translate content="Domain.form.documentRootBuildChmod" /></span>
                            </span>
                        ) : <Translate content="Domain.form.documentRootHint" />}
                        description={(suggestion || mode === 'path') ? (
                            <span className="rw-field-help">
                                {mode === 'path' ? <span className="rw-field-help__part"><Text intent="warning"><Translate content="Domain.form.documentRootPathMode" /></Text></span> : null}
                                {suggestion ? (
                                    <span className="rw-field-help__part rw-cluster">
                                        <Translate content="Domain.form.documentRootSuggestion" params={{ path: isolate(suggestion) }} />
                                        <Button ghost className="rw-target" onClick={() => onChange('documentRoot', suggestion)} data-rw-action="use-suggested-root">
                                            <Translate content="Domain.form.documentRootUseSuggestion" />
                                        </Button>
                                    </span>
                                ) : null}
                            </span>
                        ) : null}
                    />
                ) : (
                    <div className="rw-field" data-rw-document-root="">
                        <span className="rw-field__label"><Translate content="Domain.form.documentRoot" /></span>
                        <bdi className="rw-code" dir="ltr" lang="en" translate="no">{current || 'httpdocs'}</bdi>
                        <span className="rw-secondary"><Translate content="Domain.form.documentRootReadOnly" /></span>
                    </div>
                )
            ) : null}
            {!worker ? (
                <CodeField
                    name="staticPaths"
                    multiline
                    rows={3}
                    disabled={readOnly}
                    placeholder={'/assets\n/images'}
                    label={<Translate content="Domain.form.staticPaths" />}
                    fullDescription={<Translate content="Domain.form.staticPathsHint" />}
                    description={(
                        <Translate
                            content="Domain.form.staticPathsExample"
                            params={{ prefix: isolate('/assets'), url: isolate('/assets/app.css'), file: isolate('assets/app.css') }}
                        />
                    )}
                />
            ) : null}
            {!worker ? (
                <Section title={<Translate content="Card.web.more" />} collapsible collapsed={!moreOpen} onToggle={collapsed => setMore(!collapsed)}>
                    <NumberField
                        name="proxyTimeout"
                        disabled={readOnly}
                        label={<Translate content="Domain.form.proxyTimeout" />}
                        description={<Translate content="Domain.form.proxyTimeoutHint" />}
                    />
                    <FormFieldCheckbox
                        name="proxyBuffering"
                        disabled={readOnly}
                        label={<Translate content="Domain.form.proxyBuffering" />}
                        description={<Translate content="Domain.form.proxyBufferingHint" />}
                    />
                </Section>
            ) : null}
        </div>
    );
};

WebForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default WebForm;
