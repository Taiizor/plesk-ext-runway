// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, mock, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import oldIconNames from '@plesk/ui-library/esm/components/Icon/oldIconNames';
import { sdkMock } from './sdk-mock';

// ui/icons.js asks the library for the direction of the page.
mock.module('@plesk/plesk-ext-sdk', () => sdkMock());
const { DIRECTIONAL, ICONS } = await import('../../src/frontend/ui/icons');

// An icon name that is not in the panel's sprite renders as an empty box without any error
// (an invisible delete button, for example), so every name used by the frontend is checked
// against the sprite of the UI library and the old names it still maps.
const ROOT = join(import.meta.dir, '..', '..');
const FRONTEND = join(ROOT, 'src', 'frontend');
const SPRITE = join(ROOT, 'node_modules', '@plesk', 'ui-library', 'esm', 'components', 'Icon', 'images', 'symbols.svg');

const spriteNames = new Set(Array.from(readFileSync(SPRITE, 'utf8').matchAll(/<symbol[^>]*\bid="([^":]+):\d+"/g), match => match[1]));
const known = name => spriteNames.has(name) || Object.prototype.hasOwnProperty.call(oldIconNames, name);

const sources = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sources(path) : (entry.name.endsWith('.js') ? [path] : []);
});

// icon="name", icon={condition ? 'a' : 'b'}, <Icon name="name"> / <Icon name={...}> and icon: 'name'.
// icon('role') (ui/icons.js) names a role of the map, not a sprite icon: the roles have their own test.
const literals = expression => (/^\s*icon\(/.test(expression) ? []
    : Array.from(expression.matchAll(/'([^']+)'|"([^"]+)"/g), match => match[1] || match[2]));
const iconRoles = source => Array.from(source.matchAll(/\bicon\('([^']+)'\)/g), match => match[1]);
const iconNames = source => [
    ...Array.from(source.matchAll(/\bicon=(?:"([^"]+)"|\{([^}]*)\})/g), match => (match[1] ? [match[1]] : literals(match[2]))).flat(),
    ...Array.from(source.matchAll(/<Icon\b[^>]*?\bname=(?:"([^"]+)"|\{([^}]*)\})/g), match => (match[1] ? [match[1]] : literals(match[2]))).flat(),
    ...Array.from(source.matchAll(/\bicon:\s*'([^']+)'/g), match => match[1]),
];

test('the sprite of the UI library is readable', () => {
    expect(spriteNames.size).toBeGreaterThan(200);
    for (const name of ['recycle', 'eye', 'eye-closed', 'start', 'stop', 'reload', 'arrow-down-tray']) {
        expect(known(name)).toBe(true);
    }
    for (const name of ['trash', 'eye-slash', 'play', 'download']) {
        expect(known(name)).toBe(false);
    }
});

test('the scan understands every way the frontend names an icon', () => {
    expect(iconNames('<Button icon="plus" />')).toEqual(['plus']);
    expect(iconNames("<Button icon={busy ? 'reload' : 'start'} />")).toEqual(['reload', 'start']);
    expect(iconNames("<Icon name={row.show ? 'eye-closed' : 'eye'} size=\"16\" />")).toEqual(['eye-closed', 'eye']);
    expect(iconNames('<Icon name="search" size="12" />')).toEqual(['search']);
    expect(iconNames("{ icon: 'gear' }")).toEqual(['gear']);
    expect(iconNames("<Button icon={icon('back')} />")).toEqual([]);
    expect(iconRoles("<Button icon={icon('back')} /><Icon name={icon('done')} />")).toEqual(['back', 'done']);
});

test('every icon name used by the frontend exists in the sprite', () => {
    const used = sources(FRONTEND).flatMap(path => iconNames(readFileSync(path, 'utf8')).map(name => ({ name, file: relative(ROOT, path) })));
    // Literal names left in older screens; new code takes them from ui/icons.js (its roles are checked below).
    // Fewer since WP3.1 retired the old header and the action row of the old Status tab, since WP5.2
    // retired the old settings form with its editor of the variables, and since WP5.3 retired the old
    // panels of legacy/: two are left (server/UpdateNotice.js).
    expect(used.length).toBeGreaterThan(0);
    const missing = used.filter(icon => !known(icon.name)).map(icon => `${icon.file.replace(/\\/g, '/')}: ${icon.name}`);
    expect(missing).toEqual([]);
});

test('every icon role of ui/icons.js names an icon of the sprite', () => {
    const roles = [
        ...Object.keys(ICONS).map(role => ({ role, name: ICONS[role] })),
        ...Object.keys(DIRECTIONAL).flatMap(role => DIRECTIONAL[role].map(name => ({ role, name }))),
    ];
    expect(roles.length).toBeGreaterThan(40);
    // The sprite itself, not the old names the library still maps: new code uses the current ones.
    expect(roles.filter(icon => !spriteNames.has(icon.name))).toEqual([]);
    // The names people expect and the sprite does not have.
    for (const name of ['play', 'trash', 'eye-slash', 'download', 'history']) {
        expect(roles.some(icon => icon.name === name)).toBe(false);
    }
    // Every role a component asks for is in the map.
    const asked = sources(FRONTEND).flatMap(path => iconRoles(readFileSync(path, 'utf8')).map(role => ({ role, file: relative(ROOT, path).replace(/\\/g, '/') })));
    expect(asked.length).toBeGreaterThan(2);
    expect(asked.filter(item => !(item.role in ICONS) && !(item.role in DIRECTIONAL))).toEqual([]);
    // An arrow has one name per direction of the page.
    Object.keys(DIRECTIONAL).forEach(role => {
        expect(DIRECTIONAL[role]).toHaveLength(2);
        expect(DIRECTIONAL[role][0]).not.toBe(DIRECTIONAL[role][1]);
    });
});
