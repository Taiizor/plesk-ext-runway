// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import { useTranslate } from '@plesk/plesk-ext-sdk';
import { UNKNOWN } from '../lib/fmt';

/**
 * An unknown value: an en dash for the eye and "Not available" for assistive technology
 * (docs/UI-REDESIGN.md section 8.7). Used by Time, Quantity and KeyValueList.
 */
const NotAvailable = () => {
    const translate = useTranslate();
    return (
        <span className="rw-unknown">
            <span aria-hidden="true">{UNKNOWN}</span>
            <span className="rw-visually-hidden">{translate('Ui.notAvailable')}</span>
        </span>
    );
};

export default NotAvailable;
