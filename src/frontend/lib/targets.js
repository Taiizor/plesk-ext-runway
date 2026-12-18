// Copyright 2026 Taiizor. Licensed under the MIT License.

import { taskById } from './tasks';

/**
 * Where a task, a card or a tab of the URL opens (docs/UI-REDESIGN.md section 6.4), by
 * development stage (section 12.7): the one table behind every internal link. Pure functions
 * that return {place, path, query, body}; no link ever writes the mode.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The development stages of the redesign: what a new link does depends on which pages exist.
 * "foundation": after phases 1 and 2 (the application page is still the old one); "simple": after
 * phases 3 and 4 (simple mode and the wizard exist, "Advanced" renders the old tabs); "console":
 * from phase 5 on, which is what 1.6.0 releases. A later phase changes STAGE (and, where it ships
 * a single piece earlier, one table entry), never the links. WP5.1 put "console" in force: the
 * Advanced mode is the console of app/AdvancedView.js; WP5.2 built the Settings tab (a card's
 * section, `section=<card>`), and WP5.3 the Deployments, Logs and Tasks tabs, which retired the old
 * panels (legacy/) that hosted them until then.
 */
export const STAGES = ['foundation', 'simple', 'console'];
export const STAGE = 'console';

/**
 * What of stage "simple" exists already (docs/UI-REDESIGN.md sections 12.7 and 13.6): the drawers
 * of simple mode (`tasks`), the card forms (`cards`) and the wizard. Phase 3 builds the page in
 * five packages and phase 4 the wizard, so the stage is reached piece by piece: a task whose drawer
 * or a card whose form does not exist yet opens the old tab that holds it (the old console is the
 * Advanced mode of this stage), and "Add application" and "Set up" keep their behaviour of stage
 * "foundation" until the wizard exists. A package that ships a drawer, a form or the wizard adds it
 * here. From stage "console" on everything exists and this table is not read. As built in WP3.1: the
 * progress drawer, and the logs, the command, the resource usage and the help in drawers around the
 * old panels (until WP3.5 replaces their bodies); WP3.2: the four cards of "Your application" (their
 * forms are app/cards/); WP3.3: health check, deploy triggers, zero-downtime deployments, additional
 * processes, resource limits, isolation and the danger zone (with its tasks "disable" and "remove");
 * WP3.4: deployment history, preflight checks, releases and rollback, notifications, backup and
 * recovery (with its task "export"), and the drawers of "rollback", "diagnostics" and "import";
 * WP3.5: the new bodies of the logs, the command, the resource usage and the help, the drawers of
 * "fetch" and "sample", and the scheduled tasks (the last card); WP4.1: the wizard ("Add application"
 * and a row's "Set up" open /add, and a domain without an application shows it in simple mode).
 */
export const BUILT = {
    tasks: ['progress', 'logs', 'command', 'usage', 'help', 'rollback', 'diagnostics', 'import', 'fetch', 'sample'],
    cards: ['source', 'commands', 'env', 'web', 'health', 'triggers', 'zerodowntime', 'history', 'preflight', 'releases', 'processes',
        'schedules', 'notifications', 'backup', 'limits', 'isolation', 'danger'],
    wizard: true,
};
/** Every piece of stage "simple" (the tests of its full table). */
export const BUILT_ALL = { tasks: null, cards: null, wizard: true };

const builtTask = (built, task) => !built || !Array.isArray(built.tasks) || built.tasks.indexOf(task) !== -1;
const builtCard = (built, card) => !built || !Array.isArray(built.cards) || built.cards.indexOf(card) !== -1;

/** The tab of the old application page that holds a task or a card (stages before "console"). */
const LEGACY_TASK_TAB = {
    progress: 'overview',
    usage: 'overview',
    logs: 'logs',
    command: 'project',
    fetch: 'project',
    sample: 'project',
    rollback: 'operations',
    diagnostics: 'operations',
    export: 'operations',
    import: 'operations',
    help: 'help',
    disable: 'settings',
    remove: 'help',
};
const LEGACY_CARD_TAB = {
    history: 'operations',
    preflight: 'operations',
    releases: 'operations',
    notifications: 'operations',
    backup: 'operations',
    schedules: 'schedules',
    danger: 'help',
};

/** New tab names on the old page, and old tab names on the new console. */
const TAB_TO_LEGACY = { overview: 'overview', deployments: 'operations', logs: 'logs', tasks: 'schedules', settings: 'settings' };
const LEGACY_TO_TAB = { status: 'overview', project: 'deployments', operations: 'deployments', schedules: 'tasks', help: 'overview' };
const LEGACY_TABS = ['overview', 'settings', 'project', 'operations', 'schedules', 'logs', 'help'];
const CONSOLE_TABS = ['overview', 'deployments', 'logs', 'tasks', 'settings'];

/**
 * What a `tab` value of the URL selects: {tab, task}. Before the console exists the old tabs
 * answer (their own ids, and the new names mapped onto them); from then on the new tabs answer,
 * and the old ids are mapped for robustness ("help" becomes the Overview tab with the help
 * drawer). An unknown value selects nothing (tab: null).
 */
export const resolveTab = (value, stage = STAGE) => {
    const name = typeof value === 'string' ? value : '';
    if (stage !== 'console') {
        if (LEGACY_TABS.indexOf(name) !== -1) {
            return { tab: name, task: null };
        }
        if (name === 'status') {
            return { tab: 'overview', task: null };
        }
        return { tab: Object.prototype.hasOwnProperty.call(TAB_TO_LEGACY, name) ? TAB_TO_LEGACY[name] : null, task: null };
    }
    if (CONSOLE_TABS.indexOf(name) !== -1) {
        return { tab: name, task: null };
    }
    if (Object.prototype.hasOwnProperty.call(LEGACY_TO_TAB, name)) {
        return { tab: LEGACY_TO_TAB[name], task: name === 'help' ? 'help' : null };
    }
    return { tab: null, task: null };
};

/**
 * The tab of the old application page that holds a task or a card, for an address of the new page
 * that the old console (the Advanced mode of stage "simple") has to answer: {task} or {card}. null
 * when neither names one.
 */
export const legacyTab = ({ task = null, card = null } = {}) => {
    if (typeof task === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_TASK_TAB, task)) {
        return LEGACY_TASK_TAB[task];
    }
    if (typeof card === 'string' && card !== '') {
        return LEGACY_CARD_TAB[card] || 'settings';
    }
    return null;
};

/** Parameters a caller may pass on to a task's target (the others are dropped). */
const TASK_PARAMS = {
    logs: ['source', 'process', 'deployment', 'lines', 'q'],
    rollback: ['release'],
    usage: ['range'],
};

const HERO_PLACE = ['deploy', 'start', 'restart', 'restart-plain', 'stop', 'enable'];
/** Tasks that are a drawer in both modes; in Advanced they are opened from this place. */
const DRAWER_BOTH = { fetch: { tab: 'deployments' }, sample: { tab: 'deployments' }, import: { tab: 'settings', section: 'backup' }, help: {} };
const ADVANCED_TABS = {
    // The application's log unless the caller names another: a source, a record or a process of an
    // earlier visit of the Logs tab does not stay in the address (the length of the log does).
    logs: { tab: 'logs', source: null, deployment: null, process: null, q: null },
    command: { tab: 'tasks' },
    rollback: { tab: 'deployments', list: 'history' },
    usage: { tab: 'overview' },
    diagnostics: { tab: 'deployments' },
};
const CARD_TASKS = { export: 'backup', disable: 'danger', remove: 'danger' };

const withSite = (query, siteId) => (siteId === null || siteId === undefined ? query : { site_id: siteId, ...query });

const passed = (task, params) => {
    const allowed = TASK_PARAMS[task] || [];
    const query = {};
    allowed.forEach(name => {
        if (isObject(params) && params[name] !== undefined && params[name] !== null && params[name] !== '') {
            query[name] = params[name];
        }
    });
    return query;
};

/**
 * Where a card opens: its drawer in simple mode (`card=`), its section of the Settings tab in
 * Advanced (Scheduled tasks: the Tasks tab). Before the console exists, Advanced is the old page
 * and the card selects the old tab that holds its fields. null while the application page is
 * still the old one for everybody (stage "foundation" has no cards) and for an unknown stage.
 */
export const cardTarget = (card, view = 'simple', { stage = STAGE, siteId = null, built = BUILT } = {}) => {
    if (typeof card !== 'string' || card === '' || STAGES.indexOf(stage) === -1) {
        return null;
    }
    const legacyTab = LEGACY_CARD_TAB[card] || 'settings';
    if (stage === 'foundation') {
        return { place: 'tab', path: '/domain', query: withSite({ tab: legacyTab }, siteId), body: null };
    }
    if (view !== 'advanced' && stage === 'simple' && !builtCard(built, card)) {
        // The card's form is not built yet: the old form that holds its fields (the Advanced mode of this stage).
        return advancedTarget(card, { stage, siteId });
    }
    if (view !== 'advanced') {
        return { place: 'card', path: '/domain', query: withSite({ card }, siteId), body: null };
    }
    if (stage === 'simple') {
        return { place: 'tab', path: '/domain', query: withSite({ tab: legacyTab }, siteId), body: null };
    }
    if (card === 'schedules') {
        return { place: 'tab', path: '/domain', query: withSite({ tab: 'tasks' }, siteId), body: 'ScheduleList' };
    }
    return { place: 'section', path: '/domain', query: withSite({ tab: 'settings', section: card }, siteId), body: null };
};

/**
 * "Open in Advanced" of a card drawer: the card's section of the console. It is the one link that
 * leaves the account's mode, so it names the tab (which implies Advanced) and never writes `view`.
 * null before simple mode exists; while "Advanced" is the old page, the old tab that holds the
 * card's fields. In the console the section of the card's Settings tab takes the focus to its
 * heading (the part's heading in a section of several cards, app/console/SettingsTab.js).
 */
export const advancedTarget = (card, { stage = STAGE, siteId = null } = {}) => {
    if (stage === 'foundation' || STAGES.indexOf(stage) === -1 || typeof card !== 'string' || card === '') {
        return null;
    }
    if (stage === 'simple') {
        const tab = LEGACY_CARD_TAB[card] || 'settings';
        return { place: 'tab', path: '/domain', query: withSite(tab === 'settings' ? { tab, section: card } : { tab }, siteId), body: null };
    }
    return cardTarget(card, 'advanced', { stage, siteId });
};

/**
 * Where a task opens, the one table for every internal link (home rows and row menus, the
 * attention queue, hero and header actions, "View progress", card buttons) and for `?task=` in a
 * URL: {place, path, query, body}.
 *
 * - place: "hero" or "header" (the action is a button of the page), "drawer", "tab", "card",
 *   "section", "page" (the application page as it is), "home" (the list with a filter),
 *   "external" (the site, in a new tab).
 * - query: the parameters of the link besides the domain. It never carries `view`: a link lands
 *   where the account's mode puts the task (a `tab` implies Advanced, section 6.1). A parameter
 *   that is null is one the link clears (the log options of an earlier visit of the Logs tab); an
 *   address built from the target (targetHref()) leaves it out.
 * - body: the component that both the drawer and the tab render, when there is one.
 *
 * task: a task id of section 3.2, or one of the home's elements: "add" (Add application),
 * "setup" (the "Set up" of a row without an application), "open" (the row name, "Open
 * application"). view: "simple" or "advanced". options: stage, siteId (added to the query as
 * site_id), params (source, process and deployment of the logs; release; range).
 * Returns null for an unknown task or stage.
 */
export const taskTarget = (task, view = 'simple', { stage = STAGE, siteId = null, params = null, built = BUILT } = {}) => {
    if (STAGES.indexOf(stage) === -1 || typeof task !== 'string') {
        return null;
    }
    const advanced = view === 'advanced';
    const target = (place, query = {}, path = '/domain', body = null) => ({ place, path, query: path === '/domain' ? withSite(query, siteId) : query, body });
    // The wizard of stage "simple" may not exist yet: then "Add application" and "Set up" stay as they were.
    const wizard = stage === 'console' || (stage === 'simple' && Boolean(!built || built.wizard));
    if (task === 'add') {
        // Until the wizard exists the button filters the list to the domains without an application.
        return wizard ? target('page', siteId === null || siteId === undefined ? {} : { site_id: siteId }, '/add') : target('home', { state: 'notsetup' }, '/overview');
    }
    if (task === 'setup') {
        if (!wizard && stage === 'simple') {
            // Until the wizard: the form that sets an application up (the old console's), not the
            // simple page's "Not set up", whose "Set up" would only lead there.
            return advancedTarget('source', { stage, siteId });
        }
        if (!wizard || (stage === 'console' && advanced)) {
            // The old page, and later the manual form of an account that prefers Advanced.
            return target('page');
        }
        return target('page', siteId === null || siteId === undefined ? {} : { site_id: siteId }, '/add');
    }
    if (task === 'open') {
        return target('page');
    }
    const known = taskById(task);
    if (!known) {
        return null;
    }
    const body = known.body || null;
    if (task === 'open-site') {
        return { place: 'external', path: null, query: {}, body: null };
    }
    const legacy = stage === 'foundation' || (stage === 'simple' && advanced);
    if (HERO_PLACE.indexOf(task) !== -1) {
        // From stage "simple" on the page has the hero (simple) and its compact form (Advanced) for them.
        return target(stage === 'foundation' ? 'page' : (advanced ? 'header' : 'hero'));
    }
    if (task === 'progress' && stage !== 'foundation') {
        // Simple: the progress drawer. Advanced: inline in the header; nothing opens by itself.
        return advanced ? target('header', {}, '/domain', body) : target('drawer', { task }, '/domain', body);
    }
    if (stage === 'simple' && !advanced && !Object.prototype.hasOwnProperty.call(CARD_TASKS, task) && !builtTask(built, task)) {
        // The drawer of this task is not built yet: the old tab that holds the function.
        const extra = task === 'logs' ? passed(task, params) : {};
        return target('tab', { tab: LEGACY_TASK_TAB[task], ...extra }, '/domain', null);
    }
    if (legacy) {
        // The old page: the tab that holds the function (WP1.2 makes it honour `tab`).
        const extra = task === 'logs' ? passed(task, params) : {};
        return target('tab', { tab: LEGACY_TASK_TAB[task], ...extra }, '/domain', null);
    }
    if (Object.prototype.hasOwnProperty.call(CARD_TASKS, task)) {
        const card = cardTarget(CARD_TASKS[task], view, { stage, siteId, built });
        return { ...card, body: card.place === 'card' || card.place === 'section' ? body : null };
    }
    if (Object.prototype.hasOwnProperty.call(DRAWER_BOTH, task)) {
        const where = advanced && stage === 'console' ? DRAWER_BOTH[task] : {};
        return target('drawer', { ...where, task }, '/domain', body);
    }
    if (!advanced) {
        return target('drawer', { task, ...passed(task, params) }, '/domain', body);
    }
    return target('tab', { ...ADVANCED_TABS[task], ...passed(task, params) }, '/domain', body);
};
