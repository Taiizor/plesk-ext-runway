// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { useUid } from './uid';

const ids = (...list) => list.filter(Boolean).join(' ') || undefined;

/**
 * A choice between cards (docs/UI-REDESIGN.md sections 4.4 and 9.4): the source of the code, the
 * runtime, the resource profile. A `fieldset` whose `legend` is the question, with one native
 * radio button per option; the option's `label` is the card. Arrow keys, Space and the checked
 * state are the browser's: the library's ItemList selectable has no role, no checked state and
 * drops a disabled item from the tab order together with its reason.
 *
 * An option with `unavailableReason` stays focusable and reachable with the arrow keys: it is
 * aria-disabled, describes itself with its reason (also visible in the card) and is never
 * selected. When the browser checks it (an arrow key, Space, a click), the change is not passed
 * on, and React puts the group back to `value`, so the focus stays on the option that says why.
 * `sibling` (an "Install" button) renders after the card, never inside its label. The name of a
 * radio button is its title; the lines and the reason are its description. `legendHidden`: the
 * question is the heading above the group (the steps of the wizard), so the legend names the group
 * for assistive technology only.
 */
const ChoiceCards = ({ legend, name, value = null, onChange, options, description = null, error = null, legendHidden = false }) => {
    const id = useUid('choice');
    const descriptionId = description ? `${id}-description` : null;
    const errorId = error ? `${id}-error` : null;
    return (
        <fieldset className="rw-choices" aria-describedby={ids(descriptionId, errorId)}>
            <legend className={legendHidden ? 'rw-visually-hidden' : 'rw-choices__legend'}>{legend}</legend>
            {description ? <div id={descriptionId} className="rw-secondary rw-choices__text">{description}</div> : null}
            {error ? <div id={errorId} className="rw-choices__error rw-choices__text">{error}</div> : null}
            <div className="rw-choices__grid">
                {options.map((option, index) => {
                    const optionId = `${id}-${index}`;
                    const unavailable = Boolean(option.unavailableReason);
                    const checked = value !== null && value !== undefined && option.value === value;
                    const lines = [].concat(option.lines || []).filter(line => line !== null && line !== undefined && line !== false && line !== '');
                    const linesId = lines.length ? `${optionId}-lines` : null;
                    const reasonId = unavailable ? `${optionId}-reason` : null;
                    const classes = ['rw-choice', checked ? 'rw-choice--checked' : '', unavailable ? 'rw-choice--unavailable' : ''].filter(Boolean).join(' ');
                    return (
                        <div key={String(option.value)} className={classes} data-rw-choice={String(option.value)}>
                            <label className="rw-choice__card" htmlFor={optionId}>
                                <input
                                    id={optionId}
                                    type="radio"
                                    className="rw-choice__input rw-focusable"
                                    name={name}
                                    value={String(option.value)}
                                    checked={checked}
                                    aria-labelledby={`${optionId}-title`}
                                    aria-describedby={ids(linesId, reasonId)}
                                    aria-disabled={unavailable ? 'true' : undefined}
                                    onChange={() => {
                                        if (!unavailable && !checked) {
                                            onChange(option.value);
                                        }
                                    }}
                                />
                                <span className="rw-choice__body">
                                    <span id={`${optionId}-title`} className="rw-choice__title">{option.title}</span>
                                    {lines.length ? (
                                        <span id={linesId} className="rw-choice__lines">
                                            {lines.map((line, at) => <span key={at} className="rw-choice__line">{line}</span>)}
                                        </span>
                                    ) : null}
                                    {unavailable ? <span id={reasonId} className="rw-choice__reason">{option.unavailableReason}</span> : null}
                                </span>
                            </label>
                            {option.sibling ? <div className="rw-choice__sibling">{option.sibling}</div> : null}
                        </div>
                    );
                })}
            </div>
        </fieldset>
    );
};

ChoiceCards.propTypes = {
    legend: PropTypes.node.isRequired,
    name: PropTypes.string.isRequired,
    value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    onChange: PropTypes.func.isRequired,
    options: PropTypes.arrayOf(PropTypes.shape({
        value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
        title: PropTypes.node.isRequired,
        lines: PropTypes.oneOfType([PropTypes.node, PropTypes.arrayOf(PropTypes.node)]),
        unavailableReason: PropTypes.node,
        sibling: PropTypes.node,
    })).isRequired,
    description: PropTypes.node,
    error: PropTypes.node,
    legendHidden: PropTypes.bool,
};

export default ChoiceCards;
