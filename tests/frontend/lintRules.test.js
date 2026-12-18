// Copyright 2026 Taiizor. Licensed under the MIT License.

import { beforeAll, expect, test } from 'bun:test';
import { ESLint } from 'eslint';
import { join } from 'node:path';

// The guard rails of eslint.config.mjs (docs/UI-REDESIGN.md section 9.7), checked with small
// sources: each rule has to fire where it applies and stay silent where it does not.
const ROOT = join(import.meta.dir, '..', '..');
const eslint = new ESLint({ cwd: ROOT });
const lint = async (file, code) => {
    const [result] = await eslint.lintText(code, { filePath: join(ROOT, file) });
    return result.messages.filter(message => message.severity === 2).map(message => message.ruleId);
};
const JSX = "import { createElement } from 'react';\nimport PropTypes from 'prop-types';\n";

// The first lintText() loads the configuration and its plugins, which takes seconds on a cold or
// busy disk and once ran into the default limit of the first test. It happens here, with its own
// limit; the tests keep a limit that fits a loaded machine.
const LOAD_MS = 120000;
const TEST_MS = 30000;
beforeAll(async () => {
    await lint('src/frontend/lib/Probe.js', 'export const a = 1;\n');
}, LOAD_MS);

test('numbers and times are formatted by lib/fmt.js only', async () => {
    const code = 'export const a = value => value.toFixed(1);\nexport const b = date => date.toLocaleString();\nexport const c = date => date.toLocaleDateString();\n';
    expect(await lint('src/frontend/home/Probe.js', code)).toEqual(['no-restricted-syntax', 'no-restricted-syntax', 'no-restricted-syntax']);
    expect(await lint('src/frontend/legacy/Probe.js', code)).toEqual(['no-restricted-syntax', 'no-restricted-syntax', 'no-restricted-syntax']);
    expect(await lint('src/frontend/lib/fmt.js', code)).toEqual([]);
}, TEST_MS);

test('no second router and no SplitButton; the library comes through the SDK', async () => {
    expect(await lint('src/frontend/lib/Probe.js', "import { Link } from 'react-router-dom';\nexport default Link;\n")).toEqual(['no-restricted-imports']);
    expect(await lint('src/frontend/app/Probe.js', "import { SplitButton } from '@plesk/plesk-ext-sdk';\nexport default SplitButton;\n")).toEqual(['no-restricted-imports']);
    expect(await lint('src/frontend/app/Probe.js', "import { Button } from '@plesk/ui-library';\nexport default Button;\n")).toEqual(['no-restricted-imports']);
    expect(await lint('src/frontend/app/Probe.js', "import { Button, RouterLink, withRouter } from '@plesk/plesk-ext-sdk';\nexport default [Button, RouterLink, withRouter];\n")).toEqual([]);
}, TEST_MS);

test('the folders of the redesign have no inline style and no literal colour', async () => {
    const styled = `${JSX}import { Button } from '@plesk/plesk-ext-sdk';\nexport const A = () => <div style={{ margin: 4 }}><Button style={{ margin: 4 }} /></div>;\n`;
    for (const folder of ['ui', 'home', 'wizard', 'app', 'server', 'toolchains']) {
        expect([folder, await lint(`src/frontend/${folder}/Probe.js`, styled)]).toEqual([folder, ['react/forbid-dom-props', 'react/forbid-component-props']]);
    }
    // Today's components keep their inline styles until they are replaced.
    expect(await lint('src/frontend/legacy/Probe.js', styled)).toEqual([]);
    const coloured = "export const a = '#fff';\nexport const b = `color: #1a2b3c;`;\nexport const c = 'issue #12';\n";
    expect(await lint('src/frontend/ui/Probe.js', coloured)).toEqual(['no-restricted-syntax', 'no-restricted-syntax']);
    expect(await lint('src/frontend/ui/tokens.js', coloured)).toEqual([]);
    expect(await lint('src/frontend/lib/chartColors.js', coloured)).toEqual([]);
    // A component of the redesign declares its props.
    const untyped = `${JSX}export const A = ({ title }) => <p>{title}</p>;\n`;
    expect(await lint('src/frontend/ui/Probe.js', untyped)).toEqual(['react/prop-types']);
}, TEST_MS);

test('the stylesheet has no physical left or right', async () => {
    const sheet = declaration => `export const css = \`\\n.rw-a {\\n    ${declaration}\\n}\\n\`;\n`;
    const physical = ['margin-left: 4px;', 'padding-right: 4px;', 'left: 0;', 'right: 0;', 'text-align: left;', 'text-align: right;', 'float: left;',
        'border-left: 1px solid;', 'border-top-left-radius: 2px;', 'inset: 0 auto 0 0; right: 4px;'];
    for (const declaration of physical) {
        expect([declaration, await lint('src/frontend/ui/styles.js', sheet(declaration))]).toEqual([declaration, ['no-restricted-syntax']]);
    }
    const logical = ['margin-inline-start: 4px;', 'padding-inline-end: 4px;', 'inset-inline-start: 0;', 'text-align: start;', 'border-inline-start: 1px solid;',
        'border-start-start-radius: 2px;', 'justify-content: flex-end;', 'align-items: center;'];
    for (const declaration of logical) {
        expect([declaration, await lint('src/frontend/ui/styles.js', sheet(declaration))]).toEqual([declaration, []]);
    }
    // The rule is about the stylesheet: a text elsewhere may say "left".
    expect(await lint('src/frontend/ui/Probe.js', sheet('margin-left: 4px;'))).toEqual([]);
}, TEST_MS);
