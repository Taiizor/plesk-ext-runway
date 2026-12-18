// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Dialog, Heading, Translate } from '@plesk/plesk-ext-sdk';
import LiveRegion from './LiveRegion';

/**
 * "Review changes" of the save bar (docs/UI-REDESIGN.md sections 6.3 and 9.4): field by field what
 * the save changes, grouped by section (`groups`: [{key, title, rows: [{key, label, before, after,
 * along}]}]), each with its current and its new value (the host formats them; a secret is never
 * shown), and the fields that the linked-field rule changed along with another one marked so
 * (section 3.1). Read only: the bar saves.
 */
const ReviewChanges = ({ isOpen, groups, onClose }) => (
    <Dialog
        isOpen={isOpen}
        size="md"
        title={<Translate content="Console.saveBar.review" />}
        onClose={onClose}
        cancelButton={false}
        className="rw-overlay"
        buttons={[
            <Button key="close" autoFocus onClick={onClose} data-rw-action="close-review">
                <Translate content="Common.close" />
            </Button>,
        ]}
    >
        <div className="rw-review" data-rw-review="">
            {groups.map(group => (
                <section key={group.key} className="rw-review__group" data-rw-review-group={group.key}>
                    <Heading level={3} className="rw-review__title">{group.title}</Heading>
                    <ul className="rw-review__rows">
                        {group.rows.map(row => (
                            <li key={row.key} className="rw-review__row" data-rw-review-row={row.key}>
                                <span className="rw-review__label">{row.label}</span>
                                {row.along ? <span className="rw-secondary rw-review__along"><Translate content="Console.review.along" /></span> : null}
                                <dl className="rw-review__values">
                                    <dt><Translate content="Save.currentValue" /></dt>
                                    <dd className="rw-review__before">{row.before}</dd>
                                    <dt><Translate content="Save.newValue" /></dt>
                                    <dd className="rw-review__after">{row.after}</dd>
                                </dl>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
            {isOpen ? <LiveRegion /> : null}
        </div>
    </Dialog>
);

ReviewChanges.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    groups: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string.isRequired,
        title: PropTypes.node.isRequired,
        rows: PropTypes.arrayOf(PropTypes.shape({
            key: PropTypes.string.isRequired,
            label: PropTypes.node,
            before: PropTypes.node,
            after: PropTypes.node,
            along: PropTypes.bool,
        })).isRequired,
    })).isRequired,
    onClose: PropTypes.func.isRequired,
};

export default ReviewChanges;
