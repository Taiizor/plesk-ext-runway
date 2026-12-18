// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The rules of the log viewer and the logs view (docs/UI-REDESIGN.md sections 6.2 and 9.4) as pure
 * functions: the sources and lengths a view offers, how many lines arrived past what the reader
 * saw while the viewer was paused, the matches of a search, and the times of a journal line in the
 * reader's own zone. Nothing here knows a component.
 */

/** The lengths of a log a view offers (`lines` of the address: 100 to 5000, default 300). */
export const LOG_LINE_COUNTS = [100, 300, 1000, 2000, 5000];
export const DEFAULT_LOG_LINES = 300;
/** The sources of a log: the application's journal, the build and deploy log, one deployment record. */
export const LOG_SOURCE_KINDS = ['app', 'deploy', 'deployment'];
/** The process of the application itself in `process` of api/app/logs (A10): its units, both zero-downtime instances included. */
export const WEB_PROCESS = 'web';

const text = value => (value === null || value === undefined ? '' : String(value));

/** The lines of a log ([] for an empty one). */
export const linesOf = value => {
    const log = text(value);
    return log === '' ? [] : log.split('\n');
};

/**
 * How many lines `after` holds past the end of `before`: the new lines of a log that grew while
 * the reader looked at `before` (the viewer is paused). The log is a window of its last lines, so
 * `after` starts with the part of `before` that is still in the window: the longest end of
 * `before` that `after` starts with is what the reader saw (the whole of `before` while the
 * window is not full, its later lines once the window moved), and every line past it is new. The
 * whole overlap is compared, not only the last lines, so that a log whose lines repeat (a build log
 * without times) is not taken to end at an earlier copy of its last lines. When nothing of
 * `before` is left (the window moved past all of it, or it is another log), every line is new.
 */
export const newLineCount = (before, after) => {
    const old = linesOf(before);
    const fresh = linesOf(after);
    if (!old.length) {
        return fresh.length;
    }
    if (text(before) === text(after)) {
        return 0;
    }
    // The first line of `before` that is still in the window: the overlap is old[start...].
    for (let start = Math.max(0, old.length - fresh.length); start < old.length; start += 1) {
        const size = old.length - start;
        let same = true;
        for (let offset = 0; offset < size; offset += 1) {
            if (fresh[offset] !== old[start + offset]) {
                same = false;
                break;
            }
        }
        if (same) {
            return fresh.length - size;
        }
    }
    return fresh.length;
};

/**
 * The matches of a search in a log, in reading order: [{line, start, end}], every occurrence of
 * `query` in every line, without regard to case. An empty or blank query has none.
 */
export const searchMatches = (value, query) => {
    const needle = text(query).trim().toLowerCase();
    if (!needle) {
        return [];
    }
    const found = [];
    linesOf(value).forEach((line, index) => {
        const lower = line.toLowerCase();
        let at = lower.indexOf(needle);
        while (at !== -1) {
            found.push({ line: index, start: at, end: at + needle.length });
            at = lower.indexOf(needle, at + needle.length);
        }
    });
    return found;
};

/** The match that follows (`step` 1) or precedes (-1) `current`, around the ends; -1 without matches. */
export const stepMatch = (current, count, step) => {
    if (!count) {
        return -1;
    }
    if (current < 0 || current >= count) {
        return step < 0 ? count - 1 : 0;
    }
    return (current + step + count) % count;
};

/** A time at the start of a line of the journal (`-o short-iso`): "2026-12-16T22:50:46+00:00", or with "+0000". */
const ZONED_START = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})(?=\s|$)/;

/** Whether a log has lines that start with a time and its zone (only those can be shown in another zone). */
export const hasZonedTimes = value => linesOf(value).some(line => ZONED_START.test(line));

const pad = (number, size = 2) => String(Math.abs(number)).padStart(size, '0');

/**
 * A moment as the journal writes it, in the zone `offsetMinutes` east of UTC (the reader's own:
 * the opposite of Date.getTimezoneOffset()): "2026-12-17T00:50:46+02:00". Technical text, like
 * the line it stands in: no locale formatting.
 */
export const zonedStamp = (epochMs, offsetMinutes) => {
    const shifted = new Date(epochMs + offsetMinutes * 60000);
    const sign = offsetMinutes < 0 ? '-' : '+';
    const zone = `${sign}${pad(Math.floor(Math.abs(offsetMinutes) / 60))}:${pad(Math.abs(offsetMinutes) % 60)}`;
    return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T`
        + `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${zone}`;
};

/** The offset of the reader's zone at a moment, in minutes east of UTC. */
export const localOffset = epochMs => -new Date(epochMs).getTimezoneOffset();

/**
 * The log with the time at the start of each journal line written in the reader's zone ("Your
 * time"); lines without such a time stay as they are. `offsetOf(epochMs)` gives the offset of a
 * moment (the reader's own by default; a test passes a fixed one).
 */
export const toLocalTimes = (value, offsetOf = localOffset) => linesOf(value).map(line => {
    const match = ZONED_START.exec(line);
    if (!match) {
        return line;
    }
    const zone = match[8] === 'Z' ? '+00:00' : match[8].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2');
    const epoch = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}${zone}`);
    if (isNaN(epoch)) {
        return line;
    }
    return zonedStamp(epoch, offsetOf(epoch)) + line.slice(match[0].length);
}).join('\n');

/**
 * What a logs view shows for the parameters of its address (section 2.2): {source, process, lines,
 * deployment}. A deployment record is a source only with its id; a process only for the
 * application's log and only one the application has (`web`, or the name of an additional process:
 * an unknown name would be refused by the server); the length only one of LOG_LINE_COUNTS.
 */
export const logQuery = ({ source = null, process = null, lines = null, deployment = null } = {}, workers = []) => {
    const names = (Array.isArray(workers) ? workers : []).map(text).filter(Boolean);
    let kind = LOG_SOURCE_KINDS.indexOf(source) === -1 ? 'app' : source;
    if (kind === 'deployment' && !deployment) {
        kind = 'app';
    }
    const known = process === WEB_PROCESS || names.indexOf(text(process)) !== -1;
    return {
        source: kind,
        process: kind === 'app' && known ? text(process) : null,
        lines: LOG_LINE_COUNTS.indexOf(Number(lines)) === -1 ? DEFAULT_LOG_LINES : Number(lines),
        deployment: kind === 'deployment' ? text(deployment) : null,
    };
};

/** The request of api/app/logs for a query of logQuery() (null for a deployment record, which is read otherwise). */
export const logRequest = (query, siteId) => {
    if (!query || query.source === 'deployment') {
        return null;
    }
    const params = { site_id: siteId, kind: query.source, lines: query.lines };
    if (query.source === 'app' && query.process) {
        params.process = query.process;
    }
    return params;
};

/** The address of the full log's download (api/app/log-download, with the same process). */
export const logDownloadUrl = (baseUrl, query, siteId) => {
    const request = logRequest(query, siteId);
    if (!request || !siteId) {
        return '';
    }
    const params = new URLSearchParams({ site_id: String(siteId), kind: request.kind });
    if (request.process) {
        params.set('process', request.process);
    }
    return `${text(baseUrl)}/api/app/log-download?${params.toString()}`;
};
