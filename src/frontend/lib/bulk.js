// Copyright 2026 Taiizor. Licensed under the MIT License.

import { jobRunning } from './appActions';
import { BULK_DEPLOY_POLL_MS } from './intervals';

/**
 * The chunked executor of the home's bulk actions (docs/UI-REDESIGN.md section 2.3).
 * api/bulk-control takes at most 50 ids and handles them one after the other inside the request,
 * so the client sends sequential chunks, one in flight at a time, well inside the write timeout:
 * 10 applications per chunk, 5 for "Build & restart", whose next chunk also waits until the
 * deploy jobs it started are over (a toolchain update must not start 300 builds at once).
 * "Cancel the rest" stops before the next chunk; the chunk in flight completes on the server.
 */

/** The server's limit of ids per request. */
export const MAX_IDS = 50;
/** Applications per request, by operation. */
export const CHUNK_SIZE = { start: 10, stop: 10, restart: 10, deploy: 5 };
/** How often the deploy jobs of a chunk are asked for, and how long a chunk is waited for at most. */
export const DEPLOY_POLL_MS = BULK_DEPLOY_POLL_MS;
export const DEPLOY_WAIT_MS = 600000;

export const BULK_OPS = Object.keys(CHUNK_SIZE);

/** A list in consecutive pieces of at most `size` items. */
export const chunksOf = (items, size) => {
    const list = Array.isArray(items) ? items : [];
    const step = Math.max(1, Math.min(MAX_IDS, Math.floor(size) || 1));
    const pieces = [];
    for (let index = 0; index < list.length; index += step) {
        pieces.push(list.slice(index, index + step));
    }
    return pieces;
};

/** The ids of a selection without doubles and without anything that is not a positive whole number. */
export const uniqueIds = ids => {
    const seen = [];
    (Array.isArray(ids) ? ids : []).forEach(value => {
        const id = typeof value === 'number' ? value : parseInt(String(value), 10);
        if (Number.isInteger(id) && id > 0 && String(id) === String(value).trim() && seen.indexOf(id) === -1) {
            seen.push(id);
        }
    });
    return seen;
};

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Runs one operation on many applications: resolves
 * {op, total, done, succeeded, failed, results, failedResults, cancelled, remaining}
 * (done, succeeded and failed are counts).
 *
 * - op: start | stop | restart | deploy; ids: the domain ids, in the order of the list.
 * - post(ids, op): sends one chunk to api/bulk-control and resolves its answer
 *   ({results: [{site_id, domain, ok, message | error, code, job}]}); a rejection fails every
 *   application of that chunk with the error's message and code, and the run goes on.
 * - status(id): the answer of api/app/status for one application (deploy only: the next chunk
 *   waits until none of the jobs this chunk started is queued or running; an application whose
 *   status cannot be read is not waited for).
 * - onProgress({done, total, succeeded, failed}): after every chunk ("Done: 40 of 300").
 * - isCancelled(): asked before every chunk and while a chunk's jobs are waited for; true stops
 *   the run there. remaining: the ids that were not sent.
 * - sleep(ms), now(): replaceable for tests.
 *
 * results keeps one entry per application that was sent, in the order of the ids:
 * {id, domain, ok, message, error, code, job}. failedResults: the entries with ok false, for the
 * inline errors of the rows and "Show failed (N)".
 */
export const runBulk = async ({
    op, ids, post, status = null, onProgress = null, isCancelled = null, sleep = defaultSleep, now = () => Date.now(),
    pollMs = DEPLOY_POLL_MS, waitMs = DEPLOY_WAIT_MS,
}) => {
    if (BULK_OPS.indexOf(op) === -1) {
        throw new Error(`Unknown bulk operation: ${op}`);
    }
    const list = uniqueIds(ids);
    const pieces = chunksOf(list, CHUNK_SIZE[op]);
    const results = [];
    const cancelled = () => Boolean(isCancelled && isCancelled());
    const summary = () => ({
        done: results.length,
        total: list.length,
        succeeded: results.filter(item => item.ok).length,
        failed: results.filter(item => !item.ok).length,
    });
    let stopped = false;
    for (let index = 0; index < pieces.length; index++) {
        if (cancelled()) {
            stopped = true;
            break;
        }
        const piece = pieces[index];
        let rows = [];
        try {
            const answer = await post(piece, op);
            rows = answer && Array.isArray(answer.results) ? answer.results : [];
        } catch (error) {
            rows = piece.map(id => ({ site_id: id, ok: false, error: error && error.message ? error.message : String(error), code: error && error.code ? error.code : null }));
        }
        piece.forEach(id => {
            const row = rows.filter(item => item && Number(item.site_id) === id)[0] || null;
            results.push({
                id,
                domain: row && typeof row.domain === 'string' ? row.domain : null,
                // An application the answer does not name was not handled: that is a failure, not a success.
                ok: Boolean(row && row.ok),
                message: row && row.ok && typeof row.message === 'string' ? row.message : null,
                error: row && row.ok ? null : (row && typeof row.error === 'string' ? row.error : null),
                code: row && !row.ok && row.code ? row.code : null,
                job: row && row.ok && row.job ? row.job : null,
            });
        });
        if (onProgress) {
            onProgress(summary());
        }
        // Build & restart: let the jobs of this chunk end before the next chunk starts more.
        if (op === 'deploy' && status && index < pieces.length - 1) {
            let waitingFor = results.slice(-piece.length).filter(item => item.ok).map(item => item.id);
            const deadline = now() + waitMs;
            while (waitingFor.length && now() < deadline) {
                await sleep(pollMs);
                if (cancelled()) {
                    break;
                }
                const still = [];
                for (const id of waitingFor) {
                    try {
                        const answer = await status(id);
                        if (jobRunning(answer && typeof answer === 'object' ? answer.deploy : null)) {
                            still.push(id);
                        }
                    } catch (_error) {
                        // Not waited for: the next chunk must not hang on a status that cannot be read.
                    }
                }
                waitingFor = still;
            }
        }
    }
    const sent = results.map(item => item.id);
    return {
        op,
        ...summary(),
        results,
        failedResults: results.filter(item => !item.ok),
        cancelled: stopped,
        remaining: list.filter(id => sent.indexOf(id) === -1),
    };
};

/**
 * What the confirmation of a bulk action lists: the number of applications, the first ten names
 * and how many more there are ("and N more").
 */
export const confirmationList = (rows, limit = 10) => {
    const names = (Array.isArray(rows) ? rows : []).map(row => (row && (row.displayName || row.domain)) || '').filter(Boolean);
    return { count: names.length, names: names.slice(0, limit), more: Math.max(0, names.length - limit) };
};
