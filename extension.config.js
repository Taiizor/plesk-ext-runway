// Copyright 2026 Taiizor. Licensed under the MIT License.
//
// Configuration of @plesk/plesk-ext-sdk (see "Extension SDK features" in the SDK documentation,
// https://github.com/plesk/plesk-ext-sdk, and docs/FOUNDATION-NOTES.md section 2).
// Every route is rendered by the generated src/htdocs/index.php (IndexController::viewAction)
// and maps to a component in src/frontend. The first route is the default page.
// Page titles come from the locale key "<component>.title" of the 'app' section
// (src/plib/resources/locales/app/*.php); "title" below is only the fallback.
// "parent" adds the parent page to the Plesk breadcrumbs (SDK Page component).

const path = require('path');

module.exports = {
    routes: [
        { path: 'overview', component: 'Overview', title: 'Runway' },
        { path: 'toolchains', component: 'Toolchains', title: 'Toolchains', parent: '/overview' },
        { path: 'settings', component: 'Server', title: 'Server', parent: '/overview' },
        // The "Add application" wizard (docs/UI-REDESIGN.md section 4): /add, or /add?site_id=<domain>
        // with the domain given (a row's "Set up", "Use the guided setup").
        { path: 'add', component: 'AddApplication', title: 'Add an application', parent: '/overview' },
        // The Dev Tools button of a domain (plib/hooks/CustomButtons.php, contextParams) opens
        // index.php/domain?dom_id=<subscription>&site_id=<domain>; Domain reads site_id.
        // The parent puts "Runway" (the home) into the Plesk breadcrumb of the application page.
        { path: 'domain', component: 'Domain', title: 'Runway', parent: '/overview' },
    ],
    webpack: (config, { isDev }) => ({
        ...config,
        // No source maps in the package: they would double its size.
        devtool: isDev ? 'cheap-module-source-map' : false,
        // The size budget of the bundle. The panel loads one main.js (splitting it per route is
        // open item R14 of docs/UI-REDESIGN.md); webpack's default of 244 KiB warned on every build
        // since the redesign (about 910 KiB, 230 KB gzipped). This one warns when it passes 1 MiB.
        performance: {
            ...config.performance,
            hints: 'warning',
            maxAssetSize: 1024 * 1024,
            maxEntrypointSize: 1024 * 1024,
        },
        resolve: {
            ...config.resolve,
            alias: {
                ...(config.resolve && config.resolve.alias),
                // The SDK's api helper only needs qs.stringify; the full package (with
                // object-inspect and side-channel) would only add weight to main.js.
                qs: path.resolve(__dirname, 'src/frontend/lib/qs.js'),
            },
        },
    }),
};
