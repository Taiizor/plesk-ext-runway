// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Parse raw .env string into structured { id, key, val, show } items.
 * Unescapes double-quoted values matching serializeRowsToEnv().
 */
export const parseEnvToRows = raw => {
    if (!raw || typeof raw !== 'string') return [{ id: 1, key: '', val: '', show: false }];
    const lines = raw.split(/\r?\n/);
    const rows = [];
    let nextId = 1;

    lines.forEach(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;
        const body = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : line;
        const eqIdx = body.indexOf('=');
        if (eqIdx !== -1) {
            const key = body.slice(0, eqIdx).trim();
            let val = body.slice(eqIdx + 1);
            const valTrim = val.trim();
            if (valTrim.length >= 2 && valTrim.startsWith('"') && valTrim.endsWith('"')) {
                val = valTrim.slice(1, -1).replace(/\\([\\"])/g, '$1');
            } else if (valTrim.length >= 2 && valTrim.startsWith("'") && valTrim.endsWith("'")) {
                val = valTrim.slice(1, -1);
            }
            rows.push({ id: nextId++, key, val, show: false });
        } else {
            rows.push({ id: nextId++, key: trimmed, val: '', show: false });
        }
    });

    return rows.length ? rows : [{ id: 1, key: '', val: '', show: false }];
};

/**
 * Serializes rows back to standard .env format.
 */
export const serializeRowsToEnv = rows => rows
    .filter(r => r.key.trim() !== '')
    .map(r => {
        const k = r.key.trim();
        const v = r.val;
        if (v.includes(' ') || v.includes('\n') || v.includes('"') || v.includes('\\')) {
            const escaped = v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            return `${k}="${escaped}"`;
        }
        return `${k}=${v}`;
    })
    .join('\n');
