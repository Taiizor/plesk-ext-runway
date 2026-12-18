// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Status } from '@plesk/plesk-ext-sdk';

/**
 * Plesk's "dot and text" indicator for a state (docs/UI-REDESIGN.md section 9.3). A badge is not
 * a live region: the library's Status sets role="alert" for warning and danger and role="status"
 * otherwise, which on a page full of badges means several announcements after every load, sort
 * or filter. The library spreads the caller's props after its own role, so role={undefined}
 * removes it; announcements come from the page's one live region (PageShell). Nothing that ticks
 * (an elapsed time, a relative time) belongs inside a badge: it stands next to it.
 */
const StatusBadge = ({ intent = 'inactive', progress = false, children = null }) => (
    <Status intent={intent} progress={progress} role={undefined}>{children}</Status>
);

StatusBadge.propTypes = {
    intent: PropTypes.oneOf(['success', 'warning', 'danger', 'info', 'inactive', 'muted']),
    progress: PropTypes.bool,
    children: PropTypes.node,
};

export default StatusBadge;
