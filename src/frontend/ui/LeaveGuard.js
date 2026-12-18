// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import { Translate } from '@plesk/plesk-ext-sdk';
import { useLeaveQuestion } from '../lib/useLeaveGuard';
import ConfirmAction from './ConfirmAction';
import { ensureStyles } from './styles';

/**
 * The leave guard of a page (docs/UI-REDESIGN.md section 8.5): installs the guards of
 * lib/useLeaveGuard.js while the page is mounted and asks the one question, "Leave without
 * saving?", whichever way out was taken (a link, the breadcrumb, Runway's own navigation, Back).
 * "Cancel" has the focus and keeps the page as it is; "Leave" takes the way out that was asked
 * for. Rendered once per route by withPage(). What leaving loses is "Your unsaved changes are
 * lost.", or the message of the unsaved work (a running bulk action names its own, and its own
 * question: nothing is unsaved then).
 */
const LeaveGuard = () => {
    ensureStyles();
    const { asking, leave, stay, message, title } = useLeaveQuestion();
    // i18n-keys: Confirm.leave.body, Confirm.leave.title
    return (
        <ConfirmAction
            isOpen={asking}
            title={<Translate content={title || 'Confirm.leave.title'} />}
            consequences={<Translate content={message || 'Confirm.leave.body'} />}
            confirmLabel={<Translate content="Confirm.leave.action" />}
            intent="danger"
            onConfirm={leave}
            onClose={stay}
        />
    );
};

export default LeaveGuard;
