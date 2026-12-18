// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Heading, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number } from '../../lib/fmt';
import { matchingProfile, PROFILE_FIELDS, profileChanges, RESOURCE_PROFILES } from '../../lib/serverProfiles';
import ChoiceCards from '../../ui/ChoiceCards';
import NumberField from '../../ui/NumberField';
import { useUid } from '../../ui/uid';
import { LIMIT_LABELS, PROFILE_TEXT } from '../texts';
import { rangeOf, RestartNote } from './parts';

const APP_FIELDS = ['memoryMb', 'cpuPercent', 'tasks'];
const BUILD_FIELDS = ['buildTimeout', 'buildMemoryMb', 'buildCpuPercent', 'buildTasks'];
const HINTS = {
    memoryMb: 'Settings.memoryMbHint',
    cpuPercent: 'Settings.cpuPercentHint',
    tasks: 'Settings.tasksHint',
    buildTimeout: 'Settings.buildTimeoutHint',
    buildMemoryMb: 'Settings.buildMemoryMbHint',
    buildCpuPercent: 'Settings.buildCpuPercentHint',
    buildTasks: 'Settings.buildTasksHint',
};
const CHOICES = [...Object.keys(RESOURCE_PROFILES), 'custom'];

/** A held key repeats: its repeats do not press the button that took the focus from the one it pressed. */
const ignoreRepeat = event => {
    if (event && event.repeat) {
        event.preventDefault();
    }
};

/** A value of the preview: a whole number with the locale's grouping, anything else as typed. */
const shown = value => (/^\s*\d+\s*$/.test(String(value)) ? number(Number(value)) : String(value === undefined || value === null ? '' : value));

/** "These values change:": each field that the profile changes, with its current and its new value. */
const Preview = ({ changes, onApply }) => {
    const titleId = useUid('profile-preview');
    return (
        <section className="rw-server-preview" aria-labelledby={titleId} data-rw-preview="">
            <div className="rw-server-preview__title" id={titleId}><Translate content="Server.preview" /></div>
            <ul className="rw-server-preview__list" role="list">
                {changes.map(change => (
                    <li key={change.field} className="rw-server-preview__item" data-rw-change={change.field}>
                        <span className="rw-server-preview__label"><Translate content={LIMIT_LABELS[change.field]} /></span>
                        <span className="rw-server-preview__values">
                            <span className="rw-visually-hidden"><Translate content="Save.currentValue" /></span>
                            <del className="rw-server-preview__from" dir="ltr">{shown(change.from)}</del>
                            <span className="rw-visually-hidden"><Translate content="Save.newValue" /></span>
                            <ins className="rw-server-preview__to" dir="ltr">{shown(change.to)}</ins>
                        </span>
                    </li>
                ))}
            </ul>
            <div className="rw-cluster">
                <Button className="rw-target" intent="primary" onClick={onApply} data-rw-action="apply-profile">
                    <Translate content="Server.profile.apply" />
                </Button>
            </div>
        </section>
    );
};

Preview.propTypes = {
    changes: PropTypes.arrayOf(PropTypes.object).isRequired,
    onApply: PropTypes.func.isRequired,
};

/**
 * The drawer of "Resource limits" (card `limits`, docs/UI-REDESIGN.md section 3.5): the resource
 * profile as a choice of cards, then the limits of applications and of builds. Choosing a profile
 * changes nothing at once: "These values change:" lists the fields that differ, with their current
 * and their new value, and "Use these values" fills them in (F142: no silent overwrite). "Undo"
 * stays next to the fields until the save and puts back what was there before the profile.
 * Profiles are data of lib/serverProfiles.js; "Custom" is any other set of values.
 *
 * Both buttons go with their block, so the focus moves on (section 5.6, never to the document):
 * after "Use these values" to "Undo", which is described by the line that says which profile was
 * applied (a line of text cannot take the focus here: the drawer's focus trap sends the next Tab
 * from it to the drawer's first control) and ignores the repeats of a held key, so that the Enter
 * that applied the profile does not undo it at once; after "Undo" to the profile that is checked
 * again. The fields are vertical: two columns of fields with their labels beside them left a
 * column too narrow for the ranges and hints.
 */
const Limits = ({ values, onChange, ctx = null }) => {
    const translate = useTranslate();
    const appsId = useUid('limits-apps');
    const buildsId = useUid('limits-builds');
    // A profile that was chosen and not applied yet ("custom": the user types the values).
    const [pending, setPending] = useState(null);
    // What the fields held before a profile was applied, and its name.
    const [undo, setUndo] = useState(null);
    const appliedId = useUid('profile-applied');
    // Where the focus goes after this render: 'undo' ("Undo") or 'profile' (the checked choice).
    const focusNext = useRef(null);
    const root = useRef(null);
    useEffect(() => {
        const next = focusNext.current;
        if (!next || !root.current) {
            return;
        }
        focusNext.current = null;
        const target = root.current.querySelector(next === 'undo' ? '[data-rw-action="undo-profile"]' : 'input[type="radio"]:checked');
        if (target && typeof target.focus === 'function') {
            target.focus();
        }
    });
    const matching = matchingProfile(values);
    const chosen = pending || matching;
    const changes = pending && pending !== 'custom' ? profileChanges(values, pending) : [];
    const choose = id => setPending(id === matching ? null : id);
    const apply = () => {
        const before = {};
        PROFILE_FIELDS.forEach(field => {
            before[field] = values[field];
        });
        setUndo({ profile: pending, values: before });
        changes.forEach(change => onChange(change.field, String(change.to)));
        setPending(null);
        focusNext.current = 'undo';
    };
    const revert = () => {
        Object.keys(undo.values).forEach(field => onChange(field, undo.values[field]));
        setUndo(null);
        focusNext.current = 'profile';
    };
    const field = name => (
        <NumberField
            key={name}
            name={name}
            label={<Translate content={LIMIT_LABELS[name]} />}
            {...rangeOf(ctx, 'settings', name)}
            description={<Translate content={HINTS[name]} />}
            vertical
        />
    );
    return (
        <div className="rw-stack" data-rw-form="limits" ref={root}>
            <ChoiceCards
                legend={<Translate content="Server.profile.title" />}
                name="rw-resource-profile"
                value={chosen}
                onChange={choose}
                options={CHOICES.map(id => ({ value: id, title: <Translate content={PROFILE_TEXT[id]} /> }))}
            />
            {changes.length ? <Preview changes={changes} onApply={apply} /> : null}
            {undo ? (
                <div className="rw-server-undo rw-cluster" data-rw-undo="">
                    <span id={appliedId} data-rw-applied="">
                        <Translate content="Settings.presetApplied" params={{ name: translate(PROFILE_TEXT[undo.profile]) }} />
                    </span>
                    <Button className="rw-target" onClick={revert} onKeyDown={ignoreRepeat} aria-describedby={appliedId} data-rw-action="undo-profile">
                        <Translate content="Ui.undo" />
                    </Button>
                </div>
            ) : null}
            <div className="rw-server-columns">
                <section className="rw-stack" aria-labelledby={appsId}>
                    <Heading level={3} className="rw-server-columns__title" id={appsId}><Translate content="Settings.sectionDefaults" /></Heading>
                    {APP_FIELDS.map(field)}
                </section>
                <section className="rw-stack" aria-labelledby={buildsId}>
                    <Heading level={3} className="rw-server-columns__title" id={buildsId}><Translate content="Settings.sectionBuilds" /></Heading>
                    {BUILD_FIELDS.map(field)}
                </section>
            </div>
            <RestartNote />
        </div>
    );
};

Limits.propTypes = {
    values: PropTypes.object.isRequired,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object,
};

export default Limits;
