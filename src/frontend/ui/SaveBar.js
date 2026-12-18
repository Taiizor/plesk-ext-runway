// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Dropdown, Menu, MenuItem, Translate } from '@plesk/plesk-ext-sdk';
import { padEnd, scrollerOf } from './ActionBar';
import ApplyButton from './ApplyButton';
import { icon } from './icons';
import { useUid } from './uid';

/** How far below the quarter of the window the bar must shrink before it sticks again: no flicker at the edge. */
export const BAR_SLACK = 8;
/** A window lower than this never has a sticky bar (section 9.2). */
export const LOW_WINDOW = 480;

/**
 * Whether the save bar is the last element of the page instead of a sticky bar (docs/UI-REDESIGN.md
 * sections 6.3 and 9.2): in a window lower than 480 px, or when the bar would take more than a
 * quarter of the window (200 % zoom on a laptop: 640x360 CSS pixels). `flat`: whether it is static
 * now; it sticks again only once it is BAR_SLACK px under the quarter.
 */
export const barStatic = ({ viewport = 0, bar = 0, flat = false } = {}) => {
    if (!viewport) {
        return false;
    }
    if (viewport < LOW_WINDOW) {
        return true;
    }
    return bar > viewport / 4 - (flat ? BAR_SLACK : 0);
};

/**
 * The sticky save bar of the Advanced console and of the Server page's "Edit all policies on one page"
 * (docs/UI-REDESIGN.md sections 6.3, 6.6 and 9.4): what is unsaved ("Unsaved: Build and start
 * commands, Environment variables": `title`), the effect line of all changes (`effect`, an
 * EffectLine that describes the buttons), the save buttons of ApplyButton (`apply`: its props,
 * whose labels follow the effect as in a card drawer), "Review changes" and "Discard".
 *
 * - The bar never covers the focused field (WCAG 2.4.11): the scroll container gets the bar's height
 *   (the strip's, while the bar is static) as its scroll-padding at the end. In a window lower than 480 px, or where the bar would take more
 *   than a quarter of it, the bar is the last element of its container instead, and a one-line sticky
 *   strip ("Unsaved changes" and a button that brings the bar into view with the focus on its save
 *   button) takes its place (barStatic()).
 * - Below 560 px the buttons stack: the primary one at full width, the others in "More" (section 9.2).
 * - `onReview` and `onDiscard` may be null (nothing to review: the manual form before a change).
 */
const SaveBar = ({ title = null, effect = null, apply, onReview = null, onDiscard = null, busy = false, label = null }) => {
    const bar = useRef(null);
    const strip = useRef(null);
    const room = useRef({});
    const id = useUid('save-bar');
    const [flat, setFlat] = useState(false);
    const latest = useRef(flat);
    latest.current = flat;
    // Measured before the browser paints, after every render (a longer effect line, a wrapped button) and on a resize.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useLayoutEffect(() => {
        const node = bar.current;
        if (!node || typeof window === 'undefined') {
            return;
        }
        const next = barStatic({ viewport: window.innerHeight || 0, bar: node.getBoundingClientRect().height, flat: latest.current });
        if (next !== latest.current) {
            setFlat(next);
        }
    });
    useEffect(() => {
        if (typeof window === 'undefined') {
            return undefined;
        }
        const measure = () => {
            const node = bar.current;
            if (node) {
                setFlat(barStatic({ viewport: window.innerHeight || 0, bar: node.getBoundingClientRect().height, flat: latest.current }));
            }
        };
        window.addEventListener('resize', measure);
        const Observer = window.ResizeObserver;
        const observer = typeof Observer === 'function' ? new Observer(measure) : null;
        if (observer && bar.current) {
            observer.observe(bar.current);
        }
        return () => {
            window.removeEventListener('resize', measure);
            if (observer) {
                observer.disconnect();
            }
        };
    }, []);
    // The room of what sticks at the end of the page's scroll container: the bar, or the strip while the bar is static.
    useEffect(() => {
        const node = flat ? strip.current : bar.current;
        const scroller = scrollerOf(bar.current);
        if (!scroller) {
            return undefined;
        }
        // One room per bar (ui/ActionBar.js padEnd()): the action bar of a narrow window may stick at the same end.
        return padEnd(scroller, room.current, node ? node.getBoundingClientRect().height : 0);
    });
    const toBar = () => {
        const node = bar.current;
        if (!node) {
            return;
        }
        if (typeof node.scrollIntoView === 'function') {
            node.scrollIntoView({ block: 'end' });
        }
        const button = node.querySelector('[data-rw-action="save"], [data-rw-action="save-queue"]');
        if (button && typeof button.focus === 'function') {
            button.focus();
        }
    };
    const more = [];
    const closed = Boolean(apply.gate && apply.gate.open === false);
    if (apply.canDefer && apply.deferLabel && !apply.disabledReason && !busy && !closed) {
        more.push({ key: 'later', label: apply.deferLabel, action: 'save-later', onClick: () => apply.onSave(apply.deferMode || 'defer') });
    }
    if (onReview) {
        more.push({ key: 'review', label: <Translate content="Console.saveBar.review" />, action: 'review', onClick: onReview });
    }
    if (onDiscard) {
        more.push({ key: 'discard', label: <Translate content="Ui.discard" />, action: 'discard', onClick: onDiscard });
    }
    return [
        flat ? (
            <div key="strip" className="rw-save-strip" ref={strip} data-rw-save-strip="">
                <span className="rw-save-strip__text"><Translate content="Ui.unsaved" /></span>
                <Button className="rw-target" onClick={toBar} data-rw-action="to-save-bar"><Translate content="Console.saveBar.jump" /></Button>
            </div>
        ) : null,
        <section
            key="bar"
            ref={bar}
            className={flat ? 'rw-save-bar rw-save-bar--static' : 'rw-save-bar'}
            aria-labelledby={title ? `${id}-title` : undefined}
            aria-label={title ? undefined : label || undefined}
            aria-busy={busy ? 'true' : undefined}
            data-rw-save-bar={flat ? 'static' : 'sticky'}
        >
            {title ? <p className="rw-save-bar__title" id={`${id}-title`} data-rw-save-bar-title="">{title}</p> : null}
            {effect}
            <div className="rw-save-bar__buttons">
                <ApplyButton {...apply} busy={busy} />
                {onReview ? (
                    <Button className="rw-target rw-save-bar__wide" onClick={onReview} data-rw-action="review">
                        <Translate content="Console.saveBar.review" />
                    </Button>
                ) : null}
                {onDiscard ? (
                    <Button className="rw-target rw-save-bar__wide" disabled={busy} onClick={onDiscard} data-rw-action="discard">
                        <Translate content="Ui.discard" />
                    </Button>
                ) : null}
                {more.length ? (
                    <div className="rw-save-bar__more">
                        <Dropdown
                            menu={(
                                <Menu>
                                    {more.map(item => (
                                        <MenuItem key={item.key} onClick={item.onClick} data-rw-action={`more-${item.action}`}>{item.label}</MenuItem>
                                    ))}
                                </Menu>
                            )}
                        >
                            <Button className="rw-target rw-save-bar__more-button" icon={icon('more')} caret data-rw-action="save-bar-more"><Translate content="Ui.more" /></Button>
                        </Dropdown>
                    </div>
                ) : null}
            </div>
        </section>,
    ];
};

SaveBar.propTypes = {
    title: PropTypes.node,
    effect: PropTypes.node,
    apply: PropTypes.shape({
        label: PropTypes.node,
        mode: PropTypes.string,
        deferLabel: PropTypes.node,
        deferMode: PropTypes.string,
        canDefer: PropTypes.bool,
        gate: PropTypes.object,
        disabledReason: PropTypes.node,
        describedBy: PropTypes.string,
        onSave: PropTypes.func.isRequired,
        onRefused: PropTypes.func,
    }).isRequired,
    onReview: PropTypes.func,
    onDiscard: PropTypes.func,
    busy: PropTypes.bool,
    label: PropTypes.string,
};

export default SaveBar;
