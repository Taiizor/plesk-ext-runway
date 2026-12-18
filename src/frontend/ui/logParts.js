// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Input, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { newLineCount, stepMatch } from '../lib/logs';
import DisabledReason from './DisabledReason';
import { icon } from './icons';

/**
 * The parts of ui/LogViewer.js that have a life of their own (docs/UI-REDESIGN.md sections 6.2 and
 * 9.4): the pause of a live log, the search with its next and previous match, the highlighted
 * text, and the full screen.
 */

/** A reader this close to the end (px) counts as being at the end. */
const END_SLACK = 4;

/** The element that scrolls: the library's ConsoleOutput, the one `pre` inside the viewer. */
export const outputOf = root => (root && typeof root.querySelector === 'function' ? root.querySelector('pre') : null);

const atEnd = element => element.scrollTop + element.clientHeight >= element.scrollHeight - END_SLACK;

/**
 * The pause of a live log (section 6.2): scrolling away from the end freezes what is shown, and the
 * lines that arrive meanwhile are counted ("New lines: N"); back at the end, or with resume(), the
 * log follows again and its end comes into view. A log that is not live is never paused.
 * `resetKey` names the log that is shown (its source, process, length ...): another log ends the
 * pause at once, so that the text of the old one never stands for the new one, and the new one is
 * shown from its end. Returns {paused, shown, newLines, resume}: `shown` is the text to show.
 */
export const usePause = (root, live, text, resetKey = '') => {
    const key = String(resetKey === null || resetKey === undefined ? '' : resetKey);
    // {key, text}: the text that was shown when the reader scrolled away, and the log it belongs to.
    const [frozen, setFrozen] = useState(null);
    const held = frozen !== null && frozen.key === key ? frozen.text : null;
    const paused = Boolean(live) && held !== null;
    const latest = useRef({ key, text });
    latest.current = { key, text };
    const follow = useRef(false);
    const shownKey = useRef(key);
    // Not live any more, or another log: what was frozen goes (it never comes back with its log).
    useEffect(() => {
        if (frozen !== null && (!live || frozen.key !== key)) {
            setFrozen(null);
        }
    }, [live, key, frozen]);
    useEffect(() => {
        const output = outputOf(root.current);
        if (!output || !live) {
            return undefined;
        }
        const onScroll = () => {
            if (atEnd(output)) {
                setFrozen(null);
            } else {
                setFrozen(current => (current === null || current.key !== latest.current.key ? { ...latest.current } : current));
            }
        };
        output.addEventListener('scroll', onScroll);
        return () => output.removeEventListener('scroll', onScroll);
    }, [root, live]);
    // After resume(), and when another log is shown: the end of what is shown comes into view (for
    // another log, once its text is there).
    useLayoutEffect(() => {
        if (shownKey.current !== key) {
            shownKey.current = key;
            follow.current = true;
        }
        if (!follow.current) {
            return;
        }
        const output = outputOf(root.current);
        if (output) {
            output.scrollTop = output.scrollHeight;
        }
        if (text !== '') {
            follow.current = false;
        }
    });
    const resume = useCallback(() => {
        follow.current = true;
        setFrozen(null);
    }, []);
    const newLines = useMemo(() => (paused ? newLineCount(held, text) : 0), [paused, held, text]);
    return { paused, shown: paused ? held : text, newLines, resume };
};

/** Brings the current match of a search into view inside the output (not the whole drawer). */
export const showMatch = root => {
    const output = outputOf(root);
    const mark = output ? output.querySelector('[data-rw-match="current"]') : null;
    if (!mark) {
        return;
    }
    const top = mark.offsetTop;
    if (top < output.scrollTop || top > output.scrollTop + output.clientHeight - mark.offsetHeight) {
        output.scrollTop = Math.max(0, top - Math.round(output.clientHeight / 3));
    }
};

/**
 * The log as text with its matches marked (`mark`; the current one is marked as such): lines
 * without a match stay one text, so that a long log is a few nodes, not thousands.
 */
export const highlighted = (value, matches, current) => {
    if (!matches.length) {
        return value;
    }
    const byLine = {};
    matches.forEach((match, index) => {
        (byLine[match.line] = byLine[match.line] || []).push({ ...match, index });
    });
    const parts = [];
    let plain = '';
    value.split('\n').forEach((line, lineIndex) => {
        if (lineIndex > 0) {
            plain += '\n';
        }
        const found = byLine[lineIndex];
        if (!found) {
            plain += line;
            return;
        }
        let at = 0;
        found.forEach(match => {
            plain += line.slice(at, match.start);
            parts.push(plain);
            plain = '';
            const isCurrent = match.index === current;
            parts.push(
                <mark key={`m${match.index}`} className={isCurrent ? 'rw-log__match rw-log__match--current' : 'rw-log__match'} data-rw-match={isCurrent ? 'current' : ''}>
                    {line.slice(match.start, match.end)}
                </mark>,
            );
            at = match.end;
        });
        plain += line.slice(at);
    });
    parts.push(plain);
    return parts;
};

/**
 * "Search the log" with the previous and the next match (section 6.2): the matches are marked in
 * the log, Enter goes to the next one and Shift+Enter to the previous one, and the count says
 * where the reader is ("2 of 7", or "Matches: 7" before the first step; "No match"); the viewer
 * says each step through the page's live region. Esc in a field with a search clears the search
 * and goes no further: the drawer around the log closes on the next Esc only (the library's
 * Overlay closes on the key's release unless it was handled).
 */
export const LogSearch = ({ id, query, onQuery, count, current, onStep }) => {
    const translate = useTranslate();
    const cleared = useRef(false);
    const active = String(query || '').trim() !== '';
    const none = active && count === 0 ? <Translate content="Task.logs.noMatch" /> : null;
    let status = null;
    if (none) {
        status = none;
    } else if (active && current >= 0) {
        status = <Translate content="Task.logs.matchOf" params={{ current: number(current + 1), total: number(count) }} />;
    } else if (active) {
        status = <Translate content="Task.logs.matchCount" params={{ count: number(count) }} />;
    }
    const step = direction => onStep(stepMatch(current, count, direction));
    return (
        <div className="rw-cluster rw-log__search" role="search" data-rw-log-search="">
            <label className="rw-visually-hidden" htmlFor={`${id}-search`}><Translate content="Task.logs.search" /></label>
            <Input
                id={`${id}-search`}
                className="rw-log__search-input"
                type="search"
                size="md"
                value={query || ''}
                placeholder={translate('Task.logs.search')}
                dir="auto"
                autoComplete="off"
                aria-describedby={`${id}-search-status`}
                onChange={event => onQuery(String(event.target.value))}
                onKeyDown={event => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        if (count) {
                            step(event.shiftKey ? -1 : 1);
                        }
                    } else if (event.key === 'Escape' && String(query || '') !== '') {
                        event.preventDefault();
                        event.stopPropagation();
                        cleared.current = true;
                        onQuery('');
                    }
                }}
                onKeyUp={event => {
                    if (event.key === 'Escape' && cleared.current) {
                        cleared.current = false;
                        event.preventDefault();
                        event.stopPropagation();
                    }
                }}
                data-rw-action="log-search"
            />
            {active ? (
                <DisabledReason reason={none}>
                    <Button ghost className="rw-target-icon" icon={icon('up')} aria-label={translate('Task.logs.prevMatch')} tooltip={translate('Task.logs.prevMatch')}
                        onClick={() => step(-1)} data-rw-action="previous-match" />
                </DisabledReason>
            ) : null}
            {active ? (
                <DisabledReason reason={none}>
                    <Button ghost className="rw-target-icon" icon={icon('down')} aria-label={translate('Task.logs.nextMatch')} tooltip={translate('Task.logs.nextMatch')}
                        onClick={() => step(1)} data-rw-action="next-match" />
                </DisabledReason>
            ) : null}
            <span className="rw-secondary rw-log__search-status" id={`${id}-search-status`} data-rw-search-status="">{status}</span>
        </div>
    );
};

LogSearch.propTypes = {
    id: PropTypes.string.isRequired,
    query: PropTypes.string,
    onQuery: PropTypes.func.isRequired,
    count: PropTypes.number.isRequired,
    current: PropTypes.number.isRequired,
    onStep: PropTypes.func.isRequired,
};

/**
 * The viewer in full screen (the browser's Fullscreen API on the viewer itself): {supported, on,
 * toggle}. Not offered where the browser has no such API; Esc leaves it, as the browser does.
 */
export const useFullScreen = root => {
    const [on, setOn] = useState(false);
    const supported = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled)
        && typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.requestFullscreen === 'function';
    useEffect(() => {
        if (!supported) {
            return undefined;
        }
        const change = () => setOn(Boolean(root.current) && document.fullscreenElement === root.current);
        document.addEventListener('fullscreenchange', change);
        return () => document.removeEventListener('fullscreenchange', change);
    }, [supported, root]);
    const toggle = () => {
        if (!supported || !root.current) {
            return;
        }
        if (document.fullscreenElement === root.current) {
            document.exitFullscreen().catch(() => null);
        } else {
            root.current.requestFullscreen().catch(() => null);
        }
    };
    return { supported, on, toggle };
};
