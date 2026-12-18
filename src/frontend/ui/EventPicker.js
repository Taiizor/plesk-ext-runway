// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Checkbox, Translate } from '@plesk/plesk-ext-sdk';

// i18n-keys: Operations.events.deploy_started Operations.events.deploy_succeeded Operations.events.deploy_failed Operations.events.health_restart Operations.events.health_paused Operations.events.health_recovered Operations.events.app_start Operations.events.app_stop Operations.events.app_crashed Operations.events.app_tampered Operations.events.recovery_restored Operations.events.memory_high Operations.events.cpu_high Operations.events.schedule_failed Operations.events.disk_low

/**
 * The selection with one event added or taken out. Events that are selected but not offered here
 * (a newer helper's event) are kept: the picker never drops what it does not show.
 */
export const pickEvent = (value, event, on) => {
    const list = Array.isArray(value) ? value.filter(item => item !== event) : [];
    return on ? [...list, event] : list;
};

/**
 * The offered events in groups: [{key, title, events}] in the order of `groups`, each with the
 * offered events of its list, in the order of `events`; an empty group is left out, and the
 * events no group names form a last group without a title. Without groups, one group of all.
 */
export const groupEvents = (events, groups = null) => {
    const offered = Array.isArray(events) ? events : [];
    if (!Array.isArray(groups) || !groups.length) {
        return offered.length ? [{ key: 'all', title: null, events: offered }] : [];
    }
    const placed = new Set();
    const result = [];
    groups.forEach(group => {
        const names = Array.isArray(group.events) ? group.events : [];
        const own = offered.filter(event => names.includes(event) && !placed.has(event));
        own.forEach(event => placed.add(event));
        if (own.length) {
            result.push({ key: group.key, title: group.title, events: own });
        }
    });
    const rest = offered.filter(event => !placed.has(event));
    if (rest.length) {
        result.push({ key: 'other', title: null, events: rest });
    }
    return result;
};

/**
 * The events a webhook sends (docs/UI-REDESIGN.md sections 3.3 and 9.4): a `fieldset` with its
 * `legend` (default "Events to send"), one library Checkbox per offered event (`events`, labelled
 * with Operations.events.<id>), in `groups` ([{key, title, events}], each a fieldset of its own)
 * when given. `shortcuts` ([{key, label, events}]) are buttons that select exactly those events
 * ("Failures only"). onChange(list) gets the new selection.
 */
const EventPicker = ({ value = [], onChange, events, groups = null, legend = null, shortcuts = null, disabled = false }) => {
    const picked = Array.isArray(value) ? value : [];
    const box = event => (
        <Checkbox
            key={event}
            checked={picked.includes(event)}
            disabled={disabled}
            onChange={on => onChange(pickEvent(picked, event, on))}
        >
            <Translate content={`Operations.events.${event}`} />
        </Checkbox>
    );
    return (
        <fieldset className="rw-events">
            <legend className="rw-events__legend">{legend || <Translate content="Ui.webhook.events" />}</legend>
            {shortcuts && shortcuts.length ? (
                <div className="rw-cluster rw-events__shortcuts">
                    {shortcuts.map(shortcut => (
                        <Button data-rw-action={`events-${shortcut.key}`} key={shortcut.key} className="rw-target" disabled={disabled} onClick={() => onChange(events.filter(event => shortcut.events.includes(event)))}>
                            {shortcut.label}
                        </Button>
                    ))}
                </div>
            ) : null}
            <div className="rw-events__groups">
                {groupEvents(events, groups).map(group => (group.title ? (
                    <fieldset key={group.key} className="rw-events__group">
                        <legend className="rw-events__group-title">{group.title}</legend>
                        {group.events.map(box)}
                    </fieldset>
                ) : (
                    <div key={group.key} className="rw-events__group">{group.events.map(box)}</div>
                )))}
            </div>
        </fieldset>
    );
};

EventPicker.propTypes = {
    value: PropTypes.arrayOf(PropTypes.string),
    onChange: PropTypes.func.isRequired,
    events: PropTypes.arrayOf(PropTypes.string).isRequired,
    groups: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string.isRequired,
        title: PropTypes.node.isRequired,
        events: PropTypes.arrayOf(PropTypes.string).isRequired,
    })),
    legend: PropTypes.node,
    shortcuts: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string.isRequired,
        label: PropTypes.node.isRequired,
        events: PropTypes.arrayOf(PropTypes.string).isRequired,
    })),
    disabled: PropTypes.bool,
};

export default EventPicker;
