// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { list, percent } from '../lib/fmt';
import { isolate } from '../lib/format';
import { deliveryText } from '../lib/operations';
import Time from '../ui/Time';
import { textParams } from '../ui/TaskCard';

/**
 * One line of a server card, or one value of "Show all values", from the descriptors of
 * server/faces.js: a sentence with its parameters, a sentence whose parameter is a list of other
 * texts, a value of the system (left to right), a label with a moment or with the last delivery
 * of a webhook, a list of events.
 */
const CardLine = ({ line }) => {
    const translate = useTranslate();
    if (!line) {
        return null;
    }
    if (line.text !== undefined) {
        return <span dir="ltr">{line.text}</span>;
    }
    if (line.events) {
        return line.events.length ? <span>{list(line.events.map(event => translate(`Operations.events.${event}`)))}</span> : null;
    }
    if (line.time !== undefined) {
        return (
            <span className="rw-server-pair">
                <span className="rw-server-pair__label"><Translate content={line.label} /></span>
                {line.time ? <Time value={line.time} /> : <Translate content="Overview.updateNever" />}
            </span>
        );
    }
    if (line.delivery) {
        // On a card the moment is enough (the badge says whether it failed); the drawer has the whole record.
        return (
            <span className="rw-server-pair">
                <span className="rw-server-pair__label"><Translate content={line.label} /></span>
                {line.delivery.time ? <Time value={line.delivery.time} /> : <span>{deliveryText(translate, line.delivery)}</span>}
            </span>
        );
    }
    let params = textParams(line.params);
    if (line.list) {
        params = { ...params };
        Object.keys(line.list).forEach(name => {
            params[name] = isolate(list(line.list[name].map(key => translate(key))));
        });
    }
    if (line.percent) {
        params = { ...params, value: isolate(percent(line.percent.value)) };
    }
    return <Fragment><Translate content={line.key} params={params} /></Fragment>;
};

CardLine.propTypes = {
    line: PropTypes.object,
};

export default CardLine;
