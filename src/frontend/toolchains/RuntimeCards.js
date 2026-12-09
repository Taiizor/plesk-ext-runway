// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { isObject, runtimeName } from '../lib/format';
import { runtimeDomains } from '../lib/toolchains';
import { theme } from '../lib/theme';

/**
 * The runtime cards of the Toolchains page: one card per runtime with the number of installed
 * versions and of the applications that use them; a card selects its runtime (click, Enter or
 * Space) for the details below.
 */
const RuntimeCards = ({ runtimes, entries, activeKey = null, onSelect }) => {
    const translate = useTranslate();
    return (
        <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
            gap: '12px',
            marginTop: '16px',
            marginBottom: '20px',
        }}>
            {runtimes.map(meta => {
                const isSelected = meta.key === activeKey;
                const entry = isObject(entries) && isObject(entries[meta.key]) ? entries[meta.key] : {};
                const instList = Array.isArray(entry.installed) ? entry.installed : [];
                const allDomains = runtimeDomains(entry);
                const count = instList.length;

                return (
                    <div
                        key={meta.key}
                        data-runtime-card={meta.key}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelect(meta.key)}
                        onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelect(meta.key);
                            }
                        }}
                        style={{
                            background: isSelected ? theme.surface : theme.subtle,
                            border: isSelected ? `2px solid ${theme.primary}` : `1px solid ${theme.borderSubtle}`,
                            borderRadius: '8px',
                            padding: '14px',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            boxShadow: isSelected ? '0 2px 8px rgba(0, 112, 243, 0.12)' : '0 1px 3px rgba(0,0,0,0.03)',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                        }}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <span style={{ fontWeight: 700, fontSize: '15px', color: theme.text }}>
                                {runtimeName(translate, meta)}
                            </span>
                            <span style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                padding: '2px 6px',
                                borderRadius: '12px',
                                background: count > 0 ? theme.successSubtle : theme.pill,
                                color: count > 0 ? theme.success : theme.textSubtle,
                            }}>
                                {count > 0 ? translate('Toolchains.cardInstalled', { count }) : translate('Toolchains.cardNone')}
                            </span>
                        </div>
                        <div style={{ fontSize: '12px', color: theme.textSubtle }}>
                            {allDomains.size === 0
                                ? translate('Toolchains.noAppsUsing')
                                : (allDomains.size === 1
                                    ? translate('Toolchains.activeAppOne')
                                    : translate('Toolchains.activeAppMany', { count: allDomains.size }))}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

RuntimeCards.propTypes = {
    runtimes: PropTypes.arrayOf(PropTypes.object).isRequired,
    entries: PropTypes.object.isRequired,
    activeKey: PropTypes.string,
    onSelect: PropTypes.func.isRequired,
};

export default RuntimeCards;
