// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useState } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { sectionOfCard } from '../lib/consoleForm';
import { list } from '../lib/fmt';
import { planUrlChange } from '../lib/urlState';
import { leaveGuard } from '../lib/useLeaveGuard';
import { useNotify } from '../lib/useNotify';
import { URL_PARAMS } from '../lib/useUrlState';
import { modeChanges } from './mode';

/**
 * The mode switch of the application page (docs/UI-REDESIGN.md section 6.1): the address gets the
 * new mode (an entry of the history: Back returns to the mode before, which is written into the
 * entry it leaves), the account remembers it. Unsaved changes of the console ask "Save your changes
 * before switching?" first (nothing crosses the modes); other unsaved work of the page asks the leave
 * guard's question.
 *
 * - `switchMode(next, {asked})`: the switch's choice (`asked`: the question was answered already).
 * - `question`: the props of ModeQuestion (ui/ModeSwitch.js). "Save" sends the bar's save
 *   (`consoleForm.quick`) and switches once it went through. A save that fails keeps the page in
 *   the console: once the question has closed (the library has given the focus back), the page says
 *   "Not saved: <sections>" and `onSaveFailed(section)` opens the Settings tab at the section of the
 *   first refused field, whose notices take the focus.
 * - `resetKey`: changes whenever a switch did not happen ("Stay", a failed save, "Cancel" of the
 *   leave question): ModeSwitch shows the mode in force again (the review of WP5.2: the library's
 *   control kept the mode that was clicked, and a second click on it did nothing).
 *
 * `consoleForm` is app/console/useConsoleForm.js; `prefs` the account's preferences.
 */
export const useModeSwitch = ({ mode, router, url, setUrl, prefs, consoleForm, onSaveFailed }) => {
    const translate = useTranslate();
    const notify = useNotify();
    // The mode the question would switch to, while it is open.
    const [asking, setAsking] = useState(null);
    const [resetKey, setResetKey] = useState(0);
    // A save of the question that failed: {section, text}, handled once the question has closed.
    const [failed, setFailed] = useState(null);
    const reset = useCallback(() => setResetKey(count => count + 1), []);

    const switchMode = useCallback((next, { asked = false } = {}) => {
        if (!mode || next === mode || !router) {
            reset();
            return;
        }
        if (!asked && mode === 'advanced' && consoleForm.dirty) {
            setAsking(next);
            return;
        }
        const changes = modeChanges(next);
        const proceed = () => {
            if (!url.view) {
                setUrl({ view: mode }, { history: 'replace', force: true });
            }
            setUrl(changes, { history: 'push', force: true });
            prefs.set('view', next);
        };
        const plan = planUrlChange(URL_PARAMS.domain, router.location, changes);
        const target = typeof window === 'undefined' ? null : new URL(router.href({ search: plan.search }), window.location.href);
        leaveGuard.attempt(target, proceed, reset);
    }, [mode, router, url.view, setUrl, prefs, consoleForm.dirty, reset]);

    const answer = choice => {
        const next = asking;
        if (choice === 'stay' || !next) {
            setAsking(null);
            reset();
            return;
        }
        if (choice === 'discard') {
            consoleForm.discard();
            setAsking(null);
            switchMode(next, { asked: true });
            return;
        }
        consoleForm.save(consoleForm.quick.mode).then(result => {
            setAsking(null);
            if (result && result.ok) {
                switchMode(next, { asked: true });
                return;
            }
            reset();
            const cards = result && Array.isArray(result.cards) ? result.cards : [];
            const sections = [];
            cards.forEach(id => {
                const section = sectionOfCard(id);
                if (section && sections.indexOf(section) === -1) {
                    sections.push(section);
                }
            });
            if (sections.length) {
                setFailed({ section: sections[0].id, text: translate('Console.saveBar.failed', { sections: list(sections.map(section => translate(section.title))) }) });
            }
        });
    };

    // After the question closed: its live region is gone (the page's says it), and the focus it gave back is where the notices take it from.
    useEffect(() => {
        if (failed && !asking) {
            setFailed(null);
            notify.danger(failed.text);
            onSaveFailed(failed.section);
        }
    }, [failed, asking]); // eslint-disable-line react-hooks/exhaustive-deps

    return {
        switchMode,
        resetKey,
        question: {
            isOpen: Boolean(asking),
            busy: consoleForm.busy,
            onSave: consoleForm.quick.ok ? () => answer('save') : null,
            onDiscard: () => answer('discard'),
            onStay: () => answer('stay'),
        },
    };
};

export default useModeSwitch;
