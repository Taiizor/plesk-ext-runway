// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import LogViewer from '../../ui/LogViewer';
import { useUid } from '../../ui/uid';
import { badgeWords } from '../causes';
import HeroActions from '../HeroActions';
import { CauseList } from '../StatusHero';

/**
 * Whether the console's Overview tab shows the failure block (docs/UI-REDESIGN.md section 6.2):
 * the application failed, was stopped for safety, or runs but is unhealthy or not reachable.
 */
export const failureShown = describe => Boolean(describe) && (describe.state === 'failed' || describe.state === 'tampered'
    || (describe.state === 'running' && (describe.health === 'unhealthy' || describe.health === 'notReachable')));

/**
 * How the actions of the page (appActions() of lib/actions.js) are shared while the failure block
 * shows (section 6.2, principle 2 of section 1.2: a view has one primary button): `own`, the
 * block's three (the primary action and the first secondary ones), and `rest`, what the header
 * and the sticky bar of a narrow screen keep: no primary and no secondary button, only "More" with
 * the secondary actions the block has no room for and the page's "More". Each action is on the view
 * once.
 */
export const failureActions = actions => {
    const count = actions.primary ? 2 : 3;
    return {
        own: { primary: actions.primary || null, secondary: actions.secondary.slice(0, count), more: [] },
        rest: { primary: null, secondary: [], more: actions.secondary.slice(count).concat(actions.more || []) },
    };
};

/**
 * The failure block of the console's Overview tab (section 6.2): the hero's failure block in the
 * console, under the state's words as its heading: the causes (with the administrator's link, or
 * for a customer the generic line and "Copy details"), the last log lines of a failed application,
 * and the actions of the failure (the primary and the first secondary actions of lib/appActions.js,
 * failureActions().own, the same objects through the same handler as the header's). While it
 * shows, the compact header leaves the causes and these actions to it (app/AdvancedView.js): the
 * header keeps "More" and "?", so the view has one primary button.
 */
const FailureBanner = ({ describe, data, actions, logTail = null, runtimes = [], copyText = '', busy = null, onAction, onCauseLink = null }) => {
    const id = useUid('failure');
    const words = badgeWords(describe);
    const { own } = failureActions(actions);
    return (
        <section className={`rw-failure rw-failure--${describe.intent}`} aria-labelledby={`${id}-title`} data-rw-failure={describe.state}>
            <h3 className="rw-failure__title" id={`${id}-title`}>
                <Translate content={words.state} />
                {words.health ? ' \u00b7 ' : null}
                {words.health ? <Translate content={words.health} /> : null}
            </h3>
            <CauseList describe={describe} data={data} runtimes={runtimes} copyText={copyText} onCauseLink={onCauseLink} />
            {logTail && typeof logTail.text === 'string' ? (
                <div className="rw-stack rw-stack--tight" data-rw-log-tail="">
                    <div className="rw-hero__label"><Translate content="App.hero.lastLog" /></div>
                    <LogViewer text={logTail.text} height="sm" label={<Translate content="App.hero.lastLog" />} />
                </div>
            ) : null}
            <HeroActions actions={own} onAction={onAction} busy={busy} copyText={copyText} />
        </section>
    );
};

FailureBanner.propTypes = {
    describe: PropTypes.object.isRequired,
    data: PropTypes.object.isRequired,
    actions: PropTypes.shape({ primary: PropTypes.object, secondary: PropTypes.array.isRequired, more: PropTypes.array }).isRequired,
    logTail: PropTypes.shape({ text: PropTypes.string }),
    runtimes: PropTypes.array,
    copyText: PropTypes.string,
    busy: PropTypes.string,
    onAction: PropTypes.func.isRequired,
    onCauseLink: PropTypes.func,
};

export default FailureBanner;
