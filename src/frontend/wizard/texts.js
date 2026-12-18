// Copyright 2026 Taiizor. Licensed under the MIT License.

import { k } from '../lib/keys';

/**
 * The locale keys of the ids that the wizard's model returns (lib/wizard.js): one table per kind,
 * every key marked with k() so that tests/check_locales.py sees it (docs/UI-REDESIGN.md section 4).
 */

/** The name of each step in the step list and in the page title. */
export const STEP_TEXT = {
    domain: k('Overview.columnDomain'),
    code: k('Wizard.step.code'),
    runtime: k('Domain.form.runtime'),
    run: k('Wizard.step.run'),
    review: k('Wizard.step.review'),
};

/** The question of each step: its heading, and the name of the choice it asks for. */
export const QUESTION_TEXT = {
    domain: k('Wizard.q.domain'),
    code: k('Wizard.q.code'),
    runtime: k('Wizard.q.runtime'),
    run: k('Wizard.q.run'),
    review: k('Wizard.q.review'),
};

/** The three sources of the Code step: the title of the option and its line. */
export const SOURCE_TEXT = {
    own: { title: k('Wizard.code.own.title'), text: k('Wizard.code.own.text') },
    sample: { title: k('Wizard.code.sample.title'), text: k('Wizard.code.sample.text') },
    binary: { title: k('Wizard.code.binary.title'), text: k('Wizard.code.binary.text') },
};

/** Why a runtime cannot be chosen (runtimeCards() `reason`). */
export const UNAVAILABLE_TEXT = {
    notInPlan: k('Wizard.runtime.notInPlan'),
    notInstalled: k('Wizard.runtime.notInstalled'),
    noVersion: k('Wizard.runtime.noVersion'),
};

/** Why "Continue" waits (wizardModel() `canContinue`), shown next to it as text. */
export const REASON_TEXT = {
    chooseDomain: k('Wizard.reason.chooseDomain'),
    chooseRuntime: k('Wizard.reason.chooseRuntime'),
    runtimeUnavailable: k('Wizard.reason.runtimeUnavailable'),
    fixErrors: k('Common.fixErrors'),
    loading: k('Common.loading'),
};

/** The client-side checks of validate() (lib/wizardChecks.js), under the field they concern. */
export const ERROR_TEXT = {
    appRoot: k('Wizard.error.appRoot'),
    mountPath: k('Wizard.error.mountPath'),
    startCmd: k('Wizard.error.startCmd'),
    oneLine: k('Wizard.error.oneLine'),
    controlChars: k('Wizard.error.controlChars'),
    tooLong: k('Wizard.error.tooLong'),
    tooLongBytes: k('Wizard.error.tooLongBytes'),
    url: k('Wizard.error.url'),
    sha256: k('Wizard.error.sha256'),
    force: k('Wizard.error.force'),
};

/** What the domain serves (the Run step's choice and the Review step's line). */
export const MODE_TEXT = {
    web: k('Domain.form.modeWeb'),
    path: k('Domain.form.modePath'),
    worker: k('Domain.form.modeWorker'),
};

/** The sentence of the Review step (wizardModel() `review.effect`). */
export const EFFECT_TEXT = {
    deploy: k('Wizard.review.effectDeploy'),
    deployPath: k('Wizard.review.effectDeployPath'),
    deployWorker: k('Wizard.review.effectDeployWorker'),
    save: k('Wizard.review.effectSave'),
    binary: k('Wizard.review.effectBinary'),
    binaryPath: k('Wizard.review.effectBinaryPath'),
    binaryWorker: k('Wizard.review.effectBinaryWorker'),
};

/** The two buttons of the Review step. */
export const ACTION_TEXT = {
    deploy: k('Wizard.review.deploy'),
    save: k('Wizard.review.save'),
};
