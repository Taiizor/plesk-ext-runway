// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Environment variables as text (.env) and as rows of an editor (docs/UI-REDESIGN.md sections 3.3
 * and 9.4, `KeyValueEditor`). The server stores the variables only (App::parseEnv() and
 * formatEnv()): KEY=value lines in their order. The editor keeps what a text holds besides them
 * while it is being edited: comments, blank lines, the order, the notation of a line nobody
 * changed (quotes, an "export " prefix) and a line the server would refuse, which stays as it is
 * until the user fixes it and the server says what is wrong with it. Switching between the table
 * and the raw text therefore loses nothing, and a table edit rewrites only the line it changed.
 */

const text = value => (value === null || value === undefined ? '' : String(value));

/** The value of a line as the server reads it: trimmed, one level of matching quotes removed (escapes inside double quotes). */
const unquote = raw => {
    const value = raw.trim();
    if (value.length >= 2 && value[0] === '"' && value[value.length - 1] === '"') {
        return value.slice(1, -1).replace(/\\(["\\])/g, '$1');
    }
    if (value.length >= 2 && value[0] === "'" && value[value.length - 1] === "'") {
        return value.slice(1, -1);
    }
    return value;
};

/**
 * A line of a .env text: {kind, name, value, exported, raw}. kind: "variable" (NAME=value),
 * "comment" (a line that starts with #), "blank", or "invalid" (a line without "=", which the
 * server refuses with its line number; its text is the name, so that the table shows it).
 */
export const parseLine = line => {
    const raw = text(line);
    const trimmed = raw.trim();
    if (trimmed === '') {
        return { kind: 'blank', name: '', value: '', exported: false, raw };
    }
    if (trimmed[0] === '#') {
        return { kind: 'comment', name: '', value: '', exported: false, raw };
    }
    const exported = trimmed.indexOf('export ') === 0;
    const body = exported ? trimmed.slice(7).replace(/^\s+/, '') : trimmed;
    const at = body.indexOf('=');
    if (at === -1) {
        return { kind: 'invalid', name: trimmed, value: '', exported: false, raw };
    }
    return { kind: 'variable', name: body.slice(0, at).trim(), value: unquote(body.slice(at + 1)), exported, raw };
};

/**
 * A variable as one line, with the quoting of the server (App::formatEnv()): quoted when the
 * value has spaces at its ends, starts with a quote, or holds a double quote or a backslash.
 */
export const formatLine = (name, value, exported = false) => {
    const val = text(value);
    const quoted = val !== val.trim() || (val !== '' && (val[0] === '"' || val[0] === "'")) || val.indexOf('"') !== -1 || val.indexOf('\\') !== -1;
    const shown = quoted ? `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : val;
    return `${exported ? 'export ' : ''}${text(name).trim()}=${shown}`;
};

/** The lines of a text (any line end). An empty text has no line. */
const linesOf = value => (text(value) === '' ? [] : text(value).replace(/\r\n|\r/g, '\n').split('\n'));

/**
 * The rows of a .env text, one per line, each with an id that stays while the editor lives
 * (`firstId`: the id of the first row). Every line is a row; the table shows the variables and
 * the invalid lines, the rest is kept for the text.
 */
export const parseEnv = (value, firstId = 1) => linesOf(value).map((line, index) => ({ id: firstId + index, ...parseLine(line) }));

/**
 * The text of rows: a row nobody changed is its own line again (`raw`), a changed variable is
 * written anew (formatLine()), a variable without a name is left out (an empty row of the table,
 * or a name the user cleared).
 */
export const serializeEnv = rows => (Array.isArray(rows) ? rows : []).map(row => {
    if (!row) {
        return null;
    }
    if (row.kind === 'comment' || row.kind === 'blank') {
        return text(row.raw);
    }
    const before = typeof row.raw === 'string' ? parseLine(row.raw) : null;
    if (before && before.kind === row.kind && before.name === row.name && before.value === row.value) {
        return row.raw;
    }
    return text(row.name).trim() === '' ? null : formatLine(row.name, row.value, row.exported);
}).filter(line => line !== null).join('\n');

/** The rows the table shows: variables and invalid lines, in the order of the text. */
export const tableRows = rows => (Array.isArray(rows) ? rows : []).filter(row => row && (row.kind === 'variable' || row.kind === 'invalid'));

/** A new, empty variable row. */
export const newRow = id => ({ id, kind: 'variable', name: '', value: '', exported: false, raw: null });

/** The rows with one row's name or value changed: an invalid line becomes a variable once it is edited. */
export const changeRow = (rows, id, patch) => rows.map(row => (row.id === id ? { ...row, ...patch, kind: 'variable' } : row));

/**
 * A .env file added to a text ("Import a .env file"): a variable the text has already takes the
 * file's value in its place; everything else of the file (new variables, its comments) is added
 * at the end, in the file's order. {text, added, replaced}: the new text and how many variables
 * were added and replaced.
 */
export const mergeEnv = (current, imported) => {
    const all = parseEnv(current);
    const start = all.length;
    let next = start + 1;
    const index = {};
    all.forEach((row, at) => {
        if (row.kind === 'variable' && row.name !== '') {
            index[row.name] = at;
        }
    });
    let added = 0;
    let replaced = 0;
    parseEnv(imported).forEach(row => {
        const named = row.kind === 'variable' && row.name !== '';
        if (named && Object.prototype.hasOwnProperty.call(index, row.name)) {
            // A name the text has, or one the file names twice (the server keeps the last value).
            const at = index[row.name];
            if (all[at].value !== row.value) {
                all[at] = { ...all[at], value: row.value };
                replaced += at < start ? 1 : 0;
            }
            return;
        }
        if (named) {
            index[row.name] = all.length;
            added += 1;
        }
        all.push({ ...row, id: next });
        next += 1;
    });
    // No blank lines at the end of what the file brings.
    while (all.length > start && all[all.length - 1].kind === 'blank') {
        all.pop();
    }
    return { text: serializeEnv(all), added, replaced };
};
