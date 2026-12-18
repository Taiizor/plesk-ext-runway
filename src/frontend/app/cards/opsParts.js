// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { list, number } from '../../lib/fmt';
import { isObject, runtimeName } from '../../lib/format';
import { defaultsChanges, OPERATION_CARDS, undoDefaults } from '../../lib/operations';
import { ChangeValue } from '../../ui/AlsoChanges';
import { useUid } from '../../ui/uid';
import { runtimeMeta } from '../labels';
import { EVENT_PREFIX, OPTION_TEXT, SETTING_TEXT, SETTING_VALUE_TEXT } from '../operationTexts';
import { FORMAT_PREFIX } from '../texts';

const text = value => (value === null || value === undefined ? '' : String(value));

/** The label key of an option of the operations cards or of a setting of the application, or null. */
export const labelOf = field => OPTION_TEXT[field] || SETTING_TEXT[field] || null;

/**
 * A value of an option or a setting as "These values change:" and "Check what changes" show it:
 * {value, code} for ChangeValue of ui/AlsoChanges.js. A switch is "On" or "Off", a number in the
 * panel's format, the events and the choices in the user's language, a runtime by its name, paths
 * and commands as code.
 */
export const valueText = (translate, field, value, { runtimes = [] } = {}) => {
    if (typeof value === 'boolean') {
        return { value: translate(value ? 'State.on' : 'State.off'), code: false };
    }
    if (field === 'notification_events') {
        return { value: list((Array.isArray(value) ? value : []).map(event => translate(`${EVENT_PREFIX}.${event}`))), code: false };
    }
    if (field === 'notification_format') {
        return { value: translate(`${FORMAT_PREFIX}.${text(value) || 'generic'}`), code: false };
    }
    if (SETTING_VALUE_TEXT[field] && SETTING_VALUE_TEXT[field][value]) {
        return { value: translate(SETTING_VALUE_TEXT[field][value]), code: false };
    }
    if (field === 'runtime') {
        const meta = runtimeMeta(runtimes, value);
        return { value: meta ? runtimeName(translate, meta) : text(value), code: !meta };
    }
    if (field === 'workers') {
        return { value: (Array.isArray(value) ? value : []).map(item => (isObject(item) ? text(item.name) : text(item))).filter(Boolean).join(', '), code: true };
    }
    if (typeof value === 'number') {
        return { value: number(value), code: false };
    }
    if (Array.isArray(value)) {
        return { value: value.map(text).join(', '), code: true };
    }
    // Paths of a field are one per line: shown in a row, as the lists are.
    return { value: text(value).split(/\r?\n/).map(item => item.trim()).filter(Boolean).join(', '), code: true };
};

/** One changed value: the label, the current and the new value (each after its hidden "Current value", "New value"). */
export const ChangeRow = ({ field, from, to, runtimes = [] }) => {
    const translate = useTranslate();
    const label = labelOf(field);
    return (
        <li className="rw-also__item" data-rw-change={field}>
            <div className="rw-also__label">{label ? <Translate content={label} /> : <code dir="ltr" lang="en" translate="no">{field}</code>}</div>
            <div className="rw-also__change">
                <span className="rw-visually-hidden"><Translate content="Save.currentValue" /></span>
                <ChangeValue kind="from" {...valueText(translate, field, from, { runtimes })} />
                <span className="rw-visually-hidden"><Translate content="Save.newValue" /></span>
                <ChangeValue kind="to" {...valueText(translate, field, to, { runtimes })} />
            </div>
        </li>
    );
};

ChangeRow.propTypes = {
    field: PropTypes.string.isRequired,
    from: PropTypes.any,
    to: PropTypes.any,
    runtimes: PropTypes.array,
};

/** The server defaults of the operations answer: administrators only (api/app/operations `serverDefaults`). */
export const serverDefaultsOf = ctx => (ctx && ctx.isAdmin && isObject(ctx.operations) && isObject(ctx.operations.serverDefaults)
    ? ctx.operations.serverDefaults : null);

/**
 * "Fill from server defaults" of an operations card (docs/UI-REDESIGN.md section 2.6, for
 * administrators): nothing changes at once. "These values change:" lists the card's fields whose
 * server default differs from what the form holds (lib/operations.js defaultsChanges()), with the
 * current and the new value, and "Use these values" fills them in; "Undo" puts back what the
 * fields held, until the save: only the fields that still hold the filled value (an edit made
 * since stays; "Undo" goes when every filled field was edited). With the defaults in the fields
 * already it says so. The focus follows the buttons that go: "Use these values" to "Undo", "Undo"
 * to "Fill from server defaults".
 */
export const DefaultsFill = ({ card, values, onChange, ctx, readOnly = false }) => {
    const titleId = useUid('defaults-preview');
    const doneId = useUid('defaults-done');
    const [open, setOpen] = useState(false);
    const [undo, setUndo] = useState(null);
    const root = useRef(null);
    const focusNext = useRef(null);
    useEffect(() => {
        const next = focusNext.current;
        focusNext.current = null;
        const target = next && root.current ? root.current.querySelector(next) : null;
        if (target && typeof target.focus === 'function') {
            target.focus();
        }
    });
    const defaults = serverDefaultsOf(ctx);
    if (!defaults || readOnly) {
        return null;
    }
    const fields = OPERATION_CARDS[card] || [];
    const changes = defaultsChanges(values, defaults, fields);
    const reverts = undo ? undoDefaults(values, undo) : [];
    const apply = () => {
        setUndo(changes.map(change => ({ field: change.field, from: values[change.field], to: change.to })));
        changes.forEach(change => onChange(change.field, change.to));
        setOpen(false);
        focusNext.current = '[data-rw-action="undo-defaults"]';
    };
    const revert = () => {
        reverts.forEach(item => onChange(item.field, item.value));
        setUndo(null);
        focusNext.current = '[data-rw-action="fill-defaults"]';
    };
    return (
        <div className="rw-stack rw-stack--tight" ref={root} data-rw-defaults={card}>
            {reverts.length ? (
                <div className="rw-cluster" data-rw-undo="">
                    <span id={doneId}><Translate content="Operations.defaultsApplied" /></span>
                    <Button className="rw-target" onClick={revert} aria-describedby={doneId} data-rw-action="undo-defaults">
                        <Translate content="Ui.undo" />
                    </Button>
                </div>
            ) : null}
            <div className="rw-cluster">
                <Button className="rw-target" ghost aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen(!open)} data-rw-action="fill-defaults">
                    <Translate content="Operations.applyDefaults" />
                </Button>
            </div>
            {open && !changes.length ? (
                <p className="rw-commands__note" role="status" data-rw-preview="same"><Translate content="Card.defaults.inUse" /></p>
            ) : null}
            {open && changes.length ? (
                <section className="rw-server-preview" aria-labelledby={titleId} data-rw-preview="">
                    <div className="rw-server-preview__title" id={titleId}><Translate content="Server.preview" /></div>
                    <ul className="rw-also__list" role="list">
                        {changes.map(change => <ChangeRow key={change.field} field={change.field} from={change.from} to={change.to} />)}
                    </ul>
                    <div className="rw-cluster">
                        <Button className="rw-target" intent="primary" onClick={apply} data-rw-action="use-defaults">
                            <Translate content="Server.profile.apply" />
                        </Button>
                    </div>
                </section>
            ) : null}
        </div>
    );
};

DefaultsFill.propTypes = {
    card: PropTypes.oneOf(Object.keys(OPERATION_CARDS)).isRequired,
    values: PropTypes.object.isRequired,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

/**
 * A request of api/app/operations from a drawer (a test, a view of a record, an export, a clear):
 * {busy, error, run(action, body)}. `busy` is the action on its way; `error` the last failure,
 * shown in the drawer (no toast while a drawer is open, section 8.3), unless the caller says the
 * result itself (`quiet`); an answer that arrives after the drawer went is dropped. run() resolves
 * {answer, error}, or null once the drawer is gone.
 */
export const useOperation = ctx => {
    const [state, setState] = useState({ busy: null, error: null });
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);
    const run = (action, body = {}, { quiet = false } = {}) => {
        if (!ctx || !ctx.api) {
            return Promise.resolve(null);
        }
        setState({ busy: action, error: null });
        return ctx.api.post('app/operations', { site_id: ctx.siteId, action, ...body }).then(answer => {
            if (!alive.current) {
                return null;
            }
            setState({ busy: null, error: null });
            return { answer, error: null };
        }, error => {
            if (!alive.current) {
                return null;
            }
            setState({ busy: null, error: quiet ? null : error });
            return { answer: null, error };
        });
    };
    return { ...state, run, clear: () => setState(prev => ({ ...prev, error: null })) };
};
