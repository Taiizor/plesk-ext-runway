// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { parseSync } from '@babel/core';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// The panel provides the UI library at run time, and an older supported panel has an older one
// (docs/UI-REDESIGN.md sections 9.1 and 9.4). The oldest release that could be run in WP1.1 was
// the current one (the only plesk/plesk image tags at or above 18.0.55 are "18.0" and "latest",
// both Plesk Obsidian 18.0.83 with library 3.46.5), so the floor is not a measured version: it is
// the newest thing the design depends on, the skeletons of 3.28.0. Nothing newer may be used
// without a decision: this test reads the @since tags of the library's type files for every
// component and prop the frontend uses and fails when one is newer than the floor.
const FLOOR = '3.28.0';

const ROOT = join(import.meta.dir, '..', '..');
const FRONTEND = join(ROOT, 'src', 'frontend');
const TYPES = join(ROOT, 'node_modules', '@plesk', 'ui-library', 'types', 'components');
const SDK = '@plesk/plesk-ext-sdk';

const parts = version => version.split('.').map(Number);
const newer = (version, than) => {
    const [a, b] = [parts(version), parts(than)];
    for (let i = 0; i < 3; i++) {
        if ((a[i] || 0) !== (b[i] || 0)) {
            return (a[i] || 0) > (b[i] || 0);
        }
    }
    return false;
};

/** {Component: {since, props: {prop: since}}} from the type files (one file per component). */
const readTypes = () => {
    const library = {};
    readdirSync(TYPES, { withFileTypes: true }).filter(entry => entry.isDirectory()).forEach(directory => {
        readdirSync(join(TYPES, directory.name)).filter(name => name.endsWith('.d.ts') && name !== 'index.d.ts').forEach(file => {
            const text = readFileSync(join(TYPES, directory.name, file), 'utf8');
            const component = file.replace(/\.d\.ts$/, '');
            const entry = { since: null, props: {} };
            // A documentation block and what it documents: a member of the props type, or the component.
            for (const match of text.matchAll(/\/\*\*((?:[^*]|\*(?!\/))*)\*\/\s*(?:(?:export )?declare const (\w+)|([A-Za-z_]\w*)\??:)/g)) {
                const since = match[1].match(/@since\s+`?(\d+\.\d+\.\d+)/);
                if (!since) {
                    continue;
                }
                if (match[2] === component) {
                    entry.since = since[1];
                } else if (match[3]) {
                    entry.props[match[3]] = since[1];
                }
            }
            library[component] = entry;
        });
    });
    return library;
};
const LIBRARY = readTypes();
// Components whose props type extends the one of another component.
const PARENTS = {
    FormFieldText: 'FormField', FormFieldSelect: 'FormField', FormFieldPassword: 'FormField', FormFieldCheckbox: 'FormField',
    FormFieldRadioButtons: 'FormField', Dialog: 'Overlay', Drawer: 'Overlay', MenuItem: 'MenuBaseItem', StatusMessage: 'Alert',
};
const sinceOf = (component, prop = null) => {
    const entry = LIBRARY[component];
    if (!entry) {
        return null;
    }
    if (prop === null) {
        return entry.since;
    }
    return entry.props[prop] || (PARENTS[component] ? sinceOf(PARENTS[component], prop) : null) || null;
};

const sources = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sources(path) : (entry.name.endsWith('.js') ? [path] : []);
});
const walk = (node, visit) => {
    if (!node || typeof node.type !== 'string') {
        return;
    }
    visit(node);
    Object.keys(node).forEach(key => {
        const value = node[key];
        if (Array.isArray(value)) {
            value.forEach(child => walk(child, visit));
        } else if (value && typeof value.type === 'string') {
            walk(value, visit);
        }
    });
};
/** Every library component a file imports from the SDK and every prop it gives one in JSX. */
const usageOf = path => {
    const ast = parseSync(readFileSync(path, 'utf8'), { babelrc: false, configFile: false, sourceType: 'module', parserOpts: { plugins: ['jsx'] } });
    const imported = {};
    const used = [];
    const file = relative(ROOT, path).replace(/\\/g, '/');
    walk(ast.program, node => {
        if (node.type === 'ImportDeclaration' && node.source.value === SDK) {
            node.specifiers.filter(specifier => specifier.type === 'ImportSpecifier').forEach(specifier => {
                imported[specifier.local.name] = specifier.imported.name;
                used.push({ file, component: specifier.imported.name, prop: null });
            });
        }
        if (node.type === 'JSXOpeningElement' && node.name.type === 'JSXIdentifier' && imported[node.name.name]) {
            node.attributes.filter(attribute => attribute.type === 'JSXAttribute' && attribute.name.type === 'JSXIdentifier').forEach(attribute => {
                used.push({ file, component: imported[node.name.name], prop: attribute.name.name });
            });
        }
    });
    return used;
};
const USED = [
    ...sources(FRONTEND).flatMap(usageOf),
    // Props that are set without JSX: DisabledReason clones its button with them.
    { file: 'src/frontend/ui/DisabledReason.js', component: 'Button', prop: 'disabled' },
    { file: 'src/frontend/ui/DisabledReason.js', component: 'Button', prop: 'tooltip' },
    // Props of the Form that ui/CardDrawer.js hands to the Drawer as its `form` object.
    ...['values', 'errors', 'onFieldChange', 'onSubmit', 'submitButton', 'applyButton', 'cancelButton', 'additionalButtons', 'footerClassName']
        .map(prop => ({ file: 'src/frontend/ui/CardDrawer.js', component: 'Form', prop })),
    // Props of the panel's toasts that lib/useNotify.js hands to the toaster (statusMessages.add()).
    { file: 'src/frontend/lib/useNotify.js', component: 'Toast', prop: 'intent' },
    { file: 'src/frontend/lib/useNotify.js', component: 'Toast', prop: 'autoClosable' },
];

test('the type files of the library are readable', () => {
    expect(existsSync(TYPES)).toBe(true);
    expect(Object.keys(LIBRARY).length).toBeGreaterThan(100);
    expect(sinceOf('Skeleton')).toBe('3.28.0');
    expect(sinceOf('Status')).toBe('0.0.68');
    expect(sinceOf('Drawer', 'hideButton')).toBe('3.45.1');
    // Inherited props are found on the parent.
    expect(sinceOf('FormFieldText', 'fullDescription')).toBe(sinceOf('FormField', 'fullDescription'));
    expect(newer('3.45.1', FLOOR)).toBe(true);
    expect(newer('3.28.0', FLOOR)).toBe(false);
    expect(newer('3.3.0', '3.28.0')).toBe(false);
    expect(newer('3.100.0', '3.28.0')).toBe(true);
});

test('the scan finds what the frontend uses', () => {
    expect(USED.length).toBeGreaterThan(400);
    const has = (component, prop) => USED.some(item => item.component === component && item.prop === prop);
    expect(has('Skeleton', null)).toBe(true);
    expect(has('Status', 'role')).toBe(true);
    expect(has('Dialog', 'cancelButton')).toBe(true);
    expect(has('List', 'vertical')).toBe(true);
    expect(has('Button', 'tooltip')).toBe(true);
    expect([has('Toast', 'autoClosable'), sinceOf('Toast', 'autoClosable')]).toEqual([true, '3.9.0']);
});

// Props of today's components that are newer than the floor. An older library ignores them and
// the element keeps its default look (a label is filled instead of light), so nothing breaks;
// they go away with the components that use them (docs/UI-REDESIGN.md section 12.6). The folders
// of the redesign may not use them.
// "Label size" went with the old status card (WP5.1), "Label view" with the old project card (WP5.3):
// none is left.
const TOLERATED = [];
const REDESIGN = /^src\/frontend\/(ui|home|wizard|app|server)\//;

test('no component and no prop the frontend uses is newer than the library floor', () => {
    const name = item => `${item.component}${item.prop ? ` ${item.prop}` : ''}`;
    const tooNew = USED.map(item => ({ ...item, since: sinceOf(item.component, item.prop) }))
        .filter(item => item.since && newer(item.since, FLOOR));
    const unexpected = tooNew.filter(item => REDESIGN.test(item.file) || !TOLERATED.includes(name(item)))
        .map(item => `${item.file}: ${name(item)} is @since ${item.since}`);
    expect(Array.from(new Set(unexpected))).toEqual([]);
    // The list of exceptions holds nothing that is no longer needed.
    expect(TOLERATED.filter(entry => !tooNew.some(item => name(item) === entry))).toEqual([]);
});

test('the props the redesign plans to use are within the floor, and the one that is not stays unused', () => {
    // The table of docs/UI-REDESIGN.md section 9.4.
    const PLANNED = [
        ['Skeleton', null, '3.28.0'], ['SkeletonText', null, '3.28.0'], ['SkeletonTabs', null, '3.28.0'],
        ['Drawer', 'closingConfirmation', '3.21.0'], ['Drawer', 'form', '0.0.66'], ['Drawer', 'subtitle', '0.0.65'],
        ['Form', 'onFieldChange', '3.1.0'], ['Form', 'additionalButtons', '0.0.58'], ['Form', 'footerClassName', '0.0.66'],
        ['List', 'renderSelectionCheckbox', '3.19.0'],
        ['FormField', 'fullDescription', '3.14.0'],
        ['List', 'vertical', '3.3.0'], ['List', 'filtered', '3.0.1'],
        ['List', 'allRowsSelected', '2.4.0'], ['List', 'onAllRowsSelectedChange', '2.4.0'], ['List', 'loadingRows', '2.5.0'],
        ['Select', 'searchable', '2.3.0'],
        ['Dialog', 'cancelButton', '3.13.0'],
    ];
    PLANNED.forEach(([component, prop, since]) => {
        expect([component, prop, sinceOf(component, prop)]).toEqual([component, prop, since]);
        expect([component, prop, newer(since, FLOOR)]).toEqual([component, prop, false]);
    });
    expect(newer(sinceOf('Drawer', 'hideButton'), FLOOR)).toBe(true);
    expect(USED.filter(item => item.component === 'Drawer' && item.prop === 'hideButton')).toEqual([]);
});
