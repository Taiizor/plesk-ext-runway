// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, useTranslate } from '@plesk/plesk-ext-sdk';
import { icon } from '../ui/icons';
import StatusHero from './StatusHero';

/**
 * The header of the console (docs/UI-REDESIGN.md sections 2.5, 6.4 and 6.6): the status hero as one
 * compact strip (the state with its health, the site, the runtime, "Started" and "Last deployment",
 * the actions) with "How deployment works" as its "?" (the help drawer, `onHelp`). A running
 * deployment shows inline: its phase, the elapsed time and "View progress", which opens the
 * progress drawer; nothing opens by itself. The causes stand here unless the failure block of the
 * Overview tab shows them (`showCauses`); below 768 px the actions are the sticky bar at the end of
 * the page (`showActions` false), as in simple mode.
 */
const AppHeader = ({ hero, showCauses = true, showActions = true, onHelp = null }) => {
    const translate = useTranslate();
    const help = onHelp ? (
        <Button
            ghost
            className="rw-target-icon rw-app-header__help"
            icon={icon('help')}
            aria-label={translate('Task.help.title')}
            tooltip={translate('Task.help.title')}
            onClick={onHelp}
            data-rw-action="help"
        />
    ) : null;
    return (
        <div className="rw-app-header" data-rw-app-header="">
            <StatusHero {...hero} compact showCauses={showCauses} showActions={showActions} extra={help} />
        </div>
    );
};

AppHeader.propTypes = {
    hero: PropTypes.object.isRequired,
    showCauses: PropTypes.bool,
    showActions: PropTypes.bool,
    onHelp: PropTypes.func,
};

export default AppHeader;
