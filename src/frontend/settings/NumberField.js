// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { FormFieldText } from '@plesk/plesk-ext-sdk';

/** A numeric text field of the settings form (validated by the server, sent as typed). */
const NumberField = props => (
    <FormFieldText
        size="md"
        inputProps={{
            inputMode: 'numeric',
            autoCorrect: 'off',
            autoCapitalize: 'none',
            spellCheck: false,
        }}
        {...props}
    />
);

NumberField.propTypes = {
    name: PropTypes.string.isRequired,
    label: PropTypes.node,
    description: PropTypes.node,
};

export default NumberField;
