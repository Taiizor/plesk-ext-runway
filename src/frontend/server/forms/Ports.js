// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../../lib/fmt';
import NumberField from '../../ui/NumberField';
import { rangeOf } from './parts';

/** The number of ports in a typed range, or null while it is not a range of whole numbers. */
export const portCount = values => {
    const min = String(values.portMin === undefined ? '' : values.portMin).trim();
    const max = String(values.portMax === undefined ? '' : values.portMax).trim();
    if (!/^\d+$/.test(min) || !/^\d+$/.test(max) || Number(max) < Number(min)) {
        return null;
    }
    return Number(max) - Number(min) + 1;
};

/**
 * The drawer of "Application ports" (card `ports`): the first and the last port of the range the
 * applications get their ports from, and how many ports that is. The server checks the range.
 */
const Ports = ({ values, ctx = null }) => {
    const count = portCount(values);
    return (
        <div className="rw-stack" data-rw-form="ports">
            <NumberField name="portMin" label={<Translate content="Settings.portMin" />} {...rangeOf(ctx, 'settings', 'portMin')}
                description={<Translate content="Settings.portMinHint" />} />
            <NumberField name="portMax" label={<Translate content="Settings.portMax" />} {...rangeOf(ctx, 'settings', 'portMax')}
                description={<Translate content="Settings.portMaxHint" />} />
            {count === null ? null : (
                <p className="rw-server-count" data-rw-count="">
                    <Translate content="Server.ports.count" params={{ count: number(count) }} />
                </p>
            )}
        </div>
    );
};

Ports.propTypes = {
    values: PropTypes.object.isRequired,
    ctx: PropTypes.object,
};

export default Ports;
