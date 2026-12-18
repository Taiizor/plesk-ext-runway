// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { list, number } from '../lib/fmt';
import { isolate } from '../lib/format';
import CodeText from '../ui/CodeText';
import Time from '../ui/Time';
import { toolchainLabel } from './labels';
import { COUNT_TEXT, FACT_TEXT, FIELD_TEXT, FORMAT_PREFIX, LIMIT_ZERO_TEXT, VALUE_TEXT } from './texts';

/** A label and its value as two elements (section 11.4: a fact is a field label with its value, never one sentence). */
const Labelled = ({ label, children }) => (
    <span className="rw-fact">
        <span className="rw-fact__label"><Translate content={label} /></span>
        <span className="rw-fact__value">{children}</span>
    </span>
);

Labelled.propTypes = {
    label: PropTypes.string.isRequired,
    children: PropTypes.node,
};

/**
 * The value of a resource limit: a number, or what 0 means (LIMIT_ZERO_TEXT): "No limit" for memory
 * and CPU, "Set by the system" for processes (0 leaves the system's own process limit in force).
 */
export const limitValue = (value, field = 'memoryMb') => (Number(value) > 0
    ? number(Number(value))
    : <Translate content={LIMIT_ZERO_TEXT[field] || LIMIT_ZERO_TEXT.memoryMb} />);

/**
 * One fact of a card's summary (lib/cardRegistry.js `summary`) as what the card shows: a count is
 * one key with the number inside ("Variables: 3"), a bare fact its own word, a value its field's
 * label and the value (a path or a command as CodeText). null for a fact this page cannot show.
 */
export const CardFact = ({ fact, ctx }) => {
    const translate = useTranslate();
    if (!fact || typeof fact.id !== 'string') {
        return null;
    }
    if (Object.prototype.hasOwnProperty.call(COUNT_TEXT, fact.id) && fact.count !== undefined) {
        return <Translate content={COUNT_TEXT[fact.id]} params={{ count: number(fact.count) }} />;
    }
    if (Object.prototype.hasOwnProperty.call(FACT_TEXT, fact.id)) {
        return <Translate content={FACT_TEXT[fact.id]} />;
    }
    switch (fact.id) {
        case 'runtime':
            return <span>{toolchainLabel(translate, { runtimes: ctx.runtimes, toolchains: ctx.toolchains, runtime: fact.runtime, toolchain: fact.toolchain })}</span>;
        case 'appRoot':
        case 'startCmd':
        case 'healthPath':
            return fact.value ? <Labelled label={FIELD_TEXT[fact.id]}><CodeText>{String(fact.value)}</CodeText></Labelled> : null;
        case 'serve':
            if (fact.value === 'path') {
                return <Labelled label={FIELD_TEXT.mountPath}><CodeText>{String(fact.path || '/')}</CodeText></Labelled>;
            }
            return VALUE_TEXT.serve[fact.value] ? <Translate content={VALUE_TEXT.serve[fact.value]} /> : null;
        case 'listen':
        case 'health':
        case 'network':
            return VALUE_TEXT[fact.id][fact.value] ? <Translate content={VALUE_TEXT[fact.id][fact.value]} /> : null;
        case 'lastDeployment':
        case 'lastDelivery':
            return (
                <Labelled label={FIELD_TEXT[fact.id]}>
                    {VALUE_TEXT.job[fact.value] ? <Translate content={VALUE_TEXT.job[fact.value]} /> : null}
                    {VALUE_TEXT.job[fact.value] && fact.time ? ' ' : null}
                    {fact.time ? <Time value={fact.time} /> : null}
                </Labelled>
            );
        case 'activeRelease':
            return fact.time ? <Labelled label={FIELD_TEXT.activeRelease}><Time value={fact.time} /></Labelled> : null;
        case 'format':
            return <Labelled label={FIELD_TEXT.format}><Translate content={`${FORMAT_PREFIX}.${fact.value}`} /></Labelled>;
        case 'processesDown':
            return <Translate content={FIELD_TEXT.processesDown} params={{ names: isolate(list((fact.names || []).map(String))) }} />;
        case 'memoryMb':
        case 'cpuPercent':
        case 'tasks':
            return <Labelled label={FIELD_TEXT[fact.id]}>{limitValue(fact.value, fact.id)}</Labelled>;
        case 'isolation':
            return <Labelled label={FIELD_TEXT.isolation}><Translate content={fact.value === 'on' ? FACT_TEXT.on : FACT_TEXT.off} /></Labelled>;
        default:
            return null;
    }
};

CardFact.propTypes = {
    fact: PropTypes.object,
    ctx: PropTypes.object.isRequired,
};

export default CardFact;
