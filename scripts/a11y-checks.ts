// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * The measurements behind bun run test:a11y (scripts/a11y-contrast.ts, scripts/a11y-keyboard.ts;
 * docs/UI-REDESIGN.md sections 9.1 and 11.1), taken over from the accessibility audit. They run in
 * the page: every function that the scripts hand to page.evaluate() is self-contained.
 *
 * Plesk's dark theme is not a set of colours but a filter over the whole page (html[data-theme=
 * "dark"]: invert(.9) hue-rotate(180deg)) over a canvas of rgb(25, 25, 25), and a drawer or a part
 * of the page may carry an opacity or a filter of its own. The colour a reader sees is therefore
 * computed the way the browser paints it: every ancestor is a group of its own background and what
 * lies in it, its opacity and filter apply to that group, and the result lies over the canvas.
 */

/** An sRGB colour with alpha (0-255 channels, alpha 0-1). */
export type Rgba = { r: number; g: number; b: number; a: number };

/**
 * The colour helpers, as one self-contained function: the scripts pass its source into the page
 * (contrastKit.toString()), the frontend tests call it directly.
 */
export function contrastKit() {
    type C = { r: number; g: number; b: number; a: number };
    const clamp = (value: number) => Math.max(0, Math.min(255, value));
    const parse = (text: string): C | null => {
        let match = /^rgba?\(([^)]+)\)/.exec(text || '');
        if (match) {
            const parts = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
            return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
        }
        match = /^color\(srgb ([^)]+)\)/.exec(text || '');
        if (match) {
            const parts = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
            return { r: parts[0] * 255, g: parts[1] * 255, b: parts[2] * 255, a: parts.length > 3 ? parts[3] : 1 };
        }
        return null;
    };
    /** Straight-alpha "source over". */
    const over = (top: C, bottom: C): C => {
        const a = top.a + bottom.a * (1 - top.a);
        if (a <= 0) {
            return { r: 0, g: 0, b: 0, a: 0 };
        }
        return {
            r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / a,
            g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / a,
            b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / a,
            a,
        };
    };
    const matrix = (m: number[], c: C): C => ({
        r: clamp(m[0] * c.r + m[1] * c.g + m[2] * c.b),
        g: clamp(m[3] * c.r + m[4] * c.g + m[5] * c.b),
        b: clamp(m[6] * c.r + m[7] * c.g + m[8] * c.b),
        a: c.a,
    });
    /** A CSS filter list applied to a colour (the functions Plesk's themes use; others are listed in `unknown`). */
    const applyFilter = (colour: C, filter: string, unknown: string[] = []): C => {
        let out = { ...colour };
        const amount = (arg: string) => (arg === '' ? 1 : (arg.endsWith('%') ? parseFloat(arg) / 100 : parseFloat(arg)));
        const re = /([a-z-]+)\(([^)]*)\)/g;
        let match;
        while ((match = re.exec(filter || ''))) {
            const name = match[1];
            const arg = match[2].trim();
            if (name === 'invert') {
                const k = amount(arg);
                out = { r: clamp(out.r * (1 - 2 * k) + 255 * k), g: clamp(out.g * (1 - 2 * k) + 255 * k), b: clamp(out.b * (1 - 2 * k) + 255 * k), a: out.a };
            } else if (name === 'hue-rotate') {
                const deg = arg.endsWith('rad') ? parseFloat(arg) * 180 / Math.PI : (arg.endsWith('turn') ? parseFloat(arg) * 360 : parseFloat(arg) || 0);
                const cos = Math.cos(deg * Math.PI / 180);
                const sin = Math.sin(deg * Math.PI / 180);
                out = matrix([
                    0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
                    0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.140, 0.072 - cos * 0.072 - sin * 0.283,
                    0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
                ], out);
            } else if (name === 'brightness') {
                const k = amount(arg);
                out = { r: clamp(out.r * k), g: clamp(out.g * k), b: clamp(out.b * k), a: out.a };
            } else if (name === 'contrast') {
                const k = amount(arg);
                out = { r: clamp((out.r - 127.5) * k + 127.5), g: clamp((out.g - 127.5) * k + 127.5), b: clamp((out.b - 127.5) * k + 127.5), a: out.a };
            } else if (name === 'saturate') {
                const s = amount(arg);
                out = matrix([0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s], out);
            } else if (name === 'grayscale') {
                const s = 1 - amount(arg);
                out = matrix([0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s, 0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s, 0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s], out);
            } else if (name !== 'drop-shadow' && name !== 'blur' && name !== 'opacity') {
                unknown.push(name);
            }
        }
        return out;
    };
    const luminance = (c: C) => {
        const channel = (value: number) => {
            const v = value / 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
    };
    const ratio = (a: C, b: C) => {
        const high = Math.max(luminance(a), luminance(b));
        const low = Math.min(luminance(a), luminance(b));
        return (high + 0.05) / (low + 0.05);
    };
    const hex = (c: C) => '#' + [c.r, c.g, c.b].map(value => Math.round(clamp(value)).toString(16).padStart(2, '0')).join('');
    return { parse, over, applyFilter, luminance, ratio, hex };
}

/**
 * Runway's marks that carry meaning and need 3:1 (WCAG 1.4.11): the done and error marks of the wizard's steps, the
 * done mark of the checklist, the marks of a section with errors or changes, the warning of pending changes, the
 * lines of a chart, its limit and the marks of its legend. Plesk's dark theme greys every library icon without an
 * intent; a mark that lost its colour that way fails here.
 */
export const MARKS = [
    '.rw-stepper__mark--done .rw-mark-icon', '.rw-stepper__mark--error .rw-mark-icon', '.rw-checklist__mark--done', '.rw-section-nav__mark .rw-mark-icon',
    '.rw-pending__icon', '.rw-chart__line', '.rw-chart__limit', '.rw-chart__mark line',
];

export type ContrastRow = {
    kind: 'text' | 'graphic';
    owner: 'runway' | 'library';
    text: string;
    where: string;
    fg: string;
    bg: string;
    ratio: number;
    need: number;
    size: number;
    weight: number;
    disabled: boolean;
    skipped: string;
};

/**
 * In the page: the contrast of every visible text of Runway (its page and its drawers and dialogs)
 * and of Runway's own marks that carry meaning (`marks`, MARKS: the icons of a state, the lines of
 * its charts) and of its focus colour, as the reader sees them. `owner` says whose colour a text
 * has: the element where the colour changes sets it, and its class decides (an rw- class: Runway's;
 * a pul- class: the library's). Decorative marks (`--rw-text-decor`) are not measured. Skipped (with the reason):
 * text that is hidden for the eye, over a gradient, or of a disabled control (WCAG 1.4.3 exempts it).
 */
export function collectContrast(kitFactory: typeof contrastKit, marks: string[]) {
    const kit = kitFactory();
    type C = Rgba;
    const unknown: string[] = [];
    const rootStyle = getComputedStyle(document.documentElement);
    const white = { r: 255, g: 255, b: 255, a: 1 };
    const filtered = rootStyle.filter && rootStyle.filter !== 'none';
    const rootBackground = kit.parse(rootStyle.backgroundColor);
    // The canvas behind a filtered root is the root's own background (Plesk's dark theme: rgb(25, 25, 25)).
    const canvas = filtered && rootBackground && rootBackground.a === 1 ? rootBackground : white;
    /** The colour of a point of `element` (with `paint` on top of it, when given) as it reaches the screen. */
    const render = (element: Element, paint: C | null) => {
        const chain: Element[] = [];
        let node: Element | null = element;
        while (node) {
            chain.unshift(node);
            node = node.parentElement;
        }
        let gradient = false;
        const group = (index: number): C => {
            const style = getComputedStyle(chain[index]);
            const own = kit.parse(style.backgroundColor) || { r: 0, g: 0, b: 0, a: 0 };
            if (style.backgroundImage && style.backgroundImage !== 'none' && /gradient|url\(/.test(style.backgroundImage)) {
                gradient = true;
            }
            let result: C = own;
            if (index < chain.length - 1) {
                result = kit.over(group(index + 1), own);
            } else if (paint) {
                result = kit.over(paint, own);
            }
            const opacity = parseFloat(style.opacity || '1');
            if (opacity < 1) {
                result = { ...result, a: result.a * opacity };
            }
            if (style.filter && style.filter !== 'none') {
                const after = kit.applyFilter(result, style.filter, unknown);
                result = { ...after, a: result.a };
            }
            return result;
        };
        const colour = group(0);
        return { colour: kit.over(colour, canvas), gradient };
    };
    /**
     * Whose colour a text has: the element where the colour changes (the nearest one whose parent has another
     * colour) sets it, and its class, or the nearest class above it, decides.
     */
    const owner = (element: Element, property = 'color'): 'runway' | 'library' => {
        let node: Element | null = element;
        while (node && node.parentElement && (getComputedStyle(node) as unknown as Record<string, string>)[property] === (getComputedStyle(node.parentElement) as unknown as Record<string, string>)[property]) {
            node = node.parentElement;
        }
        // A library component keeps the library's colours (an rw- class on it sets its size or place: rw-target).
        while (node) {
            const name = typeof node.className === 'string' ? node.className : (node.getAttribute('class') || '');
            if (/(^|\s)pul-/.test(name)) {
                return 'library';
            }
            if (/(^|\s)rw-/.test(name)) {
                return 'runway';
            }
            node = node.parentElement;
        }
        return 'runway';
    };
    const describe = (element: Element) => {
        const parts: string[] = [];
        let node: Element | null = element;
        for (let depth = 0; node && depth < 4; depth++) {
            const name = typeof node.className === 'string' ? node.className : (node.getAttribute('class') || '');
            parts.unshift(node.tagName.toLowerCase() + (name ? '.' + name.trim().split(/\s+/).slice(0, 2).join('.') : ''));
            node = node.parentElement;
        }
        return parts.join(' > ');
    };
    const hidden = (element: Element) => Boolean(element.closest('.rw-visually-hidden, [aria-hidden="true"].pul-tabs__fake-list-wrapper, .pul-tabs__tab-list--fake'));
    const roots = Array.from(document.querySelectorAll('#runway, .rw-overlay, [data-rw-drawer], .pul-dialog, [role="dialog"]'))
        .filter((node, index, all) => !all.some((other, at) => at !== index && other.contains(node) && other !== node));
    const rows: ContrastRow[] = [];
    const seen = new Set<Element>();
    const push = (row: ContrastRow) => rows.push(row);
    roots.forEach(root => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let text: Node | null;
        while ((text = walker.nextNode())) {
            const value = (text.nodeValue || '').trim();
            const element = text.parentElement;
            if (!value || !element || seen.has(element) || ['SCRIPT', 'STYLE', 'OPTION', 'NOSCRIPT', 'TITLE'].includes(element.tagName)) {
                continue;
            }
            const style = getComputedStyle(element);
            if (style.visibility === 'hidden' || style.display === 'none' || parseFloat(style.fontSize) === 0) {
                continue;
            }
            const range = document.createRange();
            range.selectNodeContents(text);
            const box = range.getBoundingClientRect();
            if (box.width < 2 || box.height < 2 || hidden(element)) {
                continue;
            }
            seen.add(element);
            const svg = element instanceof SVGElement;
            const paint = kit.parse(svg ? style.fill : style.color);
            if (!paint) {
                continue;
            }
            const front = render(element, paint);
            const back = render(element, null);
            const size = parseFloat(style.fontSize);
            const weight = parseInt(style.fontWeight, 10) || 400;
            const large = size >= 24 || (size >= 18.66 && weight >= 700);
            const disabled = Boolean(element.closest('[disabled], [aria-disabled="true"], .pul-button--disabled, .pul-item--disabled'));
            push({
                kind: 'text', owner: owner(element), text: value.slice(0, 60), where: describe(element),
                fg: kit.hex(front.colour), bg: kit.hex(back.colour), ratio: Math.round(kit.ratio(front.colour, back.colour) * 100) / 100,
                need: large ? 3 : 4.5, size, weight, disabled, skipped: back.gradient ? 'gradient' : (disabled ? 'disabled' : ''),
            });
        }
        // Runway's own graphics that carry meaning (MARKS): the marks of a state, the lines of a chart.
        root.querySelectorAll(marks.join(', ')).forEach(node => {
            const element = node as Element;
            const box = element.getBoundingClientRect();
            if (box.width < 1 || box.height < 1 || hidden(element)) {
                return;
            }
            const style = getComputedStyle(element);
            const icon = element.classList.contains('pul-icon');
            const paint = kit.parse(icon ? style.color : (style.stroke && style.stroke !== 'none' ? style.stroke : style.color));
            if (!paint) {
                return;
            }
            const front = render(element, paint);
            const back = render(element.parentElement || element, null);
            push({
                kind: 'graphic', owner: 'runway', text: icon ? (element.getAttribute('class') || '').replace(/\s+/g, '.').slice(0, 60) : element.tagName.toLowerCase(),
                where: describe(element), fg: kit.hex(front.colour), bg: kit.hex(back.colour),
                ratio: Math.round(kit.ratio(front.colour, back.colour) * 100) / 100, need: 3, size: 0, weight: 0,
                disabled: Boolean(element.closest('[disabled], [aria-disabled="true"]')), skipped: back.gradient ? 'gradient' : '',
            });
        });
    });
    // The focus colour of Runway's own elements, on the surface of a card.
    const probe = document.querySelector('.rw-card, .rw-task-card, .rw-chart, .rw-stat') || document.querySelector('#runway');
    if (probe) {
        const focus = kit.parse(getComputedStyle(document.documentElement).getPropertyValue('--rw-focus').trim().replace(/^#([0-9a-f]{6})$/i, (_m, h) => 'rgb(' + [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(', ') + ')'));
        const resolved = focus || kit.parse(getComputedStyle(probe).outlineColor);
        if (resolved) {
            const front = render(probe, resolved);
            const back = render(probe, null);
            push({
                kind: 'graphic', owner: 'runway', text: '--rw-focus', where: describe(probe), fg: kit.hex(front.colour), bg: kit.hex(back.colour),
                ratio: Math.round(kit.ratio(front.colour, back.colour) * 100) / 100, need: 3, size: 0, weight: 0, disabled: false, skipped: '',
            });
        }
    }
    return { theme: document.documentElement.getAttribute('data-theme') || '', unknown: Array.from(new Set(unknown)), rows };
}

/** The rows that fail: below their threshold, not skipped, Runway's own (`library`: also the library's). */
export const contrastFailures = (rows: ContrastRow[], library = false): ContrastRow[] => rows
    .filter(row => !row.skipped && (library || row.owner === 'runway') && row.ratio + 0.005 < row.need);

/**
 * In the page: what the reader sees of the focused element. The indicator is an outline, a box
 * shadow on the element or on its ::before or ::after (the library's tabs draw their ring there),
 * or a change of its border; `covered` names what lies over its centre (a sticky bar), if anything.
 */
export function focusSnapshot() {
    const element = document.activeElement as HTMLElement | null;
    if (!element || element === document.body || element === document.documentElement) {
        return null;
    }
    const style = getComputedStyle(element);
    const after = getComputedStyle(element, '::after');
    const before = getComputedStyle(element, '::before');
    const box = element.getBoundingClientRect();
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 ? style.outlineWidth + ' ' + style.outlineStyle + ' ' + style.outlineColor : '';
    // A library control draws its ring on the box around its input (a select, an input with an icon, a checkbox).
    const wrapper = element.closest('.pul-select-control, .pul-input, .pul-textarea, .pul-checkbox, .pul-radio, .pul-switch, .pul-combobox') as HTMLElement | null;
    const around = wrapper && wrapper !== element ? getComputedStyle(wrapper) : null;
    const shadow = [style.boxShadow, after.boxShadow, before.boxShadow, around ? around.boxShadow : '', around && around.outlineStyle !== 'none' ? around.outlineWidth + ' ' + around.outlineStyle : '']
        .find(value => value && value !== 'none' && !/^0px/.test(value)) || '';
    // Obscured (WCAG 2.4.11): what lies over the element's centre belongs to a sticky or fixed bar that does not hold it.
    let covered = '';
    const x = Math.min(window.innerWidth - 1, Math.max(0, box.left + box.width / 2));
    const y = Math.min(window.innerHeight - 1, Math.max(0, box.top + box.height / 2));
    if (box.bottom > 0 && box.top < window.innerHeight) {
        const top = document.elementFromPoint(x, y);
        for (let node: Element | null = top; node && !node.contains(element); node = node.parentElement) {
            const position = getComputedStyle(node).position;
            if (position === 'sticky' || position === 'fixed') {
                const name = typeof node.className === 'string' ? node.className : '';
                covered = node.tagName.toLowerCase() + (name ? '.' + name.split(/\s+/).slice(0, 2).join('.') : '');
                break;
            }
        }
    }
    const name = (element.getAttribute('aria-label') || element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50);
    return {
        tag: element.tagName.toLowerCase(), role: element.getAttribute('role') || '', className: (typeof element.className === 'string' ? element.className : '').slice(0, 80),
        action: element.getAttribute('data-rw-action') || '', name, inRunway: Boolean(element.closest('#runway, .rw-overlay, [data-rw-drawer], [role="dialog"]')),
        outline, outlineColor: style.outlineColor, outlineWidth: style.outlineStyle === 'none' ? 0 : (parseFloat(style.outlineWidth) || 0), shadow, focusVisible: element.matches(':focus-visible'),
        top: Math.round(box.top), bottom: Math.round(box.bottom), visible: box.bottom > 0 && box.top < window.innerHeight && box.width > 0, covered,
    };
}
