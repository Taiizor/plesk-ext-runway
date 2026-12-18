// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Checkbox, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { fieldRange, LIMIT_DEFAULT, LIMIT_FIELDS } from '../../lib/cards';
import { number } from '../../lib/fmt';
import { isObject } from '../../lib/format';
import NumberField from '../../ui/NumberField';
import { useUid } from '../../ui/uid';
import { LIMIT_ZERO_TEXT } from '../texts';

/** The label and the long hint of each limit (the old form's texts, unchanged). */
export const LIMIT_TEXT = {
    memoryMb: { label: 'Domain.form.memoryMb', hint: 'Domain.form.memoryMbHint', zero: true },
    cpuPercent: { label: 'Domain.form.cpuPercent', hint: 'Domain.form.cpuPercentHint', zero: true },
    tasks: { label: 'Domain.form.tasks', hint: 'Domain.form.tasksHint', zero: 'Card.limits.tasksZero' },
};

/**
 * What each limit of this domain can be set to: {field: {follows, defaultValue, cap}}. With API
 * addition A12 (api/app limitDefaults and limitOverrides, administrators) a limit can follow the
 * server default (`follows`: the server default may be chosen, `defaultValue` is what it is for this
 * domain, already capped by the plan); without it every limit is a number of its own. `cap`: the
 * limit of the domain's service plan while plan policies are on (api/app planPolicy), or null.
 */
export const limitChoices = ctx => {
    const app = isObject(ctx) && isObject(ctx.app) ? ctx.app : {};
    const defaults = isObject(app.limitDefaults) && isObject(app.limitOverrides) ? app.limitDefaults : null;
    const plan = isObject(app.planPolicy) && isObject(app.planPolicy.limits) ? app.planPolicy.limits : {};
    const result = {};
    LIMIT_FIELDS.forEach(field => {
        const cap = Number(plan[field]) > 0 ? Number(plan[field]) : null;
        result[field] = {
            follows: Boolean(defaults),
            defaultValue: defaults ? Number(defaults[field]) || 0 : null,
            cap,
        };
    });
    return result;
};

/** One limit: "Use the server default" with its value (A12), else the number with its range. */
const Limit = ({ field, value, choice, ctx, onChange, readOnly }) => {
    const translate = useTranslate();
    const id = useUid(`limit-${field}`);
    const texts = LIMIT_TEXT[field];
    // The server default as text: a number, or what 0 means ("No limit"; for processes "Set by the system").
    let defaultText = number(choice.defaultValue);
    if (!(choice.defaultValue > 0)) {
        defaultText = translate(LIMIT_ZERO_TEXT[field] || LIMIT_ZERO_TEXT.memoryMb);
    }
    const following = choice.follows && value === LIMIT_DEFAULT;
    const range = fieldRange(ctx, field);
    const cap = choice.cap !== null ? <Translate content="Card.limits.planCap" params={{ value: number(choice.cap) }} /> : null;
    const numberField = (
        <NumberField
            name={field}
            disabled={readOnly}
            min={range.min}
            max={range.max}
            zeroLabel={texts.zero === true ? true : <Translate content={texts.zero} />}
            description={cap}
            label={<Translate content={texts.label} />}
            fullDescription={<Translate content={texts.hint} />}
        />
    );
    if (!choice.follows) {
        return <div className="rw-limit" data-rw-limit={field}>{numberField}</div>;
    }
    return (
        <div className="rw-limit rw-stack rw-stack--tight" role="group" aria-labelledby={`${id}-label`} data-rw-limit={field}>
            {following ? (
                <div className="rw-field">
                    <span className="rw-field__label" id={`${id}-label`}><Translate content={texts.label} /></span>
                    <span className="rw-limit__value" data-rw-limit-default="">
                        <Translate content="Card.limits.defaultValue" params={{ value: defaultText }} />
                    </span>
                    {cap ? <span className="rw-secondary">{cap}</span> : null}
                </div>
            ) : (
                <div className="rw-limit__number">
                    <span className="rw-visually-hidden" id={`${id}-label`}><Translate content={texts.label} /></span>
                    {numberField}
                </div>
            )}
            <Checkbox
                checked={following}
                disabled={readOnly}
                onChange={checked => onChange(field, checked ? LIMIT_DEFAULT : String(choice.defaultValue))}
                inputProps={following ? {} : { 'aria-describedby': `${id}-default` }}
                data-rw-use-default={field}
            >
                <Translate content="Card.limits.useDefault" />
            </Checkbox>
            {!following ? (
                <span className="rw-secondary" id={`${id}-default`} data-rw-limit-default="">
                    <Translate content="Card.limits.defaultValue" params={{ value: defaultText }} />
                </span>
            ) : null}
        </div>
    );
};

Limit.propTypes = {
    field: PropTypes.string.isRequired,
    value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    choice: PropTypes.shape({ follows: PropTypes.bool, defaultValue: PropTypes.number, cap: PropTypes.number }).isRequired,
    ctx: PropTypes.object.isRequired,
    onChange: PropTypes.func.isRequired,
    readOnly: PropTypes.bool,
};

/**
 * The drawer of "Resource limits" (card `limits`, administrators, docs/UI-REDESIGN.md section 3.3):
 * memory, CPU and processes of this application (0 = unlimited; for processes 0 is the system's
 * default), each with its range from api/context fieldLimits and the plan's limit while plan
 * policies are on. With API addition A12 each limit also has "Use the server default", which
 * shows that default and removes this domain's own value of that limit only (api/app/save takes
 * the word "default"); a number always makes a value of its own. A save restarts the application
 * (level "restart"); only the limits that changed are sent.
 */
const LimitsForm = ({ values, onChange, ctx, readOnly = false }) => {
    const choices = limitChoices(ctx);
    return (
        <div className="rw-stack" data-rw-form="limits">
            {LIMIT_FIELDS.map(field => (
                <Limit key={field} field={field} value={values[field]} choice={choices[field]} ctx={ctx} onChange={onChange} readOnly={readOnly} />
            ))}
        </div>
    );
};

LimitsForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default LimitsForm;
