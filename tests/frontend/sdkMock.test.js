// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { parseSync } from '@babel/core';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadLibrary } from './realLibrary';
import { sdkMock } from './sdk-mock';

// Bun fixes the export names of a mocked module at its first mock.module() call, so the stand-in
// of the SDK has to know every name from the start: what the frontend imports today, and what
// docs/UI-REDESIGN.md section 9.4 builds its components on.
const ROOT = join(import.meta.dir, '..', '..');
const FRONTEND = join(ROOT, 'src', 'frontend');

// The "Wraps" column of section 9.4 and the layout components of section 9.2.
const SECTION_9_4 = [
    'Alert', 'Button', 'Checkbox', 'Column', 'Columns', 'ConsoleOutput', 'Cuttable', 'Dialog', 'Drawer', 'Dropdown', 'FormField', 'FormFieldPassword',
    'FormFieldSelect', 'FormFieldText', 'Grid', 'Heading', 'Hint', 'Icon', 'Input', 'InputFile', 'InputNumber', 'Item', 'ItemList', 'Label', 'Link', 'List',
    'ListActions', 'ListEmptyView', 'ListOperation', 'Menu', 'MenuItem', 'Pagination', 'ProgressStep', 'Section', 'SectionItem', 'SegmentedControl', 'Select',
    'Skeleton', 'SkeletonTabs', 'SkeletonText', 'Status', 'StatusMessage', 'Switch', 'SwitchesPanel', 'SwitchesPanelItem', 'Tab', 'Tabs', 'Text', 'TextArea',
    'Tooltip', 'Translate', 'isRtl', 'useTranslate',
];
// What the SDK adds to the library's exports.
const SDK_OWN = ['RouterLink', 'withRouter', 'withStatusMessages'];
// Named by the specification as not to be used: no stand-in on purpose, so a use fails in a test.
const NOT_USED = ['Card', 'CardList', 'Subnav', 'CodeEditor', 'Tour', 'SplitButton'];

const sources = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sources(path) : (entry.name.endsWith('.js') ? [path] : []);
});
// Both tests read much (every frontend source parsed with Babel; the real library loaded), and the
// files grow with every work package: a full parallel run must not hit bun's default of 5 seconds.
const SLOW_MS = 30000;

const importedFromSdk = path => {
    const ast = parseSync(readFileSync(path, 'utf8'), { babelrc: false, configFile: false, sourceType: 'module', parserOpts: { plugins: ['jsx'] } });
    return ast.program.body.filter(node => node.type === 'ImportDeclaration' && node.source.value === '@plesk/plesk-ext-sdk')
        .flatMap(node => node.specifiers.filter(specifier => specifier.type === 'ImportSpecifier').map(specifier => specifier.imported.name));
};

test('the stand-in has every export the frontend imports and every one section 9.4 names', () => {
    const names = Object.keys(sdkMock());
    const imported = Array.from(new Set(sources(FRONTEND).flatMap(importedFromSdk))).sort();
    expect(imported.length).toBeGreaterThan(30);
    expect(imported.filter(name => !names.includes(name))).toEqual([]);
    expect([...SECTION_9_4, ...SDK_OWN].filter(name => !names.includes(name))).toEqual([]);
    expect(NOT_USED.filter(name => names.includes(name))).toEqual([]);
    expect(imported.filter(name => NOT_USED.includes(name))).toEqual([]);
    // An override replaces a value and never adds a name.
    expect(Object.keys(sdkMock({ Status: () => null }))).toEqual(names);
}, SLOW_MS);

test('every name of the stand-in is an export of the real library or of the SDK', async () => {
    const library = await loadLibrary();
    const unknown = Object.keys(sdkMock()).filter(name => !(name in library) && !SDK_OWN.includes(name));
    expect(unknown).toEqual([]);
    // And the library still has what the specification builds on.
    expect(SECTION_9_4.filter(name => !(name in library))).toEqual([]);
}, SLOW_MS);
