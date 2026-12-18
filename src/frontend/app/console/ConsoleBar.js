// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { sectionById } from '../../lib/consoleForm';
import { reviewRows } from '../../lib/consoleSave';
import { list } from '../../lib/fmt';
import { isObject, isolate } from '../../lib/format';
import { shortcutNeedsConfirmation } from '../../lib/saveModel';
import { useNotify } from '../../lib/useNotify';
import ConfirmAction from '../../ui/ConfirmAction';
import { isShortcut } from '../../ui/drawerParts';
import ReviewChanges from '../../ui/ReviewChanges';
import SaveBar from '../../ui/SaveBar';
import { useUid } from '../../ui/uid';
import { PRIMARY_TEXT } from '../saveTexts';
import ReviewValue from './ReviewValue';
import { applyProps, effectOf } from './saveParts';
import { labelOf } from './settingsParts';

/**
 * The save bar of the console's Settings tab (docs/UI-REDESIGN.md sections 6.3 and 8.6): what is
 * unsaved, the effect of all changes (`save`, consoleSave() of lib/consoleSave.js), the save
 * buttons, "Review changes" (field by field, the linked fields marked, secrets never shown) and
 * "Discard". A save that disables the application asks "Disable ...?" first. Ctrl+S (Cmd+S) sends
 * what the primary button would while the bar shows, outside any dialog, through the restart question
 * where the account wants it (section 5.6; not asked in Advanced unless chosen, decision D4); where
 * nothing can be sent it says why. `onAttempt()`: a save was tried that cannot go (its checks show);
 * `onFailed()` / `onSaved()`: how a save ended.
 */
const ConsoleBar = ({ app, form, save, closed, onAttempt, onFailed, onSaved }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const effectId = useUid('console-effect');
    const [reviewing, setReviewing] = useState(false);
    // The restart question of Ctrl+S ({level, primary, mode}) and the question of a save that disables ({mode}).
    const [ask, setAsk] = useState(null);
    const [disabling, setDisabling] = useState(null);
    const { ctx, status } = app;
    const domain = app.data && isObject(app.data.domain) ? String(app.data.domain.displayName || app.data.domain.name || '') : '';

    const sent = mode => form.save(mode).then(result => {
        if (result && !result.ok) {
            onFailed();
        } else if (result && result.ok) {
            onSaved();
        }
        return result;
    });
    const send = mode => {
        if (save.primary.confirm === 'disable') {
            setDisabling({ mode });
            return;
        }
        sent(mode);
    };
    const canSend = !save.primary.disabled && !closed;

    const latest = useRef(null);
    latest.current = { save, canSend, shown: form.barDirty, send, prefs: app.prefs ? app.prefs.values : null, status };
    useEffect(() => {
        const onKey = event => {
            const now = latest.current;
            if (!isShortcut(event) || !now.shown) {
                return;
            }
            const target = event.target && typeof event.target.closest === 'function' ? event.target : null;
            if (target && target.closest('[role="dialog"]')) {
                return;
            }
            event.preventDefault();
            if (!now.canSend) {
                onAttempt();
                const reason = document.querySelector('[data-rw-save-bar] .rw-reason');
                if (reason && reason.textContent.trim()) {
                    notify.announce(reason.textContent.trim());
                }
                return;
            }
            if (shortcutNeedsConfirmation(now.save, { status: now.status, prefs: now.prefs, view: 'advanced' })) {
                setAsk({ level: now.save.level, primary: now.save.primary.id, mode: now.save.primary.mode || 'auto' });
                return;
            }
            now.send(now.save.primary.mode || 'auto');
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const titleOf = id => (sectionById(id) ? translate(sectionById(id).title) : id);
    const unsaved = form.dirtySections.filter(id => id !== 'isolation').map(titleOf);
    const groups = [];
    reviewRows(form.sections, form.cards, form.base, form.values).forEach(row => {
        let group = groups.filter(item => item.key === row.section)[0];
        if (!group) {
            group = { key: row.section, title: <Translate content={sectionById(row.section).title} />, rows: [] };
            groups.push(group);
        }
        const value = shown => (
            <ReviewValue field={row.field} value={shown} secret={row.secret} runtimes={ctx.runtimes} limitDefaults={ctx.app.limitDefaults || null} />
        );
        group.rows.push({
            key: `${row.field}:${row.name || ''}`,
            label: row.name !== null ? <bdi className="rw-code" dir="ltr" lang="en" translate="no">{row.name}</bdi> : <Translate content={labelOf(row.card, row.field) || row.field} />,
            along: row.along,
            before: value(row.before),
            after: value(row.after),
        });
    });
    const restartTitle = ask && ask.level === 'build' ? 'Confirm.deploy.title' : 'Confirm.restart.title';
    return [
        form.barDirty ? (
            <SaveBar
                key="bar"
                title={unsaved.length ? <Translate content="Console.saveBar.unsaved" params={{ sections: list(unsaved) }} /> : null}
                label={translate('Domain.form.title')}
                effect={effectOf(save, translate, effectId)}
                apply={applyProps(save, { closed, describedBy: effectId, onSave: send, onRefused: onAttempt })}
                busy={form.busy}
                onReview={groups.length ? () => setReviewing(true) : null}
                onDiscard={save.edits.length ? () => {
                    form.discardBar();
                    onSaved();
                } : null}
            />
        ) : null,
        <ReviewChanges key="review" isOpen={reviewing && groups.length > 0} groups={groups} onClose={() => setReviewing(false)} />,
        <ConfirmAction
            key="restart"
            isOpen={Boolean(ask)}
            title={<Translate content={restartTitle} params={{ domain: isolate(domain) }} />}
            consequences={<Translate content="Confirm.restart.body" />}
            confirmLabel={<Translate content={ask && PRIMARY_TEXT[ask.primary] ? PRIMARY_TEXT[ask.primary] : 'Save.action.restart'} />}
            dontAskAgain
            onConfirm={({ dontAskAgain = false } = {}) => {
                const mode = ask ? ask.mode : 'auto';
                if (dontAskAgain && app.prefs) {
                    app.prefs.set('confirmRestart', false);
                }
                setAsk(null);
                send(mode);
            }}
            onClose={() => setAsk(null)}
        />,
        <ConfirmAction
            key="disable"
            isOpen={Boolean(disabling)}
            intent="danger"
            title={<Translate content="Confirm.disable.title" params={{ domain: isolate(domain) }} />}
            consequences={<Translate content="Confirm.disable.body" />}
            confirmLabel={<Translate content="Card.danger.disable" />}
            busy={form.busy}
            onConfirm={() => sent(disabling ? disabling.mode : 'auto').then(() => setDisabling(null))}
            onClose={() => setDisabling(null)}
        />,
    ];
};

ConsoleBar.propTypes = {
    app: PropTypes.object.isRequired,
    form: PropTypes.object.isRequired,
    save: PropTypes.object.isRequired,
    closed: PropTypes.bool,
    onAttempt: PropTypes.func.isRequired,
    onFailed: PropTypes.func.isRequired,
    onSaved: PropTypes.func.isRequired,
};

export default ConsoleBar;
