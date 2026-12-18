// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { encodedLength, RECOVERY_MAX_BYTES, RECOVERY_READ_MAX_BYTES, readRecovery, recoveryChanges, recoveryRequest, recoverySecrets } from '../../src/frontend/lib/recovery';
import { OPERATION_DEFAULTS } from '../../src/frontend/lib/operations';
import { answers } from './fixtures/index.js';

// "Restore recovery settings" (task import, docs/UI-REDESIGN.md sections 3.2 and 8.6): the file is
// read and checked before anything is sent, and the summary says what the restore changes.

const running = answers('running');
/** A recovery file as the helper exports it (ops_export(), the application added by Operations::call()). */
const bundle = (patch = {}) => ({
    schema: 1,
    created_at: '2026-12-16T10:00:00+00:00',
    operations: { ...running.operations.options, notification_secret: '' },
    environment_included: false,
    application: { ...running.app.config },
    ...patch,
});

test('a file that is too large or not a recovery file is refused before any request', () => {
    expect(readRecovery('')).toEqual({ error: 'empty' });
    expect(readRecovery('   ')).toEqual({ error: 'empty' });
    // A chosen file far beyond the limit is not even read; a text that large is not parsed.
    expect(readRecovery('', RECOVERY_READ_MAX_BYTES + 1)).toEqual({ error: 'tooLarge' });
    expect(readRecovery(`"${'x'.repeat(RECOVERY_READ_MAX_BYTES)}"`)).toEqual({ error: 'tooLarge' });
    expect(readRecovery(JSON.stringify({ schema: 1, pad: 'ä'.repeat(RECOVERY_MAX_BYTES / 2) }))).toEqual({ error: 'tooLarge' });
    expect(readRecovery('{"schema": 1,')).toEqual({ error: 'malformed' });
    expect(readRecovery('[1, 2]')).toEqual({ error: 'malformed' });
    expect(readRecovery(JSON.stringify({ ...bundle(), schema: 2 }))).toEqual({ error: 'malformed' });
    expect(readRecovery(JSON.stringify({ ...bundle(), application: null }))).toEqual({ error: 'malformed' });
    expect(readRecovery(JSON.stringify({ ...bundle(), operations: [] }))).toEqual({ error: 'malformed' });
    const good = bundle();
    expect(readRecovery(JSON.stringify(good))).toEqual({ bundle: good });
    expect(readRecovery(JSON.stringify(good), 2048)).toEqual({ bundle: good });
});

test('"Check what changes": the settings and options the file sets otherwise, never the domain\'s identity or limits', () => {
    const current = { config: running.app.config, options: running.operations.options, env: running.app.env, restoreSecrets: true };
    // The file of the application itself changes nothing.
    expect(recoveryChanges(bundle(), current)).toEqual({ settings: [], options: [], environment: null, secrets: false, count: 0 });
    // Without its secrets the webhook of the file is restored off and without its address (ops_check_import()).
    expect(recoveryChanges(bundle(), { ...current, restoreSecrets: false }).options.map(change => change.field)).toEqual(['notifications', 'notification_url']);
    // Other commands and a smaller history; the port, the limits and the document root are never restored.
    const other = bundle({
        application: { ...running.app.config, startCmd: './bin/server', port: 20999, memoryMb: 64, documentRoot: 'elsewhere', staticPaths: ['/assets'] },
        operations: { ...running.operations.options, history_limit: 5, release_limit: '5', exclude_paths: ['.git', '.runway'] },
    });
    const changes = recoveryChanges(other, current);
    expect(changes.settings).toEqual([
        { field: 'staticPaths', from: [], to: ['/assets'] },
        { field: 'startCmd', from: './bin/app', to: './bin/server' },
    ]);
    expect(changes.options).toEqual([{ field: 'history_limit', from: 20, to: 5 }]);
    expect(changes.count).toBe(3);
});

test('secrets: the webhook is restored off without them; the variables only with them, as counts', () => {
    const current = { config: running.app.config, options: running.operations.options, env: 'A=1\nB=2\n' };
    const withSecrets = bundle({
        environment_included: true,
        environment: { A: '1', B: '3', C: '4' },
        operations: { ...running.operations.options, notification_secret: 'sixteen-characters!' },
    });
    expect(recoverySecrets(withSecrets)).toBe(true);
    expect(recoverySecrets(bundle())).toBe(false);
    // Without the secrets: the helper clears the webhook's address and turns it off; the variables stay.
    const without = recoveryChanges(withSecrets, current);
    expect(without.options.map(change => [change.field, change.to])).toEqual([['notifications', false], ['notification_url', '']]);
    expect([without.environment, without.secrets]).toEqual([null, true]);
    // With them: the webhook stays as the file has it, the variables change (only their counts are shown).
    const restored = recoveryChanges(withSecrets, { ...current, restoreSecrets: true });
    expect(restored.options).toEqual([]);
    expect(restored.environment).toEqual({ from: 2, to: 3 });
    expect(restored.count).toBe(1);
    // The same variables in another notation are no change.
    expect(recoveryChanges(bundle({ environment: { A: '1', B: '2' } }), { ...current, env: 'export A="1"\nB=2', restoreSecrets: true }).environment).toBe(null);
    // The body of the restore: the file as read, and the choice.
    expect(recoveryRequest(withSecrets, true, '7')).toEqual({ site_id: '7', action: 'import', backup: withSecrets, restore_secrets: true });
    expect(recoveryRequest(withSecrets, 'yes', '7').restore_secrets).toBe(false);
});

test('the size is measured as the server measures it: json_encode() of the parsed file (\\uXXXX, \\/), not the text', () => {
    // PHP's json_encode() escapes every character outside ASCII (six bytes per UTF-16 unit) and the slash.
    expect(encodedLength({ a: 'ä/€' })).toBe('{"a":"\\u00e4\\/\\u20ac"}'.length);
    expect(encodedLength({ a: '😀' })).toBe('{"a":"\\ud83d\\ude00"}'.length);
    // 100,000 umlauts are 200,000 bytes of UTF-8 but 600,000 bytes for the server: refused before any request.
    const umlauts = bundle({ application: { ...running.app.config, healthMatch: 'ä'.repeat(100000) } });
    expect(new TextEncoder().encode(JSON.stringify(umlauts)).length).toBeLessThan(RECOVERY_MAX_BYTES);
    expect(readRecovery(JSON.stringify(umlauts))).toEqual({ error: 'tooLarge' });
    // Slashes count twice.
    const slashes = bundle({ application: { ...running.app.config, healthMatch: '/'.repeat(300000) } });
    expect(readRecovery(JSON.stringify(slashes))).toEqual({ error: 'tooLarge' });
    // The indentation of a downloaded export is not sent: a text above 512 KiB whose content is below is taken.
    const wide = bundle({ application: { ...running.app.config, healthMatch: 'x'.repeat(400000) } });
    const indented = JSON.stringify(wide, null, 2).replace(/\n/g, `\n${' '.repeat(5000)}`);
    expect(new TextEncoder().encode(indented).length).toBeGreaterThan(RECOVERY_MAX_BYTES);
    expect(new TextEncoder().encode(indented).length).toBeLessThan(RECOVERY_READ_MAX_BYTES);
    expect(encodedLength(wide)).toBeLessThanOrEqual(RECOVERY_MAX_BYTES);
    expect(readRecovery(indented)).toEqual({ bundle: wide });
});

test('"Check what changes": an option the file leaves out becomes the helper\'s default; a restored setting that the page does not name is listed', () => {
    const current = { config: running.app.config, options: running.operations.options, env: running.app.env, restoreSecrets: true };
    // The helper validates the file's options on top of its defaults and writes them all (ops_import()).
    const operations = { ...running.operations.options, notification_secret: '' };
    delete operations.releases;
    delete operations.release_limit;
    delete operations.history_limit;
    const changes = recoveryChanges(bundle({ operations }), current);
    expect(running.operations.options.releases).toBe(true);
    expect(changes.options).toEqual([
        { field: 'releases', from: true, to: OPERATION_DEFAULTS.releases },
        { field: 'release_limit', from: running.operations.options.release_limit, to: OPERATION_DEFAULTS.release_limit },
    ]);
    // history_limit is at its default already: no change.
    expect(running.operations.options.history_limit).toBe(OPERATION_DEFAULTS.history_limit);
    // A setting the server restores that the page's configuration does not name; one set to null is kept.
    const config = { ...running.app.config };
    delete config.proxyBuffering;
    const named = recoveryChanges(bundle({ application: { ...running.app.config, proxyBuffering: true, healthMatch: null, unknownKey: 'x' } }), { ...current, config });
    expect(named.settings).toEqual([{ field: 'proxyBuffering', from: null, to: true }]);
});
