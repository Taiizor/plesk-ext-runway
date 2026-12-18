// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Every polling interval of the interface in one place (docs/UI-REDESIGN.md section 8.8), in
 * milliseconds. A page never writes such a number itself: it imports the name from here (the
 * modules that already exported one keep their name and take the value from this file).
 */

/** Polling keeps running in a hidden browser tab for this long after a user action (docs/DESIGN.md section 8). */
export const POLL_GRACE_MS = 120000;

/** The status of an application, and faster while one of its jobs runs. */
export const POLL_IDLE_MS = 6000;
export const POLL_BUSY_MS = 2000;

/**
 * The administrator's background job on Applications, Toolchains and Server while none runs (the
 * job indicator of the navigation, lib/useAdminJob.js); while one runs, POLL_BUSY_MS.
 */
export const ADMIN_JOB_POLL_MS = 15000;

/** The list of the home: every 15 s, above HOME_SLOW_ROWS rows every 30 s. */
export const HOME_POLL_MS = 15000;
export const HOME_POLL_SLOW_MS = 30000;
export const HOME_SLOW_ROWS = 200;

/**
 * The server facts of the home (api/overview?server_only=1, the helper's "info") and the updater's
 * last check (api/update): read once, on Refresh and every five minutes; the list's poll sends
 * server=0 (docs/UI-REDESIGN.md section 2.3).
 */
export const HOME_SERVER_MS = 300000;

/**
 * While a row menu or a question of the home is open the list holds its rows; this often it looks
 * whether they are closed, to show the latest answer (no request is made).
 */
export const HOME_HOLD_CHECK_MS = 500;

/** The search of the home goes into the address this long after the last key (typing stays fast). */
export const SEARCH_DELAY_MS = 250;

/** The operations answer while history, releases or notifications are on: slow, faster while a deployment runs. */
export const OPERATIONS_POLL_MS = 15000;
export const OPERATIONS_POLL_DEPLOY_MS = 6000;

/** Scheduled tasks: slow (a timer may have run), fast while a task runs (its record appears when it ends). */
export const SCHEDULES_POLL_MS = 30000;
export const SCHEDULES_POLL_RUNNING_MS = 3000;

/** The charts of an application: the one-hour range moves every 15 s, the longer ranges every minute. */
export const METRICS_POLL_MS = 15000;
export const METRICS_POLL_SLOW_MS = 60000;

/** The deploy jobs of a chunk of a bulk action. */
export const BULK_DEPLOY_POLL_MS = 5000;
