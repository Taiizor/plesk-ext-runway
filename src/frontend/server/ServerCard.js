// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import KeyValueList from '../ui/KeyValueList';
import { packageParams } from '../ui/PackageList';
import TaskCard, { textParams } from '../ui/TaskCard';
import CardLine from './CardLine';

/**
 * One card of the Server page (docs/UI-REDESIGN.md section 3.5) from its face (server/faces.js):
 * ui/TaskCard.js with the card's title, its badge, at most two lines and its one button, which
 * opens the card's drawer (or loads a failed part again: "Retry"). `values` (the items of "Show
 * all values") puts every value of a policy card under its lines, read-only.
 */
const ServerCard = ({ card, face, onAction, values = null }) => (
    <TaskCard
        cardId={card.id}
        title={<Translate content={card.title} />}
        loading={face.loading}
        badge={face.badge ? {
            intent: face.badge.intent,
            // The names of a health card's badge ("Missing: cmake and git") are package names.
            text: <Translate content={face.badge.key} params={card.group === 'health' ? packageParams(face.badge.params) : textParams(face.badge.params)} />,
        } : null}
        lines={face.lines.map((line, index) => <CardLine key={index} line={line} />)}
        action={face.action ? {
            id: face.action.id,
            label: <Translate content={face.action.label} />,
            primary: Boolean(face.action.primary),
            onClick: () => onAction(card, face.action.id),
        } : null}
    >
        {values ? (
            <div data-rw-values={card.id}>
                <KeyValueList items={values.map(item => ({ key: item.key, label: <Translate content={item.label} />, value: item.value ? <CardLine line={item.value} /> : null }))} />
            </div>
        ) : null}
    </TaskCard>
);

ServerCard.propTypes = {
    card: PropTypes.shape({ id: PropTypes.string.isRequired, title: PropTypes.string.isRequired, group: PropTypes.string }).isRequired,
    face: PropTypes.shape({
        loading: PropTypes.bool,
        badge: PropTypes.object,
        lines: PropTypes.array.isRequired,
        action: PropTypes.object,
    }).isRequired,
    onAction: PropTypes.func.isRequired,
    values: PropTypes.arrayOf(PropTypes.object),
};

export default ServerCard;
