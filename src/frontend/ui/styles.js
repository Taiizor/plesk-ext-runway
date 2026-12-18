// Copyright 2026 Taiizor. Licensed under the MIT License.

import { rootDeclarations } from './tokens';

/**
 * Every rw- class of Runway as one string, injected once as <style id="rw-styles"> (the SDK's
 * webpack configuration has no CSS loader). Rules of docs/UI-REDESIGN.md sections 9.1, 9.2 and
 * 11.2: colours only through the --rw-* properties of ui/tokens.js; distances only from the space
 * scale (--rw-space-1 to --rw-space-6: 4, 8, 12, 16, 24, 32 px), no negative margins; logical
 * properties only (inline/block, start/end), never physical left or right (lint checks this
 * file); no shadows; one focus ring for custom elements. Texts that also stand on the coloured
 * background of a notice (the summary of the technical details, rw-small) use --rw-text: the link
 * colour and secondary text are measured for the surface only. The same for the one link the
 * library puts there, the "Show more" of a long message that Cuttable cuts: it is the only "a"
 * inside rw-details__body, primary text and underlined. Below 768 px a button with the
 * class rw-target is a touch target of 44 px, an icon button with rw-target-icon one of 32 px.
 */
export const STYLE_ID = 'rw-styles';

export const css = `
:root {
    ${rootDeclarations()}
    --rw-logs-height: calc(100vh - 500px);
}
.rw-visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}
.rw-page {
    /* The containing block of the page's absolutely positioned parts (the visually hidden texts):
       the panel scrolls the page in a content area that is not positioned, and without one here
       they escape its clipping and make the whole document taller (a second scrollbar and an empty
       area below the footer). */
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-page__body {
    min-inline-size: 0;
}
.rw-page__body:focus {
    outline: none;
}
.rw-stack {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-stack--tight {
    gap: var(--rw-space-1);
}
.rw-stack--loose {
    gap: var(--rw-space-5);
}
.rw-cluster {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
    gap: var(--rw-space-4);
}
.rw-card {
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    padding: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-secondary,
.rw-small {
    font-size: 12px;
    line-height: 16px;
}
.rw-secondary {
    color: var(--rw-text-secondary);
}
.rw-small {
    color: var(--rw-text);
}
.rw-secondary:lang(ar),
.rw-secondary:lang(he),
.rw-secondary:lang(th),
.rw-secondary:lang(ja),
.rw-secondary:lang(ko),
.rw-secondary:lang(zh),
.rw-small:lang(ar),
.rw-small:lang(he),
.rw-small:lang(th),
.rw-small:lang(ja),
.rw-small:lang(ko),
.rw-small:lang(zh) {
    font-size: 13px;
    line-height: 1.6;
}
.rw-focusable:focus-visible,
.rw-details > summary:focus-visible,
.rw-home-name__link:focus-visible,
.rw-home-attention__name:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-code {
    font-family: var(--rw-font-code);
    font-size: 13px;
    color: var(--rw-text);
    overflow-wrap: anywhere;
    unicode-bidi: isolate;
}
.rw-code--block {
    display: block;
    margin: 0;
    padding: var(--rw-space-2) var(--rw-space-3);
    background: var(--rw-surface-subtle);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    white-space: pre-wrap;
    text-align: start;
}
.rw-code-copy {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-1);
    max-inline-size: 100%;
    min-inline-size: 0;
}
.rw-code-copy--block {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--rw-space-2);
}
.rw-code-copy__bar {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
}
.rw-details__body {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--rw-space-2);
}
.rw-details__body > :first-child {
    align-self: stretch;
}
.rw-time,
.rw-quantity {
    font-variant-numeric: tabular-nums;
}
.rw-quantity {
    white-space: nowrap;
}
/* The panel's stylesheet keeps a time on one line: an absolute date in a narrow column wraps. */
.rw-time {
    white-space: normal;
}
.rw-time__zone {
    margin-inline-start: var(--rw-space-1);
}
.rw-unknown {
    color: var(--rw-text-secondary);
}
.rw-notice {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-notice__title {
    font-weight: 600;
}
.rw-notice__text {
    overflow-wrap: anywhere;
}
.rw-details > summary {
    inline-size: fit-content;
    padding-block: var(--rw-space-1);
    color: var(--rw-text);
    cursor: pointer;
}
.rw-details__body a,
.rw-details__body a:hover {
    display: inline-block;
    padding-block: var(--rw-space-1);
    color: var(--rw-text);
    text-decoration: underline;
}
.rw-details[open] > summary {
    margin-block-end: var(--rw-space-2);
}
.rw-state {
    min-inline-size: 0;
}
.rw-state__skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
}
.rw-skeleton-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-3);
}
.rw-skeleton-rows {
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    background: var(--rw-surface);
}
.rw-skeleton-row {
    display: flex;
    align-items: center;
    gap: var(--rw-space-4);
    padding: var(--rw-space-3) var(--rw-space-4);
}
.rw-skeleton-row + .rw-skeleton-row {
    border-block-start: 1px solid var(--rw-border-card);
}
.rw-skeleton-row > * {
    flex: 1 1 0;
    min-inline-size: 0;
}
.rw-skeleton-card {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-block-size: 96px;
}
.rw-skeleton-field {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    max-inline-size: 480px;
}
.rw-empty {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-3);
    color: var(--rw-text-secondary);
}
.rw-kv-columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
    column-gap: var(--rw-space-5);
    row-gap: var(--rw-space-2);
}
.rw-reason {
    color: var(--rw-text-secondary);
    overflow-wrap: anywhere;
}
.rw-confirm {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
}
.rw-confirm__target {
    font-weight: 600;
    overflow-wrap: anywhere;
}
.rw-confirm__list {
    margin: 0;
    padding-inline-start: var(--rw-space-4);
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
}
.rw-toast {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-menu-item--danger {
    color: var(--rw-danger);
}
.rw-menu-item--blocked .rw-menu-item__label {
    color: var(--rw-text-secondary);
}
.rw-menu-item__reason {
    display: block;
    white-space: normal;
}
.rw-field-help {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
}
/* Paragraphs of a field's description popover (the library's "Show description"). */
.rw-field-help--paragraphs {
    gap: var(--rw-space-2);
}
.rw-code-field input,
.rw-code-field textarea {
    font-family: var(--rw-font-code);
}
.rw-choices,
.rw-events,
.rw-events__group {
    margin: 0;
    padding: 0;
    border: 0;
    min-inline-size: 0;
}
.rw-choices__legend,
.rw-events__legend,
.rw-events__group-title {
    padding: 0;
    margin-block-end: var(--rw-space-2);
    font-size: 14px;
    line-height: 20px;
    font-weight: 600;
    color: var(--rw-text);
}
.rw-choices__text {
    margin-block-end: var(--rw-space-2);
    overflow-wrap: anywhere;
}
.rw-choices__error {
    color: var(--rw-danger);
}
.rw-choices__message {
    display: block;
}
.rw-choices__grid,
.rw-events__groups {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
    align-items: start;
    gap: var(--rw-space-3);
}
.rw-choice {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-choice__card {
    display: flex;
    align-items: flex-start;
    align-self: stretch;
    gap: var(--rw-space-2);
    padding: var(--rw-space-3);
    border: 1px solid var(--rw-border-control);
    border-radius: var(--rw-radius);
    background: var(--rw-surface);
    color: var(--rw-text);
    cursor: pointer;
    min-inline-size: 0;
}
.rw-choice--checked .rw-choice__card {
    border-color: var(--rw-link);
    outline: 1px solid var(--rw-link);
    outline-offset: -2px;
}
.rw-choice--unavailable .rw-choice__card {
    border-style: dashed;
    background: var(--rw-surface-subtle);
    cursor: default;
}
/* The lines of a reason (the status, "Ask your administrator", the helper's advice) stand one below the other. */
.rw-choice__reason .rw-choice__line {
    display: block;
}
.rw-choice__card:has(.rw-choice__input:focus-visible) {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-choice__input {
    flex: none;
    margin: var(--rw-space-1) 0 0;
    accent-color: var(--rw-link);
}
.rw-choice__body {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
    overflow-wrap: anywhere;
}
.rw-choice__title {
    font-weight: 600;
}
.rw-choice__lines {
    display: flex;
    flex-direction: column;
    color: var(--rw-text-secondary);
}
.rw-choice--unavailable .rw-choice__lines,
.rw-choice__reason {
    color: var(--rw-text);
}
.rw-switch-row {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--rw-space-1);
    margin-block-end: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-switch-row .rw-switch-row__switch {
    display: inline-flex;
    flex-direction: row-reverse;
    justify-content: flex-end;
    align-items: flex-start;
    gap: var(--rw-space-2);
    block-size: auto;
    max-inline-size: 100%;
}
.rw-switch-row .rw-switch-row__switch > span:first-child {
    margin-inline: 0;
}
.rw-switch-row__title {
    font-weight: 600;
    white-space: normal;
    overflow-wrap: anywhere;
}
.rw-switch-row__text {
    overflow-wrap: anywhere;
}
.rw-switch-row__fields {
    align-self: stretch;
    margin-block-start: var(--rw-space-2);
    padding-inline-start: var(--rw-space-4);
    border-inline-start: 2px solid var(--rw-border-card);
    min-inline-size: 0;
}
.rw-events__shortcuts {
    margin-block-end: var(--rw-space-3);
}
.rw-events__group {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--rw-space-2);
}
.rw-webhook,
.rw-webhook__fields {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
}
.rw-webhook__test {
    margin-block-end: var(--rw-space-4);
}
.rw-log {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-log .rw-log__output {
    margin: 0;
    max-inline-size: 100%;
    text-align: start;
}
.rw-log--sm .rw-log__output {
    min-block-size: 4em;
    max-block-size: 12em;
}
.rw-log--md .rw-log__output {
    min-block-size: 8em;
    max-block-size: 25em;
}
.rw-log--lg .rw-log__output {
    min-block-size: 16em;
    max-block-size: 70vh;
}
.rw-log--nowrap .rw-log__output {
    white-space: pre;
    overflow-wrap: normal;
    overflow-x: auto;
}
.rw-progress {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-progress__steps {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-progress__result {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--rw-space-2);
    margin: 0;
    min-inline-size: 0;
}
.rw-progress__result > .rw-code--block {
    align-self: stretch;
}
.rw-card-grid {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-card-grid__head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-card-grid__head .rw-card-grid__title {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-card-grid__list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
    gap: var(--rw-space-4);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-card-grid__item {
    display: flex;
    min-inline-size: 0;
}
.rw-task-card {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    gap: var(--rw-space-3);
    min-inline-size: 0;
    padding: var(--rw-space-4);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    color: var(--rw-text);
}
.rw-task-card--danger {
    border-inline-start: 4px solid var(--rw-danger);
}
.rw-task-card__body {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-task-card .rw-task-card__title {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-task-card__lines {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    color: var(--rw-text-secondary);
    overflow-wrap: anywhere;
}
.rw-task-card__locked {
    display: flex;
    align-items: baseline;
    gap: var(--rw-space-2);
    overflow-wrap: anywhere;
}
.rw-task-card__content {
    min-inline-size: 0;
}
.rw-task-card__footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
    padding-block-start: var(--rw-space-3);
    border-block-start: 1px solid var(--rw-border-card);
}
.rw-task-card__skeleton {
    display: inline-flex;
    align-items: center;
    min-block-size: 20px;
}
.rw-skeleton-bar-plain {
    display: inline-block;
    inline-size: 96px;
    block-size: 16px;
    border-radius: var(--rw-radius);
    background: var(--rw-surface-subtle);
}
/* The drawer's box (its dialog) never grows wider than the window (WCAG 1.4.10): its lines wrap instead. */
.rw-card-drawer > [role="dialog"],
.rw-task-drawer > [role="dialog"],
.rw-tc-drawer > [role="dialog"] {
    max-inline-size: 100%;
    min-inline-size: 0;
}
.rw-card-drawer__form {
    display: flex;
    flex-direction: column;
    min-block-size: 100%;
}
.rw-card-drawer__content {
    display: flex;
    flex-direction: column;
    flex: 1 0 auto;
    gap: var(--rw-space-4);
    min-inline-size: 0;
    padding-block-end: var(--rw-space-4);
}
.rw-card-drawer__reason {
    overflow-wrap: anywhere;
}
.rw-card-drawer__effect {
    position: sticky;
    inset-block-end: 0;
    z-index: 1;
    padding-block: var(--rw-space-3);
    background: var(--rw-surface);
    border-block-start: 1px solid var(--rw-border-card);
}
/* Plesk's dark theme lays drawers and dialogs on a grey (rgb 236 before its filter) where the secondary text colour
   reaches only 4.2:1 (the contrast gate of bun run test:a11y): Runway's secondary texts there are primary text, as
   inside a notice (section 9.1 of the redesign). */
[data-theme="dark"] .rw-overlay,
[data-theme="dark"] .rw-confirm {
    --rw-text-secondary: var(--rw-text);
}
.rw-card-drawer__effect:empty {
    display: none;
}
.rw-card-drawer__footer .rw-reason {
    display: inline-block;
    margin-inline-end: var(--rw-space-2);
}
.rw-also {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-also__title {
    font-weight: 600;
}
.rw-also__list {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-also__item {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    padding-inline-start: var(--rw-space-3);
    border-inline-start: 2px solid var(--rw-border-card);
    min-inline-size: 0;
}
.rw-also__change {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-also__from {
    color: var(--rw-text-secondary);
}
.rw-also__to {
    text-decoration: none;
}
.rw-effect {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-effect__line {
    overflow-wrap: anywhere;
}
.rw-effect__note {
    padding-inline-start: var(--rw-space-5);
    overflow-wrap: anywhere;
}
.rw-card-drawer--flat .rw-card-drawer__effect {
    position: static;
}
.rw-also__empty {
    font-style: italic;
    text-decoration: none;
    color: var(--rw-text-secondary);
}
.rw-field {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-field__label {
    font-weight: 600;
    overflow-wrap: anywhere;
}
.rw-field > .rw-code {
    align-self: flex-start;
}
.rw-chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--rw-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-chip {
    padding: 0 var(--rw-space-2);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    background: var(--rw-surface-subtle);
    font-family: var(--rw-font-code);
    font-size: 12px;
    line-height: 20px;
    color: var(--rw-text);
    overflow-wrap: anywhere;
    unicode-bidi: isolate;
}
.rw-found,
.rw-reach {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    padding: var(--rw-space-3);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    min-inline-size: 0;
}
.rw-found p,
.rw-commands__note {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-ops-section {
    min-inline-size: 0;
}
.rw-ops-section__title {
    margin: 0;
    font-size: 14px;
    line-height: 20px;
    font-weight: 600;
    color: var(--rw-text);
}
.rw-ops-section__title:focus {
    outline: none;
}
.rw-ops-section__title:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-ops-list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
    min-inline-size: 0;
}
.rw-ops-row {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    padding-block: var(--rw-space-2);
    border-block-start: 1px solid var(--rw-border-card);
    min-inline-size: 0;
}
.rw-ops-row:first-child {
    border-block-start: 0;
    padding-block-start: 0;
}
.rw-ops-row--compact {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--rw-space-1) var(--rw-space-3);
}
.rw-ops-row__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-1) var(--rw-space-3);
    min-inline-size: 0;
}
.rw-ops-row__title {
    font-weight: 600;
    min-inline-size: 0;
    overflow-wrap: anywhere;
}
.rw-ops-row__facts {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--rw-space-1) var(--rw-space-3);
    min-inline-size: 0;
    color: var(--rw-text-secondary);
}
.rw-ops-row__title .rw-ops-row__facts {
    color: var(--rw-text);
}
.rw-ops-row__detail {
    padding-block-start: var(--rw-space-1);
}
.rw-found__title,
.rw-reach__title {
    font-weight: 600;
}
.rw-found__files {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-found__label {
    color: var(--rw-text-secondary);
}
.rw-reach__list {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    margin: 0;
}
.rw-reach__row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--rw-space-1) var(--rw-space-3);
    min-inline-size: 0;
}
.rw-reach__label {
    flex: 0 1 9em;
    min-inline-size: 0;
    color: var(--rw-text-secondary);
    overflow-wrap: anywhere;
}
.rw-reach__value {
    flex: 1 1 12em;
    min-inline-size: 0;
    margin: 0;
}
.rw-commands__undo {
    padding-block: var(--rw-space-1);
}
.rw-kv {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-kv__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2);
}
.rw-kv__table {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-kv__head,
.rw-kv__row {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) auto;
    align-items: center;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-kv__head {
    font-weight: 600;
}
.rw-kv__head > :last-child {
    grid-column: 2 / 4;
}
.rw-kv__rows {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-kv__name input,
.rw-kv__value input,
.rw-kv__raw {
    font-family: var(--rw-font-code);
}
.rw-kv__actions {
    display: inline-flex;
    gap: var(--rw-space-1);
}
.rw-kv__raw {
    inline-size: 100%;
    min-block-size: 160px;
}
.rw-kv__empty,
.rw-kv__note {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-kv__errors {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
}
.rw-kv__error {
    margin: 0;
    color: var(--rw-danger);
    overflow-wrap: anywhere;
}
.rw-task-card__queued {
    margin-block-start: var(--rw-space-1);
}
@media (max-width: 559px) {
    .rw-kv__head {
        display: none;
    }
    .rw-kv__row {
        grid-template-columns: minmax(0, 1fr) auto;
        padding-block-end: var(--rw-space-2);
        border-block-end: 1px solid var(--rw-border-card);
    }
    .rw-kv__value {
        grid-column: 1;
        grid-row: 2;
    }
    .rw-kv__actions {
        grid-column: 2;
        grid-row: 1 / 3;
        flex-direction: column;
    }
}
.rw-nav {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--rw-space-2) var(--rw-space-4);
    min-inline-size: 0;
}
.rw-nav__list {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    column-gap: var(--rw-space-5);
    margin: 0;
    padding: 0;
    list-style: none;
    border-block-end: 2px solid var(--rw-border-card);
    min-inline-size: 0;
}
.rw-nav__item {
    display: flex;
    margin: 0;
    padding: 0;
}
.rw-nav .rw-nav__link,
.rw-nav .rw-nav__link:hover,
.rw-nav .rw-nav__link:focus,
.rw-nav .rw-nav__link:visited {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-block-size: 32px;
    padding-block: var(--rw-space-1);
    color: var(--rw-text);
    font-size: 14px;
    font-weight: 600;
    line-height: 16px;
    text-decoration: none;
    white-space: nowrap;
}
.rw-nav__link::after {
    content: "";
    position: absolute;
    inset-inline: 0;
    inset-block-end: -2px;
    block-size: 2px;
    background: transparent;
}
.rw-nav__link:hover::after {
    background: var(--rw-link);
}
.rw-nav .rw-nav__link[aria-current="page"]::after {
    background: var(--rw-text);
}
.rw-nav__link:focus-visible,
.rw-nav__job:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-nav__menu {
    display: none;
}
.rw-nav__end {
    display: flex;
    flex: 0 1 auto;
    align-items: center;
    justify-content: flex-end;
    min-inline-size: 0;
    max-inline-size: 100%;
}
.rw-nav__job {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-1) var(--rw-space-2);
    min-block-size: 32px;
    max-inline-size: 100%;
    min-inline-size: 0;
    margin: 0;
    padding: var(--rw-space-1) var(--rw-space-2);
    border: 1px solid transparent;
    border-radius: var(--rw-radius);
    background: transparent;
    color: var(--rw-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
}
.rw-nav__job:hover {
    background: var(--rw-surface-subtle);
}
.rw-nav__job > * {
    pointer-events: none;
}
.rw-nav__job-title {
    overflow-wrap: anywhere;
}
.rw-nav__time,
.rw-nav__job-state {
    font-size: 12px;
    line-height: 16px;
    color: var(--rw-text-secondary);
}
.rw-nav__time {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
@media (max-width: 767px) {
    .rw-nav .rw-nav__link,
    .rw-nav .rw-nav__link:hover,
    .rw-nav .rw-nav__link:focus,
    .rw-nav .rw-nav__link:visited,
    .rw-nav__job {
        min-block-size: 44px;
    }
    .rw-nav__menu-item {
        box-sizing: border-box;
        align-items: center;
        min-block-size: 44px;
    }
}
@media (max-width: 559px) {
    .rw-nav {
        align-items: center;
    }
    .rw-nav__list {
        display: none;
    }
    .rw-nav__menu {
        display: flex;
        min-inline-size: 0;
    }
}
@media (max-width: 559px) {
    .rw-card-drawer__footer .rw-apply__button,
    .rw-card-drawer__footer .rw-card-drawer__cancel {
        inline-size: 100%;
        margin-inline: 0;
        margin-block-end: var(--rw-space-2);
    }
    .rw-card-drawer__footer .rw-reason {
        display: block;
        margin-block-end: var(--rw-space-2);
    }
}
@media (max-width: 767px) {
    .rw-card-grid__list {
        display: flex;
        flex-direction: column;
        gap: 0;
        border: 1px solid var(--rw-border-card);
        border-radius: var(--rw-radius);
        background: var(--rw-surface);
    }
    .rw-card-grid__item + .rw-card-grid__item {
        border-block-start: 1px solid var(--rw-border-card);
    }
    .rw-task-card {
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        padding: var(--rw-space-3) var(--rw-space-4);
        border: 0;
        border-radius: 0;
    }
    .rw-task-card--danger {
        border-inline-start: 4px solid var(--rw-danger);
    }
    .rw-task-card__body {
        flex: 1 1 160px;
    }
    .rw-task-card__footer {
        padding-block-start: 0;
        border-block-start: 0;
    }
    .rw-target {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-block-size: 44px;
    }
    .rw-target-icon {
        min-block-size: 32px;
        min-inline-size: 32px;
    }
    .rw-details > summary,
    .rw-details__body a {
        padding-block: var(--rw-space-2);
    }
}
.rw-home-page {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-5);
    min-inline-size: 0;
}
.rw-home {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-home-list-area__title {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-home-shortcuts {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-home-shortcut {
    display: flex;
    flex: 1 1 auto;
    min-inline-size: 0;
}
.rw-home-shortcut .rw-task-card .rw-task-card__title,
.rw-home-steps .rw-task-card .rw-task-card__title {
    font-size: 16px;
    line-height: 24px;
    font-weight: 600;
}
.rw-home-shortcuts__end {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--rw-space-2);
}
.rw-home-shortcuts__more {
    display: none;
}
.rw-home-attention {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-home-attention__list {
    display: flex;
    flex-direction: column;
    align-self: stretch;
    gap: var(--rw-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-home-attention__item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2) var(--rw-space-3);
    padding: var(--rw-space-2) var(--rw-space-3);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-inline-start: 4px solid var(--rw-danger);
    border-radius: var(--rw-radius);
    min-inline-size: 0;
}
.rw-home-attention__name {
    font-weight: 600;
    overflow-wrap: anywhere;
}
/* The panel's own link colour of a plain link is the library's light blue (2.66:1 in its base theme and 4.12:1 under the
   dark filter): Runway's links take the link token (4.6:1 and more in every theme). */
.rw-home-attention__name,
.rw-home-attention__name:visited,
.rw-home-name__link,
.rw-home-name__link:visited {
    color: var(--rw-link);
}
.rw-home-attention__cause {
    flex: 1 1 200px;
    min-inline-size: 0;
    overflow-wrap: anywhere;
}
.rw-home-attention__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
}
.rw-home-list-area,
.rw-home-list {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-home-toolbar {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    margin-block-end: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-home-toolbar__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2) var(--rw-space-4);
    min-inline-size: 0;
}
.rw-home-toolbar__end {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-home-bulk {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-home-bulk__hint {
    display: none;
}
.rw-home-bulk__count,
.rw-home-bulk__progress {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}
.rw-home-search {
    inline-size: 240px;
    max-inline-size: 100%;
}
.rw-home-options {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
}
.rw-home-options__panel {
    position: absolute;
    inset-block-start: 100%;
    inset-inline-end: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    inline-size: max-content;
    max-inline-size: min(360px, 90vw);
    margin-block-start: var(--rw-space-1);
    padding: var(--rw-space-4);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
}
.rw-home-options__group {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    margin: 0;
    padding: 0;
    border: 0;
    min-inline-size: 0;
}
.rw-home-options__legend {
    padding: 0;
    margin-block-end: var(--rw-space-1);
    font-size: 14px;
    line-height: 20px;
    font-weight: 600;
    color: var(--rw-text);
}
.rw-home-options__radio {
    display: inline-flex;
    align-items: center;
    gap: var(--rw-space-2);
    cursor: pointer;
}
.rw-home-options__radio input {
    margin: 0;
    accent-color: var(--rw-link);
}
.rw-home-filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2) var(--rw-space-3);
    min-inline-size: 0;
}
.rw-home-filters__buckets {
    flex: 0 1 auto;
    min-inline-size: 0;
    max-inline-size: 100%;
}
.rw-home-filters__field {
    display: inline-flex;
    align-items: center;
    gap: var(--rw-space-2);
}
.rw-home-filters__label {
    color: var(--rw-text-secondary);
}
.rw-home-filters__chip {
    display: inline-flex;
    align-items: center;
    gap: var(--rw-space-1);
}
.rw-home-filter {
    display: inline-flex;
    align-items: baseline;
    gap: var(--rw-space-1);
    white-space: nowrap;
}
.rw-home-filter__count {
    font-variant-numeric: tabular-nums;
    font-weight: 600;
}
.rw-home-changed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
    padding: var(--rw-space-2) var(--rw-space-3);
    background: var(--rw-surface-subtle);
    border-radius: var(--rw-radius);
}
.rw-home-hint {
    margin: 0;
    color: var(--rw-text-secondary);
}
.rw-home-name {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
    overflow-wrap: anywhere;
}
.rw-home-name__link {
    font-weight: 600;
}
.rw-home-runtime {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--rw-space-1);
}
.rw-home-runtime__version {
    color: var(--rw-text-secondary);
}
.rw-home-status {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-home-status__badge {
    white-space: nowrap;
}
.rw-home-status__line {
    overflow-wrap: anywhere;
}
.rw-home-status__error {
    display: flex;
    flex-direction: column;
    color: var(--rw-danger);
    overflow-wrap: anywhere;
}
.rw-home-status__details {
    font-size: 12px;
    line-height: 16px;
}
.rw-home-next-cell,
.rw-home-next {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--rw-space-1);
}
.rw-home-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2) var(--rw-space-4);
    min-inline-size: 0;
}
.rw-home-footer__pages {
    max-inline-size: 100%;
    padding: var(--rw-space-1);
    overflow: hidden;
}
.rw-home-footer__facts {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--rw-space-1) var(--rw-space-4);
    min-inline-size: 0;
}
.rw-home-footer__figure {
    display: inline-flex;
    align-items: baseline;
    gap: var(--rw-space-1);
}
.rw-home-footer__stale {
    color: var(--rw-warning);
}
.rw-home-first {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
}
.rw-home-first__note {
    margin: 0;
}
.rw-home-steps {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
    gap: var(--rw-space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    counter-reset: rw-step;
}
.rw-home-steps__item {
    display: flex;
    min-inline-size: 0;
    counter-increment: rw-step;
}
.rw-home-steps__item .rw-task-card__title::before {
    content: counter(rw-step) " ";
    color: var(--rw-text-secondary);
}
.rw-home-confirm .rw-confirm__list {
    margin-block: var(--rw-space-2);
}
@media (max-width: 767px) {
    .rw-home-shortcuts:not(.rw-home-shortcuts--expanded) .rw-card-grid__item--extra {
        display: none;
    }
    .rw-home-shortcuts__more {
        display: inline-flex;
    }
    .rw-home-bulk__hint {
        display: block;
        flex-basis: 100%;
    }
    .rw-home-search {
        inline-size: 100%;
    }
    .rw-home-toolbar__end {
        inline-size: 100%;
        justify-content: flex-start;
    }
    .rw-home-options {
        align-items: flex-start;
    }
    .rw-home-options__panel {
        inset-inline-end: auto;
        inset-inline-start: 0;
    }
}
.rw-server {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-5);
    min-inline-size: 0;
}
.rw-server-head {
    justify-content: flex-end;
}
.rw-server-note {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-server-reason {
    font-family: var(--rw-font-code);
    text-align: start;
}
.rw-server-count {
    margin: 0;
    font-weight: 600;
}
.rw-server-preview {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    padding: var(--rw-space-3);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    background: var(--rw-surface-subtle);
    min-inline-size: 0;
}
.rw-server-preview__title {
    font-weight: 600;
}
.rw-server-preview__list {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-server-preview__item {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--rw-space-1) var(--rw-space-3);
    min-inline-size: 0;
}
.rw-server-preview__label {
    flex: 1 1 12em;
    min-inline-size: 0;
    overflow-wrap: anywhere;
}
.rw-server-preview__values {
    display: inline-flex;
    gap: var(--rw-space-2);
    font-variant-numeric: tabular-nums;
}
.rw-server-preview__from {
    color: var(--rw-text-secondary);
}
.rw-server-preview__to {
    font-weight: 600;
    text-decoration: none;
}
.rw-server-undo {
    padding-block: var(--rw-space-1);
}
.rw-server-columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-server-columns__title {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-server-packages {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-server-packages__item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2);
    padding-block: var(--rw-space-1);
    border-block-end: 1px solid var(--rw-border-card);
    min-inline-size: 0;
}
.rw-server-pair {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-server-pair__label {
    color: var(--rw-text-secondary);
}
.rw-server-setup {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    padding: var(--rw-space-4);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    background: var(--rw-surface);
    min-inline-size: 0;
}
.rw-server-setup__head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--rw-space-2);
}
.rw-server-setup__list {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-server-setup__item {
    display: flex;
    align-items: flex-start;
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-server-setup__mark {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: 20px;
    block-size: 20px;
    border: 2px solid var(--rw-border-control);
    border-radius: 50%;
}
.rw-server-setup__mark--done {
    border-color: transparent;
}
.rw-server-setup__text {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
    overflow-wrap: anywhere;
}
.rw-server-setup__title {
    font-weight: 600;
}
.rw-server-setup__step {
    flex: none;
}
.rw-measure {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
}
.rw-meter {
    inline-size: 96px;
    block-size: 12px;
}
.rw-stack-tight {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-confirm__names {
    margin: 0;
    padding-inline-start: var(--rw-space-5);
}
@media (max-width: 767px) {
    .rw-server-setup__item {
        flex-wrap: wrap;
    }
    .rw-server-setup__step {
        inline-size: 100%;
        padding-inline-start: var(--rw-space-6);
    }
    .rw-server-head {
        justify-content: flex-start;
    }
}
/* Toolchains (toolchains/): the runtimes as one bordered list of accordion rows. Wide: the rows share
   the list's three columns (name, facts, actions: a subgrid, so the facts and the buttons line up
   like a table; a browser without subgrid gives each row its own three columns); the versions of
   an open row share four (name, location, used by, buttons) the same way. */
.rw-tc {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-tc-toolbar {
    justify-content: space-between;
}
.rw-tc-toolbar__end {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
}
.rw-tc-busy {
    color: var(--rw-text);
}
.rw-tc-list {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    column-gap: var(--rw-space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    background: var(--rw-surface);
    min-inline-size: 0;
}
.rw-tc-runtime {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: minmax(0, 1fr) auto auto;
    grid-template-columns: subgrid;
    align-items: center;
    min-inline-size: 0;
}
.rw-tc-runtime + .rw-tc-runtime {
    border-block-start: 1px solid var(--rw-border-card);
}
.rw-tc-runtime__head {
    display: contents;
}
.rw-tc-runtime .rw-tc-runtime__title {
    grid-column: 1;
    margin: 0;
    padding-block: var(--rw-space-2);
    padding-inline-start: var(--rw-space-3);
    min-inline-size: 0;
    font-size: 16px;
    line-height: 24px;
    font-weight: 600;
}
.rw-tc-runtime__toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--rw-space-2);
    max-inline-size: 100%;
    min-block-size: 40px;
    margin: 0;
    padding-block: 0;
    padding-inline: var(--rw-space-1) var(--rw-space-2);
    border: 0;
    border-radius: var(--rw-radius);
    background: none;
    color: var(--rw-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
}
.rw-tc-runtime__toggle:hover .rw-tc-runtime__name {
    text-decoration: underline;
}
.rw-tc-runtime__name {
    overflow-wrap: anywhere;
}
.rw-tc-runtime__facts {
    grid-column: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-1) var(--rw-space-4);
    padding-block: var(--rw-space-2);
    color: var(--rw-text);
}
.rw-tc-runtime__actions {
    grid-column: 3;
    justify-content: flex-end;
    padding-block: var(--rw-space-2);
    padding-inline-end: var(--rw-space-3);
}
.rw-tc-runtime__body {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
    padding-block: 0 var(--rw-space-4);
    padding-inline: var(--rw-space-6) var(--rw-space-4);
}
.rw-tc-runtime__body[hidden] {
    display: none;
}
.rw-tc-link,
.rw-tc-link:visited {
    color: var(--rw-link);
    text-decoration: underline;
    text-underline-offset: 2px;
}
.rw-tc-text {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-tc-section,
.rw-tc-howto {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-tc .rw-tc-subtitle,
.rw-tc-install .rw-tc-subtitle {
    margin: 0;
    font-size: 14px;
    line-height: 20px;
    font-weight: 600;
    color: var(--rw-text);
}
.rw-tc-commands {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    margin: 0;
    padding-inline-start: var(--rw-space-4);
}
.rw-tc-versions {
    display: grid;
    grid-template-columns: minmax(8rem, auto) minmax(0, 1fr) auto auto;
    column-gap: var(--rw-space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    min-inline-size: 0;
}
.rw-tc-version {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: minmax(8rem, auto) minmax(0, 1fr) auto auto;
    grid-template-columns: subgrid;
    align-items: center;
    padding-block: var(--rw-space-2);
    border-block-start: 1px solid var(--rw-border-card);
    min-inline-size: 0;
}
.rw-tc-version__name {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
}
.rw-tc-version__label {
    font-weight: 600;
    overflow-wrap: anywhere;
}
.rw-tc-version__path,
.rw-tc-version__used {
    min-inline-size: 0;
}
.rw-tc-version__actions {
    justify-content: flex-end;
}
.rw-tc-confirm .rw-confirm__list {
    margin-block: var(--rw-space-2);
}
.rw-tc-install {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-tc-version-step {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-tc-field {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-tc-field__label {
    font-weight: 600;
    color: var(--rw-text);
}
.rw-tc-field__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
}
.rw-tc-field__control {
    flex: 1 1 14rem;
    min-inline-size: 0;
}
.rw-tc-field__hint {
    overflow-wrap: anywhere;
}
.rw-tc-field__error {
    color: var(--rw-danger);
    overflow-wrap: anywhere;
}
.rw-tc-install__actions {
    padding-block-start: var(--rw-space-2);
}
@media (max-width: 767px) {
    .rw-tc-list {
        display: block;
    }
    .rw-tc-runtime {
        display: block;
    }
    /* The name on its own line; the facts and the buttons share the next one while they fit. */
    .rw-tc-runtime__head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--rw-space-2) var(--rw-space-3);
        padding: var(--rw-space-2) var(--rw-space-3) var(--rw-space-3);
    }
    .rw-tc-runtime .rw-tc-runtime__title,
    .rw-tc-runtime__facts,
    .rw-tc-runtime__actions {
        padding: 0;
    }
    .rw-tc-runtime .rw-tc-runtime__title {
        flex: 1 0 100%;
    }
    .rw-tc-runtime__facts {
        flex: 1 1 auto;
    }
    .rw-tc-runtime__toggle {
        min-block-size: 44px;
    }
    .rw-tc-runtime__actions {
        flex: 0 1 auto;
        justify-content: flex-end;
    }
    .rw-tc-runtime__body {
        padding: 0 var(--rw-space-3) var(--rw-space-3);
    }
    .rw-tc-versions {
        display: block;
    }
    .rw-tc-version {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--rw-space-2);
    }
    .rw-tc-version__actions {
        justify-content: flex-start;
    }
}
/* The application page (sections 2.4, 2.5 and 5 of the redesign): the mode switch, the hero, pending changes, the checklist. */
.rw-app,
.rw-app-simple,
.rw-app-advanced {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-5);
    min-inline-size: 0;
}
.rw-app-advanced {
    gap: var(--rw-space-4);
}
.rw-app__bar {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-mode-switch {
    max-inline-size: 100%;
}
.rw-hero {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
    padding: var(--rw-space-4) var(--rw-space-5);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    color: var(--rw-text);
}
.rw-hero--danger {
    border-inline-start: 4px solid var(--rw-danger);
}
.rw-hero--warning {
    border-inline-start: 4px solid var(--rw-warning);
}
.rw-hero--compact {
    gap: var(--rw-space-2);
    padding: var(--rw-space-3) var(--rw-space-4);
}
.rw-hero__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2) var(--rw-space-4);
    min-inline-size: 0;
}
.rw-hero__badge {
    font-size: 16px;
    font-weight: 600;
}
.rw-hero__meta,
.rw-hero__facts,
.rw-hero__progress {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-1) var(--rw-space-4);
    min-inline-size: 0;
}
.rw-hero__site {
    display: inline-flex;
    align-items: center;
    gap: var(--rw-space-1);
    color: var(--rw-link);
    overflow-wrap: anywhere;
}
.rw-hero__site:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-hero__fact {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--rw-space-1);
}
.rw-hero__causes {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-hero__cause,
.rw-hero__admin {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
    min-inline-size: 0;
    overflow-wrap: anywhere;
}
.rw-hero__log,
.rw-hero__next {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-hero__label {
    font-size: 12px;
    line-height: 16px;
    font-weight: 600;
    color: var(--rw-text-secondary);
}
.rw-hero__next-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2) var(--rw-space-4);
}
.rw-hero__next-text {
    margin: 0;
    flex: 1 1 240px;
    overflow-wrap: anywhere;
}
.rw-hero__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--rw-space-2);
}
.rw-hero__details {
    padding-block-start: var(--rw-space-2);
    border-block-start: 1px solid var(--rw-border-card);
}
.rw-fact {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--rw-space-1) var(--rw-space-2);
    min-inline-size: 0;
}
.rw-fact__label {
    color: var(--rw-text-secondary);
}
.rw-fact__value {
    color: var(--rw-text);
    min-inline-size: 0;
}
.rw-pending {
    display: flex;
    align-items: flex-start;
    gap: var(--rw-space-3);
    min-inline-size: 0;
    padding: var(--rw-space-3) var(--rw-space-4);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-inline-start: 4px solid var(--rw-warning);
    border-radius: var(--rw-radius);
    color: var(--rw-text);
}
.rw-pending .rw-pending__icon {
    flex: none;
    color: var(--rw-warning);
}
.rw-pending__body {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-pending__title,
.rw-pending__text {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-pending__title {
    font-weight: 600;
}
.rw-checklist {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
    padding: var(--rw-space-3) var(--rw-space-4);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
}
.rw-checklist__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2) var(--rw-space-3);
    min-inline-size: 0;
}
.rw-checklist .rw-checklist__title {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-checklist__tools {
    display: inline-flex;
    flex: 1 0 auto;
    align-items: center;
    justify-content: flex-end;
    gap: var(--rw-space-1);
}
.rw-checklist__toggle {
    display: none;
}
.rw-checklist__items {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
    gap: var(--rw-space-2) var(--rw-space-4);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-checklist__items[hidden] {
    display: none;
}
.rw-checklist__item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-checklist__mark-box {
    display: inline-flex;
    flex: none;
    inline-size: 16px;
    color: var(--rw-text-decor);
}
/* Two classes: Plesk's dark theme greys every library icon with a rule of one attribute's weight. */
.rw-checklist__mark-box .rw-checklist__mark {
    color: inherit;
}
.rw-checklist__mark-box .rw-checklist__mark--done,
.rw-checklist__head .rw-checklist__mark--done {
    color: var(--rw-success);
}
.rw-checklist__label {
    flex: 1 1 120px;
    overflow-wrap: anywhere;
}
.rw-menu-item__stack {
    display: inline-flex;
    flex-direction: column;
    gap: var(--rw-space-1);
}
.rw-app__actionbar {
    position: sticky;
    inset-block-end: 0;
    z-index: 2;
    padding: var(--rw-space-2) 0;
    background: var(--rw-surface);
    border-block-start: 1px solid var(--rw-border-card);
}
.rw-app__actionbar .rw-hero__actions {
    justify-content: space-between;
}
/* A low window: the action bar is the last element of the page instead of covering it (section 9.2, WCAG 2.4.11). */
@media (max-height: 479px) {
    .rw-app__actionbar {
        position: static;
    }
}
.rw-processes {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
    min-inline-size: 0;
}
.rw-process {
    min-inline-size: 0;
}
.rw-process__fields {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
    margin: 0;
    padding: var(--rw-space-3);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
}
.rw-process__legend {
    padding: 0 var(--rw-space-1);
    font-weight: 600;
    overflow-wrap: anywhere;
}
.rw-process__end {
    justify-content: space-between;
}
.rw-health-test__result {
    gap: var(--rw-space-2);
    overflow-wrap: anywhere;
}
.rw-health-watch {
    padding-inline-start: var(--rw-space-4);
    border-inline-start: 2px solid var(--rw-border-card);
}
.rw-limit__value {
    overflow-wrap: anywhere;
}
.rw-danger {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
    padding-block-end: var(--rw-space-3);
    border-block-end: 1px solid var(--rw-border-card);
}
.rw-danger:last-of-type {
    border-block-end: 0;
}
.rw-danger__title {
    margin: 0;
}
@media (max-width: 767px) {
    .rw-app__bar {
        justify-content: flex-start;
    }
    .rw-hero {
        padding: var(--rw-space-3);
    }
    .rw-hero__head {
        flex-direction: column;
        align-items: flex-start;
    }
    .rw-checklist__toggle {
        display: inline-flex;
    }
    .rw-app__actionbar .rw-hero__actions > :first-child {
        flex: 1 1 auto;
    }
}
.rw-log .rw-log__output {
    position: relative;
}
.rw-log__toolbar {
    align-items: flex-end;
}
.rw-log__bar {
    align-items: center;
}
.rw-log__search {
    flex: 1 1 260px;
    min-inline-size: 0;
}
.rw-log__search-input {
    flex: 1 1 160px;
    min-inline-size: 0;
}
.rw-log__search-status {
    min-inline-size: 0;
}
.rw-log__match {
    background: Mark;
    color: MarkText;
    border-radius: var(--rw-radius);
}
.rw-log__match--current {
    outline: 2px solid var(--rw-focus);
    outline-offset: 1px;
}
.rw-log__paused {
    padding: var(--rw-space-2) var(--rw-space-3);
    background: var(--rw-surface-subtle);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
}
.rw-log--full,
.rw-log:fullscreen {
    box-sizing: border-box;
    padding: var(--rw-space-4);
    background: var(--rw-surface);
    overflow: auto;
}
.rw-log--full .rw-log__output,
.rw-log:fullscreen .rw-log__output {
    flex: 1 1 auto;
    max-block-size: none;
}
.rw-logs__control {
    flex: 0 1 auto;
    min-inline-size: 140px;
}
.rw-logs__live {
    display: inline-flex;
    align-items: center;
    min-block-size: 32px;
}
.rw-logs__note {
    margin: 0;
}
.rw-builder {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    margin: 0;
    padding: 0;
    border: 0;
    min-inline-size: 0;
}
.rw-builder__legend {
    padding: 0;
    margin-block-end: var(--rw-space-1);
    font-size: 14px;
    line-height: 20px;
    font-weight: 600;
    color: var(--rw-text);
}
.rw-builder__parts {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-builder__field {
    flex: 0 1 auto;
    min-inline-size: 140px;
}
/* The labels of the parts read like the titles of the library's vertical fields around the builder
   (the name, the command and the time limit of a task): one column of labels above their fields. */
.rw-builder__field > .rw-field__label {
    font-size: 12px;
    font-weight: 400;
}
.rw-builder__hint {
    font-size: 12px;
}
.rw-builder__result {
    color: var(--rw-text);
}
.rw-builder__error {
    color: var(--rw-danger);
}
.rw-code-input input {
    font-family: var(--rw-font-code);
}
.rw-schedules > .rw-schedule {
    gap: 0;
    padding-block: var(--rw-space-1);
}
.rw-schedules > .rw-schedule:first-child {
    padding-block-start: 0;
}
.rw-schedules-note {
    margin: 0;
}
.rw-schedule__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-1) var(--rw-space-3);
    min-inline-size: 0;
}
.rw-schedule__name {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-1) var(--rw-space-2);
    min-inline-size: 0;
}
.rw-schedule__facts {
    display: flex;
}
.rw-schedule__cells {
    color: var(--rw-text);
}
.rw-schedule__frequency {
    font-weight: 600;
}
.rw-schedule__actions {
    gap: 0 var(--rw-space-1);
}
.rw-schedule__switch {
    display: inline-flex;
    align-items: center;
    min-block-size: 32px;
    margin-inline-end: var(--rw-space-2);
}
.rw-schedule__form {
    margin: 0;
    padding: var(--rw-space-3);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    min-inline-size: 0;
}
.rw-schedule--removed .rw-ops-row__title {
    color: var(--rw-text-secondary);
}
.rw-stat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-stat {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    padding: var(--rw-space-3);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    min-inline-size: 0;
}
.rw-stat--warning {
    border-color: var(--rw-warning);
}
.rw-stat--danger {
    border-color: var(--rw-danger);
}
.rw-stat__label {
    margin: 0;
    font-size: 13px;
    line-height: 18px;
    font-weight: 600;
    color: var(--rw-text);
}
.rw-stat__value {
    font-size: 20px;
    line-height: 28px;
    font-weight: 600;
    color: var(--rw-text);
    overflow-wrap: anywhere;
}
.rw-stat__footer {
    font-size: 12px;
    line-height: 16px;
}
.rw-sparkline {
    display: block;
    inline-size: 100%;
    block-size: 24px;
    overflow: visible;
}
.rw-chart-list {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-chart {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    padding: var(--rw-space-3);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    min-inline-size: 0;
}
.rw-chart__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-chart__title {
    margin: 0;
    font-size: 13px;
    line-height: 18px;
    font-weight: 600;
    color: var(--rw-text);
    overflow-wrap: anywhere;
}
.rw-chart__legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--rw-space-1) var(--rw-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-chart__key {
    display: inline-flex;
    align-items: center;
    gap: var(--rw-space-1);
    min-inline-size: 0;
    color: var(--rw-text);
}
.rw-chart__mark {
    flex: none;
    display: block;
}
.rw-chart__now {
    font-weight: 700;
    color: var(--rw-text);
    white-space: nowrap;
}
.rw-chart__stats {
    display: flex;
    flex-wrap: wrap;
    gap: var(--rw-space-1) var(--rw-space-3);
    font-size: 12px;
    line-height: 16px;
}
.rw-chart__stat-name {
    font-weight: 600;
    color: var(--rw-text);
}
.rw-chart__empty {
    margin: 0;
}
/* The chart's body: left to right in every locale (dir="ltr"), drawn for its measured width. */
.rw-chart__body {
    position: relative;
    inline-size: 100%;
    min-inline-size: 0;
}
.rw-chart__svg {
    display: block;
    max-inline-size: 100%;
    block-size: auto;
    overflow: visible;
}
.rw-chart__grid {
    stroke: var(--rw-border-card);
    stroke-width: 1;
    stroke-dasharray: 3 3;
}
.rw-chart__baseline {
    stroke: var(--rw-border-control);
    stroke-width: 1;
}
.rw-chart__line {
    fill: none;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
}
.rw-chart__limit {
    stroke: var(--rw-danger);
    stroke-width: 1.5;
}
.rw-chart__tick {
    font-size: 12px;
    fill: var(--rw-text-secondary);
    stroke: var(--rw-surface);
    stroke-width: 3px;
    stroke-linejoin: round;
    paint-order: stroke;
}
.rw-chart__cursor-line {
    stroke: var(--rw-text-secondary);
    stroke-width: 1;
    stroke-dasharray: 2 2;
}
.rw-chart__cursor-dot {
    stroke: var(--rw-surface);
    stroke-width: 2;
}
/* The cursor: the slider over the chart that the pointer, a finger dragged sideways and the arrow keys move. */
.rw-chart__scrub {
    position: absolute;
    inset: 0;
    cursor: crosshair;
    touch-action: pan-y;
    border-radius: var(--rw-radius);
}
.rw-chart__scrub:focus {
    outline: none;
}
.rw-chart__scrub:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-chart__readout {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-1) var(--rw-space-3);
    min-block-size: 20px;
    font-size: 12px;
    line-height: 16px;
    color: var(--rw-text);
}
.rw-chart__readout-time {
    font-weight: 600;
}
.rw-chart__table-box {
    max-block-size: 320px;
    overflow: auto;
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
}
.rw-chart__table-box:focus {
    outline: none;
}
.rw-chart__table-box:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-chart__table {
    inline-size: 100%;
    border-collapse: collapse;
    font-size: 13px;
    color: var(--rw-text);
}
.rw-chart__table th,
.rw-chart__table td {
    padding-block: var(--rw-space-1);
    padding-inline: var(--rw-space-2);
    border-block-end: 1px solid var(--rw-border-card);
    text-align: start;
    white-space: nowrap;
}
.rw-chart__table thead th {
    position: sticky;
    inset-block-start: 0;
    background: var(--rw-surface);
}
.rw-chart__table tbody th {
    font-weight: 400;
}
.rw-command__preset .rw-code {
    font-size: 12px;
}
.rw-sample__existing-title {
    margin: 0;
    font-weight: 600;
}
.rw-help__section > p {
    margin: 0;
}
@media (max-width: 767px) {
    .rw-logs__control,
    .rw-builder__field {
        flex: 1 1 100%;
    }
    .rw-log__search {
        flex-basis: 100%;
    }
}
.rw-wizard {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-wizard__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--rw-space-2);
}
/* The domain being set up, at the start of the top row (the buttons stay at its end). */
.rw-wizard__domain {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--rw-space-1) var(--rw-space-2);
    flex: 1 1 auto;
    margin: 0;
    min-inline-size: 0;
}
.rw-wizard__domain-label {
    color: var(--rw-text-secondary);
}
.rw-wizard__domain-name {
    font-weight: 600;
    overflow-wrap: anywhere;
    min-inline-size: 0;
}
/* A phone: the domain on a line of its own, the two buttons together under it. */
@media (max-width: 559px) {
    .rw-wizard__domain {
        flex-basis: 100%;
    }
}
.rw-wizard__layout {
    display: grid;
    grid-template-columns: minmax(180px, 240px) minmax(0, 1fr);
    align-items: start;
    gap: var(--rw-space-5);
    min-inline-size: 0;
}
.rw-wizard__layout--folded {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--rw-space-3);
}
.rw-wizard__main {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
    max-inline-size: 880px;
}
.rw-wizard__head {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    min-inline-size: 0;
}
.rw-wizard__count {
    color: var(--rw-text-secondary);
}
/* The question of a step is its heading (the panel's header is the page's h1). */
.rw-wizard__question {
    margin: 0;
    font-size: 20px;
    line-height: 28px;
    font-weight: 600;
    color: var(--rw-text);
    overflow-wrap: anywhere;
}
.rw-wizard__question:focus {
    outline: none;
}
.rw-wizard__question:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-wizard__form {
    min-inline-size: 0;
}
/* The library Form's footer: the wizard's buttons are its own bar, so the footer stays empty. */
.rw-wizard__form-footer {
    display: none;
}
.rw-wizard__back {
    display: flex;
}
.rw-wizard__bar {
    position: sticky;
    inset-block-end: 0;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
    padding: var(--rw-space-2) 0;
    background: var(--rw-surface);
    border-block-start: 1px solid var(--rw-border-card);
}
.rw-wizard__bar-end {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-wizard__bar--stacked .rw-wizard__bar-end {
    flex-direction: column;
    align-items: stretch;
    inline-size: 100%;
}
.rw-wizard__bar--stacked .rw-wizard__bar-end > button {
    box-sizing: border-box;
    inline-size: 100%;
    block-size: auto;
    white-space: normal;
}
.rw-wizard__install {
    display: inline-flex;
}
.rw-wizard__value {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-wizard__value-text {
    min-inline-size: 0;
    overflow-wrap: anywhere;
}
.rw-stepper {
    min-inline-size: 0;
}
.rw-stepper--collapsed {
    padding-block-end: var(--rw-space-2);
    border-block-end: 1px solid var(--rw-border-card);
}
.rw-stepper__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2);
}
.rw-stepper__position {
    font-weight: 600;
    overflow-wrap: anywhere;
}
.rw-stepper__list {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-stepper--collapsed .rw-stepper__list {
    margin-block-start: var(--rw-space-2);
}
/* The folded list ("Steps" shows it): the attribute wins over the list's own display. */
.rw-stepper__list[hidden] {
    display: none;
}
.rw-stepper__step {
    min-inline-size: 0;
}
.rw-stepper__link,
.rw-stepper__item {
    display: flex;
    align-items: flex-start;
    gap: var(--rw-space-2);
    box-sizing: border-box;
    inline-size: 100%;
    min-inline-size: 0;
    padding: var(--rw-space-2);
    border: 0;
    border-radius: var(--rw-radius);
    background: none;
    color: var(--rw-text);
    font: inherit;
    text-align: start;
}
.rw-stepper__link {
    cursor: pointer;
}
.rw-stepper__link:hover,
.rw-stepper__step--current .rw-stepper__item {
    background: var(--rw-surface-subtle);
}
.rw-stepper__step--todo .rw-stepper__item {
    color: var(--rw-text-secondary);
}
.rw-stepper__mark {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    inline-size: 24px;
    block-size: 24px;
    border: 1px solid var(--rw-border-control);
    border-radius: 50%;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}
.rw-stepper__mark--current {
    border-color: var(--rw-link);
    color: var(--rw-text);
}
.rw-stepper__mark--done {
    border-color: transparent;
    color: var(--rw-success);
}
.rw-stepper__mark--error {
    border-color: transparent;
    color: var(--rw-danger);
}
/* Plesk's dark theme greys every library icon without an intent (a half-transparent white set on the icon
   itself): the icons of these marks keep the colour of their mark. */
.rw-stepper__mark .rw-mark-icon,
.rw-section-nav__mark .rw-mark-icon {
    color: inherit;
}
.rw-stepper__text {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
    padding-block-start: var(--rw-space-1);
    overflow-wrap: anywhere;
}
.rw-stepper__title {
    font-weight: 600;
}
.rw-stepper__summary {
    font-size: 12px;
    line-height: 16px;
    color: var(--rw-text-secondary);
}
@media (max-width: 767px) {
    .rw-stepper__link,
    .rw-stepper__item {
        min-block-size: 44px;
    }
}
/* A low window: the bar is the last element of the step instead of covering it (section 9.2). */
@media (max-height: 479px) {
    .rw-wizard__bar {
        position: static;
    }
}
/* The console of the Advanced mode (sections 6.2 and 6.6 of the redesign). */
.rw-console__menu {
    display: none;
}
.rw-console__heading {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-console__heading:focus {
    outline: none;
}
.rw-console__heading:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
/* The title of a panel that a link focuses (the interim Tasks tab's "Run a command"): the outline only for the keyboard. */
.rw-part-title:focus {
    outline: none;
}
.rw-part-title:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
/* A heading that folds its part (the metrics while the failure block shows): the heading's own type, with its chevron. */
.rw-console__heading-toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--rw-space-2);
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
}
@media (max-width: 767px) {
    .rw-console__heading-toggle {
        min-block-size: 44px;
    }
}
.rw-console__heading-toggle:focus {
    outline: none;
}
.rw-console__heading-toggle:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-console-overview {
    padding-block-start: var(--rw-space-4);
}
.rw-console-overview__top {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    align-items: start;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-console-overview__top > :only-child {
    grid-column: 1 / -1;
}
.rw-reach--console .rw-reach__title {
    margin: 0;
    font-size: 16px;
    line-height: 24px;
}
.rw-failure {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
    padding: var(--rw-space-4) var(--rw-space-5);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-inline-start: 4px solid var(--rw-danger);
    border-radius: var(--rw-radius);
    color: var(--rw-text);
}
.rw-failure--warning {
    border-inline-start-color: var(--rw-warning);
}
.rw-failure__title {
    margin: 0;
    font-size: 16px;
    line-height: 24px;
    font-weight: 600;
    overflow-wrap: anywhere;
}
.rw-processes__name {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-1) var(--rw-space-2);
    min-inline-size: 0;
}
@media (max-width: 991px) {
    .rw-console-overview__top {
        grid-template-columns: minmax(0, 1fr);
    }
}
@media (max-width: 559px) {
    .rw-console__menu {
        display: block;
    }
    /* The library's tab strip gives way to the menu; its panel stays (section 6.2). */
    .rw-console__strip > :not([role="tabpanel"]) {
        display: none;
    }
    .rw-failure {
        padding: var(--rw-space-3) var(--rw-space-4);
    }
}
/* The Deployments, Logs and Tasks tabs of the console (section 6.2 of the redesign). The history spans the tab
   (in the first viewport); where the code lives and the preflight checks share a row below it. */
.rw-console-deploy,
.rw-console-logs,
.rw-console-tasks {
    padding-block-start: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-console-deploy__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2) var(--rw-space-4);
    min-inline-size: 0;
}
/* "Configure" at the end of the row: it takes the room that is left and puts its button at its end. */
.rw-console-deploy__configure {
    display: flex;
    flex: 1 1 auto;
    justify-content: flex-end;
}
.rw-console-deploy__more {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: start;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-console-deploy__more > :only-child {
    grid-column: 1 / -1;
}
.rw-console-deploy__filter {
    display: inline-flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    align-self: flex-start;
    min-inline-size: 0;
}
.rw-history {
    min-inline-size: 0;
}
/* A failed deployment is red: its badge, and a mark at the start of its row (the cell of its time). */
.rw-history__row--failed > td:first-child {
    border-inline-start: 4px solid var(--rw-danger);
}
.rw-history__release {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-1) var(--rw-space-2);
}
.rw-history__actions {
    justify-content: flex-end;
}
.rw-source-card__triggers {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
}
/* The log of the Logs tab fills the visible part of the page below whatever stands above it: the tab measures it into
   --rw-logs-height (the default of the root is the estimate of 1440x900, where the log starts about 480 px down). Never
   shorter than about 16 lines; in full screen the screen's height. */
.rw-console-logs .rw-log--lg .rw-log__output {
    min-block-size: max(20em, var(--rw-logs-height));
    max-block-size: max(20em, var(--rw-logs-height));
}
.rw-console-logs .rw-log--full .rw-log__output {
    min-block-size: 0;
    max-block-size: none;
}
.rw-console-logs .rw-log:fullscreen .rw-log__output {
    min-block-size: 0;
    max-block-size: none;
}
@media (max-width: 991px) {
    .rw-console-deploy__more {
        grid-template-columns: minmax(0, 1fr);
    }
    .rw-history__actions {
        justify-content: flex-start;
    }
}
/* The Settings tab of the console (sections 6.2, 6.3 and 6.6 of the redesign): the section navigation with
   "Find a setting", one section at a time, the sticky save bar. */
.rw-settings {
    display: grid;
    grid-template-columns: minmax(200px, 240px) minmax(0, 1fr);
    align-items: start;
    gap: var(--rw-space-5);
    min-inline-size: 0;
    padding-block-start: var(--rw-space-4);
}
.rw-settings__nav,
.rw-settings__body {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-settings__errors:empty {
    display: none;
}
.rw-settings__errors {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
}
.rw-settings__errors:focus {
    outline: none;
}
.rw-settings__errors:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-section-nav {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-section-nav__list ul,
.rw-find__list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-section-nav__link {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2);
    padding: var(--rw-space-2) var(--rw-space-3);
    border-inline-start: 2px solid transparent;
    color: var(--rw-text);
    text-decoration: none;
    overflow-wrap: anywhere;
}
.rw-section-nav__link:hover {
    background: var(--rw-surface-subtle);
    color: var(--rw-text);
}
.rw-section-nav__link--active {
    border-inline-start-color: var(--rw-link);
    background: var(--rw-surface-subtle);
    font-weight: 600;
}
.rw-section-nav__link:focus {
    outline: none;
}
.rw-section-nav__link:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: -2px;
}
.rw-section-nav__marks {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--rw-space-1);
    color: var(--rw-text-secondary);
}
.rw-section-nav__mark--errors {
    color: var(--rw-danger);
}
.rw-section-nav__menu {
    display: none;
}
.rw-section-nav__menu-button {
    max-inline-size: 100%;
}
.rw-section-nav__suffix {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--rw-space-1) var(--rw-space-2);
    color: var(--rw-text-secondary);
    font-size: 12px;
    line-height: 16px;
}
.rw-section-nav__menu-button .rw-section-nav__suffix {
    margin-inline-start: var(--rw-space-2);
}
.rw-find {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
}
.rw-find__results {
    padding: var(--rw-space-2);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
    background: var(--rw-surface);
}
.rw-find__none {
    margin: 0;
}
.rw-find__result {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--rw-space-1);
    inline-size: 100%;
    margin: 0;
    padding: var(--rw-space-2);
    border: 0;
    border-radius: var(--rw-radius);
    background: none;
    color: var(--rw-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
    overflow-wrap: anywhere;
}
.rw-find__result:hover {
    background: var(--rw-surface-subtle);
}
.rw-find__result:focus {
    outline: none;
}
.rw-find__result:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: -2px;
}
.rw-find__section {
    color: var(--rw-text-secondary);
    font-size: 12px;
    line-height: 16px;
}
.rw-find__label {
    color: var(--rw-link);
}
.rw-settings-section {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
    max-inline-size: 880px;
}
.rw-settings-section__title {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-settings-section__title:focus,
.rw-settings-part__title:focus {
    outline: none;
}
.rw-settings-section__title:focus-visible,
.rw-settings-part__title:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-settings-section__footer {
    display: none;
}
.rw-settings-section__form {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-5);
    min-inline-size: 0;
}
.rw-settings-part {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    min-inline-size: 0;
}
.rw-settings-part + .rw-settings-part {
    padding-block-start: var(--rw-space-5);
    border-block-start: 1px solid var(--rw-border-card);
}
.rw-settings-part__title {
    margin: 0;
    overflow-wrap: anywhere;
}
.rw-settings-part__benefit {
    margin: 0;
}
.rw-settings-part__toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--rw-space-2);
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
}
.rw-settings-part__toggle:focus {
    outline: none;
}
.rw-settings-part__toggle:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
@media (max-width: 767px) {
    .rw-settings-part__toggle {
        min-block-size: 44px;
    }
}
.rw-settings-isolation {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    padding-block-start: var(--rw-space-3);
    border-block-start: 1px solid var(--rw-border-card);
}
.rw-save-bar {
    position: sticky;
    inset-block-end: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
    min-inline-size: 0;
    padding: var(--rw-space-3) var(--rw-space-4);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
}
.rw-save-bar--static {
    position: static;
}
.rw-save-bar__title {
    margin: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
}
.rw-save-bar__buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--rw-space-2);
}
.rw-save-bar__buttons .rw-reason {
    display: inline-block;
}
.rw-save-bar__more {
    display: none;
}
.rw-save-strip {
    position: sticky;
    inset-block-end: 0;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--rw-space-2);
    padding: var(--rw-space-2) var(--rw-space-3);
    background: var(--rw-surface);
    border: 1px solid var(--rw-border-card);
    border-radius: var(--rw-radius);
}
.rw-save-strip__text {
    font-weight: 600;
}
.rw-error-summary__title {
    margin: 0 0 var(--rw-space-2);
    color: var(--rw-text);
}
.rw-error-summary__list {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    margin: 0;
    padding-inline-start: var(--rw-space-4);
    color: var(--rw-text);
}
.rw-error-summary__link {
    display: inline;
    margin: 0;
    margin-inline-end: var(--rw-space-1);
    padding: 0;
    border: 0;
    background: none;
    color: var(--rw-text);
    font: inherit;
    font-weight: 600;
    text-align: start;
    text-decoration: underline;
    cursor: pointer;
}
.rw-error-summary__link:focus-visible {
    outline: 2px solid var(--rw-focus);
    outline-offset: 2px;
}
.rw-error-summary__message {
    overflow-wrap: anywhere;
}
.rw-review {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-4);
    min-inline-size: 0;
}
.rw-review__group {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-2);
}
.rw-review__title {
    margin: 0;
}
.rw-review__rows {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
}
.rw-review__row {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
    padding-inline-start: var(--rw-space-3);
    border-inline-start: 2px solid var(--rw-border-card);
    min-inline-size: 0;
}
.rw-review__label {
    font-weight: 600;
    overflow-wrap: anywhere;
}
.rw-review__values {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: var(--rw-space-1) var(--rw-space-3);
    margin: 0;
}
.rw-review__values dt {
    color: var(--rw-text-secondary);
}
.rw-review__values dd {
    margin: 0;
    min-inline-size: 0;
    overflow-wrap: anywhere;
}
.rw-review__lines {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-1);
}
.rw-review__line {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--rw-space-2);
}
.rw-review__code {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
.rw-review__none {
    font-style: italic;
    color: var(--rw-text-secondary);
}
.rw-console__tab-title {
    display: inline-flex;
    align-items: center;
    gap: var(--rw-space-1);
}
.rw-server-policies-inline {
    display: flex;
    flex-direction: column;
    gap: var(--rw-space-5);
    min-inline-size: 0;
}
@media (max-width: 991px) {
    .rw-settings {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--rw-space-4);
    }
    .rw-section-nav__list {
        display: none;
    }
    .rw-section-nav__menu {
        display: block;
    }
}
@media (max-width: 559px) {
    .rw-save-bar {
        padding: var(--rw-space-2) var(--rw-space-3);
    }
    .rw-save-bar__buttons {
        flex-direction: column;
        align-items: stretch;
    }
    .rw-save-bar__buttons .rw-save-bar__wide,
    .rw-save-bar__buttons [data-rw-action="save-later"] {
        display: none;
    }
    .rw-save-bar__more {
        display: block;
    }
    .rw-save-bar__buttons .rw-apply__button,
    .rw-save-bar__more-button {
        inline-size: 100%;
    }
}
/* A low window: the save bar is the last element of the page instead of covering it (section 9.2). */
@media (max-height: 479px) {
    .rw-save-bar {
        position: static;
    }
}
@media (prefers-reduced-motion: reduce) {
    .rw-page *,
    .rw-page *::before,
    .rw-page *::after,
    .rw-overlay *,
    .rw-overlay *::before,
    .rw-overlay *::after {
        animation-duration: 0.01ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: 0.01ms !important;
    }
}
`;

/** Injects the stylesheet once per document; safe to call on every render. */
export const ensureStyles = () => {
    if (typeof document === 'undefined' || !document.head || document.getElementById(STYLE_ID)) {
        return;
    }
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
};
