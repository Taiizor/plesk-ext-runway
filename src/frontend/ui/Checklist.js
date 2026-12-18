// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Heading, Icon, Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import ActionMenu from './ActionMenu';
import { icon } from './icons';
import { useUid } from './uid';
import { useNarrow } from './useNarrow';

/**
 * "Recommended next steps" (docs/UI-REDESIGN.md section 5.4): the items of lib/cards.js
 * checklist() with "Done: 2 of 5" in the head. Done and open are an icon with a hidden text
 * ("Completed", "To do"), never a tick alone; an open item has "Set up", which opens its card. An
 * item whose state is unknown (its card is loading or failed) is neither: it has no button and no
 * mark. The head has "Hide" with "Hide for all applications" (`onHide("here" | "all")`); "View
 * options" undoes both. Below 768 px the list starts folded behind a disclosure button. When every
 * item is done the block is one line (`complete`), still with "Hide"; the page shows it so only in
 * the visit in which the last item was done (app/useAppData.js).
 *
 * - items: [{id, card, done, title}] (title: a node); done, total: the counts.
 * - onSetUp(card, event): the button of an open item.
 */
// i18n-keys: Ui.completed App.checklist.todo
const Checklist = ({ items, done, total, complete = false, onSetUp, onHide }) => {
    const titleId = useUid('checklist');
    const listId = useUid('checklist-items');
    // Below 768 px the list starts folded (section 5.1), and follows the width while nobody chose.
    const narrow = useNarrow();
    const [open, setOpen] = useState(() => !narrow);
    useEffect(() => {
        setOpen(!narrow);
    }, [narrow]);
    const count = <Translate content="Ui.doneOf" params={{ done: number(done), total: number(total) }} />;
    const hide = (
        <ActionMenu
            label={<Translate content="App.checklist.hide" />}
            action="hide-checklist"
            actions={[
                { key: 'hide-here', label: <Translate content="App.checklist.hide" />, onClick: () => onHide('here') },
                { key: 'hide-all', label: <Translate content="App.checklist.hideAll" />, onClick: () => onHide('all') },
            ]}
        />
    );
    if (complete) {
        return (
            <section className="rw-checklist rw-checklist--complete" aria-labelledby={titleId} data-rw-checklist="complete">
                <div className="rw-checklist__head">
                    <Icon name={icon('done')} size="16" className="rw-checklist__mark rw-checklist__mark--done" aria-hidden="true" />
                    <Heading level={2} className="rw-checklist__title" id={titleId}><Translate content="App.checklist.title" /></Heading>
                    <span className="rw-secondary" data-rw-checklist-count="">{count}</span>
                    <span className="rw-checklist__tools">{hide}</span>
                </div>
            </section>
        );
    }
    return (
        <section className="rw-checklist" aria-labelledby={titleId} data-rw-checklist="">
            <div className="rw-checklist__head">
                <Heading level={2} className="rw-checklist__title" id={titleId}><Translate content="App.checklist.title" /></Heading>
                <span className="rw-secondary" data-rw-checklist-count="">{count}</span>
                <span className="rw-checklist__tools">
                    <Button
                        ghost
                        className="rw-target rw-checklist__toggle"
                        icon={icon(open ? 'collapse' : 'expand')}
                        aria-expanded={open ? 'true' : 'false'}
                        aria-controls={listId}
                        aria-labelledby={titleId}
                        onClick={() => setOpen(!open)}
                        data-rw-action="toggle-checklist"
                    />
                    {hide}
                </span>
            </div>
            <ul className="rw-checklist__items" id={listId} hidden={!open}>
                {items.map(item => {
                    const labelId = `${listId}-${item.id}`;
                    let mark = null;
                    if (item.done === true) {
                        mark = <Icon name={icon('done')} size="16" className="rw-checklist__mark rw-checklist__mark--done" aria-hidden="true" />;
                    } else if (item.done === false) {
                        mark = <Icon name={icon('todo')} size="16" className="rw-checklist__mark" aria-hidden="true" />;
                    }
                    return (
                        <li key={item.id} className="rw-checklist__item" data-rw-item={item.id} data-rw-done={item.done === null ? 'unknown' : String(item.done)}>
                            <span className="rw-checklist__mark-box">{mark}</span>
                            {item.done === null ? null : (
                                <span className="rw-visually-hidden"><Translate content={item.done ? 'Ui.completed' : 'App.checklist.todo'} /></span>
                            )}
                            <span className="rw-checklist__label" id={labelId}>{item.title}</span>
                            {item.done === false && item.card ? (
                                <Button
                                    id={`${labelId}-button`}
                                    className="rw-target"
                                    onClick={event => onSetUp(item.card, event)}
                                    aria-labelledby={`${labelId}-button ${labelId}`}
                                    data-rw-action="set-up"
                                    data-rw-card={item.card}
                                >
                                    <Translate content="Overview.setUp" />
                                </Button>
                            ) : null}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
};

Checklist.propTypes = {
    items: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        card: PropTypes.string,
        done: PropTypes.bool,
        title: PropTypes.node.isRequired,
    })).isRequired,
    done: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
    complete: PropTypes.bool,
    onSetUp: PropTypes.func.isRequired,
    onHide: PropTypes.func.isRequired,
};

export default Checklist;
