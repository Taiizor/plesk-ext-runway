// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import { cardById, cardState, fieldRange } from '../../lib/cards';
import { number } from '../../lib/fmt';
import { isObject } from '../../lib/format';
import InlineNotice from '../../ui/InlineNotice';
import NumberField from '../../ui/NumberField';
import { CARD_REASON_TEXT } from '../texts';

/** The reasons of the card that say what happens next, shown at the top of its drawer. */
const NOTICE = ['notActiveYet', 'offPending'];

/**
 * The drawer of "Zero-downtime deployments" (card `zerodowntime`, docs/UI-REDESIGN.md sections 3.3
 * and 7.7): on or off, the readiness timeout and the drain period (their ranges from api/context
 * fieldLimits, which end at the server's caps), the caveats in the description popover of the
 * switch. A save applies at once without a restart (level "live"); the switch itself happens with
 * the next restart, which the card offers ("Restart now") while it is due, and the drawer says it
 * at the top. A customer whom the server does not allow it may only turn it off: the sentence says
 * so under the switch (a card that is off then is read-only and has no form).
 */
const ZeroDowntimeForm = ({ values, ctx, readOnly = false }) => {
    const ready = fieldRange(ctx, 'readyTimeout');
    const drain = fieldRange(ctx, 'drainSeconds');
    const caps = isObject(ctx.app) && isObject(ctx.app.zeroDowntimeCaps) ? ctx.app.zeroDowntimeCaps : {};
    const max = (range, cap) => (typeof range.max === 'number' ? range.max : cap);
    const allowed = !isObject(ctx.app) || ctx.app.zeroDowntimeAllowed !== false;
    const state = cardState(cardById('zerodowntime'), ctx);
    const notice = NOTICE.indexOf(state.reason) !== -1 ? (
        <InlineNotice intent="info">
            <Translate content={CARD_REASON_TEXT[state.reason]} params={state.params && state.params.slot ? { slot: String(state.params.slot) } : {}} />
        </InlineNotice>
    ) : null;
    return (
        <div className="rw-stack" data-rw-form="zerodowntime">
            {notice ? <div data-rw-zerodowntime-notice={state.reason}>{notice}</div> : null}
            <FormFieldCheckbox
                name="zeroDowntime"
                disabled={readOnly}
                label={<Translate content="Domain.form.zeroDowntime" />}
                description={allowed ? <Translate content="Domain.form.zeroDowntimeHint" /> : (
                    <span className="rw-field-help">
                        <span className="rw-field-help__part"><Translate content="Domain.form.zeroDowntimeHint" /></span>
                        <span className="rw-field-help__part"><Translate content="Domain.form.zeroDowntimeAdminOnly" /></span>
                    </span>
                )}
                fullDescription={<Translate content="Domain.form.zeroDowntimeCaveats" />}
            />
            {values.zeroDowntime ? (
                <div className="rw-stack" data-rw-zerodowntime-fields="">
                    <NumberField
                        name="readyTimeout"
                        disabled={readOnly}
                        min={ready.min}
                        max={ready.max}
                        label={<Translate content="Domain.form.readyTimeout" />}
                        fullDescription={<Translate content="Domain.form.readyTimeoutHint" params={{ max: number(max(ready, caps.ready)) }} />}
                    />
                    <NumberField
                        name="drainSeconds"
                        disabled={readOnly}
                        min={drain.min}
                        max={drain.max}
                        label={<Translate content="Domain.form.drainSeconds" />}
                        fullDescription={<Translate content="Domain.form.drainSecondsHint" params={{ max: number(max(drain, caps.drain)) }} />}
                    />
                </div>
            ) : null}
        </div>
    );
};

ZeroDowntimeForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default ZeroDowntimeForm;
