// Copyright 2026 Taiizor. Licensed under the MIT License.

import { list, number } from '../lib/fmt';
import { hasText, isObject, isolate } from '../lib/format';
import { toolchainLabel } from './labels';
import { CAUSE_TEXT, DETAIL_PREFIX, HEALTH_TEXT, HERO_STATE_TEXT } from './texts';

const plain = value => (value === null || value === undefined ? '' : String(value));

/** The helper's parameters of a check (listener_params, health_params) as isolated texts. */
const helperParams = params => {
    const out = {};
    Object.keys(isObject(params) ? params : {}).forEach(name => {
        out[name] = isolate(plain(params[name]));
    });
    return out;
};

/**
 * The sentence of one cause of lib/appStatus.js as {content, params} for a Translate element (and
 * translate() for the copied details). The listener and the health check say the helper's own
 * code where the locale has it; otherwise their general sentence stands, and the helper's English
 * detail goes to "Technical details". `env`: {translate, runtimes, toolchains}.
 */
export const causeSentence = (cause, { translate, runtimes = [], toolchains = null } = {}) => {
    const params = isObject(cause.params) ? cause.params : {};
    switch (cause.id) {
        case 'restartAttempts':
            return { content: CAUSE_TEXT.restartAttempts, params: { count: number(params.count) } };
        case 'processes':
            return { content: CAUSE_TEXT.processes, params: { names: isolate(list((params.names || []).map(String))) } };
        case 'buildToolsMissing':
            return { content: CAUSE_TEXT.buildToolsMissing, params: { names: isolate(list((params.names || []).map(String))) } };
        case 'watchPaused':
            return { content: CAUSE_TEXT.watchPaused, params: { count: number(params.count) } };
        case 'toolchainMissing':
            return {
                content: CAUSE_TEXT.toolchainMissing,
                params: { toolchain: isolate(toolchainLabel(translate, { runtimes, toolchains, runtime: params.runtime, toolchain: params.toolchain })) },
            };
        case 'notReachable':
        case 'unhealthy': {
            const key = params.code ? `${DETAIL_PREFIX[cause.id]}.${params.code}` : null;
            const values = helperParams(params.params);
            if (hasText(translate, key, values)) {
                return { content: key, params: values };
            }
            return { content: CAUSE_TEXT[cause.id], params: {} };
        }
        default:
            return { content: CAUSE_TEXT[cause.id] || CAUSE_TEXT.failed, params: {} };
    }
};

/** The words of the badge: the state and, while running, the health ("Running", "Unhealthy"). */
export const badgeWords = describe => {
    const state = HERO_STATE_TEXT[describe.state] || HERO_STATE_TEXT.stopped;
    const health = describe.state === 'running' && Object.prototype.hasOwnProperty.call(HEALTH_TEXT, describe.health) ? HEALTH_TEXT[describe.health] : null;
    return { state, health };
};

/**
 * What "Copy details" copies for a customer to pass on (section 5.2): the domain, the state, every
 * cause as its sentence and its id, and the time, as plain text.
 */
export const copyDetails = (describe, { translate, domain = '', runtimes = [], toolchains = null, now = new Date() } = {}) => {
    const words = badgeWords(describe);
    const unwrap = text => String(text).replace(/[\u2066-\u2069]/g, '');
    const state = [translate(words.state), words.health ? translate(words.health) : null].filter(Boolean).join(' · ');
    const lines = [domain, state];
    (describe.causes || []).forEach(cause => {
        const sentence = causeSentence(cause, { translate, runtimes, toolchains });
        lines.push(`${unwrap(translate(sentence.content, sentence.params))} (${cause.id})`);
    });
    lines.push(now.toISOString());
    return lines.filter(line => line !== '').join('\n');
};
