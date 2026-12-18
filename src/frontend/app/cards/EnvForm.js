// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import InlineNotice from '../../ui/InlineNotice';
import KeyValueEditor from '../../ui/KeyValueEditor';

/**
 * What Runway sets in each listen mode (the note under the editor; the server refuses these names,
 * App::$reservedEnv). The helper's forced_env() gives every mode but the Unix socket the port
 * variables, a background worker too (listen "none"); the unit file adds RUNWAY_START_CMD, and
 * systemd the account's HOME, USER and LOGNAME.
 */
const ACCOUNT = ['RUNWAY_START_CMD', 'HOME', 'USER', 'LOGNAME'];
const TCP = ['PORT', 'HOST', 'LISTEN_ADDR', 'RUNWAY_LISTEN', 'RUNWAY_APP_ROOT'].concat(ACCOUNT);
const SET_BY_RUNWAY = {
    tcp: TCP,
    unix: ['RUNWAY_SOCKET', 'RUNWAY_LISTEN', 'RUNWAY_APP_ROOT'].concat(ACCOUNT),
    none: TCP,
};

/** The messages of a field's errors (the library Form's shape {key: message}, or a client check). */
const messagesOf = errors => (errors && typeof errors === 'object' ? Object.keys(errors).map(key => errors[key]) : []);

/**
 * The drawer of "Environment variables" (card `env`, docs/UI-REDESIGN.md sections 3.3 and 5.6):
 * the KeyValueEditor (table and raw text, masked values, import, search) and what Runway sets
 * itself. When the stored variables could not be loaded (api/app `env: null`) the editor is read
 * only, says so with "Retry", and nothing is sent: the server would read an empty text as "delete
 * every variable" (lib/saveValues.js changedFields()).
 */
const EnvForm = ({ values, errors = {}, onChange, ctx, readOnly = false }) => {
    const unavailable = values.env === null || values.env === undefined;
    const listen = ctx.worker ? 'none' : (ctx.config.listen === 'unix' ? 'unix' : 'tcp');
    return (
        <div className="rw-stack" data-rw-form="env">
            {unavailable ? (
                <InlineNotice intent="danger" title={<Translate content="State.loadFailed" />} onRetry={ctx.retry || null}>
                    <Translate content="Domain.form.envUnavailable" />
                </InlineNotice>
            ) : null}
            <KeyValueEditor
                value={unavailable ? '' : values.env}
                onChange={next => onChange('env', next)}
                disabled={readOnly || unavailable}
                reserved={SET_BY_RUNWAY[listen]}
                errors={messagesOf(errors.env)}
            />
        </div>
    );
};

EnvForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default EnvForm;
