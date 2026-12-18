// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useLayoutEffect, useRef, useState } from 'react';
import { ANNOUNCE_CLEAR_MS, useAnnouncer } from './announcer';

/**
 * A polite live region that the page's announcer writes to (ui/announcer.js; docs/UI-REDESIGN.md
 * section 8.8). PageShell renders the page's one; a dialog or drawer renders its own while it is
 * open, and is then the one that speaks. Each announcement is a new node, so the same text twice
 * in a row ("Copied", "Copied") is said twice, and a text leaves the region after five seconds.
 */
const LiveRegion = () => {
    const announcer = useAnnouncer();
    const [said, setSaid] = useState({ id: 0, text: '' });
    const timer = useRef(null);

    // Before the effects of the content run: what a component says when it mounts is heard.
    useLayoutEffect(() => {
        if (!announcer) {
            return undefined;
        }
        const clear = id => setSaid(current => (current.id === id && current.text ? { id, text: '' } : current));
        const unregister = announcer.register({
            say: (id, text) => {
                setSaid({ id, text });
                clearTimeout(timer.current);
                timer.current = setTimeout(() => clear(id), ANNOUNCE_CLEAR_MS);
            },
            clear,
        });
        return () => {
            unregister();
            clearTimeout(timer.current);
        };
    }, [announcer]);

    return (
        <div className="rw-visually-hidden" role="status" aria-live="polite" aria-atomic="true" data-rw-live="">
            {said.text ? <span key={said.id}>{said.text}</span> : null}
        </div>
    );
};

export default LiveRegion;
