// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Heading, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { formErrors } from '../lib/api';
import { draftKey } from '../lib/draftStore';
import { list } from '../lib/fmt';
import { k } from '../lib/keys';
import { SERVER_CARDS } from '../lib/serverCards';
import { cardBody, cardChanges, cardFields, cardFormValues } from '../lib/settings';
import { useDirtyForm } from '../lib/useDirtyForm';
import { useLeaveGuard } from '../lib/useLeaveGuard';
import { useNotify } from '../lib/useNotify';
import ReviewValue from '../app/console/ReviewValue';
import DraftNotice from '../ui/DraftNotice';
import { isShortcut, nestErrors, useErrorBox } from '../ui/drawerParts';
import { focusWhenSettled } from '../ui/focus';
import FormErrorSummary from '../ui/FormErrorSummary';
import { icon } from '../ui/icons';
import InlineNotice from '../ui/InlineNotice';
import ReviewChanges from '../ui/ReviewChanges';
import SaveBar from '../ui/SaveBar';
import SettingsSection from '../ui/SettingsSection';
import { FIELD_LABELS, RAW_NUMBERS } from './faces';
import { POLICY_FORMS } from './policyForms';

/** A change of the view takes the form off the screen: the leave guard asks there. */
const GUARD_PARAMS = ['view'];
/** The policy cards, in the order of the page. */
const POLICIES = SERVER_CARDS.filter(card => card.group === 'policies');
/** Labels of the fields "Show all values" does not list (a write-only secret and its switch). */
const MORE_LABELS = {
    srv_notification_secret: k('Operations.notification_secret'),
    srv_clear_notification_secret: k('Operations.clear_notification_secret'),
};
const SECRETS = ['srv_notification_secret'];

/** The values of every policy card in one set (their fields have distinct names: "ops_", "srv_"). */
export const policyValues = settings => {
    const values = {};
    POLICIES.forEach(card => Object.assign(values, cardFormValues(card.id, settings)));
    return values;
};

/** The fields of every policy card a save would change. */
export const policyChanges = (before, after) => [].concat(...POLICIES.map(card => cardChanges(card.id)(before, after)));

/** The cards with a change ([ids]). */
export const dirtyPolicies = (before, after) => POLICIES.filter(card => cardChanges(card.id)(before, after).length > 0).map(card => card.id);

/**
 * The body of the one request of "Edit all policies on one page" (POST api/settings): the changed
 * keys of every dirty card, "opsDefaults" and "serverNotifications" as the partial objects their
 * cards send. null when nothing changed.
 */
export const policyBody = (before, after) => {
    let body = null;
    dirtyPolicies(before, after).forEach(id => {
        const part = cardBody(id, before, after);
        if (part) {
            body = { ...(body || {}), ...part };
        }
    });
    return body;
};

/** The card of a field ("portMin": ports), or null. */
const cardOfField = name => POLICIES.filter(card => cardFields(card.id).indexOf(name) !== -1)[0] || null;

/**
 * "Edit all policies on one page" of the Server page (`/settings?view=advanced`, docs/UI-REDESIGN.md
 * section 3.5): the forms of every policy card inline, each a section, with the save bar of the
 * console (the same SettingsSection and SaveBar, no form written twice), "Review changes" and one
 * request for all changed cards. The values follow api/settings while nothing is changed; leaving
 * with unsaved values asks (also "Show the policies as cards"), and a page that went away without
 * "Leave" offers its values again. A refused value stands under its field and in the error summary;
 * the box of the notices takes the focus once per failure, and a field the user types in keeps it.
 * `data` is server/useServerData.js; `onShowCards()` goes back to the cards. `place` ({id}, a new
 * object each time) names a policy card whose section comes into view with the focus on its heading
 * (a card of the address, "Set up" of the first-run list: a policy card opens no drawer here).
 */
const PoliciesInline = ({ data, onShowCards, place = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { api, ctx, context, settings } = data;
    const initial = useMemo(() => (settings.data ? policyValues(settings.data) : {}), [settings.data]);
    const form = useDirtyForm(initial, { changed: policyChanges });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    // The failures of a save so far: the focus goes to the notices once per failure.
    const [failedAt, setFailedAt] = useState(0);
    const [cleared, setCleared] = useState([]);
    const errorsRef = useRef(null);
    const [reviewing, setReviewing] = useState(false);
    const guard = useLeaveGuard(form.dirty && !busy, {
        params: GUARD_PARAMS,
        draft: { key: draftKey('', 'server', 'policies'), values: form.values, restore: values => form.replace(values) },
    });
    const formCtx = useMemo(() => ({
        server: ctx,
        settings: settings.data || null,
        fieldLimits: context.data && context.data.fieldLimits ? context.data.fieldLimits : null,
        api,
    }), [ctx, settings.data, context.data, api]);
    const dirty = dirtyPolicies(form.initial, form.values);

    const save = async () => {
        const body = policyBody(form.initial, form.values);
        if (!body || busy) {
            return;
        }
        const sent = form.values;
        setBusy(true);
        setError(null);
        setCleared([]);
        try {
            const result = await api.post('settings', body);
            guard.settle();
            form.commit(sent);
            if (result && typeof result === 'object') {
                settings.setData(result);
            }
            notify.success(translate('Settings.saved'));
        } catch (failure) {
            setError(failure || new Error('Save failed'));
            setFailedAt(count => count + 1);
        } finally {
            setBusy(false);
        }
    };
    const latest = useRef(null);
    latest.current = { dirty: form.dirty, save };
    useEffect(() => {
        const onKey = event => {
            if (!isShortcut(event) || !latest.current.dirty) {
                return;
            }
            if (event.target && typeof event.target.closest === 'function' && event.target.closest('[role="dialog"]')) {
                return;
            }
            event.preventDefault();
            latest.current.save();
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, []);
    useEffect(() => {
        if (failedAt && errorsRef.current) {
            errorsRef.current.focus();
        }
    }, [failedAt]);
    // A policy card of the address or of "Set up": its section, with the focus on its heading.
    const ready = Boolean(settings.data);
    useEffect(() => {
        if (!place || !ready) {
            return undefined;
        }
        return focusWhenSettled(() => document.querySelector(`[data-rw-policies-inline] [data-rw-section-heading="${place.id}"]`), { tries: 20 });
    }, [place, ready]);

    // The server's field errors under the fields (but not of a field changed since) and in the summary.
    const found = error ? formErrors(error) : {};
    const fieldErrors = {};
    Object.keys(found).forEach(name => {
        if (cardOfField(name) && cleared.indexOf(name) === -1) {
            fieldErrors[name] = found[name];
        }
    });
    // One errors object for good: the library Form focuses the first field with an error (half a second later) whenever
    // the object is another one. A new one per render took the focus from the field being typed in; even one per
    // failure would let the form of every section with an error take it to its own field, the last one winning. The
    // notices take it instead, once per failure (above), and their links lead to the fields.
    const errors = useErrorBox([], nestErrors(fieldErrors));

    if (!settings.data) {
        return (
            <div className="rw-server-policies-inline" data-rw-policies-inline="">
                {settings.error ? <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} onRetry={() => settings.reload()} />
                    : <p className="rw-secondary"><Translate content="Common.loading" /></p>}
            </div>
        );
    }

    const general = error && Object.keys(found).filter(name => cardOfField(name)).length === 0;
    const labelOf = name => FIELD_LABELS[name] || MORE_LABELS[name] || null;
    const summary = Object.keys(fieldErrors).map(name => ({
        key: name,
        section: <Translate content={cardOfField(name).title} />,
        field: labelOf(name) ? <Translate content={labelOf(name)} /> : null,
        message: Object.keys(fieldErrors[name]).map(key => fieldErrors[name][key]).join(' '),
        name,
    }));
    const change = (name, value) => {
        form.set(name, value);
        setCleared(prev => (prev.indexOf(name) === -1 ? prev.concat(name) : prev));
    };
    const groups = dirty.map(id => {
        const card = POLICIES.filter(item => item.id === id)[0];
        return {
            key: id,
            title: <Translate content={card.title} />,
            rows: cardChanges(id)(form.initial, form.values).map(name => ({
                key: name,
                label: labelOf(name) ? <Translate content={labelOf(name)} /> : <bdi>{name}</bdi>,
                before: <ReviewValue field={name} value={form.initial[name]} secret={SECRETS.indexOf(name) !== -1} raw={RAW_NUMBERS.indexOf(name) !== -1} />,
                after: <ReviewValue field={name} value={form.values[name]} secret={SECRETS.indexOf(name) !== -1} raw={RAW_NUMBERS.indexOf(name) !== -1} />,
            })),
        };
    });
    const jump = item => {
        const field = document.querySelector(`[data-rw-section="${cardOfField(item.name).id}"] [name="${item.name}"]`);
        if (field && typeof field.focus === 'function') {
            field.focus();
        }
    };
    return (
        <div className="rw-server-policies-inline" data-rw-policies-inline="">
            <div className="rw-card-grid__head">
                <Heading level={2} className="rw-card-grid__title"><Translate content="Server.policies.title" /></Heading>
                <div className="rw-card-grid__more">
                    <Button ghost className="rw-target" icon={icon('back')} onClick={onShowCards} data-rw-action="show-cards">
                        <Translate content="Server.showCards" />
                    </Button>
                </div>
            </div>
            {guard.draft ? <DraftNotice onRestore={guard.restoreDraft} onDiscard={guard.discardDraft} /> : null}
            <div className="rw-settings__errors" ref={errorsRef} tabIndex={-1} data-rw-policies-errors="">
                {general ? (
                    <div data-rw-save-failed="settings">
                        <InlineNotice intent="danger" title={error.code ? null : <Translate content="Ui.helperError" />} error={error} />
                    </div>
                ) : null}
                <FormErrorSummary items={summary} onJump={jump} />
            </div>
            {POLICIES.map(card => {
                const Form = POLICY_FORMS[card.id];
                return (
                    <SettingsSection
                        key={card.id}
                        id={card.id}
                        title={<Translate content={card.title} />}
                        headingLevel={3}
                        parts={[{ id: card.id, body: <Form values={form.values} onChange={change} ctx={formCtx} /> }]}
                        form={{ values: form.values, errors, onChange: change }}
                    />
                );
            })}
            {form.dirty ? (
                <SaveBar
                    title={<Translate content="Console.saveBar.unsaved" params={{ sections: list(dirty.map(id => translate(POLICIES.filter(card => card.id === id)[0].title))) }} />}
                    apply={{ mode: 'send', onSave: save }}
                    busy={busy}
                    onReview={() => setReviewing(true)}
                    onDiscard={() => {
                        form.reset();
                        setError(null);
                        guard.settle();
                    }}
                />
            ) : null}
            <ReviewChanges isOpen={reviewing && groups.length > 0} groups={groups} onClose={() => setReviewing(false)} />
        </div>
    );
};

PoliciesInline.propTypes = {
    data: PropTypes.object.isRequired,
    onShowCards: PropTypes.func.isRequired,
    place: PropTypes.shape({ id: PropTypes.string.isRequired }),
};

export default PoliciesInline;
