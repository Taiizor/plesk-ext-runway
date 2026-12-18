// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * k('Some.key') returns its argument. It marks a locale key that lives in data (a registry, an
 * id-to-key map) instead of in a Translate element or a translate() call, so that
 * tests/check_locales.py can find it: a key that exists only in a registry would otherwise ship
 * as "[Card.health.title]" with a green build (docs/UI-REDESIGN.md sections 9.5 and 11.4).
 * Always call it with one string literal, never with a variable or a template string.
 */
export const k = key => key;
