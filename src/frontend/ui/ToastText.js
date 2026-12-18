// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import CodeText from './CodeText';

/**
 * The content of a toast that has more than one sentence (docs/UI-REDESIGN.md section 8.3): the
 * plain sentence, and under it the technical text of an error that came without a code (it may
 * be the helper's English: isolated, in its own direction, never as the sentence itself).
 */
const ToastText = ({ title, details = null }) => (
    <div className="rw-toast">
        <div>{title}</div>
        {details ? <CodeText block lang={null}>{details}</CodeText> : null}
    </div>
);

ToastText.propTypes = {
    title: PropTypes.node.isRequired,
    details: PropTypes.string,
};

export default ToastText;
