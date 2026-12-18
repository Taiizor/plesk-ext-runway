// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Colour and type tokens (docs/UI-REDESIGN.md section 9.1). Each token names the Plesk UI Library
 * variable it follows and exactly one fallback: the value of that variable in the light theme of
 * the library 3.46 as the panel ships it (`data-theme="contrast"`, read in Plesk Obsidian
 * 18.0.83). The panel provides the library at run time, and the library of an older supported
 * panel does not define these variables: there the fallback applies, and Runway's own elements
 * look like the light theme of a current panel (the dark theme is a filter over the whole page and
 * still applies to them).
 *
 * This is the only file with colour fallbacks, and, with lib/chartColors.js, the only one with
 * literal colours. ui/styles.js writes the tokens as --rw-* properties on the root element; every
 * other rule and every component uses token(name), never a --pul-* variable or a literal.
 * tests/frontend/tokens.test.js measures the contrast of the fallbacks (light and dark), on the
 * surface and, for primary text, on the backgrounds of the library's notices: `text` is the only
 * text colour for what stands inside an Alert or a StatusMessage; `textSecondary` and `link` do
 * not reach 4.5:1 there.
 */
export const TOKENS = {
    // Card and page background.
    surface: { variable: '--pul-color-bg-surface', fallback: '#fff' },
    // Secondary background, chips, skeletons. No secondary text on it (4.16:1).
    surfaceSubtle: { variable: '--pul-color-bg-neutral-subtler', fallback: '#f0f0f0' },
    // Borders of custom controls (the same as the library's inputs).
    borderControl: { variable: '--pul-color-border-subtle', fallback: '#b5b5b5' },
    // Card borders and dividers.
    borderCard: { variable: '--pul-color-border-subtler', fallback: '#ccc' },
    // Primary text and every numeric value.
    text: { variable: '--pul-color-text', fallback: '#202020' },
    // Secondary text, on `surface` only and never below 12 px.
    textSecondary: { variable: '--pul-color-text-subtle', fallback: '#737373' },
    // Decorative marks only, never text.
    textDecor: { variable: '--pul-color-text-subtler', fallback: '#b5b5b5' },
    // Links, chart series 1.
    link: { variable: '--pul-color-text-link', fallback: '#2b77c4' },
    // Icons and marks outside library components (states use Status, Label, StatusMessage first).
    success: { variable: '--pul-color-text-success', fallback: '#366711' },
    warning: { variable: '--pul-color-text-warning', fallback: '#ab3a02' },
    danger: { variable: '--pul-color-text-danger', fallback: '#b30122' },
    info: { variable: '--pul-color-text-info', fallback: '#225c9d' },
    // Focus ring of custom elements: 2 px outline, 2 px offset.
    focus: { variable: '--pul-color-text-link', fallback: '#2b77c4' },
    // CodeText, LogViewer.
    fontCode: { variable: '--pul-font-family-code', fallback: '"Consolas", "Liberation Mono", "Menlo", "Courier", monospace' },
};

/** The space scale in px (rw-space-1 to rw-space-6); no other distances, no negative margins. */
export const SPACE = [4, 8, 12, 16, 24, 32];

/** Radius of Runway's own elements, as Plesk's buttons and inputs. */
export const RADIUS = 2;

const kebab = name => name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);

/** Name of the Runway property of a token: property('surfaceSubtle') is "--rw-surface-subtle". */
export const property = name => {
    if (!Object.prototype.hasOwnProperty.call(TOKENS, name)) {
        throw new Error(`Unknown token: ${name}`);
    }
    return `--rw-${kebab(name)}`;
};

/** What a rule or an inline style uses: token('surface') is "var(--rw-surface)". */
export const token = name => `var(${property(name)})`;

/** The declarations of the root element: every token and the space scale. */
export const rootDeclarations = () => [
    ...Object.keys(TOKENS).map(name => `${property(name)}: var(${TOKENS[name].variable}, ${TOKENS[name].fallback});`),
    ...SPACE.map((value, index) => `--rw-space-${index + 1}: ${value}px;`),
    `--rw-radius: ${RADIUS}px;`,
].join('\n    ');
