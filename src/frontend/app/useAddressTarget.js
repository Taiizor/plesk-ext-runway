// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect, useState } from 'react';
import { BUILT, cardTarget, resolveTab, taskState, taskTarget } from '../lib/actions';
import { cardById, cardVisible } from '../lib/cards';
import { consoleTabs } from './console/ConsoleTabs';
import { ADVANCED_DRAWERS, DRAWER_TASKS } from './TaskDrawers';
import { targetChanges } from './useHeroActions';

/**
 * The part of the console that a task takes the focus to when it opens a tab (section 6.4): "Resource
 * usage" the metrics of the Overview tab, "Roll back" the history and "Run diagnostics" the preflight
 * checks of the Deployments tab, "View logs" the log of the Logs tab (also after "View log" of the
 * history and "Logs" of a process: the button that was pressed leaves the page), "Run a command" the
 * command of the Tasks tab, "Remove" the button of the danger zone (the card's place in the form
 * would be its first field).
 */
export const CONSOLE_FOCUS = { usage: 'metrics', rollback: 'history', diagnostics: 'diagnostics', logs: 'logs', command: 'command', remove: 'remove' };

/**
 * The card and the task of the address on the application page (docs/UI-REDESIGN.md sections 2.2,
 * 5.3, 6.4 and 12.7): which task may open now, and where a card or task goes that the current mode
 * shows in another place. Returns the task whose drawer may open (null for none). `tab` is the raw
 * tab of the address, `setFocusPart` takes the part of the console that a task opened (CONSOLE_FOCUS).
 */
export const useAddressTarget = ({ app, mode, url, setUrl, tab, prefs, setFocusPart }) => {
    const { data, describe, siteId } = app;
    // A task of the address opens only where taskState() of lib/tasks.js lets it (sections 5.3 and
    // 6.4), in both modes: a domain without an application has the help and the sample, a command
    // waits for an active domain and for the end of a deployment, and so on. A task that cannot
    // start now leaves the address (history: replace), or gives way to the place of its reason (the
    // card that has to be on first); one whose deciding answer still loads waits for it. It is
    // decided once per task of the address: a drawer that is open stays when the state changes.
    const gate = url.task && describe ? taskState(url.task, describe, app.ctx) : null;
    const [acceptedTask, setAcceptedTask] = useState(null);
    const openTask = url.task && (acceptedTask === url.task || Boolean(gate && gate.available)) ? url.task : null;
    const gateKey = gate ? `${gate.available}|${gate.reason || ''}` : '';

    // Then a card or a task of the address that simple mode cannot open yet: the place that holds it.
    useEffect(() => {
        if (!mode || !data || !siteId || !describe) {
            return;
        }
        if (!url.task && acceptedTask !== null) {
            setAcceptedTask(null);
        }
        let task = url.task;
        if (task && acceptedTask !== task) {
            if (!gate || (!gate.available && gate.reason === 'loading')) {
                task = null;
            } else if (!gate.available) {
                const target = gate.reason === 'needsCard' && gate.needs ? cardTarget(gate.needs, mode, { siteId }) : null;
                setUrl(target ? { ...targetChanges(target, url), task: null } : { task: null }, { history: 'replace' });
                return;
            } else {
                setAcceptedTask(task);
            }
        }
        if (mode !== 'simple') {
            // The console (sections 6.1 and 6.4): a card of the address is its section (Scheduled
            // tasks: the Tasks tab), a task its tab, except the tasks that are drawers in the console
            // too; the old tab id "help" is the help drawer. A domain without an application has
            // neither cards nor those tasks.
            const drawer = task && ADVANCED_DRAWERS.indexOf(task) !== -1;
            // Where only the tab of the address chose Advanced, a change that leaves the default tab
            // (not written into the address) has to say Advanced itself.
            const stay = url.view !== 'advanced' && prefs.values.view !== 'advanced' ? { view: 'advanced' } : {};
            if (!app.configured) {
                if (url.card || (task && !drawer)) {
                    setUrl(task && !drawer ? { card: null, task: null } : { card: null }, { history: 'replace' });
                    return;
                }
                // A tab this page does not have (the Logs tab of a domain without an application) leaves
                // the address, which then names the tab that shows (the Settings tab, the default).
                const unset = resolveTab(tab);
                if (unset.tab && consoleTabs(false, unset.tab).active !== unset.tab) {
                    setUrl(unset.task === 'help' && !url.task ? { tab: null, task: 'help', ...stay } : { tab: null, ...stay }, { history: 'replace' });
                }
                return;
            }
            if (url.card) {
                const target = cardVisible(cardById(url.card), app.ctx) ? cardTarget(url.card, 'advanced', { siteId }) : null;
                setUrl(target ? { ...targetChanges(target, url), card: null, ...stay } : { card: null, ...stay }, { history: 'replace' });
                return;
            }
            if (task && !drawer) {
                const target = taskTarget(task, 'advanced', { siteId, params: url });
                if (target && (target.place === 'tab' || target.place === 'section') && CONSOLE_FOCUS[task]) {
                    setFocusPart(CONSOLE_FOCUS[task]);
                }
                setUrl(target && (target.place === 'tab' || target.place === 'section') ? { ...targetChanges(target, url), task: null, ...stay } : { task: null, ...stay }, { history: 'replace' });
                return;
            }
            const resolved = resolveTab(tab);
            if (resolved.task === 'help' && !url.task) {
                setUrl({ tab: null, task: 'help', ...stay }, { history: 'replace' });
            }
            return;
        }
        if (url.card && !app.configured) {
            // A domain without an application has no cards: the wizard shows (WP4.1), and the address forgets the card.
            setUrl({ card: null }, { history: 'replace' });
        } else if (url.card && BUILT.cards.indexOf(url.card) === -1) {
            // A card whose drawer does not exist yet: the old form that holds its fields.
            const target = cardTarget(url.card, 'simple', { siteId });
            setUrl(target ? { ...targetChanges(target, url), card: null } : { card: null }, { history: 'replace' });
        } else if (url.card && !cardVisible(cardById(url.card), app.ctx)) {
            // A card this application does not show (Health check of a background worker, the
            // administrator's cards for a customer): nothing opens, and the address forgets it.
            setUrl({ card: null }, { history: 'replace' });
        } else if (task && DRAWER_TASKS.indexOf(task) === -1) {
            const target = taskTarget(task, 'simple', { siteId });
            setUrl(target && target.place !== 'drawer' ? { ...targetChanges(target, url), task: null } : { task: null }, { history: 'replace' });
        }
    }, [mode, url.card, url.task, tab, url.section, Boolean(data), Boolean(describe), siteId, gateKey, acceptedTask]); // eslint-disable-line react-hooks/exhaustive-deps

    return openTask;
};
