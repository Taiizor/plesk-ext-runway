// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Series colors of the metric charts. They color marks only (lines, areas, swatches); the text
 * next to a mark keeps the text colors. Every color has at least 3:1 contrast against the chart
 * surface, in the light theme and after the filter of Plesk's dark theme
 * (invert(.9) hue-rotate(180deg)), and the two series of a chart stay apart for color-blind
 * readers (ui/ChartCard.js also dashes the second series and its legend mark);
 * tests/frontend/metrics.test.js checks the contrast.
 */
export const SERIES_COLORS = {
    cpu: '#126ff0',
    memory: '#019c63',
    read: '#8c59f3',
    write: '#0995b2',
    download: '#cc7200',
    upload: '#e54d9a',
};
