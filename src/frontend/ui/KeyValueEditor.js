// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Input, SegmentedControl, TextArea, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { changeRow, mergeEnv, newRow, parseEnv, serializeEnv, tableRows } from '../lib/env';
import { list, number } from '../lib/fmt';
import { isolate } from '../lib/format';
import { useNotify } from '../lib/useNotify';
import { icon } from './icons';
import { useUid } from './uid';

/** The largest .env file "Import" reads: the server keeps at most 200 variables of 8 KiB each. */
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

const text = value => (value === null || value === undefined ? '' : String(value));

/** The text of a chosen file (FileReader where File.text() is missing). */
const readFile = chosen => (typeof chosen.text === 'function' ? chosen.text() : new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read'));
    reader.readAsText(chosen);
}));

/**
 * Environment variables as a table and as raw text (docs/UI-REDESIGN.md sections 3.3, 5.6 and
 * 9.4). `value` is the .env text and `onChange(text)` gets the new one; the table edits the rows
 * of lib/env.js, which keep the comments, the blank lines, the order and the notation of every
 * line nobody changed, so switching between "Table" and "Raw .env" loses nothing.
 *
 * - A row: the name (left to right), the value (its own direction, masked until "Show value"),
 *   "Show value" or "Hide value" and "Delete variable", each field and icon named with its words
 *   and the variable's name (aria-labelledby of a hidden text with the name: "Name DATABASE_URL",
 *   "Show value DATABASE_URL").
 * - The raw text says that only the variables are saved (the server keeps no comments and no
 *   blank lines: a comment alone is no change, and it is gone after the next save).
 * - `reserved` is said as a list whose names are isolated one by one, so that the words of a
 *   right-to-left language between them keep their direction.
 *   A row that the user adds shows its value.
 * - Enter never submits the form around it: in a name it moves to that row's value, in the value of
 *   the last row it adds a row and moves to its name, anywhere else it does nothing (typing a
 *   variable and pressing Enter cannot restart production).
 * - After a row is deleted the focus goes to the next row, or the one before, or "Add variable".
 * - "Search variables" filters the rows by name; rows the user is adding stay.
 * - "Import a .env file" adds a file's variables (a name that exists takes the file's value in
 *   its place, everything else of the file goes to the end) and says how many it brought.
 * - `reserved`: the names Runway sets itself, said under the editor. `disabled`: read-only (the
 *   stored variables could not be loaded: nothing is sent). `errors`: the server's messages.
 */
const KeyValueEditor = ({ value = '', onChange, disabled = false, reserved = [], errors = [] }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const id = useUid('kv');
    const [view, setView] = useState('table');
    const [query, setQuery] = useState('');
    const [rows, setRows] = useState(() => parseEnv(value));
    const [seen, setSeen] = useState(text(value));
    const [shown, setShown] = useState([]);
    // Rows added or edited since the search changed: they stay while the user types in them.
    const [pinned, setPinned] = useState([]);
    const next = useRef(rows.length + 1);
    const focusNext = useRef(null);
    const host = useRef(null);
    const file = useRef(null);

    // A text from outside (the raw view, an import, Discard, a restored draft): the rows follow it.
    if (text(value) !== seen) {
        setSeen(text(value));
        if (serializeEnv(rows) !== text(value)) {
            const parsed = parseEnv(value, next.current);
            next.current += parsed.length;
            setRows(parsed);
        }
    }

    useEffect(() => {
        const target = focusNext.current;
        focusNext.current = null;
        if (!target || !host.current) {
            return;
        }
        const element = host.current.querySelector(target);
        if (element && typeof element.focus === 'function') {
            element.focus();
        }
    });

    const wanted = query.trim().toLowerCase();
    const matches = row => !wanted || pinned.indexOf(row.id) !== -1 || row.name.toLowerCase().indexOf(wanted) !== -1;
    const visible = tableRows(rows).filter(matches);

    const update = nextRows => {
        setRows(nextRows);
        const serialized = serializeEnv(nextRows);
        setSeen(serialized);
        onChange(serialized);
    };
    const edit = (row, patch) => {
        if (wanted && pinned.indexOf(row.id) === -1) {
            setPinned(prev => prev.concat(row.id));
        }
        update(changeRow(rows, row.id, patch));
    };
    const add = () => {
        const row = newRow(next.current);
        next.current += 1;
        setShown(prev => prev.concat(row.id));
        setPinned(prev => prev.concat(row.id));
        focusNext.current = `[data-rw-kv-name="${row.id}"]`;
        update(rows.concat(row));
    };
    const remove = row => {
        const at = visible.findIndex(item => item.id === row.id);
        const after = visible[at + 1] || visible[at - 1] || null;
        focusNext.current = after ? `[data-rw-kv-name="${after.id}"]` : '[data-rw-action="add-variable"]';
        update(rows.filter(item => item.id !== row.id));
    };
    const toggle = row => setShown(prev => (prev.indexOf(row.id) === -1 ? prev.concat(row.id) : prev.filter(item => item !== row.id)));
    const search = event => {
        setQuery(event.target.value);
        setPinned([]);
    };
    const last = visible.length ? visible[visible.length - 1] : null;

    const onNameKey = (event, row) => {
        if (event.key !== 'Enter') {
            return;
        }
        event.preventDefault();
        focusNext.current = `[data-rw-kv-value="${row.id}"]`;
        // Nothing re-renders by itself: move now.
        const element = host.current ? host.current.querySelector(focusNext.current) : null;
        focusNext.current = null;
        if (element) {
            element.focus();
        }
    };
    const onValueKey = (event, row) => {
        if (event.key !== 'Enter') {
            return;
        }
        event.preventDefault();
        if (!disabled && last && row.id === last.id) {
            add();
        }
    };

    const pick = () => {
        if (file.current) {
            file.current.value = '';
            file.current.click();
        }
    };
    const imported = event => {
        const chosen = event.target.files && event.target.files[0];
        if (!chosen) {
            return;
        }
        const fail = () => notify.error(translate('Card.env.importFailed'));
        if (chosen.size > MAX_IMPORT_BYTES) {
            fail();
            return;
        }
        readFile(chosen).then(content => {
            const merged = mergeEnv(value, content);
            if (merged.text !== text(value)) {
                onChange(merged.text);
            }
            notify.announce(translate('Card.env.imported', { count: number(merged.added + merged.replaced) }));
        }, fail);
    };

    const nameHead = `${id}-name`;
    const valueHead = `${id}-value`;
    const words = { show: `${id}-show`, hide: `${id}-hide`, remove: `${id}-remove` };
    const messages = [].concat(errors || []).filter(Boolean);
    return (
        <div className="rw-kv" ref={host} data-rw-kv={view}>
            <div className="rw-kv__bar">
                <SegmentedControl
                    aria-label={translate('Card.env.editAs')}
                    selected={view}
                    onChange={setView}
                    buttons={[
                        { value: 'table', title: <Translate content="Domain.envTable" />, 'data-rw-action': 'env-table' },
                        { value: 'raw', title: <Translate content="Domain.envRaw" />, 'data-rw-action': 'env-raw' },
                    ]}
                />
                <Button className="rw-target" icon={icon('upload')} onClick={pick} disabled={disabled} data-rw-action="import-env">
                    <Translate content="Card.env.import" />
                </Button>
                <input
                    ref={file}
                    type="file"
                    accept=".env,.txt,text/plain"
                    className="rw-visually-hidden"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={imported}
                    data-rw-env-file=""
                />
            </div>
            <span hidden id={words.show}>{translate('Domain.envShow')}</span>
            <span hidden id={words.hide}>{translate('Domain.envHide')}</span>
            <span hidden id={words.remove}>{translate('Domain.envDelete')}</span>
            {view === 'table' ? (
                <div className="rw-kv__table">
                    <Input
                        className="rw-kv__search"
                        size="fill"
                        type="search"
                        value={query}
                        placeholder={translate('Card.env.search')}
                        aria-label={translate('Card.env.search')}
                        onChange={search}
                        onKeyDown={event => event.key === 'Enter' && event.preventDefault()}
                        data-rw-kv-search=""
                    />
                    <div className="rw-kv__head" aria-hidden="true">
                        <span id={nameHead}><Translate content="Domain.workers.name" /></span>
                        <span id={valueHead}><Translate content="Card.env.value" /></span>
                    </div>
                    <ul className="rw-kv__rows" role="list">
                        {visible.map(row => {
                            const rowName = `${id}-row-${row.id}`;
                            const open = shown.indexOf(row.id) !== -1;
                            return (
                                <li key={row.id} className="rw-kv__row" data-rw-kv-row={row.name}>
                                    <span hidden id={rowName}>{row.name}</span>
                                    <Input
                                        className="rw-kv__name"
                                        size="fill"
                                        value={row.name}
                                        disabled={disabled}
                                        dir="ltr"
                                        lang="en"
                                        translate="no"
                                        spellCheck={false}
                                        autoComplete="off"
                                        autoCapitalize="none"
                                        aria-labelledby={`${nameHead} ${rowName}`}
                                        onChange={event => edit(row, { name: event.target.value })}
                                        onKeyDown={event => onNameKey(event, row)}
                                        data-rw-kv-name={row.id}
                                    />
                                    <Input
                                        className="rw-kv__value"
                                        size="fill"
                                        type={open ? 'text' : 'password'}
                                        value={row.value}
                                        disabled={disabled}
                                        dir="auto"
                                        spellCheck={false}
                                        autoComplete="new-password"
                                        autoCapitalize="none"
                                        data-1p-ignore="true"
                                        data-lpignore="true"
                                        aria-labelledby={`${valueHead} ${rowName}`}
                                        onChange={event => edit(row, { value: event.target.value })}
                                        onKeyDown={event => onValueKey(event, row)}
                                        data-rw-kv-value={row.id}
                                    />
                                    <span className="rw-kv__actions">
                                        <Button
                                            ghost
                                            className="rw-target-icon"
                                            icon={icon(open ? 'hide' : 'show')}
                                            tooltip={translate(open ? 'Domain.envHide' : 'Domain.envShow')}
                                            aria-labelledby={`${open ? words.hide : words.show} ${rowName}`}
                                            aria-pressed={open ? 'true' : 'false'}
                                            onClick={() => toggle(row)}
                                            data-rw-action="toggle-value"
                                        />
                                        <Button
                                            ghost
                                            className="rw-target-icon"
                                            icon={icon('remove')}
                                            tooltip={translate('Domain.envDelete')}
                                            aria-labelledby={`${words.remove} ${rowName}`}
                                            disabled={disabled}
                                            onClick={() => remove(row)}
                                            data-rw-action="remove-variable"
                                        />
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                    {query.trim() && !visible.length ? (
                        <p className="rw-secondary rw-kv__empty" data-rw-kv-empty=""><Translate content="ListEmptyView.filteredTitle" /></p>
                    ) : null}
                    <div>
                        <Button className="rw-target" icon={icon('add')} onClick={add} disabled={disabled} data-rw-action="add-variable">
                            <Translate content="Card.env.add" />
                        </Button>
                    </div>
                </div>
            ) : (
                <TextArea
                    aria-describedby={`${id}-raw-note`}
                    className="rw-kv__raw rw-code"
                    size="fill"
                    rows={10}
                    value={text(value)}
                    disabled={disabled}
                    dir="ltr"
                    lang="en"
                    translate="no"
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={translate('Domain.envRaw')}
                    placeholder={'KEY=value\n# comment'}
                    onChange={event => onChange(event.target.value)}
                    data-rw-kv-raw=""
                />
            )}
            {view === 'raw' ? (
                <p className="rw-secondary rw-kv__note" id={`${id}-raw-note`} data-rw-kv-raw-note="">
                    <Translate content="Card.env.rawNote" />
                </p>
            ) : null}
            {messages.length ? (
                <div className="rw-kv__errors" data-rw-error="">
                    {messages.map((message, index) => <p key={index} className="rw-kv__error">{message}</p>)}
                </div>
            ) : null}
            {reserved.length ? (
                <p className="rw-secondary rw-kv__note" data-rw-kv-reserved="">
                    <Translate content="Card.env.reserved" params={{ names: list(reserved.map(isolate)) }} />
                </p>
            ) : null}
        </div>
    );
};

KeyValueEditor.propTypes = {
    value: PropTypes.string,
    onChange: PropTypes.func.isRequired,
    disabled: PropTypes.bool,
    reserved: PropTypes.arrayOf(PropTypes.string),
    errors: PropTypes.arrayOf(PropTypes.node),
};

export default KeyValueEditor;
