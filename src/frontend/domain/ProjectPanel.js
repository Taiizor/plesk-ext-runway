// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import {
    Alert, Button, Drawer, FormFieldCheckbox, FormFieldSelect, FormFieldText, Label, Panel, Paragraph, SelectOption, Status, Text,
    Translate, useTranslate,
} from '@plesk/plesk-ext-sdk';
import { formErrors } from '../lib/api';
import { useLatest } from '../lib/hooks';
import { isObject, runtimeName, unixPossible } from '../lib/format';
import { theme } from '../lib/theme';
import ErrorAlert from '../components/ErrorAlert';
import Facts from '../components/Facts';
import LogOutput from '../components/LogOutput';
import Mono from '../components/Mono';

const MAX_ENTRIES = 24;

const TASK_PRESETS = {
    php: ['php artisan migrate --force', 'php artisan optimize:clear', 'php artisan config:cache'],
    python: ['python manage.py migrate', 'alembic upgrade head'],
    bun: ['bun run db:migrate', 'bun --version'],
    go: ['go version'],
    rust: ['rustc --version'],
    java: ['java -version'],
    dotnet: ['dotnet ef database update'],
    ruby: ['bundle exec rails db:migrate'],
};

const chipStyle = {
    display: 'inline-block',
    margin: '0 4px 4px 0',
    padding: '1px 6px',
    borderRadius: '3px',
    background: theme.pill,
    border: `1px solid ${theme.borderSubtle}`,
    color: theme.text,
    fontFamily: 'Menlo, Consolas, "Liberation Mono", monospace',
    fontSize: '12px',
};

/** Scalar facts of a runtime detection dict, e.g. {module: "...", go: "1.22", has_main: true}. */
const detectionFacts = detection => Object.keys(detection)
    .filter(key => {
        const value = detection[key];
        return value !== null && value !== undefined && value !== false && value !== '' && !isObject(value);
    })
    .map(key => {
        const value = detection[key];
        if (value === true) {
            return key;
        }
        return `${key}: ${Array.isArray(value) ? value.join(', ') : String(value)}`;
    });

/**
 * Runtimes the helper recognised in the application root: inspect[<runtime key>] objects
 * (go, rust, ...) and, when present, inspect.detected (a key or a list of keys).
 */
export const detectedRuntimes = (inspect, runtimes) => {
    if (!isObject(inspect)) {
        return [];
    }
    const extra = [].concat(inspect.detected || []).map(String);
    return runtimes
        .filter(meta => isObject(inspect[meta.key]) || extra.indexOf(meta.key) !== -1)
        .map(meta => ({ meta, facts: isObject(inspect[meta.key]) ? detectionFacts(inspect[meta.key]) : [] }));
};

const SampleDrawer = ({ isOpen, runtimes, initial, notEmpty = false, unixFor, busy = false, error = null, onSubmit, onClose }) => {
    const [values, setValues] = useState(() => ({
        ...initial,
        listen: initial.listen === 'unix' && !unixFor(initial.runtime) ? 'tcp' : initial.listen,
        force: false,
        enable: true,
    }));
    const translate = useTranslate();
    const fieldErrors = error && error.fieldErrors ? error.fieldErrors : {};
    // The helper refuses a non-empty application root unless the user allows overwriting.
    const askForce = notEmpty || Boolean(fieldErrors.force);
    const unixOk = unixFor(values.runtime);
    return (
        <Drawer
            data-type="runway-sample-drawer"
            isOpen={isOpen}
            size="sm"
            placement="right"
            title={<Translate content="Domain.project.sampleTitle" />}
            subtitle={<Translate content="Domain.project.sampleSubtitle" />}
            onClose={onClose}
            form={{
                values,
                errors: formErrors(error),
                state: busy ? 'submit' : undefined,
                onFieldChange: (name, value) => setValues(prev => {
                    const next = { ...prev, [name]: value };
                    if (next.listen === 'unix' && !unixFor(next.runtime)) {
                        next.listen = 'tcp';
                    }
                    return next;
                }),
                onSubmit: () => onSubmit({
                    runtime: values.runtime,
                    listen: values.listen,
                    force: Boolean(askForce && values.force),
                    enable: Boolean(values.enable),
                }),
                submitButton: {
                    children: <Translate content="Domain.project.sampleSubmit" />,
                    disabled: askForce && !values.force,
                },
                applyButton: false,
                cancelButton: { children: <Translate content="Common.cancel" /> },
            }}
        >
            <ErrorAlert error={error && !error.fieldErrors ? error : null} />
            {askForce && <Alert intent="warning"><Translate content="Domain.project.sampleNotEmpty" /></Alert>}
            <FormFieldSelect name="runtime" label={<Translate content="Domain.form.runtime" />} required>
                {runtimes.map(meta => <SelectOption key={meta.key} value={meta.key}>{runtimeName(translate, meta)}</SelectOption>)}
            </FormFieldSelect>
            <FormFieldSelect
                name="listen"
                label={<Translate content="Domain.form.listen" />}
                description={unixOk ? <Translate content="Domain.project.sampleListenHint" /> : <Translate content="Domain.project.sampleUnixUnsupported" />}
            >
                <SelectOption value="tcp">{translate('Domain.form.listenTcp')}</SelectOption>
                {unixOk ? <SelectOption value="unix">{translate('Domain.form.listenUnix')}</SelectOption> : null}
            </FormFieldSelect>
            <FormFieldCheckbox
                name="enable"
                label={<Translate content="Domain.project.sampleEnable" />}
                description={<Translate content="Domain.project.sampleEnableHint" />}
            />
            {askForce && (
                <FormFieldCheckbox
                    name="force"
                    label={<Translate content="Domain.project.sampleForce" />}
                    description={<Translate content="Domain.project.sampleForceHint" />}
                />
            )}
        </Drawer>
    );
};

SampleDrawer.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    runtimes: PropTypes.array.isRequired,
    initial: PropTypes.object.isRequired,
    notEmpty: PropTypes.bool,
    unixFor: PropTypes.func.isRequired,
    busy: PropTypes.bool,
    error: PropTypes.object,
    onSubmit: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
};

const FetchDrawer = ({ isOpen, busy = false, error = null, onSubmit, onClose }) => {
    const [values, setValues] = useState({ url: '', sha256: '', extract: false });
    return (
        <Drawer
            data-type="runway-fetch-drawer"
            isOpen={isOpen}
            size="sm"
            placement="right"
            title={<Translate content="Domain.project.fetchTitle" />}
            subtitle={<Translate content="Domain.project.fetchSubtitle" />}
            onClose={onClose}
            form={{
                values,
                errors: formErrors(error),
                state: busy ? 'submit' : undefined,
                onFieldChange: (name, value) => setValues(prev => ({ ...prev, [name]: value })),
                onSubmit: () => onSubmit({
                    url: String(values.url || '').trim(),
                    sha256: String(values.sha256 || '').trim().toLowerCase(),
                    extract: Boolean(values.extract),
                }),
                submitButton: { children: <Translate content="Domain.project.fetchSubmit" />, disabled: !String(values.url || '').trim() },
                applyButton: false,
                cancelButton: { children: <Translate content="Common.cancel" /> },
            }}
        >
            <ErrorAlert error={error && !error.fieldErrors ? error : null} />
            <FormFieldText
                name="url"
                label={<Translate content="Domain.project.fetchUrl" />}
                description={<Translate content="Domain.project.fetchUrlHint" />}
                placeholder="https://"
                size="fill"
                required
                inputProps={{
                    type: 'url',
                    spellCheck: false,
                    autoCorrect: 'off',
                    autoCapitalize: 'none',
                    dir: 'ltr',
                }}
            />
            <FormFieldText
                name="sha256"
                label={<Translate content="Domain.project.fetchSha256" />}
                description={<Translate content="Domain.project.fetchSha256Hint" />}
                size="fill"
                inputProps={{
                    spellCheck: false,
                    autoCorrect: 'off',
                    autoCapitalize: 'none',
                    style: { fontFamily: 'Menlo, Consolas, "Liberation Mono", monospace', fontSize: '12px' },
                    dir: 'ltr',
                }}
            />
            <FormFieldCheckbox
                name="extract"
                label={<Translate content="Domain.project.fetchExtract" />}
                description={<Translate content="Domain.project.fetchExtractHint" />}
            />
        </Drawer>
    );
};

FetchDrawer.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    busy: PropTypes.bool,
    error: PropTypes.object,
    onSubmit: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
};

const TASK_TIMEOUTS = ['30', '60', '120', '300'];

const TaskDrawer = ({ isOpen, api, siteId, runtime = '', onTaskDone = null, onClose }) => {
    const translate = useTranslate();
    const [values, setValues] = useState({ command: '', timeout: '60' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [result, setResult] = useState(null);
    const begin = useLatest();
    const presets = TASK_PRESETS[runtime] || ['env | sort'];

    const submit = () => {
        const current = begin();
        setBusy(true);
        setError(null);
        api.post('app/task', {
            site_id: siteId,
            command: values.command,
            timeout: Number(values.timeout || 60),
        }).then(res => {
            if (!current()) return;
            setBusy(false);
            setResult(res);
            if (onTaskDone) onTaskDone();
        }, err => {
            if (!current()) return;
            setBusy(false);
            setError(err);
        });
    };

    return (
        <Drawer
            data-type="runway-task-drawer"
            isOpen={isOpen}
            size="md"
            placement="right"
            title={<Translate content="Domain.project.taskTitle" />}
            subtitle={<Translate content="Domain.project.taskSubtitle" />}
            onClose={onClose}
            form={{
                values,
                errors: formErrors(error),
                state: busy ? 'submit' : undefined,
                onFieldChange: (name, value) => setValues(prev => ({ ...prev, [name]: value })),
                onSubmit: submit,
                submitButton: {
                    children: <Translate content="Domain.project.taskSubmit" />,
                    disabled: busy || !String(values.command || '').trim(),
                },
                applyButton: false,
                cancelButton: { children: <Translate content="Common.close" /> },
            }}
        >
            <ErrorAlert error={error && !error.fieldErrors ? error : null} />
            {presets.length > 0 && (
                <div style={{ marginBottom: '12px' }}>
                    <div style={{ marginBottom: '4px' }}>
                        <Text intent="muted" fontSize="sm"><Translate content="Domain.project.taskPresets" /></Text>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {presets.map(cmd => (
                            <Button
                                key={cmd}
                                ghost
                                size="small"
                                onClick={() => setValues(prev => ({ ...prev, command: cmd }))}
                            >
                                <span style={{ fontFamily: 'Menlo, Consolas, "Liberation Mono", monospace', fontSize: '11px' }}>{cmd}</span>
                            </Button>
                        ))}
                    </div>
                </div>
            )}
            <FormFieldText
                name="command"
                label={<Translate content="Domain.project.taskCommand" />}
                description={<Translate content="Domain.project.taskCommandHint" />}
                placeholder="npm run migrate"
                size="fill"
                required
                inputProps={{
                    spellCheck: false,
                    autoCorrect: 'off',
                    autoCapitalize: 'none',
                    style: { fontFamily: 'Menlo, Consolas, "Liberation Mono", monospace', fontSize: '12px' },
                    dir: 'ltr',
                }}
            />
            <FormFieldSelect
                name="timeout"
                label={<Translate content="Domain.project.taskTimeout" />}
            >
                {TASK_TIMEOUTS.map(seconds => (
                    <SelectOption key={seconds} value={seconds}>
                        {translate('Domain.project.taskTimeoutOption', { seconds })}
                    </SelectOption>
                ))}
            </FormFieldSelect>
            {result && (
                <div style={{ marginTop: '14px' }}>
                    <div style={{ marginBottom: '8px' }}>
                        <Status intent={result.exit_code === 0 && !result.timed_out ? 'success' : 'danger'}>
                            {translate('Domain.project.taskResult', {
                                code: String(result.exit_code),
                                duration: String(result.duration_seconds),
                            })}
                        </Status>
                    </div>
                    {result.timed_out && (
                        <Alert intent="warning"><Translate content="Domain.project.taskTimedOut" /></Alert>
                    )}
                    {result.truncated && (
                        <Paragraph><Text intent="muted" fontSize="sm"><Translate content="Domain.project.taskTruncated" /></Text></Paragraph>
                    )}
                    <LogOutput text={result.output || ''} empty={<Translate content="Domain.project.taskNoOutput" />} />
                </div>
            )}
        </Drawer>
    );
};

TaskDrawer.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    api: PropTypes.object.isRequired,
    siteId: PropTypes.string.isRequired,
    runtime: PropTypes.string,
    onTaskDone: PropTypes.func,
    onClose: PropTypes.func.isRequired,
};

/**
 * Project card: the application root, what the helper detected in it, and the drawers that
 * create a sample application or download a prebuilt binary.
 */
const ProjectPanel = ({
    data, runtimes, api = null, siteId = null, deploying = false, drawer = null, busy = false, error = null,
    onOpen, onClose, onSample, onFetch, onTaskDone = null,
}) => {
    const translate = useTranslate();
    // The helper answers {error} when it could not inspect the application root (unreadable for
    // the system user, timeout): that is not an empty directory.
    const inspectError = isObject(data.inspect) && typeof data.inspect.error === 'string' ? data.inspect.error : null;
    const inspect = isObject(data.inspect) && !inspectError && Array.isArray(data.inspect.entries) ? data.inspect : null;
    const configured = Boolean(data.configured);
    const config = isObject(data.config) ? data.config : {};
    const home = data.domain && data.domain.home;
    const path = (inspect && inspect.path) || (home && config.appRoot ? `${home}/${config.appRoot}` : config.appRoot || null);
    const entries = inspect && Array.isArray(inspect.entries) ? inspect.entries : [];
    const entryCount = inspect && typeof inspect.entry_count === 'number' ? inspect.entry_count : entries.length;
    const detected = detectedRuntimes(inspect, runtimes);
    const triggers = inspect && isObject(inspect.triggers) ? inspect.triggers : null;
    const sampleRuntime = config.runtime && runtimes.some(meta => meta.key === config.runtime) ? config.runtime : (runtimes[0] && runtimes[0].key) || '';
    const worker = config.mode === 'worker' || config.listen === 'none';

    const rows = [
        { key: 'path', label: <Translate content="Domain.project.path" />, value: path ? <Mono>{path}</Mono> : null },
        {
            key: 'documentRoot',
            label: <Translate content="Domain.form.documentRoot" />,
            value: !worker && isObject(data.domain) && data.domain.documentRoot ? (
                <Mono>{data.domain.documentRoot}</Mono>
            ) : null,
        },
        {
            key: 'files',
            label: <Translate content="Domain.project.files" />,
            value: inspect && inspect.exists === false ? (
                <Text intent="warning"><Translate content="Domain.project.missing" /></Text>
            ) : (
                entries.length ? (
                    <div>
                        {entries.slice(0, MAX_ENTRIES).map(name => <span key={name} dir="ltr" style={chipStyle}>{name}</span>)}
                        {entryCount > Math.min(entries.length, MAX_ENTRIES) && (
                            <Text fontSize="sm">
                                {inspect.more
                                    ? <Translate content="Domain.project.moreFilesCapped" params={{ count: entryCount - Math.min(entries.length, MAX_ENTRIES) }} />
                                    : <Translate content="Domain.project.moreFiles" params={{ count: entryCount - Math.min(entries.length, MAX_ENTRIES) }} />}
                            </Text>
                        )}
                    </div>
                ) : (inspect ? <Text intent="muted"><Translate content="Domain.project.empty" /></Text> : null)
            ),
        },
        {
            key: 'detected',
            label: <Translate content="Domain.project.detected" />,
            value: inspect ? (detected.length ? (
                <div>
                    {detected.map(item => (
                        <div key={item.meta.key} style={{ marginBottom: '4px' }}>
                            <Label intent={item.meta.key === config.runtime ? 'success' : 'info'} view="light">{runtimeName(translate, item.meta)}</Label>
                            {item.facts.length > 0 && <Text fontSize="sm">{` ${item.facts.join(' · ')}`}</Text>}
                        </div>
                    ))}
                </div>
            ) : <Text intent="muted"><Translate content="Domain.project.nothingDetected" /></Text>) : null,
        },
        {
            key: 'triggers',
            label: <Translate content="Domain.project.triggerFiles" />,
            value: triggers ? (
                <span>
                    <Mono>tmp/deploy.txt</Mono>
                    {' '}
                    {triggers.deploy ? <Translate content="Domain.project.present" /> : <Translate content="Domain.project.absent" />}
                    {', '}
                    <Mono>tmp/restart.txt</Mono>
                    {' '}
                    {triggers.restart ? <Translate content="Domain.project.present" /> : <Translate content="Domain.project.absent" />}
                </span>
            ) : null,
        },
    ];

    return (
        <Panel title={<Translate content="Domain.project.title" />}>
            {!inspect && (
                <Paragraph>
                    <Text intent="warning"><Translate content="Domain.project.unavailable" /></Text>
                    {inspectError ? <div><Text fontSize="sm">{inspectError}</Text></div> : null}
                </Paragraph>
            )}
            <Facts rows={rows} hideEmpty />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <Button icon="code" onClick={() => onOpen('sample')}>
                    <Translate content="Domain.project.sample" />
                </Button>
                <Button
                    icon="arrow-down-tray"
                    disabled={!configured}
                    tooltip={configured ? undefined : translate('Domain.project.fetchNeedsSave')}
                    onClick={() => onOpen('fetch')}
                >
                    <Translate content="Domain.project.fetch" />
                </Button>
                {api && siteId && (
                    <Button
                        icon="tools"
                        disabled={!configured || deploying}
                        tooltip={configured ? undefined : translate('Domain.project.taskNeedsSave')}
                        onClick={() => onOpen('task')}
                    >
                        <Translate content="Domain.project.task" />
                    </Button>
                )}
                {!configured && <Text intent="muted" fontSize="sm"><Translate content="Domain.project.fetchNeedsSave" /></Text>}
            </div>
            {drawer === 'sample' && (
                <SampleDrawer
                    isOpen
                    runtimes={runtimes}
                    initial={{ runtime: sampleRuntime, listen: config.listen === 'unix' ? 'unix' : 'tcp' }}
                    notEmpty={entries.some(name => name !== 'tmp')}
                    unixFor={runtime => unixPossible(data.defaults, runtime, isObject(data.toolchains) ? data.toolchains[runtime] : [])}
                    busy={busy}
                    error={error}
                    onSubmit={onSample}
                    onClose={onClose}
                />
            )}
            {drawer === 'fetch' && (
                <FetchDrawer isOpen busy={busy} error={error} onSubmit={onFetch} onClose={onClose} />
            )}
            {drawer === 'task' && api && siteId && (
                <TaskDrawer isOpen api={api} siteId={siteId} runtime={config.runtime || ''} onTaskDone={onTaskDone} onClose={onClose} />
            )}
        </Panel>
    );
};

ProjectPanel.propTypes = {
    data: PropTypes.object.isRequired,
    runtimes: PropTypes.array.isRequired,
    api: PropTypes.object,
    siteId: PropTypes.string,
    deploying: PropTypes.bool,
    drawer: PropTypes.string,
    busy: PropTypes.bool,
    error: PropTypes.object,
    onOpen: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onSample: PropTypes.func.isRequired,
    onFetch: PropTypes.func.isRequired,
    onTaskDone: PropTypes.func,
};

export default ProjectPanel;
