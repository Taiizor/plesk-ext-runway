// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Heading, Icon, Skeleton, Translate } from '@plesk/plesk-ext-sdk';
import { list } from '../lib/fmt';
import { isolate } from '../lib/format';
import DisabledReason from './DisabledReason';
import { icon } from './icons';
import StatusBadge from './StatusBadge';
import { useUid } from './uid';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value) && !value.$$typeof;

/** The badge while the card's data is not there: the library's skeleton (since 3.28), a plain bar before it. */
const LoadingBadge = () => (
    <span className="rw-task-card__skeleton" data-rw-loading="">
        {Skeleton ? <Skeleton width={96} height={16} /> : <span className="rw-skeleton-bar-plain" />}
        <span className="rw-visually-hidden"><Translate content="Common.loading" /></span>
    </span>
);

/**
 * One card of a card grid (docs/UI-REDESIGN.md sections 3.1 and 9.4): a title (h3), a state badge
 * or a figure, at most two lines of text and exactly one button. The card itself is not
 * clickable. The button is named by itself and the title (aria-labelledby), so a screen reader
 * hears "Set up, Health check" in every language without a sentence put together from parts.
 *
 * - badge: {intent, text, progress} for a StatusBadge, or a node (a figure); null for none (a
 *   locked card, the danger zone).
 * - lines: up to two nodes (a benefit line, the facts of a summary).
 * - locked: the reason of a locked card, shown as text with a lock instead of a badge.
 * - action: {id, label, onClick, primary, disabledReason, reasonVisible, busy}: `id` is the
 *   button's data-rw-action ("set-up", "manage", "retry", "view", or a task's own).
 * - loading: the card's data is not there yet: a skeleton stands where the badge goes.
 * - intent: "danger" for the danger zone (no badge, a red edge).
 * - cardId: the card's id; its button carries data-rw-card with it, which the focus contract of
 *   CardDrawer looks for when the element that opened a drawer is gone.
 * - children: what the card shows besides (the values of a locked card as a KeyValueList).
 *
 * Built as a custom article, not on the library's Item view="card": below 768 px the cards of a
 * grid become rows with the button at the end of the line, which the library card (a footer
 * under the content) cannot be laid out as (the spike of WP1.7, appendix C).
 */
const TaskCard = ({
    cardId = null, title, badge = null, lines = [], locked = null, action = null, loading = false, intent = null, headingLevel = 3, children = null,
}) => {
    const titleId = useUid('card-title');
    const buttonId = useUid('card-button');
    const shown = (Array.isArray(lines) ? lines : [lines]).filter(line => line !== null && line !== undefined && line !== false && line !== '').slice(0, 2);
    let mark = null;
    if (loading) {
        mark = <LoadingBadge />;
    } else if (isObject(badge)) {
        mark = <StatusBadge intent={badge.intent || 'inactive'} progress={Boolean(badge.progress)}>{badge.text}</StatusBadge>;
    } else if (badge) {
        mark = badge;
    }
    const classes = ['rw-task-card'];
    if (intent === 'danger') {
        classes.push('rw-task-card--danger');
    }
    if (action) {
        classes.push('rw-task-card--action');
    }
    return (
        <article className={classes.join(' ')} aria-labelledby={titleId} aria-busy={loading ? 'true' : undefined} data-rw-card-id={cardId || undefined}>
            <div className="rw-task-card__body">
                <Heading level={headingLevel} className="rw-task-card__title" id={titleId}>{title}</Heading>
                {mark ? <div className="rw-task-card__badge">{mark}</div> : null}
                {locked ? (
                    <div className="rw-task-card__locked" data-rw-locked="">
                        <Icon name={icon('locked')} size="12" aria-hidden="true" />
                        <span>{locked}</span>
                    </div>
                ) : null}
                {shown.length ? (
                    <div className="rw-task-card__lines">
                        {shown.map((line, index) => <div key={index} className="rw-task-card__line">{line}</div>)}
                    </div>
                ) : null}
                {children ? <div className="rw-task-card__content">{children}</div> : null}
            </div>
            {action ? (
                <div className="rw-task-card__footer">
                    <DisabledReason reason={action.disabledReason || null} visible={Boolean(action.reasonVisible)}>
                        <Button
                            id={buttonId}
                            className="rw-target"
                            intent={action.primary ? 'primary' : undefined}
                            state={action.busy ? 'loading' : undefined}
                            aria-labelledby={`${buttonId} ${titleId}`}
                            onClick={action.disabledReason || action.busy ? undefined : action.onClick}
                            data-rw-action={action.id || 'open'}
                            data-rw-card={cardId || undefined}
                        >
                            {action.label}
                        </Button>
                    </DisabledReason>
                </div>
            ) : null}
        </article>
    );
};

TaskCard.propTypes = {
    cardId: PropTypes.string,
    title: PropTypes.node.isRequired,
    badge: PropTypes.oneOfType([
        PropTypes.shape({ intent: PropTypes.oneOf(['success', 'warning', 'danger', 'info', 'inactive', 'muted']), text: PropTypes.node, progress: PropTypes.bool }),
        PropTypes.node,
    ]),
    lines: PropTypes.oneOfType([PropTypes.arrayOf(PropTypes.node), PropTypes.node]),
    locked: PropTypes.node,
    action: PropTypes.shape({
        id: PropTypes.string,
        label: PropTypes.node.isRequired,
        onClick: PropTypes.func,
        primary: PropTypes.bool,
        disabledReason: PropTypes.node,
        reasonVisible: PropTypes.bool,
        busy: PropTypes.bool,
    }),
    loading: PropTypes.bool,
    intent: PropTypes.oneOf(['danger']),
    headingLevel: PropTypes.oneOf([2, 3, 4]),
    children: PropTypes.node,
};

/** Placeholders of a reason as text: a list of names through Intl.ListFormat, every value isolated (section 11.4). */
export const textParams = params => {
    const out = {};
    Object.keys(isObject(params) ? params : {}).forEach(name => {
        const value = params[name];
        if (Array.isArray(value)) {
            out[name] = isolate(list(value.map(String)));
        } else if (typeof value === 'string' || typeof value === 'number') {
            out[name] = isolate(String(value));
        }
    });
    return out;
};

/**
 * TaskCard props from a face of the catalogue (lib/catalogue.js cardFace()): {loading, badge,
 * locked, actionLabel}, the texts as Translate elements. `reasonText` names a reason the
 * catalogue does not know (the consumer's own text for it): every reason of CONSUMER_REASONS
 * needs one, or its badge has a colour and no words.
 */
export const faceProps = (face, { reasonText = null } = {}) => {
    const text = (key, params) => (key ? <Translate content={key} params={textParams(params)} /> : null);
    const named = face.reason && face.reason.text ? text(face.reason.text, face.reason.params) : reasonText;
    let badge = null;
    if (face.badge) {
        badge = { intent: face.badge.intent, text: face.badge.text ? text(face.badge.text, face.badge.params) : named };
    }
    let locked = null;
    if (face.locked && face.locked.text) {
        locked = text(face.locked.text, face.locked.params);
    } else if (face.locked && !(face.reason && face.reason.text)) {
        // A reason the catalogue does not name; a reason left out because the title says it stays out.
        locked = reasonText;
    }
    return {
        loading: face.loading,
        badge,
        locked,
        actionLabel: face.action ? <Translate content={face.action.label} /> : null,
    };
};

export default TaskCard;
