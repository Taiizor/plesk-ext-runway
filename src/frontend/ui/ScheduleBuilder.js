// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Input, Select, SelectOption, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number, weekdayName } from '../lib/fmt';
import { k } from '../lib/keys';
import { changeSchedule, CUSTOM, FREQUENCIES, INTERVAL_MINUTES, parseSchedule, WEEKDAYS } from '../lib/schedules';
import CodeText from './CodeText';
import { useUid } from './uid';

/** The words of each frequency (the old presets' names where they say the same). */
export const FREQUENCY_TEXT = {
    interval: k('Card.schedules.interval'),
    hourly: k('Schedules.presets.hourly'),
    daily: k('Card.schedules.daily'),
    weekly: k('Card.schedules.weekly'),
    custom: k('Schedules.presets.custom'),
};

const two = value => number(value, { minimumIntegerDigits: 2, useGrouping: false });
/** The value of a time input ("03:30") for an hour and a minute. */
const timeValue = (hour, minute) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/**
 * A label above a control that is not a field of the library's Form (it is not bound by name):
 * the label names the control through its id.
 */
const Field = ({ id, label, hint = null, children }) => (
    <div className="rw-field rw-builder__field">
        <span className="rw-field__label" id={`${id}-label`}>{label}</span>
        {children}
        {hint ? <span className="rw-secondary rw-builder__hint" id={`${id}-hint`}>{hint}</span> : null}
    </div>
);

Field.propTypes = {
    id: PropTypes.string.isRequired,
    label: PropTypes.node.isRequired,
    hint: PropTypes.node,
    children: PropTypes.node.isRequired,
};

/**
 * The schedule of a task (docs/UI-REDESIGN.md sections 6.2 and 9.4): a frequency (at an interval of
 * N minutes, hourly, daily, weekly, or a custom expression) and the parts it needs, which make the
 * systemd calendar expression on the client (lib/schedules.js); the resulting expression always
 * shows. The times are the server's (labelled "Server time"); the weekdays and the times are named
 * by Intl in the panel's language. `expression` and `frequency` are the row's (the frequency
 * stays "custom" for an expression the user wants to type even where the builder could read it);
 * `onChange({expression, frequency})`. `error`: the message of the expression (the server's,
 * or a client check), under the builder. A custom expression is shown and changed as it is typed
 * (spaces included); its whitespace is collapsed only where it is read (the cells, the save).
 */
const ScheduleBuilder = ({ expression = '', frequency = null, onChange, error = null, disabled = false }) => {
    const translate = useTranslate();
    const id = useUid('schedule');
    const parsed = parseSchedule(expression);
    const choice = { ...parsed, frequency: FREQUENCIES.indexOf(frequency) === -1 ? parsed.frequency : frequency };
    const change = changes => {
        const next = changeSchedule(choice, changes);
        onChange({ expression: next.expression, frequency: next.frequency });
    };
    const typed = expression === null || expression === undefined ? '' : String(expression);
    const errorId = `${id}-error`;
    const serverTime = <Translate content="Ui.serverTime" />;
    const time = (
        <Field id={`${id}-time`} label={<Translate content="Ui.time" />} hint={serverTime}>
            <Input
                id={`${id}-time`}
                type="time"
                step={60}
                size="md"
                value={timeValue(choice.hour, choice.at)}
                disabled={disabled}
                aria-describedby={`${id}-time-hint`}
                onChange={event => {
                    const match = /^(\d{2}):(\d{2})/.exec(String(event.target.value || ''));
                    if (match) {
                        change({ hour: Number(match[1]), at: Number(match[2]) });
                    }
                }}
                data-rw-builder="time"
            />
        </Field>
    );
    return (
        <fieldset className="rw-builder" aria-describedby={error ? errorId : undefined} data-rw-builder={choice.frequency}>
            <legend className="rw-builder__legend"><Translate content="Schedules.schedule" /></legend>
            <div className="rw-builder__parts">
                <Field id={`${id}-frequency`} label={<Translate content="Card.schedules.frequency" />}>
                    <Select
                        aria-labelledby={`${id}-frequency-label`}
                        value={choice.frequency}
                        disabled={disabled}
                        onChange={value => value && change({ frequency: value })}
                        data-rw-builder="frequency"
                    >
                        {FREQUENCIES.map(item => <SelectOption key={item} value={item}>{translate(FREQUENCY_TEXT[item])}</SelectOption>)}
                    </Select>
                </Field>
                {choice.frequency === 'interval' ? (
                    <Field id={`${id}-minutes`} label={<Translate content="Card.schedules.minutes" />}>
                        <Select
                            aria-labelledby={`${id}-minutes-label`}
                            value={String(choice.minutes)}
                            disabled={disabled}
                            onChange={value => value && change({ minutes: Number(value) })}
                            data-rw-builder="minutes"
                        >
                            {INTERVAL_MINUTES.map(item => <SelectOption key={item} value={String(item)}>{number(item)}</SelectOption>)}
                        </Select>
                    </Field>
                ) : null}
                {choice.frequency === 'hourly' ? (
                    <Field id={`${id}-minute`} label={<Translate content="Card.schedules.minute" />}>
                        <Select
                            aria-labelledby={`${id}-minute-label`}
                            value={String(choice.minute)}
                            disabled={disabled}
                            onChange={value => value !== undefined && value !== null && change({ minute: Number(value) })}
                            data-rw-builder="minute"
                        >
                            {Array.from({ length: 60 }, (_item, minute) => <SelectOption key={minute} value={String(minute)}>{two(minute)}</SelectOption>)}
                        </Select>
                    </Field>
                ) : null}
                {choice.frequency === 'weekly' ? (
                    <Field id={`${id}-day`} label={<Translate content="Card.schedules.day" />}>
                        <Select
                            aria-labelledby={`${id}-day-label`}
                            value={choice.day}
                            disabled={disabled}
                            onChange={value => value && change({ day: value })}
                            data-rw-builder="day"
                        >
                            {WEEKDAYS.map(day => <SelectOption key={day} value={day}>{weekdayName(day)}</SelectOption>)}
                        </Select>
                    </Field>
                ) : null}
                {choice.frequency === 'daily' || choice.frequency === 'weekly' ? time : null}
                {choice.frequency === CUSTOM ? (
                    <Field id={`${id}-expression`} label={<Translate content="Schedules.expression" />} hint={<Translate content="Schedules.expressionHint" />}>
                        <Input
                            id={`${id}-expression`}
                            size="fill"
                            className="rw-code-input"
                            value={typed}
                            disabled={disabled}
                            placeholder="*-*-* 03:30"
                            dir="ltr"
                            spellCheck={false}
                            autoCorrect="off"
                            autoCapitalize="none"
                            autoComplete="off"
                            translate="no"
                            aria-describedby={`${id}-expression-hint`}
                            onChange={event => change({ expression: String(event.target.value) })}
                            data-rw-builder="expression"
                        />
                    </Field>
                ) : null}
            </div>
            {choice.frequency !== CUSTOM ? (
                <div className="rw-fact rw-builder__result" data-rw-builder-result="">
                    <span className="rw-fact__label"><Translate content="Schedules.expression" /></span>
                    <span className="rw-fact__value"><CodeText>{choice.expression}</CodeText></span>
                </div>
            ) : null}
            {error ? <div className="rw-builder__error" id={errorId} role="alert" data-rw-builder-error="">{error}</div> : null}
        </fieldset>
    );
};

ScheduleBuilder.propTypes = {
    expression: PropTypes.string,
    frequency: PropTypes.oneOf(FREQUENCIES),
    onChange: PropTypes.func.isRequired,
    error: PropTypes.node,
    disabled: PropTypes.bool,
};

export default ScheduleBuilder;
