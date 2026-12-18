// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useRef, useState } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { cardTarget, taskTarget } from '../lib/actions';
import { isObject } from '../lib/format';
import { useNotify } from '../lib/useNotify';
import { targetHref } from '../home/Home';
import { siteAddress } from './labels';

/**
 * Where a target of lib/actions.js leads from the application page: another route through the
 * router; this page through its address (only the parameters the target names change: a drawer
 * opens over the mode in force). A target in the console (`tab`, `section`) leaves an explicit
 * `view=simple` out, so that the tab takes the page to the Advanced mode (section 6.1).
 */
/**
 * Which job record a status names ("none" while there is none): a deployment that is started later
 * is another record, so the progress drawer can tell the job of an action of this page apart from
 * the record that was there before it.
 */
export const jobKey = job => {
    if (!isObject(job) || !job.state || job.state === 'none') {
        return 'none';
    }
    return [job.job || '', job.queued_at || job.started_at || job.finished_at || ''].join('|');
};

export const targetChanges = (target, url) => {
    const changes = {};
    Object.keys(isObject(target.query) ? target.query : {}).forEach(name => {
        if (name !== 'site_id' && name !== 'dom_id' && name !== 'domain') {
            changes[name] = target.query[name];
        }
    });
    if ((target.place === 'tab' || target.place === 'section') && url.view === 'simple') {
        changes.view = null;
    }
    return changes;
};

/**
 * The actions of the hero, of the compact header and of the task cards (docs/UI-REDESIGN.md
 * sections 5.3, 6.4 and 8.6): their questions, their requests, what follows them, and the links of
 * tasks and cards.
 *
 * - run(action): an action of appActions(); one that writes asks first where its `confirm` says
 *   so (Stop always; Restart and Build & restart as the account and the mode say; Start of an
 *   application stopped for safety), otherwise it is sent. One action at a time (`busy`: its id).
 * - After a request: the server's message as a toast; a job that started shows in the status, and
 *   in simple mode the progress drawer opens by itself; in Advanced nothing opens, the header shows
 *   it. A deployment that started no job (no build command: a restart) is `plainStart`
 *   ({before}: the job record of the status before it, jobKey()), so that the progress drawer says
 *   "The application was started. There was nothing to build." only after such an action of this
 *   page and only until another job is there; it is cleared by the next action.
 * - openTask(id, params), openCard(id), go(target): the links of the page, through taskTarget()
 *   and cardTarget() in the mode in force; `onUi(id)` gets the actions of kind "ui";
 *   `onOpened(id, target)` hears where a task was opened (the console focuses its part there).
 * - startedPlain(before): a deployment of the page that started no job, made elsewhere on the page
 *   (the last step of the wizard, WP4.1): the progress drawer says so, as after such an action.
 */
export const useHeroActions = ({ app, mode, url, setUrl, router, onUi, onOpened = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [busy, setBusy] = useState(null);
    const [confirm, setConfirm] = useState(null);
    const [plainStart, setPlainStart] = useState(null);
    const flying = useRef(false);
    const latest = useRef(null);
    latest.current = { app, mode, url, setUrl, router, onUi, onOpened };

    const go = useCallback(target => {
        const current = latest.current;
        if (!target) {
            return;
        }
        if (target.place === 'external') {
            const address = siteAddress(current.app.data);
            if (address && typeof window !== 'undefined') {
                window.open(address, '_blank', 'noopener,noreferrer');
            }
            return;
        }
        if (target.path !== '/domain') {
            if (current.router) {
                current.router.go(targetHref(target));
            }
            return;
        }
        current.setUrl(targetChanges(target, current.url));
    }, []);
    const openTask = useCallback((task, params = null) => {
        const current = latest.current;
        if (task === 'progress') {
            // "View progress" opens the progress drawer in both modes; in Advanced only this button
            // opens it (the header shows the deployment inline, and nothing opens by itself).
            current.setUrl({ task: 'progress' });
            return;
        }
        const target = taskTarget(task, current.mode, { siteId: current.app.siteId, params });
        go(target);
        if (target && current.onOpened) {
            current.onOpened(task, target);
        }
    }, [go]);
    const openCard = useCallback(card => {
        const current = latest.current;
        go(cardTarget(card, current.mode, { siteId: current.app.siteId }));
    }, [go]);

    const send = useCallback(action => {
        const current = latest.current;
        const { api, siteId } = current.app;
        if (flying.current || !siteId) {
            return;
        }
        flying.current = true;
        setBusy(action.id);
        setPlainStart(null);
        const before = jobKey(isObject(current.app.status) ? current.app.status.deploy : null);
        current.app.poke();
        let request;
        if (action.kind === 'save') {
            request = api.post('app/save', { site_id: siteId, ...action.body });
        } else {
            request = api.post('app/control', action.plain ? { site_id: siteId, op: action.op, plain: true } : { site_id: siteId, op: action.op });
        }
        const done = () => {
            flying.current = false;
            setBusy(null);
            setConfirm(null);
        };
        request.then(result => {
            done();
            const now = latest.current;
            notify(result && result.buildError ? 'warning' : 'success', (result && result.message) || translate(action.kind === 'save' ? 'Domain.messages.saved' : 'Domain.messages.done'));
            // The API names the job it started ("deploy-12"): until the next status says more, the
            // page shows it queued, never the record of the job before it.
            const named = result && typeof result.job === 'string' && result.job !== '' ? { job: result.job, state: 'queued' } : null;
            const job = result && isObject(result.job) ? result.job : named;
            if (job) {
                now.app.setStatus(prev => ({ ...(prev || {}), deploy: job }));
            } else if (action.op === 'deploy') {
                setPlainStart({ before });
            }
            // Simple mode shows what an action started; a deployment without a job says so there.
            if (now.mode === 'simple' && (job || action.op === 'deploy')) {
                now.setUrl({ task: 'progress' });
            }
            now.app.refreshStatus();
            if (action.kind === 'save') {
                now.app.page.reload();
                now.app.reloadFeatures();
            }
        }, error => {
            done();
            notify.error(error);
            latest.current.app.refreshStatus();
        });
    }, [notify, translate]);

    const run = useCallback(action => {
        if (!action || action.disabled) {
            return;
        }
        switch (action.kind) {
            case 'control':
            case 'save':
                if (action.confirm) {
                    setConfirm(action);
                } else {
                    send(action);
                }
                return;
            case 'task':
                openTask(action.task, action.params);
                return;
            case 'card':
                openCard(action.card);
                return;
            case 'link':
                go({ place: 'external' });
                return;
            default:
                if (latest.current.onUi) {
                    latest.current.onUi(action.id);
                }
        }
    }, [send, openTask, openCard, go]);

    /** The answer of the question: "Do not ask again" is the account's choice from now on (View options undoes it). */
    const confirmed = useCallback(({ dontAskAgain = false } = {}) => {
        if (!confirm) {
            return;
        }
        if (dontAskAgain && confirm.confirm === 'restart') {
            latest.current.app.prefs.set('confirmRestart', false);
        }
        send(confirm);
    }, [confirm, send]);
    const dismiss = useCallback(() => {
        if (!flying.current) {
            setConfirm(null);
        }
    }, []);

    const startedPlain = useCallback(before => setPlainStart({ before: typeof before === 'string' ? before : 'none' }), []);

    return { busy, confirm, plainStart, run, confirmed, dismiss, openTask, openCard, go, startedPlain };
};

export default useHeroActions;
