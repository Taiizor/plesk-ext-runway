// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useCallback, useRef, useState } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { describeRow } from '../lib/appStatus';
import { rowRestartAsks } from '../lib/home';
import { useNotify } from '../lib/useNotify';

/** The operations of app/control that a row can start. */
const CONTROL = ['start', 'stop', 'restart', 'deploy'];

/**
 * The actions of one row of the home (Start, Restart, Build & restart, Stop of its next step and
 * of its menu), with their questions (docs/UI-REDESIGN.md section 8.6): Stop always asks; Restart
 * and Build & restart of a running application ask while the account is asked (`confirmRestart`,
 * else its remembered mode: Simple asks, Advanced does not), and "Do not ask again" answers that
 * for good. The result is a toast; a failure also stays on the row as its error until its next
 * action (`errors`, with the ones of a bulk action through `forget`).
 *
 * - busy: the domain ids an action of this page runs on (the list shows them as loading rows).
 * - confirm: null, or {kind: "stop" | "restart", op, row} while a question is open.
 * - act(op, row): runs the action or asks first; confirmed({dontAskAgain}), dismiss(): the answer.
 */
export const useRowActions = ({ api, prefs, onChanged = null, forget = null }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [busy, setBusy] = useState([]);
    const [errors, setErrors] = useState({});
    const [confirm, setConfirm] = useState(null);
    // Ids whose request runs: a held Enter key on the confirmation must not send it twice.
    const flying = useRef([]);

    const send = useCallback((op, row) => {
        const id = row.domainId;
        if (flying.current.indexOf(id) !== -1) {
            return Promise.resolve(null);
        }
        flying.current = flying.current.concat([id]);
        setBusy(prev => prev.concat([id]));
        setErrors(prev => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
        if (forget) {
            forget(id);
        }
        const done = () => {
            flying.current = flying.current.filter(item => item !== id);
            setBusy(prev => prev.filter(item => item !== id));
            setConfirm(null);
        };
        // The result is said once the question has closed: what is said inside it goes with it.
        const later = say => setTimeout(say, 0);
        return api.post('app/control', { site_id: id, op }).then(result => {
            done();
            later(() => notify.success((result && result.message) || translate('Domain.messages.done')));
            if (onChanged) {
                onChanged();
            }
            return result;
        }, error => {
            done();
            later(() => notify.error(error));
            const message = String((error && error.messages && error.messages.length ? error.messages[0] : (error && error.message)) || '');
            setErrors(prev => ({
                ...prev,
                [id]: error && error.code ? { message, code: error.code } : { message: translate('Ui.helperError'), details: message || null },
            }));
            if (onChanged) {
                onChanged();
            }
            return null;
        });
    }, [api, notify, translate, onChanged, forget]);

    const act = useCallback((op, row) => {
        if (CONTROL.indexOf(op) === -1 || !row || !row.configured) {
            return;
        }
        if (op === 'stop') {
            setConfirm({ kind: 'stop', op, row });
            return;
        }
        const running = describeRow(row).state === 'running';
        if ((op === 'restart' || op === 'deploy') && running && rowRestartAsks(prefs ? prefs.values : null)) {
            setConfirm({ kind: 'restart', op, row });
            return;
        }
        send(op, row);
    }, [prefs, send]);

    const confirmed = useCallback(({ dontAskAgain = false } = {}) => {
        if (!confirm) {
            return;
        }
        if (dontAskAgain && prefs) {
            prefs.set('confirmRestart', false);
        }
        send(confirm.op, confirm.row);
    }, [confirm, prefs, send]);

    const dismiss = useCallback(() => {
        if (!confirm || flying.current.indexOf(confirm.row.domainId) === -1) {
            setConfirm(null);
        }
    }, [confirm]);

    return { busy, errors, confirm, act, confirmed, dismiss };
};

export default useRowActions;
