// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Section, SectionItem } from '@plesk/plesk-ext-sdk';
import NotAvailable from './NotAvailable';

const isEmpty = value => value === null || value === undefined || value === '';

const chunks = (items, count) => {
    const size = Math.ceil(items.length / count) || 1;
    const result = [];
    for (let start = 0; start < items.length; start += size) {
        result.push(items.slice(start, start + size));
    }
    return result;
};

/**
 * Facts as labelled values: [{key, label, value}], in one or two columns that become one on a
 * narrow screen. A missing value shows as "not available", never as an empty cell. Also the
 * read-only view of a card that only the administrator can change (docs/UI-REDESIGN.md section 10).
 */
const KeyValueList = ({ items, columns = 1, title = null }) => {
    const rows = items.filter(Boolean);
    if (!rows.length) {
        return null;
    }
    const groups = columns > 1 ? chunks(rows, columns) : [rows];
    const sections = groups.map((group, index) => (
        <Section key={group[0].key} title={index === 0 && title ? title : undefined}>
            {group.map(item => (
                <SectionItem key={item.key} title={item.label}>
                    {isEmpty(item.value) ? <NotAvailable /> : item.value}
                </SectionItem>
            ))}
        </Section>
    ));
    return groups.length > 1 ? <div className="rw-kv-columns">{sections}</div> : sections[0];
};

KeyValueList.propTypes = {
    items: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string.isRequired,
        label: PropTypes.node.isRequired,
        value: PropTypes.node,
    })).isRequired,
    columns: PropTypes.oneOf([1, 2]),
    title: PropTypes.node,
};

export default KeyValueList;
