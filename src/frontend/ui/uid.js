// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useRef } from 'react';

let count = 0;

/**
 * An id that stays the same for the life of a component, for the pairs of an element and its
 * label or description (aria-labelledby, aria-describedby, htmlFor). React's useId() is not used:
 * the panel provides React at run time (docs/UI-REDESIGN.md section 9.1), and an older panel's
 * copy may not have it. `prefix` names the component in the id ("rw-choice-3").
 */
export const useUid = prefix => {
    const id = useRef(null);
    if (id.current === null) {
        count += 1;
        id.current = `rw-${prefix}-${count}`;
    }
    return id.current;
};
