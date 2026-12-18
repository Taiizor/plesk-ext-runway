// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import KeyValueList from '../../ui/KeyValueList';
import StatusBadge from '../../ui/StatusBadge';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** SELinux as the server reports it: enforcing (a warning with what it may need), permissive, or nothing. */
const selinux = mode => {
    if (mode === 'enforcing') {
        return (
            <span className="rw-stack-tight">
                <StatusBadge intent="warning"><Translate content="Home.server.selinux" /></StatusBadge>
                <span><Translate content="Overview.selinuxHint" /></span>
            </span>
        );
    }
    return mode === 'permissive' ? <Translate content="Overview.selinuxPermissive" /> : null;
};

/** The facts of the `system` card's drawer as KeyValueList items (SELinux only where the server has it). */
export const systemItems = server => {
    const facts = isObject(server) ? server : {};
    const ltr = value => (value ? <span dir="ltr">{String(value)}</span> : null);
    return [
        { key: 'os', label: <Translate content="Overview.serverOs" />, value: ltr([facts.os, facts.arch].filter(Boolean).join(', ')) },
        { key: 'systemd', label: <Translate content="Overview.serverSystemd" />, value: ltr(facts.systemd) },
        { key: 'python', label: <Translate content="Overview.serverPython" />, value: ltr(facts.python) },
        facts.selinux ? { key: 'selinux', label: <Translate content="Overview.serverSelinux" />, value: selinux(facts.selinux) } : null,
    ].filter(Boolean);
};

/** The drawer of "System" (card `system`): operating system and architecture, systemd, Python, SELinux with its hint. */
const System = ({ ctx }) => (
    <div className="rw-stack" data-rw-view="system">
        <KeyValueList items={systemItems(ctx.server)} />
    </div>
);

System.propTypes = {
    ctx: PropTypes.object.isRequired,
};

export default System;
