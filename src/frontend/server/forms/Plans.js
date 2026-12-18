// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import InlineNotice from '../../ui/InlineNotice';
import NumberField from '../../ui/NumberField';
import { rangeOf, RestartNote } from './parts';

/**
 * The drawer of "Subscriptions" (card `plans`): whether Runway enforces the policies of the
 * Plesk service plans, the applications per subscription, and the permission customers need.
 */
const Plans = ({ ctx = null }) => (
    <div className="rw-stack" data-rw-form="plans">
        <FormFieldCheckbox
            name="planPolicies"
            label={<Translate content="Settings.planPolicies" />}
            description={<Translate content="Settings.planPoliciesHint" />}
        />
        <NumberField
            name="maxAppsPerSubscription"
            label={<Translate content="Settings.maxAppsPerSubscription" />}
            {...rangeOf(ctx, 'settings', 'maxAppsPerSubscription')}
            description={<Translate content="Settings.maxAppsPerSubscriptionHint" />}
        />
        <InlineNotice intent="info"><Translate content="Overview.hint" /></InlineNotice>
        <RestartNote />
    </div>
);

Plans.propTypes = {
    ctx: PropTypes.object,
};

export default Plans;
