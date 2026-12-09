// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import {
    Alert, Button, Form, FormField, FormFieldCheckbox, FormFieldSelect, FormFieldText, Panel, Section, Select, SelectOption, Status, Text,
    Translate, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { formErrors } from '../lib/api';
import Mono from '../components/Mono';
import EnvEditor from './EnvEditor';
import { documentRootChange, normalDocumentRoot } from '../lib/documentRoot';
import { helperText, isObject, isolate, runtimeDefaults, runtimeName, unixSupported } from '../lib/format';
import {
    MAX_WORKERS, changeWorkerField, isWorkerField, newWorker, workerErrors, workerValues, workersBody,
} from '../lib/workers';

const ADVANCED = ['buildCmd', 'startCmd', 'env', 'mountPath', 'changeDocumentRoot', 'documentRoot', 'staticPaths', 'healthPath', 'healthMatch', 'healthWatch',
    'healthWatchInterval', 'healthWatchFailures', 'proxyTimeout', 'proxyBuffering', 'autoDeploy', 'memoryMb', 'cpuPercent', 'tasks',
    'zeroDowntime', 'readyTimeout', 'drainSeconds'];
const LIMITS = ['memoryMb', 'cpuPercent', 'tasks'];
const FRAMEWORK_PRESETS = {
    node: [
        { id: 'nextjs', label: 'Next.js', buildCmd: 'npm run build', startCmd: 'npx next start -p ${PORT}', staticPaths: '/_next/static', healthPath: '/' },
        { id: 'nuxt', label: 'Nuxt', buildCmd: 'npm run build', startCmd: 'node .output/server/index.mjs', staticPaths: '/_nuxt', healthPath: '/' },
        { id: 'nestjs', label: 'NestJS', buildCmd: 'npm run build', startCmd: 'node dist/main.js', staticPaths: '', healthPath: '/health' },
        { id: 'express', label: 'Express / Fastify', buildCmd: '', startCmd: 'node server.js', staticPaths: '/public', healthPath: '/healthz' },
    ],
    python: [
        { id: 'django', label: 'Django (Gunicorn)', buildCmd: 'python manage.py collectstatic --noinput', startCmd: 'gunicorn config.wsgi:application --bind ${LISTEN_ADDR}', staticPaths: '/static', healthPath: '/' },
        { id: 'fastapi', label: 'FastAPI (Uvicorn)', buildCmd: '', startCmd: 'uvicorn main:app --host 127.0.0.1 --port ${PORT}', staticPaths: '', healthPath: '/health' },
        { id: 'flask', label: 'Flask (Gunicorn)', buildCmd: '', startCmd: 'gunicorn app:app --bind ${LISTEN_ADDR}', staticPaths: '/static', healthPath: '/' },
    ],
    bun: [
        { id: 'elysia', label: 'Elysia / Hono', buildCmd: '', startCmd: 'bun run src/index.ts', staticPaths: '/public', healthPath: '/healthz' },
    ],
    php: [
        { id: 'laravel', label: 'Laravel (Octane / FrankenPHP)', buildCmd: 'composer install --no-dev --optimize-autoloader', startCmd: '', staticPaths: '/build\n/storage', healthPath: '/up' },
    ],
    dotnet: [
        { id: 'aspnet', label: 'ASP.NET Core', buildCmd: 'dotnet publish -c Release -o out', startCmd: 'dotnet out/App.dll', staticPaths: '/wwwroot', healthPath: '/health' },
    ],
    go: [
        { id: 'fiber', label: 'Go Web / Gin / Fiber', buildCmd: 'go build -o app .', startCmd: './app', staticPaths: '/static', healthPath: '/healthz' },
    ],
    rust: [
        { id: 'axum', label: 'Axum / Actix Web', buildCmd: 'cargo build --release', startCmd: './target/release/app', staticPaths: '', healthPath: '/healthz' },
    ],
};
// Fields the default commands depend on.
const DEFAULTS_INPUTS = ['runtime', 'toolchain', 'listen', 'mode'];
const monospace = { fontFamily: 'Menlo, Consolas, "Liberation Mono", monospace', fontSize: '12px' };
// Commands, variables and paths are code: left-to-right also in right-to-left panel languages
// (Arabic, Hebrew), where the form itself is mirrored.
const codeInput = { style: monospace, spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none', dir: 'ltr' };
const pathInput = { spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none', dir: 'ltr' };
const numberInput = { inputMode: 'numeric', spellCheck: false, dir: 'ltr' };
const noticeStyle = { display: 'inline-block', marginInlineStart: '12px', verticalAlign: 'middle' };
// One additional process of the list editor.
const workerStyle = { borderTop: '1px solid rgba(128, 128, 128, 0.3)', paddingTop: '12px', marginBottom: '16px' };
// How long the confirmation or warning next to "Use the default commands" stays visible.
const NOTICE_MS = 5000;

const text = value => (value === null || value === undefined ? '' : String(value));

/** An application root as the helper stores it: forward slashes, no leading or trailing slash. */
const normalRoot = value => String(value || '').split('\\').join('/').replace(/^[ /]+|[ /]+$/g, '');

/**
 * The domain's document root from api/app (Plesk's setting, relative to the home directory like
 * the application root), '' when unknown.
 */
const currentDocumentRoot = data => (isObject(data.domain) && typeof data.domain.documentRoot === 'string' ? data.domain.documentRoot : '');

/**
 * The document root (an entry of api/app documentRoots: {domain, path}, relative to the
 * subscription home directory) that an application root lies in, compared as text, or null. The
 * web server serves the files there whenever it does not pass a request to the application.
 */
export const documentRootOf = (appRoot, roots) => {
    const path = normalRoot(appRoot);
    if (!path || !Array.isArray(roots)) {
        return null;
    }
    return roots.filter(root => isObject(root) && typeof root.path === 'string' && root.path !== ''
        && (path === root.path || path.indexOf(`${root.path}/`) === 0))[0] || null;
};

/** Caps of the zero-downtime timeouts from api/app (server settings), with the defaults of the server settings. */
const zeroDowntimeCaps = data => {
    const caps = isObject(data.zeroDowntimeCaps) ? data.zeroDowntimeCaps : {};
    return {
        ready: typeof caps.ready === 'number' ? caps.ready : 120,
        drain: typeof caps.drain === 'number' ? caps.drain : 30,
    };
};

/** A stored timeout (or its default) within the current cap: PHP sends the stored values clamped the same way. */
const capped = (value, fallback, cap) => {
    const raw = value === null || value === undefined || value === '' ? fallback : value;
    const number = Number(raw);
    return Number.isFinite(number) && number > cap ? cap : raw;
};

/** Form values from api/app data (tolerates missing fields). */
export const formValues = data => {
    const config = isObject(data.config) ? data.config : {};
    const limits = isObject(data.limits) ? data.limits : {};
    const caps = zeroDowntimeCaps(data);
    const listen = config.listen || 'tcp';
    return {
        enabled: Boolean(config.enabled),
        runtime: text(config.runtime),
        toolchain: text(config.toolchain),
        appRoot: text(config.appRoot),
        mode: config.mode || (listen === 'none' ? 'worker' : 'web'),
        listen,
        mountPath: text(config.mountPath),
        // Plesk's setting, not part of the configuration: the current value of the domain.
        documentRoot: currentDocumentRoot(data),
        changeDocumentRoot: false,
        staticPaths: Array.isArray(config.staticPaths) ? config.staticPaths.join('\n') : text(config.staticPaths),
        healthPath: text(config.healthPath),
        // Expected response content of the health check ("" = only the status counts).
        healthMatch: text(config.healthMatch),
        // Health watch: defaults 30 s and 3 failed checks in a row.
        healthWatch: Boolean(config.healthWatch),
        healthWatchInterval: text(config.healthWatchInterval || 30),
        healthWatchFailures: text(config.healthWatchFailures || 3),
        proxyTimeout: text(config.proxyTimeout || 0),
        proxyBuffering: config.proxyBuffering !== false,
        buildCmd: text(config.buildCmd),
        startCmd: text(config.startCmd),
        autoDeploy: config.autoDeploy !== false,
        zeroDowntime: Boolean(config.zeroDowntime),
        // Defaults 60 and 10; a lowered cap of the server settings applies to them too, so that
        // ticking the checkbox does not send a value the server refuses.
        readyTimeout: text(capped(config.readyTimeout, 60, caps.ready)),
        drainSeconds: text(capped(config.drainSeconds, 10, caps.drain)),
        env: typeof data.env === 'string' ? data.env : '',
        // Additional processes: [{name, command, enabled}].
        workers: workerValues(config.workers),
        memoryMb: text(limits.memoryMb || 0),
        cpuPercent: text(limits.cpuPercent || 0),
        tasks: text(limits.tasks || 0),
    };
};

/**
 * Request body of api/app/save. A runtime without builds (prebuilt binary) sends an empty build
 * command (a hidden one of another runtime must not run). The limits are sent only when the
 * administrator changed them: untouched, the application keeps following the server defaults.
 */
const requestBody = (values, data, isAdmin, supportsBuild, openedRoot) => {
    const initial = formValues(data);
    const body = {
        enabled: Boolean(values.enabled),
        runtime: values.runtime,
        toolchain: values.toolchain,
        appRoot: values.appRoot.trim(),
        mode: values.mode,
        listen: values.mode === 'worker' ? 'none' : values.listen,
        mountPath: values.mountPath.trim(),
        staticPaths: values.staticPaths.split(/[\r\n,]+/).map(item => item.trim()).filter(Boolean),
        healthPath: values.healthPath.trim(),
        buildCmd: supportsBuild ? values.buildCmd : '',
        startCmd: values.startCmd,
        autoDeploy: Boolean(values.autoDeploy),
        // Additional processes (also for workers).
        workers: workersBody(values.workers),
    };
    // Zero-downtime deployments: not for workers; the timeouts only while the setting is on (a
    // lowered cap must not block saving an application that does not use them).
    if (values.mode !== 'worker') {
        body.zeroDowntime = Boolean(values.zeroDowntime);
        if (values.zeroDowntime) {
            ['readyTimeout', 'drainSeconds'].forEach(key => {
                const raw = String(values[key]).trim();
                body[key] = /^\d+$/.test(raw) ? parseInt(raw, 10) : raw;
            });
        }
        // Expected response content: as typed (the server trims it and refuses it without a path).
        body.healthMatch = values.healthMatch;
        // Health watch: the interval and the failures only while it is on.
        body.healthWatch = Boolean(values.healthWatch);
        if (values.healthWatch) {
            ['healthWatchInterval', 'healthWatchFailures'].forEach(key => {
                const raw = String(values[key]).trim();
                body[key] = /^\d+$/.test(raw) ? parseInt(raw, 10) : raw;
            });
        }
        const rawProxyTimeout = String(values.proxyTimeout || '0').trim();
        body.proxyTimeout = /^\d+$/.test(rawProxyTimeout) ? parseInt(rawProxyTimeout, 10) : rawProxyTimeout;
        body.proxyBuffering = Boolean(values.proxyBuffering);
    }
    // env is omitted when the stored variables could not be loaded (the helper keeps them).
    if (typeof data.env === 'string') {
        body.env = values.env;
    }
    // The document root (Plesk's setting): only when this user may change it, the field is shown (not
    // for workers) and it differs from the value the form was opened with, so that a change made in
    // Plesk meanwhile is never undone by saving other settings.
    if (documentRootChange(values, data.documentRootAllowed === true, openedRoot)) {
        body.documentRoot = values.documentRoot.trim();
    }
    if (isAdmin) {
        LIMITS.forEach(key => {
            const raw = String(values[key]).trim();
            if (raw === String(initial[key]).trim()) {
                return;
            }
            body[key] = /^\d+$/.test(raw) ? parseInt(raw, 10) : raw;
        });
    }
    return body;
};

/**
 * Settings form of the domain page with progressive disclosure: the basic fields are always
 * visible, commands, environment, URL paths, triggers and limits are in "Advanced".
 * Validation errors of api/app/save appear under the fields.
 */
const SettingsForm = ({ data, runtimes, isAdmin = false, saving = false, error = null, onSave, api = null, siteId = null }) => {
    // The values the form was opened with (the page remounts the form after every save): the save
    // compares against them to send the document root only when it was changed, and only it when
    // nothing else changed.
    const [opened] = useState(() => {
        const initial = formValues(data);
        // e.g. PHP with the built-in server: its default command cannot use a Unix socket.
        if (initial.listen === 'unix' && !unixSupported(data.defaults, initial.runtime, initial.toolchain)) {
            initial.listen = 'tcp';
        }
        return initial;
    });
    const [values, setValues] = useState(opened);
    const [advanced, setAdvanced] = useState(false);
    // The "Additional processes" section is open while the application has some.
    const [processesOpen, setProcessesOpen] = useState(() => opened.workers.length > 0);
    const [pingBusy, setPingBusy] = useState(false);
    const [pingResult, setPingResult] = useState(null);
    const [selectedPreset, setSelectedPreset] = useState('');

    const testHealthEndpoint = () => {
        if (!api || !siteId) return;
        setPingBusy(true);
        setPingResult(null);
        api.post('app/health-ping', {
            site_id: siteId,
            health_path: values.healthPath,
            health_match: values.healthMatch,
        }).then(result => {
            setPingBusy(false);
            setPingResult(result);
        }).catch(err => {
            setPingBusy(false);
            setPingResult({ healthy: false, detail: err.message, latency_ms: 0 });
        });
    };
    // Visible result of the last click on "Use the default commands" ({ applied }, null: none);
    // every click sets a new object, which restarts the timer that hides it.
    const [defaultsNotice, setDefaultsNotice] = useState(null);
    const translate = useTranslate();
    const toolchains = isObject(data.toolchains) ? data.toolchains : {};
    const defaults = isObject(data.defaults) ? data.defaults : {};
    const meta = runtimes.filter(item => item.key === values.runtime)[0] || null;
    const kind = (meta && meta.toolchain) || 'managed';
    const installed = Array.isArray(toolchains[values.runtime]) ? toolchains[values.runtime] : [];
    const supportsBuild = !meta || meta.supports_build !== false;
    const worker = values.mode === 'worker';
    const unixOk = unixSupported(defaults, values.runtime, values.toolchain);
    // Zero-downtime deployments: customers may turn them on only when the administrator allows it
    // (the setting stays editable once it is on, so it can be turned off).
    const zeroAllowed = data.zeroDowntimeAllowed !== false || formValues(data).zeroDowntime;
    // Upper limits of the timeouts (0 is a valid drain cap).
    const caps = zeroDowntimeCaps(data);
    // Default commands of the chosen runtime, listen mode and toolchain (null: none known).
    const commandDefaults = runtimeDefaults(defaults, values.runtime, values.listen, values.toolchain);
    const fieldErrors = error && error.fieldErrors ? error.fieldErrors : null;
    // Errors of the additional processes: per field in the nested shape of the Form, the list's own below its title.
    const processErrors = workerErrors(fieldErrors);
    const errors = formErrors(error);
    Object.keys(errors).forEach(key => {
        if (key === 'workers' || isWorkerField(key)) {
            delete errors[key];
        }
    });
    Object.assign(errors, processErrors.form);
    // The domain's document root (Plesk's setting): editable when this user may change the hosting
    // settings of the domain. The typed value replaces the current one in the warnings below only
    // while the save would send it (requestBody: not for workers, with the permission, changed).
    const documentRootAllowed = data.documentRootAllowed === true;
    const documentRoot = currentDocumentRoot(data);
    const typedValue = normalDocumentRoot(values.documentRoot);
    const rootSent = documentRootChange(values, documentRootAllowed, opened.documentRoot);
    const typedRoot = rootSent ? typedValue : documentRoot;
    const rootChanged = typedRoot !== documentRoot;
    const plannedRoots = (Array.isArray(data.documentRoots) ? data.documentRoots : [])
        .map(root => (isObject(root) && root.own && typedRoot ? { ...root, path: typedRoot } : root));
    // A warning (never an error: saving stays possible) while the application root lies in a
    // document root: what is typed compared as text, the stored root also with symbolic links
    // resolved (api/app appRootDocumentRoot, unless it names this domain's root, which changes).
    const exposed = documentRootOf(values.appRoot, plannedRoots)
        || (isObject(data.appRootDocumentRoot) && isObject(data.config) && normalRoot(values.appRoot) === normalRoot(data.config.appRoot)
            && !(data.appRootDocumentRoot.own && rootChanged)
            ? data.appRootDocumentRoot : null);
    // Suggested document root: the first candidate directory (wwwroot, dist, public, ...) of the
    // runtime that the inspection found in the stored application root (api/app documentRootSuggestions).
    const suggestions = isObject(data.documentRootSuggestions) && Array.isArray(data.documentRootSuggestions[values.runtime])
        ? data.documentRootSuggestions[values.runtime] : [];
    const suggestion = documentRootAllowed && isObject(data.config) && normalRoot(values.appRoot) === normalRoot(data.config.appRoot)
        && typeof suggestions[0] === 'string' && suggestions[0] !== typedValue ? suggestions[0] : null;
    // A document root inside the application root: builds create files that the web server cannot
    // read (umask 027), so Runway makes them readable after builds, document root changes and
    // periodic checks of later uploads (docs/DESIGN.md section 6); the hint says so.
    const appRootPath = normalRoot(values.appRoot);
    const rootInApp = Boolean(supportsBuild && appRootPath && typedRoot.indexOf(`${appRootPath}/`) === 0);
    // The expected response content and the health watch need a health check path: disabled
    // without one, unless they are set (so they can still be cleared or turned off). Any character
    // keeps the content field open: the server trims fewer characters than String.trim() does.
    const healthPathSet = String(values.healthPath || '').trim() !== '';
    const healthNeedsPath = healthPathSet ? null : <span>{' '}<Translate content="Domain.form.healthNeedsPath" /></span>;

    // Validation errors in the advanced part open it.
    useEffect(() => {
        if (fieldErrors && Object.keys(fieldErrors).some(key => ADVANCED.indexOf(key) !== -1)) {
            setAdvanced(true);
        }
        if (fieldErrors && Object.keys(fieldErrors).some(key => key === 'workers' || isWorkerField(key))) {
            setProcessesOpen(true);
        }
    }, [error]); // eslint-disable-line react-hooks/exhaustive-deps

    // The confirmation or warning of "Use the default commands" disappears after a while (a new
    // click restarts the timer).
    useEffect(() => {
        if (!defaultsNotice) {
            return undefined;
        }
        const timer = setTimeout(() => setDefaultsNotice(null), NOTICE_MS);
        return () => clearTimeout(timer);
    }, [defaultsNotice]);

    // Fields rendered right now: errors of other fields are listed in the alert above the form.
    const visible = ['enabled', 'runtime', 'appRoot', 'mode', 'startCmd', 'env', 'autoDeploy']
        .concat(supportsBuild ? ['buildCmd'] : [])
        .concat(kind !== 'none' ? ['toolchain'] : [])
        .concat(worker ? [] : ['listen', 'documentRoot', 'staticPaths', 'healthPath', 'healthMatch', 'healthWatch', 'proxyTimeout', 'proxyBuffering', 'zeroDowntime'])
        .concat(!worker && values.healthWatch ? ['healthWatchInterval', 'healthWatchFailures'] : [])
        .concat(!worker && values.zeroDowntime ? ['readyTimeout', 'drainSeconds'] : [])
        .concat(values.mode === 'path' ? ['mountPath'] : [])
        .concat(isAdmin ? LIMITS : []);
    const otherErrors = fieldErrors
        ? Object.keys(fieldErrors).filter(key => visible.indexOf(key) === -1 && key !== 'workers' && !isWorkerField(key))
            .map(key => [].concat(fieldErrors[key]).join(' '))
        : [];

    // A configured application whose only change is the document root gets the body {documentRoot}:
    // the server then changes the document root and leaves the application alone (no build, no
    // restart, a stopped application stays stopped; docs/DESIGN.md section 6).
    const onSubmit = () => {
        const body = requestBody(values, data, isAdmin, supportsBuild, opened.documentRoot);
        if (data.configured === true && Object.prototype.hasOwnProperty.call(body, 'documentRoot')) {
            const rest = { ...body };
            delete rest.documentRoot;
            const before = requestBody(opened, data, isAdmin, supportsBuild, opened.documentRoot);
            if (JSON.stringify(rest) === JSON.stringify(before)) {
                onSave({ documentRoot: body.documentRoot });
                return;
            }
        }
        onSave(body);
    };

    const onFieldChange = (name, value) => {
        if (isWorkerField(name)) {
            setValues(prev => ({ ...prev, workers: changeWorkerField(prev.workers, name, value) }));
            return;
        }
        const defaultsChange = DEFAULTS_INPUTS.indexOf(name) !== -1;
        // The notice of "Use the default commands" was about the defaults before this change.
        if (defaultsChange) {
            setDefaultsNotice(null);
        }
        setValues(prev => {
            const next = { ...prev, [name]: value };
            if (name === 'runtime' && value !== prev.runtime) {
                const list = Array.isArray(toolchains[value]) ? toolchains[value] : [];
                if (!list.some(item => item.id === prev.toolchain)) {
                    next.toolchain = list.length ? list[0].id : '';
                }
            }
            if (name === 'mode') {
                if (value === 'worker') {
                    next.listen = 'none';
                } else if (prev.listen === 'none') {
                    next.listen = 'tcp';
                }
                if (value === 'path') {
                    setAdvanced(true);
                }
            }
            if (next.listen === 'unix' && !unixSupported(defaults, next.runtime, next.toolchain)) {
                next.listen = 'tcp';
            }
            // The default commands depend on runtime, listen mode and (PHP) toolchain: follow a
            // change unless the user edited the command.
            if (defaultsChange) {
                const before = runtimeDefaults(defaults, prev.runtime, prev.listen, prev.toolchain) || {};
                const after = runtimeDefaults(defaults, next.runtime, next.listen, next.toolchain) || {};
                if (!prev.buildCmd.trim() || prev.buildCmd === before.build_cmd) {
                    next.buildCmd = text(after.build_cmd);
                }
                if (!prev.startCmd.trim() || prev.startCmd === before.start_cmd) {
                    next.startCmd = text(after.start_cmd);
                }
            }
            return next;
        });
    };

    /**
     * Puts the default commands of the chosen runtime, listen mode and toolchain into the form.
     * They often are the current commands already (the stored ones, or a change of runtime or
     * listen mode followed the defaults by itself), so the field values do not change: a
     * confirmation next to the button shows that the click did its work. Without a default
     * start command (e.g. .NET with a solution, several projects or no project yet) the commands
     * are kept, as an empty start command cannot be saved, and a warning says why.
     */
    const useDefaults = () => {
        const current = commandDefaults || {};
        if (!text(current.start_cmd).trim()) {
            setDefaultsNotice({ applied: false });
            return;
        }
        setValues(prev => ({ ...prev, buildCmd: text(current.build_cmd), startCmd: text(current.start_cmd) }));
        setDefaultsNotice({ applied: true });
    };

    const runtimePresets = FRAMEWORK_PRESETS[values.runtime] || [];
    const applyFrameworkPreset = presetId => {
        setSelectedPreset(presetId);
        const preset = runtimePresets.find(item => item.id === presetId);
        if (!preset) {
            return;
        }
        setValues(prev => {
            const next = { ...prev };
            if (supportsBuild && preset.buildCmd !== undefined) {
                next.buildCmd = preset.buildCmd;
            }
            if (preset.startCmd) {
                next.startCmd = preset.startCmd;
            } else if (!next.startCmd.trim() && commandDefaults && commandDefaults.start_cmd) {
                next.startCmd = text(commandDefaults.start_cmd);
            }
            if (preset.staticPaths) {
                next.staticPaths = preset.staticPaths;
            }
            if (!worker && preset.healthPath) {
                next.healthPath = preset.healthPath;
            }
            return next;
        });
        setDefaultsNotice({ applied: true });
    };

    const addWorker = () => setValues(prev => ({ ...prev, workers: [...prev.workers, newWorker()] }));
    const removeWorker = index => setValues(prev => ({ ...prev, workers: prev.workers.filter((_item, position) => position !== index) }));

    const toolchainOptions = installed.map(item => ({ id: String(item.id), label: item.label || String(item.id) }));
    if (values.toolchain && !toolchainOptions.some(item => item.id === values.toolchain)) {
        toolchainOptions.push({ id: values.toolchain, label: values.toolchain, missing: true });
    }

    let toolchainDescription = <Translate content="Domain.form.toolchainHint" />;
    if (!installed.length) {
        toolchainDescription = kind === 'detected'
            ? <Translate content="Domain.form.toolchainNoneDetected" />
            : <Translate content="Domain.form.toolchainNoneInstalled" />;
    }


    return (
        <Panel title={<Translate content="Domain.form.title" />}>
            {fieldErrors && (
                <Alert intent="danger">
                    <Translate content="Common.fixErrors" />
                    {otherErrors.map(message => <div key={message}>{message}</div>)}
                </Alert>
            )}
            <Form
                values={values}
                errors={errors}
                state={saving ? 'submit' : undefined}
                onFieldChange={onFieldChange}
                onSubmit={onSubmit}
                submitButton={{ children: <Translate content="Domain.form.save" /> }}
                applyButton={false}
                cancelButton={false}
            >
                <FormFieldCheckbox
                    name="enabled"
                    label={<Translate content="Domain.form.enabled" />}
                    description={<Translate content="Domain.form.enabledHint" />}
                />
                <FormFieldSelect
                    name="runtime"
                    label={<Translate content="Domain.form.runtime" />}
                    description={meta && meta.hint ? helperText(translate, meta.hint_key, null, meta.hint) : <Translate content="Domain.form.runtimeHint" />}
                    required
                >
                    {runtimes.map(item => (
                        <SelectOption
                            key={item.key}
                            value={item.key}
                            disabled={!data.isAdmin && data.planPolicy && !data.planPolicy.allowedRuntimes.includes(item.key) && item.key !== values.runtime}
                        >{runtimeName(translate, item)}</SelectOption>
                    ))}
                    {values.runtime && !meta ? <SelectOption value={values.runtime}>{values.runtime}</SelectOption> : null}
                </FormFieldSelect>
                {kind !== 'none' && (
                    <FormFieldSelect
                        name="toolchain"
                        label={kind === 'detected' ? <Translate content="Domain.form.interpreter" /> : <Translate content="Domain.form.toolchain" />}
                        description={toolchainDescription}
                    >
                        {!toolchainOptions.length ? <SelectOption value="">—</SelectOption> : null}
                        {toolchainOptions.map(item => (
                            <SelectOption key={item.id} value={item.id}>
                                {item.missing ? <Translate content="Domain.form.toolchainMissing" params={{ version: isolate(item.id) }} /> : isolate(item.label)}
                            </SelectOption>
                        ))}
                    </FormFieldSelect>
                )}
                <FormFieldText
                    name="appRoot"
                    label={<Translate content="Domain.form.appRoot" />}
                    description={(
                        <span>
                            <Translate content="Domain.form.appRootHint" />
                            {exposed ? (
                                <span style={{ display: 'block', marginTop: '4px' }}>
                                    <Text intent="warning">
                                        <Translate
                                            content="Domain.form.appRootInDocroot"
                                            params={{
                                                domain: isolate(exposed.domain),
                                                path: isolate(exposed.path),
                                                file: isolate(values.runtime === 'dotnet' ? 'appsettings.json' : '.env'),
                                                suggestion: isolate(data.defaultAppRoot || 'apps'),
                                            }}
                                        />
                                    </Text>
                                </span>
                            ) : null}
                        </span>
                    )}
                    size="xl"
                    required
                    inputProps={pathInput}
                />
                <FormFieldSelect
                    name="mode"
                    label={<Translate content="Domain.form.mode" />}
                    description={<Translate content="Domain.form.modeHint" />}
                >
                    <SelectOption value="web">{translate('Domain.form.modeWeb')}</SelectOption>
                    <SelectOption value="path">{translate('Domain.form.modePath')}</SelectOption>
                    <SelectOption value="worker">{translate('Domain.form.modeWorker')}</SelectOption>
                </FormFieldSelect>
                {!worker && (
                    <FormFieldSelect
                        name="listen"
                        label={<Translate content="Domain.form.listen" />}
                        description={unixOk ? <Translate content="Domain.form.listenHint" /> : <Translate content="Domain.form.listenUnixUnsupported" />}
                    >
                        <SelectOption value="tcp">{translate('Domain.form.listenTcp')}</SelectOption>
                        {unixOk ? <SelectOption value="unix">{translate('Domain.form.listenUnix')}</SelectOption> : null}
                    </FormFieldSelect>
                )}

                <Section
                    title={<Translate content="Domain.form.advanced" />}
                    collapsible
                    collapsed={!advanced}
                    onToggle={collapsed => setAdvanced(!collapsed)}
                >
                    {values.mode === 'path' && (
                        <FormFieldText
                            name="mountPath"
                            label={<Translate content="Domain.form.mountPath" />}
                            description={<Translate content="Domain.form.mountPathHint" />}
                            placeholder="/api"
                            required
                            inputProps={pathInput}
                        />
                    )}
                    {supportsBuild && (
                        <FormFieldText
                            name="buildCmd"
                            label={<Translate content="Domain.form.buildCmd" />}
                            description={<Translate content="Domain.form.buildCmdHint" />}
                            multiline
                            rows={2}
                            size="fill"
                            inputProps={codeInput}
                        />
                    )}
                    <FormFieldText
                        name="startCmd"
                        label={<Translate content="Domain.form.startCmd" />}
                        description={worker ? <Translate content="Domain.form.startCmdWorkerHint" /> : <Translate content="Domain.form.startCmdHint" />}
                        size="fill"
                        inputProps={codeInput}
                    />
                    <FormField>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                            <Button ghost icon="reset" onClick={useDefaults} disabled={!commandDefaults}>
                                <Translate content="Domain.form.useDefaults" />
                            </Button>
                            {runtimePresets.length > 0 && (
                                <div style={{ width: '220px', maxWidth: '100%' }}>
                                    <Select
                                        size="fill"
                                        value={selectedPreset}
                                        placeholder={translate('Domain.form.frameworkPresetPlaceholder')}
                                        onChange={applyFrameworkPreset}
                                    >
                                        {runtimePresets.map(preset => (
                                            <SelectOption key={preset.id} value={preset.id}>{preset.label}</SelectOption>
                                        ))}
                                    </Select>
                                </div>
                            )}
                            {defaultsNotice && (
                                <span style={noticeStyle}>
                                    <Status intent={defaultsNotice.applied ? 'success' : 'warning'}>
                                        {defaultsNotice.applied
                                            ? <Translate content="Domain.form.useDefaultsDone" />
                                            : <Translate content="Domain.form.useDefaultsNone" />}
                                    </Status>
                                </span>
                            )}
                        </div>
                    </FormField>
                    <FormField
                        label={<Translate content="Domain.form.env" />}
                        description={typeof data.env === 'string' ? <Translate content="Domain.form.envHint" /> : <Translate content="Domain.form.envUnavailable" />}
                    >
                        <EnvEditor
                            value={values.env}
                            onChange={v => onFieldChange('env', v)}
                            disabled={typeof data.env !== 'string'}
                        />
                    </FormField>
                    {!worker && (
                        <FormFieldCheckbox
                            name="changeDocumentRoot"
                            label={<Translate content="Domain.form.changeDocumentRoot" />}
                            description={(
                                <span>
                                    <span style={{ display: 'block', marginBottom: '4px' }}>
                                        <Translate content="Domain.form.documentRoot" />: <Mono>{documentRoot || 'httpdocs'}</Mono>
                                    </span>
                                    <Translate content="Domain.form.keepDocumentRoot" />
                                </span>
                            )}
                            disabled={!documentRootAllowed}
                        />
                    )}
                    {!worker && values.changeDocumentRoot && (
                        <FormFieldText
                            name="documentRoot"
                            label={<Translate content="Domain.form.documentRoot" />}
                            description={(
                                <span>
                                    <span style={{ display: 'block', marginBottom: '4px' }}>
                                        <Translate content="Domain.form.documentRoot" />: <Mono>{documentRoot || 'httpdocs'}</Mono>
                                    </span>
                                    <Translate content="Domain.form.documentRootHint" />
                                    {' '}
                                    <Translate
                                        content="Domain.form.documentRootExample"
                                        params={{
                                            appRoot: isolate('apps/example.com'),
                                            documentRoot: isolate('apps/example.com/wwwroot'),
                                            prefix: isolate('/media'),
                                            folder: isolate('apps/example.com/wwwroot/media'),
                                        }}
                                    />
                                    {!documentRootAllowed ? <span>{' '}<Translate content="Domain.form.documentRootReadOnly" /></span> : null}
                                    {rootInApp ? (
                                        <span>
                                            {' '}
                                            <Translate content="Domain.form.documentRootBuildChmod" />
                                        </span>
                                    ) : null}
                                    {values.mode === 'path' ? (
                                        <span style={{ display: 'block', marginTop: '4px' }}>
                                            <Text intent="warning"><Translate content="Domain.form.documentRootPathMode" /></Text>
                                        </span>
                                    ) : null}
                                    {suggestion ? (
                                        <span style={{ display: 'block', marginTop: '4px' }}>
                                            <Translate content="Domain.form.documentRootSuggestion" params={{ path: isolate(suggestion) }} />
                                            {' '}
                                            <Button ghost onClick={() => onFieldChange('documentRoot', suggestion)}>
                                                <Translate content="Domain.form.documentRootUseSuggestion" />
                                            </Button>
                                        </span>
                                    ) : null}
                                </span>
                            )}
                            size="xl"
                            disabled={!documentRootAllowed}
                            placeholder="httpdocs"
                            inputProps={codeInput}
                        />
                    )}
                    {!worker && (
                        <FormFieldText
                            name="staticPaths"
                            label={<Translate content="Domain.form.staticPaths" />}
                            description={(
                                <span>
                                    <Translate content="Domain.form.staticPathsHint" />
                                    {' '}
                                    <Translate
                                        content="Domain.form.staticPathsExample"
                                        params={{ prefix: isolate('/assets'), url: isolate('/assets/app.css'), file: isolate('assets/app.css') }}
                                    />
                                </span>
                            )}
                            multiline
                            rows={3}
                            size="xl"
                            placeholder={'/assets\n/images'}
                            inputProps={codeInput}
                        />
                    )}
                    {!worker && (
                        <div>
                            <FormFieldText
                                name="healthPath"
                                label={<Translate content="Domain.form.healthPath" />}
                                description={<Translate content="Domain.form.healthPathHint" />}
                                placeholder="/healthz"
                                inputProps={pathInput}
                            />
                            {api && siteId && (
                                <div style={{ marginTop: '-8px', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                    <Button
                                        size="small"
                                        icon="refresh"
                                        disabled={pingBusy || !values.healthPath}
                                        state={pingBusy ? 'loading' : undefined}
                                        onClick={testHealthEndpoint}
                                    >
                                        <Translate content="Domain.form.testEndpoint" />
                                    </Button>
                                    {pingResult && (() => {
                                        const httpCode = pingResult.status_code ?? (pingResult.params && pingResult.params.code);
                                        const failDetail = pingResult.detail || translate('Domain.form.testEndpointFailed');
                                        return (
                                            <Status intent={pingResult.healthy ? 'success' : 'danger'}>
                                                {pingResult.healthy
                                                    ? `HTTP ${httpCode || 200} (${pingResult.latency_ms} ms)`
                                                    : `${failDetail}${httpCode ? ` [HTTP ${httpCode}]` : ''} (${pingResult.latency_ms} ms)`}
                                            </Status>
                                        );
                                    })()}
                                </div>
                            )}
                        </div>
                    )}
                    {!worker && (
                        <FormFieldText
                            name="healthMatch"
                            label={<Translate content="Domain.form.healthMatch" />}
                            description={(
                                <span>
                                    <Translate
                                        content="Domain.form.healthMatchHint"
                                        params={{ json: isolate('{"status":"ok"}'), text: isolate('Healthy') }}
                                    />
                                    {healthNeedsPath}
                                </span>
                            )}
                            placeholder={'{"status":"ok"}'}
                            size="xl"
                            disabled={!healthPathSet && !values.healthMatch}
                            inputProps={codeInput}
                        />
                    )}
                    {!worker && (
                        <FormFieldCheckbox
                            name="healthWatch"
                            label={<Translate content="Domain.form.healthWatch" />}
                            description={(
                                <span>
                                    <Translate content="Domain.form.healthWatchHint" />
                                    {healthNeedsPath}
                                </span>
                            )}
                            disabled={!healthPathSet && !values.healthWatch}
                        />
                    )}
                    {!worker && values.healthWatch && (
                        <FormFieldText
                            name="healthWatchInterval"
                            label={<Translate content="Domain.form.healthWatchInterval" />}
                            description={<Translate content="Domain.form.healthWatchIntervalHint" />}
                            size="md"
                            inputProps={numberInput}
                        />
                    )}
                    {!worker && values.healthWatch && (
                        <FormFieldText
                            name="healthWatchFailures"
                            label={<Translate content="Domain.form.healthWatchFailures" />}
                            description={<Translate content="Domain.form.healthWatchFailuresHint" />}
                            size="md"
                            inputProps={numberInput}
                        />
                    )}
                    {!worker && (
                        <FormFieldText
                            name="proxyTimeout"
                            label={<Translate content="Domain.form.proxyTimeout" />}
                            description={<Translate content="Domain.form.proxyTimeoutHint" />}
                            size="md"
                            inputProps={numberInput}
                        />
                    )}
                    {!worker && (
                        <FormFieldCheckbox
                            name="proxyBuffering"
                            label={<Translate content="Domain.form.proxyBuffering" />}
                            description={<Translate content="Domain.form.proxyBufferingHint" />}
                        />
                    )}
                    <FormFieldCheckbox
                        name="autoDeploy"
                        label={<Translate content="Domain.form.autoDeploy" />}
                        description={<Translate content="Domain.form.autoDeployHint" />}
                    />
                    {!worker && (
                        <FormFieldCheckbox
                            name="zeroDowntime"
                            label={<Translate content="Domain.form.zeroDowntime" />}
                            disabled={!zeroAllowed}
                            description={(
                                <span>
                                    <Translate content="Domain.form.zeroDowntimeHint" />
                                    {' '}
                                    <Translate content="Domain.form.zeroDowntimeCaveats" />
                                    {!zeroAllowed ? <span>{' '}<Translate content="Domain.form.zeroDowntimeAdminOnly" /></span> : null}
                                </span>
                            )}
                        />
                    )}
                    {!worker && values.zeroDowntime && (
                        <FormFieldText
                            name="readyTimeout"
                            label={<Translate content="Domain.form.readyTimeout" />}
                            description={<Translate content="Domain.form.readyTimeoutHint" params={{ max: String(caps.ready) }} />}
                            size="md"
                            inputProps={numberInput}
                        />
                    )}
                    {!worker && values.zeroDowntime && (
                        <FormFieldText
                            name="drainSeconds"
                            label={<Translate content="Domain.form.drainSeconds" />}
                            description={<Translate content="Domain.form.drainSecondsHint" params={{ max: String(caps.drain) }} />}
                            size="md"
                            inputProps={numberInput}
                        />
                    )}
                    {isAdmin && (
                        <FormFieldText
                            name="memoryMb"
                            label={<Translate content="Domain.form.memoryMb" />}
                            description={<Translate content="Domain.form.memoryMbHint" />}
                            size="md"
                            inputProps={numberInput}
                        />
                    )}
                    {isAdmin && (
                        <FormFieldText
                            name="cpuPercent"
                            label={<Translate content="Domain.form.cpuPercent" />}
                            description={<Translate content="Domain.form.cpuPercentHint" />}
                            size="md"
                            inputProps={numberInput}
                        />
                    )}
                    {isAdmin && (
                        <FormFieldText
                            name="tasks"
                            label={<Translate content="Domain.form.tasks" />}
                            description={<Translate content="Domain.form.tasksHint" />}
                            size="md"
                            inputProps={numberInput}
                        />
                    )}
                </Section>

                <Section
                    title={<Translate content="Domain.workers.title" />}
                    collapsible
                    collapsed={!processesOpen}
                    onToggle={collapsed => setProcessesOpen(!collapsed)}
                >
                    <div style={{ marginBottom: '12px' }}>
                        <Text intent="muted"><Translate content="Domain.workers.hint" /></Text>
                        {values.zeroDowntime && !worker && values.workers.length ? (
                            <div style={{ marginTop: '4px' }}>
                                <Text intent="muted"><Translate content="Domain.workers.zeroDowntimeHint" /></Text>
                            </div>
                        ) : null}
                    </div>
                    {processErrors.list.length ? (
                        <Alert intent="danger">{processErrors.list.map(message => <div key={message}>{message}</div>)}</Alert>
                    ) : null}
                    {!values.workers.length && (
                        <div style={{ marginBottom: '12px' }}><Text intent="muted"><Translate content="Domain.workers.empty" /></Text></div>
                    )}
                    {values.workers.map((item, index) => (
                        <div key={index} style={workerStyle}>
                            <div style={{ marginBottom: '8px' }}>
                                <Text bold>
                                    {item.name.trim()
                                        ? <Mono>{item.name.trim()}</Mono>
                                        : <Translate content="Domain.workers.process" params={{ number: String(index + 1) }} />}
                                </Text>
                            </div>
                            <FormFieldText
                                name={`workers[${index}][name]`}
                                label={<Translate content="Domain.workers.name" />}
                                description={<Translate content="Domain.workers.nameHint" />}
                                placeholder="queue"
                                size="md"
                                required
                                inputProps={pathInput}
                            />
                            <FormFieldText
                                name={`workers[${index}][command]`}
                                label={<Translate content="Domain.workers.command" />}
                                description={<Translate content="Domain.workers.commandHint" params={{ example: isolate('php artisan queue:work') }} />}
                                placeholder="php artisan queue:work"
                                size="fill"
                                required
                                inputProps={codeInput}
                            />
                            <FormFieldCheckbox name={`workers[${index}][enabled]`} label={<Translate content="Domain.workers.enabled" />} />
                            <Button ghost intent="danger" size="small" icon="recycle" onClick={() => removeWorker(index)}>
                                <Translate content="Domain.workers.remove" />
                            </Button>
                        </div>
                    ))}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <Button icon="plus" disabled={values.workers.length >= MAX_WORKERS} onClick={addWorker}>
                            <Translate content="Domain.workers.add" />
                        </Button>
                        {values.workers.length >= MAX_WORKERS && (
                            <Text intent="muted" fontSize="sm"><Translate content="Domain.workers.limit" params={{ max: String(MAX_WORKERS) }} /></Text>
                        )}
                    </div>
                </Section>
            </Form>
        </Panel>
    );
};

SettingsForm.propTypes = {
    data: PropTypes.object.isRequired,
    runtimes: PropTypes.array.isRequired,
    isAdmin: PropTypes.bool,
    saving: PropTypes.bool,
    error: PropTypes.object,
    onSave: PropTypes.func.isRequired,
    api: PropTypes.object,
    siteId: PropTypes.string,
};

export default SettingsForm;
