// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import { FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import NumberField from '../../ui/NumberField';

/**
 * The drawer of "Zero-downtime deployments" (card `zerodowntime`): whether customers may turn it
 * on, and the upper limits of every application's readiness timeout and drain period (their
 * hints name the ranges already, so the fields do not repeat them).
 */
const ZeroDowntime = () => (
    <div className="rw-stack" data-rw-form="zerodowntime">
        <FormFieldCheckbox
            name="zeroDowntimeCustomers"
            label={<Translate content="Settings.zeroDowntimeCustomers" />}
            description={<Translate content="Settings.zeroDowntimeCustomersHint" />}
        />
        <NumberField
            name="zeroDowntimeMaxReady"
            label={<Translate content="Settings.zeroDowntimeMaxReady" />}
            description={<Translate content="Settings.zeroDowntimeMaxReadyHint" />}
        />
        <NumberField
            name="zeroDowntimeMaxDrain"
            label={<Translate content="Settings.zeroDowntimeMaxDrain" />}
            description={<Translate content="Settings.zeroDowntimeMaxDrainHint" />}
        />
    </div>
);

export default ZeroDowntime;
