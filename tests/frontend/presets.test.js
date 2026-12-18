// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { GENERIC_COMMANDS, frameworkPreset, frameworkPresets, presetRuntimes, quickCommands } from '../../src/frontend/lib/presets';
import { demo } from './fixtures';

// lib/presets.js (docs/UI-REDESIGN.md section 4.3): the two data tables that moved out of the
// settings form and the project panel, the one place where the frontend still knows runtime names.

test('every entry belongs to a runtime the helper has: no dead entry', () => {
    const keys = demo.admin.context.runtimes.map(meta => meta.key);
    expect(presetRuntimes().filter(key => keys.indexOf(key) === -1)).toEqual([]);
    // The "node" entry of the old form named a runtime that does not exist.
    expect(frameworkPresets('node')).toEqual([]);
    expect(quickCommands('node')).toEqual([]);
});

test('framework presets per runtime, and none for a runtime without an entry', () => {
    expect(frameworkPresets('go').map(preset => preset.id)).toEqual(['fiber']);
    expect(frameworkPresets('python').map(preset => preset.id)).toEqual(['django', 'fastapi', 'flask']);
    expect(frameworkPresets('php').map(preset => preset.label)).toEqual(['Laravel (Octane / FrankenPHP)']);
    expect(frameworkPresets('binary')).toEqual([]);
    // An invented runtime works without one; names of the object prototype are no runtimes.
    expect(frameworkPresets('zig')).toEqual([]);
    expect(frameworkPresets('constructor')).toEqual([]);
    expect(frameworkPresets('toString')).toEqual([]);
    expect(frameworkPresets(null)).toEqual([]);
    expect(frameworkPreset('go', 'fiber')).toEqual({ id: 'fiber', label: 'Go Web / Gin / Fiber', buildCmd: 'go build -o app .', startCmd: './app', staticPaths: '/static', healthPath: '/healthz' });
    expect(frameworkPreset('go', 'django')).toBe(null);
    expect(frameworkPreset('zig', 'fiber')).toBe(null);
    // Every preset has the six fields the forms read; ids are unique within a runtime.
    presetRuntimes().forEach(key => {
        const presets = frameworkPresets(key);
        expect(new Set(presets.map(preset => preset.id)).size).toBe(presets.length);
        presets.forEach(preset => expect(Object.keys(preset)).toEqual(['id', 'label', 'buildCmd', 'startCmd', 'staticPaths', 'healthPath']));
    });
});

test('quick commands per runtime, and the generic one for the others', () => {
    expect(quickCommands('php')).toEqual(['php artisan migrate --force', 'php artisan optimize:clear', 'php artisan config:cache']);
    expect(quickCommands('go')).toEqual(['go version']);
    expect(quickCommands('binary')).toEqual([]);
    expect(quickCommands('zig')).toEqual([]);
    expect(quickCommands('hasOwnProperty')).toEqual([]);
    expect(GENERIC_COMMANDS).toEqual(['env | sort']);
});
