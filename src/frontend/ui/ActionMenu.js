// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Dropdown, Menu, MenuItem, Translate } from '@plesk/plesk-ext-sdk';
import { icon as iconName } from './icons';

/**
 * The secondary actions of an object behind one button ("More" unless `label` says otherwise):
 * [{key, label, onClick, intent, disabledReason}]. An action that cannot be used stays in the
 * menu with its reason as text under its label, so the reason is part of what the item says and
 * needs no hover; choosing it does nothing. It is not marked disabled or aria-disabled: the
 * library's menu takes such an item out of the tab order and its arrow keys skip it, and then a
 * keyboard or screen-reader user would never learn that the action exists or why it is blocked.
 * Empty entries are skipped, so callers can write `condition && {...}`; without any action
 * nothing is rendered.
 *
 * The menu of a row in a list is an icon button (`iconRole`: an icon role of ui/icons.js) whose name
 * says whose menu it is without a sentence put together from parts: `ariaLabel` is its own name
 * ("More") and `labelledBy` the id of the element that names the object (the domain cell); the
 * button names itself first (`buttonId`). While the menu is open the library marks the button
 * `aria-expanded="true"` (the home reads that to hold its list still; the Dropdown's own
 * `onToggle` is newer than the library floor of section 9.4). A menu with a `label` is named the
 * same way when it repeats on a page ("Update" of each runtime of Toolchains): `buttonId` and
 * `labelledBy`; `action` is its data-rw-action ("more-actions" by default).
 */
const ActionMenu = ({ actions, label = null, ghost = true, iconRole = null, ariaLabel = null, buttonId = null, labelledBy = null, action = 'more-actions' }) => {
    const items = actions.filter(Boolean);
    if (!items.length) {
        return null;
    }
    const menu = (
        <Menu>
            {items.map(action => (action.disabledReason ? (
                <MenuItem key={action.key} data-rw-action={action.key} className="rw-menu-item--blocked" onClick={() => null}>
                    <span className="rw-menu-item__label">{action.label}</span>
                    <span className="rw-secondary rw-menu-item__reason">{action.disabledReason}</span>
                </MenuItem>
            ) : (
                <MenuItem key={action.key} data-rw-action={action.key} className={action.intent === 'danger' ? 'rw-menu-item--danger' : undefined} onClick={() => action.onClick()}>
                    {action.label}
                </MenuItem>
            )))}
        </Menu>
    );
    if (iconRole) {
        return (
            <Dropdown menu={menu}>
                <Button
                    data-rw-action={action}
                    ghost={ghost}
                    icon={iconName(iconRole)}
                    id={buttonId || undefined}
                    className="rw-target-icon"
                    aria-label={ariaLabel || undefined}
                    aria-labelledby={labelledBy && buttonId ? `${buttonId} ${labelledBy}` : undefined}
                />
            </Dropdown>
        );
    }
    return (
        <Dropdown menu={menu}>
            <Button
                data-rw-action={action}
                ghost={ghost}
                caret
                id={buttonId || undefined}
                className="rw-target"
                aria-labelledby={labelledBy && buttonId ? `${buttonId} ${labelledBy}` : undefined}
            >
                {label || <Translate content="Ui.more" />}
            </Button>
        </Dropdown>
    );
};

ActionMenu.propTypes = {
    actions: PropTypes.arrayOf(PropTypes.oneOfType([PropTypes.bool, PropTypes.shape({
        key: PropTypes.string.isRequired,
        label: PropTypes.node.isRequired,
        onClick: PropTypes.func,
        intent: PropTypes.oneOf(['danger']),
        disabledReason: PropTypes.node,
    })])).isRequired,
    label: PropTypes.node,
    ghost: PropTypes.bool,
    iconRole: PropTypes.string,
    ariaLabel: PropTypes.string,
    buttonId: PropTypes.string,
    labelledBy: PropTypes.string,
    action: PropTypes.string,
};

export default ActionMenu;
