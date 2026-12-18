// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { listParts } from '../lib/fmt';
import { textParams } from './TaskCard';

/**
 * Package names as one parameter of a sentence ("Missing: cmake and git"): the list of the
 * language (lib/fmt.js listParts()), each name left to right under lang="en" and translate="no",
 * as in the drawers of the tool cards (server/forms/Dependencies.js PackageName), so that neither
 * a screen reader nor the browser's translation reads a name of the system as a word of the
 * language. The whole list is isolated from the sentence around it, as lib/format.js isolate()
 * isolates a text parameter.
 */
const PackageList = ({ names }) => (
    <span data-rw-packages="">
        {'\u2068'}
        {listParts(names).map((part, index) => (part.type === 'element'
            ? <span key={index} lang="en" translate="no" dir="ltr">{part.value}</span>
            : part.value))}
        {'\u2069'}
    </span>
);

PackageList.propTypes = {
    names: PropTypes.arrayOf(PropTypes.string).isRequired,
};

/** Text parameters (ui/TaskCard.js textParams()) with `names` as package names, when it is a list. */
export const packageParams = params => {
    const out = textParams(params);
    if (params && Array.isArray(params.names) && params.names.length) {
        out.names = <PackageList names={params.names.map(String)} />;
    }
    return out;
};

export default PackageList;
