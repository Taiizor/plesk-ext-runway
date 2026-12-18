// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, expect, test } from 'bun:test';
import * as fmt from '../../src/frontend/lib/fmt';
import { formatTime, parseTime } from '../../src/frontend/lib/format';

// lib/fmt.js (docs/UI-REDESIGN.md section 8.7). Intl writes no-break and narrow no-break spaces
// (and which one depends on the ICU data): the comparisons below read them as plain spaces.
const plain = text => (text === null ? null : text.replace(/[\u00a0\u202f]/g, ' '));
// Direction marks (U+200E, U+200F, U+061C) that Intl adds in Arabic and Hebrew.
const bare = text => plain(text).replace(/[\u200e\u200f\u061c]/g, '');
const LOCALES = ['en-US', 'tr-TR', 'fr-FR', 'de-DE', 'ar'];
const NOW = Date.parse('2026-12-09T17:25:00Z');
const original = { document: globalThis.document };

afterEach(() => {
    fmt.setLocale(null);
    globalThis.document = original.document;
});

test('a percentage takes the sign and its place from the locale, never appended by hand', () => {
    expect(fmt.percent(0.1, 'en-US')).toBe('0.1%');
    expect(fmt.percent(0.1, 'tr-TR')).toBe('%0,1');
    expect(plain(fmt.percent(0.1, 'fr-FR'))).toBe('0,1 %');
    expect(plain(fmt.percent(0.1, 'de-DE'))).toBe('0,1 %');
    expect(bare(fmt.percent(0.1, 'ar'))).toBe('0.1%');
    // One decimal below 10, none above; API values are percentages already (42.5 is 42.5 %).
    expect(fmt.percent(42.5, 'en-US')).toBe('43%');
    expect(fmt.percent(100, 'tr-TR')).toBe('%100');
    expect(fmt.percent(0, 'en-US')).toBe('0%');
});

test('digits are Latin in every locale, Arabic included', () => {
    const samples = locale => [
        fmt.percent(12.5, locale), fmt.number(1234567.5, {}, locale), fmt.bytes(5976883, locale), fmt.rate(19, locale),
        fmt.duration(130, locale), fmt.dateTime('2026-12-01T11:10:00Z', { locale }), fmt.exactTime('2026-12-09T17:25:00Z', { locale }),
        fmt.relativeTime(NOW - 12 * 60000, { now: NOW, locale }),
    ];
    [...LOCALES, 'he-IL', 'th-TH', 'ja-JP'].forEach(locale => {
        samples(locale).forEach(text => {
            expect([locale, text, /[0-9]/.test(text)]).toEqual([locale, text, true]);
            // Arabic-Indic, extended Arabic-Indic and Thai digits.
            expect([locale, text, /[\u0660-\u0669\u06f0-\u06f9\u0e50-\u0e59]/.test(text)]).toEqual([locale, text, false]);
        });
    });
    expect(fmt.number(1234567.5, {}, 'en-US')).toBe('1,234,567.5');
    expect(fmt.number(1234567.5, {}, 'de-DE')).toBe('1.234.567,5');
    expect(fmt.number(1234567.5, {}, 'ar')).toBe('1,234,567.5');
});

test('sizes use binary units with fixed labels: one decimal below 10, none above', () => {
    expect(fmt.bytes(5976883, 'en-US')).toBe('5.7 MiB');
    expect(fmt.bytes(802816, 'en-US')).toBe('784 KiB');
    expect(fmt.bytes(1048576, 'en-US')).toBe('1.0 MiB');
    expect(fmt.bytes(3865470566, 'en-US')).toBe('3.6 GiB');
    expect(fmt.bytes(19, 'en-US')).toBe('19 B');
    expect(fmt.bytes(0, 'en-US')).toBe('0 B');
    expect(fmt.bytes(0.5, 'en-US')).toBe('0.5 B');
    // The number follows the locale, the unit label does not.
    expect(fmt.bytes(5976883, 'tr-TR')).toBe('5,7 MiB');
    expect(fmt.bytes(5976883, 'de-DE')).toBe('5,7 MiB');
    expect(fmt.bytes(5976883, 'ar')).toBe('5.7 MiB');
    expect(fmt.bytes(1024 ** 5 * 3, 'en-US')).toBe('3,072 TiB');
    expect(fmt.rate(19, 'en-US')).toBe('19 B/s');
    expect(fmt.rate(1536, 'fr-FR')).toBe('1,5 KiB/s');
});

test('a duration has at most two units, in the unit names of the locale', () => {
    expect(fmt.duration(0.42, 'en-US')).toBe('0.4 sec');
    expect(fmt.duration(1.4, 'en-US')).toBe('1.4 sec');
    expect(fmt.duration(42, 'en-US')).toBe('42 sec');
    expect(fmt.duration(130, 'en-US')).toBe('2 min 10 sec');
    expect(fmt.duration(3 * 3600 + 5 * 60 + 9, 'en-US')).toBe('3 hr 5 min');
    // The second unit is the next smaller one or none.
    expect(fmt.duration(7200, 'en-US')).toBe('2 hr');
    expect(fmt.duration(3600 + 5, 'en-US')).toBe('1 hr');
    expect(fmt.duration(90000, 'en-US')).toBe('1 day 1 hr');
    expect(fmt.duration(0, 'en-US')).toBe('0 sec');
    expect(plain(fmt.duration(130, 'tr-TR'))).toBe('2 dk. 10 sn.');
    expect(plain(fmt.duration(130, 'de-DE'))).toBe('2 Min. 10 Sek.');
    expect(plain(fmt.duration(1.4, 'fr-FR'))).toBe('1,4 s');
});

test('a moment is relative in the last seven days and for the future, else date and time without seconds', () => {
    const ago = minutes => NOW - minutes * 60000;
    expect(fmt.relativeTime(ago(12), { now: NOW, locale: 'en-US' })).toBe('12 minutes ago');
    expect(fmt.relativeTime(NOW + 3 * 60000, { now: NOW, locale: 'en-US' })).toBe('in 3 minutes');
    expect(fmt.relativeTime(NOW - 5000, { now: NOW, locale: 'en-US' })).toBe('now');
    expect(fmt.relativeTime(ago(59.7), { now: NOW, locale: 'en-US' })).toBe('1 hour ago');
    expect(fmt.relativeTime(ago(26 * 60), { now: NOW, locale: 'en-US' })).toBe('yesterday');
    expect(fmt.relativeTime(ago(3 * 24 * 60), { now: NOW, locale: 'en-US' })).toBe('3 days ago');
    expect(fmt.relativeTime(ago(12), { now: NOW, locale: 'tr-TR' })).toBe('12 dakika önce');
    expect(fmt.relativeTime(ago(12), { now: NOW, locale: 'fr-FR' })).toBe('il y a 12 minutes');
    expect(fmt.relativeTime(ago(12), { now: NOW, locale: 'de-DE' })).toBe('vor 12 Minuten');
    expect(fmt.relativeTime(ago(12), { now: NOW, locale: 'ar' })).toBe('قبل 12 دقيقة');

    // The automatic mode: relative inside the window, absolute outside of it.
    expect(fmt.isRelative(ago(6 * 24 * 60), NOW)).toBe(true);
    expect(fmt.isRelative(ago(8 * 24 * 60), NOW)).toBe(false);
    expect(fmt.isRelative(NOW + 40 * 86400000, NOW)).toBe(true);
    expect(fmt.time(ago(12), { now: NOW, locale: 'en-US' })).toBe('12 minutes ago');
    const old = '2026-12-01T11:10:09Z';
    expect(fmt.time(old, { now: NOW, locale: 'en-US' })).toBe(fmt.dateTime(old, { locale: 'en-US' }));
    expect(fmt.time(old, { mode: 'relative', now: NOW, locale: 'en-US' })).toBe('8 days ago');
    expect(fmt.time(ago(12), { mode: 'absolute', now: NOW, locale: 'en-US' })).toBe(fmt.dateTime(ago(12) / 1000, { locale: 'en-US' }));
});

test('dates follow the locale; the exact time has seconds and the time zone', () => {
    // The hour depends on the zone of the machine that runs the test: compare the parts that do not.
    expect(plain(fmt.dateTime('2026-12-01T11:10:09Z', { locale: 'en-US' }))).toMatch(/^Dec 1, 2026, \d{1,2}:10 (AM|PM)$/);
    expect(plain(fmt.dateTime('2026-12-01T11:10:09Z', { locale: 'en-US', seconds: true }))).toMatch(/^Dec 1, 2026, \d{1,2}:10:09 (AM|PM)$/);
    expect(fmt.dateTime('2026-12-01T11:10:09Z', { locale: 'tr-TR' })).toMatch(/^1 Ara 2026 \d{2}:10$/);
    expect(fmt.dateTime('2026-12-01T11:10:09Z', { locale: 'de-DE' })).toMatch(/^01\.12\.2026, \d{2}:10$/);
    expect(fmt.dateTime('2026-12-01T11:10:09Z', { locale: 'fr-FR' })).toMatch(/^1 déc\. 2026,? \d{2}:10$/);
    expect(plain(fmt.exactTime('2026-12-09T17:25:00Z', { locale: 'en-US', timeZone: 'Europe/Istanbul' }))).toBe('Dec 9, 2026, 8:25:00 PM GMT+3');
    expect(fmt.exactTime('2026-12-09T17:25:00Z', { locale: 'tr-TR', timeZone: 'Europe/Istanbul' })).toBe('9 Ara 2026 20:25:00 GMT+3');
    expect(fmt.exactTime('2026-12-09T17:25:00Z', { locale: 'de-DE', timeZone: 'UTC' })).toBe('9. Dez. 2026, 17:25:00 UTC');
});

test('times of the helper and of systemd, epoch seconds and Date objects are all moments', () => {
    expect(fmt.toDate('2026-11-11T14:27:27+00:00').toISOString()).toBe('2026-11-11T14:27:27.000Z');
    expect(fmt.toDate('Wed 2026-11-11 14:27:27 UTC').toISOString()).toBe('2026-11-11T14:27:27.000Z');
    expect(fmt.toDate(1796826000).toISOString()).toBe(new Date(1796826000000).toISOString());
    expect(fmt.toDate(1796826000000).toISOString()).toBe(new Date(1796826000000).toISOString());
    const date = new Date(NOW);
    expect(fmt.toDate(date)).toBe(date);
    expect(fmt.toDate(new Date(NaN))).toBeNull();
    // lib/format.js keeps exporting the parser for the screens that exist today.
    expect(parseTime('Wed 2026-11-11 14:27:27 UTC').toISOString()).toBe('2026-11-11T14:27:27.000Z');
});

test('an unknown value is null for every formatter, never "NaN", "Invalid Date" or a zero', () => {
    const missing = [null, undefined, '', 'soon', NaN, Infinity];
    missing.forEach(value => {
        expect([value, fmt.number(value), fmt.percent(value), fmt.bytes(value), fmt.rate(value), fmt.duration(value)]).toEqual([value, null, null, null, null, null]);
    });
    [null, undefined, '', 'not a time', NaN].forEach(value => {
        expect([value, fmt.dateTime(value), fmt.exactTime(value), fmt.relativeTime(value), fmt.time(value), fmt.toDate(value)]).toEqual([value, null, null, null, null, null]);
        expect(fmt.isRelative(value)).toBe(false);
    });
    // A negative size or duration is not a measurement.
    expect(fmt.bytes(-1)).toBeNull();
    expect(fmt.duration(-1)).toBeNull();
    expect(fmt.UNKNOWN).toBe('\u2013');
});

test('a list of names is one text in the grammar of the locale', () => {
    const names = ['a.example', 'b.example', 'c.example'];
    expect(fmt.list(names, { locale: 'en-US' })).toBe('a.example, b.example, and c.example');
    expect(fmt.list(names, { locale: 'tr-TR' })).toBe('a.example, b.example ve c.example');
    expect(fmt.list(names, { locale: 'de-DE' })).toBe('a.example, b.example und c.example');
    expect(fmt.list(['a.example', null, '', 'b.example'], { locale: 'en-US' })).toBe('a.example and b.example');
    expect(fmt.list(['a.example'], { locale: 'en-US' })).toBe('a.example');
    expect(fmt.list([], { locale: 'en-US' })).toBe('');
    expect(fmt.list(null, { locale: 'en-US' })).toBe('');
});

test('the parts of a list: the names one by one between the words of the locale, the same text as list()', () => {
    const joined = parts => parts.map(part => part.value).join('');
    expect(fmt.listParts(['cmake', 'git'], { locale: 'en-US' })).toEqual([{ type: 'element', value: 'cmake' }, { type: 'literal', value: ' and ' }, { type: 'element', value: 'git' }]);
    expect(fmt.listParts(['cmake', 'git'], { locale: 'tr-TR' }).map(part => part.type)).toEqual(['element', 'literal', 'element']);
    for (const locale of LOCALES) {
        const names = ['cmake', 'git', 'make'];
        expect([locale, joined(fmt.listParts(names, { locale }))]).toEqual([locale, fmt.list(names, { locale })]);
        expect([locale, fmt.listParts(names, { locale }).filter(part => part.type === 'element').map(part => part.value)]).toEqual([locale, names]);
    }
    expect(fmt.listParts([null, '', 'git'], { locale: 'en-US' })).toEqual([{ type: 'element', value: 'git' }]);
    expect(fmt.listParts(null)).toEqual([]);
});

test('the locale is the panel\'s: api/context first, then the language of the page, never the browser\'s', () => {
    globalThis.document = undefined;
    expect(fmt.getLocale()).toBe('en-US');
    globalThis.document = { documentElement: { lang: 'tr' } };
    expect(fmt.getLocale()).toBe('tr');
    expect(fmt.percent(0.1)).toBe('%0,1');
    fmt.setLocale('de-DE');
    expect(fmt.getLocale()).toBe('de-DE');
    expect(plain(fmt.percent(0.1))).toBe('0,1 %');
    // An unusable code falls back to the page, and an explicit locale always wins.
    fmt.setLocale('not a locale');
    expect(fmt.getLocale()).toBe('tr');
    expect(fmt.percent(0.1, 'en-US')).toBe('0.1%');
    fmt.setLocale('');
    globalThis.document = { documentElement: { lang: '' } };
    expect(fmt.getLocale()).toBe('en-US');
});

test('formatTime of the existing screens is the date and time in the panel\'s language, with seconds', () => {
    fmt.setLocale('tr-TR');
    expect(formatTime('2026-12-01T11:10:09Z')).toMatch(/^1 Ara 2026 \d{2}:10:09$/);
    fmt.setLocale('en-US');
    expect(plain(formatTime('Tue 2026-12-01 11:10:09 UTC'))).toMatch(/^Dec 1, 2026, \d{1,2}:10:09 (AM|PM)$/);
    // What is not a time stays what it was.
    expect(formatTime('n/a')).toBe('n/a');
    expect(formatTime('')).toBeNull();
    expect(formatTime(null)).toBeNull();
});
