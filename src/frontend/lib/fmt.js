// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Time and number formatting (docs/UI-REDESIGN.md section 8.7): one module that formats everything
 * with Intl in the panel's locale (api/context "locale"), never the browser's. Components do not
 * print raw API values and do not call toLocaleString() or toFixed() themselves (lint forbids
 * both outside this file).
 *
 * - The numbering system is pinned to Latin digits for every locale, Arabic included: versions,
 *   ports and paths are Latin anyway, and the result must not depend on the browser's ICU data.
 * - Every function tolerates a missing or invalid value and returns null for it; UNKNOWN is what a
 *   component shows then (with the accessible text "Not available").
 * - Texts never glue a number to a label: a count is a placeholder inside a translation.
 */

/** What stands in place of an unknown value: an en dash. */
export const UNKNOWN = '\u2013';

const DAY_MS = 86400000;
/** A moment of the last seven days (or any future moment) is shown as a relative time. */
export const RELATIVE_WINDOW_MS = 7 * DAY_MS;

let panelLocale = null;

/** Sets the panel's locale (api/context "locale", for example "tr-TR"); null forgets it. */
export const setLocale = code => {
    panelLocale = typeof code === 'string' && code ? code : null;
};

const supported = code => {
    try {
        return Intl.NumberFormat.supportedLocalesOf([code]).length > 0;
    } catch (_e) {
        return false;
    }
};

/**
 * The locale to format in: the panel's (setLocale), else the language of the page (Plesk sets
 * <html lang>), else en-US. Never navigator.language: the browser's locale is not the panel's.
 */
export const getLocale = () => {
    const page = typeof document !== 'undefined' && document.documentElement ? document.documentElement.lang : '';
    const candidates = [panelLocale, page, 'en-US'];
    for (let i = 0; i < candidates.length; i++) {
        if (candidates[i] && supported(candidates[i])) {
            return candidates[i];
        }
    }
    return 'en-US';
};

/** BCP 47 tag with Latin digits: "ar" becomes "ar-u-nu-latn". */
const tag = locale => `${locale || getLocale()}-u-nu-latn`;

const isNumber = value => typeof value === 'number' && isFinite(value);

/**
 * Parses ISO 8601 times of the helper ("2026-11-11T14:27:27+00:00") and systemd timestamps
 * ("Wed 2026-11-11 14:27:27 UTC"). Returns a Date or null.
 */
export const parseTime = value => {
    if (!value || typeof value !== 'string') {
        return null;
    }
    let text = value.trim();
    const systemd = text.match(/^(?:[A-Za-z]{3} )?(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?: (UTC|GMT))?$/);
    if (systemd) {
        text = `${systemd[1]}T${systemd[2]}${systemd[3] ? 'Z' : ''}`;
    }
    const time = Date.parse(text);
    return isNaN(time) ? null : new Date(time);
};

/** A Date from a Date, a time string (parseTime) or epoch seconds (milliseconds above 1e11). */
export const toDate = value => {
    if (value instanceof Date) {
        return isNaN(value.getTime()) ? null : value;
    }
    if (isNumber(value)) {
        return new Date(Math.abs(value) > 1e11 ? value : value * 1000);
    }
    return parseTime(value);
};

/** A plain number: grouping and decimals of the locale, Latin digits. `options`: Intl.NumberFormat. */
export const number = (value, options = {}, locale = null) => {
    if (!isNumber(value)) {
        return null;
    }
    return new Intl.NumberFormat(tag(locale), options).format(value);
};

/**
 * A percentage from a value of 0 to 100 (API values are percentages already). The sign and its
 * place are the locale's: en-US "0.1%", tr-TR "%0,1", fr-FR "0,1 %".
 */
export const percent = (value, locale = null) => {
    if (!isNumber(value)) {
        return null;
    }
    return new Intl.NumberFormat(tag(locale), { style: 'percent', maximumFractionDigits: Math.abs(value) < 10 ? 1 : 0 }).format(value / 100);
};

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

/** Binary units with fixed unit labels; one decimal below 10, none above: "5.7 MiB", "784 KiB". */
export const bytes = (value, locale = null) => {
    if (!isNumber(value) || value < 0) {
        return null;
    }
    let size = value;
    let unit = 0;
    while (size >= 1024 && unit < BYTE_UNITS.length - 1) {
        size /= 1024;
        unit += 1;
    }
    const digits = size < 10 && (unit > 0 || !Number.isInteger(size)) ? 1 : 0;
    const text = new Intl.NumberFormat(tag(locale), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(size);
    return `${text} ${BYTE_UNITS[unit]}`;
};

/** A rate in bytes per second, with the number rules of bytes(): "19 B/s". */
export const rate = (value, locale = null) => {
    const text = bytes(value, locale);
    return text === null ? null : `${text}/s`;
};

const unitText = (value, unit, locale, digits = 0) => new Intl.NumberFormat(tag(locale), {
    style: 'unit', unit, unitDisplay: 'short', minimumFractionDigits: 0, maximumFractionDigits: digits,
}).format(value);

/** A duration in seconds with at most two units: "0.4 s", "1.4 s", "42 s", "2 min 10 s", "3 h 5 min". */
export const duration = (seconds, locale = null) => {
    if (!isNumber(seconds) || seconds < 0) {
        return null;
    }
    if (seconds < 10) {
        return unitText(Math.round(seconds * 10) / 10, 'second', locale, 1);
    }
    const total = Math.round(seconds);
    const steps = [['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]];
    const parts = [];
    let rest = total;
    for (let i = 0; i < steps.length && parts.length < 2; i++) {
        const [unit, size] = steps[i];
        const amount = Math.floor(rest / size);
        if (amount > 0 || (unit === 'second' && !parts.length)) {
            parts.push(unitText(amount, unit, locale));
            rest -= amount * size;
        } else if (parts.length) {
            // The second unit is the next smaller one, or none: "2 h", not "2 h 5 s".
            break;
        }
    }
    return parts.join(' ');
};

/** The ranges of the metrics (api/app/metrics `range`) as an amount and a unit. */
const RANGE_UNITS = { '1h': [1, 'hour'], '24h': [24, 'hour'], '7d': [7, 'day'] };

/** A range of the metrics in the narrow unit form of the locale: en-US "1h", "24h", "7d"; null for another value. */
export const rangeLabel = (range, locale = null) => {
    const unit = RANGE_UNITS[range];
    if (!unit) {
        return null;
    }
    return new Intl.NumberFormat(tag(locale), { style: 'unit', unit: unit[1], unitDisplay: 'narrow' }).format(unit[0]);
};

/**
 * A moment of a chart (ui/ChartCard.js) for its range, in the browser's time zone like every
 * time of the metrics: on the time axis (`detail` false) the time of day for 1h and 24h, the
 * day for 7d ("Dec 9"); at the cursor and in the table (`detail` true) the time of day for 1h,
 * the weekday and the time for 24h ("Tue 2:05 PM"), the day and the time for 7d. Null for an
 * invalid moment.
 */
export const chartTime = (value, { range = '1h', detail = false, locale = null } = {}) => {
    const date = toDate(value);
    if (!date) {
        return null;
    }
    const clock = { hour: 'numeric', minute: '2-digit' };
    let options = clock;
    if (range === '7d') {
        options = detail ? { month: 'short', day: 'numeric', ...clock } : { month: 'short', day: 'numeric' };
    } else if (range === '24h' && detail) {
        options = { weekday: 'short', ...clock };
    }
    return new Intl.DateTimeFormat(tag(locale), options).format(date);
};

/** The weekdays of a schedule as systemd writes them, Monday first. */
const WEEKDAY_KEYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * The name of a weekday of a schedule ("Mon" ... "Sun") in its standalone form: en-US "Monday",
 * de-DE "Montag"; null for another value. A date that falls on the day, read in UTC.
 */
export const weekdayName = (day, locale = null) => {
    const index = WEEKDAY_KEYS.indexOf(day);
    if (index === -1) {
        return null;
    }
    // 1 January 2024 was a Monday.
    return new Intl.DateTimeFormat(tag(locale), { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + index)));
};

/**
 * A time of day without a date or a zone (the time of a schedule, which is the server's): en-US
 * "3:30 AM", de-DE "03:30"; null for an hour or minute out of range.
 */
export const clockTime = (hour, minute, locale = null) => {
    if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
        return null;
    }
    return new Intl.DateTimeFormat(tag(locale), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1, hour, minute)));
};

/** A short time in milliseconds (a response time): "12 ms", "940 ms"; from one second on as duration(): "1.4 s". */
export const milliseconds = (value, locale = null) => {
    if (!isNumber(value) || value < 0) {
        return null;
    }
    return value < 1000 ? unitText(Math.round(value), 'millisecond', locale) : duration(value / 1000, locale);
};

/** Date and time without seconds: "Dec 1, 2026, 2:10 PM". `seconds` adds them. */
export const dateTime = (value, { seconds = false, locale = null } = {}) => {
    const date = toDate(value);
    if (!date) {
        return null;
    }
    return new Intl.DateTimeFormat(tag(locale), { dateStyle: 'medium', timeStyle: seconds ? 'medium' : 'short' }).format(date);
};

/** The exact moment with seconds and the time zone: "Dec 9, 2026, 8:25:00 PM GMT+3". */
export const exactTime = (value, { locale = null, timeZone } = {}) => {
    const date = toDate(value);
    if (!date) {
        return null;
    }
    return new Intl.DateTimeFormat(tag(locale), {
        year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short', timeZone,
    }).format(date);
};

/** A moment relative to now: "12 minutes ago", "in 3 minutes", "now". */
export const relativeTime = (value, { now = Date.now(), locale = null } = {}) => {
    const date = toDate(value);
    if (!date) {
        return null;
    }
    const diff = (date.getTime() - now) / 1000;
    const size = Math.abs(diff);
    const sign = diff < 0 ? -1 : 1;
    const format = new Intl.RelativeTimeFormat(tag(locale), { numeric: 'auto' });
    if (size < 45) {
        return format.format(0, 'second');
    }
    // Rounded per unit, so that 59.7 minutes are "1 hour ago" and not "60 minutes ago".
    const minutes = Math.max(1, Math.round(size / 60));
    if (minutes < 60) {
        return format.format(sign * minutes, 'minute');
    }
    const hours = Math.round(size / 3600);
    if (hours < 24) {
        return format.format(sign * hours, 'hour');
    }
    return format.format(sign * Math.round(size / 86400), 'day');
};

/** Whether a moment is shown relative in the automatic mode: the last seven days, or the future. */
export const isRelative = (value, now = Date.now()) => {
    const date = toDate(value);
    return Boolean(date) && now - date.getTime() < RELATIVE_WINDOW_MS;
};

/**
 * The visible text of a moment. `mode`: "auto" (relative in the last seven days and for the
 * future, else date and time), "relative" or "absolute".
 */
export const time = (value, { mode = 'auto', now = Date.now(), locale = null } = {}) => {
    const relative = mode === 'relative' || (mode === 'auto' && isRelative(value, now));
    return relative ? relativeTime(value, { now, locale }) : dateTime(value, { locale });
};

/** A list of names as one text ("a, b and c") for a placeholder; never joined by hand. */
export const list = (items, { type = 'conjunction', locale = null } = {}) => {
    const values = (Array.isArray(items) ? items : []).filter(item => item !== null && item !== undefined && item !== '').map(String);
    if (typeof Intl.ListFormat !== 'function') {
        return values.join(', ');
    }
    return new Intl.ListFormat(tag(locale), { style: 'long', type }).format(values);
};

/**
 * The parts of list() ([{type: 'element' | 'literal', value}]), for a list whose names are marked
 * up one by one (package names under lang="en" between the words of the language).
 */
export const listParts = (items, { type = 'conjunction', locale = null } = {}) => {
    const values = (Array.isArray(items) ? items : []).filter(item => item !== null && item !== undefined && item !== '').map(String);
    if (typeof Intl.ListFormat !== 'function' || typeof Intl.ListFormat.prototype.formatToParts !== 'function') {
        return values.flatMap((value, index) => (index ? [{ type: 'literal', value: ', ' }, { type: 'element', value }] : [{ type: 'element', value }]));
    }
    return new Intl.ListFormat(tag(locale), { style: 'long', type }).formatToParts(values).map(part => ({ type: part.type, value: part.value }));
};
