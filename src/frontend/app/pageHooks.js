// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect, useRef } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { isObject } from '../lib/format';
import { METRICS_POLL_SLOW_MS } from '../lib/intervals';
import { useNotify } from '../lib/useNotify';
import { usePolledResource } from '../lib/usePolledResource';
import { badgeWords } from './causes';

/**
 * The processor usage of the card "Resource usage" (docs/UI-REDESIGN.md section 3.2): the latest
 * sample of api/app/metrics (the metrics timer records one a minute), read only while `enabled`
 * (simple mode, the application running).
 */
export const useUsageSample = (api, siteId, enabled) => usePolledResource(
    () => api.get('app/metrics', { site_id: siteId, range: '1h' }).then(answer => (isObject(answer) && isObject(answer.latest) ? answer.latest : null)),
    [api, siteId],
    { interval: METRICS_POLL_SLOW_MS, enabled: Boolean(enabled && siteId) },
);

/** A change of the application's state and health is said once by the page's live region (the badge itself is no live region: section 9.3). */
export const useStateAnnouncement = describe => {
    const translate = useTranslate();
    const notify = useNotify();
    const said = useRef(null);
    const stateKey = describe ? `${describe.state}|${describe.health || ''}` : null;
    useEffect(() => {
        if (!describe) {
            return;
        }
        if (said.current !== null && said.current !== stateKey) {
            const words = badgeWords(describe);
            notify.announce([translate(words.state), words.health ? translate(words.health) : null].filter(Boolean).join(' \u00b7 '));
        }
        said.current = stateKey;
    }, [stateKey]); // eslint-disable-line react-hooks/exhaustive-deps
};
