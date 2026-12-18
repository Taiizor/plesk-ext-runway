// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { firstRunSteps } from '../lib/home';
import TaskCard from '../ui/TaskCard';
import { addLimitText, STEP_TEXT } from './texts';

/**
 * The home of a server without any application (docs/UI-REDESIGN.md section 2.3, "No application
 * yet"): three step cards in their order, an ordered list (a screen reader says "1 of 3"). For
 * administrators: install a runtime (done once one is ready), add an application, open the site;
 * for customers: add an application, upload the code, open the site, with the existing sentence
 * that a toolchain may have to be asked for above the steps (the home cannot know which runtimes
 * are ready for a customer: that is api/app of a domain, which the wizard reads). The primary
 * button is "Add application".
 */
const FirstRun = ({ isAdmin, ready = null, onAdd, onInstall, addLimit = null }) => {
    const steps = firstRunSteps({ isAdmin, ready });
    const action = step => {
        if (step.id === 'runtime') {
            return { id: 'install-runtime', label: <Translate content="Home.runtime.action" />, onClick: onInstall };
        }
        if (step.id === 'add') {
            return {
                id: 'add-application',
                label: <Translate content="Home.add.action" />,
                primary: true,
                onClick: onAdd,
                disabledReason: addLimit === null ? null : <Translate {...addLimitText(isAdmin, addLimit)} />,
                reasonVisible: true,
            };
        }
        return null;
    };
    const lines = step => {
        if (step.id === 'runtime') {
            return ready === null ? [] : [<Translate key="ready" content="Home.runtime.ready" params={{ count: number(ready) }} />];
        }
        if (step.id === 'add') {
            return [<Translate key="text" content="Home.add.text" />];
        }
        if (step.id === 'upload') {
            return [<Translate key="text" content="Overview.emptyStep2" />];
        }
        return [];
    };
    return (
        <div className="rw-home-first" data-rw-first-run="">
            {!isAdmin ? <p className="rw-home-first__note"><Translate content="Overview.emptyStep1Customer" /></p> : null}
            <ol className="rw-home-steps">
                {steps.map(step => (
                    <li key={step.id} className="rw-home-steps__item" data-rw-step={step.id}>
                        <TaskCard
                            cardId={`step-${step.id}`}
                            headingLevel={2}
                            title={<Translate content={STEP_TEXT[step.id]} />}
                            loading={step.done === null}
                            badge={step.done ? { intent: 'success', text: <Translate content="Ui.completed" /> } : null}
                            lines={lines(step)}
                            action={step.done ? null : action(step)}
                        />
                    </li>
                ))}
            </ol>
        </div>
    );
};

FirstRun.propTypes = {
    isAdmin: PropTypes.bool.isRequired,
    ready: PropTypes.number,
    onAdd: PropTypes.func.isRequired,
    onInstall: PropTypes.func.isRequired,
    addLimit: PropTypes.number,
};

export default FirstRun;
