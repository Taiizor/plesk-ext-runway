// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import { Button, Icon, useTranslate } from '@plesk/plesk-ext-sdk';
import { parseEnvToRows, serializeRowsToEnv } from '../lib/env';
import { theme } from '../lib/theme';

const monospace = { fontFamily: 'Menlo, Consolas, "Liberation Mono", monospace', fontSize: '12px' };

const EnvEditor = ({ value = '', onChange, disabled = false }) => {
    const translate = useTranslate();
    const [mode, setMode] = useState('table'); // 'table' | 'raw'
    const [rows, setRows] = useState(() => parseEnvToRows(value));

    // Sync from parent if value changes externally
    useEffect(() => {
        if (mode === 'table') {
            const currentSerialized = serializeRowsToEnv(rows);
            if (currentSerialized !== value) {
                setRows(parseEnvToRows(value));
            }
        }
    }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleRowChange = (id, field, newVal) => {
        const next = rows.map(r => (r.id === id ? { ...r, [field]: newVal } : r));
        setRows(next);
        if (onChange) {
            onChange(serializeRowsToEnv(next));
        }
    };

    const handleAddRow = () => {
        const newId = rows.length ? Math.max(...rows.map(r => r.id)) + 1 : 1;
        const next = [...rows, { id: newId, key: '', val: '', show: true }];
        setRows(next);
    };

    const handleRemoveRow = id => {
        const next = rows.filter(r => r.id !== id);
        const finalRows = next.length ? next : [{ id: 1, key: '', val: '', show: false }];
        setRows(finalRows);
        if (onChange) {
            onChange(serializeRowsToEnv(finalRows));
        }
    };

    const handleSwitchMode = newMode => {
        if (newMode === 'raw') {
            if (onChange) onChange(serializeRowsToEnv(rows));
        } else {
            setRows(parseEnvToRows(value));
        }
        setMode(newMode);
    };

    return (
        <div style={{
            border: `1px solid ${theme.borderSubtle}`,
            borderRadius: '6px',
            background: theme.surface,
            overflow: 'hidden',
            marginBottom: '12px',
        }}>
            {/* Header: Mode Switcher & Stats */}
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '8px 12px',
                background: theme.subtle,
                borderBottom: `1px solid ${theme.borderSubtle}`,
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: theme.textSubtle }}>
                    <span>{mode === 'table' ? translate('Domain.envVariables', { count: rows.filter(r => r.key.trim()).length }) : translate('Domain.envRawText')}</span>
                </div>
                <div style={{ display: 'flex', background: theme.surface, border: `1px solid ${theme.border}`, borderRadius: '4px', overflow: 'hidden' }}>
                    <button
                        type="button"
                        onClick={() => handleSwitchMode('table')}
                        disabled={disabled}
                        style={{
                            border: 'none',
                            padding: '4px 10px',
                            fontSize: '11px',
                            fontWeight: mode === 'table' ? 600 : 400,
                            background: mode === 'table' ? theme.primary : 'transparent',
                            color: mode === 'table' ? '#ffffff' : theme.text,
                            cursor: disabled ? 'not-allowed' : 'pointer',
                        }}
                    >
                        {translate('Domain.envTable')}
                    </button>
                    <button
                        type="button"
                        onClick={() => handleSwitchMode('raw')}
                        disabled={disabled}
                        style={{
                            border: 'none',
                            padding: '4px 10px',
                            fontSize: '11px',
                            fontWeight: mode === 'raw' ? 600 : 400,
                            background: mode === 'raw' ? theme.primary : 'transparent',
                            color: mode === 'raw' ? '#ffffff' : theme.text,
                            cursor: disabled ? 'not-allowed' : 'pointer',
                        }}
                    >
                        {translate('Domain.envRaw')}
                    </button>
                </div>
            </div>

            {/* Body */}
            {mode === 'table' ? (
                <div style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {rows.map(row => (
                            <div key={row.id} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                <input
                                    type="text"
                                    value={row.key}
                                    placeholder={translate('Domain.envKey')}
                                    disabled={disabled}
                                    autoComplete="off"
                                    onChange={e => handleRowChange(row.id, 'key', e.target.value)}
                                    style={{
                                        ...monospace,
                                        flex: '1 1 35%',
                                        padding: '6px 8px',
                                        border: `1px solid ${theme.border}`,
                                        borderRadius: '4px',
                                        color: theme.text,
                                        background: theme.surface,
                                    }}
                                />
                                <span style={{ color: theme.textSubtler, fontWeight: 600 }}>=</span>
                                <div style={{ position: 'relative', flex: '1 1 55%', display: 'flex', alignItems: 'center' }}>
                                    <input
                                        type={row.show ? 'text' : 'password'}
                                        value={row.val}
                                        placeholder={translate('Domain.envVal')}
                                        disabled={disabled}
                                        autoComplete="off"
                                        data-1p-ignore="true"
                                        data-lpignore="true"
                                        onChange={e => handleRowChange(row.id, 'val', e.target.value)}
                                        style={{
                                            ...monospace,
                                            width: '100%',
                                            padding: '6px 30px 6px 8px',
                                            border: `1px solid ${theme.border}`,
                                            borderRadius: '4px',
                                            color: theme.text,
                                            background: theme.surface,
                                        }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleRowChange(row.id, 'show', !row.show)}
                                        title={row.show ? translate('Domain.envHide') : translate('Domain.envShow')}
                                        style={{
                                            position: 'absolute',
                                            right: '6px',
                                            background: 'none',
                                            border: 'none',
                                            cursor: 'pointer',
                                            padding: '2px',
                                            color: theme.textSubtle,
                                            display: 'flex',
                                            alignItems: 'center',
                                        }}
                                    >
                                        <Icon name={row.show ? 'eye-slash' : 'eye'} size="small" />
                                    </button>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleRemoveRow(row.id)}
                                    disabled={disabled}
                                    title={translate('Domain.envDelete')}
                                    style={{
                                        background: 'none',
                                        border: 'none',
                                        color: theme.danger,
                                        cursor: disabled ? 'not-allowed' : 'pointer',
                                        padding: '4px',
                                        display: 'flex',
                                        alignItems: 'center',
                                    }}
                                >
                                    <Icon name="trash" size="small" />
                                </button>
                            </div>
                        ))}
                    </div>
                    <div style={{ marginTop: '10px' }}>
                        <Button size="small" icon="plus" onClick={handleAddRow} disabled={disabled}>
                            {translate('Domain.envAdd')}
                        </Button>
                    </div>
                </div>
            ) : (
                <div style={{ padding: '8px 12px' }}>
                    <textarea
                        value={value}
                        rows={6}
                        disabled={disabled}
                        placeholder="KEY=value&#10;PORT=3000"
                        onChange={e => onChange && onChange(e.target.value)}
                        style={{
                            ...monospace,
                            width: '100%',
                            boxSizing: 'border-box',
                            padding: '8px',
                            border: `1px solid ${theme.border}`,
                            borderRadius: '4px',
                            color: theme.text,
                            background: theme.surface,
                            resize: 'vertical',
                        }}
                    />
                </div>
            )}
        </div>
    );
};

EnvEditor.propTypes = {
    value: PropTypes.string,
    onChange: PropTypes.func,
    disabled: PropTypes.bool,
};

export default EnvEditor;
