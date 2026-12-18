// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import { Translate } from '@plesk/plesk-ext-sdk';

/**
 * What the forms of the Server page's cards share (docs/UI-REDESIGN.md section 3.5): the range of
 * a number field from api/context (fieldLimits, A13: "settings" for the server settings,
 * "operations" for the options of the defaults for new applications), and the note that the
 * drawers of the limits and the plans cards carry.
 *
 * The `ctx` of a form is the drawer context of server/ServerPage.js: {server, fieldLimits, api,
 * settings} (server: the context of lib/serverCards.js).
 */

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** {min, max} of a number field, or {} where api/context has no range for it (an older answer). */
export const rangeOf = (ctx, group, field) => {
    const limits = isObject(ctx) && isObject(ctx.fieldLimits) && isObject(ctx.fieldLimits[group]) ? ctx.fieldLimits[group] : {};
    const range = isObject(limits[field]) ? limits[field] : null;
    return range && typeof range.min === 'number' && typeof range.max === 'number' ? { min: range.min, max: range.max } : {};
};

/** Saving a server card never restarts an application: running applications pick the values up later. */
export const RestartNote = () => (
    <p className="rw-secondary rw-server-note" data-rw-note="restart"><Translate content="Server.restartNote" /></p>
);
