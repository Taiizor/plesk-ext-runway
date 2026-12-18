// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Checkbox, ConsoleOutput, SegmentedControl, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { hasZonedTimes, searchMatches, toLocalTimes } from '../lib/logs';
import { useAnnounce } from './announcer';
import { CopyButton } from './CodeText';
import { icon } from './icons';
import { highlighted, LogSearch, showMatch, useFullScreen, usePause } from './logParts';
import StatusBadge from './StatusBadge';
import { useUid } from './uid';

/** Heights of the output: sm for a few lines (the hero), md for a drawer, lg for the logs view. */
export const LOG_HEIGHTS = ['sm', 'md', 'lg'];

/**
 * A log (docs/UI-REDESIGN.md sections 6.2, 9.4 and 11.3): the library's ConsoleOutput, which follows
 * the panel's theme and keeps the end in view while new lines arrive. Above it: "Wrap lines" (`wrap`,
 * or controlled with `onWrapChange`), "Copy" for the text shown, and "Download" when `onDownload` is
 * given. The output is English technical text, left to right and not for translation; it is a
 * focusable region named `label` (default "Logs"), so that the keyboard can scroll it.
 *
 * - `live`: the log still grows (the cursor at its end). Scrolling away from the end pauses it: what
 *   is shown stays, "Paused" says so, and "New lines: N" counts what arrived and brings the reader
 *   back to the end (the count is said once per pause through the live region).
 * - `search`: "Search the log" with the previous and next match; the matches are marked. Its text
 *   is `query` with `onQuery` when the caller keeps it (the address), else the viewer's own.
 * - `zones`: a log whose lines start with a time and its zone (the journal) can be read in "Server
 *   time" (as written) or "Your time" (the browser's zone).
 * - `fullScreen`: "Full screen" for the viewer, where the browser has the Fullscreen API.
 * - `toolbar`: the caller's controls (source, process, lines, live), above the viewer's own.
 * - `resetKey`: which log is shown (a source, a process, a length): when another one is shown, a
 *   pause ends and the new log is shown from its end (the text of the old one never stays).
 */
const LogViewer = ({
    text = '', live = false, wrap = true, onWrapChange = null, height = 'md', label = null, onDownload = null, empty = null,
    search = false, query = null, onQuery = null, zones = false, fullScreen = false, toolbar = null, resetKey = '',
}) => {
    const translate = useTranslate();
    const announce = useAnnounce();
    const id = useUid('log');
    const root = useRef(null);
    const [own, setOwn] = useState(Boolean(wrap));
    const wrapped = onWrapChange ? Boolean(wrap) : own;
    const setWrap = next => (onWrapChange ? onWrapChange(next) : setOwn(next));
    const content = typeof text === 'string' ? text : '';
    const pause = usePause(root, live, content, resetKey);
    const [zone, setZone] = useState('server');
    const zoned = zones && hasZonedTimes(pause.shown);
    const shown = zoned && zone === 'local' ? toLocalTimes(pause.shown) : pause.shown;
    const [ownQuery, setOwnQuery] = useState('');
    const searchText = onQuery ? String(query || '') : ownQuery;
    const setQuery = onQuery || setOwnQuery;
    const matches = useMemo(() => (search ? searchMatches(shown, searchText) : []), [search, shown, searchText]);
    const [current, setCurrent] = useState(-1);
    const full = useFullScreen(root);
    const has = shown !== '';

    // Another search starts before its first match; a match that left the log is no current one.
    useEffect(() => {
        setCurrent(-1);
    }, [searchText]);
    useEffect(() => {
        if (current >= matches.length) {
            setCurrent(matches.length ? matches.length - 1 : -1);
        }
    }, [current, matches.length]);
    const step = index => {
        setCurrent(index);
        // Where the reader is now ("2 of 7"), also for a screen reader: the page's one live region.
        if (announce && index >= 0) {
            announce(translate('Task.logs.matchOf', { current: number(index + 1), total: number(matches.length) }));
        }
        // The mark is there after the render.
        setTimeout(() => showMatch(root.current), 0);
    };
    // "New lines: N" is said once per pause, when the first new lines arrive.
    const told = useRef(false);
    useEffect(() => {
        if (!pause.paused) {
            told.current = false;
        } else if (pause.newLines > 0 && !told.current && announce) {
            told.current = true;
            announce(translate('Task.logs.newLines', { count: number(pause.newLines) }));
        }
    }, [pause.paused, pause.newLines]); // eslint-disable-line react-hooks/exhaustive-deps

    const classes = ['rw-log', `rw-log--${LOG_HEIGHTS.includes(height) ? height : 'md'}`, wrapped ? '' : 'rw-log--nowrap', full.on ? 'rw-log--full' : ''].filter(Boolean).join(' ');
    return (
        <div className={classes} ref={root} data-rw-log-viewer={pause.paused ? 'paused' : (live ? 'live' : 'static')}>
            <span id={`${id}-label`} className="rw-visually-hidden">{label || <Translate content="Domain.logs.title" />}</span>
            {toolbar ? <div className="rw-cluster rw-log__toolbar">{toolbar}</div> : null}
            <div className="rw-cluster rw-log__bar">
                {search ? (
                    <LogSearch id={id} query={searchText} onQuery={setQuery} count={matches.length} current={current} onStep={step} />
                ) : null}
                {zoned ? (
                    <SegmentedControl
                        aria-label={translate('Ui.time')}
                        selected={zone}
                        onChange={next => next && setZone(next)}
                        buttons={[
                            { value: 'server', title: <Translate content="Ui.serverTime" />, 'data-rw-zone': 'server' },
                            { value: 'local', title: <Translate content="Ui.yourTime" />, 'data-rw-zone': 'local' },
                        ]}
                    />
                ) : null}
                <Checkbox checked={wrapped} onChange={setWrap}>
                    <Translate content="Task.logs.wrap" />
                </Checkbox>
                {has ? <CopyButton text={shown} label={<Translate content="Ui.copy" />} /> : null}
                {onDownload ? (
                    <Button data-rw-action="download-log" className="rw-target" icon={icon('download')} onClick={onDownload}>
                        <Translate content="Domain.logs.download" />
                    </Button>
                ) : null}
                {fullScreen && full.supported ? (
                    <Button
                        data-rw-action="full-screen"
                        className="rw-target"
                        icon={icon(full.on ? 'exitFullScreen' : 'fullScreen')}
                        aria-pressed={full.on ? 'true' : 'false'}
                        onClick={full.toggle}
                    >
                        <Translate content={full.on ? 'Task.logs.exitFullScreen' : 'Task.logs.fullScreen'} />
                    </Button>
                ) : null}
            </div>
            {pause.paused ? (
                <div className="rw-cluster rw-log__paused" data-rw-paused="">
                    <StatusBadge intent="info"><Translate content="Task.logs.paused" /></StatusBadge>
                    <Button className="rw-target" icon={icon('down')} onClick={pause.resume} data-rw-action="new-lines">
                        <Translate content="Task.logs.newLines" params={{ count: number(pause.newLines) }} />
                    </Button>
                </div>
            ) : null}
            <ConsoleOutput
                className="rw-log__output rw-focusable"
                wide
                autoscroll
                cursor={live && has && !pause.paused}
                tabIndex={0}
                role="region"
                aria-labelledby={`${id}-label`}
                dir={has ? 'ltr' : 'auto'}
                lang={has ? 'en' : undefined}
                translate={has ? 'no' : undefined}
                data-rw-log={has ? 'text' : 'empty'}
            >
                {has ? highlighted(shown, matches, current) : (empty || <Translate content="Common.logEmpty" />)}
            </ConsoleOutput>
        </div>
    );
};

LogViewer.propTypes = {
    text: PropTypes.string,
    live: PropTypes.bool,
    wrap: PropTypes.bool,
    onWrapChange: PropTypes.func,
    height: PropTypes.oneOf(LOG_HEIGHTS),
    label: PropTypes.node,
    onDownload: PropTypes.func,
    empty: PropTypes.node,
    search: PropTypes.bool,
    query: PropTypes.string,
    onQuery: PropTypes.func,
    zones: PropTypes.bool,
    fullScreen: PropTypes.bool,
    toolbar: PropTypes.node,
    resetKey: PropTypes.string,
};

export default LogViewer;
