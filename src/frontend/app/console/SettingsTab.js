// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { saveGate } from '../../lib/actions';
import { cardById, cardOfField, featureOptions } from '../../lib/cards';
import { sectionById } from '../../lib/consoleForm';
import { consoleSave } from '../../lib/consoleSave';
import { isObject } from '../../lib/format';
import { isBusy, usePolling } from '../../lib/hooks';
import { OPERATIONS_POLL_DEPLOY_MS, OPERATIONS_POLL_MS } from '../../lib/intervals';
import { useRouter } from '../../lib/router';
import { useNotify } from '../../lib/useNotify';
import { nestErrors, useErrorBox } from '../../ui/drawerParts';
import SectionNav from '../../ui/SectionNav';
import SettingsSection from '../../ui/SettingsSection';
import { useFormCtx } from '../formCtx';
import { cardBody } from './cardBody';
import ConsoleBar from './ConsoleBar';
import IsolationSave from './IsolationSave';
import SaveFailures from './SaveFailures';
import { clientBox, errorCounts, errorEntries, findEntries, formChecks } from './settingsParts';
import { useSectionFocus } from './useSectionFocus';

/** The sections whose cards list what the operations answer keeps changing, with the option that has to be on. */
const POLLED = { deployments: ['history', 'releases'], notifications: ['notifications'] };

/**
 * The Settings tab of the Advanced console (docs/UI-REDESIGN.md sections 6.2, 6.3, 6.6 and 8.5): the
 * section navigation with "Find a setting", one section at a time with the forms of its cards inline
 * (the same components the drawers of simple mode host), and one sticky save bar for all of them
 * (app/console/ConsoleBar.js); the Isolation section ends with its own confirmed button
 * (app/console/IsolationSave.js), the Danger zone holds "Enable the application" and "Remove".
 *
 * - The form is the page's (`form`, app/console/useConsoleForm.js): a change of tab or section keeps
 *   it; the sections with unsaved changes, errors or changes not applied yet are marked.
 * - `section` of the address selects a section (or the section of a card, whose part's heading then
 *   takes the focus), replacing the entry, and its heading takes the focus; "Find a setting" and a
 *   link of the error summary open a section with the focus on the field. In a section of several
 *   cards (Deployments) the parts fold: open are the card of the address (or the first), what the
 *   user opened, and every card with unsaved changes or errors.
 * - The client checks of the changed cards show under the fields the user changed, all of them after
 *   a save was tried; the server's refusals under their fields and in the summary, the failures that
 *   no field shows as a notice per request ("Not saved: ..."). The box of these notices takes the
 *   focus after a failed save, also one of "Save your changes before switching?" (`focus` "errors").
 * - The manual form of a domain without an application: the essential sections, and a bar whose
 *   button is "Save and deploy" ("Use the guided setup" is the header's).
 *
 * Its parts: the open section and the focus (useSectionFocus.js), what a part shows (cardBody.js),
 * the box of the failures (SaveFailures.js) and the client checks (formChecks() of settingsParts.js).
 */
const SettingsTab = ({ app, form, url, setUrl, actions = null, onAction = null, heroBusy = false, focus = null, onFocused = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const router = useRouter();
    const root = useRef(null);
    const errorsRef = useRef(null);
    const { ctx, describe, status } = app;
    const formCtx = useFormCtx({ app, mode: 'advanced', url, setUrl, router, actions, onAction });
    const domain = app.data && isObject(app.data.domain) ? String(app.data.domain.displayName || app.data.domain.name || '') : '';
    const { sections } = form;
    const [attempted, setAttempted] = useState(false);
    const [failedAt, setFailedAt] = useState(0);
    const { place, active, opened, setOpened, select } = useSectionFocus({ url, setUrl, sections, focus, onFocused, root, errorsRef });

    // The cards that read the operations answer read it again when the tab opens; it is polled while a section shows what keeps changing.
    useEffect(() => {
        if (app.features && app.features.operations && typeof app.features.operations.reload === 'function') {
            app.features.operations.reload();
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const options = featureOptions(ctx);
    usePolling(
        () => (app.features && app.features.operations ? app.features.operations.reload() : null),
        isBusy(isObject(status) ? status.deploy : null) ? OPERATIONS_POLL_DEPLOY_MS : OPERATIONS_POLL_MS,
        Boolean(POLLED[active] && POLLED[active].some(option => options[option])),
    );

    const { checks, shown: shownChecks } = formChecks(form, ctx, attempted, translate);
    const entries = errorEntries(sections, form.cards, form.fieldErrors, attempted ? clientBox(checks) : {});
    const counts = errorCounts(entries);
    // One errors object for the library Form per failure or attempt (it focuses the first field with an error when the object is another one).
    const fieldErrors = useErrorBox([failedAt, attempted], nestErrors({ ...clientBox(shownChecks), ...form.fieldErrors }));
    const isolationErrors = useErrorBox([form.isolation.error], nestErrors(form.isolation.errors.fields));
    const save = consoleSave(ctx, form.cards, form.base, form.values, {
        describe, status, valid: Object.keys(checks).length === 0, busy: form.busy || Boolean(heroBusy), manual: form.manual,
    });
    const closed = !saveGate(status).open;
    useEffect(() => {
        if (failedAt && errorsRef.current) {
            errorsRef.current.focus();
        }
    }, [failedAt]);

    const bodyOf = card => cardBody(card, { app, form, formCtx, fieldErrors, isolationErrors, heroBusy, domain, translate, notify });

    const section = sections.filter(item => item.id === active)[0] || null;
    const pendingFields = isObject(ctx.pending) && Array.isArray(ctx.pending.fields) ? ctx.pending.fields : [];
    const titleOf = id => (sectionById(id) ? translate(sectionById(id).title) : id);
    const hrefOf = id => {
        const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
        params.set('tab', 'settings');
        params.set('section', id);
        params.delete('card');
        return `?${params.toString()}`;
    };
    return (
        <div className="rw-settings" ref={root} data-rw-settings={form.manual ? 'manual' : 'console'}>
            <div className="rw-settings__nav">
                <SectionNav
                    sections={sections.map(item => ({
                        id: item.id,
                        title: <Translate content={item.title} />,
                        dirty: form.dirtySections.indexOf(item.id) !== -1,
                        errors: counts[item.id] || 0,
                        pending: item.cards.some(id => pendingFields.some(field => (cardOfField(field) || {}).id === id)),
                    }))}
                    active={active}
                    onSelect={id => select(id)}
                    hrefOf={hrefOf}
                    entries={findEntries(sections, translate).map(entry => ({
                        ...entry,
                        sectionTitle: <Translate content={sectionById(entry.section).title} />,
                        label: entry.labelKey ? <Translate content={entry.labelKey} /> : null,
                    }))}
                    onPick={entry => {
                        let ask = { section: entry.section, kind: 'heading', target: null };
                        if (entry.field === 'remove') {
                            ask = { section: entry.section, kind: 'selector', target: '[data-rw-action="remove"]' };
                        } else if (entry.field) {
                            ask = { section: entry.section, kind: 'field', target: entry.field, card: entry.card };
                        } else if (entry.card) {
                            ask = { section: entry.section, kind: 'part', target: entry.card };
                        }
                        select(entry.section, ask);
                    }}
                />
            </div>
            <div className="rw-settings__body">
                <SaveFailures boxRef={errorsRef} general={form.general} entries={entries} titleOf={titleOf} onJump={entry => select(entry.section, { section: entry.section, kind: 'field', target: entry.field, card: entry.card })} />
                {section ? (
                    <SettingsSection
                        key={section.id}
                        id={section.id}
                        title={<Translate content={section.title} />}
                        parts={section.cards.map(id => {
                            const card = cardById(id);
                            // Open: what the user opened (or, before, the card of the address or the first), and what is changed or wrong.
                            const chosen = opened[section.id] || [place.card && section.cards.indexOf(place.card) !== -1 ? place.card : section.cards[0]];
                            const forced = form.dirtyCards.indexOf(id) !== -1 || entries.some(entry => entry.card === id);
                            const open = chosen.indexOf(id) !== -1 || forced;
                            return {
                                id,
                                title: <Translate content={card.title} />,
                                benefit: card.benefit ? <Translate content={card.benefit} /> : null,
                                body: bodyOf(card),
                                open: section.cards.length > 1 ? open : undefined,
                                onToggle: () => setOpened(prev => {
                                    const now = section.cards.filter(other => (prev[section.id] || chosen).indexOf(other) !== -1);
                                    return { ...prev, [section.id]: open ? now.filter(other => other !== id) : now.concat(id) };
                                }),
                            };
                        })}
                        form={section.id === 'isolation'
                            ? (form.isolation.open ? { values: form.isolation.values, errors: isolationErrors, onChange: form.isolation.change } : null)
                            : { values: form.values, errors: fieldErrors, onChange: form.change }}
                    >
                        {section.id === 'isolation' && form.isolation.open ? <IsolationSave app={app} form={form} heroBusy={heroBusy} closed={closed} /> : null}
                    </SettingsSection>
                ) : null}
                <ConsoleBar
                    app={app}
                    form={form}
                    save={save}
                    closed={closed}
                    onAttempt={() => setAttempted(true)}
                    onFailed={() => setFailedAt(Date.now())}
                    onSaved={() => setAttempted(false)}
                />
            </div>
        </div>
    );
};

SettingsTab.propTypes = {
    app: PropTypes.object.isRequired,
    form: PropTypes.object.isRequired,
    url: PropTypes.object.isRequired,
    setUrl: PropTypes.func.isRequired,
    actions: PropTypes.object,
    onAction: PropTypes.func,
    heroBusy: PropTypes.oneOfType([PropTypes.bool, PropTypes.string]),
    focus: PropTypes.string,
    onFocused: PropTypes.func,
};

export default SettingsTab;
