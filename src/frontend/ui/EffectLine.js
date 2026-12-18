// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useNotify } from '../lib/useNotify';
import StatusBadge from './StatusBadge';

/**
 * What a save does, said before it is sent (docs/UI-REDESIGN.md sections 5.6 and 7.7): one line
 * with the level's mark ("(i) Applies immediately.", "(!) The application restarts. ..."), and
 * the further sentences under it (`notes`: what already uses the new values when a restart waits,
 * the server limits that ride along, a running deployment). The save buttons are described by it
 * (`id` for their aria-describedby). In a drawer it is the last element of the form body and
 * sticks to its bottom edge, directly above the buttons.
 *
 * `effect`: {level, intent, text, spoken}. `text` is the line; `spoken` the same as plain text
 * (default: `text` when it is a string). A change of the level is announced once through the
 * page's live region (useNotify), never on the first render and never while the level stays:
 * typing in a field that keeps the effect says nothing. The badge itself is not a live region
 * (StatusBadge).
 */
const EffectLine = ({ effect = null, notes = [], id = null }) => {
    const notify = useNotify();
    const level = effect ? effect.level || null : null;
    const spoken = effect ? (effect.spoken || (typeof effect.text === 'string' ? effect.text : null)) : null;
    const said = useRef(level);
    useEffect(() => {
        if (said.current === level) {
            return;
        }
        said.current = level;
        if (level && spoken) {
            notify.announce(spoken);
        }
    }, [level, spoken, notify]);
    if (!effect) {
        return null;
    }
    const more = (Array.isArray(notes) ? notes : [notes]).filter(note => note !== null && note !== undefined && note !== false && note !== '');
    return (
        <div className="rw-effect" id={id || undefined} data-rw-effect={level || ''}>
            <div className="rw-effect__line">
                <StatusBadge intent={effect.intent === 'warning' ? 'warning' : 'info'}>{effect.text}</StatusBadge>
            </div>
            {more.map((note, index) => <div key={index} className="rw-effect__note">{note}</div>)}
        </div>
    );
};

EffectLine.propTypes = {
    effect: PropTypes.shape({
        level: PropTypes.string,
        intent: PropTypes.oneOf(['info', 'warning']),
        text: PropTypes.node,
        spoken: PropTypes.string,
    }),
    notes: PropTypes.oneOfType([PropTypes.arrayOf(PropTypes.node), PropTypes.node]),
    id: PropTypes.string,
};

export default EffectLine;
