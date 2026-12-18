// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Tooltip } from '@plesk/plesk-ext-sdk';
import { exactTime, isRelative, time, toDate } from '../lib/fmt';
import NotAvailable from './NotAvailable';

/** Relative times are refreshed this often. */
export const TICK_MS = 30000;

// One timer for every Time on the page, running only while a relative time is shown.
const listeners = new Set();
let timer = null;
const subscribe = listener => {
    listeners.add(listener);
    if (timer === null) {
        timer = setInterval(() => {
            const now = Date.now();
            listeners.forEach(notify => notify(now));
        }, TICK_MS);
    }
    return () => {
        listeners.delete(listener);
        if (!listeners.size && timer !== null) {
            clearInterval(timer);
            timer = null;
        }
    };
};

/** The current time, updated every TICK_MS while `active`. */
export const useNow = (active = true) => {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => (active ? subscribe(setNow) : undefined), [active]);
    return now;
};

/**
 * A moment (docs/UI-REDESIGN.md section 8.7): relative in the last seven days and for the future
 * ("12 minutes ago", "in 3 minutes"), else date and time, in the panel's language. The exact
 * date, time and zone are the accessible text (a relative time that changes is not read out
 * again) and a tooltip for the mouse; a timestamp is not a tab stop. `zoneLabel` says whose
 * clock it is ("Server time", "Your time"). `mode` "exact" shows the exact moment itself (with
 * seconds and the zone), once for everybody: for a detail view where two moments a few seconds
 * apart have to differ.
 */
const Time = ({ value = null, mode = 'auto', zoneLabel = null }) => {
    const date = toDate(value);
    const ticking = Boolean(date) && mode !== 'absolute' && mode !== 'exact' && (mode === 'relative' || isRelative(date));
    const now = useNow(ticking);
    if (!date) {
        return <NotAvailable />;
    }
    const exact = exactTime(date);
    return (
        <Tooltip title={exact}>
            <time className="rw-time" dateTime={date.toISOString()}>
                {mode === 'exact' ? exact : <span aria-hidden="true">{time(date, { mode, now })}</span>}
                {mode === 'exact' ? null : <span className="rw-visually-hidden">{exact}</span>}
                {zoneLabel ? <span className="rw-secondary rw-time__zone">{zoneLabel}</span> : null}
            </time>
        </Tooltip>
    );
};

Time.propTypes = {
    value: PropTypes.oneOfType([PropTypes.string, PropTypes.number, PropTypes.instanceOf(Date)]),
    mode: PropTypes.oneOf(['auto', 'relative', 'absolute', 'exact']),
    zoneLabel: PropTypes.node,
};

export default Time;
