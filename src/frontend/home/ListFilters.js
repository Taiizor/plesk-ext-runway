// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Icon, Input, SegmentedControl, Select, SelectOption, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { runtimeName } from '../lib/format';
import { SEARCH_DELAY_MS } from '../lib/intervals';
import CodeText from '../ui/CodeText';
import { icon } from '../ui/icons';
import { useUid } from '../ui/uid';
import { FILTER_TEXT } from './texts';

const BUCKETS = ['all', 'running', 'stopped', 'attention'];

/** A filter's label and its count as two elements (no number glued to a label, section 11.4). */
const Counted = ({ label, count }) => (
    <span className="rw-home-filter">
        <span>{label}</span>
        <span className="rw-home-filter__count">{number(count)}</span>
    </span>
);

Counted.propTypes = {
    label: PropTypes.node.isRequired,
    count: PropTypes.number.isRequired,
};

/**
 * The search field of the list: domain, runtime, toolchain, port and application root (lib/overview.js
 * matchesSearch()). What is typed shows at once and goes into the address a moment after the last key
 * (the address is written through the router, which a fast typist would otherwise overtake); a change
 * of the address from elsewhere ("Clear filters", Back) is taken over.
 */
export const SearchField = ({ value, onChange }) => {
    const translate = useTranslate();
    const [text, setText] = useState(value);
    const sent = useRef(value);
    const timer = useRef(null);
    useEffect(() => {
        if (value !== sent.current) {
            sent.current = value;
            clearTimeout(timer.current);
            setText(value);
        }
    }, [value]);
    useEffect(() => () => clearTimeout(timer.current), []);
    const type = next => {
        setText(next);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
            sent.current = next;
            onChange(next);
        }, SEARCH_DELAY_MS);
    };
    return (
        <div className="rw-home-search" data-rw-search="">
            <Input
                size="fill"
                type="search"
                dir="auto"
                value={text}
                placeholder={translate('Home.search.placeholder')}
                aria-label={translate('Home.search.placeholder')}
                onChange={event => type(event.target.value)}
                prefix={<Icon name={icon('search')} size="12" />}
            />
        </div>
    );
};

SearchField.propTypes = {
    value: PropTypes.string.isRequired,
    onChange: PropTypes.func.isRequired,
};

/**
 * The filters of the list (docs/UI-REDESIGN.md section 2.3): the counted buckets All, Running,
 * Stopped and Needs attention (the library's SegmentedControl, which collapses into a menu where
 * it does not fit), apart from them "Not set up" (domains, not part of "All") and, while there is
 * any, "Not applied yet"; the runtimes that occur with their counts; and the toolchain the
 * Toolchains page filtered by. Every change replaces the address (section 2.2) and goes back to
 * page 1.
 */
const ListFilters = ({ view, url, runtimes = [], onChange }) => {
    const translate = useTranslate();
    const runtimeId = useUid('home-runtime');
    const bucket = BUCKETS.indexOf(url.state) !== -1 ? url.state : null;
    const meta = key => (Array.isArray(runtimes) ? runtimes : []).filter(item => item && item.key === key)[0] || null;
    const nameOf = key => (meta(key) ? runtimeName(translate, meta(key)) : key);
    const showRuntimes = view.runtimes.length > 1 || Boolean(url.runtime);
    return (
        <div className="rw-home-filters" data-rw-filters="">
            <div className="rw-home-filters__buckets">
                <SegmentedControl
                    aria-label={translate('Overview.columnStatus')}
                    selected={bucket}
                    onChange={value => onChange({ state: value === 'all' ? null : value })}
                    buttons={BUCKETS.map(value => ({
                        value,
                        title: <Counted label={<Translate content={FILTER_TEXT[value]} />} count={view.counts[value]} />,
                        'data-rw-filter': value,
                    }))}
                />
            </div>
            {view.counts.notsetup > 0 || url.state === 'notsetup' ? (
                <Button
                    className="rw-target"
                    selected={url.state === 'notsetup'}
                    onClick={() => onChange({ state: url.state === 'notsetup' ? null : 'notsetup' })}
                    data-rw-filter="notsetup"
                >
                    <Counted label={<Translate content={FILTER_TEXT.notsetup} />} count={view.counts.notsetup} />
                </Button>
            ) : null}
            {view.pendingCount > 0 || url.pending ? (
                <Button className="rw-target" selected={Boolean(url.pending)} onClick={() => onChange({ pending: !url.pending })} data-rw-filter="pending">
                    <Counted label={<Translate content="Save.notApplied" />} count={view.pendingCount} />
                </Button>
            ) : null}
            {showRuntimes ? (
                <span className="rw-home-filters__field">
                    <span className="rw-home-filters__label" id={runtimeId}><Translate content="Overview.columnRuntime" /></span>
                    <Select
                        aria-labelledby={runtimeId}
                        value={url.runtime || ''}
                        onChange={value => onChange({ runtime: value || null })}
                        data-rw-filter="runtime"
                    >
                        <SelectOption value="" label={translate('Home.filter.all')}>{translate('Home.filter.all')}</SelectOption>
                        {view.runtimes.map(item => (
                            <SelectOption key={item.key} value={item.key} label={nameOf(item.key)}>
                                <Counted label={nameOf(item.key)} count={item.count} />
                            </SelectOption>
                        ))}
                    </Select>
                </span>
            ) : null}
            {url.toolchain ? (
                <span className="rw-home-filters__chip" data-rw-filter="toolchain">
                    <CodeText>{url.toolchain}</CodeText>
                    <Button ghost className="rw-target" onClick={() => onChange({ toolchain: null })} data-rw-action="clear-toolchain">
                        <Translate content="Ui.clearFilters" />
                    </Button>
                </span>
            ) : null}
        </div>
    );
};

ListFilters.propTypes = {
    view: PropTypes.shape({
        counts: PropTypes.object.isRequired,
        pendingCount: PropTypes.number.isRequired,
        runtimes: PropTypes.array.isRequired,
    }).isRequired,
    url: PropTypes.object.isRequired,
    runtimes: PropTypes.array,
    onChange: PropTypes.func.isRequired,
};

export default ListFilters;
