// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { isolate } from '../lib/format';
import ConfirmAction from '../ui/ConfirmAction';
import { pageAnchor } from '../ui/focus';
import { ACTION_TEXT } from './texts';

/** The question of an action of the hero (docs/UI-REDESIGN.md section 8.6): title, consequences and the verb. */
const HeroQuestion = ({ action, domain, busy, onConfirm, onClose }) => {
    const name = <bdi>{domain}</bdi>;
    let ask = null;
    if (action && action.confirm === 'stop') {
        ask = {
            title: <Translate content="Domain.confirm.stopTitle" />,
            target: name,
            consequences: [<Translate key="stop" content="Domain.confirm.stop" />, <Translate key="persists" content="Domain.confirm.stopPersists" />],
            confirmLabel: <Translate content="Domain.actions.stop" />,
            intent: 'danger',
        };
    } else if (action && action.confirm === 'tampered') {
        ask = {
            title: <Translate content="Confirm.tampered.title" params={{ domain: isolate(domain) }} />,
            consequences: <Translate content="Domain.status.tamperedHint" />,
            confirmLabel: <Translate content="App.action.startAgain" />,
        };
    } else if (action && action.confirm === 'restart') {
        ask = {
            // A deployment without a build command is a restart (the card "Deploy a new version" says "Restart" then).
            title: <Translate content={action.id === 'deploy' && action.label !== 'restart' ? 'Confirm.deploy.title' : 'Confirm.restart.title'} params={{ domain: isolate(domain) }} />,
            consequences: <Translate content="Confirm.restart.body" />,
            confirmLabel: <Translate content={action.id === 'deploy' && action.label !== 'restart' ? 'Domain.actions.deploy' : (ACTION_TEXT[action.label] || 'Domain.actions.restart')} />,
            dontAskAgain: true,
        };
    }
    return (
        <ConfirmAction
            isOpen={Boolean(ask)}
            title={ask ? ask.title : ''}
            target={ask ? ask.target || null : null}
            consequences={ask ? ask.consequences : null}
            confirmLabel={ask ? ask.confirmLabel : ''}
            intent={ask && ask.intent ? ask.intent : 'primary'}
            dontAskAgain={Boolean(ask && ask.dontAskAgain)}
            busy={busy}
            onConfirm={onConfirm}
            onClose={onClose}
            focusAfterClose={() => document.querySelector('[data-rw-failure] [data-rw-hero-actions] button') || document.querySelector('[data-rw-hero-actions] button') || pageAnchor()}
        />
    );
};

HeroQuestion.propTypes = {
    action: PropTypes.object,
    domain: PropTypes.string.isRequired,
    busy: PropTypes.bool.isRequired,
    onConfirm: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
};

export default HeroQuestion;
