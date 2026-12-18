// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Text, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { icon } from './icons';
import { useAnnounce } from './announcer';
import { useUid } from './uid';

/** How long "Copied" stays next to the button. */
const COPIED_MS = 4000;

/**
 * Copies text to the clipboard. navigator.clipboard exists in secure contexts only, and a panel
 * is often opened over plain HTTP on port 8880: there a hidden text field and the copy command do
 * the same. The field is put into `host` (the element around the control that asked, so that it
 * is inside the same dialog or drawer and its focus trap), and the focus goes back to where it
 * was: selecting the field takes it, and removing the field would leave it on the document.
 * Resolves true when the text was copied.
 */
export const copyText = (text, host = null) => {
    const viaCommand = () => {
        if (typeof document === 'undefined' || !document.body) {
            return false;
        }
        const previous = document.activeElement;
        const field = document.createElement('textarea');
        let done;
        try {
            field.value = text;
            field.setAttribute('readonly', '');
            field.tabIndex = -1;
            field.className = 'rw-visually-hidden';
            (host && host.isConnected ? host : document.body).appendChild(field);
            field.focus({ preventScroll: true });
            field.select();
            done = typeof document.execCommand === 'function' && Boolean(document.execCommand('copy'));
        } catch (_e) {
            done = false;
        }
        if (field.parentNode) {
            field.parentNode.removeChild(field);
        }
        if (previous && previous !== document.body && previous.isConnected && typeof previous.focus === 'function') {
            previous.focus({ preventScroll: true });
        }
        return done;
    };
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(text).then(() => true, () => viaCommand());
    }
    return Promise.resolve(viaCommand());
};

const plainText = children => [].concat(children).filter(part => typeof part === 'string' || typeof part === 'number').join('');

/**
 * Copies `text` and says whether it worked, next to the button and through the page's live
 * region. With a `label` it is a button with that text, else an icon named "Copy"; where such
 * icons repeat (a list of paths), `labelledBy` is the id of the element that names the object:
 * the icon is then named "Copy" and that name (aria-labelledby of itself and the element). The
 * labelled button is a plain one and the result is primary text: both also stand inside a notice,
 * on whose coloured background the link colour of a ghost button and secondary text have too
 * little contrast (docs/UI-REDESIGN.md section 9.1).
 */
export const CopyButton = ({ text, label = null, labelledBy = null }) => {
    const translate = useTranslate();
    const ownId = useUid('copy');
    const announce = useAnnounce();
    const [result, setResult] = useState(null);
    const timer = useRef(null);
    const bar = useRef(null);
    useEffect(() => () => clearTimeout(timer.current), []);
    // i18n-keys: Ui.copied Ui.copyFailed
    const onCopy = () => copyText(text, bar.current).then(done => {
        setResult(done ? 'copied' : 'failed');
        if (announce) {
            announce(translate(done ? 'Ui.copied' : 'Ui.copyFailed'));
        }
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setResult(null), COPIED_MS);
    });
    return (
        <span className="rw-code-copy__bar" ref={bar}>
            {label ? (
                <Button className="rw-target" icon={icon('copy')} onClick={onCopy} data-rw-action="copy">
                    {label}
                </Button>
            ) : (
                <Button ghost className="rw-target-icon" icon={icon('copy')} onClick={onCopy} aria-label={translate('Ui.copy')} data-rw-action="copy"
                    id={labelledBy ? ownId : undefined}
                    aria-labelledby={labelledBy ? `${ownId} ${labelledBy}` : undefined}
                />
            )}
            {result ? (
                <span className="rw-small" data-rw-copy={result}>
                    {result === 'copied' ? <Translate content="Ui.copied" /> : <Translate content="Ui.copyFailed" />}
                </span>
            ) : null}
        </span>
    );
};

CopyButton.propTypes = {
    text: PropTypes.string.isRequired,
    label: PropTypes.node,
    labelledBy: PropTypes.string,
};

/**
 * A technical string: a path, a command, a URL, a version, a package name, an id, an excerpt of
 * a log (docs/UI-REDESIGN.md sections 8.7 and 11.2). Monospace, isolated, left to right, marked
 * as English and as not to be translated, never upper-cased; `block` for several lines; `copy`
 * adds a copy button (`copyLabel` names it visibly, else it is an icon with an accessible name).
 * `lang={null}` is for text whose language is not known (a server message): it then takes its
 * own direction and carries no language. `copyLabelledBy`: the id of the element that names
 * what is copied, for a copy icon that repeats (CopyButton `labelledBy`).
 */
const CodeText = ({ children = null, copy = false, block = false, lang = 'en', copyLabel = null, copyLabelledBy = null, id = null }) => {
    const code = (
        <Text
            id={id || undefined}
            component={block ? 'pre' : 'bdi'}
            className={block ? 'rw-code rw-code--block' : 'rw-code'}
            dir={lang ? 'ltr' : 'auto'}
            lang={lang || undefined}
            translate="no"
        >
            {children}
        </Text>
    );
    if (!copy) {
        return code;
    }
    const button = <CopyButton text={plainText(children)} label={copyLabel} labelledBy={copyLabelledBy} />;
    return block ? (
        <div className="rw-code-copy rw-code-copy--block">{code}{button}</div>
    ) : (
        <span className="rw-code-copy">{code}{button}</span>
    );
};

CodeText.propTypes = {
    children: PropTypes.node,
    copy: PropTypes.bool,
    block: PropTypes.bool,
    lang: PropTypes.string,
    copyLabel: PropTypes.node,
    copyLabelledBy: PropTypes.string,
    id: PropTypes.string,
};

export default CodeText;
