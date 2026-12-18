// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { serverCardById, serverSetup } from '../lib/serverCards';
import { cardBody, cardChanges, cardFields, cardFormValues } from '../lib/settings';
import { URL_PARAMS, useUrlState } from '../lib/useUrlState';
import CardDrawer, { useCardParam } from '../ui/CardDrawer';
import { pageAnchor } from '../ui/focus';
import BuildTools from './forms/BuildTools';
import IsolationTools from './forms/IsolationTools';
import Load from './forms/Load';
import Runway from './forms/Runway';
import System from './forms/System';
import { cardLoadFailed } from './faces';
import HealthCards from './HealthCards';
import PoliciesInline from './PoliciesInline';
import PolicyCards from './PolicyCards';
import { POLICY_FORMS, WIDE } from './policyForms';
import SetupHelper from './SetupHelper';


/**
 * The Server page, /settings (docs/UI-REDESIGN.md section 3.5): the state first, then the cards,
 * each with its own drawer. The first-run "Server setup" list heads the page while the server is
 * not ready; "Server health" (build tools, isolation tools, Runway, system, load) shows what the
 * server has and starts what it needs; "Policies" (limits, ports, subscriptions, zero-downtime,
 * defaults for new applications, the server-wide webhook, updates) are the settings, one drawer
 * and one save per card, whose request carries that card's keys only (lib/settings.js cardBody()).
 *
 * A drawer is the URL parameter `card` (ui/CardDrawer.js useCardParam()): `?card=ports` opens the
 * ports; the drawer of a health card shows its facts and starts its own actions (the installation
 * of the tools, the update check, the self-update), a policy card's drawer is its form. A part of
 * the page that failed to load is an error of its own cards ("Retry" loads that part again); the
 * drawer of such a card, also opened by its address, says that its values could not be loaded,
 * with "Retry", instead of a form without them (or of nothing at all), and becomes the form once
 * they are there. `data` is server/useServerData.js.
 *
 * `view=advanced` ("Edit all policies on one page", WP5.2) shows the policy forms inline with the
 * console's save bar instead of the policy cards (server/PoliciesInline.js). A policy card opens no
 * drawer there: its section comes into view with the focus on its heading, whether the address names
 * it (`?view=advanced&card=ports`, which then leaves the address, replacing the entry) or "Set up" of
 * the first-run list does.
 */
const ServerPage = ({ data }) => {
    const { api, ctx, context, settings, server, update, metrics, toolchains, adminJob, prefs, checkAgain } = data;
    const drawer = useCardParam(URL_PARAMS.settings);
    const [url, setUrl] = useUrlState(URL_PARAMS.settings);
    // "Edit all policies on one page" (section 3.5, WP5.2): the policy forms inline with one save bar.
    const inline = url.view === 'advanced';
    const [showValues, setShowValues] = useState(false);
    // The card whose drawer is open, kept while the drawer closes (the library animates it out).
    const [last, setLast] = useState(null);
    const named = drawer.card ? serverCardById(drawer.card) : null;
    // A policy card is a section of the inline view there, not a drawer.
    const asked = named && !(inline && named.group === 'policies') ? named : null;
    if (asked && asked.id !== last) {
        setLast(asked.id);
    }
    const card = asked || (last ? serverCardById(last) : null);
    const isOpen = Boolean(asked);
    const isPolicy = Boolean(card && card.group === 'policies');
    // The section of a policy card in the inline view ({id}, a new object for each request).
    const [place, setPlace] = useState(null);
    const placed = inline && named && named.group === 'policies' ? named.id : null;
    useEffect(() => {
        if (placed) {
            setPlace({ id: placed });
            setUrl({ card: null }, { history: 'replace' });
        }
    }, [placed]); // eslint-disable-line react-hooks/exhaustive-deps
    const openCard = useCallback(id => {
        const target = serverCardById(id);
        if (inline && target && target.group === 'policies') {
            setPlace({ id });
            return;
        }
        drawer.open(id);
    }, [inline, drawer]);
    // A policy card whose values could not be loaded: its drawer explains and offers "Retry".
    const failed = isPolicy && cardLoadFailed(card, ctx);

    const reloads = {
        server: () => server.reload(),
        toolchains: () => toolchains.reload(),
        settings: () => settings.reload(),
        update: () => update.reload(),
        metrics: () => metrics.reload(),
    };
    const onAction = useCallback((target, action) => {
        if (action === 'retry') {
            (reloads[target.needs] || checkAgain)();
            return;
        }
        drawer.open(target.id);
    }, [drawer, checkAgain]); // eslint-disable-line react-hooks/exhaustive-deps

    const cardId = card ? card.id : null;
    const initial = useMemo(() => (isPolicy ? cardFormValues(cardId, settings.data) : null), [isPolicy, cardId, settings.data]);
    const changed = useMemo(() => cardChanges(cardId), [cardId]);
    const drawerCard = card ? {
        id: card.id,
        title: card.title,
        fields: cardFields(card.id),
        Form: isPolicy ? POLICY_FORMS[card.id] : null,
        size: WIDE.indexOf(card.id) === -1 ? 'xs' : 'sm',
    } : null;
    const drawerCtx = useMemo(() => ({
        server: ctx,
        settings: settings.data || null,
        fieldLimits: context.data && context.data.fieldLimits ? context.data.fieldLimits : null,
        api,
    }), [ctx, settings.data, context.data, api]);

    const save = ({ values, initial: before }) => api.post('settings', cardBody(cardId, before, values) || {});
    const saved = result => {
        if (result && typeof result === 'object') {
            settings.setData(result);
        }
    };

    const jobProps = {
        api,
        job: adminJob.job,
        jobBusy: adminJob.busy,
        onStarted: adminJob.started,
        onOpenJob: adminJob.openDrawer,
    };
    let view = null;
    if (card && !isPolicy) {
        switch (card.id) {
            case 'build-tools':
                view = <BuildTools ctx={ctx} {...jobProps} />;
                break;
            case 'isolation-tools':
                view = <IsolationTools ctx={ctx} {...jobProps} />;
                break;
            case 'runway':
                view = <Runway ctx={ctx} api={api} update={update} adminJob={adminJob} onOpenCard={drawer.open} />;
                break;
            case 'system':
                view = <System ctx={ctx} />;
                break;
            default:
                view = <Load ctx={ctx} />;
        }
    }

    const setup = serverSetup(ctx);
    const setupKnown = setup.items.every(item => item.done !== null);
    const gotIt = () => {
        prefs.set('serverSetup', 'dismissed');
        // The list goes with its button: the focus stays in the page's content.
        setTimeout(() => {
            const anchor = pageAnchor();
            if (anchor && (!document.activeElement || document.activeElement === document.body)) {
                anchor.focus();
            }
        }, 0);
    };

    return (
        <div className="rw-server" data-rw-server="">
            {setup.show && setupKnown ? <SetupHelper setup={setup} onOpenCard={openCard} onGotIt={gotIt} /> : null}
            <HealthCards
                ctx={ctx}
                updatedAt={server.updatedAt || null}
                checking={Boolean(server.isRefreshing)}
                onCheckAgain={checkAgain}
                onAction={onAction}
            />
            {inline ? (
                <PoliciesInline data={data} onShowCards={() => setUrl({ view: null })} place={place} />
            ) : (
                <PolicyCards
                    ctx={ctx}
                    showValues={showValues}
                    onToggleValues={() => setShowValues(!showValues)}
                    onAction={onAction}
                    onEditAll={() => setUrl({ view: 'advanced', card: null })}
                />
            )}
            {/* One place for the drawer: a policy and a health card's drawer are the same drawer, the failed one a drawer of its own. */}
            {failed ? (
                <CardDrawer
                    key="failed"
                    card={drawerCard}
                    isOpen={isOpen}
                    onClose={drawer.close}
                    readOnly={{
                        reason: <Translate content="State.loadFailed" />,
                        items: [],
                        actions: (
                            <Button className="rw-target" intent="primary" onClick={reloads.settings} data-rw-action="retry">
                                <Translate content="Common.retry" />
                            </Button>
                        ),
                    }}
                />
            ) : isPolicy ? (
                <CardDrawer
                    card={drawerCard}
                    ctx={drawerCtx}
                    isOpen={isOpen && Boolean(settings.data)}
                    onClose={drawer.close}
                    onSave={save}
                    onSaved={saved}
                    initial={initial}
                    changed={changed}
                    draftScope="server"
                    savedKey="Settings.saved"
                />
            ) : (
                <CardDrawer card={drawerCard} isOpen={isOpen} onClose={drawer.close} readOnly={{ reason: null, items: [] }}>
                    {view}
                </CardDrawer>
            )}
        </div>
    );
};

ServerPage.propTypes = {
    data: PropTypes.object.isRequired,
};

export default ServerPage;
