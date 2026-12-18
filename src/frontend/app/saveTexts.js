// Copyright 2026 Taiizor. Licensed under the MIT License.

import { k } from '../lib/keys';

/**
 * The words of the save engine (docs/UI-REDESIGN.md section 7.7): the locale keys of the ids that
 * describeSave() of lib/saveModel.js returns for a card drawer (and, in phase 5, the save bar).
 * WP3.3 added the isolation card's line and button and the line of a save that disables the
 * application (its text is the confirmation of "Disable", section 8.6); a line without a text here
 * shows no line.
 */

/** The effect line of a save (line.id). */
export const EFFECT_TEXT = {
    none: k('Save.effect.none'),
    live: k('Save.effect.live'),
    liveOff: k('Save.effect.liveOff'),
    restartZd: k('Save.effect.restartZd'),
    restart: k('Save.effect.restart'),
    restartDown: k('Save.effect.restartDown'),
    off: k('Save.effect.off'),
    build: k('Save.effect.build'),
    buildDown: k('Save.effect.buildDown'),
    buildStopped: k('Save.effect.buildStopped'),
    isolation: k('Save.effect.isolation'),
    isolationOff: k('Save.effect.isolationOff'),
    disable: k('Confirm.disable.body'),
    deployRunning: k('Ui.deployRunning'),
};

/** The sentences under the line (notes), in their order. */
export const NOTE_TEXT = {
    defer: k('Save.defer.note'),
    policy: k('Save.effect.policy'),
    deployRunning: k('Ui.deployRunning'),
};

/** The primary button (primary.id); "queue" is said by ApplyButton itself ("Save when the deployment finishes"). */
export const PRIMARY_TEXT = {
    save: k('Common.save'),
    restart: k('Save.action.restart'),
    deploy: k('Save.action.deploy'),
    rebuild: k('Save.action.rebuild'),
    disable: k('Card.danger.disable'),
};

/** The second button, the save that waits for a restart or a deployment (secondary.id). */
export const SECONDARY_TEXT = {
    deferRestart: k('Save.defer.restart'),
    deferBuild: k('Save.defer.build'),
};

/** The badge of a card whose save waited for a deployment and then failed (app/useSaveQueue.js; no rule of the registry). */
export const QUEUE_FAILED_TEXT = k('Save.queueFailed');

/**
 * The words of the isolation save's question (section 8.6) for {primary, off, line} of its
 * describeSave(): "Rebuild ... in the sandbox?" (or "... without the sandbox?" when the save turns it
 * off) with "Save and rebuild"; for a disabled or suspended application, which is not built, "Save
 * the isolation policy of ...?" with "Save". The body is the effect line where the application is
 * stopped or disabled ("It stops now" would be wrong there). {title, body, confirm} as locale keys;
 * a drawer and the console's Isolation section ask the same.
 */
export const isolationQuestion = (question = null) => {
    let title = k('Confirm.isolation.title');
    if (question && question.primary === 'save') {
        title = k('Confirm.isolation.saveTitle');
    } else if (question && question.off) {
        title = k('Confirm.isolation.offTitle');
    }
    const line = question ? question.line : null;
    return {
        title,
        body: line && EFFECT_TEXT[line] && ['isolation', 'isolationOff'].indexOf(line) === -1 ? EFFECT_TEXT[line] : k('Confirm.isolation.body'),
        confirm: question && PRIMARY_TEXT[question.primary] ? PRIMARY_TEXT[question.primary] : k('Save.action.rebuild'),
    };
};

/** Why the save buttons cannot be used, where the drawer does not say it itself (primary.disabled). */
export const SAVE_REASON_TEXT = {
    busy: k('Home.row.busy'),
    otherDirty: k('Save.isolation.blocked'),
};
