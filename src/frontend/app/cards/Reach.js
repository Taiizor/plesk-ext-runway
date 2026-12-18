// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { isObject } from '../../lib/format';
import CodeText from '../../ui/CodeText';
import { useUid } from '../../ui/uid';

const text = value => (value === null || value === undefined ? '' : String(value));

/**
 * The rows of "How your app is reached" (docs/UI-REDESIGN.md sections 3.3 and 6.2) for the `ctx` of
 * the cards: [{key, label, value, code}]. The site's address; where the application listens now
 * (the drawer of the card `web`) or, in the console (`console`), the proxy target the web server
 * passes the requests to (the socket of the web server's link while zero-downtime instances take
 * turns on a Unix socket); the values Runway gives the application (PORT, HOST and LISTEN_ADDR on a
 * TCP port, RUNWAY_SOCKET on a Unix socket, never both); in the console also the health check path.
 * Read from the status of the running application, not from values being edited. A background
 * worker is not reached and has none. A customer is not shown the web server's side of a Unix
 * socket (the console's proxy target: a server path outside their home, section 10); RUNWAY_SOCKET
 * stays, as in the drawer: it is the application's own environment, which its code reads.
 */
export const reachRows = (ctx, { console: inConsole = false } = {}) => {
    const status = isObject(ctx.status) ? ctx.status : {};
    const config = isObject(ctx.config) ? ctx.config : {};
    if (ctx.worker) {
        return [];
    }
    const unix = status.listen_mode === 'unix' || (!status.listen_mode && config.listen === 'unix');
    const endpoint = isObject(status.listener_params) && status.listener_params.endpoint ? text(status.listener_params.endpoint) : '';
    const port = status.port || config.port || null;
    const socket = text(status.socket) || (unix ? endpoint : '');
    let target = endpoint;
    if (inConsole) {
        target = unix ? (text(status.proxy_socket) || socket) : (port ? `127.0.0.1:${port}` : endpoint);
    }
    const rows = [
        { key: 'address', label: <Translate content="Card.web.address" />, value: text(ctx.app && ctx.app.appUrl) },
        inConsole
            ? { key: 'target', label: <Translate content="Console.reach.target" />, value: unix && !ctx.isAdmin ? '' : target }
            : { key: 'endpoint', label: <Translate content="Domain.status.endpoint" />, value: endpoint },
    ];
    if (unix) {
        rows.push({ key: 'RUNWAY_SOCKET', label: 'RUNWAY_SOCKET', value: inConsole ? socket : endpoint, code: true });
    } else if (port) {
        rows.push({ key: 'PORT', label: 'PORT', value: String(port), code: true });
        rows.push({ key: 'HOST', label: 'HOST', value: '127.0.0.1', code: true });
        rows.push({ key: 'LISTEN_ADDR', label: 'LISTEN_ADDR', value: `127.0.0.1:${port}`, code: true });
    }
    if (inConsole) {
        rows.push({ key: 'healthPath', label: <Translate content="Domain.form.healthPath" />, value: text(status.health_path || config.healthPath) });
    }
    return rows.filter(row => row.value !== '');
};

/**
 * "How your app is reached" (card `web`, docs/UI-REDESIGN.md section 3.3; `console`: the ReachCard
 * of the console's Overview tab, section 6.2, with its own heading): the rows of reachRows(), each
 * value with a copy button named by what it copies.
 */
const Reach = ({ ctx, console: inConsole = false }) => {
    const id = useUid('reach');
    const shown = reachRows(ctx, { console: inConsole });
    if (!shown.length) {
        return null;
    }
    const Title = inConsole ? 'h3' : 'div';
    return (
        <section className={inConsole ? 'rw-reach rw-reach--console rw-card rw-console__card' : 'rw-reach'} aria-labelledby={`${id}-title`} data-rw-reach={inConsole ? 'console' : ''}>
            <Title className="rw-reach__title" id={`${id}-title`}><Translate content="Card.web.reach" /></Title>
            <dl className="rw-reach__list">
                {shown.map(row => (
                    <div key={row.key} className="rw-reach__row" data-rw-reach-row={row.key}>
                        <dt className="rw-reach__label" id={`${id}-${row.key}`}>
                            {row.code ? <bdi className="rw-code" dir="ltr" lang="en" translate="no">{row.label}</bdi> : row.label}
                        </dt>
                        <dd className="rw-reach__value">
                            <CodeText copy copyLabelledBy={`${id}-${row.key}`}>{row.value}</CodeText>
                        </dd>
                    </div>
                ))}
            </dl>
        </section>
    );
};

Reach.propTypes = {
    ctx: PropTypes.object.isRequired,
    console: PropTypes.bool,
};

export default Reach;
