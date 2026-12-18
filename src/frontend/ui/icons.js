// Copyright 2026 Taiizor. Licensed under the MIT License.

import { isRtl } from '@plesk/plesk-ext-sdk';

/**
 * Runway's icon roles and the names they have in the sprite of the Plesk UI Library. A name that
 * is not in the sprite renders as an empty box without any error (an invisible delete button, for
 * example), so new code names a role and tests/frontend/icons.test.js checks every name of this
 * map against the sprite: "play", "trash", "eye-slash", "download" and "history" do not exist.
 */
export const ICONS = {
    start: 'start',
    stop: 'stop',
    restart: 'reload',
    refresh: 'reload',
    update: 'refresh',
    deploy: 'rocket',
    remove: 'recycle',
    show: 'eye',
    hide: 'eye-closed',
    copy: 'copy',
    add: 'plus',
    edit: 'pencil',
    settings: 'gear',
    options: 'sliders',
    search: 'search',
    filter: 'filter',
    more: 'three-dots-horizontal',
    rowMenu: 'kebab',
    external: 'arrow-diagonal-out',
    download: 'arrow-down-tray',
    upload: 'arrow-up-tray',
    send: 'send',
    logs: 'console',
    help: 'question-mark-circle',
    done: 'check-mark-circle-filled',
    todo: 'dot-big',
    check: 'check-mark',
    warning: 'triangle-exclamation-mark-filled',
    error: 'exclamation-mark-circle-filled',
    info: 'info-circle',
    time: 'clock',
    schedule: 'calendar-clock',
    runtime: 'puzzle',
    server: 'server',
    locked: 'lock-closed',
    close: 'cross-mark',
    expand: 'chevron-down',
    collapse: 'chevron-up',
    up: 'arrow-up',
    down: 'arrow-down',
    fullScreen: 'arrows-outward',
    exitFullScreen: 'arrows-inward',
    command: 'console',
};

/** Arrows point along the reading direction: [left-to-right name, right-to-left name]. */
export const DIRECTIONAL = {
    back: ['arrow-left', 'arrow-right'],
    forward: ['arrow-right', 'arrow-left'],
    previous: ['chevron-left', 'chevron-right'],
    next: ['chevron-right', 'chevron-left'],
};

/**
 * Sprite name of a role. Arrows (back, forward, previous, next) are chosen with the library's
 * isRtl(), so texts never contain arrow characters.
 */
export const icon = role => {
    if (Object.prototype.hasOwnProperty.call(DIRECTIONAL, role)) {
        return DIRECTIONAL[role][typeof isRtl === 'function' && isRtl() ? 1 : 0];
    }
    if (!Object.prototype.hasOwnProperty.call(ICONS, role)) {
        throw new Error(`Unknown icon role: ${role}`);
    }
    return ICONS[role];
};
