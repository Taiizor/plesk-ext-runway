// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Checkbox, Translate } from '@plesk/plesk-ext-sdk';
import { rowRestartAsks } from '../lib/home';
import { k } from '../lib/keys';
import { icon } from '../ui/icons';
import { useUid } from '../ui/uid';

const MODES = [
    { value: 'simple', label: k('App.mode.simple') },
    { value: 'advanced', label: k('App.mode.advanced') },
];

/**
 * The fields of "View options" (docs/UI-REDESIGN.md sections 2.3, 5.4 and 7.6), shared by the
 * disclosure of the home and the dialog of the application page (its "More" menu): the mode the
 * account opens applications in, "Ask before a restart", and where they apply "Show shortcuts"
 * (`shortcuts`), "Show the server setup" (`serverSetup`) and "Show recommended next steps"
 * (`checklist`: whether it shows; `onChecklist(shown)` changes it, by default the account's
 * preference).
 */
export const ViewOptionsFields = ({ prefs, shortcuts = false, serverSetup = false, checklist = null, onChecklist = null }) => {
    const panelId = useUid('view-options');
    const legendId = useUid('view-options-mode');
    const values = prefs.values;
    const checklistShown = checklist === null ? values.checklist !== 'hidden' : Boolean(checklist);
    const setChecklist = shown => (onChecklist ? onChecklist(shown) : prefs.set('checklist', shown ? 'shown' : 'hidden'));
    return (
        <div className="rw-stack" data-rw-options-fields="">
            <fieldset className="rw-home-options__group" aria-labelledby={legendId}>
                <legend className="rw-home-options__legend" id={legendId}><Translate content="Ui.options.defaultView" /></legend>
                {MODES.map(mode => (
                    <label key={mode.value} className="rw-home-options__radio">
                        <input
                            type="radio"
                            name={`${panelId}-view`}
                            value={mode.value}
                            checked={values.view === mode.value}
                            onChange={() => prefs.set('view', mode.value)}
                            data-rw-option={`view-${mode.value}`}
                        />
                        <span><Translate content={mode.label} /></span>
                    </label>
                ))}
            </fieldset>
            <Checkbox checked={rowRestartAsks(values)} onChange={checked => prefs.set('confirmRestart', Boolean(checked))} data-rw-option="confirm-restart">
                <Translate content="Ui.options.confirmRestart" />
            </Checkbox>
            {shortcuts ? (
                <Checkbox
                    checked={values.homeShortcuts !== 'hidden'}
                    onChange={checked => prefs.set('homeShortcuts', checked ? 'shown' : 'hidden')}
                    data-rw-option="shortcuts"
                >
                    <Translate content="Ui.options.shortcuts" />
                </Checkbox>
            ) : null}
            {serverSetup ? (
                <Checkbox
                    checked={values.serverSetup !== 'dismissed'}
                    onChange={checked => prefs.set('serverSetup', checked ? 'open' : 'dismissed')}
                    data-rw-option="server-setup"
                >
                    <Translate content="Ui.options.serverSetup" />
                </Checkbox>
            ) : null}
            <Checkbox checked={checklistShown} onChange={checked => setChecklist(Boolean(checked))} data-rw-option="checklist">
                <Translate content="Ui.options.checklist" />
            </Checkbox>
        </div>
    );
};

ViewOptionsFields.propTypes = {
    prefs: PropTypes.shape({ values: PropTypes.object.isRequired, set: PropTypes.func.isRequired }).isRequired,
    shortcuts: PropTypes.bool,
    serverSetup: PropTypes.bool,
    checklist: PropTypes.bool,
    onChecklist: PropTypes.func,
};

/**
 * "View options" of the home (docs/UI-REDESIGN.md sections 2.3 and 7.6): the place where the
 * preferences of the account can be seen and changed back, whatever chose them in passing ("Do not
 * ask again", "Hide shortcuts"). A disclosure: the button says whether its panel is open, and the
 * panel follows it in the reading order, so nothing traps the focus; it lies over the list, so Esc
 * (the focus goes back to the button when it was in the panel) and a click outside of it close it.
 * The mode the account opens
 * applications in (it also decides whether a restart asks while the account has not chosen), the
 * restart question, and the shortcut row; for administrators "Show the server setup", which
 * brings back the first-run list of the Server page after its "Got it" (the preference
 * serverSetup), and "Show recommended next steps" (the checklist of the application pages, the
 * preference checklist).
 *
 * While an administrator is logged in as a customer the choices last for the page session only
 * (lib/usePrefs.js).
 */
const ViewOptions = ({ prefs, shortcuts = true, serverSetup = false }) => {
    const [open, setOpen] = useState(false);
    const box = useRef(null);
    useEffect(() => {
        const node = box.current;
        if (!open || !node) {
            return undefined;
        }
        const doc = node.ownerDocument;
        const onKey = event => {
            if (event.key !== 'Escape') {
                return;
            }
            const active = doc.activeElement;
            const inside = Boolean(active && node.contains(active));
            if (!inside && active && active !== doc.body) {
                // Esc belongs to what has the focus elsewhere (a question, a menu).
                return;
            }
            setOpen(false);
            const button = node.querySelector('[data-rw-action="view-options"]');
            if (inside && button) {
                button.focus();
            }
        };
        const onPointer = event => {
            if (!node.contains(event.target)) {
                setOpen(false);
            }
        };
        doc.addEventListener('keydown', onKey);
        doc.addEventListener('mousedown', onPointer);
        doc.addEventListener('touchstart', onPointer, { passive: true });
        return () => {
            doc.removeEventListener('keydown', onKey);
            doc.removeEventListener('mousedown', onPointer);
            doc.removeEventListener('touchstart', onPointer, { passive: true });
        };
    }, [open]);
    const panelId = useUid('home-options');
    return (
        <div className="rw-home-options" ref={box}>
            <Button
                ghost
                className="rw-target"
                icon={icon('options')}
                caret
                aria-expanded={open ? 'true' : 'false'}
                aria-controls={panelId}
                onClick={() => setOpen(!open)}
                data-rw-action="view-options"
            >
                <Translate content="Ui.options.title" />
            </Button>
            {open ? (
                <div className="rw-home-options__panel" id={panelId} data-rw-options="">
                    <ViewOptionsFields prefs={prefs} shortcuts={shortcuts} serverSetup={serverSetup} />
                </div>
            ) : null}
        </div>
    );
};

ViewOptions.propTypes = {
    prefs: PropTypes.shape({ values: PropTypes.object.isRequired, set: PropTypes.func.isRequired }).isRequired,
    shortcuts: PropTypes.bool,
    serverSetup: PropTypes.bool,
};

export default ViewOptions;
