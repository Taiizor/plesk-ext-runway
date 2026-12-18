// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { saveGate } from '../../src/frontend/lib/actions';
import { describeApp } from '../../src/frontend/lib/appStatus';
import { CARDS, buildCtx, cardById, cardState, cardValues } from '../../src/frontend/lib/cards';
import {
    LEVELS, apiValue, canSwitch, changedFields, comparable, describeSave, effectOf, envVariables, fieldEffect, mayWait, saveFields, saveRequests,
    shortcutNeedsConfirmation, situationOf,
} from '../../src/frontend/lib/saveModel';
import * as saveEffectModule from '../../src/frontend/lib/saveEffect';
import * as saveModelModule from '../../src/frontend/lib/saveModel';
import * as saveRequestsModule from '../../src/frontend/lib/saveRequests';
import * as saveValuesModule from '../../src/frontend/lib/saveValues';
import { STATUS, answers, demo, variant } from './fixtures';

// The save/apply model on the client (docs/UI-REDESIGN.md section 7.7): the effect line and the
// buttons per row of its table, the "can switch" rule, the two deployment rows, and request
// bodies that carry the card's own changed fields, its accepted linked fields and nothing else.

const saveModel = demo.admin.context.saveModel;
const describeOf = set => describeApp(set.app, set.status, null, true);
const input = (set, changed, extra = {}) => ({
    endpoint: 'app/save', changed, saveModel, describe: describeOf(set), status: set.status, gate: saveGate(set.status), ...extra,
});
const brief = save => [save.level, save.line.id, save.line.intent, save.primary.id, save.primary.mode, save.secondary ? save.secondary.id : null, save.notes];

test('the field table of the server: every field of a save has a level', () => {
    expect(saveModel.version).toBe(1);
    expect(saveModel.levels).toEqual(LEVELS);
    const fields = CARDS.filter(card => card.endpoint === 'app/save').reduce((list, card) => list.concat(card.fields), []);
    // Every field a card sends to api/app/save is in the table (no card can announce "build" by accident).
    expect(fields.filter(field => !saveModel.effects[field])).toEqual([]);
    // And every field of the table belongs to exactly one card.
    const table = Object.keys(saveModel.effects).filter(field => field !== 'mode:worker');
    expect(table.filter(field => fields.filter(item => item === field).length !== 1)).toEqual([]);
    expect(saveModel.deferrable).toEqual(['env', 'startCmd', 'buildCmd']);
});

test('fieldEffect and effectOf: the highest level among the changed fields', () => {
    expect(fieldEffect(saveModel, 'healthPath')).toBe('live');
    expect(fieldEffect(saveModel, 'env')).toBe('restart');
    expect(fieldEffect(saveModel, 'runtime')).toBe('build');
    // "mode" is live between web and path, a restart when either side is a worker.
    expect(fieldEffect(saveModel, 'mode', { mode: 'web' }, { mode: 'path' })).toBe('live');
    expect(fieldEffect(saveModel, 'mode', { mode: 'web' }, { mode: 'worker' })).toBe('restart');
    expect(fieldEffect(saveModel, 'mode', { mode: 'worker' }, { mode: 'path' })).toBe('restart');
    // A field the table does not know needs the highest level.
    expect(fieldEffect(saveModel, 'somethingNew')).toBe('build');
    expect(effectOf(saveModel, [])).toBe('none');
    expect(effectOf(saveModel, ['healthPath', 'mountPath'])).toBe('live');
    expect(effectOf(saveModel, ['healthPath', 'env'])).toBe('restart');
    expect(effectOf(saveModel, ['env', 'buildCmd', 'healthPath'])).toBe('build');
    expect(effectOf(saveModel, ['mode'], { mode: 'path' }, { mode: 'worker' })).toBe('restart');
    // Without the table every save is announced as a build (and sent without "apply").
    expect(effectOf(null, ['healthPath'])).toBe('build');
    expect(effectOf({}, ['healthPath'])).toBe('build');
    expect(effectOf(null, [])).toBe('none');
});

test('mayWait: only when every change that touches the process may wait', () => {
    expect(mayWait(saveModel, ['env'])).toBe(true);
    expect(mayWait(saveModel, ['env', 'startCmd', 'buildCmd', 'healthPath'])).toBe(true);
    // The process list cannot wait, so the mixed case offers no second button.
    expect(mayWait(saveModel, ['buildCmd', 'workers'])).toBe(false);
    expect(mayWait(saveModel, ['listen'])).toBe(false);
    expect(mayWait(saveModel, ['mode'], { mode: 'web' }, { mode: 'worker' })).toBe(false);
    // Nothing that would wait: nothing to defer.
    expect(mayWait(saveModel, ['healthPath'])).toBe(false);
    expect(mayWait(saveModel, [])).toBe(false);
    expect(mayWait(null, ['env'])).toBe(false);
});

test('the situation of the application, as far as a save cares', () => {
    const situation = (key, status) => situationOf(describeOf(variant(key, { status })));
    expect(situation('running', {})).toBe('running');
    // "Running" includes starting.
    expect(situation('running', STATUS.starting)).toBe('running');
    // "Down" is Failed, and an application that is not running without anybody having stopped it.
    expect(situation('failed', {})).toBe('down');
    expect(situation('running', STATUS.inactive)).toBe('down');
    // "Off" is stopped by the user, disabled or suspended; stopped for safety stays stopped too.
    expect(situation('stopped', {})).toBe('stopped');
    expect(situation('running', STATUS.tampered)).toBe('stopped');
    expect(situation('running', STATUS.disabled)).toBe('off');
    expect(situation('running', STATUS.suspended)).toBe('off');
    expect(situationOf(describeOf(answers('notSetUp')))).toBe('off');
    // Under a running deployment: the state below the job.
    expect(situation('running', STATUS.deploying)).toBe('running');
    expect(situation('stopped', STATUS.deploying)).toBe('stopped');
    expect(situationOf(null)).toBe('off');
});

test('the effect table: none and live', () => {
    const running = answers('running');
    // none (operations, schedules): "Does not restart the application.", whatever the application does.
    for (const set of [running, answers('stopped'), answers('failed'), variant('running', { status: STATUS.disabled })]) {
        expect(brief(describeSave(input(set, ['history'], { endpoint: 'app/operations' })))).toEqual(['none', 'none', 'info', 'save', 'send', null, []]);
        expect(brief(describeSave(input(set, ['schedules'], { endpoint: 'app/schedules' })))).toEqual(['none', 'none', 'info', 'save', 'send', null, []]);
    }
    // live, running: "Applies immediately. The application keeps running."
    expect(brief(describeSave(input(running, ['healthPath'])))).toEqual(['live', 'live', 'info', 'save', 'auto', null, []]);
    // live, down or off: "Applies immediately."
    expect(brief(describeSave(input(answers('failed'), ['autoDeploy'])))).toEqual(['live', 'liveOff', 'info', 'save', 'auto', null, []]);
    expect(brief(describeSave(input(answers('stopped'), ['healthPath'])))).toEqual(['live', 'liveOff', 'info', 'save', 'auto', null, []]);
    expect(brief(describeSave(input(variant('running', { status: STATUS.disabled }), ['mountPath'])))).toEqual(['live', 'liveOff', 'info', 'save', 'auto', null, []]);
});

test('the effect table: restart', () => {
    const running = answers('running');
    // Running, cannot switch: the warning; "Save and restart" and "Save, restart later" with its sentence.
    expect(brief(describeSave(input(running, ['env'])))).toEqual(['restart', 'restart', 'warning', 'restart', 'auto', 'deferRestart', ['defer']]);
    expect(describeSave(input(running, ['env'])).secondary).toEqual({ id: 'deferRestart', mode: 'defer', disabled: null });
    // A change that cannot wait: no second button.
    expect(brief(describeSave(input(running, ['workers'])))).toEqual(['restart', 'restart', 'warning', 'restart', 'auto', null, []]);
    expect(brief(describeSave(input(running, ['env', 'workers'])))).toEqual(['restart', 'restart', 'warning', 'restart', 'auto', null, []]);
    // Running, can switch: "The application restarts without downtime."
    const zd = variant('running', { status: STATUS.switchable });
    expect(brief(describeSave(input(zd, ['env'])))).toEqual(['restart', 'restartZd', 'info', 'restart', 'auto', 'deferRestart', ['defer']]);
    // Down: "The application is started again with the new settings."; nothing to defer.
    expect(brief(describeSave(input(answers('failed'), ['startCmd'])))).toEqual(['restart', 'restartDown', 'info', 'restart', 'auto', null, []]);
    // Off (stopped by the user, disabled, suspended): "The application is not running. The changes apply when it starts."; plain "Save".
    expect(brief(describeSave(input(answers('stopped'), ['env'])))).toEqual(['restart', 'off', 'info', 'save', 'auto', null, []]);
    expect(brief(describeSave(input(variant('running', { status: STATUS.disabled }), ['env'])))).toEqual(['restart', 'off', 'info', 'save', 'auto', null, []]);
    expect(brief(describeSave(input(variant('running', { status: STATUS.suspended }), ['workers'])))).toEqual(['restart', 'off', 'info', 'save', 'auto', null, []]);
});

test('the effect table: build', () => {
    const running = answers('running');
    // Running: rebuilt and restarted, the current version keeps running during the build.
    expect(brief(describeSave(input(running, ['buildCmd'])))).toEqual(['build', 'build', 'warning', 'deploy', 'auto', 'deferBuild', ['defer']]);
    expect(brief(describeSave(input(running, ['runtime', 'toolchain'])))).toEqual(['build', 'build', 'warning', 'deploy', 'auto', null, []]);
    // The mixed case: a changed build command with a changed process list offers no second button.
    expect(brief(describeSave(input(running, ['buildCmd', 'workers'])))).toEqual(['build', 'build', 'warning', 'deploy', 'auto', null, []]);
    // Down: "The application is rebuilt and started."
    expect(brief(describeSave(input(answers('failed'), ['appRoot'])))).toEqual(['build', 'buildDown', 'info', 'deploy', 'auto', null, []]);
    // Stopped by the user: "The application is rebuilt and stays stopped."; plain "Save".
    expect(brief(describeSave(input(answers('stopped'), ['buildCmd'])))).toEqual(['build', 'buildStopped', 'info', 'save', 'auto', null, []]);
    // Disabled or suspended: nothing runs and nothing is built.
    expect(brief(describeSave(input(variant('running', { status: STATUS.disabled }), ['buildCmd'])))).toEqual(['build', 'off', 'info', 'save', 'auto', null, []]);
    expect(brief(describeSave(input(variant('running', { status: STATUS.suspended }), ['runtime'])))).toEqual(['build', 'off', 'info', 'save', 'auto', null, []]);
});

test('the effect table: isolation has its own, always confirmed button', () => {
    // Running or down: it stops and is rebuilt inside the sandbox (turning it off: without the sandbox).
    for (const set of [answers('running'), answers('failed')]) {
        const save = describeSave(input(set, ['enabled'], { endpoint: 'app/isolation', before: { enabled: false }, after: { enabled: true } }));
        expect(brief(save)).toEqual(['isolation', 'isolation', 'warning', 'rebuild', 'send', null, []]);
        expect(save.primary.confirm).toBe('isolation');
        const off = describeSave(input(set, ['enabled'], { endpoint: 'app/isolation', before: { enabled: true }, after: { enabled: false } }));
        expect(brief(off)).toEqual(['isolation', 'isolationOff', 'warning', 'rebuild', 'send', null, []]);
        // A changed policy that stays on is the sandbox line.
        expect(describeSave(input(set, ['network'], { endpoint: 'app/isolation', before: { enabled: true }, after: { enabled: true } })).line.id).toBe('isolation');
    }
    // Stopped by the user: built and stays stopped (the helper's cmd_isolation()), "Save and rebuild";
    // disabled or suspended: not built at all, so the button is "Save". The question comes first in every case.
    const stopped = describeSave(input(answers('stopped'), ['enabled'], { endpoint: 'app/isolation', before: { enabled: false }, after: { enabled: true } }));
    expect(brief(stopped)).toEqual(['isolation', 'buildStopped', 'info', 'rebuild', 'send', null, []]);
    expect(stopped.primary.confirm).toBe('isolation');
    for (const status of [STATUS.disabled, STATUS.suspended]) {
        const off = describeSave(input(variant('running', { status }), ['enabled'], { endpoint: 'app/isolation', before: { enabled: false }, after: { enabled: true } }));
        expect(brief(off)).toEqual(['isolation', 'off', 'info', 'save', 'send', null, []]);
        expect(off.primary.confirm).toBe('isolation');
    }
    // Never while other sections are dirty: "Save or discard the other changes first."
    const blocked = describeSave(input(answers('running'), ['enabled'], { endpoint: 'app/isolation', otherDirty: true }));
    expect(blocked.primary).toEqual({ id: 'rebuild', mode: null, disabled: 'otherDirty', confirm: 'isolation' });
});

test('the effect table: while a deployment runs', () => {
    const deploying = variant('running', { status: STATUS.deploying });
    // none or live: the line of the effect and "A deployment is running."; the save is queued on the client.
    expect(brief(describeSave(input(deploying, ['healthPath'])))).toEqual(['live', 'live', 'info', 'queue', 'queue', null, ['deployRunning']]);
    expect(brief(describeSave(input(deploying, ['notifications'], { endpoint: 'app/operations' })))).toEqual(['none', 'none', 'info', 'queue', 'queue', null, ['deployRunning']]);
    expect(brief(describeSave(input(deploying, ['schedules'], { endpoint: 'app/schedules' })))).toEqual(['none', 'none', 'info', 'queue', 'queue', null, ['deployRunning']]);
    // restart, build or isolation: "A deployment is running."; the usual button, disabled with that
    // reason, and no second button. Nothing is sent yet.
    const restart = describeSave(input(deploying, ['env']));
    expect(brief(restart)).toEqual(['restart', 'deployRunning', 'info', 'restart', null, null, []]);
    expect(restart.primary.disabled).toBe('deployRunning');
    expect(describeSave(input(deploying, ['buildCmd'])).primary).toEqual({ id: 'deploy', mode: null, disabled: 'deployRunning', confirm: null });
    expect(describeSave(input(deploying, ['enabled'], { endpoint: 'app/isolation' })).primary).toEqual({ id: 'rebuild', mode: null, disabled: 'deployRunning', confirm: 'isolation' });
    // The first build after the wizard: all four recommended cards save without touching the process, so all four can be queued.
    const ctx = buildCtx({ context: demo.admin.context, ...deploying });
    ['health', 'history', 'notifications', 'backup'].map(cardById).forEach(card => {
        const changed = [card.fields[0]];
        expect([card.id, describeSave(input(deploying, changed, { endpoint: card.endpoint })).primary.mode]).toEqual([card.id, 'queue']);
        expect(Object.keys(cardValues(card, ctx))).toEqual(card.fields);
    });
    // The job ended: the save is the usual one again.
    expect(describeSave(input(variant('running', { status: STATUS.deployFailed }), ['env'])).primary).toEqual({ id: 'restart', mode: 'auto', disabled: null, confirm: null });
});

test('"can switch": only where the helper really replaces the process without an interruption', () => {
    const status = variant('running', { status: STATUS.switchable }).status;
    expect(canSwitch(status, ['env'])).toBe(true);
    // The listen mode or the application root changes: a plain restart, with a short interruption.
    expect(canSwitch(status, ['env', 'listen'])).toBe(false);
    expect(canSwitch(status, ['appRoot'])).toBe(false);
    expect(canSwitch({ ...status, restart_plain: true }, ['env'])).toBe(false);
    expect(canSwitch({ ...status, switchable: false }, ['env'])).toBe(false);
    expect(canSwitch(null, [])).toBe(false);
    const zd = variant('running', { status: STATUS.switchable });
    expect(describeSave(input(zd, ['listen'])).line).toEqual({ id: 'restart', intent: 'warning' });
    expect(describeSave(input(variant('running', { status: STATUS.plainRestart }), ['env'])).line).toEqual({ id: 'restart', intent: 'warning' });
});

test('further rules: nothing changed, checks, in flight, policy drift, the document root, enabling', () => {
    const running = answers('running');
    // Save is enabled only when something changed and the client-side checks pass.
    expect(describeSave(input(running, [])).primary).toEqual({ id: 'save', mode: null, disabled: 'unchanged', confirm: null });
    expect(describeSave(input(running, ['env'], { valid: false })).primary.disabled).toBe('invalid');
    // One save at a time per application.
    const busy = describeSave(input(running, ['env'], { busy: true }));
    expect([busy.primary.disabled, busy.secondary.disabled]).toEqual(['busy', 'busy']);
    // The server's limits changed since the last apply: the save says that it applies them too.
    expect(describeSave(input(running, ['healthPath'], { policyDrift: true })).notes).toEqual(['policy']);
    expect(describeSave(input(running, ['env'], { policyDrift: true })).notes).toEqual(['defer', 'policy']);
    expect(describeSave(input(running, ['history'], { endpoint: 'app/operations', policyDrift: true })).notes).toEqual([]);
    // Only the document root: Plesk's setting on its own path; live, no "apply", no policy note.
    const root = describeSave(input(running, ['documentRoot'], { policyDrift: true }));
    expect(brief(root)).toEqual(['live', 'live', 'info', 'save', 'send', null, []]);
    expect(brief(describeSave(input(running, ['documentRoot', 'staticPaths'])))).toEqual(['live', 'live', 'info', 'save', 'auto', null, []]);
    // Without the server's table: the build line, and the request goes without "apply".
    expect(brief(describeSave(input(running, ['healthPath'], { saveModel: null })))).toEqual(['build', 'build', 'warning', 'deploy', 'send', null, []]);
    expect(describeSave(null).primary.disabled).toBe('unchanged');
});

test('enabling and disabling: their own lines and buttons', () => {
    const running = answers('running');
    // Enabling builds and starts, whatever the application does now.
    const disabled = variant('running', { status: STATUS.disabled });
    expect(brief(describeSave(input(disabled, ['enabled'], { after: { enabled: true } })))).toEqual(['build', 'buildDown', 'info', 'deploy', 'auto', null, []]);
    // On a suspended domain nothing starts: the save stores, and says so.
    const suspended = variant('running', { status: { ...STATUS.disabled, ...STATUS.suspended } });
    expect([describeOf(suspended).state, describeOf(suspended).domainSuspended]).toEqual(['disabled', true]);
    expect(brief(describeSave(input(suspended, ['enabled'], { after: { enabled: true } })))).toEqual(['build', 'off', 'info', 'save', 'auto', null, []]);
    expect(describeOf(variant('running', { app: { domain: { active: false } }, status: STATUS.disabled })).domainSuspended).toBe(true);
    expect([describeOf(disabled).domainSuspended, describeOf(running).domainSuspended]).toEqual([false, false]);
    // Disabling stops the application: its own line, its own button (never "Save and deploy"),
    // always behind the confirmation of "Disable", and nothing to defer.
    for (const set of [running, variant('running', { status: STATUS.switchable }), answers('stopped'), answers('failed')]) {
        const save = describeSave(input(set, ['enabled'], { after: { enabled: false } }));
        expect(save.line).toEqual({ id: 'disable', intent: 'warning' });
        expect(save.primary).toEqual({ id: 'disable', mode: 'auto', disabled: null, confirm: 'disable' });
        expect(save.secondary).toBe(null);
        expect(save.notes).toEqual([]);
    }
    // The save bar with other dirty fields next to the switch: still the disable button, still no second one.
    const bar = describeSave(input(running, ['env', 'enabled'], { after: { enabled: false } }));
    expect([bar.primary.id, bar.primary.confirm, bar.secondary, bar.line.id]).toEqual(['disable', 'disable', null, 'disable']);
    // What the danger card of the registry produces.
    const ctx = buildCtx({ context: demo.admin.context, ...running });
    const danger = cardById('danger');
    const edit = { card: danger, before: cardValues(danger, ctx), after: { ...cardValues(danger, ctx), enabled: false } };
    expect(saveRequests([edit], { siteId: 1, saveModel })).toEqual([{ endpoint: 'app/save', body: { site_id: 1, enabled: false, apply: 'auto' }, cards: ['danger'] }]);
    expect(describeSave(input(running, saveFields([edit]), { endpoint: danger.endpoint, before: edit.before, after: edit.after })).primary)
        .toEqual({ id: 'disable', mode: 'auto', disabled: null, confirm: 'disable' });
    // While a deployment runs neither is sent: the usual button, disabled with that sentence.
    const deploying = variant('running', { status: STATUS.deploying });
    const waiting = describeSave(input(deploying, ['enabled'], { after: { enabled: false } }));
    expect([waiting.line.id, waiting.primary]).toEqual(['deployRunning', { id: 'disable', mode: null, disabled: 'deployRunning', confirm: 'disable' }]);
    // "Save disabled, download, enable on success": the job runs under the state "disabled".
    const downloading = variant('running', { status: { ...STATUS.disabled, ...STATUS.deploying } });
    const enabling = describeSave(input(downloading, ['enabled'], { after: { enabled: true } }));
    expect([describeOf(downloading).state, enabling.line.id, enabling.primary]).toEqual(['disabled', 'deployRunning', { id: 'deploy', mode: null, disabled: 'deployRunning', confirm: null }]);
});

test('Ctrl+S passes the restart confirmation when the save interrupts a running application', () => {
    const running = answers('running');
    const needs = (set, changed, options = {}) => shortcutNeedsConfirmation(describeSave(input(set, changed)), { status: set.status, ...options });
    expect(needs(running, ['env'])).toBe(true);
    expect(needs(running, ['buildCmd'])).toBe(true);
    // A live change, an application that does not run, or a switch without downtime: no question.
    expect(needs(running, ['healthPath'])).toBe(false);
    expect(needs(answers('stopped'), ['env'])).toBe(false);
    expect(needs(answers('failed'), ['env'])).toBe(false);
    const zd = variant('running', { status: STATUS.switchable });
    expect(needs(zd, ['env'])).toBe(false);
    expect(needs(zd, ['listen'])).toBe(true);
    // The preference holds here as everywhere: asked in Simple, not in Advanced, unless the account chose.
    expect(needs(running, ['env'], { view: 'advanced' })).toBe(false);
    expect(needs(running, ['env'], { view: 'advanced', prefs: { confirmRestart: true } })).toBe(true);
    expect(needs(running, ['env'], { view: 'simple', prefs: { confirmRestart: false } })).toBe(false);
    expect(shortcutNeedsConfirmation(null)).toBe(false);
});

test('comparing values: what the server would call a change', () => {
    // Variables: their order and their notation do not count.
    expect(comparable('env', 'A=1\nB="two words"')).toBe(comparable('env', '# comment\nexport B="two words"\n\nA=1\n'));
    expect(comparable('env', "A='x'")).toBe(comparable('env', 'A=x'));
    expect(comparable('env', 'A=1')).not.toBe(comparable('env', 'A=2'));
    expect(envVariables('A=1\nB = "q\\"x"\nbroken line\n#c')).toEqual({ A: '1', B: 'q"x', '#2:broken line': '' });
    // A variable may have any name the server allows: "__proto__" and "constructor" are variables like the others.
    expect(Object.keys(envVariables('__proto__=1\nA=2\nconstructor=3'))).toEqual(['__proto__', 'A', 'constructor']);
    expect(Object.keys(envVariables(''))).toEqual([]);
    expect(changedFields({ env: 'A=2' }, { env: '__proto__=1\nA=2' })).toEqual(['env']);
    expect(changedFields({ env: '__proto__=1' }, { env: '__proto__=2' })).toEqual(['env']);
    expect(changedFields({ env: 'A=2\n__proto__=1' }, { env: '__proto__=1\nA=2' })).toEqual([]);
    expect(changedFields({ env: 'A=1' }, { env: 'A=1\nconstructor=x' })).toEqual(['env']);
    // Numbers typed as text, empty number fields, booleans.
    expect(changedFields({ healthWatchInterval: 30, proxyTimeout: 0, memoryMb: 0, healthWatch: true }, { healthWatchInterval: ' 30 ', proxyTimeout: '', memoryMb: '0', healthWatch: 1 })).toEqual([]);
    expect(changedFields({ healthWatchInterval: 30 }, { healthWatchInterval: '45' })).toEqual(['healthWatchInterval']);
    expect(changedFields({ memoryMb: 512 }, { memoryMb: 'default' })).toEqual(['memoryMb']);
    // Paths as the server normalizes them.
    expect(changedFields({ appRoot: 'apps/a', mountPath: '/api', healthPath: '/up', documentRoot: 'httpdocs' },
        { appRoot: ' /apps\\a/ ', mountPath: 'api/', healthPath: 'up', documentRoot: '/httpdocs/' })).toEqual([]);
    expect(changedFields({ staticPaths: ['/a', '/b'] }, { staticPaths: '/a\n/b/\n\n/a' })).toEqual([]);
    expect(changedFields({ staticPaths: ['/a', '/b'] }, { staticPaths: ['/b', '/a'] })).toEqual(['staticPaths']);
    // Commands: surrounding blanks and Windows line ends do not count, anything else does.
    expect(changedFields({ buildCmd: 'a\nb', startCmd: './app' }, { buildCmd: ' a\r\nb ', startCmd: './app ' })).toEqual([]);
    expect(changedFields({ startCmd: './app' }, { startCmd: './app --x' })).toEqual(['startCmd']);
    // Additional processes: names and commands trimmed.
    const workers = [{ name: 'queue', command: 'run', enabled: true }];
    expect(changedFields({ workers }, { workers: [{ name: ' queue ', command: 'run ', enabled: true }] })).toEqual([]);
    expect(changedFields({ workers }, { workers: [{ name: 'queue', command: 'run', enabled: false }] })).toEqual(['workers']);
    // Options of the other endpoints: lists, numbers and path lists held as text.
    expect(changedFields({ history_limit: 20, notification_events: ['a', 'b'], shared_paths: ['x', 'y'] }, { history_limit: '20', notification_events: ['a', 'b'], shared_paths: 'x\ny\n' })).toEqual([]);
    expect(changedFields({ notification_events: ['a', 'b'] }, { notification_events: ['a'] })).toEqual(['notification_events']);
    // Only the listed fields are compared, in their order; a field one side lacks is not compared.
    expect(changedFields({ a: 1, b: 1, c: 1 }, { a: 2, b: 2, c: 2 }, ['c', 'a'])).toEqual(['c', 'a']);
    expect(changedFields({ a: 1 }, { a: 1, b: 2 })).toEqual([]);
    expect(changedFields(null, null)).toEqual([]);
});

test('values as api/app/save takes them', () => {
    expect(apiValue('healthWatch', 1)).toBe(true);
    expect(apiValue('healthWatchInterval', ' 45 ')).toBe(45);
    expect(apiValue('proxyTimeout', '')).toBe(0);
    // What is not a number is sent as typed: the server says what is wrong with it.
    expect(apiValue('tasks', '12x')).toBe('12x');
    expect(apiValue('memoryMb', 'default')).toBe('default');
    expect(apiValue('staticPaths', '/a\n/b')).toEqual(['/a', '/b']);
    expect(apiValue('workers', [{ name: ' q ', command: ' run ', enabled: 1 }])).toEqual([{ name: 'q', command: 'run', enabled: true }]);
    expect(apiValue('appRoot', ' apps/x ')).toBe('apps/x');
    expect(apiValue('startCmd', './app ')).toBe('./app ');
    // Variables: sent as typed, the empty text too; unknown ones (null) have no value to send.
    expect(apiValue('env', 'A=1')).toBe('A=1');
    expect(apiValue('env', '')).toBe('');
    expect(apiValue('env', null)).toBe(undefined);
    expect(apiValue('env', undefined)).toBe(undefined);
    expect(apiValue('startCmd', null)).toBe('');
});

test('variables the server could not read are never sent, alone or next to another card', () => {
    // api/app answers "env: null" when the helper's page answer failed. The server reads an empty
    // text as "delete every variable", so nothing that starts from null may reach a body.
    const set = variant('running', { app: { env: null } });
    const ctx = buildCtx({ context: demo.admin.context, ...set });
    const envCard = cardById('env');
    expect(cardValues(envCard, ctx)).toEqual({ env: null });
    expect(cardState(envCard, ctx)).toMatchObject({ state: 'error', reason: 'envUnavailable' });
    // Whatever the form holds meanwhile (the old form shows an empty editor), nothing changed.
    ['', 'A=1', null, undefined].forEach(after => {
        expect([after, changedFields({ env: null }, { env: after }, ['env'])]).toEqual([after, []]);
    });
    expect(changedFields({ env: undefined }, { env: '' })).toEqual([]);
    expect(changedFields({ env: 'A=1' }, { env: null })).toEqual([]);
    expect(changedFields({ env: null, healthPath: '/' }, { env: '', healthPath: '/up' })).toEqual(['healthPath']);
    const options = { siteId: 1, saveModel };
    const unread = { card: envCard, before: { env: null }, after: { env: '' } };
    // The drawer: no request, no changed field, and the button says so.
    expect(saveRequests([unread], options)).toEqual([]);
    expect(saveRequests([{ ...unread, after: { env: 'A=1' } }], { ...options, mode: 'defer' })).toEqual([]);
    expect(saveFields([unread])).toEqual([]);
    expect(describeSave(input(set, saveFields([unread]))).primary).toEqual({ id: 'save', mode: null, disabled: 'unchanged', confirm: null });
    // The save bar: every other card saves next to it, and no body carries the variables.
    CARDS.filter(card => card.endpoint === 'app/save' && card.id !== 'env').forEach(card => {
        const before = cardValues(card, ctx);
        const requests = saveRequests([unread, { card, before, after: { ...before, ...sampleEdit(card, before) } }], options);
        expect([card.id, requests.length, requests[0].cards, 'env' in requests[0].body]).toEqual([card.id, 1, [card.id], false]);
    });
    const health = cardById('health');
    const stored = cardValues(health, ctx);
    expect(saveRequests([unread, { card: health, before: stored, after: { ...stored, healthPath: '/healthz' } }], options)).toEqual([
        { endpoint: 'app/save', body: { site_id: 1, healthPath: '/healthz', apply: 'auto' }, cards: ['health'] },
    ]);
    // Nor as a linked field of another card.
    const web = cardById('web');
    const webStored = cardValues(web, ctx);
    const linked = { card: web, before: webStored, after: { ...webStored, mountPath: '/api', mode: 'path' }, accepted: [{ field: 'env', to: null }] };
    expect(saveFields([linked])).toEqual(['mode', 'mountPath']);
    expect(saveRequests([linked], options)[0].body).toEqual({ site_id: 1, mode: 'path', mountPath: '/api', apply: 'auto' });
    // Known variables are sent as before; emptied by the user, the empty text is what he asked for.
    expect(saveRequests([{ card: envCard, before: { env: 'A=1' }, after: { env: '' } }], options)[0].body).toEqual({ site_id: 1, env: '', apply: 'auto' });
    expect(saveRequests([{ card: envCard, before: { env: '' }, after: { env: 'A=1' } }], options)[0].body).toEqual({ site_id: 1, env: 'A=1', apply: 'auto' });
});

test('request bodies: the card\'s own changed fields, its accepted linked fields and nothing else', () => {
    const set = answers('running');
    const ctx = buildCtx({ context: demo.admin.context, ...set });
    const edit = (id, changes, extra = {}) => {
        const card = cardById(id);
        const before = cardValues(card, ctx);
        return { card, before, after: { ...before, ...changes }, ...extra };
    };
    const options = { siteId: 1, saveModel };
    // A drawer is the engine with exactly one dirty card.
    expect(saveRequests([edit('health', { healthPath: '/healthz', healthWatchInterval: '45' })], options)).toEqual([
        { endpoint: 'app/save', body: { site_id: 1, healthPath: '/healthz', healthWatchInterval: 45, apply: 'auto' }, cards: ['health'] },
    ]);
    // "Save, restart later".
    expect(saveRequests([edit('env', { env: 'LOG_LEVEL=debug' })], { ...options, mode: 'defer' })[0].body).toEqual({ site_id: 1, env: 'LOG_LEVEL=debug', apply: 'defer' });
    // Nothing changed: no request.
    expect(saveRequests([edit('env', {})], options)).toEqual([]);
    expect(saveRequests([], options)).toEqual([]);
    // Accepted linked fields travel in the same request; a kept one is left out.
    const web = edit('web', { listen: 'unix' }, { accepted: [{ field: 'startCmd', to: './bin/app --socket $RUNWAY_SOCKET' }] });
    expect(saveRequests([web], options)[0].body).toEqual({ site_id: 1, listen: 'unix', startCmd: './bin/app --socket $RUNWAY_SOCKET', apply: 'auto' });
    expect(saveFields([web])).toEqual(['listen', 'startCmd']);
    expect(saveRequests([edit('web', { listen: 'unix' }, { kept: { startCmd: './bin/app' } })], options)[0].body).toEqual({ site_id: 1, listen: 'unix', apply: 'auto' });
    // A command the user keeps while the runtime changes is sent with its current value: the server
    // would otherwise replace it by the default of the new runtime.
    const source = edit('source', { runtime: 'php', toolchain: 'plesk-8.4' }, { accepted: [{ field: 'buildCmd', to: '' }], kept: { startCmd: './bin/app' } });
    expect(saveRequests([source], options)[0].body).toEqual({ site_id: 1, runtime: 'php', toolchain: 'plesk-8.4', buildCmd: '', startCmd: './bin/app', apply: 'auto' });
    // Only the document root: its own path on the server, no "apply". With another field it is one request with "auto".
    expect(saveRequests([edit('web', { documentRoot: 'apps/gotest.local/public' })], options)[0].body).toEqual({ site_id: 1, documentRoot: 'apps/gotest.local/public' });
    expect(saveRequests([edit('web', { documentRoot: 'public', mountPath: '/api', mode: 'path' })], options)[0].body)
        .toEqual({ site_id: 1, mode: 'path', mountPath: '/api', documentRoot: 'public', apply: 'auto' });
    // Without the server's table no "apply" is sent.
    expect(saveRequests([edit('env', { env: 'A=1' })], { siteId: 1 })[0].body).toEqual({ site_id: 1, env: 'A=1' });
    // The limits are sent only when they changed.
    expect(saveRequests([edit('limits', { memoryMb: '512' })], options)[0].body).toEqual({ site_id: 1, memoryMb: 512, apply: 'auto' });
    // Operations: only the changed option keys of the card; the helper merges with the stored ones.
    expect(saveRequests([edit('history', { history_limit: '50' })], options)).toEqual([
        { endpoint: 'app/operations', body: { site_id: 1, action: 'save', options: { history_limit: 50 } }, cards: ['history'] },
    ]);
    expect(saveRequests([edit('releases', { shared_paths: 'storage\nuploads\n' })], options)[0].body.options).toEqual({ shared_paths: ['storage', 'uploads'] });
    // The signing secret is write-only: untouched it is not sent.
    expect(saveRequests([edit('notifications', { notification_url: 'https://example.com/hook' })], options)[0].body.options).toEqual({ notification_url: 'https://example.com/hook' });
    expect(saveRequests([edit('notifications', { notification_secret: 's3cret-s3cret-s3cret' })], options)[0].body.options).toEqual({ notification_secret: 's3cret-s3cret-s3cret' });
    // Scheduled tasks: the whole list, once.
    const tasks = [{ name: 'Nightly', command: 'true', schedule: 'daily', timeout: 60, enabled: true }];
    expect(saveRequests([edit('schedules', { schedules: tasks })], options)).toEqual([
        { endpoint: 'app/schedules', body: { site_id: 1, action: 'save', schedules: tasks }, cards: ['schedules'] },
    ]);
    // Isolation: the whole policy.
    const policy = cardValues(cardById('isolation'), ctx);
    expect(policy).toMatchObject({ enabled: false, network: 'shared' });
    expect(saveRequests([edit('isolation', { enabled: true })], options)).toEqual([
        { endpoint: 'app/isolation', body: { site_id: 1, options: { ...policy, enabled: true } }, cards: ['isolation'] },
    ]);
    expect(saveRequests([edit('isolation', {})], options)).toEqual([]);
});

test('the save bar: all dirty cards at once, one request per endpoint, operations first', () => {
    const set = answers('running');
    const ctx = buildCtx({ context: demo.admin.context, ...set });
    const edit = (id, changes, extra = {}) => {
        const card = cardById(id);
        const before = cardValues(card, ctx);
        return { card, before, after: { ...before, ...changes }, ...extra };
    };
    const edits = [
        edit('env', { env: 'A=1' }),
        edit('history', { history_limit: 5 }),
        edit('commands', { startCmd: './bin/app --verbose' }),
        edit('backup', { backup: true }),
        edit('health', {}),
        edit('web', { mountPath: '/api', mode: 'path' }),
    ];
    const requests = saveRequests(edits, { siteId: 1, saveModel });
    // In this order the second request can never be refused because of the first.
    expect(requests).toEqual([
        { endpoint: 'app/operations', body: { site_id: 1, action: 'save', options: { history_limit: 5, backup: true } }, cards: ['history', 'backup'] },
        { endpoint: 'app/save', body: { site_id: 1, env: 'A=1', startCmd: './bin/app --verbose', mode: 'path', mountPath: '/api', apply: 'auto' }, cards: ['env', 'commands', 'web'] },
    ]);
    // The combined effect is the highest level of all changed fields.
    const fields = saveFields(edits);
    expect(fields).toEqual(['env', 'startCmd', 'mode', 'mountPath']);
    const save = describeSave(input(set, fields, { before: { mode: 'web' }, after: { mode: 'path' } }));
    // Every change that touches the process may wait (the URL path is live): the bar offers the second button too.
    expect(brief(save)).toEqual(['restart', 'restart', 'warning', 'restart', 'auto', 'deferRestart', ['defer']]);
    // One change that cannot wait takes the second button away for the whole bar.
    const withProcesses = saveFields([...edits, edit('processes', { workers: [{ name: 'queue', command: 'run', enabled: true }] })]);
    expect(brief(describeSave(input(set, withProcesses, { before: { mode: 'web' }, after: { mode: 'path' } })))).toEqual(['restart', 'restart', 'warning', 'restart', 'auto', null, []]);
    // Scheduled tasks have their own save, after the others when it is asked for together.
    const withTasks = saveRequests([...edits, edit('schedules', { schedules: [] })], { siteId: 1, saveModel });
    expect(withTasks.map(request => request.endpoint)).toEqual(['app/operations', 'app/save', 'app/schedules']);
    // Isolation never joins the bar.
    expect(() => saveRequests([...edits, edit('isolation', { enabled: true })], { siteId: 1, saveModel })).toThrow();
    // The same edit in a drawer (one card) and in the bar (the card among clean ones) gives the same body.
    registryCards().forEach(card => {
        const before = cardValues(card, ctx);
        const after = { ...before, ...sampleEdit(card, before) };
        const alone = saveRequests([{ card, before, after }], { siteId: 1, saveModel });
        const clean = CARDS.filter(other => other.endpoint && other.id !== card.id && other.endpoint !== 'app/isolation' && card.endpoint !== 'app/isolation')
            .map(other => ({ card: other, before: cardValues(other, ctx), after: cardValues(other, ctx) }));
        expect([card.id, saveRequests([...clean, { card, before, after }], { siteId: 1, saveModel })]).toEqual([card.id, alone]);
        expect([card.id, alone.length]).toEqual([card.id, 1]);
    });
});

test('lib/saveModel.js is its three parts, exported as one', () => {
    const parts = { ...saveValuesModule, ...saveEffectModule, ...saveRequestsModule };
    expect(Object.keys(saveModelModule).sort()).toEqual(Object.keys(parts).sort());
    Object.keys(parts).forEach(name => expect([name, saveModelModule[name] === parts[name]]).toEqual([name, true]));
    // No name is exported by two parts.
    expect(Object.keys(saveValuesModule).length + Object.keys(saveEffectModule).length + Object.keys(saveRequestsModule).length).toBe(Object.keys(parts).length);
    ['changedFields', 'apiValue', 'envVariables', 'describeSave', 'saveRequests', 'saveFields'].forEach(name => expect([name, typeof saveModelModule[name]]).toEqual([name, 'function']));
});

/** Every card that saves something. */
function registryCards() {
    return CARDS.filter(card => card.endpoint);
}

/** A change of the first field of a card, whatever its type. */
function sampleEdit(card, before) {
    const field = card.fields[0];
    const value = before[field];
    if (typeof value === 'boolean') {
        return { [field]: !value };
    }
    if (typeof value === 'number') {
        return { [field]: value + 1 };
    }
    if (Array.isArray(value)) {
        return { [field]: [...value, field === 'schedules' ? { name: 'x', command: 'true', schedule: 'daily', timeout: 60, enabled: true } : 'extra'] };
    }
    return { [field]: `${value || ''}x` };
}
