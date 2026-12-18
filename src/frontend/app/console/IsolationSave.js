// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { saveGate } from '../../lib/actions';
import { cardById } from '../../lib/cards';
import { isObject, isolate } from '../../lib/format';
import { changedFields, describeSave } from '../../lib/saveModel';
import ApplyButton from '../../ui/ApplyButton';
import ConfirmAction from '../../ui/ConfirmAction';
import InlineNotice from '../../ui/InlineNotice';
import { useUid } from '../../ui/uid';
import { isolationQuestion, PRIMARY_TEXT } from '../saveTexts';
import { effectOf, reasonOf } from './saveParts';

/**
 * The end of the console's Isolation section (docs/UI-REDESIGN.md sections 6.3, 7.7 and 8.6): the
 * isolation policy is not part of the save bar (its save stops the application and rebuilds it), so it
 * has its own effect line and "Save and rebuild" (or "Save" for an application that is not built),
 * always behind the question of a drawer; disabled with the visible reason while other sections of the
 * console hold unsaved changes ("Save or discard the other changes first.", `otherDirty` of
 * describeSave()) or a deployment runs. "Discard" takes back the isolation change only (the bar's
 * "Discard" leaves it alone). A refusal is split as a drawer splits it: a field's error under the
 * field with "Please correct the highlighted fields." here, the rest as this notice.
 */
const IsolationSave = ({ app, form, heroBusy = false, closed = false }) => {
    const translate = useTranslate();
    const effectId = useUid('isolation-effect');
    const box = useRef(null);
    const [question, setQuestion] = useState(null);
    const iso = form.isolation;
    const card = cardById('isolation');
    const domain = app.data && isObject(app.data.domain) ? String(app.data.domain.displayName || app.data.domain.name || '') : '';
    const barChanged = form.dirtySections.some(id => id !== 'isolation');
    const save = describeSave({
        endpoint: 'app/isolation',
        changed: changedFields(iso.base, iso.values, card.fields),
        before: iso.base,
        after: iso.values,
        saveModel: app.ctx.saveModel,
        describe: app.describe,
        status: app.status,
        gate: saveGate(app.status),
        busy: iso.busy || form.busy || Boolean(heroBusy),
        otherDirty: barChanged,
    });
    const words = isolationQuestion(question);
    const errors = iso.errors;
    const discard = () => {
        iso.discard();
        // The button goes with the change: the focus stays at the section's own button.
        setTimeout(() => {
            const button = box.current ? box.current.querySelector('[data-rw-action="save"]') : null;
            if (button && typeof button.focus === 'function') {
                button.focus();
            }
        }, 0);
    };
    return (
        <Fragment>
            <div className="rw-settings-isolation" ref={box} data-rw-isolation-save="">
                {errors.notice ? (
                    <div data-rw-error="">
                        <InlineNotice intent="danger" title={errors.title ? <Translate content={errors.title} /> : null} error={errors.notice.error}>
                            {errors.notice.text}
                        </InlineNotice>
                    </div>
                ) : null}
                {iso.dirty ? effectOf(save, translate, effectId) : null}
                <div className="rw-cluster">
                    <ApplyButton
                        label={<Translate content={PRIMARY_TEXT[save.primary.id] || 'Save.action.rebuild'} />}
                        mode="send"
                        gate={closed ? { open: false, queue: false } : null}
                        disabledReason={reasonOf(save.primary.disabled)}
                        busy={iso.busy}
                        describedBy={effectId}
                        onSave={() => setQuestion({ primary: save.primary.id, off: Boolean(iso.base.enabled) && !iso.values.enabled, line: save.line.id })}
                    />
                    {iso.dirty ? (
                        <Button className="rw-target" disabled={iso.busy} onClick={discard} data-rw-action="discard-isolation">
                            <Translate content="Ui.discard" />
                        </Button>
                    ) : null}
                </div>
            </div>
            <ConfirmAction
                isOpen={Boolean(question)}
                title={<Translate content={words.title} params={{ domain: isolate(domain) }} />}
                consequences={<Translate content={words.body} />}
                confirmLabel={<Translate content={words.confirm} />}
                busy={iso.busy}
                onConfirm={() => iso.save().then(() => setQuestion(null))}
                onClose={() => setQuestion(null)}
                focusAfterClose={() => (box.current ? box.current.querySelector('[data-rw-action="save"]') : null)}
            />
        </Fragment>
    );
};

IsolationSave.propTypes = {
    app: PropTypes.object.isRequired,
    form: PropTypes.object.isRequired,
    heroBusy: PropTypes.oneOfType([PropTypes.bool, PropTypes.string]),
    closed: PropTypes.bool,
};

export default IsolationSave;
