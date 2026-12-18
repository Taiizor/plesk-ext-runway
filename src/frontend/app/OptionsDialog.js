// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Dialog, Translate } from '@plesk/plesk-ext-sdk';
import { ViewOptionsFields } from '../home/ViewOptions';

/**
 * "View options" of the application page (docs/UI-REDESIGN.md sections 2.3 and 5.4): the account's choices of
 * the home's dialog and whether "Recommended next steps" shows, applied at once.
 */
const OptionsDialog = ({ isOpen, app, onClose }) => (
    <Dialog
        isOpen={isOpen}
        size="sm"
        title={<Translate content="Ui.options.title" />}
        onClose={onClose}
        cancelButton={false}
        buttons={[
            <Button key="close" autoFocus onClick={onClose} data-rw-action="close-options">
                <Translate content="Common.close" />
            </Button>,
        ]}
    >
        {isOpen ? (
            <ViewOptionsFields
                prefs={app.prefs}
                checklist={!app.checklistHidden}
                onChecklist={shown => (shown ? app.showChecklist() : app.hideChecklist('all'))}
            />
        ) : null}
    </Dialog>
);

OptionsDialog.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    app: PropTypes.object.isRequired,
    onClose: PropTypes.func.isRequired,
};

export default OptionsDialog;
