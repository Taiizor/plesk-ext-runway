// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { cardOfField } from '../lib/cards';
import { isObject } from '../lib/format';
import PendingBanner from '../ui/PendingBanner';
import { REASON_TEXT } from './texts';

/** The hero action that applies pending changes: "Restart now" or "Deploy now" (docs/UI-REDESIGN.md section 5.5). */
export const applyAction = (actions, level) => {
    const id = level === 'build' ? 'deploy' : 'restart';
    return [actions.primary].concat(actions.secondary, actions.more).filter(action => action && action.id === id)[0] || null;
};

/** The titles of the cards that hold the fields a pending marker names, each once, in registry order. */
export const pendingCards = pending => {
    const titles = [];
    (isObject(pending) && Array.isArray(pending.fields) ? pending.fields : []).forEach(field => {
        const card = cardOfField(field);
        if (card && titles.indexOf(card.title) === -1) {
            titles.push(card.title);
        }
    });
    return titles;
};

/**
 * The pending changes of the application page (section 5.5): the banner with the cards whose changes
 * wait (the marker of the status wins over the one of the page answer, which may be older) and the
 * hero's action that applies them, with its reason while it cannot run.
 */
export const PendingChanges = ({ level, actions, marker = null, hero }) => {
    const apply = applyAction(actions, level);
    return (
        <PendingBanner
            level={level}
            cards={pendingCards(marker)}
            onApply={apply ? () => hero.run(apply) : null}
            disabledReason={apply && apply.disabled ? <Translate content={REASON_TEXT[apply.disabled] || REASON_TEXT.busy} /> : null}
            busy={Boolean(apply && hero.busy === apply.id)}
        />
    );
};

PendingChanges.propTypes = {
    level: PropTypes.string.isRequired,
    actions: PropTypes.object.isRequired,
    marker: PropTypes.object,
    hero: PropTypes.object.isRequired,
};
