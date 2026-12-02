// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';

const ERROR_RE = /\b(error|fatal|panic|exception|traceback|crit(?:ical)?)\b/i;
const WARN_RE = /\bwarn(?:ing)?\b/i;
const TIMESTAMP_RE = /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?|[A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})(\s+.*)$/;

const renderLogLines = text => {
    const lines = text.split('\n');
    return lines.map((line, index) => {
        const newline = index < lines.length - 1 ? '\n' : '';
        const color = ERROR_RE.test(line) ? '#ffa198' : (WARN_RE.test(line) ? '#e3b341' : undefined);
        const lineStyle = color ? { color } : undefined;
        const tsMatch = TIMESTAMP_RE.exec(line);
        if (tsMatch) {
            return (
                <span key={index} style={lineStyle}>
                    <span style={{ color: '#8b949e' }}>{tsMatch[1]}</span>
                    {`${tsMatch[2]}${newline}`}
                </span>
            );
        }
        return color
            ? <span key={index} style={lineStyle}>{`${line}${newline}`}</span>
            : `${line}${newline}`;
    });
};

const preStyle = {
    margin: 0,
    padding: '10px 12px',
    maxHeight: '420px',
    minHeight: '120px',
    overflow: 'auto',
    background: '#1f2328',
    color: '#e6edf3',
    borderRadius: '4px',
    fontFamily: 'Menlo, Consolas, "Liberation Mono", monospace',
    fontSize: '12px',
    lineHeight: 1.45,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
};

// Plesk's dark theme inverts the whole page (html[data-theme=dark] { filter: invert(0.9)
// hue-rotate(180deg) }), which would turn this dark log box light: invert it back.
const darkThemeFix = 'html[data-theme="dark"] pre.runway-log { filter: invert(1) hue-rotate(180deg); }';

/**
 * Log viewer (dark, monospace, also in Plesk's dark theme). Keeps the view scrolled to the
 * bottom when new output arrives, unless the user scrolled up to read older lines.
 */
const LogOutput = ({ text = '', empty = null }) => {
    const ref = useRef(null);
    const stick = useRef(true);
    const rendered = useMemo(() => (text ? renderLogLines(text) : null), [text]);
    useEffect(() => {
        const element = ref.current;
        if (element && stick.current) {
            element.scrollTop = element.scrollHeight;
        }
    }, [text]);
    const onScroll = () => {
        const element = ref.current;
        if (element) {
            stick.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
        }
    };
    return (
        <div>
            <style>{darkThemeFix}</style>
            <pre
                ref={ref}
                dir="ltr"
                className="runway-log"
                style={preStyle}
                onScroll={onScroll}
                tabIndex={0}
                role="region"
                aria-label="Application logs"
                data-testid="log-output"
            >
                {rendered || empty || <Translate content="Common.logEmpty" />}
            </pre>
        </div>
    );
};

LogOutput.propTypes = {
    text: PropTypes.string,
    empty: PropTypes.node,
};

export default LogOutput;
