// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { ListEmptyView, Text } from '@plesk/plesk-ext-sdk';

/**
 * Nothing to show (docs/UI-REDESIGN.md section 8.2): with a `title`, the library's empty view
 * without its large illustration (one sentence about what will appear here and the one action
 * that creates it); without a title, a plain line for the inside of a card, a drawer or a tab.
 * `filtered`: a search or a filter has no result, which is never the first-run text; the
 * library's own "filtered" title and description apply when none are given (translated in
 * Runway's locale files under the library's keys, lib/libraryTexts.js).
 */
const EmptyState = ({ title = null, text = null, action = null, filtered = false }) => {
    if (!title && !filtered) {
        return (
            <div className="rw-empty">
                <Text intent="muted">{text}</Text>
                {action}
            </div>
        );
    }
    return (
        <ListEmptyView
            image={null}
            title={title || undefined}
            description={text || undefined}
            actions={action || undefined}
            reason={filtered ? 'filtered' : undefined}
        />
    );
};

EmptyState.propTypes = {
    title: PropTypes.node,
    text: PropTypes.node,
    action: PropTypes.node,
    filtered: PropTypes.bool,
};

export default EmptyState;
