// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { FormFieldText } from '@plesk/plesk-ext-sdk';

/**
 * A field for a technical string: a command, a path, a URL, an expression (docs/UI-REDESIGN.md
 * sections 9.4 and 11.2, rule 7). Monospace, left to right in every locale, without spell check,
 * automatic capitals or correction, and not offered to the browser's translation. `multiline`
 * makes it a text area (one entry per line). Every other prop goes to the library's FormFieldText
 * (`description`, `fullDescription`, `required`, `size`, `value`, `onChange` and `errors`
 * outside a Form).
 */
const CodeField = ({ name, label = null, multiline = false, placeholder = null, inputProps = null, className = null, ...props }) => (
    <FormFieldText
        size="fill"
        {...props}
        className={className ? `rw-code-field ${className}` : 'rw-code-field'}
        name={name}
        label={label}
        multiline={multiline}
        placeholder={placeholder || undefined}
        inputProps={{
            dir: 'ltr', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none', autoComplete: 'off', translate: 'no', ...(inputProps || {}),
        }}
    />
);

CodeField.propTypes = {
    name: PropTypes.string.isRequired,
    label: PropTypes.node,
    multiline: PropTypes.bool,
    placeholder: PropTypes.string,
    inputProps: PropTypes.object,
    className: PropTypes.string,
};

export default CodeField;
