// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { FormFieldText, Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

/**
 * A number field of a form (docs/UI-REDESIGN.md section 9.4): what must be known before typing is
 * its visible description, tied to the input by the library: the range ("Between 10 and 3600",
 * `min` and `max`, from the API's fieldLimits), what 0 means (`zeroLabel`: true for "0 =
 * unlimited", or a text of its own) and `description`; the long help is `fullDescription`, the
 * library's popover. `unit` puts the unit after the number, for a label that does not name it
 * already ("Check interval (seconds)" keeps its label and gets no unit). The value is sent as
 * typed and validated by the server, as before; the field follows the direction of the form.
 * Every other prop goes to the library's FormFieldText (`value`, `onChange` and `errors`
 * outside a Form, `required`, `disabled`, `size`).
 */
const NumberField = ({
    name, label = null, unit = null, min = null, max = null, zeroLabel = null, description = null, fullDescription = null, inputProps = null, ...props
}) => {
    const parts = [
        isNumber(min) && isNumber(max) ? <Translate content="Ui.rangeBetween" params={{ min: number(min), max: number(max) }} /> : null,
        zeroLabel === true ? <Translate content="Ui.zeroUnlimited" /> : (zeroLabel || null),
        description,
    ].filter(Boolean);
    const help = parts.length ? (
        <span className="rw-field-help">
            {parts.map((part, index) => <span key={index} className="rw-field-help__part">{part}</span>)}
        </span>
    ) : null;
    const input = { inputMode: 'numeric', autoComplete: 'off', spellCheck: false, ...(inputProps || {}) };
    if (unit) {
        input.suffix = unit;
    }
    return (
        <FormFieldText
            size="md"
            {...props}
            name={name}
            label={label}
            description={help}
            fullDescription={fullDescription || undefined}
            inputProps={input}
        />
    );
};

NumberField.propTypes = {
    name: PropTypes.string.isRequired,
    label: PropTypes.node,
    unit: PropTypes.node,
    min: PropTypes.number,
    max: PropTypes.number,
    zeroLabel: PropTypes.oneOfType([PropTypes.bool, PropTypes.node]),
    description: PropTypes.node,
    fullDescription: PropTypes.node,
    inputProps: PropTypes.object,
};

export default NumberField;
