// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Heading, Icon, RouterLink, Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { icon } from '../ui/icons';
import { useUid } from '../ui/uid';
import { SETUP_TEXT } from './texts';

/** The step of an item that is not done yet: what it opens. */
const Step = ({ id, onOpenCard, onGotIt }) => {
    switch (id) {
        case 'buildTools':
            return (
                <Button className="rw-target" onClick={() => onOpenCard('build-tools')} data-rw-action="setup-build-tools" data-rw-card="build-tools">
                    <Translate content="Server.installMissing" />
                </Button>
            );
        case 'runtime':
            return (
                <Button className="rw-target" component={RouterLink} to="/toolchains?task=install" data-rw-action="setup-runtime">
                    <Translate content="Home.runtime.action" />
                </Button>
            );
        case 'profile':
            return (
                <Button className="rw-target" onClick={() => onOpenCard('limits')} data-rw-action="setup-profile" data-rw-card="limits">
                    <Translate content="Overview.setUp" />
                </Button>
            );
        default:
            return (
                <Button className="rw-target" intent="primary" onClick={onGotIt} data-rw-action="setup-got-it">
                    <Translate content="Server.setup.gotIt" />
                </Button>
            );
    }
};

Step.propTypes = {
    id: PropTypes.string.isRequired,
    onOpenCard: PropTypes.func.isRequired,
    onGotIt: PropTypes.func.isRequired,
};

/**
 * The first-run "Server setup" list at the head of the Server page (docs/UI-REDESIGN.md section
 * 3.5; lib/serverCards.js serverSetup()): install the build tools, install a runtime, choose a
 * resource profile, let customers use Runway (the permission customers need, ticked by "Got it",
 * which also ends the list for the account: the preference `serverSetup`, which "View options"
 * of the home can open again). A done item has a check mark and says "Completed"; an open one
 * has the step that does it. An item whose data is not there yet has neither. The home's Server
 * shortcut reports the same count ("Server setup: 2 of 4").
 */
const SetupHelper = ({ setup, onOpenCard, onGotIt }) => {
    const headingId = useUid('server-setup');
    return (
        <section className="rw-server-setup" aria-labelledby={headingId} data-rw-setup="">
            <div className="rw-server-setup__head">
                <Heading level={2} className="rw-card-grid__title" id={headingId}><Translate content="Server.setup.title" /></Heading>
                <span className="rw-secondary"><Translate content="Ui.doneOf" params={{ done: number(setup.done), total: number(setup.total) }} /></span>
            </div>
            <ol className="rw-server-setup__list">
                {setup.items.map(item => (
                    <li key={item.id} className="rw-server-setup__item" data-rw-setup-item={item.id} data-rw-done={item.done === true ? 'true' : 'false'}>
                        <span className={item.done === true ? 'rw-server-setup__mark rw-server-setup__mark--done' : 'rw-server-setup__mark'} aria-hidden="true">
                            {item.done === true ? <Icon name={icon('done')} size="16" intent="success" /> : null}
                        </span>
                        <span className="rw-server-setup__text">
                            <span className="rw-server-setup__title"><Translate content={SETUP_TEXT[item.id]} /></span>
                            {item.id === 'customers' ? <span className="rw-secondary"><Translate content="Overview.hint" /></span> : null}
                        </span>
                        {item.done === true ? (
                            <span className="rw-visually-hidden"><Translate content="Ui.completed" /></span>
                        ) : null}
                        {item.done === false || (item.id === 'customers' && item.done !== true) ? (
                            <span className="rw-server-setup__step"><Step id={item.id} onOpenCard={onOpenCard} onGotIt={onGotIt} /></span>
                        ) : null}
                    </li>
                ))}
            </ol>
        </section>
    );
};

SetupHelper.propTypes = {
    setup: PropTypes.shape({
        items: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string.isRequired, done: PropTypes.bool })).isRequired,
        done: PropTypes.number.isRequired,
        total: PropTypes.number.isRequired,
    }).isRequired,
    onOpenCard: PropTypes.func.isRequired,
    onGotIt: PropTypes.func.isRequired,
};

export default SetupHelper;
