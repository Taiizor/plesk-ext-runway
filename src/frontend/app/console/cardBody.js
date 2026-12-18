// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import { Translate } from '@plesk/plesk-ext-sdk';
import { cardEditable, cardSummary, featureGap } from '../../lib/cards';
import { CARD_REASONS } from '../../lib/catalogue';
import { pageAnchor } from '../../ui/focus';
import InlineNotice from '../../ui/InlineNotice';
import KeyValueList from '../../ui/KeyValueList';
import { formOf } from '../cards';
import DangerForm from '../cards/DangerForm';
import { lockedItems } from '../CardDrawers';
import { managedItems } from '../SimpleView';

/** Fields of the application's configuration that the other cards' forms read from `ctx.config`. */
const CONFIG_FIELDS = ['runtime', 'toolchain', 'appRoot', 'mode', 'listen', 'mountPath', 'buildCmd', 'startCmd', 'zeroDowntime'];

/**
 * The context a card's form gets in the console's Settings tab: the page's without the lists of the
 * history and the releases (they are the Deployments tab's: a section stays about one screen), with
 * the values of the other sections where a form reads the application's configuration.
 */
export const partContext = (card, formCtx, values) => {
    if (card.id === 'source') {
        return { ...formCtx, lists: false };
    }
    const config = { ...formCtx.config };
    CONFIG_FIELDS.forEach(field => {
        if (Object.prototype.hasOwnProperty.call(values, field)) {
            config[field] = values[field];
        }
    });
    return { ...formCtx, lists: false, config, worker: config.mode === 'worker' || config.listen === 'none' };
};

/**
 * What a part of a section of the Settings tab shows (docs/UI-REDESIGN.md sections 6.2 and 10): the
 * card's form inline (the same component the drawer of simple mode hosts), the administrator's values
 * read only for a customer, the loading or failure of the answer the card needs, the danger zone's
 * own form (a removal leaves a page without an application: the focus goes to the header's first
 * action, "Use the guided setup"), and the isolation policy with its own values.
 */
export const cardBody = (card, { app, form, formCtx, fieldErrors, isolationErrors, heroBusy = false, domain = '', translate, notify }) => {
    const { ctx, describe } = app;
    if (card.id === 'managed') {
        return <KeyValueList items={managedItems(cardSummary(card, ctx))} />;
    }
    if (!cardEditable(card, ctx)) {
        return (
            <div className="rw-stack">
                <p className="rw-secondary"><Translate content={CARD_REASONS[card.lockedReason] || CARD_REASONS.managedByAdmin} /></p>
                <KeyValueList items={lockedItems(card, ctx)} />
            </div>
        );
    }
    const gap = card.needs ? featureGap(ctx, card.needs) : null;
    if (gap) {
        const reload = () => (app.features && app.features[card.needs] ? app.features[card.needs].reload() : app.page.reload());
        return gap.state === 'loading' ? <p className="rw-secondary" data-rw-part-loading=""><Translate content="Common.loading" /></p>
            : <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} onRetry={reload} />;
    }
    if (card.id === 'danger') {
        return (
            <DangerForm ctx={formCtx} describe={describe} domain={domain} busy={Boolean(heroBusy) || form.busy} inline onDone={(kind, result) => {
                notify.success((result && result.message) || translate(kind === 'remove' ? 'Domain.messages.removed' : 'Domain.messages.saved'));
                if (kind === 'remove') {
                    // The page has no application now: the focus goes to the header's first action ("Use the guided setup").
                    form.discard();
                    app.setStatus(null);
                    setTimeout(() => {
                        const target = document.querySelector('[data-rw-hero-actions] button') || pageAnchor();
                        if (target) {
                            target.focus();
                        }
                    }, 300);
                }
                app.page.reload();
                app.refreshStatus();
                app.reloadFeatures();
            }} />
        );
    }
    const Form = formOf(card.id);
    if (card.id === 'isolation') {
        return <Form values={form.isolation.values} errors={isolationErrors} onChange={form.isolation.change} ctx={partContext(card, formCtx, form.values)} readOnly={false} />;
    }
    return Form ? <Form values={form.values} errors={fieldErrors} onChange={form.change} ctx={partContext(card, formCtx, form.values)} readOnly={false} /> : null;
};
