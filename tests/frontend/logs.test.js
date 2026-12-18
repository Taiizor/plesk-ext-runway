// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import {
    DEFAULT_LOG_LINES, hasZonedTimes, LOG_LINE_COUNTS, linesOf, logDownloadUrl, logQuery, logRequest, newLineCount, searchMatches, stepMatch,
    toLocalTimes, WEB_PROCESS, zonedStamp,
} from '../../src/frontend/lib/logs';

// The rules of the log viewer and the logs view (docs/UI-REDESIGN.md sections 6.2 and 9.4, WP3.5).

test('new lines past what the reader saw: the end is found by its last lines, a moved window counts everything', () => {
    const before = ['a', 'b', 'c', 'd'].join('\n');
    expect(newLineCount(before, before)).toBe(0);
    expect(newLineCount(before, ['a', 'b', 'c', 'd', 'e', 'f'].join('\n'))).toBe(2);
    // The window of the last lines moved: the old start went, the end is still found.
    expect(newLineCount(before, ['c', 'd', 'e'].join('\n'))).toBe(1);
    // A repeated line is not taken for the end: the last three lines decide.
    expect(newLineCount(['x', 'ok', 'y', 'ok'].join('\n'), ['x', 'ok', 'y', 'ok', 'z', 'ok'].join('\n'))).toBe(2);
    // Nothing of the old end is left: every line is new.
    expect(newLineCount(before, ['p', 'q'].join('\n'))).toBe(2);
    expect(newLineCount('', 'a\nb')).toBe(2);
    expect(linesOf('')).toEqual([]);
    // A log whose lines repeat (a build log without times): the new lines end like the old ones did,
    // and are still counted (the whole overlap decides, not an earlier copy of the last lines).
    expect(newLineCount(['A', 'x', 'y', 'z'].join('\n'), ['A', 'x', 'y', 'z', 'B', 'x', 'y', 'z'].join('\n'))).toBe(4);
    expect(newLineCount(['a', 'done', 'b', 'done'].join('\n'), ['b', 'done', 'c', 'done'].join('\n'))).toBe(2);
    expect(newLineCount(['step', 'ok', 'step', 'ok'].join('\n'), ['step', 'ok', 'step', 'ok', 'step', 'ok'].join('\n'))).toBe(2);
});

test('a search finds every occurrence without regard to case, and steps around the ends', () => {
    const log = ['Started app', 'error: one', 'ERROR: two error'].join('\n');
    expect(searchMatches(log, 'error')).toEqual([
        { line: 1, start: 0, end: 5 }, { line: 2, start: 0, end: 5 }, { line: 2, start: 11, end: 16 },
    ]);
    expect(searchMatches(log, '  ')).toEqual([]);
    expect(searchMatches(log, 'missing')).toEqual([]);
    expect([stepMatch(-1, 3, 1), stepMatch(-1, 3, -1), stepMatch(2, 3, 1), stepMatch(0, 3, -1), stepMatch(0, 0, 1)]).toEqual([0, 2, 0, 2, -1]);
});

test('journal times in the reader\'s zone; lines without a zoned time stay', () => {
    const log = ['2026-12-16T22:50:46+00:00 runway-app-1[3]: listening', '[22:50:33] Deployment started', '2026-12-16T23:59:59+0300 systemd[1]: Started'].join('\n');
    expect(hasZonedTimes(log)).toBe(true);
    expect(hasZonedTimes('[22:50:33] Deployment started')).toBe(false);
    // UTC+02:00 for every moment.
    expect(toLocalTimes(log, () => 120).split('\n')).toEqual([
        '2026-12-17T00:50:46+02:00 runway-app-1[3]: listening',
        '[22:50:33] Deployment started',
        '2026-12-16T22:59:59+02:00 systemd[1]: Started',
    ]);
    expect(zonedStamp(Date.UTC(2026, 0, 1, 0, 30), -330)).toBe('2025-12-31T19:00:00-05:30');
});

test('the query of a logs view: a known process of the application log only, a deployment record with its id', () => {
    const workers = ['queue', 'mailer'];
    expect(logQuery({}, workers)).toEqual({ source: 'app', process: null, lines: DEFAULT_LOG_LINES, deployment: null });
    expect(logQuery({ source: 'app', process: 'queue', lines: 1000 }, workers)).toEqual({ source: 'app', process: 'queue', lines: 1000, deployment: null });
    expect(logQuery({ source: 'app', process: WEB_PROCESS }, workers).process).toBe('web');
    // An unknown process (a renamed one in an old link) is no filter: the server would refuse it.
    expect(logQuery({ source: 'app', process: 'gone' }, workers).process).toBe(null);
    expect(logQuery({ source: 'deploy', process: 'queue' }, workers).process).toBe(null);
    expect(logQuery({ source: 'deployment' }, workers).source).toBe('app');
    expect(logQuery({ source: 'deployment', deployment: 'd-12' }, workers)).toMatchObject({ source: 'deployment', deployment: 'd-12' });
    expect(logQuery({ lines: 123 }).lines).toBe(DEFAULT_LOG_LINES);
    expect(LOG_LINE_COUNTS).toEqual([100, 300, 1000, 2000, 5000]);
});

test('the log request carries the process (A10), the download as well; a record has no request here', () => {
    const query = logQuery({ source: 'app', process: 'queue', lines: 2000 }, ['queue']);
    expect(logRequest(query, '7')).toEqual({ site_id: '7', kind: 'app', lines: 2000, process: 'queue' });
    expect(logRequest(logQuery({ source: 'deploy' }), '7')).toEqual({ site_id: '7', kind: 'deploy', lines: 300 });
    expect(logRequest(logQuery({ source: 'deployment', deployment: 'x' }), '7')).toBe(null);
    expect(logDownloadUrl('/modules/runway/index.php', query, '7')).toBe('/modules/runway/index.php/api/app/log-download?site_id=7&kind=app&process=queue');
    expect(logDownloadUrl('/b', logQuery({ source: 'deploy' }), '7')).toBe('/b/api/app/log-download?site_id=7&kind=deploy');
});
