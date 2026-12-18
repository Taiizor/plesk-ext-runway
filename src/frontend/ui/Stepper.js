// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Icon, Translate } from '@plesk/plesk-ext-sdk';
import { icon } from './icons';
import { useUid } from './uid';

/** The mark of a step: its state as an icon (done, an error) or its number; the state is said by a hidden text. */
const Mark = ({ state, number }) => (
    <span className={`rw-stepper__mark rw-stepper__mark--${state}`} aria-hidden="true">
        {state === 'done' || state === 'error' ? <Icon className="rw-mark-icon" name={icon(state === 'done' ? 'done' : 'error')} /> : number}
    </span>
);

Mark.propTypes = {
    state: PropTypes.oneOf(['done', 'error', 'current', 'todo']).isRequired,
    number: PropTypes.number.isRequired,
};

/**
 * The step list of the wizard (docs/UI-REDESIGN.md sections 4.7, 9.4 and 11.1): an ordered list in
 * a navigation landmark (`label`, "Steps"), the current step with aria-current="step"; a step that
 * can be opened (`reachable`: done steps, and later ones that were answered) is a button that goes
 * back to it, the others are text. The done, error and current marks are icons with a hidden text
 * ("Completed", "Contains errors"), never the icon alone. A step may carry a `summary` (the
 * domain, the chosen source) under its title.
 *
 * `collapsed` (narrow windows): one line with "Step 3 of 5 · Runtime" (`position`) and a button
 * "Steps" that shows and hides the same list. As built in WP4.1 this is a disclosure, not the
 * library's Dropdown that section 9.4 named: a menu would lose the ordered list, its
 * aria-current and the hidden state texts, which are what the step list is for.
 */
const Stepper = ({ steps, current, onSelect, label, position = null, collapsed = false }) => {
    const [open, setOpen] = useState(false);
    const listId = useUid('stepper');
    const list = (
        <ol className="rw-stepper__list" id={listId} hidden={collapsed && !open} data-rw-stepper-list="">
            {steps.map((step, index) => {
                const isCurrent = step.id === current;
                let state = 'todo';
                if (step.errors) {
                    state = 'error';
                } else if (isCurrent) {
                    state = 'current';
                } else if (step.done) {
                    state = 'done';
                }
                const body = (
                    <Fragment>
                        <Mark state={state} number={index + 1} />
                        <span className="rw-stepper__text">
                            <span className="rw-stepper__title">{step.title}</span>
                            {step.summary ? <span className="rw-stepper__summary">{step.summary}</span> : null}
                            {state === 'error' ? <span className="rw-visually-hidden"><Translate content="Wizard.step.errors" /></span> : null}
                            {state === 'done' ? <span className="rw-visually-hidden"><Translate content="Ui.completed" /></span> : null}
                        </span>
                    </Fragment>
                );
                return (
                    <li
                        key={step.id}
                        className={`rw-stepper__step rw-stepper__step--${state}`}
                        aria-current={isCurrent ? 'step' : undefined}
                        data-rw-step={step.id}
                    >
                        {step.reachable && !isCurrent ? (
                            <button
                                type="button"
                                className="rw-stepper__link rw-focusable"
                                onClick={() => {
                                    setOpen(false);
                                    onSelect(step.id);
                                }}
                                data-rw-action="go-to-step"
                            >
                                {body}
                            </button>
                        ) : <span className="rw-stepper__item">{body}</span>}
                    </li>
                );
            })}
        </ol>
    );
    if (!collapsed) {
        return <nav className="rw-stepper" aria-label={label} data-rw-stepper="">{list}</nav>;
    }
    return (
        <nav className="rw-stepper rw-stepper--collapsed" aria-label={label} data-rw-stepper="collapsed">
            <div className="rw-stepper__bar">
                <span className="rw-stepper__position">{position}</span>
                <Button
                    ghost
                    className="rw-target"
                    icon={icon(open ? 'collapse' : 'expand')}
                    aria-expanded={open ? 'true' : 'false'}
                    aria-controls={listId}
                    onClick={() => setOpen(!open)}
                    data-rw-action="toggle-steps"
                >
                    <Translate content="Wizard.steps" />
                </Button>
            </div>
            {list}
        </nav>
    );
};

Stepper.propTypes = {
    steps: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        title: PropTypes.node.isRequired,
        summary: PropTypes.node,
        done: PropTypes.bool,
        errors: PropTypes.bool,
        reachable: PropTypes.bool,
    })).isRequired,
    current: PropTypes.string,
    onSelect: PropTypes.func.isRequired,
    label: PropTypes.string.isRequired,
    position: PropTypes.node,
    collapsed: PropTypes.bool,
};

export default Stepper;
