import js from '@eslint/js';
import globals from 'globals';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';

// Guard rails of the UI redesign (docs/UI-REDESIGN.md section 9.7). no-restricted-syntax is one
// rule: a later block replaces the selectors of an earlier one, so each block lists all of its own.

// Numbers and times are formatted by lib/fmt.js (the panel's locale, Latin digits) and nowhere else.
const FORMATTING = {
    selector: 'CallExpression[callee.property.name=/^(toLocaleString|toLocaleDateString|toLocaleTimeString|toFixed)$/]',
    message: 'Format numbers and times with lib/fmt.js (docs/UI-REDESIGN.md section 8.7).',
};
// Literal colours live in ui/tokens.js (one fallback per token) and lib/chartColors.js only.
const HEX_COLOUR = [
    {
        selector: 'Literal[value=/#[0-9a-fA-F]{3,8}\\b/]',
        message: 'No literal colours here: use token() of ui/tokens.js (docs/UI-REDESIGN.md section 9.1).',
    },
    {
        selector: 'TemplateElement[value.raw=/#[0-9a-fA-F]{3,8}\\b/]',
        message: 'No literal colours here: use the --rw-* properties of ui/tokens.js (docs/UI-REDESIGN.md section 9.1).',
    },
];
// Right-to-left panels mirror the page: only logical properties (inline/block, start/end).
const PHYSICAL_DIRECTION = {
    selector: 'TemplateElement[value.raw=/(^|[\\s;{(-])(left|right)\\s*:|:\\s*(left|right)\\s*[;}]|-(left|right)-/]',
    message: 'Use logical properties (margin-inline-start, inset-inline-end, text-align: start), not physical left or right (docs/UI-REDESIGN.md section 11.2).',
};
// Folders of the redesign: no inline styles (the rw- classes of ui/styles.js instead).
const NEW_FOLDERS = ['ui', 'home', 'wizard', 'app', 'server', 'toolchains'].map(folder => `src/frontend/${folder}/**/*.js`);

export default [
    {
        ignores: ['src/htdocs/dist/**', 'dist/**', 'node_modules/**'],
    },
    js.configs.recommended,
    // The SDK's build configuration: CommonJS, run by bun (Node APIs) when the frontend is built.
    {
        files: ['extension.config.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: {
                ...globals.node,
            },
        },
    },
    {
        files: ['src/frontend/**/*.js', 'tests/frontend/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            parserOptions: {
                ecmaFeatures: { jsx: true },
            },
            globals: {
                ...globals.browser,
            },
        },
        plugins: {
            react: reactPlugin,
            'react-hooks': reactHooksPlugin,
        },
        settings: {
            react: {
                version: '18.2',
                pragma: 'createElement',
            },
        },
        rules: {
            ...reactPlugin.configs.recommended.rules,
            'react-hooks/rules-of-hooks': 'error',
            'react-hooks/exhaustive-deps': 'warn',
            'no-undef': 'error',
            'react/jsx-no-undef': 'error',
            'react/jsx-uses-react': 'error',
            'react/jsx-uses-vars': 'error',
            'react/react-in-jsx-scope': 'off',
            'react/display-name': 'off',
            'react/prop-types': 'warn',
            'no-unused-vars': ['warn', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^createElement$',
                caughtErrorsIgnorePattern: '^_',
            }],
        },
    },
    {
        files: ['src/frontend/**/*.js'],
        rules: {
            'no-restricted-syntax': ['error', FORMATTING],
            'no-restricted-imports': ['error', {
                paths: [
                    {
                        name: 'react-router-dom',
                        message: 'Use RouterLink and withRouter of @plesk/plesk-ext-sdk: a second copy of the router in the bundle has its own context (docs/UI-REDESIGN.md section 2.2).',
                    },
                    {
                        name: '@plesk/plesk-ext-sdk',
                        importNames: ['SplitButton'],
                        message: 'Two plain buttons instead of a SplitButton (docs/UI-REDESIGN.md section 5.6).',
                    },
                    {
                        name: '@plesk/ui-library',
                        message: 'Import components from @plesk/plesk-ext-sdk: the panel provides the library at run time.',
                    },
                ],
            }],
        },
    },
    {
        files: ['src/frontend/lib/fmt.js'],
        rules: {
            'no-restricted-syntax': 'off',
        },
    },
    {
        files: NEW_FOLDERS,
        rules: {
            'no-restricted-syntax': ['error', FORMATTING, ...HEX_COLOUR],
            'react/forbid-dom-props': ['error', { forbid: [{ propName: 'style', message: 'No inline styles: use the rw- classes of ui/styles.js (docs/UI-REDESIGN.md section 9.7).' }] }],
            'react/forbid-component-props': ['error', { forbid: [{ propName: 'style', message: 'No inline styles: use the rw- classes of ui/styles.js (docs/UI-REDESIGN.md section 9.7).' }] }],
            'react/prop-types': 'error',
        },
    },
    {
        files: ['src/frontend/ui/tokens.js'],
        rules: {
            'no-restricted-syntax': ['error', FORMATTING],
        },
    },
    {
        files: ['src/frontend/ui/styles.js'],
        rules: {
            'no-restricted-syntax': ['error', FORMATTING, ...HEX_COLOUR, PHYSICAL_DIRECTION],
        },
    },
    {
        files: ['tests/frontend/**/*.js'],
        languageOptions: {
            globals: {
                ...globals.node,
            },
        },
        rules: {
            'react/prop-types': 'off',
        },
    },
];
