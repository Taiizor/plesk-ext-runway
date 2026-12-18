// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Icon, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { list } from '../lib/fmt';
import { isolate } from '../lib/format';
import DisabledReason from './DisabledReason';
import { icon } from './icons';
import { useUid } from './uid';

/**
 * "Saved changes are not applied yet" (docs/UI-REDESIGN.md section 5.5): between the hero and the
 * checklist in simple mode, below the header in Advanced, while the server's pending marker (A3)
 * names fields that wait for a restart or a deployment. The cards of those fields as one list in
 * one sentence (Intl.ListFormat), "Restart now" or "Deploy now", and the two sentences that say
 * what holds until then. The marker names fields, not values: the banner never promises that
 * something differs. A state, not news: no live region (the page says nothing when it appears).
 *
 * - level: "restart" or "build"; cards: the title keys of the cards that hold the fields.
 * - onApply: the action of the button; disabledReason: why it cannot run now; busy: it runs.
 */
const PendingBanner = ({ level, cards = [], onApply = null, disabledReason = null, busy = false }) => {
    const translate = useTranslate();
    const titleId = useUid('pending');
    const names = cards.map(key => translate(key)).filter(Boolean);
    return (
        <section className="rw-pending" aria-labelledby={titleId} data-rw-pending={level}>
            <Icon className="rw-pending__icon" name={icon('warning')} size="16" aria-hidden="true" />
            <div className="rw-pending__body">
                <p className="rw-pending__title" id={titleId}>
                    <Translate content="Save.pending.title" params={{ cards: isolate(list(names)) }} />
                </p>
                <p className="rw-pending__text"><Translate content="Save.pending.note" /></p>
                <p className="rw-pending__text"><Translate content="Save.defer.note" /></p>
                {onApply ? (
                    <div className="rw-cluster">
                        <DisabledReason reason={disabledReason} visible>
                            <Button
                                className="rw-target"
                                intent="primary"
                                icon={icon(level === 'build' ? 'deploy' : 'restart')}
                                state={busy ? 'loading' : undefined}
                                onClick={onApply}
                                data-rw-action={level === 'build' ? 'deploy-now' : 'restart-now'}
                            >
                                <Translate content={level === 'build' ? 'Save.pending.deployNow' : 'Save.pending.restartNow'} />
                            </Button>
                        </DisabledReason>
                    </div>
                ) : null}
            </div>
        </section>
    );
};

PendingBanner.propTypes = {
    level: PropTypes.oneOf(['restart', 'build']).isRequired,
    cards: PropTypes.arrayOf(PropTypes.string),
    onApply: PropTypes.func,
    disabledReason: PropTypes.node,
    busy: PropTypes.bool,
};

export default PendingBanner;
