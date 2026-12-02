// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { parseEnvToRows, serializeRowsToEnv } from '../../src/frontend/lib/env';

test('EnvEditor round-trips quoted values, backslashes and export lines cleanly', () => {
    const original = [
        { id: 1, key: 'PLAIN', val: 'hello', show: false },
        { id: 2, key: 'WITH_SPACE', val: 'hello world', show: false },
        { id: 3, key: 'WITH_QUOTES', val: 'a"b\\c', show: false },
        { id: 4, key: 'EMPTY', val: '', show: false },
    ];
    const raw = serializeRowsToEnv(original);
    const reparsed = parseEnvToRows(raw);
    expect(reparsed.map(r => [r.key, r.val])).toEqual(original.map(r => [r.key, r.val]));
});

test('EnvEditor handles export prefix, single quotes and comments', () => {
    const raw = "# comment line\nexport API_KEY='single-quoted-!secret'\nFOO=\"bar \\\"baz\\\\qux\\\"\"";
    const rows = parseEnvToRows(raw);
    expect(rows.map(r => [r.key, r.val])).toEqual([
        ['API_KEY', 'single-quoted-!secret'],
        ['FOO', 'bar "baz\\qux"'],
    ]);
});
