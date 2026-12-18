// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Heading, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { helperText, runtimeName } from '../lib/format';
import { installCommands } from '../lib/toolchains';
import CodeText from '../ui/CodeText';
import { useUid } from '../ui/uid';

/**
 * "How to add" of a runtime whose versions Runway finds on the server instead of installing them
 * (PHP, Ruby; docs/UI-REDESIGN.md section 3.6): the helper's `install_help` in the panel's
 * language and its `install_commands`, each copyable (the copy icon is named with its command).
 * Shown in the runtime's row and in the install drawer, instead of a version field.
 */
const HowToAdd = ({ meta, headingLevel = 3 }) => {
    const translate = useTranslate();
    const id = useUid('tc-howto');
    const help = helperText(translate, meta.install_help_key, null, meta.install_help);
    const commands = installCommands(meta);
    const name = runtimeName(translate, meta);
    return (
        <section className="rw-tc-howto" aria-labelledby={`${id}-title`} data-rw-howto={meta.key}>
            <Heading level={headingLevel} className="rw-tc-subtitle" id={`${id}-title`}>
                <Translate content="Toolchains.howToInstall" params={{ runtime: name }} />
            </Heading>
            <p className="rw-tc-text">{help || <Translate content="Toolchains.detectedHelp" params={{ runtime: name }} />}</p>
            {commands.length ? (
                <ul className="rw-tc-commands">
                    {commands.map((command, index) => (
                        <li key={command} className="rw-tc-commands__item">
                            <CodeText copy id={`${id}-command-${index}`} copyLabelledBy={`${id}-command-${index}`}>{command}</CodeText>
                        </li>
                    ))}
                </ul>
            ) : null}
        </section>
    );
};

HowToAdd.propTypes = {
    meta: PropTypes.shape({
        key: PropTypes.string.isRequired,
        install_help: PropTypes.string,
        install_help_key: PropTypes.string,
        install_commands: PropTypes.arrayOf(PropTypes.string),
    }).isRequired,
    headingLevel: PropTypes.oneOf([2, 3]),
};

export default HowToAdd;
