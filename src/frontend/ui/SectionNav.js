// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Dropdown, Icon, Input, Menu, MenuItem, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { findSettings } from '../lib/consoleForm';
import { number } from '../lib/fmt';
import { useNotify } from '../lib/useNotify';
import { icon } from './icons';
import { useUid } from './uid';

/** How long the count of matches waits for the typing to pause before it is said. */
const SAY_MS = 600;

/** The marks of a section as [{key, role, text}]: unsaved changes, errors, changes saved but not applied. */
const marksOf = section => [
    section.dirty ? { key: 'dirty', role: 'edit', text: <Translate content="Ui.unsaved" /> } : null,
    section.errors ? { key: 'errors', role: 'error', text: <Translate content="Ui.errorCount" params={{ count: number(section.errors) }} /> } : null,
    section.pending ? { key: 'pending', role: 'time', text: <Translate content="Save.notApplied" /> } : null,
].filter(Boolean);

/** The marks after a link: an icon each, the words hidden for the eye (a dot alone is never the only sign). */
const Marks = ({ marks }) => (marks.length ? (
    <span className="rw-section-nav__marks" data-rw-marks={marks.map(mark => mark.key).join(' ')}>
        {marks.map(mark => (
            <span key={mark.key} className={`rw-section-nav__mark rw-section-nav__mark--${mark.key}`}>
                <Icon className="rw-mark-icon" name={icon(mark.role)} size="12" aria-hidden="true" />
                <span className="rw-visually-hidden">{mark.text}</span>
            </span>
        ))}
    </span>
) : null);

Marks.propTypes = {
    marks: PropTypes.array.isRequired,
};

/** The marks as visible words after the name (the menu below 992 px, where an icon alone would be cramped). */
const suffix = marks => (marks.length ? (
    <span className="rw-section-nav__suffix">
        {marks.map(mark => <span key={mark.key} className="rw-section-nav__suffix-part">{mark.text}</span>)}
    </span>
) : null);

/**
 * The section navigation of the console's Settings tab (docs/UI-REDESIGN.md sections 6.2 and 9.4):
 * a `nav` of links, the open section with `aria-current`, a section with unsaved changes, errors or
 * changes not applied yet marked by an icon and a hidden text ("Unsaved changes", "Errors: 1"); below
 * 992 px a menu whose button shows the open section, the marks as visible words. Above it "Find a
 * setting": the labels of every field of every section (`entries`: [{key, section, field, text,
 * label}] with the translated words to search and what a result shows) are searched as typed; a
 * result opens its section and puts the focus on the field (`onPick(entry)`), Esc empties the box.
 * `hrefOf(id)` is the address of a section (a link can be opened in a new tab); `onSelect(id)`
 * opens it in place.
 */
const SectionNav = ({ sections, active, onSelect, hrefOf, entries = [], onPick = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const id = useUid('sections');
    const [query, setQuery] = useState('');
    const results = findSettings(entries, query);
    const current = sections.filter(section => section.id === active)[0] || sections[0] || null;
    const timer = useRef(null);
    const typed = query.trim() !== '';
    useEffect(() => {
        clearTimeout(timer.current);
        if (typed) {
            timer.current = setTimeout(() => {
                notify.announce(results.length ? translate('Task.logs.matchCount', { count: number(results.length) }) : translate('Console.findNone'));
            }, SAY_MS);
        }
        return () => clearTimeout(timer.current);
    }, [query]); // eslint-disable-line react-hooks/exhaustive-deps
    const open = (event, section) => {
        if (event && (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
            return;
        }
        if (event) {
            event.preventDefault();
        }
        onSelect(section);
    };
    const pick = entry => {
        setQuery('');
        if (onPick) {
            onPick(entry);
        }
    };
    return (
        <div className="rw-section-nav" data-rw-section-nav={active || ''}>
            <div className="rw-find" role="search">
                <label className="rw-visually-hidden" htmlFor={`${id}-find`}><Translate content="Console.find" /></label>
                <Input
                    id={`${id}-find`}
                    type="search"
                    size="fill"
                    value={query}
                    placeholder={translate('Console.find')}
                    autoComplete="off"
                    aria-controls={typed ? `${id}-results` : undefined}
                    onChange={event => setQuery(event && event.target ? event.target.value : '')}
                    onKeyDown={event => {
                        if (event.key === 'Escape' && query) {
                            event.preventDefault();
                            event.stopPropagation();
                            setQuery('');
                        } else if (event.key === 'Enter') {
                            event.preventDefault();
                            if (results.length) {
                                pick(results[0]);
                            }
                        }
                    }}
                    data-rw-find=""
                />
                {typed ? (
                    <div className="rw-find__results" id={`${id}-results`} data-rw-find-results={results.length}>
                        {results.length ? (
                            <ul className="rw-find__list">
                                {results.map(entry => (
                                    <li key={entry.key}>
                                        <button type="button" className="rw-find__result" onClick={() => pick(entry)} data-rw-find-result={entry.key}>
                                            <span className="rw-find__section">{entry.sectionTitle}</span>
                                            {entry.label ? <span className="rw-find__label">{entry.label}</span> : null}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        ) : <p className="rw-secondary rw-find__none"><Translate content="Console.findNone" /></p>}
                    </div>
                ) : null}
            </div>
            <nav className="rw-section-nav__list" aria-label={translate('Console.sections')}>
                <ul>
                    {sections.map(section => {
                        const marks = marksOf(section);
                        const here = current && section.id === current.id;
                        return (
                            <li key={section.id}>
                                <a
                                    href={hrefOf(section.id)}
                                    className={here ? 'rw-section-nav__link rw-section-nav__link--active' : 'rw-section-nav__link'}
                                    aria-current={here ? 'true' : undefined}
                                    onClick={event => open(event, section.id)}
                                    data-rw-section-link={section.id}
                                >
                                    <span className="rw-section-nav__title">{section.title}</span>
                                    <Marks marks={marks} />
                                </a>
                            </li>
                        );
                    })}
                </ul>
            </nav>
            {current ? (
                <div className="rw-section-nav__menu" data-rw-section-menu="">
                    <Dropdown
                        menu={(
                            <Menu>
                                {sections.map(section => (
                                    <MenuItem key={section.id} onClick={() => onSelect(section.id)} data-rw-section-item={section.id}>
                                        <span className="rw-menu-item__stack">
                                            <span>{section.title}</span>
                                            {suffix(marksOf(section))}
                                        </span>
                                    </MenuItem>
                                ))}
                            </Menu>
                        )}
                    >
                        <Button caret className="rw-target rw-section-nav__menu-button" data-rw-action="section-menu">
                            <Fragment>
                                <span className="rw-visually-hidden"><Translate content="Console.sections" /></span>
                                <span>{current.title}</span>
                                {suffix(marksOf(current))}
                            </Fragment>
                        </Button>
                    </Dropdown>
                </div>
            ) : null}
        </div>
    );
};

SectionNav.propTypes = {
    sections: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        title: PropTypes.node.isRequired,
        dirty: PropTypes.bool,
        errors: PropTypes.number,
        pending: PropTypes.bool,
    })).isRequired,
    active: PropTypes.string,
    onSelect: PropTypes.func.isRequired,
    hrefOf: PropTypes.func.isRequired,
    entries: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string.isRequired,
        section: PropTypes.string.isRequired,
        text: PropTypes.string.isRequired,
        sectionTitle: PropTypes.node,
        label: PropTypes.node,
    })),
    onPick: PropTypes.func,
};

export default SectionNav;
