// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import InlineNotice from '../ui/InlineNotice';

/** The states in which a failed download of the wizard no longer needs saying: the application runs, deploys or is off. */
const SETTLED = ['disabled', 'running', 'deploying'];

/**
 * The notice of a download that failed at the end of the wizard (docs/UI-REDESIGN.md section 4.6),
 * above the hero of a configured application until it runs, deploys or is turned off: the server's
 * sentence (or the technical message folded), "Disable the application" and "Download a binary".
 */
const FetchFailedNotice = ({ failed = null, configured = false, state = null, onClose, onDisable, onFetch }) => {
    if (!failed || !configured || SETTLED.indexOf(state) !== -1) {
        return null;
    }
    return (
        <div data-rw-fetch-failed="">
            <InlineNotice
                intent="danger"
                title={<Translate content="Wizard.fetchFailed" />}
                error={failed.code ? { code: failed.code, message: failed.message, messages: [failed.message] } : null}
                details={!failed.code && failed.message ? failed.message : null}
                onClose={onClose}
                actions={[
                    <Button key="disable" intent="primary" className="rw-target" onClick={onDisable} data-rw-action="disable-after-fetch">
                        <Translate content="Card.danger.disable" />
                    </Button>,
                    <Button key="fetch" className="rw-target" onClick={onFetch} data-rw-action="fetch-again">
                        <Translate content="Task.fetch.title" />
                    </Button>,
                ]}
            />
        </div>
    );
};

FetchFailedNotice.propTypes = {
    failed: PropTypes.object,
    configured: PropTypes.bool,
    state: PropTypes.string,
    onClose: PropTypes.func.isRequired,
    onDisable: PropTypes.func.isRequired,
    onFetch: PropTypes.func.isRequired,
};

export default FetchFailedNotice;
