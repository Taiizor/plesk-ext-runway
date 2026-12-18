// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, RouterLink, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { attentionActions, rowCause } from '../lib/home';
import { attentionQueue } from '../lib/overview';
import { icon } from '../ui/icons';
import StatusBadge from '../ui/StatusBadge';
import { textParams } from '../ui/TaskCard';
import { controlId, nameId } from './RowCells';
import { CAUSE_TEXT, STATE_TEXT } from './texts';

/**
 * The attention queue of the home (docs/UI-REDESIGN.md section 2.3): one line per application that
 * needs attention, at most three, with its state, its cause and the action that fixes it (View
 * logs, Start again); then "Show all (N)", which filters the list. A cause only an administrator
 * can fix gives a customer the line "Your administrator has to fix this." instead of an action. No
 * time of failure: the API has none. The lines are a list in a region named like the filter they
 * belong to (no hidden heading: a heading that cannot be seen reads as a cut label).
 */
const AttentionQueue = ({ apps, isAdmin, busy = [], links, onStart, onShowAll, locale = null }) => {
    const translate = useTranslate();
    const queue = attentionQueue(apps, undefined, { isAdmin, locale });
    if (!queue.total) {
        return null;
    }
    return (
        <section className="rw-home-attention" aria-label={translate('Overview.filterAttention')} data-rw-attention="">
            <ul className="rw-home-attention__list">
                {queue.items.map(({ row, describe }) => {
                    const cause = rowCause(describe);
                    const actions = attentionActions(describe, isAdmin);
                    const working = busy.indexOf(row.domainId) !== -1;
                    // The ids of the list are taken by its own rows: these controls name the line's link.
                    const lineName = `${nameId(row)}-attention`;
                    return (
                        <li key={row.domainId} className="rw-home-attention__item" data-rw-attention-row={String(row.domainId)}>
                            <StatusBadge intent={describe.intent} progress={working}>
                                <Translate content={STATE_TEXT[describe.state] || STATE_TEXT.failed} />
                            </StatusBadge>
                            <RouterLink id={lineName} className="rw-home-attention__name" to={links.page(row)}>{row.displayName || row.domain}</RouterLink>
                            {cause ? (
                                <span className="rw-home-attention__cause">
                                    <Translate content={CAUSE_TEXT[cause.id]} params={textParams(cause.params)} />
                                </span>
                            ) : null}
                            <span className="rw-home-attention__actions">
                                {!isAdmin && describe.adminOnly && !actions.length ? (
                                    <span className="rw-reason"><Translate content="Ui.adminMustFix" /></span>
                                ) : null}
                                {actions.map(action => {
                                    const id = `${controlId(row, action.id)}-attention`;
                                    if (action.id === 'logs') {
                                        return (
                                            <Button key="logs" id={id} className="rw-target" component={RouterLink} to={links.logs(row, action.params)} aria-labelledby={`${id} ${lineName}`} data-rw-action="logs">
                                                <Translate content="Task.logs.title" />
                                            </Button>
                                        );
                                    }
                                    if (action.id === 'start') {
                                        return (
                                            <Button
                                                key="start"
                                                id={id}
                                                className="rw-target"
                                                icon={icon('start')}
                                                state={working ? 'loading' : undefined}
                                                onClick={working ? undefined : () => onStart(row)}
                                                aria-labelledby={`${id} ${lineName}`}
                                                data-rw-action="start"
                                            >
                                                <Translate content="App.action.startAgain" />
                                            </Button>
                                        );
                                    }
                                    return (
                                        <Button key="open" id={id} className="rw-target" component={RouterLink} to={links.page(row)} aria-labelledby={`${id} ${lineName}`} data-rw-action="open">
                                            <Translate content="Home.row.open" />
                                        </Button>
                                    );
                                })}
                            </span>
                        </li>
                    );
                })}
            </ul>
            {queue.total > queue.items.length ? (
                <Button ghost className="rw-target" onClick={onShowAll} data-rw-action="show-attention">
                    <Translate content="Home.attention.showAll" params={{ count: number(queue.total) }} />
                </Button>
            ) : null}
        </section>
    );
};

AttentionQueue.propTypes = {
    apps: PropTypes.array.isRequired,
    isAdmin: PropTypes.bool.isRequired,
    busy: PropTypes.arrayOf(PropTypes.number),
    links: PropTypes.shape({ page: PropTypes.func.isRequired, logs: PropTypes.func.isRequired }).isRequired,
    onStart: PropTypes.func.isRequired,
    onShowAll: PropTypes.func.isRequired,
    locale: PropTypes.string,
};

export default AttentionQueue;
