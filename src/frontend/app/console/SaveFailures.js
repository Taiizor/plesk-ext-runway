// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import { sectionById, sectionOfCard } from '../../lib/consoleForm';
import { list } from '../../lib/fmt';
import FormErrorSummary from '../../ui/FormErrorSummary';
import InlineNotice from '../../ui/InlineNotice';
import { labelOf } from './settingsParts';

/**
 * The box of the Settings tab's failures above its section (docs/UI-REDESIGN.md sections 6.3 and
 * 8.3): one notice per request whose failure no field shows ("Not saved: <sections>", `general` of the
 * page's form by endpoint), then the summary of the field errors (`entries`), whose links open the
 * section at the field (`onJump(entry)`). The box (`boxRef`) takes the focus after a failed save.
 */
const SaveFailures = ({ boxRef, general, entries, titleOf, onJump }) => (
    <div className="rw-settings__errors" ref={boxRef} tabIndex={-1} data-rw-console-errors="">
        {Object.keys(general).map(endpoint => (
            <div key={endpoint} data-rw-save-failed={endpoint}>
                <InlineNotice
                    intent="danger"
                    title={<Translate content="Console.saveBar.failed" params={{
                        sections: list(general[endpoint].cards.map(id => titleOf(sectionOfCard(id) ? sectionOfCard(id).id : id))
                            .filter((title, index, all) => all.indexOf(title) === index)),
                    }} />}
                    error={general[endpoint].error}
                />
            </div>
        ))}
        <FormErrorSummary
            items={entries.map(entry => ({
                key: entry.key,
                section: <Translate content={sectionById(entry.section).title} />,
                field: labelOf(entry.card, entry.field) ? <Translate content={labelOf(entry.card, entry.field)} /> : null,
                message: entry.messages.join(' '),
                entry,
            }))}
            onJump={item => onJump(item.entry)}
        />
    </div>
);

SaveFailures.propTypes = {
    boxRef: PropTypes.object.isRequired,
    general: PropTypes.object.isRequired,
    entries: PropTypes.array.isRequired,
    titleOf: PropTypes.func.isRequired,
    onJump: PropTypes.func.isRequired,
};

export default SaveFailures;
