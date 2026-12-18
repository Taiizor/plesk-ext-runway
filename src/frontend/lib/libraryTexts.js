// Copyright 2026 Taiizor. Licensed under the MIT License.

import { k } from './keys';

/**
 * The texts of the Plesk UI library's own components that Runway shows, under the library's own
 * keys (docs/UI-REDESIGN.md section 11.4). The SDK wraps Runway in the library's LocaleProvider
 * with Runway's strings: a component of the library asks those strings first and falls back to
 * the library's own messages, which follow the panel's language only where the panel set it for
 * the library (and in no version older than the library's built-in translations). So every text
 * of the library that a Runway page shows is in Runway's locale files, translated in every
 * language, with the en-US text of the library: the close buttons of a toast, a dialog, a drawer
 * and an alert, the close item of a menu shown as an overlay, the collapse button of a panel and
 * of a section, the placeholder of a select while nothing is chosen (the settings of the
 * application page) and the text of a searchable select whose search finds nothing (the version
 * of the install drawer of Toolchains), what a card drawer of the Server page adds (the question when a drawer with
 * unsaved changes closes, the Cancel of its form, the button that shows or hides a secret), what the card
 * drawers of the application page add (the button of a field's long description and the close
 * button of its popover), and
 * what the home's list adds (the sort buttons of its columns, its
 * pagination with the arrows of the page field, the view of a filter without result). The list's
 * header checkbox and row checkboxes are named with Runway's own texts (home/AppList.js).
 *
 * scripts/ui-checks.ts audits every page for the library's English defaults (also in names and
 * titles), and tests/frontend/libraryTexts.test.js holds these keys to the library's own.
 *
 * One question says Runway's own words (OWN_WORDING): when a card drawer with unsaved changes
 * closes, the library asks with three texts of its own, while Back or a link asks Runway's leave
 * question for the same situation. Both ask the same: "Leave without saving? Your unsaved changes
 * are lost." with "Cancel" and "Leave", in every language the texts of the leave question.
 */
export const LIBRARY_TEXTS = [
    k('Alert.close'),
    k('ClosingConfirmation.confirm'),
    k('ClosingConfirmation.cancel'),
    k('ClosingConfirmation.content'),
    k('Dialog.closeButton'),
    k('Drawer.closeButton'),
    k('Dropdown.close'),
    k('Form.cancelButton'),
    k('FormField.showDescription'),
    k('FormFieldPassword.showPassword'),
    k('FormFieldPassword.hidePassword'),
    k('InputNumber.decrement'),
    k('InputNumber.increment'),
    k('List.sort'),
    k('ListEmptyView.filteredTitle'),
    k('ListEmptyView.filteredDescription'),
    k('Pagination.totalShort'),
    k('Pagination.itemsPerPage'),
    k('Pagination.enterPageNumber'),
    k('Panel.collapse'),
    k('Panel.expand'),
    k('Popover.closeButton'),
    k('Section.collapse'),
    k('Section.expand'),
    k('Select.noOptions'),
    k('Select.placeholder'),
    k('Toast.closeButton'),
];

/** The library texts that say Runway's words: each is the text of these keys of Runway's, in this order (one sentence after the other). */
export const OWN_WORDING = {
    'ClosingConfirmation.content': [k('Confirm.leave.title'), k('Confirm.leave.body')],
    'ClosingConfirmation.cancel': [k('Common.cancel')],
    'ClosingConfirmation.confirm': [k('Confirm.leave.action')],
};

export default LIBRARY_TEXTS;
