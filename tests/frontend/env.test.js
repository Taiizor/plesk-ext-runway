// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import {
    changeRow, formatLine, mergeEnv, newRow, parseEnv, parseLine, serializeEnv, tableRows,
} from '../../src/frontend/lib/env';
import { envVariables } from '../../src/frontend/lib/saveValues';

// The parser of the KeyValueEditor (WP3.2): comments, blank lines, the order and the notation of
// untouched lines survive every edit; the variables are what the server reads.

const SAMPLE = [
    '# Database',
    'DATABASE_URL="postgres://app@localhost/app"',
    '',
    'export LOG_LEVEL=debug',
    "GREETING='hello world'",
    'not a variable',
    '  # indented comment',
    'EMPTY=',
].join('\n');

test('a text comes back unchanged: comments, blank lines, order, quotes and export stay', () => {
    expect(serializeEnv(parseEnv(SAMPLE))).toBe(SAMPLE);
    // Windows line ends are read as line ends; the text that comes back has \n.
    expect(serializeEnv(parseEnv(SAMPLE.replace(/\n/g, '\r\n')))).toBe(SAMPLE);
    expect(parseEnv('')).toEqual([]);
    expect(serializeEnv([])).toBe('');
    expect(parseEnv(SAMPLE).map(row => [row.kind, row.name, row.value])).toEqual([
        ['comment', '', ''],
        ['variable', 'DATABASE_URL', 'postgres://app@localhost/app'],
        ['blank', '', ''],
        ['variable', 'LOG_LEVEL', 'debug'],
        ['variable', 'GREETING', 'hello world'],
        ['invalid', 'not a variable', ''],
        ['comment', '', ''],
        ['variable', 'EMPTY', ''],
    ]);
});

test('the table shows the variables and the invalid lines, in the order of the text, with ids that stay', () => {
    const rows = parseEnv(SAMPLE, 10);
    expect(rows.map(row => row.id)).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
    expect(tableRows(rows).map(row => row.name)).toEqual(['DATABASE_URL', 'LOG_LEVEL', 'GREETING', 'not a variable', 'EMPTY']);
});

test('an edit rewrites only its own line; the others keep their notation and the comments their place', () => {
    const rows = parseEnv(SAMPLE);
    const changed = changeRow(rows, rows[3].id, { value: 'info' });
    expect(serializeEnv(changed).split('\n')).toEqual([
        '# Database',
        'DATABASE_URL="postgres://app@localhost/app"',
        '',
        'export LOG_LEVEL=info',
        "GREETING='hello world'",
        'not a variable',
        '  # indented comment',
        'EMPTY=',
    ]);
    // A value that needs quotes gets the server's quoting.
    expect(serializeEnv(changeRow(rows, rows[4].id, { value: ' padded "x" ' })).split('\n')[4]).toBe('GREETING=" padded \\"x\\" "');
    // Removing a row removes its line only; a cleared name removes it as well.
    expect(serializeEnv(rows.filter(row => row.id !== rows[1].id)).split('\n').slice(0, 2)).toEqual(['# Database', '']);
    expect(serializeEnv(changeRow(rows, rows[1].id, { name: '' })).split('\n')).toHaveLength(7);
    // An invalid line becomes a variable once it is edited.
    const fixed = changeRow(rows, rows[5].id, { name: 'NOT_A_VARIABLE', value: 'yes' });
    expect(fixed[5].kind).toBe('variable');
    expect(serializeEnv(fixed).split('\n')[5]).toBe('NOT_A_VARIABLE=yes');
});

test('new rows go to the end; an empty row is not part of the text', () => {
    const rows = parseEnv('A=1\n# end');
    const more = rows.concat(newRow(9));
    expect(serializeEnv(more)).toBe('A=1\n# end');
    expect(serializeEnv(changeRow(more, 9, { name: 'B', value: 'two words' }))).toBe('A=1\n# end\nB=two words');
    // A value without a name is not sent either (the row stays in the table while it is edited).
    expect(serializeEnv(changeRow(more, 9, { value: 'orphan' }))).toBe('A=1\n# end');
});

test('a written line reads back as the same variable, as the server reads it', () => {
    const values = ['plain', '', 'two words', ' padded ', '"quoted"', "'single'", 'back\\slash', 'a"b', 'x=y=z', '#not-a-comment', 'ünïcødé'];
    values.forEach(value => {
        const line = formatLine('KEY', value);
        expect(parseLine(line)).toEqual({ kind: 'variable', name: 'KEY', value, exported: false, raw: line });
        expect(envVariables(line).KEY).toBe(value);
    });
    expect(formatLine('KEY', 'v', true)).toBe('export KEY=v');
    // The variables of the editor's text are the variables of the save model (lib/saveValues.js).
    const vars = envVariables(SAMPLE);
    parseEnv(SAMPLE).filter(row => row.kind === 'variable').forEach(row => expect(vars[row.name]).toBe(row.value));
});

test('a .env file added to the text', () => {
    const merged = mergeEnv('# app\nA=1\nB=2', '# from the file\nB=3\nC=4\n\n');
    expect(merged).toEqual({ text: '# app\nA=1\nB=3\n# from the file\nC=4', added: 1, replaced: 1 });
    // The same value is no replacement; a file without variables adds nothing but its comments.
    expect(mergeEnv('A=1', 'A=1')).toEqual({ text: 'A=1', added: 0, replaced: 0 });
    expect(mergeEnv('', 'X=1\nX=2')).toEqual({ text: 'X=2', added: 1, replaced: 0 });
});
