// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import SwitchRow from '../../ui/SwitchRow';

/**
 * The drawer of "Updates" (card `updates`): the check for updates twice a day, the automatic
 * installation (unavailable with its reason while the checks are off), and what a check sends.
 */
const Updates = ({ values, onChange }) => (
    <div className="rw-stack" data-rw-form="updates">
        <SwitchRow
            title={<Translate content="Settings.updateCheck" />}
            description={<Translate content="Settings.updateCheckHint" />}
            checked={Boolean(values.updateCheck)}
            onChange={checked => onChange('updateCheck', Boolean(checked))}
        />
        <SwitchRow
            title={<Translate content="Settings.updateAuto" />}
            description={<Translate content="Settings.updateAutoHint" />}
            checked={Boolean(values.updateAuto) && Boolean(values.updateCheck)}
            onChange={checked => onChange('updateAuto', Boolean(checked))}
            disabledReason={values.updateCheck ? null : <Translate content="Server.updates.needsCheck" />}
        />
        <p className="rw-secondary rw-server-note"><Translate content="Settings.updatePrivacy" /></p>
    </div>
);

Updates.propTypes = {
    values: PropTypes.object.isRequired,
    onChange: PropTypes.func.isRequired,
};

export default Updates;
