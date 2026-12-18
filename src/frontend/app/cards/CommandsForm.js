// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Select, SelectOption, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { applyPreset } from '../../lib/follow';
import { PRESET } from '../../lib/cardSave';
import { isObject, isolate, runtimeDefaults } from '../../lib/format';
import { frameworkPreset, frameworkPresets } from '../../lib/presets';
import CodeField from '../../ui/CodeField';
import { useUid } from '../../ui/uid';
import { CommandPreview } from './parts';

const text = value => (value === null || value === undefined ? '' : String(value));

/** A held key repeats: its repeats do not press the button that took the focus from the one it pressed. */
const ignoreRepeat = event => {
    if (event && event.repeat) {
        event.preventDefault();
    }
};

/**
 * The drawer of "Build and start commands" (card `commands`, docs/UI-REDESIGN.md section 3.3): the
 * build command (not for a runtime without builds), the start command, "Use the default commands
 * of this runtime" and the framework presets of the runtime.
 *
 * - "Use the default commands" changes nothing at once: "These values change:" lists the commands
 *   that differ from the runtime's defaults, with their current and their new value, and "Use these
 *   values" fills them in (F142). Without a known default start command, or with the defaults in
 *   the fields already, it says so instead.
 * - A preset fills the commands at once and says so; its static paths and health check path are
 *   proposals for the other cards ("Also changes" of the drawer: PRESET of lib/cardSave.js).
 * - "Undo" puts back what the fields held before the defaults or the preset, until the save.
 *   The focus follows the buttons that go (section 5.6): "Use these values" to "Undo", "Undo" to
 *   "Use the default commands" (or the preset), never to the document.
 */
const CommandsForm = ({ values, onChange, ctx, readOnly = false }) => {
    const translate = useTranslate();
    const presetLabel = useUid('preset');
    const appliedId = useUid('commands-applied');
    const runtime = text(ctx.config.runtime);
    const meta = ctx.runtimes.filter(item => isObject(item) && item.key === runtime)[0] || null;
    const supportsBuild = !meta || meta.supports_build !== false;
    const worker = ctx.worker;
    const presets = frameworkPresets(runtime);
    // "defaults": the preview is open; {kind, name, values}: what the fields held before.
    const [preview, setPreview] = useState(false);
    const [undo, setUndo] = useState(null);
    const focusNext = useRef(null);
    const root = useRef(null);
    useEffect(() => {
        const next = focusNext.current;
        focusNext.current = null;
        const target = next && root.current ? root.current.querySelector(next) : null;
        if (target && typeof target.focus === 'function') {
            target.focus();
        }
    });

    const defaults = runtimeDefaults(ctx.defaults, runtime, ctx.config.listen, ctx.config.toolchain) || {};
    const wanted = { buildCmd: supportsBuild ? text(defaults.build_cmd) : '', startCmd: text(defaults.start_cmd) };
    const changes = ['buildCmd', 'startCmd'].filter(field => (field !== 'buildCmd' || supportsBuild) && text(values[field]) !== wanted[field])
        .map(field => ({ field, from: text(values[field]), to: wanted[field] }));
    const knownStart = wanted.startCmd.trim() !== '';
    const before = () => ({ buildCmd: values.buildCmd, startCmd: values.startCmd, [PRESET]: values[PRESET] || '' });
    const useDefaults = () => {
        setPreview(true);
    };
    const apply = () => {
        setUndo({ kind: 'defaults', values: before() });
        changes.forEach(change => onChange(change.field, change.to));
        setPreview(false);
        focusNext.current = '[data-rw-action="undo-commands"]';
    };
    const choosePreset = id => {
        const preset = frameworkPreset(runtime, id);
        if (!preset) {
            return;
        }
        // A preset belongs to the application's runtime, which is not a field of this card.
        const next = applyPreset(ctx, { ...values, runtime, listen: ctx.config.listen, toolchain: ctx.config.toolchain }, id, supportsBuild);
        setUndo(prev => (prev ? { ...prev, kind: 'preset', name: preset.label } : { kind: 'preset', name: preset.label, values: before() }));
        setPreview(false);
        ['buildCmd', 'startCmd'].forEach(field => {
            if (next[field] !== values[field]) {
                onChange(field, next[field]);
            }
        });
        onChange(PRESET, id);
    };
    const revert = () => {
        Object.keys(undo.values).forEach(field => onChange(field, undo.values[field]));
        focusNext.current = undo.kind === 'preset' && presets.length ? `[aria-labelledby="${presetLabel}"]` : '[data-rw-action="use-defaults"]';
        setUndo(null);
    };

    return (
        <div className="rw-stack" data-rw-form="commands" ref={root}>
            {supportsBuild ? (
                <CodeField
                    name="buildCmd"
                    multiline
                    rows={2}
                    disabled={readOnly}
                    label={<Translate content="Domain.form.buildCmd" />}
                    description={<Translate content="Domain.form.buildCmdHint" />}
                />
            ) : null}
            <CodeField
                name="startCmd"
                required
                disabled={readOnly}
                label={<Translate content="Domain.form.startCmd" />}
                description={<Translate content={worker ? 'Domain.form.startCmdWorkerHint' : 'Domain.form.startCmdHint'} />}
            />
            {undo ? (
                <div className="rw-cluster rw-commands__undo" data-rw-undo="">
                    <span id={appliedId} data-rw-applied="">
                        {undo.kind === 'preset'
                            ? <Translate content="Settings.presetApplied" params={{ name: isolate(undo.name) }} />
                            : <Translate content="Domain.form.useDefaultsDone" />}
                    </span>
                    <Button className="rw-target" onClick={revert} onKeyDown={ignoreRepeat} aria-describedby={appliedId} data-rw-action="undo-commands">
                        <Translate content="Ui.undo" />
                    </Button>
                </div>
            ) : null}
            <div className="rw-cluster">
                <Button className="rw-target" ghost onClick={useDefaults} disabled={readOnly} aria-expanded={preview ? 'true' : 'false'} data-rw-action="use-defaults">
                    <Translate content="Domain.form.useDefaults" />
                </Button>
            </div>
            {preview ? (
                <CommandPreview
                    changes={changes}
                    known={knownStart}
                    onApply={apply}
                    labels={{ buildCmd: 'Domain.form.buildCmd', startCmd: 'Domain.form.startCmd' }}
                />
            ) : null}
            {presets.length ? (
                <div className="rw-field" data-rw-presets="">
                    <span className="rw-field__label" id={presetLabel}><Translate content="Card.commands.preset" /></span>
                    <Select
                        size="fill"
                        aria-labelledby={presetLabel}
                        value={text(values[PRESET]) || undefined}
                        placeholder={translate('Domain.form.frameworkPresetPlaceholder')}
                        disabled={readOnly}
                        onChange={choosePreset}
                    >
                        {presets.map(preset => <SelectOption key={preset.id} value={preset.id}>{preset.label}</SelectOption>)}
                    </Select>
                </div>
            ) : null}
        </div>
    );
};

CommandsForm.propTypes = {
    values: PropTypes.object.isRequired,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default CommandsForm;
