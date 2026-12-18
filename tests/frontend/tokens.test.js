// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { property, RADIUS, rootDeclarations, SPACE, token, TOKENS } from '../../src/frontend/ui/tokens';
import { css, STYLE_ID } from '../../src/frontend/ui/styles';

// The tokens of ui/tokens.js and the stylesheet of ui/styles.js (docs/UI-REDESIGN.md sections
// 9.1, 9.2 and 11.2): one fallback per token, measured for contrast in the light theme and after
// the filter of Plesk's dark theme (invert(.9) hue-rotate(180deg), in sRGB), and no rule that
// goes around the tokens.
const ROOT = join(import.meta.dir, '..', '..');
const LIBRARY_CSS = readFileSync(join(ROOT, 'node_modules', '@plesk', 'ui-library', 'dist', 'plesk-ui-library.css'), 'utf8');

const channels = hex => {
    const value = hex.replace('#', '');
    const full = value.length === 3 ? value.split('').map(digit => digit + digit).join('') : value;
    return [0, 2, 4].map(start => parseInt(full.slice(start, start + 2), 16) / 255);
};
const luminance = rgb => {
    const [r, g, b] = rgb.map(value => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (first, second) => {
    const [high, low] = [luminance(first), luminance(second)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
};
const darkTheme = rgb => {
    const [r, g, b] = rgb.map(value => 0.9 - 0.8 * value);
    return [-0.574 * r + 1.430 * g + 0.144 * b, 0.426 * r + 0.430 * g + 0.144 * b, 0.426 * r + 1.430 * g - 0.856 * b]
        .map(value => Math.max(0, Math.min(1, value)));
};
/** Contrast of two colours in the light theme and after the dark-theme filter. */
const measure = (foreground, background) => {
    const [front, back] = [channels(foreground), channels(background)];
    return { light: contrast(front, back), dark: contrast(darkTheme(front), darkTheme(back)) };
};
/** The value of a library variable in the library's own stylesheet, with var() references resolved. */
const libraryValue = name => {
    const match = LIBRARY_CSS.match(new RegExp(`${name}:([^;}]+)`));
    if (!match) {
        return null;
    }
    const reference = match[1].trim().match(/^var\((--[a-z0-9-]+)\)$/);
    return reference ? libraryValue(reference[1]) : match[1].trim();
};

const UI_SOURCES = join(ROOT, 'src', 'frontend', 'ui');
/** The declarations of every rule of a stylesheet whose selector list names exactly this selector, or null. */
const ruleOf = (selector, sheet = css) => {
    const bodies = Array.from(sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g))
        .filter(match => match[1].split(',').map(part => part.trim()).includes(selector))
        .map(match => match[2]);
    return bodies.length ? bodies.join('\n') : null;
};
/** The rules outside the media queries, and those of the narrow screens. */
const NARROW_START = css.indexOf('@media (max-width: 767px) {');
const NARROW = css.slice(NARROW_START + '@media (max-width: 767px) {'.length, css.indexOf('@media (prefers-reduced-motion: reduce)'));
const BASE = css.slice(0, NARROW_START);

const COLOURS = Object.keys(TOKENS).filter(name => name !== 'fontCode');
/**
 * The backgrounds of the library's notices (Alert, StatusMessage), on which a part of Runway's
 * own texts stands: the variable of each intent and its value in the panel of Plesk Obsidian
 * 18.0.83 (data-theme="contrast"; read in the browser, as the fallbacks of ui/tokens.js). The
 * value of the library's base light theme is read from its stylesheet.
 */
const NOTICE_SURFACES = {
    danger: { variable: '--pul-color-bg-danger-subtle', panel: '#ffdee0' },
    warning: { variable: '--pul-color-bg-warning-subtle', panel: '#ffeed4' },
    info: { variable: '--pul-color-bg-info-subtle', panel: '#d7ebff' },
    success: { variable: '--pul-color-bg-success-subtle', panel: '#ddf5ce' },
};
// Tokens that colour text, or icons and marks next to text.
const TEXT = ['text', 'textSecondary', 'link', 'success', 'warning', 'danger', 'info'];

test('every token names one Plesk variable and exactly one literal fallback', () => {
    expect(Object.keys(TOKENS)).toEqual(['surface', 'surfaceSubtle', 'borderControl', 'borderCard', 'text', 'textSecondary', 'textDecor',
        'link', 'success', 'warning', 'danger', 'info', 'focus', 'fontCode']);
    Object.keys(TOKENS).forEach(name => {
        expect([name, /^--pul-[a-z-]+$/.test(TOKENS[name].variable)]).toEqual([name, true]);
        expect([name, Object.keys(TOKENS[name])]).toEqual([name, ['variable', 'fallback']]);
    });
    COLOURS.forEach(name => {
        expect([name, /^#[0-9a-f]{3}([0-9a-f]{3})?$/.test(TOKENS[name].fallback)]).toEqual([name, true]);
    });
    expect(property('surfaceSubtle')).toBe('--rw-surface-subtle');
    expect(token('borderCard')).toBe('var(--rw-border-card)');
    expect(() => token('shadow')).toThrow('Unknown token: shadow');
    const root = rootDeclarations();
    expect(root).toContain('--rw-surface: var(--pul-color-bg-surface, #fff);');
    expect(root).toContain('--rw-focus: var(--pul-color-text-link, #2b77c4);');
    expect(root.match(/--rw-[a-z-]+: var\(--pul-/g)).toHaveLength(Object.keys(TOKENS).length);
    // The space scale and the radius are the only distances.
    expect(SPACE).toEqual([4, 8, 12, 16, 24, 32]);
    SPACE.forEach((value, index) => expect(root).toContain(`--rw-space-${index + 1}: ${value}px;`));
    expect(RADIUS).toBe(2);
    expect(root).toContain('--rw-radius: 2px;');
});

test('a variable the library defines exists there; a fallback is the value of the library\'s light theme', () => {
    Object.keys(TOKENS).forEach(name => {
        expect([name, libraryValue(TOKENS[name].variable) !== null]).toEqual([name, true]);
    });
    // The panel's own theme (data-theme="contrast") overrides link, success, warning and info:
    // their fallbacks are the values measured in the panel of Plesk Obsidian 18.0.83 (library 3.46.5).
    ['surface', 'surfaceSubtle', 'borderControl', 'borderCard', 'text', 'textSecondary', 'textDecor', 'danger'].forEach(name => {
        expect([name, libraryValue(TOKENS[name].variable)]).toEqual([name, TOKENS[name].fallback]);
    });
    expect(libraryValue(TOKENS.fontCode.variable).replace(/",\s*"/g, '", "').replace(/",\s*monospace/, '", monospace')).toBe(TOKENS.fontCode.fallback);
});

test('the fallbacks keep the contrast: text 4.5:1 and the focus ring 3:1, light and dark', () => {
    const surface = TOKENS.surface.fallback;
    TEXT.forEach(name => {
        const { light, dark } = measure(TOKENS[name].fallback, surface);
        expect([name, 'light', light >= 4.5]).toEqual([name, 'light', true]);
        expect([name, 'dark', dark >= 4.5]).toEqual([name, 'dark', true]);
    });
    const focus = measure(TOKENS.focus.fallback, surface);
    expect(focus.light).toBeGreaterThanOrEqual(3);
    expect(focus.dark).toBeGreaterThanOrEqual(3);
    // Primary text may stand on the subtle surface; secondary text may not (the rule of section 9.1).
    const onSubtle = measure(TOKENS.text.fallback, TOKENS.surfaceSubtle.fallback);
    expect(Math.min(onSubtle.light, onSubtle.dark)).toBeGreaterThanOrEqual(4.5);
    expect(measure(TOKENS.textSecondary.fallback, TOKENS.surfaceSubtle.fallback).light).toBeCloseTo(4.16, 1);
    // Decorative marks and borders are not text and carry no information alone. The control
    // border is the one of the library's inputs (a limit inherited from Plesk); recorded here.
    expect(measure(TOKENS.textDecor.fallback, surface).light).toBeCloseTo(2.05, 1);
    expect(measure(TOKENS.borderControl.fallback, surface).light).toBeCloseTo(2.05, 1);
    expect(measure(TOKENS.borderCard.fallback, surface).light).toBeCloseTo(1.61, 1);
});

test('the values the library\'s base light theme gives the same variables keep the contrast too', () => {
    const surface = libraryValue(TOKENS.surface.variable);
    TEXT.forEach(name => {
        const { light, dark } = measure(libraryValue(TOKENS[name].variable), surface);
        expect([name, 'light', light >= 4.5]).toEqual([name, 'light', true]);
        expect([name, 'dark', dark >= 4.5]).toEqual([name, 'dark', true]);
    });
    expect(measure(libraryValue(TOKENS.focus.variable), surface).light).toBeGreaterThanOrEqual(3);
});

test('inside a notice Runway\'s own text is primary text: 4.5:1 on every notice background, light and dark', () => {
    const pairs = [];
    Object.keys(NOTICE_SURFACES).forEach(intent => {
        const { variable, panel } = NOTICE_SURFACES[intent];
        // The library's Alert (and StatusMessage, which is one) takes its background from this variable.
        expect(LIBRARY_CSS).toContain(`.pul-alert--${intent}{--pul-alert--bg-color:var(--pul-alert--${intent}-bg-color,var(${variable}))`);
        const base = libraryValue(variable);
        expect([intent, /^#[0-9a-f]{6}$/.test(base)]).toEqual([intent, true]);
        [base, panel].forEach(background => {
            const text = measure(TOKENS.text.fallback, background);
            expect([intent, background, 'light', text.light >= 4.5]).toEqual([intent, background, 'light', true]);
            expect([intent, background, 'dark', text.dark >= 4.5]).toEqual([intent, background, 'dark', true]);
            // The library's own text colour (the title, the message) in its base theme, for the record.
            expect(measure(libraryValue(TOKENS.text.variable), background).light).toBeGreaterThanOrEqual(4.5);
            pairs.push({ intent, background, link: measure(TOKENS.link.fallback, background), secondary: measure(TOKENS.textSecondary.fallback, background) });
        });
    });
    expect(pairs).toHaveLength(8);
    // Why the rule exists: the link colour and secondary text are measured for the surface only. On
    // no notice background of the panel do they reach 4.5:1 in the light theme (3.70:1 and 3.79:1 on danger).
    const inPanel = pairs.filter(pair => Object.values(NOTICE_SURFACES).some(surface => surface.panel === pair.background));
    expect(inPanel.every(pair => pair.link.light < 4.5 && pair.secondary.light < 4.5)).toBe(true);
    const danger = pairs.find(pair => pair.background === NOTICE_SURFACES.danger.panel);
    expect(danger.link.light).toBeCloseTo(3.70, 1);
    expect(danger.link.dark).toBeCloseTo(4.33, 1);
    expect(danger.secondary.light).toBeCloseTo(3.79, 1);
    expect(danger.secondary.dark).toBeCloseTo(3.82, 1);

    // So the rules of what stands inside a notice colour with --rw-text, or not at all (the library's text colour).
    expect(ruleOf('.rw-details > summary')).toContain('color: var(--rw-text);');
    expect(ruleOf('.rw-small')).toContain('color: var(--rw-text);');
    expect(ruleOf('.rw-small')).not.toContain('--rw-text-secondary');
    // The library's own link inside the details (the "Show more" of a long message that Cuttable cuts) would have
    // the link colour: there, and while the pointer is on it, it is primary text, underlined instead of coloured.
    ['.rw-details__body a', '.rw-details__body a:hover'].forEach(selector => {
        expect([selector, ruleOf(selector, BASE).includes('color: var(--rw-text);'), ruleOf(selector, BASE).includes('text-decoration: underline;')]).toEqual([selector, true, true]);
    });
    expect(LIBRARY_CSS).toContain('.pul-link{color:var(--pul-color-text-link);');
    expect(LIBRARY_CSS).toContain('.pul-link:hover{color:var(--pul-color-text-link-hover);');
    expect(ruleOf('.rw-secondary')).toContain('color: var(--rw-text-secondary);');
    ['.rw-notice', '.rw-notice__title', '.rw-notice__text', '.rw-details__body', '.rw-code-copy__bar'].forEach(selector => {
        expect([selector, /(^|\s)color:/.test(ruleOf(selector))]).toEqual([selector, false]);
    });
    // The code block brings its own background (the subtle surface), on which primary text is measured above.
    expect(ruleOf('.rw-code--block')).toContain('background: var(--rw-surface-subtle);');
    expect(ruleOf('.rw-code')).toContain('color: var(--rw-text);');
    // And the components that render inside a notice use no secondary text and no ghost button with a label
    // (its label has the link colour): the copy feedback is rw-small, "Copy details" a plain button.
    ['InlineNotice.js', 'PageState.js', 'ErrorBoundary.js', 'CodeText.js'].forEach(name => {
        const source = readFileSync(join(UI_SOURCES, name), 'utf8');
        expect([name, /rw-secondary|rw-unknown|rw-reason/.test(source)]).toEqual([name, false]);
        const ghosts = Array.from(source.matchAll(/<Button[^>]*\bghost\b[^>]*>/g), match => match[0]);
        // The one ghost button is the icon of CodeText, which is a graphic: 3:1 is enough for it, also on a notice.
        expect([name, ghosts.every(tag => /aria-label=/.test(tag) && /\/>$/.test(tag))]).toEqual([name, true]);
    });
    const icon = pairs.map(pair => Math.min(pair.link.light, pair.link.dark));
    expect(Math.min(...icon)).toBeGreaterThanOrEqual(3);
});

test('below 768 px the actions of a state are touch targets: 44 px, an icon button 32 px, nothing under 24 px', () => {
    expect(NARROW_START).toBeGreaterThan(0);
    // Only there: a wide screen keeps the library's button height.
    expect(ruleOf('.rw-target', BASE)).toBeNull();
    const target = ruleOf('.rw-target', NARROW);
    expect(target).toContain('min-block-size: 44px;');
    // The library's button is an inline block: its label has to stay in the middle of the taller button.
    expect(target).toContain('display: inline-flex;');
    expect(target).toContain('align-items: center;');
    const icon = ruleOf('.rw-target-icon', NARROW);
    expect(icon).toContain('min-block-size: 32px;');
    expect(icon).toContain('min-inline-size: 32px;');
    // "Technical details" is a line of 20 px: with its padding 28 px at every width, 36 px on a narrow screen.
    expect(ruleOf('.rw-details > summary', BASE)).toContain('padding-block: var(--rw-space-1);');
    expect(ruleOf('.rw-details > summary', NARROW)).toContain('padding-block: var(--rw-space-2);');
    // The same for "Show more" (a line of 19 px in the library).
    expect(ruleOf('.rw-details__body a', BASE)).toContain('padding-block: var(--rw-space-1);');
    expect(ruleOf('.rw-details__body a', BASE)).toContain('display: inline-block;');
    expect(ruleOf('.rw-details__body a', NARROW)).toContain('padding-block: var(--rw-space-2);');
    // The buttons of the page states carry the class.
    const notice = readFileSync(join(UI_SOURCES, 'InlineNotice.js'), 'utf8');
    const state = readFileSync(join(UI_SOURCES, 'PageState.js'), 'utf8');
    const code = readFileSync(join(UI_SOURCES, 'CodeText.js'), 'utf8');
    expect(notice).toMatch(/<Button className="rw-target" icon=\{icon\('refresh'\)\}/);
    expect(state).toMatch(/<Button className="rw-target" component=\{RouterLink\}/);
    expect(code).toMatch(/<Button className="rw-target" icon=\{icon\('copy'\)\}/);
    expect(code).toMatch(/<Button ghost className="rw-target-icon"/);
});

test('the stylesheet uses only the tokens: no literal colour, no Plesk variable, no fallback of its own', () => {
    expect(STYLE_ID).toBe('rw-styles');
    const root = css.slice(css.indexOf(':root {'), css.indexOf('}') + 1);
    const rules = css.replace(root, '');
    expect(root).toContain(rootDeclarations());
    expect(rules).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(rules).not.toContain('--pul-');
    expect(rules).not.toMatch(/rgba?\(|hsla?\(/);
    // var() never carries a fallback outside the root block.
    expect(rules).not.toMatch(/var\([^)]*,/);
    // Every property that is used is defined.
    const defined = new Set(Array.from(root.matchAll(/(--rw-[a-z0-9-]+):/g), match => match[1]));
    const used = new Set(Array.from(rules.matchAll(/var\((--rw-[a-z0-9-]+)\)/g), match => match[1]));
    expect(Array.from(used).filter(name => !defined.has(name))).toEqual([]);
    expect(used.size).toBeGreaterThan(8);
});

test('the stylesheet mirrors: logical properties only, distances from the scale, no shadows, no fading', () => {
    const declarations = Array.from(css.matchAll(/^\s+([a-z-]+):\s*([^;]+);$/gm), match => ({ property: match[1], value: match[2] }));
    expect(declarations.length).toBeGreaterThan(100);
    const physical = declarations.filter(item => /(^|-)(left|right)(-|$)/.test(item.property) || /^(left|right)$/.test(item.value.trim()));
    expect(physical).toEqual([]);
    expect(declarations.filter(item => /^(box-shadow|text-shadow|opacity|text-transform)$/.test(item.property))).toEqual([]);
    // margin, padding and gap: the space scale, zero, or a value that is not a length.
    const spacing = declarations.filter(item => /^(margin|padding|gap|row-gap|column-gap)(-|$)/.test(item.property));
    expect(spacing.length).toBeGreaterThan(20);
    spacing.forEach(item => {
        expect([item.property, item.value, /^(0|var\(--rw-space-[1-6]\))( (0|var\(--rw-space-[1-6]\)))*$/.test(item.value)]).toEqual([item.property, item.value, true]);
    });
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    // Classes are Runway's own.
    const classes = Array.from(css.matchAll(/\.([a-zA-Z][\w-]*)/g), match => match[1]).filter(name => !/^\d/.test(name));
    expect(classes.filter(name => !name.startsWith('rw-'))).toEqual([]);
});

test('the page is the containing block of its visually hidden texts: they cannot make the panel\'s document scroll', () => {
    // Plesk scrolls the page inside .pul-layout__content, which is not positioned: an absolutely
    // positioned text without a positioned ancestor inside it escapes the clipping and makes the
    // whole document taller (seen with the summaries of the charts in the console's Overview tab).
    expect(ruleOf('.rw-visually-hidden')).toMatch(/position:\s*absolute;/);
    expect(ruleOf('.rw-page')).toMatch(/(^|\s)position:\s*relative;/);
});
