// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { SERVER_CARDS } from '../lib/serverCards';
import CardGrid from '../ui/CardGrid';
import { icon } from '../ui/icons';
import { cardValueItems, serverFace } from './faces';
import ServerCard from './ServerCard';

/**
 * "Policies" (docs/UI-REDESIGN.md section 3.5): resource limits, application ports,
 * subscriptions, zero-downtime deployments, the defaults for new applications, the server-wide
 * webhook and the updates, each a card with its own drawer and save. "Show all values" (a
 * disclosure at the end of the heading) puts every value of every policy card under its lines,
 * read-only, so the whole policy can be read and searched on one screen; "Show less" folds them.
 * "Edit all policies on one page" (`onEditAll`, WP5.2) opens their forms inline with one save bar
 * (server/PoliciesInline.js, `view=advanced`).
 */
const PolicyCards = ({ ctx, showValues = false, onToggleValues, onAction, onEditAll = null }) => {
    const cards = SERVER_CARDS.filter(card => card.group === 'policies');
    const settings = ctx.settings;
    return (
        <CardGrid
            id="policies"
            title={<Translate content="Server.policies.title" />}
            more={settings ? (
                <span className="rw-cluster">
                    <Button
                        ghost
                        className="rw-target"
                        icon={icon(showValues ? 'collapse' : 'expand')}
                        aria-expanded={showValues ? 'true' : 'false'}
                        onClick={onToggleValues}
                        data-rw-action="show-values"
                    >
                        <Translate content={showValues ? 'Ui.showLess' : 'Server.showValues'} />
                    </Button>
                    {onEditAll ? (
                        <Button ghost className="rw-target" icon={icon('edit')} onClick={onEditAll} data-rw-action="edit-all">
                            <Translate content="Server.editAll" />
                        </Button>
                    ) : null}
                </span>
            ) : null}
        >
            {cards.map(card => {
                const face = serverFace(card, ctx);
                const values = showValues && settings && !face.loading && face.state !== 'error' ? cardValueItems(card.id, settings) : null;
                return <ServerCard key={card.id} card={card} face={face} onAction={onAction} values={values} />;
            })}
        </CardGrid>
    );
};

PolicyCards.propTypes = {
    ctx: PropTypes.object.isRequired,
    showValues: PropTypes.bool,
    onToggleValues: PropTypes.func.isRequired,
    onAction: PropTypes.func.isRequired,
    onEditAll: PropTypes.func,
};

export default PolicyCards;
