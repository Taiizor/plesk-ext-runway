// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary, openPage } from './realLibrary';
import { sdkMock } from './sdk-mock';
import { demo, variant } from './fixtures';
import { BASENAME, historyStep, withRouter } from './testRouter';

// The card primitives of WP1.7 (docs/UI-REDESIGN.md sections 3.1, 5.6 and 9.4) on the real Plesk
// UI Library, where the library's behaviour is the risk: the Drawer with a form whose footer holds
// Runway's buttons before the library's Cancel, closingConfirmation as a changing boolean, the
// submit that Enter starts, Button with disabled and tooltip, Status without a role.
const library = await loadLibrary();
const real = {};
['Button', 'Checkbox', 'Drawer', 'Form', 'FormFieldText', 'Heading', 'Icon', 'Section', 'SectionItem', 'Skeleton', 'Status', 'Tooltip'].forEach(name => {
    real[name] = library[name];
});
real.Translate = ({ content, params }) => createElement('span', null, params && Object.keys(params).length ? `${content} ${JSON.stringify(params)}` : content);
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({ ...real, withRouter }));
const { default: AlsoChanges } = await import('../../src/frontend/ui/AlsoChanges');
const { default: ApplyButton, primaryMode } = await import('../../src/frontend/ui/ApplyButton');
const { default: CardDrawer, useCardParam } = await import('../../src/frontend/ui/CardDrawer');
const { default: CardGrid } = await import('../../src/frontend/ui/CardGrid');
const { BAR_SLACK, barsTooTall, matchBackground, splitErrors, staticBars } = await import('../../src/frontend/ui/drawerParts');
const { formErrors } = await import('../../src/frontend/lib/api');
const { default: EffectLine } = await import('../../src/frontend/ui/EffectLine');
const { default: TaskCard, faceProps } = await import('../../src/frontend/ui/TaskCard');
const { AnnounceContext } = await import('../../src/frontend/ui/announcer');
const { ToastContext } = await import('../../src/frontend/lib/useNotify');
const { cardFace } = await import('../../src/frontend/lib/catalogue');
const { buildCtx, cardAction, cardById, cardState } = await import('../../src/frontend/lib/cards');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { clearDrafts, draftKey, hasDraft } = await import('../../src/frontend/lib/draftStore');
const { withRunwayRouter } = await import('../../src/frontend/lib/router');
const { URL_PARAMS } = await import('../../src/frontend/lib/urlState');
const fmt = await import('../../src/frontend/lib/fmt');

const actEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
let opened;
let root;

/**
 * React decided how to hear text fields when it was loaded, before any test made a DOM: it took
 * the polyfill of old browsers, which calls attachEvent() on a focused field. jsdom has none; the
 * no-ops keep focusing a field quiet (the fields of these tests report their input themselves).
 */
const page = (options = {}) => {
    const made = openPage('<div id="root"></div>', options);
    made.dom.window.HTMLElement.prototype.attachEvent = () => null;
    made.dom.window.HTMLElement.prototype.detachEvent = () => null;
    return made;
};

beforeEach(() => {
    opened = page();
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.getElementById('root'));
    fmt.setLocale('en-US');
});

afterEach(async () => {
    await act(async () => root.unmount());
    await new Promise(resolve => setTimeout(resolve, 30));
    leaveGuard.reset();
    clearDrafts();
    opened.close();
    fmt.setLocale(null);
    globalThis.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
});

const wait = ms => act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
});
const render = async element => {
    await act(async () => root.render(element));
    await wait(20);
    return document.body;
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};
const key = async (element, init) => {
    let event = null;
    await act(async () => {
        event = new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
        element.dispatchEvent(event);
    });
    return event;
};
/** Types into a field of the test form: the native setter, then the event the field listens to. */
const type = async (element, value) => {
    await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
        element.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
};
const named = id => {
    const node = document.getElementById(id);
    return node ? node.textContent : null;
};
const accessibleName = element => element.getAttribute('aria-labelledby').split(' ').map(named).join(' ');

// TaskCard and CardGrid -----------------------------------------------------------------------

const faceOf = (id, ctx) => {
    const card = cardById(id);
    return cardFace(cardState(card, ctx), cardAction(card, ctx), card.title);
};
const RegistryCard = ({ id, ctx, onOpen = () => null }) => {
    const card = cardById(id);
    const face = faceOf(id, ctx);
    const props = faceProps(face);
    return createElement(TaskCard, {
        cardId: id,
        title: createElement(real.Translate, { content: card.title }),
        badge: props.badge,
        loading: props.loading,
        locked: props.locked,
        lines: face.state === 'notSetUp' && card.benefit ? [createElement(real.Translate, { content: card.benefit })] : [],
        action: face.action ? { id: face.action.action, label: props.actionLabel, onClick: () => onOpen(id) } : null,
    });
};

test('the five card states of section 3.1 (and loading), drawn from the registry on the demo data', async () => {
    const admin = edit => buildCtx({ context: demo.admin.context, ...variant('running', { app: edit }) });
    const customer = buildCtx({ context: demo.customer.context, ...variant('running', { role: 'customer', app: { zeroDowntimeAllowed: false, config: { zeroDowntime: false } } }) });
    const opened = [];
    const cards = [
        ['env', admin({ env: '' })],
        ['source', admin({})],
        ['processes', buildCtx({ context: demo.admin.context, ...variant('running', { app: { config: { workers: [{ name: 'queue', command: 'x', enabled: true }] } }, status: { processes: [{ name: 'queue', enabled: true, active_state: 'failed' }] } }) })],
        ['history', buildCtx({ context: demo.admin.context, app: demo.admin.apps.running.app, errors: { operations: new Error('x') } })],
        ['zerodowntime', customer],
        ['backup', buildCtx({ context: demo.admin.context, app: demo.admin.apps.running.app })],
    ];
    const page = await render(createElement(CardGrid, { title: 'Your application', id: 'essentials' },
        cards.map(([id, ctx]) => createElement(RegistryCard, { key: id, id, ctx, onOpen: card => opened.push(card) }))));
    const section = page.querySelector('section.rw-card-grid');
    expect(named(section.getAttribute('aria-labelledby'))).toBe('Your application');
    expect(section.querySelector('h2')).not.toBeNull();
    const items = Array.from(section.querySelectorAll('ul[role="list"] > li'));
    expect(items).toHaveLength(6);
    const view = item => {
        const button = item.querySelector('button');
        const status = item.querySelector('.pul-status');
        return {
            title: item.querySelector('h3').textContent,
            badge: status ? [status.textContent, status.className.match(/pul-status--(\w+)/) ? status.className.match(/pul-status--(\w+)/)[1] : null, status.getAttribute('role')] : null,
            button: button ? [accessibleName(button), button.getAttribute('data-rw-action'), button.getAttribute('data-rw-card')] : null,
            locked: item.querySelector('[data-rw-locked]') ? item.querySelector('[data-rw-locked]').textContent : null,
            busy: item.querySelector('article').getAttribute('aria-busy'),
            lines: item.querySelector('.rw-task-card__lines') ? item.querySelector('.rw-task-card__lines').textContent : null,
        };
    };
    expect(items.map(view)).toEqual([
        // Not set up: the badge, the benefit line, "Set up" named with the title.
        { title: 'Domain.form.env', badge: ['State.notSetUp', 'inactive', null], button: ['Overview.setUp Domain.form.env', 'set-up', 'env'], locked: null, busy: null, lines: 'Card.env.benefit' },
        // On.
        { title: 'Card.source.title', badge: ['State.on', 'success', null], button: ['Overview.manage Card.source.title', 'manage', 'source'], locked: null, busy: null, lines: null },
        // Needs attention: the reason with the names as one isolated list.
        { title: 'Domain.workers.title', badge: ['State.cause.processes {"names":"\u2068queue\u2069"}', 'warning', null], button: ['Overview.manage Domain.workers.title', 'manage', 'processes'], locked: null, busy: null, lines: null },
        // Error: the answer failed, "Retry".
        { title: 'Card.history.title', badge: ['State.loadFailed', 'danger', null], button: ['Common.retry Card.history.title', 'retry', 'history'], locked: null, busy: null, lines: null },
        // Locked: no badge, the reason as text, "View" (the values do not fit on the card).
        { title: 'Domain.form.zeroDowntime', badge: null, button: ['Ui.view Domain.form.zeroDowntime', 'view', 'zerodowntime'], locked: 'Domain.form.zeroDowntimeAdminOnly', busy: null, lines: null },
        // Loading: a skeleton where the badge goes, no button.
        { title: 'Operations.backupTitle', badge: null, button: null, locked: null, busy: 'true', lines: null },
    ]);
    // No badge is a live region, and nothing else on the cards is one either.
    expect(page.querySelectorAll('.rw-card-grid [role="status"], .rw-card-grid [role="alert"]')).toHaveLength(0);
    expect(items[5].querySelector('[data-rw-loading]')).not.toBeNull();
    // The card is not clickable: the button is.
    await click(items[0].querySelector('article'));
    expect(opened).toEqual([]);
    await click(items[0].querySelector('button'));
    expect(opened).toEqual(['env']);
    // The customer's card "Managed by your administrator" does not say its title twice, and has no button.
    await render(createElement(RegistryCard, { id: 'managed', ctx: customer }));
    const managed = page.querySelector('[data-rw-card-id="managed"]');
    expect([managed.querySelector('h3').textContent, managed.querySelector('[data-rw-locked]'), managed.querySelector('button'), managed.querySelector('.pul-status')])
        .toEqual(['Ui.managedByAdmin', null, null, null]);
});

test('a card whose action cannot be used says why and stays focusable; the danger zone has no badge', async () => {
    const page = await render(createElement('div', null,
        createElement(TaskCard, { cardId: 'deploy', title: 'Deploy a new version', badge: null, action: { id: 'deploy', label: 'Deploy', onClick: () => { throw new Error('clicked'); }, disabledReason: 'A deployment is running.', reasonVisible: true } }),
        createElement(TaskCard, { cardId: 'danger', title: 'Disable or remove', intent: 'danger', lines: ['Stop serving the domain from this application.'], action: { id: 'manage', label: 'Manage', onClick: () => null } })));
    const button = page.querySelector('[data-rw-card="deploy"]');
    expect([button.getAttribute('aria-disabled'), button.hasAttribute('disabled')]).toEqual(['true', false]);
    expect(button.parentElement.querySelector('.rw-reason').textContent).toBe('A deployment is running.');
    await click(button);
    await act(async () => button.focus());
    expect(document.activeElement).toBe(button);
    await act(async () => button.blur());
    await wait(20);
    const danger = page.querySelector('[data-rw-card-id="danger"]');
    expect(danger.className).toContain('rw-task-card--danger');
    expect(danger.querySelector('.pul-status')).toBeNull();
});

// EffectLine, ApplyButton, AlsoChanges ---------------------------------------------------------

test('the effect line: a badge without a role, its notes, and one announcement per change of the level', async () => {
    const said = [];
    const announcer = { announce: text => said.push(text), register: () => () => null };
    const Line = ({ effect }) => createElement(AnnounceContext.Provider, { value: announcer }, createElement(EffectLine, { id: 'fx', effect, notes: effect ? ['Until then ...'] : [] }));
    const live = { level: 'live', intent: 'info', text: 'Applies immediately.' };
    const page = await render(createElement(Line, { effect: null }));
    expect(page.querySelector('#fx')).toBeNull();
    await render(createElement(Line, { effect: live }));
    const line = page.querySelector('#fx');
    expect([line.getAttribute('data-rw-effect'), line.querySelector('.pul-status').getAttribute('role'), line.querySelector('.pul-status').className]).toEqual(['live', null, expect.stringContaining('pul-status--info')]);
    expect(line.querySelector('.rw-effect__note').textContent).toBe('Until then ...');
    // Typing that keeps the level says nothing more.
    await render(createElement(Line, { effect: { ...live, text: 'Applies immediately. ' } }));
    await render(createElement(Line, { effect: { level: 'restart', intent: 'warning', text: 'The application restarts.' } }));
    expect(page.querySelector('#fx .pul-status').className).toContain('pul-status--warning');
    expect(said).toEqual(['Applies immediately.', 'The application restarts.']);
    // A line that is there from the first render is not announced (the drawer keeps it mounted and passes null while clean).
    said.length = 0;
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    await render(createElement(Line, { effect: live }));
    expect(said).toEqual([]);
});

test('the save buttons: two plain buttons, the deployment gate, reasons and one save at a time', async () => {
    const sent = [];
    const Buttons = props => createElement('div', null, createElement(ApplyButton, { onSave: mode => sent.push(mode), describedBy: 'fx', ...props }), createElement('div', { id: 'fx' }, 'effect'));
    let page = await render(createElement(Buttons));
    let buttons = Array.from(page.querySelectorAll('button'));
    expect(buttons.map(button => [button.textContent, button.getAttribute('data-rw-action'), button.className.includes('pul-button--primary'), button.getAttribute('aria-describedby')]))
        .toEqual([['Common.save', 'save', true, 'fx']]);
    await click(buttons[0]);
    expect(sent).toEqual(['auto']);
    // A save that may wait: "Save and restart" and "Save, restart later", both described by the effect line.
    page = await render(createElement(Buttons, { label: 'Save and restart', canDefer: true, deferLabel: 'Save, restart later' }));
    buttons = Array.from(page.querySelectorAll('button'));
    expect(buttons.map(button => [button.textContent, button.getAttribute('data-rw-action'), button.getAttribute('aria-describedby')]))
        .toEqual([['Save and restart', 'save', 'fx'], ['Save, restart later', 'save-later', 'fx']]);
    await click(buttons[1]);
    expect(sent).toEqual(['auto', 'defer']);
    // While a deployment runs: a save without an effect on the process is queued ...
    page = await render(createElement(Buttons, { gate: { open: false, queue: true }, canDefer: true, deferLabel: 'later' }));
    buttons = Array.from(page.querySelectorAll('button'));
    expect(buttons.map(button => [button.textContent, button.getAttribute('data-rw-action')])).toEqual([['Ui.saveAfterDeploy', 'save-queue']]);
    await click(buttons[0]);
    expect(sent).toEqual(['auto', 'defer', 'queue']);
    // ... any other waits, visibly, and cannot be sent.
    page = await render(createElement(Buttons, { label: 'Save and restart', gate: { open: false } }));
    buttons = Array.from(page.querySelectorAll('button'));
    expect([buttons.length, buttons[0].getAttribute('aria-disabled'), buttons[0].hasAttribute('disabled'), page.querySelector('.rw-reason').textContent]).toEqual([1, 'true', false, 'Ui.deployRunning']);
    await click(buttons[0]);
    expect(sent).toHaveLength(3);
    // Nothing to send: the reason is visible next to the primary button.
    page = await render(createElement(Buttons, { disabledReason: 'There are no changes to save.' }));
    expect(page.querySelector('.rw-reason').textContent).toBe('There are no changes to save.');
    // Busy: the clicked button shows the library's loading state and nothing is sent again.
    page = await render(createElement(Buttons, { busy: true }));
    expect(page.querySelector('button').className).toContain('pul-button--loading');
    await click(page.querySelector('button'));
    expect(sent).toHaveLength(3);
});

test('"Also changes": the old and the new value of each proposed field, a tick or the reason', async () => {
    const kept = [];
    const page = await render(createElement(AlsoChanges, {
        proposals: [
            { field: 'startCmd', label: 'Start command', from: './bin/app --port $PORT', to: './bin/app --socket $RUNWAY_SOCKET', required: false, keep: false },
            { field: 'listen', label: 'Listen on', from: 'unix', to: 'tcp', required: true },
        ],
        onKeepChange: (field, keep) => kept.push([field, keep]),
    }));
    const block = page.querySelector('[data-rw-also-changes]');
    expect(named(block.getAttribute('aria-labelledby'))).toBe('Save.alsoChanges');
    const rows = Array.from(block.querySelectorAll('li'));
    expect(rows.map(row => [row.querySelector('del').textContent, row.querySelector('ins').textContent, row.querySelector('del').getAttribute('dir')])).toEqual([
        ['./bin/app --port $PORT', './bin/app --socket $RUNWAY_SOCKET', 'ltr'], ['unix', 'tcp', 'ltr'],
    ]);
    const tick = rows[0].querySelector('input[type="checkbox"]');
    expect(named(tick.getAttribute('aria-describedby'))).toBe('Start command');
    expect(tick.closest('label').textContent).toBe('Save.keepCurrent');
    expect(rows[1].querySelector('input')).toBeNull();
    expect(rows[1].textContent).toContain('Save.required');
    await click(tick);
    expect(kept).toEqual([['startCmd', true]]);
    // Without proposals there is no block.
    await render(createElement(AlsoChanges, { proposals: [], onKeepChange: () => null }));
    expect(document.querySelector('[data-rw-also-changes]')).toBeNull();
});

// CardDrawer -----------------------------------------------------------------------------------

/** A card form as the packages of phase 3 write them: a field of its own and a library field bound by name. */
const HealthForm = ({ values, errors, onChange }) => createElement('div', null,
    createElement('label', { htmlFor: 'f-path' }, 'Health check path'),
    createElement('input', {
        id: 'f-path', name: 'healthPath', value: values.healthPath || '', onChange: () => null,
        ref: node => {
            if (node) {
                node.oninput = event => onChange('healthPath', event.target.value);
            }
        },
    }),
    errors && errors.healthPath ? createElement('div', { 'data-field-error': '' }, Object.values(errors.healthPath).join(' ')) : null,
    createElement(real.FormFieldText, { name: 'healthMatch', label: 'Expected response content' }));
const CARD = { id: 'health', title: 'Domain.status.health', benefit: 'Card.health.benefit', fields: ['healthPath', 'healthMatch'], Form: HealthForm };
const INITIAL = { healthPath: '/healthz', healthMatch: '' };
let closes;
let toasts;
let host;
const Host = ({ open = true, opener = true, ...props }) => {
    const [isOpen, setOpen] = useState(open);
    host = { setOpen };
    return createElement(ToastContext.Provider, { value: { add: toast => toasts.push(toast) } },
        createElement('div', null,
            opener ? createElement('button', { type: 'button', 'data-rw-card': 'health', onClick: () => setOpen(true) }, 'Manage') : null,
            createElement(CardDrawer, {
                card: CARD, isOpen, initial: INITIAL, draftScope: 'test',
                onClose: options => {
                    closes.push(options);
                    setOpen(false);
                },
                ...props,
            })));
};
const drawerOf = () => document.querySelector('.rw-card-drawer');
const footerButtons = () => Array.from(drawerOf().querySelectorAll('.pul-drawer__footer button')).map(button => button.getAttribute('data-rw-action'));
const button = action => drawerOf().querySelector(`.pul-drawer__footer [data-rw-action="${action}"]`);
const field = () => document.getElementById('f-path');
const confirmDialog = () => Array.from(document.querySelectorAll('[role="dialog"]')).find(node => node.textContent.includes('Are you sure you want to close'));

beforeEach(() => {
    closes = [];
    toasts = [];
    host = null;
});

test('the drawer: the library Drawer at the end, the card\'s title and benefit, Runway\'s buttons before the library\'s Cancel', async () => {
    const saves = [];
    await render(createElement(Host, { onSave: request => saves.push(request) }));
    const drawer = drawerOf();
    expect(drawer.className.split(' ')).toEqual(expect.arrayContaining(['pul-drawer', 'pul-drawer--form', 'pul-overlay--right', 'pul-overlay--xs', 'rw-overlay', 'rw-card-drawer']));
    expect(drawer.getAttribute('data-rw-drawer')).toBe('health');
    expect(drawer.querySelector('.pul-drawer__title').textContent).toBe('Domain.status.health');
    expect(drawer.querySelector('.pul-drawer__subtitle').textContent).toBe('Card.health.benefit');
    // The footer: Save, then the library's Cancel; no submit and no apply button of the library.
    expect(footerButtons()).toEqual(['save', 'cancel']);
    expect(button('cancel').textContent).toBe('Cancel');
    expect(button('cancel').className).toContain('rw-target');
    // The form's own content is inside the library form; the card's form got the values.
    expect(drawer.querySelector('form.pul-form .rw-card-drawer__content')).not.toBeNull();
    expect(field().value).toBe('/healthz');
    // Nothing changed: Save says why, visibly, and stays focusable.
    expect([button('save').getAttribute('aria-disabled'), button('save').hasAttribute('disabled')]).toEqual(['true', false]);
    expect(drawer.querySelector('.pul-drawer__footer .rw-reason').textContent).toBe('Save.unchanged');
    // The drawer holds the live region while it is open (the overlay is modal).
    expect(drawer.querySelectorAll('[data-rw-live]')).toHaveLength(1);
    // It opens on its first field.
    await wait(120);
    expect(document.activeElement).toBe(field());
    expect(saves).toEqual([]);
});

test('closing: a clean drawer closes at once; a changed one asks with the library\'s question, also on Esc', async () => {
    await render(createElement(Host, { onSave: () => null }));
    await click(button('cancel'));
    await wait(20);
    expect([closes, confirmDialog()]).toEqual([[{ force: false }], undefined]);

    await act(async () => host.setOpen(true));
    await wait(60);
    await type(field(), '/ready');
    expect(button('save').getAttribute('aria-disabled')).toBe(null);
    await click(button('cancel'));
    await wait(20);
    const question = confirmDialog();
    expect(question).not.toBeUndefined();
    const [stay, leave] = Array.from(question.querySelectorAll('button')).filter(node => /Go Back|Leave/.test(node.textContent));
    expect([stay.textContent, leave.textContent]).toEqual(['Go Back', 'Leave']);
    // "Go Back": the drawer stays, with what was typed.
    await click(stay);
    await wait(320);
    expect([closes.length, field().value]).toEqual([1, '/ready']);
    // Esc asks the same.
    await act(async () => drawerOf().querySelector('.pul-overlay__content').dispatchEvent(new window.KeyboardEvent('keyup', { key: 'Escape', bubbles: true })));
    await wait(20);
    const again = confirmDialog();
    expect(again).not.toBeUndefined();
    // "Leave": the drawer closes; the close is a decision already made (force: the leave guard does not ask again).
    await click(Array.from(again.querySelectorAll('button')).find(node => node.textContent === 'Leave'));
    await wait(20);
    expect(closes).toEqual([{ force: false }, { force: true }]);
});

test('Enter in a field does not save; Ctrl+S and Cmd+S do, through beforeShortcut', async () => {
    const saves = [];
    let allow = false;
    await render(createElement(Host, { onSave: request => {
        saves.push(request);
        return new Promise(() => null);
    }, beforeShortcut: () => allow }));
    await wait(60);
    await type(field(), '/ready');
    // The library form submits on Enter (its hidden submit image): that submit saves nothing.
    const form = drawerOf().querySelector('form.pul-form');
    let submit = null;
    await act(async () => {
        submit = new window.Event('submit', { bubbles: true, cancelable: true });
        form.dispatchEvent(submit);
    });
    expect([saves.length, submit.defaultPrevented, closes.length]).toEqual([0, true, 0]);
    // Ctrl+S: the browser's "Save page" never opens; the confirmation of beforeShortcut says no here ...
    let event = await key(field(), { key: 's', ctrlKey: true });
    await wait(10);
    expect([event.defaultPrevented, saves.length]).toEqual([true, 0]);
    // ... and yes here (Cmd+S on a Mac).
    allow = true;
    event = await key(field(), { key: 's', metaKey: true });
    await wait(10);
    expect([event.defaultPrevented, saves.length]).toEqual([true, 1]);
    expect(saves[0]).toEqual({ values: { healthPath: '/ready', healthMatch: '' }, changed: ['healthPath'], initial: INITIAL, mode: 'auto' });
    // While that save is on its way a second one is not sent.
    await key(field(), { key: 's', ctrlKey: true });
    await wait(10);
    expect(saves).toHaveLength(1);
});

test('a save that went through: the toast in the server\'s words, onSaved, and the drawer closes', async () => {
    const saved = [];
    await render(createElement(Host, { onSave: () => Promise.resolve({ message: 'Saved. The change is in effect.' }), onSaved: result => saved.push(result) }));
    await wait(60);
    await type(field(), '/ready');
    await click(button('save'));
    await wait(30);
    expect(toasts.map(toast => [toast.intent, toast.message])).toEqual([['success', 'Saved. The change is in effect.']]);
    expect(saved).toEqual([{ message: 'Saved. The change is in effect.' }]);
    expect(closes).toEqual([{ force: true }]);
    // Nothing was kept as a draft: the save settled the form.
    expect(hasDraft(draftKey('', 'test', 'card:health'))).toBe(false);
});

test('a save that failed: field errors under the fields, the rest as a notice at the top; the drawer stays open', async () => {
    let failure = null;
    await render(createElement(Host, { onSave: () => Promise.reject(failure) }));
    await wait(60);
    await type(field(), 'ready');
    failure = Object.assign(new Error('x'), { messages: ['Must start with /', 'Too big'], fieldErrors: { healthPath: ['Must start with /'], memoryMb: ['Too big'] }, code: null });
    await click(button('save'));
    await wait(30);
    expect(drawerOf().querySelector('[data-field-error]').textContent).toBe('Must start with /');
    const notice = drawerOf().querySelector('[data-rw-error]');
    expect(notice.textContent).toContain('Common.fixErrors');
    expect(notice.textContent).toContain('Too big');
    expect(notice.textContent).not.toContain('Must start with /');
    expect([closes, toasts]).toEqual([[], []]);
    // A refusal with a code is a sentence of its own.
    failure = Object.assign(new Error('A deployment is running.'), { messages: ['A deployment is running.'], fieldErrors: null, code: 'deployment_running' });
    await click(button('save'));
    await wait(30);
    expect(drawerOf().querySelector('[data-rw-error]').textContent).toBe('A deployment is running.');
    // Anything else: the generic sentence, the message folded under the technical details.
    failure = Object.assign(new Error('helper: exit 3'), { messages: ['helper: exit 3'], fieldErrors: null, code: null });
    await click(button('save'));
    await wait(30);
    const generic = drawerOf().querySelector('[data-rw-error]');
    expect(generic.textContent).toContain('Ui.helperError');
    expect(generic.querySelector('details').textContent).toContain('helper: exit 3');
    expect(closes).toEqual([]);
});

test('client checks: Save waits for valid values, and the field says what is wrong', async () => {
    await render(createElement(Host, { onSave: () => null, validate: values => (values.healthPath.startsWith('/') ? null : { healthPath: 'Must start with /' }) }));
    await wait(60);
    await type(field(), 'ready');
    expect(button('save').getAttribute('aria-disabled')).toBe('true');
    expect(drawerOf().querySelector('.pul-drawer__footer .rw-reason').textContent).toBe('Common.fixErrors');
    expect(drawerOf().querySelector('[data-field-error]').textContent).toBe('Must start with /');
    await type(field(), '/ready');
    expect(button('save').getAttribute('aria-disabled')).toBe(null);
});

test('a locked card opens read-only: the reason, the values and "Close"; no form, no question', async () => {
    await render(createElement(Host, { onSave: () => null, readOnly: { reason: 'Managed by your administrator', items: [{ key: 'memoryMb', label: 'Memory', value: '512 MiB' }] } }));
    const drawer = drawerOf();
    expect(drawer.querySelector('form')).toBeNull();
    expect(drawer.querySelector('[data-rw-readonly]').textContent).toContain('Managed by your administrator');
    expect(drawer.querySelector('.pul-section-item').textContent).toContain('512 MiB');
    await click(drawer.querySelector('[data-rw-action="close"]'));
    await wait(20);
    expect([closes, confirmDialog()]).toEqual([[{ force: false }], undefined]);
});

test('the focus contract: back to the opener, or to the card\'s own button when the opener is gone or never was', async () => {
    // Opened by the card's button: the library returns the focus there.
    await render(createElement(Host, { open: false, onSave: () => null }));
    const own = document.querySelector('[data-rw-card="health"]');
    own.focus();
    await click(own);
    await wait(120);
    expect(document.activeElement).toBe(field());
    await click(button('cancel'));
    await wait(120);
    expect(document.activeElement).toBe(own);

    // Opened by its address: nothing had the focus; afterwards the card's own button has it.
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    document.body.focus();
    await render(createElement(Host, { onSave: () => null }));
    await wait(120);
    await click(button('cancel'));
    await wait(150);
    expect(document.activeElement).toBe(document.querySelector('[data-rw-card="health"]'));

    // Opened by a control that is gone when the drawer closes (a checklist item the save has done).
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    const Checklist = () => {
        const [done, setDone] = useState(false);
        return createElement('div', null,
            done ? null : createElement('button', { type: 'button', 'data-checklist': '', onClick: () => host.setOpen(true) }, 'Set up'),
            createElement(Host, { open: false, onSave: () => Promise.resolve({}), onSaved: () => setDone(true) }));
    };
    await render(createElement(Checklist));
    const item = document.querySelector('[data-checklist]');
    item.focus();
    await click(item);
    await wait(120);
    await type(field(), '/ready');
    await click(button('save'));
    await wait(600);
    expect(document.querySelector('[data-checklist]')).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('[data-rw-card="health"]'));
});

test('a drawer that goes away changed without anybody deciding keeps a draft; opening it again offers it', async () => {
    await render(createElement(Host, { onSave: () => null }));
    await wait(60);
    await type(field(), '/ready');
    // The address changed under the drawer (a Back the browser did not let the leave guard stop).
    await act(async () => host.setOpen(false));
    await wait(350);
    expect(hasDraft(draftKey('', 'test', 'card:health'))).toBe(true);
    await act(async () => host.setOpen(true));
    await wait(60);
    const notice = drawerOf().querySelector('[data-rw-draft]');
    expect(notice).not.toBeNull();
    expect(field().value).toBe('/healthz');
    await click(notice.querySelector('[data-rw-draft-action="restore"]'));
    expect([field().value, button('save').getAttribute('aria-disabled'), drawerOf().querySelector('[data-rw-draft]')]).toEqual(['/ready', null, null]);
    // "Leave" in the library's question is a decision: nothing is kept.
    await click(button('cancel'));
    await wait(20);
    await click(Array.from(confirmDialog().querySelectorAll('button')).find(node => node.textContent === 'Leave'));
    await wait(350);
    expect(hasDraft(draftKey('', 'test', 'card:health'))).toBe(false);
});

test('the slots of the save engine: the effect line describes the buttons, "Also changes" stands before it', async () => {
    const advanced = [];
    await render(createElement(Host, {
        onSave: () => null,
        effect: state => createElement(EffectLine, { id: state.effectId, effect: state.dirty ? { level: 'restart', intent: 'warning', text: 'The application restarts.' } : null }),
        alsoChanges: state => (state.dirty ? createElement(AlsoChanges, { proposals: [{ field: 'startCmd', label: 'Start command', from: 'a', to: 'b' }], onKeepChange: () => null }) : null),
        apply: state => ({ label: 'Save and restart', canDefer: state.dirty, deferLabel: 'Save, restart later' }),
        onOpenAdvanced: options => advanced.push(options),
    }));
    await wait(60);
    expect(drawerOf().querySelector('[data-rw-effect]')).toBeNull();
    await click(drawerOf().querySelector('[data-rw-action="open-advanced"]'));
    expect(advanced).toEqual([{ dirty: false, saved: false, discarded: false }]);
    await type(field(), '/ready');
    const effect = drawerOf().querySelector('[data-rw-effect]');
    expect(effect.closest('form .rw-card-drawer__effect')).not.toBeNull();
    expect(footerButtons()).toEqual(['save', 'save-later', 'cancel']);
    expect([button('save').textContent, button('save').getAttribute('aria-describedby'), button('save-later').getAttribute('aria-describedby')])
        .toEqual(['Save and restart', effect.id, effect.id]);
    const also = drawerOf().querySelector('[data-rw-also-changes]');
    expect(Boolean(also.compareDocumentPosition(effect) & window.Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    // With unsaved changes "Open in Advanced" asks first (section 6.1): "Stay" keeps the drawer as it is.
    const question = () => document.querySelector('[data-rw-mode-question]');
    const answer = name => click(question().closest('[role="dialog"]').querySelector(`[data-rw-confirm="${name}"]`));
    await click(drawerOf().querySelector('[data-rw-action="open-advanced"]'));
    expect([advanced.length, question().closest('[role="dialog"]').textContent.indexOf('Confirm.mode.title') !== -1]).toEqual([1, true]);
    expect(Array.from(question().closest('[role="dialog"]').querySelectorAll('[data-rw-confirm]')).map(node => node.getAttribute('data-rw-confirm')))
        .toEqual(['stay', 'discard', 'save']);
    await answer('stay');
    expect([question(), advanced.length, field().value]).toEqual([null, 1, '/ready']);
    // "Discard": the drawer goes to the Advanced mode without the changes, and keeps no draft.
    await click(drawerOf().querySelector('[data-rw-action="open-advanced"]'));
    await answer('discard');
    expect(advanced).toEqual([{ dirty: false, saved: false, discarded: false }, { dirty: true, saved: false, discarded: true }]);
    expect(hasDraft(draftKey('', 'test', 'card:health'))).toBe(false);
});

test('"Open in Advanced" with unsaved changes: "Save" sends what the primary button would and switches once the save went through', async () => {
    const advanced = [];
    const sent = [];
    let finish = null;
    await render(createElement(Host, {
        onSave: request => {
            sent.push(request.mode);
            return new Promise(resolve => {
                finish = resolve;
            });
        },
        apply: () => ({ label: 'Save and restart' }),
        onOpenAdvanced: options => advanced.push(options),
    }));
    await wait(60);
    await type(field(), '/ready');
    await click(drawerOf().querySelector('[data-rw-action="open-advanced"]'));
    const dialog = document.querySelector('[data-rw-mode-question]').closest('[role="dialog"]');
    await click(dialog.querySelector('[data-rw-confirm="save"]'));
    expect([sent, advanced]).toEqual([['auto'], []]);
    // The question stays while the save runs (review of WP3.1): Stay and Discard are disabled and do nothing.
    expect(document.querySelector('[data-rw-mode-question]')).not.toBeNull();
    expect(['stay', 'discard'].map(name => dialog.querySelector(`[data-rw-confirm="${name}"]`).disabled)).toEqual([true, true]);
    await click(dialog.querySelector('[data-rw-confirm="stay"]'));
    expect(document.querySelector('[data-rw-mode-question]')).not.toBeNull();
    await act(async () => finish({ message: 'Saved.' }));
    await wait(20);
    expect(advanced).toEqual([{ dirty: true, saved: true, discarded: false }]);
    expect(document.querySelector('[data-rw-mode-question]')).toBeNull();
});

test('"Open in Advanced", "Save" and a failed save: the question goes, the drawer stays with its error and nothing switches', async () => {
    const advanced = [];
    let fail = null;
    await render(createElement(Host, {
        onSave: () => new Promise((resolve, reject) => {
            fail = reject;
        }),
        apply: () => ({ label: 'Save and restart' }),
        onOpenAdvanced: options => advanced.push(options),
    }));
    await wait(60);
    await type(field(), '/ready');
    await click(drawerOf().querySelector('[data-rw-action="open-advanced"]'));
    await click(document.querySelector('[data-rw-mode-question]').closest('[role="dialog"]').querySelector('[data-rw-confirm="save"]'));
    expect(document.querySelector('[data-rw-mode-question]')).not.toBeNull();
    await act(async () => fail(new Error('The port is taken.')));
    await wait(20);
    expect([advanced, document.querySelector('[data-rw-mode-question]')]).toEqual([[], null]);
    expect(drawerOf().textContent).toContain('The port is taken.');
});

test('"Open in Advanced" without anything to send: the question has no "Save"', async () => {
    const advanced = [];
    await render(createElement(Host, {
        onSave: () => Promise.resolve({}),
        validate: values => (values.healthPath === 'bad' ? { healthPath: 'Not a path' } : {}),
        onOpenAdvanced: options => advanced.push(options),
    }));
    await wait(60);
    await type(field(), 'bad');
    await click(drawerOf().querySelector('[data-rw-action="open-advanced"]'));
    const dialog = document.querySelector('[data-rw-mode-question]').closest('[role="dialog"]');
    expect(Array.from(dialog.querySelectorAll('[data-rw-confirm]')).map(node => node.getAttribute('data-rw-confirm'))).toEqual(['stay', 'discard']);
});

test('?card= is one history entry: opening pushes it, a save goes back over it, and changes count as unsaved for the leave guard', async () => {
    await act(async () => root.unmount());
    opened.close();
    opened = page({ url: `http://localhost${BASENAME}/domain?site_id=1` });
    root = createRoot(document.getElementById('root'));
    const Page = () => {
        const drawer = useCardParam(URL_PARAMS.domain);
        return createElement('div', null,
            createElement('button', { type: 'button', 'data-rw-card': 'health', onClick: () => drawer.open('health') }, 'Manage'),
            createElement(CardDrawer, { card: CARD, isOpen: drawer.card === 'health', initial: INITIAL, onClose: drawer.close, onSave: () => Promise.resolve({}) }));
    };
    const Routed = withRunwayRouter(Page);
    await render(createElement(Routed));
    // As ui/LeaveGuard.js does on a page.
    const uninstall = leaveGuard.install(window);
    const start = window.history.length;
    await click(document.querySelector('[data-rw-card="health"]'));
    await wait(60);
    expect([window.location.search, window.history.length - start]).toEqual(['?site_id=1&card=health', 1]);
    const target = new URL(`http://localhost${BASENAME}/domain?site_id=1`);
    expect(leaveGuard.free(target)).toBe(true);
    await type(field(), '/ready');
    // Taking the drawer away now would lose what was typed: Back and every link ask (lib/useLeaveGuard.js).
    expect(leaveGuard.free(target)).toBe(false);
    const step = historyStep();
    await click(button('save'));
    await act(async () => {
        await step;
    });
    await wait(400);
    expect([window.location.search, leaveGuard.asking(), leaveGuard.free(target), drawerOf(), window.history.state.idx]).toEqual(['?site_id=1', false, true, null, 0]);
    uninstall();
});

// The repair of WP1.7 (the review of 2026-12-15) ------------------------------------------------

/** The drawer's live region, heard: the announcer of a page around the Host. */
let said;
const voiced = props => createElement(AnnounceContext.Provider, { value: { announce: text => { said.push(text); return () => null; }, register: () => () => null } }, createElement(Host, props));
const escape = () => act(async () => drawerOf().querySelector('.pul-overlay__content').dispatchEvent(new window.KeyboardEvent('keyup', { key: 'Escape', bubbles: true })));
const leave = element => act(async () => {
    element.focus();
    element.blur();
});
const shownErrors = () => Array.from(drawerOf().querySelectorAll('[data-field-error], .pul-form-field__error')).map(node => node.textContent.trim()).filter(Boolean);

beforeEach(() => {
    said = [];
});

test('Ctrl+S sends what the primary button sends: the queue of the deployment gate as well', async () => {
    const saves = [];
    await render(createElement(Host, { onSave: request => {
        saves.push(request.mode);
        return new Promise(() => null);
    }, apply: () => ({ gate: { open: false, queue: true } }) }));
    await wait(60);
    await type(field(), '/ready');
    expect(button('save-queue')).not.toBeNull();
    const event = await key(field(), { key: 's', ctrlKey: true });
    await wait(20);
    expect([event.defaultPrevented, saves]).toEqual([true, ['queue']]);
    expect(primaryMode('restart', { open: false, queue: true })).toBe('queue');
    expect([primaryMode('restart', { open: true }), primaryMode(undefined, null), primaryMode('auto', { open: false })]).toEqual(['restart', 'auto', 'auto']);
});

test('a server error under a field goes when the field changes; the notice keeps only what belongs to no field here', async () => {
    let failure = null;
    await render(createElement(Host, { onSave: () => Promise.reject(failure) }));
    await wait(60);
    await type(field(), 'ready');
    failure = Object.assign(new Error('x'), { messages: ['Must start with /', 'Too big'], fieldErrors: { healthPath: ['Must start with /'], memoryMb: ['Too big'] }, code: null });
    await click(button('save'));
    await wait(30);
    expect(shownErrors()).toEqual(['Must start with /']);
    expect(drawerOf().querySelector('[data-rw-error]').textContent).toContain('Common.fixErrors');
    // Section 8.3: the error of a field clears when the field changes; nothing is highlighted any more.
    await type(field(), '/ready');
    await wait(20);
    expect(shownErrors()).toEqual([]);
    const notice = drawerOf().querySelector('[data-rw-error]');
    expect([notice.textContent.includes('Common.fixErrors'), notice.textContent.includes('Too big')]).toEqual([false, true]);
    // Errors of this drawer's fields only: the notice goes with the last of them.
    failure = Object.assign(new Error('x'), { messages: ['Must start with /'], fieldErrors: { healthPath: ['Must start with /'] }, code: null });
    await type(field(), 'ready');
    await click(button('save'));
    await wait(30);
    expect(drawerOf().querySelector('[data-rw-error]').textContent).toBe('Common.fixErrors');
    await type(field(), 'ready2');
    await wait(20);
    expect([shownErrors(), drawerOf().querySelector('[data-rw-error]')]).toEqual([[], null]);
    // Errors of fields elsewhere only: nothing here is highlighted, so the notice does not say so.
    failure = Object.assign(new Error('x'), { messages: ['Too big'], fieldErrors: { memoryMb: ['Too big'] }, code: null });
    await click(button('save'));
    await wait(30);
    expect(drawerOf().querySelector('[data-rw-error]').textContent).toBe('Too big');
});

test('splitErrors: the title names highlighted fields only while there are some', () => {
    const toForm = error => formErrors(error);
    const failure = Object.assign(new Error('x'), { messages: ['a', 'b'], fieldErrors: { healthPath: ['a'], memoryMb: ['b'] }, code: null });
    expect(splitErrors(failure, ['healthPath'], toForm)).toEqual({ fields: { healthPath: expect.any(Object) }, inForm: true, notice: { error: null, text: 'b' }, title: 'Common.fixErrors' });
    expect(splitErrors(failure, ['healthPath'], toForm, ['healthPath'])).toEqual({ fields: {}, inForm: false, notice: { error: null, text: 'b' }, title: null });
    expect(splitErrors(failure, ['healthPath', 'memoryMb'], toForm, ['healthPath', 'memoryMb'])).toEqual({ fields: {}, inForm: false, notice: null, title: null });
    expect(splitErrors(failure, [], toForm).title).toBe(null);
});

test('a save on its way keeps the drawer: no question about losing it, Cancel says why, one close and one toast when it is done', async () => {
    let finish = null;
    const saved = [];
    await render(voiced({ onSave: () => new Promise(resolve => {
        finish = resolve;
    }), onSaved: result => saved.push(result) }));
    await wait(60);
    await type(field(), '/ready');
    await click(button('save'));
    await wait(20);
    // Cancel cannot be used and says why; a click and Esc close nothing and ask nothing.
    expect([button('cancel').getAttribute('aria-disabled'), button('cancel').hasAttribute('disabled')]).toEqual(['true', false]);
    await click(button('cancel'));
    await escape();
    await wait(20);
    expect([confirmDialog(), closes, said.filter(text => text === 'Save.inProgress').length]).toEqual([undefined, [], 1]);
    await key(field(), { key: 's', ctrlKey: true });
    expect(said.filter(text => text === 'Save.inProgress').length).toBe(2);
    await act(async () => finish({ message: 'Saved.' }));
    await wait(30);
    expect([closes, toasts.map(toast => toast.message), saved]).toEqual([[{ force: true }], ['Saved.'], [{ message: 'Saved.' }]]);
    expect(hasDraft(draftKey('', 'test', 'card:health'))).toBe(false);
});

test('Back during a save: the drawer goes without a question, the result comes as a toast, onClose is not called again', async () => {
    let finish = null;
    let fail = null;
    const saved = [];
    await render(createElement(Host, { onSave: () => new Promise((resolve, reject) => {
        finish = resolve;
        fail = reject;
    }), onSaved: result => saved.push(result) }));
    await wait(60);
    await type(field(), '/ready');
    await click(button('save'));
    await wait(20);
    // The save is not unsaved work: the leave guard lets the address change without asking.
    expect(leaveGuard.isDirty()).toBe(false);
    await act(async () => host.setOpen(false));
    await wait(350);
    await act(async () => finish({ message: 'Saved.' }));
    await wait(30);
    expect([closes, toasts.map(toast => [toast.intent, toast.message]), saved]).toEqual([[], [['success', 'Saved.']], [{ message: 'Saved.' }]]);
    expect(hasDraft(draftKey('', 'test', 'card:health'))).toBe(false);
    // Opened again: the saved values, nothing to restore.
    await act(async () => host.setOpen(true));
    await wait(60);
    expect([field().value, drawerOf().querySelector('[data-rw-draft]')]).toEqual(['/ready', null]);

    // A failure after the drawer went: a toast, and the values wait as a draft that the next opening offers.
    await type(field(), '/broken');
    await click(button('save'));
    await wait(20);
    await act(async () => host.setOpen(false));
    await wait(350);
    await act(async () => fail(Object.assign(new Error('A deployment is running.'), { messages: ['A deployment is running.'], code: 'deployment_running' })));
    await wait(30);
    expect([closes, toasts.slice(1).map(toast => [toast.intent, toast.message])]).toEqual([[], [['danger', 'A deployment is running.']]]);
    expect(hasDraft(draftKey('', 'test', 'card:health'))).toBe(true);
    await act(async () => host.setOpen(true));
    await wait(60);
    expect(drawerOf().querySelector('[data-rw-draft]')).not.toBeNull();
});

test('the bar rule is measured again when the effect line and "Save, restart later" come: 390x844, a clean drawer, then a change', async () => {
    // jsdom lays nothing out: the heights of a phone, as the panel measured them (review of WP1.7).
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
    let grow = 0;
    window.HTMLElement.prototype.getBoundingClientRect = function rect() {
        let height = 0;
        if (this.tagName === 'FOOTER') {
            height = this.querySelectorAll('button').length * 70 + grow;
        } else if (this.classList.contains('rw-card-drawer__effect')) {
            height = this.textContent ? 65 : 0;
        }
        return { top: 0, left: 0, right: 390, bottom: height, width: 390, height, x: 0, y: 0 };
    };
    // A ResizeObserver to call by hand (the library's own sections use one as well).
    const observers = [];
    const Observer = class {
        constructor(callback) {
            this.callback = callback;
            this.elements = [];
            observers.push(this);
        }

        observe(element) {
            this.elements.push(element);
        }

        unobserve(element) {
            this.elements = this.elements.filter(item => item !== element);
        }

        disconnect() {
            this.elements = [];
        }
    };
    window.ResizeObserver = Observer;
    globalThis.ResizeObserver = Observer;
    const ours = () => observers.find(observer => observer.elements.some(element => element.tagName === 'FOOTER'));
    const resized = entries => ours().callback(entries);
    const flat = () => drawerOf().className.includes('rw-card-drawer--flat');
    await render(createElement(Host, {
        onSave: () => null,
        effect: state => createElement(EffectLine, { id: state.effectId, effect: state.dirty ? { level: 'restart', intent: 'warning', text: 'The application restarts.' } : null }),
        apply: state => ({ label: 'Save and restart', canDefer: state.dirty, deferLabel: 'Save, restart later' }),
    }));
    await wait(60);
    // Clean: Save and Cancel (140 px) stay under a quarter of the window (211 px): the bars stick.
    expect([flat(), footerButtons()]).toEqual([false, ['save', 'cancel']]);
    expect(ours().elements.map(element => element.tagName)).toEqual(['FOOTER', 'DIV']);
    // The first change brings the effect line and a third button: 275 px, so both scroll with the content.
    await type(field(), '/ready');
    expect([flat(), footerButtons()]).toEqual([true, ['save', 'save-later', 'cancel']]);
    // Back to the stored value: they stick again.
    await type(field(), '/healthz');
    expect(flat()).toBe(false);
    // A footer that grows without a render of the drawer (a wrapped label, a font): the observer measures.
    grow = 100;
    await act(async () => resized([]));
    expect(flat()).toBe(true);
    grow = 0;
    await act(async () => resized([]));
    expect(flat()).toBe(false);
    expect([barsTooTall(field(), null, true), BAR_SLACK]).toEqual([false, 8]);
    delete globalThis.ResizeObserver;
});

test('flat bars make the drawer\'s body static once, and never the drawer\'s box: it keeps the width the library gives it (review of WP2.3)', () => {
    // The library's layout as the panel has it: the dialog (the drawer's box, a flex item of the
    // overlay's row, which scrolls) around a column whose body scrolls on its own.
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.style.overflowY = 'auto';
    box.style.flex = '0 1 510px';
    const column = document.createElement('div');
    column.style.maxHeight = '100%';
    const body = document.createElement('div');
    body.style.overflowY = 'auto';
    const content = document.createElement('div');
    body.appendChild(content);
    column.appendChild(body);
    box.appendChild(column);
    document.body.appendChild(box);
    // The hook calls it after every render of a low window: the body stays the one static scroller.
    staticBars(content, true);
    staticBars(content, true);
    staticBars(content, true);
    expect(Array.from(document.querySelectorAll('[data-rw-static-scroller]'))).toEqual([body]);
    expect([body.style.overflow, body.style.flex !== '', column.style.maxBlockSize]).toEqual(['visible', true, 'none']);
    expect([box.style.overflowY, box.style.flex, box.hasAttribute('data-rw-static-scroller')]).toEqual(['auto', '0 1 510px', false]);
    // Back to the library's layout.
    staticBars(content, false);
    expect([body.style.overflow, body.style.flex, column.style.maxBlockSize, document.querySelectorAll('[data-rw-static-scroller]').length]).toEqual(['', '', '', 0]);
    // A body that does not scroll on its own: the box is left as it is.
    body.style.overflowY = '';
    staticBars(content, true);
    expect([box.style.overflowY, box.style.flex, document.querySelectorAll('[data-rw-static-scroller]').length]).toEqual(['auto', '0 1 510px', 0]);
    box.remove();
});

/** Both fields of the card as fields of their own, with their errors (the library's field scrolls itself into view, which jsdom cannot). */
const OwnFields = ({ values, errors, onChange }) => createElement('div', null, ['healthPath', 'healthMatch'].map(name => createElement('div', { key: name },
    createElement('input', {
        id: name === 'healthPath' ? 'f-path' : 'f-match', name, value: values[name] || '', onChange: () => null,
        ref: node => {
            if (node) {
                node.oninput = event => onChange(name, event.target.value);
            }
        },
    }),
    errors && errors[name] ? createElement('div', { 'data-field-error': '' }, Object.values(errors[name]).join(' ')) : null)));

test('the effect line takes the background of the drawer around it (the dark theme paints the drawer in a colour of its own)', () => {
    document.body.innerHTML = '<div id="drawer" style="background-color: rgb(236, 236, 236)"><div><div id="bar"></div></div></div><div id="alone"></div>';
    const bar = document.getElementById('bar');
    matchBackground(bar);
    expect(bar.style.backgroundColor).toBe('rgb(236, 236, 236)');
    const alone = document.getElementById('alone');
    alone.style.backgroundColor = 'rgb(1, 2, 3)';
    matchBackground(alone);
    expect(alone.style.backgroundColor).toBe('');
    expect(() => matchBackground(null)).not.toThrow();
});

test('the checks of validate show on a field that was typed in or left, or after a save was tried; not on a drawer that was only opened', async () => {
    await render(voiced({ card: { ...CARD, Form: OwnFields }, onSave: () => null, validate: values => (values.healthMatch ? null : { healthMatch: 'Enter the expected content.' }) }));
    await wait(60);
    // Opened: the stored value is empty, but nobody has done anything yet.
    expect(shownErrors()).toEqual([]);
    expect(drawerOf().querySelector('.pul-drawer__footer .rw-reason').textContent).toBe('Save.unchanged');
    // Ctrl+S with nothing to send says why.
    await key(field(), { key: 's', ctrlKey: true });
    expect(said).toEqual(['Save.unchanged']);
    // Leaving the field: its error shows (section 4.5).
    const match = drawerOf().querySelector('input[name="healthMatch"]');
    await leave(match);
    await wait(20);
    expect(shownErrors()).toEqual(['Enter the expected content.']);
    // (React's input polyfill of old browsers, which this jsdom page has, wants a focused field for key events.)
    await act(async () => field().focus());
    // Ctrl+S says what stops the save.
    await type(field(), '/ready');
    await key(field(), { key: 's', ctrlKey: true });
    expect(said).toEqual(['Save.unchanged', 'Common.fixErrors']);

    // Opened again without a touch: nothing shows; a change of another field does not show the error of a
    // field nobody reached (section 4.5), a click on the unavailable Save does (the library swallows it: nothing is sent).
    await click(button('cancel'));
    await wait(20);
    const question = confirmDialog();
    await click(Array.from(question.querySelectorAll('button')).find(node => node.textContent === 'Leave'));
    await wait(350);
    await act(async () => host.setOpen(true));
    await wait(60);
    expect(shownErrors()).toEqual([]);
    await type(field(), '/ready');
    expect(shownErrors()).toEqual([]);
    expect(drawerOf().querySelector('.pul-drawer__footer .rw-reason').textContent).toBe('Common.fixErrors');
    await click(button('save'));
    await wait(20);
    expect(shownErrors()).toEqual(['Enter the expected content.']);
});

test('Ctrl+S in a read-only drawer opens no "Save page"; a confirmation that fails saves nothing', async () => {
    await render(createElement(Host, { onSave: () => null, readOnly: { reason: 'Managed by your administrator', items: [] } }));
    await wait(60);
    const event = await key(drawerOf().querySelector('[data-rw-action="close"]'), { key: 's', ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);

    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    const saves = [];
    await render(createElement(Host, { onSave: request => saves.push(request), beforeShortcut: () => Promise.reject(new Error('dialog failed')) }));
    await wait(60);
    await type(field(), '/ready');
    await key(field(), { key: 's', ctrlKey: true });
    await wait(20);
    expect(saves).toEqual([]);
});

test('another card in the open drawer starts from its own stored values', async () => {
    await render(createElement(Host, { onSave: () => null }));
    await wait(60);
    await type(field(), '/typed-for-health');
    const other = { ...CARD, id: 'web', title: 'Card.web.title' };
    await render(createElement(Host, { onSave: () => null, card: other, initial: { healthPath: '/other', healthMatch: '' } }));
    await wait(30);
    expect([drawerOf().getAttribute('data-rw-drawer'), field().value, button('save').getAttribute('aria-disabled')]).toEqual(['web', '/other', 'true']);
});

test('the spinner is on the button whose save runs: after a failed "Save, restart later", Ctrl+S runs the primary one', async () => {
    let calls = 0;
    await render(createElement(Host, {
        onSave: () => {
            calls += 1;
            return calls === 1 ? Promise.reject(Object.assign(new Error('No.'), { messages: ['No.'], code: 'refused' })) : new Promise(() => null);
        },
        apply: () => ({ label: 'Save and restart', canDefer: true, deferLabel: 'Save, restart later' }),
    }));
    await wait(60);
    await type(field(), '/ready');
    await click(button('save-later'));
    await wait(30);
    await key(field(), { key: 's', ctrlKey: true });
    await wait(20);
    expect([button('save').className.includes('pul-button--loading'), button('save-later').className.includes('pul-button--loading')]).toEqual([true, false]);
});

test('"Also changes" names the current and the new value for screen readers (del and ins are not said by default)', async () => {
    const page = await render(createElement(AlsoChanges, { proposals: [{ field: 'startCmd', label: 'Start command', from: 'a', to: 'b' }], onKeepChange: () => null }));
    const change = page.querySelector('.rw-also__change');
    expect(Array.from(change.children).map(node => [node.tagName, node.className, node.textContent])).toEqual([
        ['SPAN', 'rw-visually-hidden', 'Save.currentValue'], ['DEL', 'rw-also__from rw-code', 'a'], ['SPAN', 'rw-visually-hidden', 'Save.newValue'], ['INS', 'rw-also__to rw-code', 'b'],
    ]);
});
