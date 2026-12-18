// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createContext, createElement, useContext, useMemo, useRef } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { useAnnounce } from '../ui/announcer';
import ToastText from '../ui/ToastText';

/**
 * The panel's toasts (the SDK's statusMessages: add, remove), provided by withPage() around the
 * route component. null where there is none (a component rendered on its own in a test).
 */
export const ToastContext = createContext(null);

/** Toasts never stack higher than this: the oldest one goes (docs/UI-REDESIGN.md section 8.4). */
export const MAX_TOASTS = 3;
const INTENTS = ['success', 'info', 'warning', 'danger'];

/** The toasts on screen per toaster, oldest first (the toaster is the panel's: one for all pages). */
const onScreen = new WeakMap();

/**
 * What a failed action says (section 8.3): {title, details}. A message with a code (the server's
 * coded refusals and the client's own messages) is a sentence in the user's language. Any other
 * may be the helper's English: the generic sentence stands for it and the text follows as a
 * technical detail. `generic`: the translated "Runway could not complete the request.".
 */
export const errorText = (error, generic) => {
    if (!error) {
        return { title: generic, details: null };
    }
    const message = String((error.messages && error.messages.length ? error.messages[0] : error.message) || '');
    if (error.code && message) {
        return { title: message, details: null };
    }
    return { title: generic, details: message && message !== generic ? message : null };
};

/**
 * Adds a toast and keeps the stack at MAX_TOASTS. Returns the toast's key (false without a toaster).
 * `spoken`: the text also goes to the page's live region, so the toast itself must not speak
 * (the library gives a toast role="status"; two voices would say everything twice).
 * `sticky`: the toast does not close by itself (the library's `autoClosable`, since 3.9.0): for a
 * toast that holds what the user still needs (docs/UI-REDESIGN.md section 8.4), until it is closed
 * or the page takes it away with removeToast().
 */
export const addToast = (toaster, { intent, message, spoken = false, sticky = false }) => {
    if (!toaster || typeof toaster.add !== 'function') {
        return false;
    }
    const keys = onScreen.get(toaster) || [];
    onScreen.set(toaster, keys);
    const props = { intent, message };
    if (spoken) {
        props.role = undefined;
    }
    if (sticky) {
        props.autoClosable = false;
    }
    let key = null;
    props.onClose = () => {
        const at = keys.indexOf(key);
        if (at !== -1) {
            keys.splice(at, 1);
        }
    };
    key = toaster.add(props);
    if (typeof key !== 'string') {
        return key;
    }
    keys.push(key);
    while (keys.length > MAX_TOASTS) {
        const oldest = keys.shift();
        if (typeof toaster.remove === 'function') {
            toaster.remove(oldest);
        }
    }
    return key;
};

/** Takes a toast away (a sticky one whose content is out of date). Unknown keys and a toaster without remove() are ignored. */
export const removeToast = (toaster, key) => {
    if (!toaster || typeof key !== 'string') {
        return;
    }
    const keys = onScreen.get(toaster) || [];
    const at = keys.indexOf(key);
    if (at !== -1) {
        keys.splice(at, 1);
    }
    if (typeof toaster.remove === 'function') {
        toaster.remove(key);
    }
};

/**
 * The feedback of an action, one rule for every page (docs/UI-REDESIGN.md sections 8.3, 8.4 and
 * 8.8): the result is a toast, and it is said once by the page's one live region, which an open
 * dialog or drawer renders inside itself (a toast sits outside of a modal overlay and is not
 * heard there).
 *
 *   const notify = useNotify();
 *   notify('success', translate('Settings.saved'));   // also notify.success(text), .info, .warning, .danger
 *   notify.error(error);                              // a failed action: the rule of errorText()
 *   notify.announce(text);                            // said only: a state change, a selection count
 *   const key = notify.warning(text, { sticky: true }); // stays until it is closed ...
 *   notify.dismiss(key);                              // ... or the page takes it away
 *
 * A toast never carries the only copy of something the user needs later: a lasting result
 * belongs where it lives (the form, the card, the list row). The function is the same on every
 * render, so it can be passed on as `onNotify` and used in effects.
 */
export const useNotify = () => {
    const toaster = useContext(ToastContext);
    const announce = useAnnounce();
    const translate = useTranslate();
    const latest = useRef(null);
    latest.current = { toaster, announce, translate };

    return useMemo(() => {
        const say = text => {
            const { announce: speak } = latest.current;
            return speak && text ? speak(text) : () => null;
        };
        const toast = (intent, message, spokenText = null, { sticky = false } = {}) => {
            const { toaster: target, announce: speak } = latest.current;
            const text = spokenText || (typeof message === 'string' ? message : '');
            const spoken = Boolean(speak && text);
            if (spoken) {
                speak(text);
            }
            return addToast(target, { intent: INTENTS.indexOf(intent) === -1 ? 'info' : intent, message, spoken, sticky: Boolean(sticky) });
        };
        const notify = (intent, message, options) => toast(intent, message, null, options);
        INTENTS.forEach(intent => {
            notify[intent] = (message, options) => toast(intent, message, null, options);
        });
        notify.error = (error, options) => {
            const generic = latest.current.translate('Ui.helperError');
            const { title, details } = errorText(error, generic);
            if (!details) {
                return toast('danger', title, null, options);
            }
            return toast('danger', createElement(ToastText, { title, details }), `${title} ${details}`, options);
        };
        notify.dismiss = key => removeToast(latest.current.toaster, key);
        notify.announce = say;
        return notify;
    }, []);
};

export default useNotify;
