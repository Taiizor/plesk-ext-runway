// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Alert, Button, Cuttable, Translate } from '@plesk/plesk-ext-sdk';
import CodeText, { CopyButton } from './CodeText';
import { keepFocus } from './focus';
import { icon } from './icons';

const asText = details => [].concat(details).filter(part => part !== null && part !== undefined && part !== '').map(String).join('\n');

/**
 * What of an error is said and what is folded: {shown, details}. A message with a code
 * (ApiError.code: the client's own messages and the server's coded refusals) is a sentence in the
 * user's language and is shown. Any other message may be the helper's English or a JavaScript
 * error: it goes under "Technical details" and the notice's own sentence stands for it.
 */
export const errorParts = error => {
    if (!error) {
        return { shown: [], details: [] };
    }
    const messages = (error.messages && error.messages.length ? error.messages : [error.message || String(error)]).map(String);
    return error.code ? { shown: messages, details: [] } : { shown: [], details: messages };
};

/**
 * What a notice says, shared by InlineNotice and the page states: a plain sentence as the title,
 * more text, the technical message folded under "Technical details" (copyable; a long one is cut
 * with the library's "show more"), "Retry" and further actions. A notice is never only its folded
 * details: where the caller gave neither a title nor a text and the error has no sentence to show
 * (the helper's uncoded refusals), "Runway could not complete the request." is the title. A notice has a coloured background:
 * its own texts are primary text, never the link colour or secondary text (too little contrast
 * there, docs/UI-REDESIGN.md section 9.1). "Retry" usually removes the notice it stands in; the
 * focus then goes to the page's content instead of being lost (ui/focus.js).
 * `error` (an ApiError or an Error) fills the text and the details by the rule of errorParts().
 * `detailsLang`: "en" when the details are known to be English (a JavaScript error, a log);
 * leave it out for a server message, whose language is the user's or English.
 */
export const NoticeBody = ({ title = null, children = null, error = null, details = null, detailsLang = null, onRetry = null, actions = null }) => {
    const parts = errorParts(error);
    const technical = asText(details || parts.details);
    const heading = title || (error && !children && !parts.shown.length ? <Translate content="Ui.helperError" /> : null);
    const retry = event => {
        const settle = keepFocus(event && event.currentTarget);
        // The handler gets no click event (callers pass functions with optional arguments).
        onRetry();
        // Once the next state of the page is in the document.
        setTimeout(settle, 0);
    };
    return (
        <div className="rw-notice">
            {heading ? <div className="rw-notice__title">{heading}</div> : null}
            {children ? <div className="rw-notice__text">{children}</div> : null}
            {parts.shown.length ? (
                <div className="rw-notice__text">
                    {parts.shown.map((message, index) => <div key={index}>{message}</div>)}
                </div>
            ) : null}
            {technical ? (
                <details className="rw-details">
                    <summary><Translate content="Ui.technicalDetails" /></summary>
                    <div className="rw-details__body">
                        {/* A long message is cut by the library; the copy button stays outside the cut. */}
                        <Cuttable>
                            <CodeText block lang={detailsLang}>{technical}</CodeText>
                        </Cuttable>
                        <CopyButton text={technical} label={<Translate content="Ui.copyDetails" />} />
                    </div>
                </details>
            ) : null}
            {onRetry || actions ? (
                <div className="rw-cluster">
                    {onRetry ? (
                        <Button className="rw-target" icon={icon('refresh')} onClick={retry} data-rw-action="retry">
                            <Translate content="Common.retry" />
                        </Button>
                    ) : null}
                    {actions}
                </div>
            ) : null}
        </div>
    );
};

NoticeBody.propTypes = {
    title: PropTypes.node,
    children: PropTypes.node,
    error: PropTypes.object,
    details: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
    detailsLang: PropTypes.string,
    onRetry: PropTypes.func,
    actions: PropTypes.node,
};

/**
 * A notice inside the page (docs/UI-REDESIGN.md section 8.3): a part that failed, a refresh that
 * failed while data is on screen, the failure of an action inside a drawer. The library's Alert
 * announces a warning or a danger by itself (role="alert"); the others are a status.
 */
const InlineNotice = ({
    intent = 'info', title = null, children = null, error = null, details = null, detailsLang = null, onRetry = null, onClose = null, actions = null,
}) => (
    <Alert intent={intent} onClose={onClose || undefined}>
        <NoticeBody title={title} error={error} details={details} detailsLang={detailsLang} onRetry={onRetry} actions={actions}>
            {children}
        </NoticeBody>
    </Alert>
);

InlineNotice.propTypes = {
    intent: PropTypes.oneOf(['info', 'success', 'warning', 'danger']),
    title: PropTypes.node,
    children: PropTypes.node,
    error: PropTypes.object,
    details: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
    detailsLang: PropTypes.string,
    onRetry: PropTypes.func,
    onClose: PropTypes.func,
    actions: PropTypes.node,
};

export default InlineNotice;
