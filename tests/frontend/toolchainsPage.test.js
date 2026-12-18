// Copyright 2026 Taiizor. Licensed under the MIT License.

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { clone, demo, ZIG } from './fixtures';
import { sdkMock } from './sdk-mock';
import { BASENAME, withRouter } from './testRouter';

// Toolchains (docs/UI-REDESIGN.md section 3.6, WP2.4) on the stand-ins of the SDK and its router:
// one row per runtime, ?runtime= opens one, the install drawer as ?task=install with its default
// version and the rule of a typed one, the update of a channel from its row, the removal of a
// version and of one that applications use, the job that blocks them.
const toasts = [];
mock.module('@plesk/plesk-ext-sdk', () => sdkMock({
    withRouter,
    // A text with parameters shows them, so that a test can read which version a title names.
    Translate: ({ content, params }) => createElement('span', null, params && Object.keys(params).length ? `${content} ${JSON.stringify(params)}` : content),
    withStatusMessages: Component => props => createElement(Component, {
        statusMessages: { add: toast => { toasts.push(toast); return `toast-${toasts.length}`; }, remove: () => null },
        ...props,
    }),
}));
const { default: Toolchains } = await import('../../src/frontend/Toolchains');
const { resetJobMemory } = await import('../../src/frontend/lib/adminJob');
const { leaveGuard } = await import('../../src/frontend/lib/useLeaveGuard');
const { succeededText } = await import('../../src/frontend/ui/JobDrawer');

const original = {
    window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};
let dom;
let root;

const open = path => {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: `http://localhost${BASENAME}${path}` });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    // React took the input polyfill of old browsers when it was loaded (before any DOM): it calls attachEvent().
    dom.window.HTMLElement.prototype.attachEvent = () => null;
    dom.window.HTMLElement.prototype.detachEvent = () => null;
    root = createRoot(document.getElementById('root'));
};

beforeEach(() => {
    toasts.length = 0;
    resetJobMemory();
});

afterEach(async () => {
    await act(async () => root.unmount());
    leaveGuard.reset();
    dom.window.close();
    Object.assign(globalThis, original);
});

const success = data => ({ status: 'success', data });
/** Stubs fetch(): a GET is answered by the function of its path with the query; a POST waits until the test answers it. */
const serve = gets => {
    const posts = [];
    const asked = [];
    const reply = json => ({ status: 200, text: () => Promise.resolve(JSON.stringify(json)) });
    globalThis.fetch = (address, init) => {
        const full = address.slice(address.indexOf('/api/') + 5);
        const path = full.replace(/\?.*$/, '');
        if (init.method === 'POST') {
            return new Promise(resolve => {
                posts.push({ path, body: JSON.parse(init.body), answer: json => resolve(reply(json)) });
            });
        }
        asked.push(full);
        const query = Object.fromEntries(new URLSearchParams(full.indexOf('?') === -1 ? '' : full.slice(full.indexOf('?') + 1)));
        return Promise.resolve(gets[path] ? gets[path](query) : success(null)).then(reply);
    };
    return { posts, asked };
};
/** The installable versions of a runtime as api/toolchains?runtime=<key> answers them. */
const available = (key, list, error = null) => success({ runtimes: { [key]: { installed: [], available: list, availableError: error, inUse: {}, toolchainKind: 'managed' } } });
const RUST = [
    { id: 'stable', label: 'stable (1.83.0)' }, { id: 'beta', label: 'beta' }, { id: 'nightly', label: 'nightly' }, { id: '1.83.0', label: '1.83.0' },
];
const GO = [{ id: '1.28rc1', label: 'Go 1.28rc1' }, { id: '1.27.5', label: 'Go 1.27.5' }, { id: '1.27.4', label: 'Go 1.27.4' }];
/** api/context with the invented runtime and the commands of Ruby's "How to add". */
const context = () => {
    const value = clone(demo.admin.context);
    value.runtimes.push(clone(ZIG));
    value.runtimes.forEach(meta => {
        meta.install_commands = meta.key === 'ruby' ? ['plesk bin extension --install ruby', 'apt-get install ruby-full ruby-dev'] : [];
    });
    return value;
};
/** api/toolchains of the demo data with `edit` applied to a copy. */
const toolchains = (edit = null) => {
    const value = clone(demo.admin.toolchains);
    if (edit) {
        edit(value.runtimes);
    }
    return value;
};
const job = state => ({
    state, title: 'Install Rust 1.82.0', title_key: 'install', title_params: { runtime: 'Rust', version: '1.82.0' }, queued_at: '2026-12-16T10:00:00+00:00',
    started_at: '2026-12-16T10:00:01+00:00', finished_at: null, message: null, log: '',
});
const ANSWERS = {
    context: () => success(context()),
    toolchains: query => {
        if (query.runtime === 'rust') {
            return available('rust', RUST);
        }
        if (query.runtime === 'go') {
            return available('go', GO);
        }
        if (query.runtime) {
            return available(query.runtime, []);
        }
        return success(toolchains());
    },
    job: () => success({ ...demo.admin.toolchains.job, log: '' }),
};
const settle = async () => {
    for (let round = 0; round < 5; round += 1) {
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    }
};
const click = async element => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));
    await settle();
};
const type = async (element, value) => {
    await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
        element.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await settle();
};
const choose = async (select, value) => {
    await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(select, value);
        select.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await settle();
};
const answerPost = async (server, path, json) => {
    const post = server.posts.filter(item => item.path === path).pop();
    await act(async () => {
        post.answer(json);
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    await settle();
    return post;
};
const page = () => document.getElementById('root');
/** The text of a node without the isolation marks around names (lib/format.js isolate()). */
const text = node => node.textContent.replace(/[\u2068\u2069]/g, '');
const row = key => page().querySelector(`[data-rw-runtime-row="${key}"]`);
const toggle = key => page().querySelector(`[data-rw-runtime="${key}"]`);
const install = () => page().querySelector('.rw-tc-install');
const progress = () => page().querySelector('.rw-progress');
const dialog = () => page().querySelector('[role="dialog"]');
/** The text field of "Other version or channel" (the stand-in of the library's Input renders a bare input). */
const customField = () => {
    const fields = install().querySelectorAll('.rw-tc-field');
    return fields.length > 1 ? fields[1].querySelector('input') : null;
};
const search = () => Object.fromEntries(new URLSearchParams(window.location.search));
const showPage = async (path = '/toolchains', gets = {}) => {
    open(path);
    const server = serve({ ...ANSWERS, ...gets });
    await act(async () => root.render(createElement(Toolchains, { baseUrl: BASENAME })));
    await settle();
    return server;
};

test('one row per runtime of api/context, an invented one too; ?runtime=go opens Go with its version, location and "Used by" as links to the home', async () => {
    const server = await showPage('/toolchains?runtime=go');
    // The installed versions only: the installable ones are read when the drawer needs them.
    expect(server.asked.filter(path => path.indexOf('toolchains') === 0)).toEqual(['toolchains?available=0']);
    const keys = Array.from(page().querySelectorAll('[data-rw-runtime-row]')).map(node => node.getAttribute('data-rw-runtime-row'));
    expect(keys).toEqual(context().runtimes.map(meta => meta.key));
    expect(keys).toContain('zig');
    // One row open, as the address says; the others are closed, their bodies hidden.
    expect(keys.filter(key => toggle(key).getAttribute('aria-expanded') === 'true')).toEqual(['go']);
    expect(page().querySelector(`#${toggle('go').getAttribute('aria-controls')}`).hidden).toBe(false);
    expect(page().querySelector(`#${toggle('rust').getAttribute('aria-controls')}`).hidden).toBe(true);
    // The facts: installed and used, the use a link to the home filtered by the runtime.
    expect(text(row('go'))).toContain('Toolchains.installedCount {"count":"1"}');
    expect(row('go').querySelector('[data-rw-action="used-by"]').getAttribute('href')).toBe('/overview?runtime=go');
    expect(text(row('zig'))).toContain('Toolchains.installedCount {"count":"0"}');
    expect(row('zig').querySelector('[data-rw-action="used-by"]')).toBeNull();
    expect(text(row('zig'))).toContain('Toolchains.usedBy {"count":"0"}');
    expect(text(row('binary'))).toContain('Toolchains.noToolchain');
    expect(row('binary').querySelector('[data-rw-action="add-version"]')).toBeNull();
    // The version: its name, its copyable location and its use, a link to the home filtered by that toolchain.
    const version = row('go').querySelector('[data-rw-version="1.27.4"]');
    expect(text(version)).toContain('Go 1.27.4');
    expect(text(version)).toContain('/opt/runway/go/1.27.4');
    const used = version.querySelector('[data-rw-action="used-by"]');
    expect(used.getAttribute('href')).toBe('/overview?runtime=go&toolchain=1.27.4');
    expect(text(used)).toBe('Toolchains.usedBy {"count":"1"}');
    // The repeated controls carry their object: the version's name, the runtime's name.
    const name = version.querySelector('.rw-tc-version__label').id;
    expect(used.getAttribute('aria-labelledby').split(' ')).toEqual([used.id, name]);
    const remove = version.querySelector('[data-rw-action="remove-version"]');
    expect(remove.getAttribute('aria-labelledby').split(' ')).toEqual([remove.id, name]);
    expect(version.querySelector('[data-rw-action="copy"]').getAttribute('aria-labelledby').split(' ')[1]).toBe(name);
    expect(version.querySelector('[data-rw-action="update-version"]')).toBeNull();
    const add = row('go').querySelector('[data-rw-action="add-version"]');
    expect(add.getAttribute('aria-labelledby').split(' ')[1]).toBe(row('go').querySelector('.rw-tc-runtime__name').id);
    // Opening another row replaces the address; closing the open one empties it.
    await click(toggle('php'));
    expect(search()).toEqual({ runtime: 'php' });
    expect(toggle('php').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('go').getAttribute('aria-expanded')).toBe('false');
    // PHP's versions come from Plesk: no Remove, and how to add one.
    expect(row('php').querySelectorAll('[data-rw-version]')).toHaveLength(2);
    expect(row('php').querySelector('[data-rw-action="remove-version"]')).toBeNull();
    expect(row('php').querySelector('[data-rw-howto="php"]')).not.toBeNull();
    await click(toggle('php'));
    expect(search()).toEqual({});
});

test('?task=install&runtime=rust opens the drawer on the newest stable version; a typed version follows the rule; Install starts the job, whose drawer takes its place', async () => {
    let running = null;
    const server = await showPage('/toolchains?task=install&runtime=rust', { job: () => success(running || { ...demo.admin.toolchains.job, log: '' }) });
    expect(server.asked).toContain('toolchains?runtime=rust');
    expect(install()).not.toBeNull();
    // The runtime is given: no first step.
    expect(install().querySelector('input[type="radio"]')).toBeNull();
    const select = () => install().querySelector('select');
    // Channels and pre-releases are never preselected: stable, beta and nightly come first in the list.
    expect(select().value).toBe('1.83.0');
    expect(text(install())).toContain('Task.install.stableDefault');
    const button = () => install().querySelector('[data-rw-action="install-version"]');
    expect(button().disabled).toBe(false);
    expect(text(button())).toBe('Toolchains.install {"version":"1.83.0"}');
    // "Other version or channel" is the last option; it shows the field and Install waits for it.
    const options = Array.from(select().querySelectorAll('option')).map(option => option.value);
    expect(options).toEqual(['stable', 'beta', 'nightly', '1.83.0', '?other']);
    await choose(select(), '?other');
    expect(customField()).not.toBeNull();
    expect(button().disabled).toBe(true);
    expect(text(install().querySelector('.rw-reason'))).toBe('Task.install.chooseVersion');
    // A version the runtime's rule refuses: the message under the field, Install held back.
    await type(customField(), 'stable-2');
    expect(text(install().querySelector('[data-rw-error="custom-version"]'))).toContain('Task.install.invalidVersion');
    expect(button().disabled).toBe(true);
    expect(text(install().querySelector('.rw-reason'))).toBe('Common.fixErrors');
    await type(customField(), '1.82.0');
    expect(install().querySelector('[data-rw-error="custom-version"]')).toBeNull();
    expect(button().disabled).toBe(false);
    expect(text(button())).toBe('Toolchains.install {"version":"1.82.0"}');
    await click(button());
    expect(server.posts.map(post => [post.path, post.body])).toEqual([['toolchain', { runtime: 'rust', op: 'install', version: '1.82.0' }]]);
    running = { ...job('running'), log: 'Installing Rust 1.82.0' };
    await answerPost(server, 'toolchain', success({ job: job('queued'), message: 'Background job started.' }));
    // The drawer of the job instead of the install drawer; the row of the runtime is open behind it. No toast: the drawer is the answer.
    expect(search()).toEqual({ runtime: 'rust', job: '1' });
    expect(install()).toBeNull();
    expect(progress()).not.toBeNull();
    expect(toggle('rust').getAttribute('aria-expanded')).toBe('true');
    // The run ends: the drawer stays open and says what was installed (the follow-up of WP1.8).
    running = { ...job('succeeded'), finished_at: '2026-12-16T10:02:00+00:00', log: 'Rust 1.82.0 installed' };
    await click(page().querySelector('[data-rw-action="refresh"]'));
    expect(text(progress().querySelector('[data-rw-result="succeeded"]'))).toBe('Toolchains.jobInstalled {"runtime":"Rust","version":"1.82.0"}');
});

test('the job drawer says what a run that succeeded did: a toolchain\'s installation or update names it, another run says that it succeeded', () => {
    const translate = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);
    const plain = value => value.replace(/[\u2068\u2069]/g, '');
    expect(plain(succeededText(translate, job('succeeded')))).toBe('Toolchains.jobInstalled {"runtime":"Rust","version":"1.82.0"}');
    expect(plain(succeededText(translate, { ...job('succeeded'), title_key: 'update', title_params: { runtime: 'Rust', version: 'stable' } })))
        .toBe('Toolchains.jobUpdated {"runtime":"Rust","version":"stable"}');
    for (const other of [{ state: 'succeeded', title_key: 'build_deps', title_params: [] }, { state: 'succeeded', title_key: 'install', title_params: {} }, null]) {
        expect(succeededText(translate, other)).toBe('Nav.jobSucceeded');
    }
});

test('a version the server refuses is marked under its field; another failure is a notice at the top of the drawer', async () => {
    const server = await showPage('/toolchains?task=install&runtime=go');
    // Go 1.28rc1 is a release candidate: the newest stable one is preselected, the installed one marked.
    const select = install().querySelector('select');
    expect(select.value).toBe('1.27.5');
    expect(Array.from(select.querySelectorAll('option')).map(option => text(option))).toContain('Toolchains.installedOption {"version":"Go 1.27.4"}');
    await choose(select, '1.27.4');
    const button = () => install().querySelector('[data-rw-action="install-version"]');
    expect(button().disabled).toBe(true);
    expect(text(install().querySelector('.rw-reason'))).toBe('Task.install.installedAlready');
    await choose(install().querySelector('select'), '1.27.5');
    await click(button());
    await answerPost(server, 'toolchain', { status: 'error', message: 'Invalid version', errors: { version: ['Go 1.27.5 is not available for this architecture'] } });
    expect(text(install().querySelector('[data-rw-error="version"]'))).toBe('Go 1.27.5 is not available for this architecture');
    expect(install().querySelector('[role="alert"]')).toBeNull();
    await click(button());
    await answerPost(server, 'toolchain', { status: 'error', message: 'Another background job (toolchain or update) is still running.' });
    expect(install().querySelector('[role="alert"]')).not.toBeNull();
    expect(text(install().querySelector('[role="alert"]'))).toContain('Ui.helperError');
    expect(search()).toEqual({ task: 'install', runtime: 'go' });
});

test('the drawer without a runtime asks for one; a system runtime shows how to add a version, with copyable commands; Cancel gives the focus back', async () => {
    const server = await showPage('/toolchains');
    await click(page().querySelector('[data-rw-action="install-runtime"]'));
    expect(search()).toEqual({ task: 'install' });
    // Every runtime with a toolchain to add, not the prebuilt binary.
    const radios = () => Array.from(install().querySelectorAll('input[type="radio"]'));
    expect(radios().map(radio => radio.value)).toEqual(['go', 'rust', 'bun', 'java', 'dotnet', 'python', 'ruby', 'php', 'zig']);
    expect(text(install())).toContain('Task.install.chooseRuntime');
    expect(install().querySelector('[data-rw-action="install-version"]')).toBeNull();
    await click(radios().filter(radio => radio.value === 'ruby')[0]);
    expect(server.asked).toContain('toolchains?runtime=ruby');
    const howTo = install().querySelector('[data-rw-howto="ruby"]');
    expect(text(howTo)).toContain('Toolchains.howToInstall');
    const commands = Array.from(howTo.querySelectorAll('.rw-tc-commands__item'));
    expect(commands.map(item => text(item))).toEqual(['plesk bin extension --install ruby', 'apt-get install ruby-full ruby-dev']);
    expect(commands[0].querySelector('[data-rw-action="copy"]').getAttribute('aria-labelledby').split(' ')).toHaveLength(2);
    // Nothing to install here: no version field, and the drawer only closes.
    expect(install().querySelector('select')).toBeNull();
    expect(install().querySelector('[data-rw-action="install-version"]')).toBeNull();
    expect(text(install().querySelector('[data-rw-close]'))).toBe('Common.close');
    await click(radios().filter(radio => radio.value === 'go')[0]);
    expect(install().querySelector('select').value).toBe('1.27.5');
    expect(text(install().querySelector('[data-rw-close]'))).toBe('Common.cancel');
    await click(install().querySelector('[data-rw-close]'));
    expect(install()).toBeNull();
    expect(search()).toEqual({});
    // The focus was in the drawer, which is gone: it goes to the button that opened it (watched in steps of 100 ms).
    await act(async () => new Promise(resolve => setTimeout(resolve, 250)));
    expect(document.activeElement.getAttribute('data-rw-action')).toBe('install-runtime');
});

test('a version that applications use is not removed: the question lists them and leads to them; an unused one is removed after the question', async () => {
    const answers = {
        toolchains: query => (query.runtime ? available(query.runtime, []) : success(toolchains(runtimes => {
            runtimes.go.installed.push({ id: '1.26.9', label: 'Go 1.26.9', path: '/opt/runway/go/1.26.9' });
        }))),
    };
    const server = await showPage('/toolchains?runtime=go', answers);
    await click(row('go').querySelector('[data-rw-version="1.27.4"] [data-rw-action="remove-version"]'));
    expect(text(dialog())).toContain('Toolchains.confirmRemove {"version":"Go 1.27.4"}');
    expect(text(dialog())).toContain('Toolchains.removeInUse');
    expect(text(dialog().querySelector('[data-rw-in-use]'))).toContain('Home.count.applications {"count":"1"}');
    expect(Array.from(dialog().querySelectorAll('[data-rw-in-use] li')).map(item => text(item))).toEqual(['gotest.local']);
    const confirm = dialog().querySelector('[data-rw-confirm="confirm"]');
    expect(text(confirm)).toBe('Toolchains.showApps');
    await click(confirm);
    expect(server.posts).toHaveLength(0);
    expect(window.location.pathname + window.location.search).toBe(`${BASENAME}/overview?runtime=go&toolchain=1.27.4`);

    await act(async () => root.unmount());
    dom.window.close();
    const again = await showPage('/toolchains?runtime=go', answers);
    expect(text(row('go').querySelector('[data-rw-version="1.26.9"]'))).toContain('Toolchains.unused');
    await click(row('go').querySelector('[data-rw-version="1.26.9"] [data-rw-action="remove-version"]'));
    expect(text(dialog())).toContain('Toolchains.confirmRemove {"version":"Go 1.26.9"}');
    expect(dialog().querySelector('[data-rw-in-use]')).toBeNull();
    expect(text(dialog().querySelector('[data-rw-confirm="confirm"]'))).toBe('Toolchains.remove');
    const loads = again.asked.filter(path => path === 'toolchains?available=0').length;
    await click(dialog().querySelector('[data-rw-confirm="confirm"]'));
    expect(again.posts.map(post => post.body)).toEqual([{ runtime: 'go', op: 'remove', version: '1.26.9' }]);
    await answerPost(again, 'toolchain', success({ removed: '1.26.9', message: 'messageToolchainRemoved' }));
    expect(dialog()).toBeNull();
    // The list is read again (the toast of the result is not asserted here: Bun keeps the page module, with the
    // stand-in of the toasts, of the first test file that imported it; the success toast is useNotify's, notify.test.js).
    expect(again.asked.filter(path => path === 'toolchains?available=0').length).toBe(loads + 1);
});

test('"Update" of a channel is on the runtime\'s row, two clicks with the question; several channels are a menu', async () => {
    const withRust = channels => ({
        toolchains: query => (query.runtime ? available(query.runtime, []) : success(toolchains(runtimes => {
            runtimes.rust.installed = channels.map(id => ({ id, label: `Rust ${id} (1.83.0)`, path: `/opt/runway/rust/toolchains/${id}`, version: 'rustc 1.83.0' }))
                .concat([{ id: '1.82.0', label: 'Rust 1.82.0', path: '/opt/runway/rust/toolchains/1.82.0' }]);
        }))),
    });
    const server = await showPage('/toolchains', withRust(['stable']));
    const update = row('rust').querySelector('[data-rw-action="update-channel"]');
    expect(update.getAttribute('aria-labelledby').split(' ')[1]).toBe(row('rust').querySelector('.rw-tc-runtime__name').id);
    // Not on the other runtimes, and not on a version that is no channel.
    expect(page().querySelectorAll('[data-rw-action="update-channel"]')).toHaveLength(1);
    await click(update);
    expect(text(dialog())).toContain('Confirm.updateToolchain.title {"version":"Rust stable (1.83.0)"}');
    expect(text(dialog())).toContain('Confirm.updateToolchain.body');
    await click(dialog().querySelector('[data-rw-confirm="confirm"]'));
    expect(server.posts.map(post => post.body)).toEqual([{ runtime: 'rust', op: 'update', version: 'stable' }]);
    await answerPost(server, 'toolchain', success({ job: { ...job('queued'), title_key: 'update' }, message: 'Background job started.' }));
    expect(dialog()).toBeNull();
    expect(search()).toEqual({ job: '1' });
    expect(progress()).not.toBeNull();

    await act(async () => root.unmount());
    dom.window.close();
    resetJobMemory();
    await showPage('/toolchains?runtime=rust', withRust(['stable', 'nightly']));
    const menu = row('rust').querySelector('[data-dropdown]');
    expect(Array.from(menu.querySelectorAll('[role="menuitem"]')).map(item => item.getAttribute('data-rw-action'))).toEqual(['update-stable', 'update-nightly']);
    // The open row has Update on each channel and on no other version.
    expect(Array.from(row('rust').querySelectorAll('[data-rw-action="update-version"]')).map(button => button.closest('[data-rw-version]').getAttribute('data-rw-version')))
        .toEqual(['stable', 'nightly']);
    await click(menu.querySelector('[data-rw-action="update-nightly"]'));
    expect(text(dialog())).toContain('Confirm.updateToolchain.title {"version":"Rust nightly (1.83.0)"}');
});

test('while the administrator\'s job runs, Add version, Update and Remove say why they wait, and the line and the drawer lead to the job', async () => {
    const gets = { job: () => success({ ...job('running'), log: 'downloading' }) };
    await showPage('/toolchains?runtime=go', gets);
    const busy = page().querySelector('[data-rw-job-busy]');
    expect(text(busy)).toContain('Toolchains.jobBusy');
    expect(busy.querySelector('[data-rw-action="view-job"]')).not.toBeNull();
    const add = row('go').querySelector('[data-rw-action="add-version"]');
    const remove = row('go').querySelector('[data-rw-action="remove-version"]');
    expect([add.disabled, remove.disabled]).toEqual([true, true]);
    // The toolbar's own "Install a runtime" opens the drawer, where Install says why it waits and offers the job.
    await click(page().querySelector('[data-rw-action="install-runtime"]'));
    await click(Array.from(install().querySelectorAll('input[type="radio"]')).filter(radio => radio.value === 'rust')[0]);
    const button = install().querySelector('[data-rw-action="install-version"]');
    expect(button.disabled).toBe(true);
    expect(text(install().querySelector('.rw-reason'))).toBe('Toolchains.jobBusy');
    await click(install().querySelector('[data-rw-action="view-job"]'));
    expect(search()).toEqual({ task: 'install', job: '1' });
    expect(progress()).not.toBeNull();
});

test('a list of versions that could not be read: the notice, Reload, and the field to type one', async () => {
    let fail = true;
    const gets = {
        toolchains: query => {
            if (query.runtime === 'go') {
                return fail ? available('go', [], 'Go release list: <urlopen error [Errno -3] Temporary failure in name resolution>') : available('go', GO);
            }
            return success(toolchains());
        },
    };
    const server = await showPage('/toolchains?task=install&runtime=go', gets);
    const notice = install().querySelector('[role="alert"]');
    expect(text(notice)).toContain('Toolchains.releasesError');
    expect(text(notice.querySelector('details'))).toContain('Temporary failure in name resolution');
    // No list: "Other version or channel" is chosen and its field is there.
    expect(install().querySelector('select').value).toBe('?other');
    expect(customField()).not.toBeNull();
    expect(text(install())).not.toContain('Task.install.stableDefault');
    fail = false;
    await click(install().querySelector('[data-rw-action="reload-versions"]'));
    expect(server.asked).toContain('toolchains?runtime=go&force=1');
    expect(install().querySelector('[role="alert"]')).toBeNull();
    expect(install().querySelector('select').value).toBe('1.27.5');
});
