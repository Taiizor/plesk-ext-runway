// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useRef, useState } from 'react';
import { clearDraft, readDraft, saveDraft } from './draftStore';

/**
 * The leave guard (docs/UI-REDESIGN.md sections 2.2 and 8.5): one question, "Leave without
 * saving?", whichever way out of unsaved work is taken. The router of the SDK is a plain
 * BrowserRouter (no useBlocker), and the panel around Runway is a single-page application with a
 * router of its own, so the guard does the work itself. While something is unsaved it covers:
 *
 * 1. Links: a click on any link of the document that leads somewhere else in this tab, caught in
 *    the capture phase, before a router sees it. That is Runway's own links, the breadcrumb the
 *    SDK renders into the panel's header, and the panel's own navigation, which changes the page
 *    without unloading the document (so `beforeunload` never sees it).
 * 2. Runway's navigation in code: router.go() of lib/router.js asks attempt() first.
 * 3. Back and Forward. Where the browser has the Navigation API, the step is cancelled before
 *    anything changes and repeated after "Leave". Elsewhere (and for a step the browser does not
 *    let a page cancel) only `popstate` is left, and it comes after the address has changed.
 *    The guard listens to it in the capture phase. Where the engine runs the window's capture
 *    listeners first (capturesFirst(); not Chrome), that is before the two routers (the SDK's and
 *    the panel's): the guard keeps the event from them, takes the step back with history.go()
 *    ("the entry is pushed back") and asks. Neither router has seen anything, so nothing unmounts
 *    and the panel does not reload the document (its router reloads it when it meets a path it
 *    did not expect, and it never hears of Runway's own navigation). Elsewhere the routers have
 *    followed the step already: a step inside the same page (a tab) is taken back, the forms
 *    take their draft back, and the guard asks when the step back has arrived, unless the
 *    browser asked already because the panel tried to reload; a step to another route is not
 *    reversed, and the drafts of lib/draftStore.js are the net.
 * 4. `beforeunload`: reloads, a closed tab, a link to another document (the browser's own text).
 *
 * What is unsaved comes from one registry: every form, a queue of saves, a running bulk action
 * registers with useLeaveGuard(dirty). The page (ui/LeaveGuard.js) installs the guards and
 * shows the question.
 */

/** Parameters that say which object a page shows: another value is another page. */
export const IDENTITY_PARAMS = ['site_id', 'dom_id', 'domain'];
/** After "Leave" the guards stand down until the page has moved, at most this long. */
const PASS_MS = 3000;
const NO_PARAMS = [];

const noop = () => null;

const PROBE = 'rw-order-probe';

/**
 * Whether a capture listener of the window runs before the window's other listeners, whatever
 * the order they were added in. Only then can a listener that is added late still be the first to
 * hear a popstate. The DOM standard says so for every target since 2021, but engines differ for
 * the window itself (Chrome 159 runs them in the order they were added; jsdom runs capture first),
 * so the window is asked, with an event of its own.
 */
export const capturesFirst = target => {
    const order = [];
    const other = () => order.push('other');
    const capture = () => order.push('capture');
    try {
        target.addEventListener(PROBE, other);
        target.addEventListener(PROBE, capture, true);
        target.dispatchEvent(new target.Event(PROBE));
    } catch (_error) {
        return false;
    } finally {
        try {
            target.removeEventListener(PROBE, other);
            target.removeEventListener(PROBE, capture, true);
        } catch (_error) {
            // A target that cannot add listeners has none to remove.
        }
    }
    return order[0] === 'capture';
};

export const createLeaveGuard = () => {
    const sources = new Map();
    const subscribers = new Set();
    let count = 0;
    let win = null;
    let installs = 0;
    let question = null;
    let passing = false;
    let passTimer = null;
    let restoring = false;
    // A step that the guard takes back is on its way: true, or "hidden" when the routers must not hear it either.
    let bouncing = false;
    // The question to ask when that step has arrived: {proceed, unloads}.
    let after = null;
    // How often the browser asked its own question (beforeunload).
    let unloads = 0;
    let first = false;
    let here = null;
    let unloadSet = false;

    const emit = () => Array.from(subscribers).forEach(listener => listener());
    const dirtySources = () => Array.from(sources.values()).filter(source => source.dirty);
    const isDirty = () => dirtySources().length > 0;
    const currentUrl = () => new URL(win.location.href);
    const position = () => {
        const state = win.history.state;
        return { url: currentUrl(), index: state && Number.isInteger(state.idx) ? state.idx : null };
    };
    const samePage = (from, to) => from.origin === to.origin && from.pathname === to.pathname
        && IDENTITY_PARAMS.every(name => from.searchParams.get(name) === to.searchParams.get(name));

    /**
     * Whether going from one address to another leaves unsaved work behind: another page always
     * does; inside a page only a change of a parameter that a dirty source named (a form inside
     * a tab is gone when the tab changes; a filter of the list changes nothing).
     */
    const leaves = (from, to) => {
        if (!to || !samePage(from, to)) {
            return true;
        }
        return dirtySources().some(source => source.params.some(name => from.searchParams.get(name) !== to.searchParams.get(name)));
    };

    const onBeforeUnload = event => {
        if (passing || !isDirty()) {
            return undefined;
        }
        unloads += 1;
        event.preventDefault();
        // Chrome and Firefox show their own text; the value only has to be set.
        event.returnValue = '';
        return '';
    };
    // Only while something is unsaved: a page with an unload listener is kept out of the back/forward cache.
    const updateUnload = () => {
        const wanted = Boolean(win) && isDirty() && !passing;
        if (wanted && !unloadSet) {
            win.addEventListener('beforeunload', onBeforeUnload);
        } else if (!wanted && unloadSet && win) {
            win.removeEventListener('beforeunload', onBeforeUnload);
        }
        unloadSet = wanted;
    };

    const pass = () => {
        passing = true;
        clearTimeout(passTimer);
        passTimer = setTimeout(() => {
            passing = false;
            updateUnload();
        }, PASS_MS);
        updateUnload();
    };

    const ask = (proceed, cancel = null) => {
        // A second way out while the question is open: the answer is for the last one.
        if (question && question.cancel) {
            question.cancel();
        }
        question = { proceed, cancel };
        emit();
    };

    const answer = leave => {
        const asked = question;
        if (!asked) {
            return;
        }
        question = null;
        restoring = false;
        if (leave) {
            // The forms that go away now were left on purpose: no draft, and none kept from before.
            dirtySources().forEach(source => source.onLeave());
            pass();
        }
        emit();
        if (leave) {
            asked.proceed();
        } else if (asked.cancel) {
            asked.cancel();
        }
    };

    /**
     * Whether a step to `to` (a URL, or null when it is unknown) would be taken without a
     * question: nothing unsaved is left behind, or a leave is on its way.
     */
    const free = to => !win || passing || !isDirty() || !leaves(currentUrl(), to);

    /**
     * For navigation in code: calls proceed() at once when nothing is lost (returns true),
     * otherwise asks and calls it after "Leave" (returns false). `to`: the address as a URL,
     * or null when it is unknown (which counts as leaving).
     */
    const attempt = (to, proceed, cancel = null) => {
        if (free(to)) {
            proceed();
            return true;
        }
        ask(proceed, cancel);
        return false;
    };

    const onClick = event => {
        if (passing || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
            return;
        }
        const anchor = event.target && typeof event.target.closest === 'function' ? event.target.closest('a[href]') : null;
        if (!anchor || anchor.hasAttribute('download')) {
            return;
        }
        const frame = anchor.getAttribute('target');
        if (frame && frame !== '_self') {
            return;
        }
        let to;
        try {
            to = new URL(anchor.getAttribute('href'), win.location.href);
        } catch (_error) {
            return;
        }
        if (to.protocol !== 'http:' && to.protocol !== 'https:') {
            return;
        }
        const from = currentUrl();
        // The same document (a link to a place on this page).
        if (to.origin === from.origin && to.pathname === from.pathname && to.search === from.search) {
            return;
        }
        if (!isDirty() || !leaves(from, to)) {
            return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        // After "Leave" the same click is made again, and the guards let it through: a router
        // link navigates as it would have, any other link loads its page.
        ask(() => {
            if (anchor.isConnected) {
                anchor.click();
            } else {
                win.location.assign(to.href);
            }
        });
    };

    const onNavigate = event => {
        // The guard's own step back (below) is not a way out.
        if (passing || bouncing || event.navigationType !== 'traverse' || !event.cancelable || !isDirty()) {
            return;
        }
        const destination = event.destination;
        // A step to another document unloads this one: beforeunload asks.
        if (!destination || destination.sameDocument === false) {
            return;
        }
        let to;
        try {
            to = new URL(destination.url, win.location.href);
        } catch (_error) {
            return;
        }
        if (!leaves(currentUrl(), to)) {
            return;
        }
        event.preventDefault();
        const key = destination.key;
        ask(() => {
            const result = win.navigation.traverseTo(key);
            if (result && result.committed) {
                result.committed.catch(noop);
                result.finished.catch(noop);
            }
        });
    };

    const onPop = event => {
        const before = here;
        const now = position();
        here = now;
        if (bouncing) {
            // The guard's own step back: the routers did not hear the step, so they do not hear this one.
            if (bouncing === 'hidden') {
                event.stopImmediatePropagation();
            }
            bouncing = false;
            const waiting = after;
            after = null;
            // The routers heard the step, and the panel's reloads the document when it meets a path it
            // did not expect: then the browser asked its own question, and the page is still here,
            // so the answer was "Stay". A second question would ask the same again.
            if (waiting && unloads === waiting.unloads) {
                ask(waiting.proceed);
            }
            return;
        }
        if (passing || !before || !isDirty() || !leaves(before.url, now.url)) {
            return;
        }
        const delta = before.index !== null && now.index !== null ? now.index - before.index : 0;
        // A step of unknown length cannot be taken back.
        if (!delta) {
            return;
        }
        if (first) {
            // Heard before the routers: they never learn of the step, wherever it led.
            event.stopImmediatePropagation();
            here = before;
            bouncing = 'hidden';
            win.history.go(-delta);
            ask(() => win.history.go(delta));
            return;
        }
        // The routers have followed it already. Another route is not reversed (see the comment of this module).
        if (!samePage(before.url, now.url)) {
            return;
        }
        bouncing = true;
        restoring = true;
        after = { proceed: () => win.history.go(delta), unloads };
        win.history.go(-delta);
    };

    /**
     * Installs the guards on a window; returns the function that removes them. Counted: two pages
     * mounted at once share one set. `order` is for the tests: whether capture listeners run first
     * (by default the engine is asked, capturesFirst()).
     */
    const install = (target, { order = null } = {}) => {
        installs += 1;
        if (installs === 1) {
            win = target;
            here = position();
            first = order === null ? capturesFirst(win) : order === 'capture';
            win.document.addEventListener('click', onClick, true);
            win.addEventListener('popstate', onPop, true);
            if (win.navigation && typeof win.navigation.addEventListener === 'function') {
                win.navigation.addEventListener('navigate', onNavigate);
            }
            updateUnload();
        }
        let removed = false;
        return () => {
            if (removed) {
                return;
            }
            removed = true;
            installs -= 1;
            if (installs === 0) {
                win.document.removeEventListener('click', onClick, true);
                win.removeEventListener('popstate', onPop, true);
                if (win.navigation && typeof win.navigation.removeEventListener === 'function') {
                    win.navigation.removeEventListener('navigate', onNavigate);
                }
                if (unloadSet) {
                    win.removeEventListener('beforeunload', onBeforeUnload);
                    unloadSet = false;
                }
                question = null;
                win = null;
                emit();
            }
        };
    };

    /** The page is somewhere (else) now: remembered for popstate, and a leave that was on its way has arrived. */
    const sync = () => {
        if (!win) {
            return;
        }
        here = position();
        if (passing && !bouncing) {
            passing = false;
            clearTimeout(passTimer);
        }
        // A step that was taken back without a question (the browser asked): the forms have their
        // values again (their effects run before this one), and nothing waits for an answer.
        if (restoring && !bouncing && !question) {
            restoring = false;
        }
        updateUnload();
    };

    /**
     * Registers a source of unsaved work: {dirty, params, onLeave, message, title}. `message`: the
     * locale key of what leaving loses, when it is more than unsaved changes (a running bulk action:
     * "The remaining applications are not processed."); `title`: the key of the question when
     * nothing unsaved is lost ("Leave while applications are being processed?"). Returns
     * {update({dirty, params}), remove()}.
     */
    const register = ({ dirty = false, params = NO_PARAMS, onLeave = noop, message = null, title = null } = {}) => {
        count += 1;
        const id = count;
        sources.set(id, {
            dirty: Boolean(dirty), params, onLeave, message: typeof message === 'string' ? message : null, title: typeof title === 'string' ? title : null,
        });
        updateUnload();
        return {
            update: next => {
                const source = sources.get(id);
                if (source) {
                    sources.set(id, { ...source, ...next, dirty: Boolean(next.dirty === undefined ? source.dirty : next.dirty) });
                    updateUnload();
                }
            },
            remove: () => {
                sources.delete(id);
                updateUnload();
            },
        };
    };

    return {
        install,
        sync,
        register,
        attempt,
        free,
        answer,
        pass,
        leaves,
        isDirty,
        asking: () => Boolean(question),
        /** The message of the first unsaved source that has one (the body of the question), or null. */
        message: () => (dirtySources().filter(source => source.message)[0] || { message: null }).message,
        /**
         * The title of the question: the one of the unsaved work when every unsaved source names
         * one (a form that is also dirty makes it "Leave without saving?" again), else null.
         */
        title: () => {
            const dirty = dirtySources();
            return dirty.length && dirty.every(source => source.title) ? dirty[0].title : null;
        },
        passing: () => passing,
        restoring: () => restoring,
        /** For the tests: no sources, no question, nothing on its way. */
        reset: () => {
            sources.clear();
            clearTimeout(passTimer);
            question = null;
            passing = false;
            restoring = false;
            bouncing = false;
            after = null;
            updateUnload();
            emit();
        },
        subscribe: listener => {
            subscribers.add(listener);
            return () => subscribers.delete(listener);
        },
    };
};

/** The guard of the page: one per document. */
export const leaveGuard = createLeaveGuard();

/**
 * For the page (ui/LeaveGuard.js): installs the guards while it is mounted and says whether the
 * question is open: {asking, leave(), stay(), message, title} (`message`: the locale key of what
 * the unsaved work loses, when a source named one; `title`: the key of the question, when every
 * unsaved source named one).
 */
export const useLeaveQuestion = () => {
    const [asking, setAsking] = useState(() => leaveGuard.asking());
    const [message, setMessage] = useState(null);
    const [title, setTitle] = useState(null);
    useEffect(() => {
        const uninstall = leaveGuard.install(window);
        const unsubscribe = leaveGuard.subscribe(() => {
            setAsking(leaveGuard.asking());
            setMessage(leaveGuard.message());
            setTitle(leaveGuard.title());
        });
        setAsking(leaveGuard.asking());
        setMessage(leaveGuard.message());
        setTitle(leaveGuard.title());
        return () => {
            unsubscribe();
            uninstall();
        };
    }, []);
    const leave = useCallback(() => leaveGuard.answer(true), []);
    const stay = useCallback(() => leaveGuard.answer(false), []);
    return { asking, leave, stay, message, title };
};

/**
 * Registers unsaved work with the leave guard: a form (`dirty`: it differs from what is saved),
 * a queue of saves that wait for a deployment, a running bulk action.
 *
 *   const guard = useLeaveGuard(dirty, { params: ['tab'], draft: { key, values, restore } });
 *   useLeaveGuard(running, { title: 'Home.bulk.leaveTitle', message: 'Home.bulk.leave' });  // the question says what is lost
 *
 * - params: URL parameters whose change takes this work away although the page stays (a form
 *   that lives inside a tab names "tab"). The same array on every render.
 * - draft: {key, values, restore(values)} keeps the values in lib/draftStore.js when the
 *   component goes away dirty and nobody chose "Leave". Coming back, `guard.draft` is true:
 *   show ui/DraftNotice with guard.restoreDraft and guard.discardDraft. After a Back that the
 *   guard took back, the values are restored without a question (the user never left).
 * - onLeave(): called when the user answers "Leave" while this work is unsaved, before the page
 *   moves: what the question said is lost stops there (a running bulk action sends no further
 *   chunk). The latest function is called; it need not be the same on every render.
 *
 * guard.settle() is for the moment a save went through (every form calls it on its successful
 * save path): what the form holds is saved from now on, before the next render can say so (the
 * page may navigate or remount the form in the same breath, and neither may look like leaving
 * unsaved work). A draft kept from before goes with it, and so does its notice: it is older than
 * what was just saved, and "Restore" would write the old values over the save.
 */
export const useLeaveGuard = (dirty, { params = NO_PARAMS, draft = null, message = null, title = null, onLeave = null } = {}) => {
    const key = draft ? draft.key : null;
    const latest = useRef(null);
    latest.current = { dirty: Boolean(dirty), draft, onLeave };
    const handle = useRef(null);
    // Not offered after a Back that the guard took back: the effect below restores it at once.
    const [offered, setOffered] = useState(() => Boolean(key && readDraft(key) !== null) && !leaveGuard.restoring());

    useEffect(() => {
        const source = leaveGuard.register({
            dirty: latest.current.dirty,
            params,
            message,
            title,
            onLeave: () => {
                if (latest.current.draft) {
                    clearDraft(latest.current.draft.key);
                }
                if (typeof latest.current.onLeave === 'function') {
                    latest.current.onLeave();
                }
            },
        });
        handle.current = source;
        return () => {
            handle.current = null;
            source.remove();
            const last = latest.current;
            if (last.draft && last.dirty && !leaveGuard.passing()) {
                saveDraft(last.draft.key, last.draft.values);
            }
        };
    }, [params, message, title]);

    useEffect(() => {
        if (handle.current) {
            handle.current.update({ dirty: Boolean(dirty) });
        }
    }, [dirty]);

    const restoreDraft = useCallback(() => {
        const current = latest.current.draft;
        if (current) {
            const values = readDraft(current.key);
            clearDraft(current.key);
            if (values !== null) {
                current.restore(values);
            }
        }
        setOffered(false);
    }, []);
    const discardDraft = useCallback(() => {
        if (latest.current.draft) {
            clearDraft(latest.current.draft.key);
        }
        setOffered(false);
    }, []);
    const settle = useCallback(() => {
        latest.current = { ...latest.current, dirty: false };
        if (handle.current) {
            handle.current.update({ dirty: false });
        }
        if (latest.current.draft) {
            clearDraft(latest.current.draft.key);
        }
        setOffered(false);
    }, []);

    // Another form (another key), or the first mount: is something kept for it? After a Back
    // that the guard reversed, the user never left: the values come back by themselves.
    useEffect(() => {
        const kept = Boolean(key && readDraft(key) !== null);
        if (kept && leaveGuard.restoring()) {
            restoreDraft();
        } else {
            setOffered(kept);
        }
    }, [key, restoreDraft]);

    return { draft: offered, restoreDraft, discardDraft, settle };
};

export default useLeaveGuard;
