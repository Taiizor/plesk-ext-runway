// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { clockTime, number, weekdayName } from '../../lib/fmt';
import { isolate } from '../../lib/format';
import { parseSchedule, runSummary } from '../../lib/schedules';
import CodeText from '../../ui/CodeText';
import { FREQUENCY_TEXT } from '../../ui/ScheduleBuilder';
import StatusBadge from '../../ui/StatusBadge';
import Time from '../../ui/Time';

// i18n-keys: Schedules.exitCode Schedules.timedOut Schedules.startFailed Schedules.skipped
// i18n-keys: Schedules.skip.disabled Schedules.skip.suspended Schedules.skip.stopped Schedules.skip.deployment

/** A label and its value (a fact, never one sentence). */
export const Fact = ({ label, children }) => (
    <span className="rw-fact">
        <span className="rw-fact__label">{typeof label === 'string' ? <Translate content={label} /> : label}</span>
        <span className="rw-fact__value">{children}</span>
    </span>
);

Fact.propTypes = {
    label: PropTypes.node.isRequired,
    children: PropTypes.node,
};

/**
 * The schedule of a task as cells, never as a sentence (docs/UI-REDESIGN.md section 8.7): the
 * frequency, then what it needs (the minutes of an interval, the minute of the hour, the weekday
 * and the time, named by Intl in the panel's language), "Server time" next to a time of day, and the
 * expression itself. An expression the builder cannot read is shown as it is ("Custom expression").
 */
export const ScheduleCells = ({ expression }) => {
    const parsed = parseSchedule(expression);
    const cells = [<span key="frequency" className="rw-schedule__frequency"><Translate content={FREQUENCY_TEXT[parsed.frequency]} /></span>];
    if (parsed.frequency === 'interval') {
        cells.push(<Fact key="minutes" label="Card.schedules.minutes">{number(parsed.minutes)}</Fact>);
    } else if (parsed.frequency === 'hourly') {
        cells.push(<Fact key="minute" label="Card.schedules.minute">{number(parsed.minute, { minimumIntegerDigits: 2, useGrouping: false })}</Fact>);
    } else if (parsed.frequency === 'weekly') {
        cells.push(<span key="day">{weekdayName(parsed.day)}</span>);
    }
    if (parsed.frequency === 'daily' || parsed.frequency === 'weekly') {
        cells.push(<span key="time"><bdi>{clockTime(parsed.hour, parsed.at)}</bdi></span>);
        cells.push(<span key="zone" className="rw-secondary"><Translate content="Ui.serverTime" /></span>);
    }
    cells.push(<CodeText key="expression">{parsed.expression}</CodeText>);
    return <span className="rw-ops-row__facts rw-schedule__cells" data-rw-schedule={parsed.frequency}>{cells}</span>;
};

ScheduleCells.propTypes = {
    expression: PropTypes.string,
};

/**
 * The last run of a task: when it started, its result (the old form's texts), why it was skipped,
 * who started it by hand; "Not run yet" before the first run.
 */
export const LastRun = ({ run }) => {
    const summary = runSummary(run);
    if (!summary) {
        return <Fact label="Schedules.lastRun"><Translate content="Schedules.notRun" /></Fact>;
    }
    const params = {};
    Object.keys(summary.params).forEach(name => {
        params[name] = /^\d+(\.\d+)?$/.test(summary.params[name]) ? number(Number(summary.params[name])) : summary.params[name];
    });
    return (
        <span className="rw-ops-row__facts" data-rw-last-run={summary.intent}>
            <Fact label="Schedules.lastRun"><Time value={run.started_at} /></Fact>
            <StatusBadge intent={summary.intent}><Translate content={`Schedules.${summary.key}`} params={params} /></StatusBadge>
            {summary.reason ? <span><Translate content={`Schedules.${summary.reason}`} /></span> : null}
            {summary.message ? <CodeText lang={null}>{summary.message}</CodeText> : null}
            {run.trigger === 'manual' && run.actor ? <span><Translate content="Schedules.manual" params={{ actor: isolate(String(run.actor)) }} /></span> : null}
        </span>
    );
};

LastRun.propTypes = {
    run: PropTypes.object,
};
