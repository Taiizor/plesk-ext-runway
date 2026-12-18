// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { useNotify } from '../lib/useNotify';
import ActionMenu from '../ui/ActionMenu';
import { copyText as copyToClipboard, CopyButton } from '../ui/CodeText';
import DisabledReason from '../ui/DisabledReason';
import { icon } from '../ui/icons';
import { ACTION_TEXT, REASON_TEXT } from './texts';

/** The icon of an action button (its role in ui/icons.js), where it has one. */
const ICON_ROLE = { deploy: 'deploy', restart: 'restart', 'restart-plain': 'restart', start: 'start', stop: 'stop', logs: 'logs', enable: 'start' };

const labelOf = action => <Translate content={ACTION_TEXT[action.label] || ACTION_TEXT[action.id]} />;
const reasonOf = action => (action.disabled ? <Translate content={REASON_TEXT[action.disabled] || REASON_TEXT.busy} /> : null);

/**
 * The actions of the hero and of the compact header (docs/UI-REDESIGN.md section 5.3), from
 * appActions() of lib/actions.js: one primary button, the secondary buttons and "More". An action
 * that cannot be used now stays with its reason (the primary one says it as visible text, the
 * menu under the item's label); the one in flight shows its spinner. "Copy details" copies at once.
 * `placement`: "hero" in the hero, "bar" in the sticky bar of a narrow screen (section 5.1), which
 * holds the primary action and "More" only: the secondary actions open that menu (without a primary
 * action the first secondary one stands in its place), so the bar stays one row at 390 px.
 */
const HeroActions = ({ actions, onAction, busy = null, copyText = '', placement = 'hero' }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const bar = placement === 'bar';
    const button = (action, primary) => {
        if (action.id === 'copy-details') {
            return <CopyButton key={action.id} text={copyText} label={labelOf(action)} />;
        }
        const role = ICON_ROLE[action.id];
        return (
            <DisabledReason key={action.id} reason={reasonOf(action)} visible={primary}>
                <Button
                    className="rw-target"
                    intent={primary ? 'primary' : undefined}
                    icon={role ? icon(role) : undefined}
                    state={busy === action.id ? 'loading' : undefined}
                    onClick={() => onAction(action)}
                    data-rw-action={action.id}
                    data-rw-primary={primary ? '' : undefined}
                >
                    {labelOf(action)}
                </Button>
            </DisabledReason>
        );
    };
    let shown = actions.secondary;
    let folded = [];
    if (bar) {
        shown = actions.primary ? [] : actions.secondary.slice(0, 1);
        folded = actions.primary ? actions.secondary : actions.secondary.slice(1);
    }
    const copy = () => copyToClipboard(copyText).then(done => (done
        ? notify.success(translate('Ui.copied'))
        : notify.warning(translate('Ui.copyFailed'))));
    const more = folded.concat(actions.more).map(action => ({
        key: action.id,
        label: labelOf(action),
        onClick: () => (action.id === 'copy-details' ? copy() : onAction(action)),
        disabledReason: reasonOf(action),
        intent: action.id === 'stop' ? 'danger' : undefined,
    }));
    if (!actions.primary && !shown.length && !more.length) {
        return null;
    }
    return (
        <div className={`rw-hero__actions rw-hero__actions--${placement}`} data-rw-hero-actions={placement}>
            {actions.primary ? button(actions.primary, true) : null}
            {shown.map(action => button(action, false))}
            <ActionMenu actions={more} />
        </div>
    );
};

const actionShape = PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string,
    kind: PropTypes.string,
    disabled: PropTypes.string,
});

HeroActions.propTypes = {
    actions: PropTypes.shape({
        primary: actionShape,
        secondary: PropTypes.arrayOf(actionShape).isRequired,
        more: PropTypes.arrayOf(actionShape).isRequired,
    }).isRequired,
    onAction: PropTypes.func.isRequired,
    busy: PropTypes.string,
    copyText: PropTypes.string,
    placement: PropTypes.oneOf(['hero', 'bar']),
};

export default HeroActions;
