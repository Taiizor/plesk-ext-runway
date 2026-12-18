// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import AppPage from './app/AppPage';
import { withPage } from './ui/PageShell';

/**
 * The application page, /domain?site_id=N (also opened by the Plesk domain button; docs/UI-REDESIGN.md
 * sections 2.4 and 2.5): a thin route. The page is app/AppPage.js (the mode, the hero, simple mode and
 * the Advanced console); its data is app/useAppData.js.
 */
const Domain = ({ baseUrl }) => <AppPage baseUrl={baseUrl} />;

Domain.propTypes = {
    baseUrl: PropTypes.string.isRequired,
};

export default withPage(Domain);
