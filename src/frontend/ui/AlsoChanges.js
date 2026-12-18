// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Checkbox, Translate } from '@plesk/plesk-ext-sdk';
import { useUid } from './uid';

/**
 * The old or the new value of a change (`del` or `ins`): code, left to right and not to be
 * translated; an empty value is the word "Empty" in the user's language instead of nothing.
 */
export const ChangeValue = ({ kind, value, code = true }) => {
    const Tag = kind === 'from' ? 'del' : 'ins';
    const className = kind === 'from' ? 'rw-also__from' : 'rw-also__to';
    const shown = value === null || value === undefined ? '' : String(value);
    if (shown === '') {
        return <Tag className={`${className} rw-also__empty`}><Translate content="Save.empty" /></Tag>;
    }
    return code ? <Tag className={`${className} rw-code`} dir="ltr" lang="en" translate="no">{shown}</Tag> : <Tag className={className}>{shown}</Tag>;
};

ChangeValue.propTypes = {
    kind: PropTypes.oneOf(['from', 'to']).isRequired,
    value: PropTypes.node,
    code: PropTypes.bool,
};

/** A value of a proposal: a text (code), or {value, code} for a value that is words (a choice of a list). */
const partOf = item => (item !== null && typeof item === 'object' ? { value: item.value, code: item.code !== false } : { value: item, code: true });

/** One proposal: the field's label, the old and the new value, and its tick or its reason. */
const Proposal = ({ proposal, onKeepChange }) => {
    const labelId = useUid('also-label');
    return (
        <li className="rw-also__item" data-rw-also={proposal.field}>
            <div className="rw-also__label" id={labelId}>{proposal.label}</div>
            <div className="rw-also__change">
                <span className="rw-visually-hidden"><Translate content="Save.currentValue" /></span>
                <ChangeValue kind="from" {...partOf(proposal.from)} />
                <span className="rw-visually-hidden"><Translate content="Save.newValue" /></span>
                <ChangeValue kind="to" {...partOf(proposal.to)} />
            </div>
            {proposal.required ? (
                <div className="rw-also__required"><Translate content="Save.required" /></div>
            ) : (
                <Checkbox checked={Boolean(proposal.keep)} onChange={keep => onKeepChange(proposal.field, keep)} inputProps={{ 'aria-describedby': labelId }}>
                    <Translate content="Save.keepCurrent" />
                </Checkbox>
            )}
        </li>
    );
};

Proposal.propTypes = {
    proposal: PropTypes.shape({
        field: PropTypes.string.isRequired,
        label: PropTypes.node.isRequired,
        from: PropTypes.oneOfType([PropTypes.string, PropTypes.shape({ value: PropTypes.string, code: PropTypes.bool })]),
        to: PropTypes.oneOfType([PropTypes.string, PropTypes.shape({ value: PropTypes.string, code: PropTypes.bool })]),
        required: PropTypes.bool,
        keep: PropTypes.bool,
    }).isRequired,
    onKeepChange: PropTypes.func.isRequired,
};

/**
 * "Also changes" (docs/UI-REDESIGN.md sections 3.1 and 5.6): the fields of other cards that a
 * change in this drawer proposes to change with it (lib/follow.js), between the form and the
 * effect line. One row per field with its label and the old and the new value as code (`del`
 * and `ins`, each after a hidden "Current value" or "New value": NVDA and JAWS do not say `del`
 * and `ins` by default, and two bare values would not say which is which); an optional one has
 * the tick "Keep the current value" (described by the field's label, so several ticks stay
 * apart), a required one says "Required by this change". Nothing renders without proposals.
 * Which proposals there are and what a kept one sends is the save engine's (WP3.2).
 */
const AlsoChanges = ({ proposals = [], onKeepChange }) => {
    const titleId = useUid('also');
    const list = Array.isArray(proposals) ? proposals.filter(Boolean) : [];
    if (!list.length) {
        return null;
    }
    return (
        <section className="rw-also" aria-labelledby={titleId} data-rw-also-changes="">
            <div className="rw-also__title" id={titleId}><Translate content="Save.alsoChanges" /></div>
            <ul className="rw-also__list" role="list">
                {list.map(proposal => <Proposal key={proposal.field} proposal={proposal} onKeepChange={onKeepChange} />)}
            </ul>
        </section>
    );
};

AlsoChanges.propTypes = {
    proposals: PropTypes.arrayOf(PropTypes.object),
    onKeepChange: PropTypes.func.isRequired,
};

export default AlsoChanges;
