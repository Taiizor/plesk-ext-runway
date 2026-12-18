// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { useRouter } from '../lib/router';
import InlineNotice from '../ui/InlineNotice';

/**
 * The notices above the wizard's steps (docs/UI-REDESIGN.md sections 4.1 and 4.5): "Your earlier
 * answers were restored." after a draft came back; the preflight on the first step (the
 * subscription has reached its application limit; no runtime is ready: for a customer the existing
 * sentence to ask the administrator, for an administrator "Install a runtime"); a failed last step
 * whose errors are not under a field.
 */
const WizardNotices = ({ restored = false, onCloseRestored, preflight = null, isAdmin = false, error = null }) => {
    const router = useRouter();
    return (
        <div className="rw-stack" data-rw-wizard-notices="">
            {restored ? (
                <div data-rw-wizard-draft="">
                    <InlineNotice intent="info" title={<Translate content="Wizard.draft" />} onClose={onCloseRestored} />
                </div>
            ) : null}
            {preflight && preflight.limitReached ? (
                <div data-rw-wizard-preflight="limit">
                    <InlineNotice intent="warning" title={<Translate content="Home.add.limit" params={{ max: number(preflight.limit) }} />} />
                </div>
            ) : null}
            {preflight && preflight.noRuntime ? (
                <div data-rw-wizard-preflight="runtime">
                    <InlineNotice
                        intent="warning"
                        title={<Translate content={isAdmin ? 'Wizard.noRuntime' : 'Domain.form.toolchainNoneInstalled'} />}
                        actions={isAdmin ? (
                            <Button className="rw-target" onClick={() => router && router.go('/toolchains?task=install')} data-rw-action="install-runtime-page">
                                <Translate content="Home.runtime.title" />
                            </Button>
                        ) : null}
                    />
                </div>
            ) : null}
            {error ? (
                <div data-rw-wizard-error="">
                    <InlineNotice intent="danger" title={error.fieldErrors ? <Translate content="Common.fixErrors" /> : (error.code ? null : <Translate content="Ui.helperError" />)} error={error} />
                </div>
            ) : null}
        </div>
    );
};

WizardNotices.propTypes = {
    restored: PropTypes.bool,
    onCloseRestored: PropTypes.func.isRequired,
    preflight: PropTypes.object,
    isAdmin: PropTypes.bool,
    error: PropTypes.object,
};

export default WizardNotices;
