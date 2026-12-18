// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { Button, FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../../lib/fmt';
import { isolate } from '../../lib/format';
import { MAX_WORKERS, newWorker } from '../../lib/workers';
import CodeField from '../../ui/CodeField';
import DisabledReason from '../../ui/DisabledReason';
import { icon } from '../../ui/icons';
import { useUid } from '../../ui/uid';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The messages of the list itself (the count, a value the server could not read): the keys of its errors that are no row. */
const listMessages = errors => {
    const own = errors && isObject(errors.workers) ? errors.workers : {};
    return Object.keys(own).filter(key => !/^\d+$/.test(key)).map(key => own[key]).filter(message => typeof message === 'string' && message !== '');
};

/**
 * The drawer of "Additional processes" (card `processes`, docs/UI-REDESIGN.md sections 3.3 and 5.6):
 * one compact row per process (name, command, enabled, remove), "Add process" up to the server's
 * limit (lib/workers.js MAX_WORKERS, App::MAX_WORKERS; at the limit the button says why), and the
 * note that zero-downtime deployments restart the processes in place. A save restarts the
 * application once (level "restart"). The client checks of lib/workers.js stand under the fields.
 *
 * Rows are removed without a question: nothing is lost until the save, and closing without saving
 * restores them (section 8.6). The focus never drops: after "Add process" it is on the new row's
 * name, after "Remove process" on the next row's name, the row before it, or "Add process".
 */
const ProcessesForm = ({ values, errors = {}, onChange, ctx, readOnly = false }) => {
    const id = useUid('processes');
    const host = useRef(null);
    const focusNext = useRef(null);
    const rows = Array.isArray(values.workers) ? values.workers : [];
    const full = rows.length >= MAX_WORKERS;
    useEffect(() => {
        const wanted = focusNext.current;
        if (wanted === null || !host.current) {
            return;
        }
        focusNext.current = null;
        const target = wanted === 'add'
            ? host.current.querySelector('[data-rw-action="add-process"]')
            : host.current.querySelector(`[name="workers[${wanted}][name]"]`);
        if (target && typeof target.focus === 'function') {
            target.focus();
        }
    });
    const add = () => {
        if (readOnly || full) {
            return;
        }
        focusNext.current = rows.length;
        onChange('workers', rows.concat(newWorker()));
    };
    const remove = index => {
        if (readOnly) {
            return;
        }
        const next = rows.filter((_row, position) => position !== index);
        if (next.length) {
            focusNext.current = Math.min(index, next.length - 1);
        } else {
            focusNext.current = 'add';
        }
        onChange('workers', next);
    };
    const messages = listMessages(errors);
    const zeroDowntime = Boolean(ctx.config && ctx.config.zeroDowntime) && !ctx.worker;
    return (
        <div className="rw-stack" data-rw-form="processes" ref={host}>
            <div className="rw-secondary"><Translate content="Domain.workers.hint" /></div>
            {zeroDowntime && rows.length ? <div className="rw-secondary" data-rw-note="zerodowntime"><Translate content="Domain.workers.zeroDowntimeHint" /></div> : null}
            {rows.length ? (
                <ol className="rw-processes" role="list">
                    {rows.map((row, index) => {
                        const legend = `${id}-legend-${index}`;
                        const removeId = `${id}-remove-${index}`;
                        return (
                            // Rows have no identity of their own: the index is the field name the server answers with.
                            <li key={index} className="rw-process" data-rw-process={index}>
                                <fieldset className="rw-process__fields" aria-labelledby={legend}>
                                    <legend className="rw-process__legend" id={legend}>
                                        <Translate content="Domain.workers.process" params={{ number: number(index + 1) }} />
                                        {row.name ? <span className="rw-secondary"> <bdi className="rw-code" dir="ltr" lang="en" translate="no">{row.name}</bdi></span> : null}
                                    </legend>
                                    <CodeField
                                        name={`workers[${index}][name]`}
                                        disabled={readOnly}
                                        placeholder="queue"
                                        label={<Translate content="Domain.workers.name" />}
                                        description={<Translate content="Domain.workers.nameHint" />}
                                    />
                                    <CodeField
                                        name={`workers[${index}][command]`}
                                        disabled={readOnly}
                                        placeholder="php artisan queue:work"
                                        label={<Translate content="Domain.workers.command" />}
                                        fullDescription={<Translate content="Domain.workers.commandHint" params={{ example: isolate('php artisan queue:work') }} />}
                                    />
                                    <div className="rw-cluster rw-process__end">
                                        <FormFieldCheckbox name={`workers[${index}][enabled]`} disabled={readOnly} label={<Translate content="Domain.workers.enabled" />} />
                                        <Button
                                            id={removeId}
                                            ghost
                                            intent="danger"
                                            className="rw-target"
                                            icon={icon('remove')}
                                            disabled={readOnly}
                                            aria-labelledby={`${removeId} ${legend}`}
                                            onClick={() => remove(index)}
                                            data-rw-action="remove-process"
                                        >
                                            <Translate content="Domain.workers.remove" />
                                        </Button>
                                    </div>
                                </fieldset>
                            </li>
                        );
                    })}
                </ol>
            ) : <div className="rw-secondary" data-rw-empty="processes"><Translate content="Domain.workers.empty" /></div>}
            {messages.length ? (
                <div className="rw-choices__error" role="alert" data-rw-list-error="">
                    {messages.map((message, index) => <div key={index}>{message}</div>)}
                </div>
            ) : null}
            <div className="rw-cluster">
                <DisabledReason reason={full ? <Translate content="Domain.workers.limit" params={{ max: number(MAX_WORKERS) }} /> : null} visible>
                    <Button className="rw-target" icon={icon('add')} onClick={add} disabled={readOnly} data-rw-action="add-process">
                        <Translate content="Domain.workers.add" />
                    </Button>
                </DisabledReason>
            </div>
        </div>
    );
};

ProcessesForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default ProcessesForm;
