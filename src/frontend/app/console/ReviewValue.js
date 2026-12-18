// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { LIMIT_DEFAULT } from '../../lib/cards';
import { list, number } from '../../lib/fmt';
import { isObject, runtimeName } from '../../lib/format';
import { k } from '../../lib/keys';
import { limitValue } from '../CardFacts';

/** The words of the values that are a choice, not code. */
const CHOICES = {
    listen: { tcp: k('Domain.form.listenTcp'), unix: k('Domain.form.listenUnix'), none: k('Domain.form.modeWorker') },
    mode: { web: k('Domain.form.modeWeb'), path: k('Domain.form.modePath'), worker: k('Domain.form.modeWorker') },
};
const LIMITS = ['memoryMb', 'cpuPercent', 'tasks'];

/** A value that is code (a command, a path, a list of them): left to right, untranslated, wrapped. */
const Code = ({ children }) => <bdi className="rw-code rw-review__code" dir="ltr" lang="en" translate="no">{children}</bdi>;

Code.propTypes = {
    children: PropTypes.node,
};

/**
 * One value of "Review changes" (docs/UI-REDESIGN.md section 6.3), as the field shows it: a switch as
 * "On" or "Off", a choice by its words, a runtime by its name, a resource limit as the card says it
 * ("No limit", the server default), a list one item per line, anything else as code. A secret is
 * never shown ("Hidden value"); a variable that is not there is "Not set", an empty value "Empty".
 * A number is grouped as the language groups it, unless it is a name (`raw`: a port is "20000", as
 * its field shows it, never "20,000"). `limitDefaults`: the server defaults of the limits (api/app, A12).
 */
const ReviewValue = ({ field, value, secret = false, raw = false, runtimes = [], limitDefaults = null }) => {
    const translate = useTranslate();
    if (value === null || value === undefined) {
        return <span className="rw-review__none"><Translate content="Console.review.unset" /></span>;
    }
    if (secret) {
        return value === '' ? <span className="rw-review__none"><Translate content="Save.empty" /></span> : (
            <Fragment>
                <span aria-hidden="true" className="rw-review__mask">{'\u2022\u2022\u2022\u2022\u2022\u2022'}</span>
                <span className="rw-visually-hidden"><Translate content="Console.review.masked" /></span>
            </Fragment>
        );
    }
    if (typeof value === 'boolean') {
        return <Translate content={value ? 'State.on' : 'State.off'} />;
    }
    if (CHOICES[field] && CHOICES[field][value]) {
        return <Translate content={CHOICES[field][value]} />;
    }
    if (field === 'runtime') {
        const meta = (Array.isArray(runtimes) ? runtimes : []).filter(item => isObject(item) && item.key === value)[0];
        return meta ? <span>{runtimeName(translate, meta)}</span> : <Code>{String(value)}</Code>;
    }
    if (LIMITS.indexOf(field) !== -1) {
        if (value === LIMIT_DEFAULT) {
            const fallback = isObject(limitDefaults) ? limitDefaults[field] : null;
            return <Translate content="Card.limits.defaultValue" params={{ value: fallback === null || fallback === undefined ? '' : limitValue(fallback, field) }} />;
        }
        return /^\s*\d+\s*$/.test(String(value)) ? <span>{limitValue(Number(value), field)}</span> : <Code>{String(value)}</Code>;
    }
    if (field === 'workers' && Array.isArray(value)) {
        if (!value.length) {
            return <span className="rw-review__none"><Translate content="Save.empty" /></span>;
        }
        return (
            <span className="rw-review__lines">
                {value.map((worker, index) => (
                    <span key={index} className="rw-review__line">
                        <Code>{`${String(worker && worker.name ? worker.name : '')}: ${String(worker && worker.command ? worker.command : '')}`}</Code>
                        {worker && worker.enabled === false ? <span className="rw-secondary"><Translate content="State.off" /></span> : null}
                    </span>
                ))}
            </span>
        );
    }
    if (Array.isArray(value)) {
        return value.length ? <Code>{list(value.map(String))}</Code> : <span className="rw-review__none"><Translate content="Save.empty" /></span>;
    }
    const text = String(value);
    if (text.trim() === '') {
        return <span className="rw-review__none"><Translate content="Save.empty" /></span>;
    }
    if (/^\d+$/.test(text.trim())) {
        return <span>{raw ? text.trim() : number(Number(text.trim()))}</span>;
    }
    return text.indexOf('\n') === -1 ? <Code>{text}</Code> : (
        <span className="rw-review__lines">{text.split(/\r?\n/).filter(line => line.trim() !== '').map((line, index) => <Code key={index}>{line}</Code>)}</span>
    );
};

ReviewValue.propTypes = {
    field: PropTypes.string.isRequired,
    value: PropTypes.any,
    secret: PropTypes.bool,
    raw: PropTypes.bool,
    runtimes: PropTypes.array,
    limitDefaults: PropTypes.object,
};

export default ReviewValue;
