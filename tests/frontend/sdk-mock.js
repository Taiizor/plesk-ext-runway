// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';

/** The data-* attributes among a component's props: the library passes them on to its element, so do the stand-ins. */
const dataProps = props => Object.keys(props).filter(name => name.indexOf('data-') === 0)
    .reduce((attributes, name) => Object.assign(attributes, { [name]: props[name] }), {});
const tag = name => ({ children, ...props }) => createElement(name, dataProps(props), children);

/**
 * The @plesk/plesk-ext-sdk exports that component tests render, as plain elements without the
 * SDK's panel-wide providers. Bun fixes the export names of a mocked module at its first
 * mock.module() call and later calls only replace the values, so every test file mocks the same
 * names: mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ ...the file's own versions })).
 * That is why this list holds every export that docs/UI-REDESIGN.md section 9.4 builds on, also
 * the ones no component uses yet (tests/frontend/sdkMock.test.js keeps it complete): a later work
 * package must not have to add a name. A test that depends on the behaviour of the real library
 * passes the real component in (see tests/frontend/realLibrary.js).
 */
/*
 * Bun runs every test file in one process and keeps the modules it has loaded. A page module wraps
 * itself with withRouter() and withStatusMessages() once, when the first test file that imports it
 * loads it, so it would keep that file's versions (its router, its list of toasts) in every later
 * file. The order of the files is the order of the directory, which differs between file systems
 * (alphabetical on NTFS, not on ext4). So the mock's wrappers look up, at render time, the versions
 * of the file whose sdkMock() ran last, and keep what each version made of a component: a new
 * component type on every render would mount the page again.
 */
const LATEST = Symbol.for('runway.test.sdkMock.wrappers');
const made = new WeakMap();
const lateBound = (name, fallback) => Component => function LateBound(props) {
    const wrap = (globalThis[LATEST] && globalThis[LATEST][name]) || fallback;
    let byComponent = made.get(wrap);
    if (!byComponent) {
        byComponent = new WeakMap();
        made.set(wrap, byComponent);
    }
    let Wrapped = byComponent.get(Component);
    if (!Wrapped) {
        Wrapped = wrap(Component);
        byComponent.set(Component, Wrapped);
    }
    return createElement(Wrapped, props);
};
// The route component gets the router's location and navigate() as props unless the test passes its own.
const defaultWithRouter = Component => props => createElement(Component, { location: window.location, navigate: () => null, params: {}, ...props });
// The page gets the panel's toasts as its statusMessages prop unless the test passes its own.
const defaultWithStatusMessages = Component => props => createElement(Component, { statusMessages: { add: () => null }, ...props });
const lateWithRouter = lateBound('withRouter', defaultWithRouter);
const lateWithStatusMessages = lateBound('withStatusMessages', defaultWithStatusMessages);

export const sdkMock = (overrides = {}) => {
    globalThis[LATEST] = {
        withRouter: overrides.withRouter || defaultWithRouter,
        withStatusMessages: overrides.withStatusMessages || defaultWithStatusMessages,
    };
    return mockExports(overrides);
};

const mockExports = overrides => ({
    useTranslate: () => (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
    Alert: ({ children }) => createElement('div', { role: 'alert' }, children),
    // `state` is left out on purpose: the library's loading state only stops the mouse (CSS), so a
    // click here stands for a key press on the focused button.
    // With `component` (a link styled as a button) it renders that component and passes `to` on.
    // A link styled as a button keeps its id and name (aria-label, aria-labelledby), as the library's does.
    // `selected` is the pressed state of a toggle, as the library renders it (aria-pressed).
    Button: ({
        children, component, to, href, onClick, disabled, className, id, selected, 'aria-label': label, 'aria-labelledby': labelledBy,
        'aria-disabled': ariaDisabled, 'aria-describedby': describedBy, 'aria-expanded': expanded, 'aria-controls': controls, ...rest
    }) => (component
        ? createElement(component, { to, href, className, id, 'aria-label': label, 'aria-labelledby': labelledBy, ...dataProps(rest) }, children)
        : createElement('button', {
            onClick, disabled, className, id, 'aria-label': label, 'aria-labelledby': labelledBy, 'aria-disabled': ariaDisabled, 'aria-describedby': describedBy,
            'aria-expanded': expanded, 'aria-controls': controls, 'aria-pressed': selected === undefined ? undefined : String(Boolean(selected)), ...dataProps(rest),
        }, children)),
    Checkbox: ({ children, checked, disabled, onChange, inputProps }) => createElement('label', null,
        createElement('input', { type: 'checkbox', checked, disabled, onChange: event => onChange(event.target.checked), ...inputProps }), children),
    Column: tag('div'),
    Columns: tag('div'),
    ConsoleOutput: tag('pre'),
    ContentLoader: ({ text }) => createElement('div', { 'data-loader': '' }, text),
    Cuttable: tag('div'),
    // The library's Cancel button calls onClose; a dialog without onClose cannot be cancelled.
    // The data-* of cancelButton reach the Cancel button, as the library merges cancelButton into its props.
    Dialog: ({ isOpen, title, children, buttons, cancelTitle, cancelButton, onClose }) => (isOpen ? createElement('div', { role: 'dialog' }, title, children, buttons,
        createElement('button', { 'data-cancel': '', ...dataProps(cancelButton && typeof cancelButton === 'object' ? cancelButton : {}), onClick: () => onClose && onClose() }, cancelTitle)) : null),
    Drawer: ({ isOpen, title, children }) => (isOpen ? createElement('aside', null, title, children) : null),
    // The menu is always in the document: a test clicks its items without opening it first.
    Dropdown: ({ menu, children }) => createElement('div', { 'data-dropdown': '' }, children, menu),
    // The submit button calls onSubmit with the current values, like the library's Form (a <div>:
    // jsdom has no form submission, and the buttons inside would try to submit a real <form>).
    Form: ({ children, values, onSubmit, submitButton }) => createElement('div', null, children,
        submitButton ? createElement('button', { type: 'button', disabled: submitButton.disabled, ...dataProps(submitButton), onClick: () => onSubmit(values) }, submitButton.children) : null),
    // A render function as children (a field of its own control) gets what the library's FormField hands it.
    FormField: ({ children, name, ...props }) => createElement('div', dataProps(props), typeof children === 'function'
        ? children({ getId: () => name, getName: () => name, getValue: () => undefined, setValue: () => null, isDisabled: () => false })
        : children),
    FormFieldCheckbox: ({ name }) => createElement('input', { type: 'checkbox', name }),
    FormFieldPassword: ({ name }) => createElement('input', { type: 'password', name }),
    FormFieldSelect: ({ name, children }) => createElement('select', { name }, children),
    FormFieldText: ({ name, placeholder }) => createElement('input', { name, placeholder }),
    Grid: tag('div'),
    GridCol: tag('div'),
    // As the library: the id, the tab index and the data-* reach the heading (a heading that takes the focus).
    Heading: ({ level = 2, children, id, tabIndex, ...props }) => createElement(`h${level}`, { id, tabIndex, ...dataProps(props) }, children),
    Hint: tag('span'),
    Icon: () => null,
    // React chooses how it listens to text fields when it is loaded, which is before a test file
    // creates its DOM, and then waits for an event jsdom never sends. So the stand-in listens to
    // "input" itself: set the value with the element's native setter and dispatch that event.
    Input: ({ value, placeholder, onChange }) => createElement('input', { value, placeholder, onChange: () => null,
        ref: node => {
            if (node) {
                node.oninput = onChange;
            }
        } }),
    InputFile: () => createElement('input', { type: 'file' }),
    InputNumber: ({ value, onChange }) => createElement('input', { type: 'number', value, onChange: event => onChange(Number(event.target.value)) }),
    isRtl: () => false,
    Item: ({ title, children, footer }) => createElement('article', null, title, children, footer),
    ItemList: tag('div'),
    Label: tag('span'),
    Link: ({ children, onClick, href }) => createElement('a', { href, onClick }, children),
    // The toolbar, then a table: the column titles, then a row per item with the rendered cells; or the
    // empty view. With onSelectionChange a first column of checkboxes, made by renderSelectionCheckbox
    // when there is one (the header gets it without a row), as the library does; a loading row has a
    // spinner instead of its checkbox.
    List: ({ columns, data, rowKey, emptyView, toolbar, selection = [], onSelectionChange, renderSelectionCheckbox, loadingRows = [], sortColumn, sortDirection, onSortChange }) => {
        const keyOf = row => row[rowKey];
        const box = (props, row) => (renderSelectionCheckbox ? renderSelectionCheckbox(props, row)
            : createElement('input', { type: 'checkbox', checked: props.checked, onChange: event => props.onChange(event.target.checked), ...props.inputProps }));
        const select = onSelectionChange ? [{
            key: 'selection',
            title: box({
                checked: data.length > 0 && data.every(row => selection.indexOf(keyOf(row)) !== -1),
                onChange: checked => onSelectionChange(checked ? data.map(keyOf) : []),
                inputProps: { 'aria-label': 'selectAllRows' },
            }),
            render: row => (loadingRows.indexOf(keyOf(row)) !== -1 ? createElement('span', { 'data-spinner': '' }) : box({
                checked: selection.indexOf(keyOf(row)) !== -1,
                onChange: checked => onSelectionChange(checked ? selection.concat([keyOf(row)]) : selection.filter(key => key !== keyOf(row))),
                inputProps: { 'aria-label': 'selectRow' },
            }, row)),
        }] : [];
        const all = select.concat(columns);
        const head = column => createElement('th', {
            key: column.key,
            'data-sort': column.sortable ? (sortColumn === column.key ? sortDirection : 'none') : undefined,
            onClick: column.sortable && onSortChange ? () => onSortChange({ sortColumn: column.key, sortDirection: sortColumn === column.key && sortDirection === 'ASC' ? 'DESC' : 'ASC' }) : undefined,
        }, column.title);
        return createElement('div', { 'data-list': '' }, toolbar || null, data.length ? createElement('table', null,
            createElement('thead', null, createElement('tr', null, all.map(head))),
            createElement('tbody', null, data.map(row => createElement('tr', { key: keyOf(row), 'data-row': keyOf(row) },
                all.map(column => createElement('td', { key: column.key }, column.render ? column.render(row) : row[column.key])))))) : emptyView);
    },
    ListAction: ({ children, onClick }) => createElement('button', { onClick }, children),
    ListActions: tag('div'),
    ListEmptyView: ({ title, description, actions, reason }) => createElement('div', { 'data-empty': reason || '' }, title, description, actions),
    ListOperation: ({ children, onClick }) => createElement('button', { onClick }, children),
    Menu: ({ children }) => createElement('div', { role: 'menu' }, children),
    MenuItem: ({ children, onClick, className, 'aria-disabled': ariaDisabled, ...rest }) =>
        createElement('div', { role: 'menuitem', tabIndex: 0, onClick, className, 'aria-disabled': ariaDisabled, ...dataProps(rest) }, children),
    Pagination: () => createElement('nav', { 'data-pagination': '' }),
    Panel: ({ title, children }) => createElement('section', null, title, children),
    Paragraph: tag('p'),
    ProgressBar: () => null,
    ProgressStep: ({ title, children }) => createElement('div', { 'data-step': '' }, title, children),
    RouterLink: ({ to, children, id, className, 'aria-label': label, 'aria-labelledby': labelledBy, ...rest }) => createElement('a', {
        href: to, id, className, 'aria-label': label, 'aria-labelledby': labelledBy, ...dataProps(rest),
    }, children),
    Section: ({ title, children }) => createElement('section', null, title, children),
    SectionItem: ({ title, children }) => createElement('div', { 'data-item': '' }, createElement('span', { 'data-item-title': '' }, title), createElement('span', { 'data-item-value': '' }, children)),
    SegmentedControl: ({ buttons = [], selected, onChange }) => createElement('div', { role: 'group' }, buttons.map(button =>
        createElement('button', { key: button.value, 'aria-pressed': String(button.value === selected), onClick: () => onChange(button.value), ...dataProps(button) }, button.title))),
    Select: ({ value, onChange, children }) => createElement('select', { value, onChange: event => onChange(event.target.value) }, children),
    // A native option holds text only: the library's label (its text for the search) stands in for rich children.
    SelectOption: ({ value, label, children }) => createElement('option', { value }, label || children),
    Skeleton: () => createElement('span', { 'data-skeleton': '' }),
    SkeletonTabs: () => createElement('span', { 'data-skeleton': 'tabs' }),
    SkeletonText: () => createElement('span', { 'data-skeleton': 'text' }),
    Status: tag('output'),
    // As the library: a warning or a danger is an alert, anything else a status.
    StatusMessage: ({ intent, children }) => createElement('div', { role: intent === 'warning' || intent === 'danger' ? 'alert' : 'status', 'data-intent': intent }, children),
    // As the library: a label around the checkbox; its children are the label text.
    Switch: ({ children, checked, disabled, onChange, className }) => createElement('label', { className },
        children ? createElement('span', null, children) : null,
        createElement('input', { type: 'checkbox', checked, disabled, onChange: event => onChange && onChange(event.target.checked) })),
    SwitchesPanel: tag('div'),
    SwitchesPanelItem: ({ title, description, children }) => createElement('div', null, title, description, children),
    Tab: tag('div'),
    Tabs: tag('div'),
    Text: tag('span'),
    TextArea: ({ value, onChange }) => createElement('textarea', { value, onChange }),
    Toolbar: tag('div'),
    ToolbarExpander: () => null,
    Tooltip: ({ children }) => children,
    Translate: ({ content }) => createElement('span', null, content),
    ...overrides,
    withRouter: lateWithRouter,
    withStatusMessages: lateWithStatusMessages,
});
