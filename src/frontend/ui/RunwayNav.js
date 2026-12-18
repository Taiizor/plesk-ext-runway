// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Dropdown, Menu, MenuItem, RouterLink, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { jobIndicator } from '../lib/adminJob';
import { duration } from '../lib/fmt';
import { isolate, jobTitle } from '../lib/format';
import { k } from '../lib/keys';
import { ELAPSED_TICK_MS, elapsedSeconds } from './ProgressDrawer';
import StatusBadge from './StatusBadge';
import { useUid } from './uid';

/** The three pages of the administrator, in the order of the navigation: id (the route), path, label. */
export const NAV_ITEMS = [
    { id: 'overview', to: '/overview', label: k('Nav.applications') },
    { id: 'toolchains', to: '/toolchains', label: k('Nav.toolchains') },
    { id: 'settings', to: '/settings', label: k('Nav.server') },
];

/** "2 min 10 s" since the run started, ticking; on its own so that the rest of the navigation does not render every second. */
const Elapsed = ({ job }) => {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS);
        return () => clearInterval(timer);
    }, []);
    const seconds = elapsedSeconds(job, now);
    if (seconds === null) {
        return null;
    }
    // Not part of the button's name: a name that changes every second is noise, and the drawer says it.
    return <span className="rw-nav__time" aria-hidden="true" data-rw-elapsed="">{isolate(duration(seconds))}</span>;
};

Elapsed.propTypes = {
    job: PropTypes.object.isRequired,
};

/**
 * The job indicator: one button at the end of the navigation that opens the job drawer. Its name
 * is "View job", the job's title and its state (aria-labelledby: no sentence is glued together);
 * while the run is queued or running the badge spins and the elapsed time stands next to it, the
 * state word is for screen readers only. A run that ended shows its result as a badge and a word.
 */
const JobIndicator = ({ job, indicator, onOpen }) => {
    const translate = useTranslate();
    const id = useUid('nav-job');
    const title = jobTitle(translate, job) || translate(indicator.progress ? 'Nav.jobRunning' : 'Nav.jobTitle');
    return (
        <button
            type="button"
            className="rw-nav__job"
            onClick={onOpen}
            aria-labelledby={`${id}-open ${id}-title ${id}-state`}
            data-rw-job={indicator.phase}
        >
            <span id={`${id}-open`} className="rw-visually-hidden">{translate('Nav.jobOpen')}</span>
            <StatusBadge intent={indicator.intent} progress={indicator.progress}>
                <span id={`${id}-title`} className="rw-nav__job-title">{title}</span>
            </StatusBadge>
            {indicator.progress ? <Elapsed job={job} /> : null}
            <span id={`${id}-state`} className={indicator.progress ? 'rw-visually-hidden' : 'rw-nav__job-state'}>
                {translate(indicator.stateKey)}
            </span>
        </button>
    );
};

JobIndicator.propTypes = {
    job: PropTypes.object.isRequired,
    indicator: PropTypes.shape({
        phase: PropTypes.string.isRequired,
        intent: PropTypes.string.isRequired,
        progress: PropTypes.bool.isRequired,
        stateKey: PropTypes.string.isRequired,
    }).isRequired,
    onOpen: PropTypes.func.isRequired,
};

/**
 * Runway's navigation (docs/UI-REDESIGN.md sections 2.3, 9.4 and 11.1), for administrators only:
 * a `nav` named "Runway sections" with the three pages as links styled as Plesk tabs, the page
 * that is open marked with aria-current="page", and the job indicator at its end. Not the
 * library's Tabs: a tab list announces tab panels, and the content here is a page of its own.
 * Below 560 px the links are a Dropdown menu of the same links whose button shows the open page
 * (never a Select that changes the page on change). The library makes that menu a listbox and its
 * items options: the open page is also the selected option (aria-selected), which is how a listbox
 * says it, and every item is 44 px high below 768 px (section 11.1). `job` is the administrator's background job
 * (lib/useAdminJob.js) and `jobSeen` whether this page session saw it run: an ended run shows its
 * result only then (lib/adminJob.js, jobIndicator()). `onOpenJob` opens the job drawer.
 */
const RunwayNav = ({ active, job = null, jobSeen = false, onOpenJob = null }) => {
    const translate = useTranslate();
    const indicator = onOpenJob ? jobIndicator(job, jobSeen) : null;
    const current = NAV_ITEMS.filter(item => item.id === active)[0] || NAV_ITEMS[0];
    const menu = (
        <Menu>
            {NAV_ITEMS.map(item => (
                <MenuItem
                    key={item.id}
                    component={RouterLink}
                    to={item.to}
                    className="rw-nav__menu-item"
                    active={item.id === active}
                    aria-current={item.id === active ? 'page' : undefined}
                    aria-selected={item.id === active ? 'true' : 'false'}
                    data-rw-nav-item={item.id}
                >
                    <Translate content={item.label} />
                </MenuItem>
            ))}
        </Menu>
    );
    return (
        <nav className="rw-nav" aria-label={translate('Nav.label')} data-rw-runway-nav="">
            <ul className="rw-nav__list">
                {NAV_ITEMS.map(item => (
                    <li key={item.id} className="rw-nav__item">
                        <RouterLink
                            to={item.to}
                            className="rw-nav__link"
                            aria-current={item.id === active ? 'page' : undefined}
                            data-rw-nav={item.id}
                        >
                            <Translate content={item.label} />
                        </RouterLink>
                    </li>
                ))}
            </ul>
            <div className="rw-nav__menu">
                <Dropdown menu={menu}>
                    <Button className="rw-target" caret data-rw-nav-menu="">
                        <Translate content={current.label} />
                    </Button>
                </Dropdown>
            </div>
            {indicator ? (
                <div className="rw-nav__end">
                    <JobIndicator job={job} indicator={indicator} onOpen={onOpenJob} />
                </div>
            ) : null}
        </nav>
    );
};

RunwayNav.propTypes = {
    active: PropTypes.oneOf(NAV_ITEMS.map(item => item.id)).isRequired,
    job: PropTypes.object,
    jobSeen: PropTypes.bool,
    onOpenJob: PropTypes.func,
};

export default RunwayNav;
