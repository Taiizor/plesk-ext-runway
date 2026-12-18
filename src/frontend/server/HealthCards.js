// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { SERVER_CARDS } from '../lib/serverCards';
import CardGrid from '../ui/CardGrid';
import { icon } from '../ui/icons';
import Time from '../ui/Time';
import { serverFace } from './faces';
import ServerCard from './ServerCard';

/**
 * "Server health" (docs/UI-REDESIGN.md section 3.5): the build tools, the isolation tools, Runway
 * itself, the system and the load, each a card with its state and one button, and at the end of
 * the heading when the facts were read and "Check again", which reads them all at once.
 */
const HealthCards = ({ ctx, updatedAt = null, checking = false, onCheckAgain, onAction }) => (
    <CardGrid
        id="health"
        title={<Translate content="Server.health.title" />}
        more={(
            <div className="rw-cluster rw-server-head">
                {updatedAt ? (
                    <span className="rw-secondary" data-rw-updated="">
                        <Translate content="Ui.updated" params={{ time: <Time value={updatedAt} mode="relative" /> }} />
                    </span>
                ) : null}
                <Button ghost className="rw-target" icon={icon('refresh')} state={checking ? 'loading' : undefined} onClick={onCheckAgain} data-rw-action="check-again">
                    <Translate content="Server.checkAgain" />
                </Button>
            </div>
        )}
    >
        {SERVER_CARDS.filter(card => card.group === 'health').map(card => (
            <ServerCard key={card.id} card={card} face={serverFace(card, ctx)} onAction={onAction} />
        ))}
    </CardGrid>
);

HealthCards.propTypes = {
    ctx: PropTypes.object.isRequired,
    updatedAt: PropTypes.string,
    checking: PropTypes.bool,
    onCheckAgain: PropTypes.func.isRequired,
    onAction: PropTypes.func.isRequired,
};

export default HealthCards;
