// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { Button, Dropdown, Menu, MenuItem } from '@plesk/plesk-ext-sdk';
import { k } from '../../lib/keys';
import PageTabs from '../../components/PageTabs';
import { returnFocus } from '../../ui/focus';

/** The tabs of the console in their order (docs/UI-REDESIGN.md section 6.2), with their titles. */
export const CONSOLE_TABS = [
    { id: 'overview', title: k('Console.tab.overview') },
    { id: 'deployments', title: k('Card.notifications.deployments') },
    { id: 'logs', title: k('Domain.logs.title') },
    { id: 'tasks', title: k('App.group.tasks') },
    { id: 'settings', title: k('Domain.form.title') },
];
/** How long after a choice in the tab menu a key's press of its button is taken for the choice's own key. */
const CHOICE_ECHO_MS = 500;
/** The tabs of a domain without an application: the manual form, and the sample of the Deployments tab. */
const UNSET_TABS = ['deployments', 'settings'];

/** The tabs a page shows ({id, title}) and the one that is open: the address's when the page has it, else the first default. */
export const consoleTabs = (configured, wanted = null) => {
    const tabs = configured ? CONSOLE_TABS : CONSOLE_TABS.filter(tab => UNSET_TABS.indexOf(tab.id) !== -1);
    const fallback = configured ? 'overview' : 'settings';
    const active = tabs.some(tab => tab.id === wanted) ? wanted : fallback;
    return { tabs, active };
};

/**
 * The tab strip of the console: the library's Tabs from one array (components/PageTabs.js), each
 * panel rendered inside its tab, and below 560 px a menu whose button shows the open tab's name (a
 * menu item is an explicit choice; the strip is hidden there by the stylesheet, so the open panel
 * stays mounted when the window crosses the width). After a choice the focus is on the menu's
 * button, which names the tab now open: the library gives it back as the menu closes, and where it
 * went nowhere ui/focus.js returnFocus() puts it there. The Enter that chose an item would also press
 * that button once it has the focus again and open the menu anew (whose close then lost the focus,
 * found live): a press of the button by a key right after a choice is not passed on.
 */
const ConsoleTabs = ({ tabs, active, onActivate }) => {
    const current = tabs.filter(tab => tab.id === active)[0] || tabs[0];
    const menu = useRef(null);
    const watch = useRef(null);
    const chosenAt = useRef(0);
    useEffect(() => {
        const node = menu.current;
        const swallow = event => {
            const target = event.target && typeof event.target.closest === 'function' ? event.target.closest('[data-rw-action="tab-menu"]') : null;
            if (target && event.detail === 0 && Date.now() - chosenAt.current < CHOICE_ECHO_MS) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        if (node) {
            node.addEventListener('click', swallow, true);
        }
        return () => {
            if (node) {
                node.removeEventListener('click', swallow, true);
            }
            if (watch.current) {
                watch.current();
            }
        };
    }, []);
    const choose = id => {
        chosenAt.current = Date.now();
        onActivate(id);
        if (watch.current) {
            watch.current();
        }
        watch.current = returnFocus(() => (menu.current ? menu.current.querySelector('[data-rw-action="tab-menu"]') : null), { tries: 10 });
    };
    return (
        <div className="rw-console__tabs" data-rw-console-tabs={active}>
            <div className="rw-console__menu" data-rw-tab-menu="" ref={menu}>
                <Dropdown
                    menu={(
                        <Menu>
                            {tabs.map(tab => (
                                <MenuItem key={tab.id} data-rw-tab={tab.id} onClick={() => choose(tab.id)}>
                                    {tab.title}
                                </MenuItem>
                            ))}
                        </Menu>
                    )}
                >
                    <Button caret className="rw-target rw-console__menu-button" data-rw-action="tab-menu">{current.title}</Button>
                </Dropdown>
            </div>
            <PageTabs tabs={tabs} active={active} onActivate={onActivate} className="rw-console__strip" />
        </div>
    );
};

ConsoleTabs.propTypes = {
    tabs: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string.isRequired, title: PropTypes.node.isRequired, render: PropTypes.func.isRequired })).isRequired,
    active: PropTypes.string.isRequired,
    onActivate: PropTypes.func.isRequired,
};

export default ConsoleTabs;
