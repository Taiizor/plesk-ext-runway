// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import InlineNotice from './InlineNotice';

/**
 * "You left unsaved changes here." (docs/UI-REDESIGN.md sections 2.2 and 8.5): shown by a form
 * that was left dirty without the user choosing "Leave" and is on screen again in the same page
 * session. The values are in memory (lib/draftStore.js); useLeaveGuard() says when to show the
 * notice and gives both actions.
 */
const DraftNotice = ({ onRestore, onDiscard }) => (
    <div data-rw-draft="">
        <InlineNotice
            intent="info"
            title={<Translate content="Ui.draft.text" />}
            actions={[
                <Button key="restore" className="rw-target" onClick={() => onRestore()} data-rw-draft-action="restore">
                    <Translate content="Ui.draft.restore" />
                </Button>,
                <Button key="discard" className="rw-target" onClick={() => onDiscard()} data-rw-draft-action="discard">
                    <Translate content="Ui.discard" />
                </Button>,
            ]}
        />
    </div>
);

DraftNotice.propTypes = {
    onRestore: PropTypes.func.isRequired,
    onDiscard: PropTypes.func.isRequired,
};

export default DraftNotice;
