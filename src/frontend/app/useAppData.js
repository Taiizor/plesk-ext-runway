// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { describeApp } from '../lib/appStatus';
import { buildCtx, checklist } from '../lib/cards';
import { isObject } from '../lib/format';
import {
    isBusy, POLL_BUSY_MS, POLL_IDLE_MS, queryParam, useApiData, useAppStatus, useLatest, usePolling,
} from '../lib/hooks';
import { storageKey, usePrefs } from '../lib/usePrefs';
import { useJobWatcher } from '../lib/useJobWatcher';
import { useNotify } from '../lib/useNotify';

/**
 * How long a feature answer that was just asked for counts as the one a part that opens needs (the
 * Deployments and the Tasks tab read theirs when they open): a tab opened by the address, right after
 * the page asked, does not ask again (the review of WP5.3: two requests on every direct load).
 */
export const FEATURE_FRESH_MS = 5000;

/**
 * One feature answer (api/app/operations, schedules, isolation): `undefined` until it is there,
 * so that lib/cards.js shows a skeleton badge; a failure keeps what was there and says so.
 * `recent(ms)`: whether a request for it started (or an answer arrived another way) less than `ms`
 * ago, also while that request is still on its way.
 */
const useFeature = (api, siteId, name, enabled) => {
    const [state, setState] = useState({ data: undefined, error: null });
    const begin = useLatest();
    const asked = useRef({ site: null, at: 0 });
    const load = useCallback(() => {
        if (!enabled || !siteId) {
            return Promise.resolve(null);
        }
        asked.current = { site: String(siteId), at: Date.now() };
        const current = begin();
        return api.get(`app/${name}`, { site_id: siteId }).then(data => {
            if (current()) {
                setState({ data: isObject(data) ? data : null, error: null });
            }
            return data;
        }, error => {
            if (current()) {
                setState(prev => ({ data: prev.data, error }));
            }
            return null;
        });
    }, [api, siteId, name, enabled, begin]);
    const recent = useCallback(ms => Boolean(siteId) && asked.current.site === String(siteId) && Date.now() - asked.current.at < ms, [siteId]);
    useEffect(() => {
        // A part that opened with the page (a tab of the address) may have asked already: its effect runs first.
        if (!recent(FEATURE_FRESH_MS)) {
            load();
        }
    }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
    // An answer that arrived another way (the answer of "Run now" of a scheduled task): it supersedes a request in flight.
    const setData = useCallback(data => {
        begin();
        asked.current = { site: siteId ? String(siteId) : null, at: Date.now() };
        setState({ data: isObject(data) ? data : null, error: null });
    }, [begin, siteId]);
    return { ...state, reload: load, setData, recent };
};

/** Whether the checklist of this application is hidden in this browser ("Hide", section 5.4). */
export const checklistStorageKey = (userKey, siteId) => (siteId ? storageKey(userKey, `checklist.${siteId}`) : null);

const readFlag = key => {
    try {
        return Boolean(key && typeof window !== 'undefined' && window.localStorage.getItem(key) === 'hidden');
    } catch (_error) {
        return false;
    }
};
const writeFlag = (key, hidden) => {
    try {
        if (key && typeof window !== 'undefined') {
            if (hidden) {
                window.localStorage.setItem(key, 'hidden');
            } else {
                window.localStorage.removeItem(key);
            }
        }
    } catch (_error) {
        // A full or disabled storage: the choice lasts for this page.
    }
};

/**
 * Whether "Recommended next steps" shows in this visit (section 5.4): not where the account hid it;
 * while an item is open; when every item is done only as one line, and only in the visit in which
 * an item was open (`openSeen`): the next visit, or one that starts with every item done, does not
 * show it, nor does a visit whose items are still loading and none is known to be open.
 */
export const checklistShownFor = (list, { hidden = false, openSeen = false } = {}) => {
    if (!list || hidden) {
        return false;
    }
    return list.items.some(item => item.done === false) || Boolean(list.complete && openSeen);
};

/** How the failure the hero explains is told apart from the next one (its last lines are fetched once). */
const failureKey = (siteId, status) => {
    const service = isObject(status) && isObject(status.service) ? status.service : {};
    return [siteId, service.result || '', service.restarts || 0, service.started_iso || service.started_at || ''].join('|');
};

/**
 * The data of the application page (docs/UI-REDESIGN.md sections 2.2, 3.1, 5.2 and 7.6): the
 * context and the preferences of the account, the page answer (by id, or by the domain name of A14
 * for the first request), the polled status, the three feature answers after the first paint, the
 * `ctx` object of the card rules, the description of lib/appStatus.js, the checklist (and whether
 * this visit shows it), and the last log lines of a failed application (fetched once per failure).
 * A deployment that ends reloads the page and the features and says how it ended.
 */
export const useAppData = api => {
    const translate = useTranslate();
    const notify = useNotify();
    const requestedId = queryParam('site_id') || queryParam('dom_id');
    // A link may name the domain instead (`domain=<name>`, API addition A14: runbooks, monitoring
    // alerts): the first request asks by name, every later one uses the id of its answer, the
    // reloads of the page included (a domain renamed while the page is open is still found).
    const domainName = requestedId ? null : queryParam('domain');
    const resolved = useRef({ name: null, id: null });
    const context = useApiData(() => api.get('context'), [api]);
    const page = useApiData(() => {
        const knownId = requestedId || (domainName && resolved.current.name === domainName ? resolved.current.id : null);
        if (knownId) {
            return api.get('app', { site_id: knownId });
        }
        if (!domainName) {
            return Promise.resolve(null);
        }
        return api.get('app', { domain: domainName }).then(answer => {
            if (answer && isObject(answer.domain) && answer.domain.id) {
                resolved.current = { name: domainName, id: String(answer.domain.id) };
            }
            return answer;
        });
    }, [api, requestedId, domainName]);
    const data = page.data;
    const answeredId = data && isObject(data.domain) && data.domain.id ? String(data.domain.id) : null;
    const siteId = requestedId || answeredId;
    const prefs = usePrefs(context.data, api);
    const {
        status, error: statusError, updatedAt: statusUpdatedAt, refresh: refreshStatus, setStatus,
    } = useAppStatus(api, siteId, data);
    const configured = Boolean(data && data.configured);
    const deploy = status && isObject(status.deploy) ? status.deploy : null;
    const deploying = isBusy(deploy);
    const runtimes = context.data && Array.isArray(context.data.runtimes) ? context.data.runtimes : [];
    const isAdmin = Boolean((data && data.isAdmin) || (context.data && context.data.isAdmin));

    const poke = usePolling(() => refreshStatus(), deploying ? POLL_BUSY_MS : POLL_IDLE_MS, Boolean(data && (configured || deploying)));

    const featuresOn = Boolean(configured && siteId);
    const operations = useFeature(api, siteId, 'operations', featuresOn);
    const schedules = useFeature(api, siteId, 'schedules', featuresOn);
    const isolation = useFeature(api, siteId, 'isolation', featuresOn);
    const features = { operations, schedules, isolation };
    const reloadFeatures = useCallback(() => {
        operations.reload();
        schedules.reload();
        isolation.reload();
    }, [operations.reload, schedules.reload, isolation.reload]); // eslint-disable-line react-hooks/exhaustive-deps

    // A deployment that finishes: the page (the project may have changed) and the cards read again.
    useJobWatcher(deploy, {
        subject: siteId,
        onFinish: job => {
            page.reload();
            reloadFeatures();
            if (job.state === 'succeeded') {
                notify(status && status.stopped ? 'warning' : 'success',
                    translate(status && status.stopped ? 'Domain.messages.deployBuiltStopped' : 'Domain.messages.deploySucceeded'));
            } else if (job.state === 'failed') {
                notify('danger', translate('Domain.messages.deployFailed', { message: job.message || '' }));
            }
        },
    });

    // "Hide" of the checklist: this application, in this browser; "Hide for all applications": the account.
    const userKey = context.data && typeof context.data.userKey === 'string' ? context.data.userKey : null;
    const hideKey = checklistStorageKey(userKey, siteId);
    const [hiddenHere, setHiddenHere] = useState(() => readFlag(hideKey));
    useEffect(() => {
        setHiddenHere(readFlag(hideKey));
    }, [hideKey]);
    const hideChecklist = useCallback((scope = 'here') => {
        if (scope === 'all') {
            prefs.set('checklist', 'hidden');
            return;
        }
        writeFlag(hideKey, true);
        setHiddenHere(true);
    }, [hideKey, prefs]);
    const showChecklist = useCallback(() => {
        prefs.set('checklist', 'shown');
        writeFlag(hideKey, false);
        setHiddenHere(false);
    }, [hideKey, prefs]);
    const checklistHidden = hiddenHere || prefs.values.checklist === 'hidden';

    const ctx = useMemo(() => buildCtx({
        context: context.data,
        app: data,
        status,
        operations: operations.data,
        schedules: schedules.data,
        isolation: isolation.data,
        errors: { operations: operations.error, schedules: schedules.error, isolation: isolation.error },
    }), [context.data, data, status, operations.data, schedules.data, isolation.data, operations.error, schedules.error, isolation.error]);

    const options = { runtimes, isolation: isolation.data || null };
    const first = data ? describeApp(data, status, null, isAdmin, options) : null;
    const list = data && configured ? checklist(ctx, Boolean(first && first.state === 'running')) : null;
    const describe = data ? describeApp(data, status, null, isAdmin, {
        ...options,
        recommendedCard: list && !checklistHidden ? list.next : null,
        checklistHidden,
    }) : null;

    // "Recommended next steps" in this visit (checklistShownFor()): whether an item was open in it.
    const anyOpen = Boolean(list && list.items.some(item => item.done === false));
    const [openSeenFor, setOpenSeenFor] = useState(null);
    useEffect(() => {
        if (anyOpen && siteId && openSeenFor !== siteId) {
            setOpenSeenFor(siteId);
        }
    }, [anyOpen, siteId]); // eslint-disable-line react-hooks/exhaustive-deps
    const checklistShown = checklistShownFor(list, { hidden: checklistHidden, openSeen: openSeenFor === siteId });

    // The last lines of the application log while it is failed: once per failure, never polled.
    const [tail, setTail] = useState({ key: null, text: null, error: null });
    const failed = Boolean(describe && describe.logTail);
    const tailKey = failed ? failureKey(siteId, status || (data && data.status)) : null;
    const beginTail = useLatest();
    useEffect(() => {
        if (!tailKey || !describe || !describe.logTail) {
            return;
        }
        const current = beginTail();
        api.get('app/logs', { site_id: siteId, kind: describe.logTail.source, lines: describe.logTail.lines }).then(result => {
            if (current()) {
                setTail({ key: tailKey, text: result && typeof result.log === 'string' ? result.log : '', error: null });
            }
        }, error => {
            if (current()) {
                setTail({ key: tailKey, text: null, error });
            }
        });
    }, [tailKey]); // eslint-disable-line react-hooks/exhaustive-deps
    const logTail = failed && tail.key === tailKey ? tail : null;

    return {
        api,
        siteId,
        domainName,
        context,
        page,
        data,
        prefs,
        status,
        statusError,
        statusUpdatedAt,
        refreshStatus,
        setStatus,
        poke,
        configured,
        deploying,
        runtimes,
        isAdmin,
        features,
        reloadFeatures,
        ctx,
        describe,
        checklist: list,
        checklistHidden,
        checklistShown,
        hideChecklist,
        showChecklist,
        logTail,
    };
};

export default useAppData;
