// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, FormFieldCheckbox, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { fieldRange } from '../../lib/cards';
import { milliseconds } from '../../lib/fmt';
import { hasText, isObject, isolate } from '../../lib/format';
import { useAnnounce } from '../../ui/announcer';
import CodeField from '../../ui/CodeField';
import DisabledReason from '../../ui/DisabledReason';
import NumberField from '../../ui/NumberField';
import StatusBadge from '../../ui/StatusBadge';
import { DETAIL_PREFIX } from '../texts';

const text = value => (value === null || value === undefined ? '' : String(value));

/** The helper's parameters of a check as isolated texts (a path, an HTTP status, an error). */
const isolated = params => {
    const out = {};
    Object.keys(isObject(params) ? params : {}).forEach(name => {
        out[name] = isolate(text(params[name]));
    });
    return out;
};

/**
 * The answer of "Test endpoint" (api/app/health-ping) as {healthy, key, params, latency}: the
 * sentence of the helper's code where the locale has one ("HTTP 200 from /healthz"), else the
 * state ("Healthy", "Unhealthy"); an error of the request as {healthy: false, message}.
 */
export const pingResult = (answer, translate) => {
    if (!isObject(answer)) {
        return null;
    }
    if (answer.error) {
        return { healthy: false, message: text(answer.error), latency: null };
    }
    const healthy = answer.healthy === true;
    const key = answer.code ? `${DETAIL_PREFIX.unhealthy}.${answer.code}` : null;
    const params = isolated(answer.params);
    const known = hasText(translate, key, params);
    return {
        healthy,
        key: known ? key : (healthy ? 'Domain.status.healthHealthy' : 'Domain.status.healthUnhealthy'),
        params: known ? params : {},
        latency: typeof answer.latency_ms === 'number' ? answer.latency_ms : null,
    };
};

/**
 * The drawer of "Health check" (card `health`, docs/UI-REDESIGN.md sections 3.3 and 5.6): the path
 * Runway asks to learn whether the application works, with "Test endpoint" (the typed path and
 * expected content are asked now; the result stands next to the button and is said once, and it
 * goes when the path or the content changes), the expected response content, and "Restart when
 * the health check keeps failing" with its interval and number of failed checks (their ranges from
 * api/context fieldLimits). Every change applies at once without a restart (level "live"). The long
 * explanations of the old form are the fields' description popovers, unchanged.
 */
const HealthForm = ({ values, ctx, readOnly = false }) => {
    const translate = useTranslate();
    const announce = useAnnounce();
    const [testing, setTesting] = useState(false);
    const [result, setResult] = useState(null);
    const asked = useRef(0);
    const path = text(values.healthPath).trim();
    const match = text(values.healthMatch);
    // A result belongs to the path and content it was asked for: a change takes it away, and an
    // answer still on its way is dropped (it would stand, and be said, next to values never tested).
    const tested = useRef('');
    const typed = useRef('');
    typed.current = `${path}\n${match}`;
    useEffect(() => {
        if (tested.current !== typed.current) {
            asked.current += 1;
            tested.current = '';
            setTesting(false);
            setResult(null);
        }
    }, [path, match]);
    useEffect(() => () => {
        asked.current += 1;
    }, []);

    const test = () => {
        if (testing || !path || !ctx.api) {
            return;
        }
        asked.current += 1;
        const mine = asked.current;
        tested.current = `${path}\n${match}`;
        setTesting(true);
        setResult(null);
        const said = shown => {
            if (asked.current !== mine || tested.current !== typed.current) {
                return;
            }
            setTesting(false);
            setResult(shown);
            if (shown && announce) {
                const words = shown.message || translate(shown.key, shown.params);
                announce(shown.latency === null ? words : `${words} ${translate('Card.health.latency', { time: milliseconds(shown.latency) })}`);
            }
        };
        ctx.api.post('app/health-ping', { site_id: ctx.siteId, health_path: path, health_match: match })
            .then(answer => said(pingResult(answer, translate)), error => said({ healthy: false, message: text(error && error.message), latency: null }));
    };

    const interval = fieldRange(ctx, 'healthWatchInterval');
    const failures = fieldRange(ctx, 'healthWatchFailures');
    const testReason = path ? null : <Translate content="Domain.form.healthNeedsPath" />;
    return (
        <div className="rw-stack" data-rw-form="health">
            <div className="rw-stack rw-stack--tight">
                <CodeField
                    name="healthPath"
                    disabled={readOnly}
                    placeholder="/healthz"
                    label={<Translate content="Domain.form.healthPath" />}
                    fullDescription={<Translate content="Domain.form.healthPathHint" />}
                />
                <div className="rw-cluster rw-health-test" data-rw-health-test="">
                    <DisabledReason reason={testReason} visible>
                        <Button className="rw-target" state={testing ? 'loading' : undefined} onClick={test} data-rw-action="test-health">
                            <Translate content="Domain.form.testEndpoint" />
                        </Button>
                    </DisabledReason>
                    {result && !testing ? (
                        <span className="rw-cluster rw-health-test__result" data-rw-health-result={result.healthy ? 'healthy' : 'unhealthy'}>
                            <StatusBadge intent={result.healthy ? 'success' : 'danger'}>
                                {result.message ? <bdi>{result.message}</bdi> : <Translate content={result.key} params={result.params} />}
                            </StatusBadge>
                            {result.latency !== null ? (
                                <span className="rw-secondary"><Translate content="Card.health.latency" params={{ time: milliseconds(result.latency) }} /></span>
                            ) : null}
                        </span>
                    ) : null}
                </div>
            </div>
            <CodeField
                name="healthMatch"
                disabled={readOnly}
                placeholder={'{"status":"ok"}'}
                label={<Translate content="Domain.form.healthMatch" />}
                fullDescription={(
                    <Translate
                        content="Domain.form.healthMatchHint"
                        params={{ json: isolate('{"status":"ok"}'), text: isolate('Healthy') }}
                    />
                )}
            />
            <FormFieldCheckbox
                name="healthWatch"
                disabled={readOnly}
                label={<Translate content="Domain.form.healthWatch" />}
                fullDescription={<Translate content="Domain.form.healthWatchHint" />}
            />
            {values.healthWatch ? (
                <div className="rw-stack rw-health-watch" data-rw-health-watch="">
                    <NumberField
                        name="healthWatchInterval"
                        disabled={readOnly}
                        min={interval.min}
                        max={interval.max}
                        label={<Translate content="Domain.form.healthWatchInterval" />}
                        fullDescription={<Translate content="Domain.form.healthWatchIntervalHint" />}
                    />
                    <NumberField
                        name="healthWatchFailures"
                        disabled={readOnly}
                        min={failures.min}
                        max={failures.max}
                        label={<Translate content="Domain.form.healthWatchFailures" />}
                        fullDescription={<Translate content="Domain.form.healthWatchFailuresHint" />}
                    />
                </div>
            ) : null}
        </div>
    );
};

HealthForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default HealthForm;
