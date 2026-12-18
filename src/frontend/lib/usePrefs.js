// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * The interface preferences of an account (docs/UI-REDESIGN.md section 7.6, API addition A4;
 * docs/DESIGN.md sections 6 and 8): the allowed values, the defaults, the copy in the browser and
 * the server sync.
 *
 * api/context carries the account's choices (`prefs`, null where never chosen), the key of the
 * account in the browser's storage (`userKey`) and whether the session may change them
 * (`prefsReadOnly`: an administrator logged in as the customer). On load the server's values
 * win. A change shows at once (write-behind), is kept in `localStorage` under
 * `runway.<userKey>.prefs` together with the keys the server has not confirmed yet, and is sent
 * to api/prefs; a failed send is never shown as an error, and its key is sent again with the next
 * change or the next load (until then the copy's value wins over the server's for that key). The
 * copy alone counts when api/context could not read the preferences. Without `userKey`, and while
 * the session is read-only, nothing is stored or sent: the choices last for the page session.
 *
 * The sync of an account has at most one request in flight (flush()): the keys changed meanwhile
 * wait and go together in the next request once the answer is there, so no request overtakes
 * another (a later value can never be stored before an earlier one). A key counts as confirmed
 * only when the answer holds the value that was sent and the copy still holds it too.
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/** The preferences and their allowed values. A key without a stored value is "never chosen". */
export const PREFS = {
    view: ['simple', 'advanced'],
    confirmRestart: [true, false],
    homeShortcuts: ['shown', 'hidden'],
    checklist: ['shown', 'hidden'],
    pageSize: [25, 50, 100],
    serverSetup: ['open', 'dismissed'],
};

/**
 * What holds while an account has never chosen (decision D4): everybody starts in Simple mode,
 * and the restart question follows the mode (`confirmRestart: null`: asked in Simple, not in
 * Advanced; lib/appActions.js asksBeforeRestart()).
 */
export const PREF_DEFAULTS = {
    view: 'simple',
    confirmRestart: null,
    homeShortcuts: 'shown',
    checklist: 'shown',
    pageSize: 25,
    serverSetup: 'open',
};

/** Whether a preference may have this value. */
export const validPref = (key, value) => has(PREFS, key) && PREFS[key].indexOf(value) !== -1;

/** The stored choices of an object, without unknown keys and values: only what the account really chose. */
export const cleanPrefs = stored => {
    const chosen = {};
    if (isObject(stored)) {
        Object.keys(PREFS).forEach(key => {
            if (validPref(key, stored[key])) {
                chosen[key] = stored[key];
            }
        });
    }
    return chosen;
};

/** Every preference with its value: the account's choice, or the default. */
export const resolvePrefs = chosen => ({ ...PREF_DEFAULTS, ...cleanPrefs(chosen) });

/**
 * The name of something Runway keeps in the browser's storage (A4): always under the account,
 * because the storage belongs to the panel's origin and is otherwise shared by every account
 * used in this browser. null without an account key: then nothing may be stored.
 */
export const storageKey = (userKey, name) => (typeof userKey === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(userKey) && name
    ? `runway.${userKey}.${name}` : null);

const cleanKeys = keys => (Array.isArray(keys) ? keys.filter((key, index) => has(PREFS, key) && keys.indexOf(key) === index) : []);

/**
 * The browser's copy of an account's choices: `{chosen, unsynced}`, `unsynced` the keys whose
 * last change the server has not confirmed. Empty when there is none or it cannot be read.
 */
export const readStoredPrefs = (storage, userKey) => {
    const key = storageKey(userKey, 'prefs');
    const empty = { chosen: {}, unsynced: [] };
    if (!storage || !key) {
        return empty;
    }
    try {
        const stored = JSON.parse(storage.getItem(key) || 'null');
        if (!isObject(stored)) {
            return empty;
        }
        // A copy without the envelope holds the choices alone.
        return isObject(stored.prefs)
            ? { chosen: cleanPrefs(stored.prefs), unsynced: cleanKeys(stored.unsynced) }
            : { chosen: cleanPrefs(stored), unsynced: [] };
    } catch (_error) {
        return empty;
    }
};

/** Writes the copy; false when it could not be stored (no account key, a full or disabled storage). */
export const writeStoredPrefs = (storage, userKey, chosen, unsynced = []) => {
    const key = storageKey(userKey, 'prefs');
    if (!storage || !key) {
        return false;
    }
    try {
        storage.setItem(key, JSON.stringify({ prefs: cleanPrefs(chosen), unsynced: cleanKeys(unsynced) }));
        return true;
    } catch (_error) {
        return false;
    }
};

/**
 * The choices to start with. When the server answered (`serverPrefs`: the `prefs` object of
 * api/context) its values win, except for the keys of the copy that the server never confirmed:
 * those hold the account's last change, which is sent again. Without the server's answer the
 * copy counts.
 */
export const mergePrefs = (copy, serverPrefs) => {
    const stored = isObject(copy) ? copy : {};
    const local = cleanPrefs(stored.chosen);
    if (!isObject(serverPrefs)) {
        return local;
    }
    const merged = cleanPrefs(serverPrefs);
    cleanKeys(stored.unsynced).forEach(key => {
        if (has(local, key)) {
            merged[key] = local[key];
        } else {
            delete merged[key];
        }
    });
    return merged;
};

/** The request body that sends some keys of a choice set to api/prefs (null: never chosen). */
export const prefsBody = (chosen, keys) => {
    const body = {};
    cleanKeys(keys).forEach(key => {
        body[key] = has(chosen, key) ? chosen[key] : null;
    });
    return body;
};

/**
 * The page session's choices of an account that stores nothing (no account key, or read-only):
 * account ('' without a key) => chosen.
 */
const sessionChoices = new Map();
/** Every mounted hook: a change reaches every part of the page that shows the same account. */
const listeners = new Set();
/**
 * The server sync of every account that stores its choices (userKey => sync): `busy` while a
 * request is in flight (`sent`: its body), `keys` the keys that wait for the next request,
 * `chosen` the account's latest choices (what a waiting key sends) and `client` the api of the
 * last hook that could send.
 */
const syncs = new Map();

const localStore = () => {
    try {
        return typeof window !== 'undefined' ? window.localStorage : null;
    } catch (_error) {
        return null;
    }
};

/** For the tests: forgets the choices of the page session. */
export const resetSessionPrefs = () => {
    sessionChoices.clear();
    syncs.clear();
};

const valueOf = (chosen, key) => (has(chosen, key) ? chosen[key] : null);

const syncOf = userKey => {
    if (!syncs.has(userKey)) {
        syncs.set(userKey, { busy: false, sent: null, keys: [], chosen: {}, client: null });
    }
    return syncs.get(userKey);
};

/**
 * The keys of `body` that the server's answer confirms: the answer (the account's preferences
 * after the request) holds the value that was sent, and the copy still holds it as well. They
 * leave `unsynced`; any other key stays there (sent again with the next load).
 */
export const confirmedKeys = (body, answer, chosen) => (isObject(body) && isObject(answer)
    ? Object.keys(body).filter(key => has(PREFS, key) && has(answer, key) && answer[key] === body[key] && valueOf(chosen, key) === body[key])
    : []);

const confirm = (userKey, body, answer) => {
    const storage = localStore();
    const copy = readStoredPrefs(storage, userKey);
    const done = confirmedKeys(body, answer, copy.chosen);
    if (done.length) {
        writeStoredPrefs(storage, userKey, copy.chosen, copy.unsynced.filter(key => done.indexOf(key) === -1));
    }
};

/**
 * Sends the waiting keys of an account in one request, unless a request is in flight: then they
 * go when its answer is there. A failed request puts its keys back; they go with the next change
 * (or the next load), never in a loop of their own.
 */
const flush = userKey => {
    const sync = syncOf(userKey);
    const client = sync.client;
    if (sync.busy || !sync.keys.length || !client) {
        return;
    }
    const body = prefsBody(sync.chosen, sync.keys);
    sync.keys = [];
    sync.busy = true;
    sync.sent = body;
    Promise.resolve().then(() => client.post('prefs', body)).then(answer => {
        sync.busy = false;
        sync.sent = null;
        confirm(userKey, body, answer);
        flush(userKey);
    }, () => {
        // A failed preference save is never shown as an error: the keys stay unconfirmed.
        const waiting = sync.keys.length > 0;
        sync.busy = false;
        sync.sent = null;
        sync.keys = cleanKeys(Object.keys(body).concat(sync.keys));
        if (waiting) {
            flush(userKey);
        }
    });
};

/** Queues keys of an account for the server (the client: the hook's api, else the last one known). */
const queue = (userKey, chosen, keys, client) => {
    const sync = syncOf(userKey);
    sync.chosen = chosen;
    if (client && typeof client.post === 'function') {
        sync.client = client;
    }
    // A key whose value is in flight already is not queued again.
    const fresh = keys.filter(key => !(sync.sent && has(sync.sent, key) && sync.sent[key] === valueOf(chosen, key)));
    sync.keys = cleanKeys(sync.keys.concat(fresh));
    flush(userKey);
};

/**
 * The preferences of the account that uses the page.
 *
 *   const prefs = usePrefs(context.data, api); // the answer of api/context (null while it loads), lib/api.js
 *   prefs.values.view                          // "simple" unless the account chose otherwise
 *   prefs.chosen.view                          // undefined while the account never chose
 *   prefs.set('view', 'advanced');             // shown at once, remembered, sent to api/prefs (queued)
 *   prefs.set('confirmRestart', null);         // back to "never chosen"
 *   prefs.readOnly                             // an administrator logged in as the customer
 *
 * `ready` is false until the context is there: the mode of a page is resolved after that and
 * before the first content paint, so no browser draws Simple first and then jumps to Advanced.
 * A hook without `api` sends through the api of another hook of the account; with none on the
 * page nothing is sent (the copy and the page session still work).
 */
export const usePrefs = (context, api = null) => {
    const ready = isObject(context);
    const userKey = ready && typeof context.userKey === 'string' ? context.userKey : null;
    const readOnly = ready && context.prefsReadOnly === true;
    const serverPrefs = ready && isObject(context.prefs) ? context.prefs : null;
    const account = storageKey(userKey, 'prefs') ? userKey : '';
    const persist = account !== '' && !readOnly;

    const apiRef = useRef(api);
    apiRef.current = api;

    const start = () => {
        if (!ready) {
            return {};
        }
        if (!persist) {
            return sessionChoices.has(account) ? sessionChoices.get(account) : cleanPrefs(serverPrefs);
        }
        return mergePrefs(readStoredPrefs(localStore(), userKey), serverPrefs);
    };
    const [chosen, setChosen] = useState(start);
    const latest = useRef(chosen);
    latest.current = chosen;

    // The context arrived (or belongs to another account): start from its values and the copy,
    // keep the copy in line with the server, and send what the server never confirmed.
    useEffect(() => {
        if (!ready) {
            return;
        }
        const next = start();
        latest.current = next;
        setChosen(next);
        if (!persist) {
            return;
        }
        const storage = localStore();
        const copy = readStoredPrefs(storage, userKey);
        writeStoredPrefs(storage, userKey, next, copy.unsynced);
        // What the server never confirmed goes again (after the request in flight, if any).
        queue(userKey, next, serverPrefs ? copy.unsynced : [], apiRef.current);
    }, [ready, userKey, serverPrefs, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

    // A change made elsewhere on the page for the same account.
    useEffect(() => {
        const listener = (from, next) => {
            if (from === account && next !== latest.current) {
                latest.current = next;
                setChosen(next);
            }
        };
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    }, [account]);

    const set = useCallback((key, value) => {
        if (!ready || !has(PREFS, key) || (value !== null && !validPref(key, value))) {
            return false;
        }
        const next = { ...latest.current };
        if (value === null) {
            delete next[key];
        } else {
            next[key] = value;
        }
        latest.current = next;
        setChosen(next);
        listeners.forEach(listener => listener(account, next));
        if (!persist) {
            sessionChoices.set(account, next);
            return true;
        }
        const storage = localStore();
        const copy = readStoredPrefs(storage, userKey);
        writeStoredPrefs(storage, userKey, next, copy.unsynced.concat([key]));
        queue(userKey, next, [key], apiRef.current);
        return true;
    }, [ready, account, persist, userKey]);

    const values = useMemo(() => resolvePrefs(chosen), [chosen]);
    return { ready, values, chosen, set, readOnly };
};

export default usePrefs;
