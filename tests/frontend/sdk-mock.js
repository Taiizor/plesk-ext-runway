// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';

const tag = name => ({ children }) => createElement(name, null, children);

/**
 * The @plesk/plesk-ext-sdk exports that component tests render, as plain elements without the
 * SDK's panel-wide providers. Bun fixes the export names of a mocked module at its first
 * mock.module() call and later calls only replace the values, so every test file mocks the same
 * names: mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ ...the file's own versions })).
 */
export const sdkMock = (overrides = {}) => ({
    useTranslate: () => (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
    Alert: ({ children }) => createElement('div', { role: 'alert' }, children),
    Button: ({ children, onClick, disabled }) => createElement('button', { onClick, disabled }, children),
    Checkbox: ({ children, checked, onChange }) => createElement('label', null,
        createElement('input', { type: 'checkbox', checked, onChange: event => onChange(event.target.checked) }), children),
    Dialog: ({ isOpen, title, children, buttons }) => (isOpen ? createElement('div', { role: 'dialog' }, title, children, buttons) : null),
    FormField: tag('div'),
    FormFieldCheckbox: ({ name }) => createElement('input', { type: 'checkbox', name }),
    FormFieldSelect: ({ name, children }) => createElement('select', { name }, children),
    FormFieldText: ({ name, placeholder }) => createElement('input', { name, placeholder }),
    Grid: tag('div'),
    GridCol: tag('div'),
    Label: tag('span'),
    Panel: ({ title, children }) => createElement('section', null, title, children),
    Paragraph: tag('p'),
    Section: ({ title, children }) => createElement('section', null, title, children),
    SelectOption: ({ value, children }) => createElement('option', { value }, children),
    Status: tag('output'),
    Text: tag('span'),
    Translate: ({ content }) => createElement('span', null, content),
    ...overrides,
});
