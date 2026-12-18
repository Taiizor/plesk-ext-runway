// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { ACTION_TEXT, REASON_TEXT } from './texts';

/**
 * The bar at the end of a wizard step (docs/UI-REDESIGN.md sections 4.7 and 9.2): "Back" at the
 * start (on a phone it stands at the top of the step instead), and "Continue", or on the Review
 * step "Deploy application" and "Save without starting" in the model's order, the first one
 * primary. A step that cannot go on says why next to "Continue" as text once it was tried
 * (`reason`); "Continue" itself is never disabled. Below 560 px (`stacked`) the buttons stand at
 * full width, primary first.
 */
const WizardBar = ({ step, actions = null, back = null, stacked = false, reason = null, busy = null, onContinue, onSubmit }) => {
    const reasonId = `rw-wizard-reason-${step}`;
    let buttons;
    if (actions) {
        // Primary last on a wide bar (it ends the reading direction), first when the buttons stack.
        const order = stacked ? actions : actions.slice().reverse();
        buttons = order.map(action => (
            <Button
                key={action}
                intent={action === actions[0] ? 'primary' : undefined}
                className="rw-target"
                state={busy === action ? 'loading' : undefined}
                disabled={Boolean(busy) && busy !== action}
                onClick={() => onSubmit(action)}
                data-rw-action={action === 'deploy' ? 'wizard-deploy' : 'wizard-save'}
            >
                <Translate content={ACTION_TEXT[action]} />
            </Button>
        ));
    } else {
        buttons = [
            <Button key="continue" intent="primary" className="rw-target" onClick={onContinue} aria-describedby={reason ? reasonId : undefined} data-rw-action="wizard-continue">
                <Translate content="Operations.confirm" />
            </Button>,
        ];
    }
    return (
        <div className={stacked ? 'rw-wizard__bar rw-wizard__bar--stacked' : 'rw-wizard__bar'} data-rw-wizard-bar="">
            {!stacked && back ? <div className="rw-wizard__bar-start">{back}</div> : null}
            <div className="rw-wizard__bar-end">
                {reason ? <span className="rw-reason" id={reasonId} data-rw-wizard-reason={reason}><Translate content={REASON_TEXT[reason]} /></span> : null}
                {buttons}
            </div>
        </div>
    );
};

WizardBar.propTypes = {
    step: PropTypes.string.isRequired,
    actions: PropTypes.arrayOf(PropTypes.oneOf(['deploy', 'save'])),
    back: PropTypes.node,
    stacked: PropTypes.bool,
    reason: PropTypes.string,
    busy: PropTypes.string,
    onContinue: PropTypes.func.isRequired,
    onSubmit: PropTypes.func.isRequired,
};

export default WizardBar;
