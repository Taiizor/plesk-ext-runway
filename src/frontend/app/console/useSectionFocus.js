// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect, useRef, useState } from 'react';
import { resolveSection, sectionById } from '../../lib/consoleForm';
import { focusWhenSettled } from '../../ui/focus';
import { fieldTarget } from './settingsParts';

/** Where a section of the address puts the focus: the heading of its card's part where the section has several cards. */
const placeOf = place => {
    const holder = sectionById(place.section);
    return { section: place.section, kind: place.card && holder && holder.cards.length > 1 ? 'part' : 'heading', target: place.card };
};

/**
 * The open section of the console's Settings tab and where the focus goes (docs/UI-REDESIGN.md
 * sections 6.2 and 6.3): `section` of the address selects a section (or the section of a card, whose
 * part's heading then takes the focus), replacing the entry, and its heading takes the focus; a choice
 * of the page (`select(id, ask)`: "Find a setting", the error summary) asks for its own place, a
 * field, a part or a selector, and opens the folded part that holds it. `focus` of the page:
 * "remove" (the danger zone's button) or "errors" (the box of the failure notices, `errorsRef`);
 * `onFocused()` says it is done. `opened` are the open parts of the sections with several cards
 * ({section: [card ids]}) once the user chose; before, the card of the address or the first.
 */
export const useSectionFocus = ({ url, setUrl, sections, focus = null, onFocused = null, root, errorsRef }) => {
    const place = resolveSection(url.section, sections);
    const active = place.section;
    // The open parts of the sections with several cards ({section: [card ids]}), once the user chose; before, the card of the address or the first.
    const [opened, setOpened] = useState({});
    // Where the focus goes once the section shows: {section, kind: heading|part|field|selector, target, card}.
    const [focusAsk, setFocusAsk] = useState(() => (typeof url.section === 'string' && url.section ? placeOf(place) : null));

    // A section of the address focuses its heading (the part of its card); a choice in the page asks for its own place.
    const seenSection = useRef(url.section);
    useEffect(() => {
        if (seenSection.current === url.section) {
            return;
        }
        seenSection.current = url.section;
        if (typeof url.section === 'string' && url.section) {
            setFocusAsk(prev => (prev && prev.section === active && prev.kind !== 'heading' ? prev : placeOf(place)));
        }
    }, [url.section]); // eslint-disable-line react-hooks/exhaustive-deps
    // A task of the address: "Remove" of the danger zone; a failed save of the mode question: the notices.
    useEffect(() => {
        if (focus === 'remove' && active === 'danger') {
            setFocusAsk({ section: 'danger', kind: 'selector', target: '[data-rw-action="remove"]' });
        } else if (focus === 'errors') {
            setFocusAsk({ section: active, kind: 'errors', target: null });
        }
    }, [focus, active]);
    useEffect(() => {
        if (!focusAsk || focusAsk.section !== active) {
            return undefined;
        }
        const find = () => {
            if (focusAsk.kind === 'errors') {
                return errorsRef.current && errorsRef.current.childElementCount ? errorsRef.current : null;
            }
            const host = root.current ? root.current.querySelector(`[data-rw-section="${active}"]`) : null;
            const heading = host ? host.querySelector('[data-rw-section-heading]') : null;
            const part = id => (host && id ? host.querySelector(`[data-rw-part-heading="${id}"]`) : null);
            if (!host) {
                return null;
            }
            if (focusAsk.kind === 'selector') {
                return host.querySelector(focusAsk.target);
            }
            if (focusAsk.kind === 'field') {
                return host.querySelector(fieldTarget(focusAsk.target)) || part(focusAsk.card) || heading;
            }
            return focusAsk.kind === 'part' ? part(focusAsk.target) || heading : heading;
        };
        return focusWhenSettled(find, {
            tries: 20,
            onDone: () => {
                setFocusAsk(null);
                if (focus && onFocused) {
                    onFocused();
                }
            },
        });
    }, [focusAsk, active]); // eslint-disable-line react-hooks/exhaustive-deps
    const select = (id, ask = null) => {
        // A place inside a folded part opens it.
        const card = ask && (ask.card || (ask.kind === 'part' ? ask.target : null));
        const holder = sectionById(id);
        if (card && holder && holder.cards.length > 1) {
            setOpened(prev => (prev[id] && prev[id].indexOf(card) !== -1 ? prev : { ...prev, [id]: (prev[id] || [card]).concat(card) }));
        }
        setFocusAsk(ask || { section: id, kind: 'heading', target: null });
        seenSection.current = id;
        setUrl({ section: id, card: null });
    };

    return { place, active, opened, setOpened, select };
};
