// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { bytes, dateTime, duration, number } from '../../lib/fmt';
import { helperText, isObject, isolate } from '../../lib/format';
import { k } from '../../lib/keys';
import CodeText from '../../ui/CodeText';
import KeyValueList from '../../ui/KeyValueList';
import StatusBadge from '../../ui/StatusBadge';
import Time from '../../ui/Time';
import { technicalItems } from '../StatusHero';
import { VALUE_TEXT } from '../texts';

const HEALTH = {
    healthy: { intent: 'success', text: k('Domain.status.healthHealthy') },
    unhealthy: { intent: 'danger', text: k('Domain.status.healthUnhealthy') },
    unknown: { intent: 'inactive', text: k('Domain.status.healthUnknown') },
};
const JOB_INTENT = { succeeded: 'success', failed: 'danger', running: 'info', queued: 'info' };
const MIB = 1024 * 1024;
// From this size on, and when it is at least the application's own memory, the file cache of a web
// application gets the hint to let the web server serve big files (docs/DESIGN.md section 8).
const LARGE_CACHE = 256 * MIB;

/**
 * The systemd units of an application, for administrators: one per zero-downtime instance (with
 * its slot and whether it serves) or the application's own unit, then the units of the additional
 * processes: [{unit, slot, serving}] (`slot` null outside zero-downtime deployments).
 */
export const unitsOf = status => {
    const current = isObject(status) ? status : {};
    const service = isObject(current.service) ? current.service : {};
    const slots = isObject(current.slots) ? current.slots : {};
    const units = [];
    Object.keys(slots).forEach(slot => {
        if (isObject(slots[slot]) && typeof slots[slot].unit === 'string' && slots[slot].unit) {
            units.push({ unit: slots[slot].unit, slot, serving: slots[slot].live === true });
        }
    });
    if (!units.length && typeof service.unit === 'string' && service.unit) {
        units.push({ unit: service.unit, slot: null, serving: false });
    }
    (Array.isArray(current.processes) ? current.processes : []).forEach(item => {
        if (isObject(item) && typeof item.unit === 'string' && item.unit) {
            units.push({ unit: item.unit, slot: null, serving: false });
        }
    });
    return units;
};

/** Seconds between two moments of a job record, or null. */
export const jobSeconds = job => {
    const start = Date.parse(job && job.started_at);
    const end = Date.parse(job && job.finished_at);
    return Number.isFinite(start) && Number.isFinite(end) && end >= start ? Math.round((end - start) / 1000) : null;
};

/** The health check: its badge, its path and the last result in the panel's language ("Off" without a path). */
const healthValue = (translate, status) => {
    if (!status.health_path) {
        return <Translate content="State.off" />;
    }
    const health = HEALTH[status.health] || HEALTH.unknown;
    const detail = status.health_code
        ? helperText(translate, `Domain.status.healthDetail.${status.health_code}`, status.health_params, status.health_detail)
        : '';
    return (
        <span className="rw-stack rw-stack--tight">
            <span className="rw-cluster">
                <StatusBadge intent={health.intent}><Translate content={health.text} /></StatusBadge>
                <CodeText>{String(status.health_path)}</CodeText>
            </span>
            {detail ? <span className="rw-secondary">{detail}</span> : null}
        </span>
    );
};

/** The health watch: its rule, and what it did (failing checks, the last restart, a pause); "Off" while it is off. */
const watchValue = (translate, status) => {
    const watch = isObject(status.health_watch) ? status.health_watch : null;
    if (!watch) {
        return <Translate content="State.off" />;
    }
    const reason = watch.restart_code
        ? helperText(translate, `Domain.status.healthDetail.${watch.restart_code}`, watch.restart_params, watch.restart_detail)
        : (watch.restart_detail || '');
    return (
        <span className="rw-stack rw-stack--tight">
            <span><Translate content="Domain.status.healthWatchOn" params={{ interval: number(watch.interval), failures: number(watch.failures_limit) }} /></span>
            {watch.failures > 0 && !watch.paused ? (
                <StatusBadge intent="warning"><Translate content="Domain.status.healthWatchFailing" params={{ count: number(watch.failures), limit: number(watch.failures_limit) }} /></StatusBadge>
            ) : null}
            {watch.restarted_iso ? (
                <span className="rw-secondary">
                    <Translate content="Domain.status.healthWatchRestarted" params={{ time: isolate(dateTime(watch.restarted_iso)), reason: isolate(reason) }} />
                </span>
            ) : null}
            {watch.paused ? <StatusBadge intent="danger"><Translate content="Domain.status.healthWatchPaused" params={{ count: number(watch.restarts_last_hour) }} /></StatusBadge> : null}
        </span>
    );
};

/** The last deployment: its result, when it ended (relative), and how long it took. */
const deployValue = status => {
    const job = isObject(status.deploy) ? status.deploy : null;
    if (!job || !job.state || job.state === 'none') {
        return <Translate content="Task.progress.none" />;
    }
    const seconds = jobSeconds(job);
    const when = job.finished_at || job.started_at || job.queued_at || null;
    return (
        <span className="rw-cluster">
            {VALUE_TEXT.job[job.state] ? (
                <StatusBadge intent={JOB_INTENT[job.state]} progress={job.state === 'running' || job.state === 'queued'}>
                    <Translate content={VALUE_TEXT.job[job.state]} />
                </StatusBadge>
            ) : <CodeText>{String(job.state)}</CodeText>}
            {when ? <span className="rw-secondary"><Time value={when} /></span> : null}
            {seconds !== null && job.state !== 'running' && job.state !== 'queued' ? (
                <span className="rw-secondary"><bdi dir="ltr">{duration(seconds)}</bdi></span>
            ) : null}
        </span>
    );
};

/** Zero-downtime: on with the instance that serves (and since when), pending, or off. */
const zeroDowntimeValue = status => {
    if (!status.zero_downtime && !status.slot) {
        return <Translate content="State.off" />;
    }
    if (!status.zero_downtime) {
        return <Translate content="Domain.status.zeroDowntimeOffPending" params={{ slot: isolate(status.slot) }} />;
    }
    if (!status.slot) {
        return <Translate content="Domain.status.zeroDowntimePending" />;
    }
    return status.switched_at
        ? <Translate content="Domain.status.zeroDowntimeOn" params={{ slot: isolate(status.slot), time: isolate(dateTime(status.switched_at)) }} />
        : <Translate content="Domain.status.zeroDowntimeOnSlot" params={{ slot: isolate(status.slot) }} />;
};

/** The hero's facts that "Status" above already holds: its rows "Automatic restarts" and "Health check" (with the last result). */
const IN_STATUS = ['restarts', 'health'];

/**
 * The facts of the console's "Technical details" (section 6.2): those of the hero that "Status" does
 * not show already (the raw service state, the PID, the exact start, the endpoint, the listener's
 * detail, the job with its exact time and message; each fact once, so not the automatic restarts and
 * the health check's last result, which are rows of "Status"), the memory
 * of a running application with its file cache (and, when the cache of a web application is large,
 * the hint to let the web server serve big files), and, for administrators only, the PID and the
 * systemd units with the instance slots of zero-downtime deployments. A customer sees neither a
 * unit name nor a server path outside their home (section 10): an application on a Unix socket
 * "listens on" a Unix socket, without its path.
 */
export const consoleTechnicalItems = (translate, describe, status, data) => {
    // The PID is the administrators' (the processes table shows it to them only, section 6.2).
    const items = technicalItems(translate, describe, status, data)
        .filter(item => IN_STATUS.indexOf(item.key) === -1 && (describe.isAdmin || item.key !== 'pid'))
        .map(item => (item.key === 'endpoint' && !describe.isAdmin && !describe.worker && status.socket
            ? { ...item, value: <Translate content="Domain.status.endpointSocket" /> } : item));
    // The application's own memory, and the kernel's file cache charged to its service (from 1 MiB on).
    const service = isObject(status.service) ? status.service : {};
    const used = typeof service.memory_used_bytes === 'number' ? service.memory_used_bytes : null;
    const cache = typeof service.memory_cache_bytes === 'number' ? service.memory_cache_bytes : 0;
    if (used !== null && describe.state === 'running') {
        const large = !describe.worker && cache >= LARGE_CACHE && cache >= used;
        const documentRoot = isObject(data.domain) && data.domain.documentRoot ? String(data.domain.documentRoot) : 'httpdocs';
        items.push({
            key: 'memory',
            label: <Translate content="Domain.status.memory" />,
            value: (
                <span className="rw-stack rw-stack--tight">
                    <span>
                        <bdi dir="ltr">{bytes(used)}</bdi>
                        {cache >= MIB ? <span className="rw-secondary">{' '}<Translate content="Domain.status.memoryCache" params={{ size: isolate(bytes(cache)) }} /></span> : null}
                    </span>
                    {large ? (
                        <span className="rw-secondary" data-rw-cache-hint="">
                            <Translate content="Domain.status.memoryCacheHint" params={{ path: isolate(documentRoot) }} />
                        </span>
                    ) : null}
                </span>
            ),
        });
    }
    if (!describe.isAdmin) {
        return items;
    }
    const units = unitsOf(status);
    if (units.length) {
        items.push({
            key: 'units',
            label: <Translate content="Console.details.units" />,
            value: (
                <span className="rw-stack rw-stack--tight">
                    {units.map(entry => (
                        <span key={entry.unit} className="rw-cluster" data-rw-unit={entry.unit}>
                            <CodeText>{entry.unit}</CodeText>
                            {entry.slot !== null ? (
                                <span className="rw-secondary">
                                    {entry.slot ? <Translate content="Domain.status.slotName" params={{ slot: isolate(entry.slot) }} /> : <Translate content="Domain.status.slotClassic" />}
                                </span>
                            ) : null}
                            {entry.serving ? <StatusBadge intent="info"><Translate content="Console.processes.serving" /></StatusBadge> : null}
                        </span>
                    ))}
                </span>
            ),
        });
    }
    return items;
};

/**
 * "Status" of the console's Overview tab (docs/UI-REDESIGN.md section 6.2): the health check with
 * its last result, the health watch, the last deployment (result, time, duration), the automatic
 * restarts, zero-downtime and the trigger files, as label and value in two columns (the library's
 * Section and SectionItem through ui/KeyValueList.js), and "Technical details" folded below. A
 * background worker has no health check, watch or zero-downtime. Times are relative, with the
 * exact time as hidden text (ui/Time.js); the exact ones are in "Technical details".
 */
const StatusSummary = ({ describe, status, data, detailsOpen = false, onDetails = null }) => {
    const translate = useTranslate();
    const current = isObject(status) ? status : (isObject(data.status) ? data.status : {});
    const service = isObject(current.service) ? current.service : {};
    const watcher = isObject(current.watcher) ? current.watcher : {};
    const web = !describe.worker;
    let triggers = null;
    if (watcher.active_state) {
        triggers = <Translate content={watcher.active_state === 'active' ? 'Domain.status.triggersOn' : 'Domain.status.triggersOff'} />;
    }
    const items = [
        web ? { key: 'health', label: <Translate content="Domain.status.health" />, value: healthValue(translate, current) } : null,
        web ? { key: 'watch', label: <Translate content="Domain.status.healthWatch" />, value: watchValue(translate, current) } : null,
        { key: 'deploy', label: <Translate content="App.hero.lastDeploy" />, value: deployValue(current) },
        { key: 'restarts', label: <Translate content="Domain.status.restarts" />, value: <bdi dir="ltr">{number(service.restarts || 0)}</bdi> },
        web ? { key: 'zeroDowntime', label: <Translate content="Domain.status.zeroDowntime" />, value: zeroDowntimeValue(current) } : null,
        triggers ? { key: 'triggers', label: <Translate content="Domain.status.triggers" />, value: triggers } : null,
    ].filter(Boolean);
    return (
        <div className="rw-card rw-console__card rw-stack" data-rw-status-summary="">
            <KeyValueList title={<Translate content="Domain.status.title" />} items={items} />
            <details className="rw-details" open={detailsOpen} onToggle={event => onDetails && onDetails(Boolean(event.currentTarget.open))} data-rw-details="">
                <summary data-rw-action="technical-details"><Translate content="Ui.technicalDetails" /></summary>
                <div className="rw-details__body">
                    <KeyValueList items={consoleTechnicalItems(translate, describe, current, data)} />
                </div>
            </details>
        </div>
    );
};

StatusSummary.propTypes = {
    describe: PropTypes.object.isRequired,
    status: PropTypes.object,
    data: PropTypes.object.isRequired,
    detailsOpen: PropTypes.bool,
    onDetails: PropTypes.func,
};

export default StatusSummary;
