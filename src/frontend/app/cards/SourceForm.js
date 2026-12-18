// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect } from 'react';
import PropTypes from 'prop-types';
import { FormField, FormFieldSelect, Select, SelectOption, Text, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { pickToolchain } from '../../lib/follow';
import { INSPECTED } from '../../lib/cardSave';
import { documentRootOf } from '../../lib/cards';
import { helperText, isObject, isolate, runtimeName } from '../../lib/format';
import CodeField from '../../ui/CodeField';
import Found from './Found';

/** How long typing in the application root waits before the folder is inspected (API addition A5). */
const INSPECT_DELAY_MS = 600;

const text = value => (value === null || value === undefined ? '' : String(value));
const normalRoot = value => text(value).split('\\').join('/').replace(/^[ /]+|[ /]+$/g, '');

/**
 * The runtimes of the select: every runtime of api/context; for a customer whose plan allows only
 * some, the others are unavailable with the reason in their name ("Ruby (not in your plan)"),
 * except the one the application has now.
 */
const runtimeOptions = (ctx, translate, current) => {
    const policy = isObject(ctx.app.planPolicy) && Array.isArray(ctx.app.planPolicy.allowedRuntimes) ? ctx.app.planPolicy.allowedRuntimes : null;
    const options = ctx.runtimes.filter(meta => isObject(meta) && typeof meta.key === 'string').map(meta => {
        const allowed = ctx.isAdmin || !policy || policy.indexOf(meta.key) !== -1 || meta.key === current;
        const name = runtimeName(translate, meta);
        return { key: meta.key, allowed, label: allowed ? name : translate('Card.source.notInPlan', { runtime: name }) };
    });
    if (current && !options.some(option => option.key === current)) {
        options.push({ key: current, allowed: true, label: isolate(current) });
    }
    return options;
};

/** The toolchains of a runtime as options, the configured one marked when it is not installed. */
const toolchainOptions = (ctx, runtime, current) => {
    const installed = Array.isArray(ctx.toolchains[runtime]) ? ctx.toolchains[runtime] : [];
    const options = installed.filter(isObject).map(item => ({ id: String(item.id), label: text(item.label || item.id), missing: false }));
    if (current && !options.some(option => option.id === current)) {
        options.push({ id: current, label: current, missing: true });
    }
    return options;
};

/**
 * The drawer of "Code and runtime" (card `source`, docs/UI-REDESIGN.md section 3.3): the runtime,
 * its toolchain (or interpreter) and the application root, with "What Runway found" in the folder.
 *
 * - Choosing another runtime picks a toolchain it has installed (the current one where it can).
 * - The application root warns while it lies inside a document root, whose files the web server
 *   hands out (the stored root also with its symbolic links resolved by the server).
 * - A typed root is inspected again (api/app?app_root=, A5) once typing pauses: what Runway found
 *   there, and the default commands the "Also changes" block proposes, are that folder's. The
 *   answer lives in the form under INSPECTED (lib/cardSave.js), never in a field that is sent.
 */
const SourceForm = ({ values, onChange, ctx, readOnly = false }) => {
    const translate = useTranslate();
    const runtime = text(values.runtime);
    const meta = ctx.runtimes.filter(item => isObject(item) && item.key === runtime)[0] || null;
    const kind = (meta && meta.toolchain) || 'managed';
    const typed = normalRoot(values.appRoot);
    const stored = normalRoot(ctx.storedAppRoot);
    const inspected = isObject(values[INSPECTED]) && values[INSPECTED].appRoot === typed ? values[INSPECTED] : null;
    const other = typed !== '' && typed !== stored;

    // Inspect a typed folder once typing pauses; the stored one is the page's own inspection.
    const api = ctx.api || null;
    useEffect(() => {
        if (!other || inspected || !api || !ctx.siteId) {
            return undefined;
        }
        let current = true;
        const timer = setTimeout(() => {
            api.get('app', { site_id: ctx.siteId, app_root: typed }).then(answer => {
                if (current) {
                    onChange(INSPECTED, {
                        appRoot: typed,
                        defaults: isObject(answer) && isObject(answer.defaults) ? answer.defaults : null,
                        inspect: isObject(answer) && isObject(answer.inspect) ? answer.inspect : null,
                        documentRoot: isObject(answer) && isObject(answer.appRootDocumentRoot) ? answer.appRootDocumentRoot : null,
                    });
                }
            }, error => {
                if (current) {
                    const field = error && error.fieldErrors && error.fieldErrors.app_root ? [].concat(error.fieldErrors.app_root)[0] : null;
                    onChange(INSPECTED, { appRoot: typed, error: field || translate('Card.source.inspectFailed') });
                }
            });
        }, INSPECT_DELAY_MS);
        return () => {
            current = false;
            clearTimeout(timer);
        };
    }, [typed, other, Boolean(inspected)]); // eslint-disable-line react-hooks/exhaustive-deps

    const options = runtimeOptions(ctx, translate, text(ctx.config.runtime));
    const chains = toolchainOptions(ctx, runtime, text(values.toolchain));
    const installed = chains.filter(option => !option.missing).length;
    let toolchainHint = <Translate content="Domain.form.toolchainHint" />;
    if (!installed) {
        toolchainHint = <Translate content={kind === 'detected' ? 'Domain.form.toolchainNoneDetected' : 'Domain.form.toolchainNoneInstalled'} />;
    }

    // The document root the folder lies in: what is typed, as text; the stored folder (or the
    // inspected one) also with its symbolic links resolved by the server.
    let exposed = documentRootOf(typed, ctx.app.documentRoots);
    if (!exposed && !other && isObject(ctx.app.appRootDocumentRoot)) {
        exposed = ctx.app.appRootDocumentRoot;
    }
    if (!exposed && inspected && isObject(inspected.documentRoot)) {
        exposed = inspected.documentRoot;
    }
    let found = { state: 'ready', inspect: ctx.inspect, error: null };
    if (other) {
        found = inspected ? { state: 'ready', inspect: inspected.inspect || null, error: inspected.error || null } : { state: 'loading', inspect: null, error: null };
    }

    return (
        <div className="rw-stack" data-rw-form="source">
            <FormField name="runtime" label={<Translate content="Domain.form.runtime" />} description={meta && meta.hint ? helperText(translate, meta.hint_key, null, meta.hint) : null}>
                {({ getId, getValue, setValue, isDisabled }) => (
                    <Select
                        id={getId()}
                        size="fill"
                        value={getValue()}
                        disabled={readOnly || isDisabled()}
                        onChange={next => {
                            setValue(next);
                            onChange('toolchain', pickToolchain(ctx.toolchains, next, text(values.toolchain)));
                        }}
                    >
                        {options.map(option => (
                            <SelectOption key={option.key} value={option.key} disabled={!option.allowed}>{option.label}</SelectOption>
                        ))}
                    </Select>
                )}
            </FormField>
            {kind !== 'none' ? (
                <FormFieldSelect
                    name="toolchain"
                    size="fill"
                    label={<Translate content={kind === 'detected' ? 'Domain.form.interpreter' : 'Domain.form.toolchain'} />}
                    description={toolchainHint}
                    disabled={readOnly}
                >
                    {chains.map(option => (
                        <SelectOption key={option.id} value={option.id}>
                            {option.missing ? translate('Domain.form.toolchainMissing', { version: isolate(option.id) }) : isolate(option.label)}
                        </SelectOption>
                    ))}
                </FormFieldSelect>
            ) : null}
            <CodeField
                name="appRoot"
                label={<Translate content="Domain.form.appRoot" />}
                required
                disabled={readOnly}
                fullDescription={<Translate content="Domain.form.appRootHint" />}
                description={exposed ? (
                    <Text intent="warning" data-rw-exposed="">
                        <Translate
                            content="Domain.form.appRootInDocroot"
                            params={{
                                domain: isolate(text(exposed.domain)),
                                path: isolate(text(exposed.path)),
                                file: isolate(runtime === 'dotnet' ? 'appsettings.json' : '.env'),
                                suggestion: isolate(text(ctx.app.defaultAppRoot) || 'apps'),
                            }}
                        />
                    </Text>
                ) : null}
            />
            <Found state={found.state} inspect={found.inspect} error={found.error} runtimes={ctx.runtimes} />
        </div>
    );
};

SourceForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default SourceForm;
