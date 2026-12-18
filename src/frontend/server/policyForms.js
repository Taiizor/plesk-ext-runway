// Copyright 2026 Taiizor. Licensed under the MIT License.

import Defaults from './forms/Defaults';
import Limits from './forms/Limits';
import Plans from './forms/Plans';
import Ports from './forms/Ports';
import Updates from './forms/Updates';
import Webhook from './forms/Webhook';
import ZeroDowntime from './forms/ZeroDowntime';

/**
 * The form of each policy card of the Server page (server/forms/, one per card, docs/UI-REDESIGN.md
 * section 3.5): hosted by the card's drawer (server/ServerPage.js) and by "Edit all policies on one
 * page" (server/PoliciesInline.js) alike.
 */
export const POLICY_FORMS = {
    limits: Limits,
    ports: Ports,
    plans: Plans,
    zerodowntime: ZeroDowntime,
    defaults: Defaults,
    webhook: Webhook,
    updates: Updates,
};

/** The drawers that need more room than a narrow form: two columns, or a long list of events. */
export const WIDE = ['limits', 'defaults', 'webhook', 'load'];
