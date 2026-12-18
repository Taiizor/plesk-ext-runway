// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import { Translate } from '@plesk/plesk-ext-sdk';
import EffectLine from '../../ui/EffectLine';
import { EFFECT_TEXT, NOTE_TEXT, PRIMARY_TEXT, SAVE_REASON_TEXT, SECONDARY_TEXT } from '../saveTexts';

/**
 * The words of a save of the console (docs/UI-REDESIGN.md sections 6.3 and 7.7): the effect line of a
 * describeSave() result with its notes, why its button cannot be used, and the props of ApplyButton,
 * for the save bar (app/console/ConsoleBar.js) and the isolation policy's own button
 * (app/console/IsolationSave.js). The texts are the ones of a card drawer (app/saveTexts.js).
 */

/** The effect line of a save and the sentences under it, as EffectLine takes them (`id`: what the buttons are described by). */
export const effectOf = (save, translate, id) => {
    const key = save ? EFFECT_TEXT[save.line.id] : null;
    const shown = key ? { level: save.level, intent: save.line.intent, text: <Translate content={key} />, spoken: translate(key) } : null;
    const notes = save ? save.notes.filter(note => NOTE_TEXT[note] && !(note === 'deployRunning' && save.line.id === 'deployRunning'))
        .map(note => <Translate key={note} content={NOTE_TEXT[note]} />) : [];
    return <EffectLine effect={shown} notes={notes} id={id} />;
};

/** Why the primary button cannot be used (primary.disabled), as its visible reason; the job's sentence is the gate's. */
export const reasonOf = disabled => {
    if (!disabled || disabled === 'deployRunning') {
        return null;
    }
    if (disabled === 'unchanged') {
        return <Translate content="Save.unchanged" />;
    }
    if (disabled === 'invalid') {
        return <Translate content="Common.fixErrors" />;
    }
    return <Translate content={SAVE_REASON_TEXT[disabled] || SAVE_REASON_TEXT.busy} />;
};

/** The props of ApplyButton for a describeSave() result: its labels, mode, the deployment gate (`closed`) and its reason. */
export const applyProps = (save, { closed = false, describedBy = null, onSave, onRefused = null }) => ({
    label: PRIMARY_TEXT[save.primary.id] ? <Translate content={PRIMARY_TEXT[save.primary.id]} /> : null,
    mode: save.primary.mode || 'auto',
    gate: closed ? { open: false, queue: false } : null,
    canDefer: Boolean(save.secondary),
    deferLabel: save.secondary ? <Translate content={SECONDARY_TEXT[save.secondary.id]} /> : null,
    deferMode: 'defer',
    disabledReason: reasonOf(save.primary.disabled),
    describedBy,
    onSave,
    onRefused,
});
