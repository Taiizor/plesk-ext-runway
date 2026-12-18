// Copyright 2026 Taiizor. Licensed under the MIT License.

import { useEffect } from 'react';

/** The title element of the panel's page header (Plesk 18; the panel announces a change of it itself). */
const HEADER_TITLE = '.page-content-header__title';

/**
 * Writes a page title the way the SDK's Page does for a route: the document title keeps the
 * panel's own part ("... - Plesk Obsidian 18.0.x") and the page header gets the text. Returns
 * false when there is nothing to write to.
 */
export const applyPageTitle = (doc, title) => {
    if (!doc || typeof title !== 'string' || title === '') {
        return false;
    }
    const parts = String(doc.title || '').split(' - ');
    const panel = parts[parts.length - 1];
    doc.title = panel ? `${title} - ${panel}` : title;
    const header = doc.querySelector(HEADER_TITLE);
    if (header && header.textContent !== title) {
        header.textContent = title;
    }
    return true;
};

/**
 * The title of a page whose title is data (docs/UI-REDESIGN.md section 2.2): the SDK's Page sets
 * the route's title once on mount (the locale key "<Component>.title"); this hook replaces it as
 * soon as the page knows better (the domain name, the step of the wizard) and follows later
 * changes. Without a title (null, '') the route's title stays. Runway never renders a second h1:
 * the panel's header is the page's heading. The breadcrumb needs no text from here: the SDK
 * renders the parents of the route (`parent` in extension.config.js) with their own titles.
 */
export const usePageTitle = title => {
    useEffect(() => {
        if (typeof document !== 'undefined') {
            applyPageTitle(document, title);
        }
    }, [title]);
};

export default usePageTitle;
